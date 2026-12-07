import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { ConsumptionType, Prisma } from '@prisma/client';
import Decimal from 'decimal.js';
import { ActivityService } from '../activity/activity.service';
import { buildPaginatedResponse } from '../common/dto/pagination.dto';
import {
  areUnitsCompatible,
  convertQuantity,
  roundQuantity,
} from '../common/units/unit-converter';
import { toDecimal } from '../common/utils/decimal.util';
import { PrismaService } from '../prisma/prisma.service';
import { emitHouseholdEvent } from '../realtime/realtime.events';
import {
  AdjustLotDto,
  ConsumeItemDto,
  CreateItemDto,
  CreateLotDto,
  InventoryQueryDto,
  StockHistoryQueryDto,
  UpdateItemDto,
  UpdateLotDto,
} from './dto/inventory.dto';
import { InventoryCalculationService } from './inventory-calculation.service';

@Injectable()
export class InventoryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly activityService: ActivityService,
    private readonly calculationService: InventoryCalculationService,
  ) {}

  private normalizeBarcode(barcode?: string | null): string | null {
    if (barcode === undefined || barcode === null) return null;
    const trimmed = barcode.trim();
    return trimmed.length > 0 ? trimmed : null;
  }

  async createItem(
    householdId: string,
    actorUserId: string,
    dto: CreateItemDto,
  ) {
    const normalizedBarcode = this.normalizeBarcode(dto.barcode);
    const minQty = new Decimal(dto.minStockQty ?? 0);
    if (dto.maxStockQty !== undefined && new Decimal(dto.maxStockQty).lt(minQty)) {
      throw new BadRequestException(
        'maxStockQty cannot be less than minStockQty',
      );
    }

    if (normalizedBarcode) {
      const duplicate = await this.prisma.item.findFirst({
        where: { householdId, barcode: normalizedBarcode },
      });
      if (duplicate) {
        throw new ConflictException(
          `An item with barcode ${normalizedBarcode} already exists in this household`,
        );
      }
    }

    emitHouseholdEvent(householdId, 'inventory.item.created', { entity: 'Inventory' });
    return this.prisma.$transaction(async (tx) => {
      const created = await tx.item.create({
        data: {
          householdId,
          name: dto.name.trim(),
          brand: dto.brand?.trim() || null,
          barcode: normalizedBarcode,
          category: dto.category?.trim() || 'Uncategorized',
          defaultUnit: dto.defaultUnit,
          minStockQty: minQty.toDecimalPlaces(3).toNumber(),
          maxStockQty:
            dto.maxStockQty !== undefined
              ? new Decimal(dto.maxStockQty).toDecimalPlaces(3).toNumber()
              : null,
          shelfLifeDays: dto.shelfLifeDays ?? null,
          notes: dto.notes?.trim() || null,
        },
      });

      await this.activityService.log(
        {
          householdId,
          actorUserId,
          action: 'ITEM_CREATED',
          entityType: 'Item',
          entityId: created.id,
          metadata: { name: created.name, category: created.category },
        },
        tx,
      );

      return created;
    });
  }

  async listItems(householdId: string, query: InventoryQueryDto) {
    const now = new Date();
    const where: Prisma.ItemWhereInput = {
      householdId,
      ...(query.includeArchived ? {} : { isArchived: false }),
      ...(query.category
        ? { category: { equals: query.category.trim(), mode: 'insensitive' } }
        : {}),
      ...(query.search
        ? {
            OR: [
              { name: { contains: query.search, mode: 'insensitive' } },
              { brand: { contains: query.search, mode: 'insensitive' } },
              { barcode: { contains: query.search, mode: 'insensitive' } },
              { category: { contains: query.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const items = await this.prisma.item.findMany({
      where,
      include: {
        lots: {
          orderBy: [{ expiryAt: 'asc' }, { boughtAt: 'asc' }],
        },
      },
      orderBy: { name: 'asc' },
    });

    const expiryCutoff =
      query.expiringWithinDays !== undefined
        ? new Date(now.getTime() + query.expiringWithinDays * 24 * 60 * 60 * 1000)
        : null;

    let enriched = items.map((item) => {
      let usable = new Decimal(0);
      let expired = new Decimal(0);
      let activeLotCount = 0;
      let nearestExpiryAt: Date | null = null;

      for (const lot of item.lots) {
        const remaining = toDecimal(lot.quantity).sub(toDecimal(lot.consumedQty));
        if (remaining.lte(0)) continue;

        const converted = areUnitsCompatible(lot.unit, item.defaultUnit)
          ? convertQuantity(remaining, lot.unit, item.defaultUnit)
          : remaining;

        if (lot.expiryAt && lot.expiryAt <= now) {
          expired = expired.add(converted);
        } else {
          usable = usable.add(converted);
          activeLotCount += 1;
          if (
            lot.expiryAt &&
            (nearestExpiryAt === null || lot.expiryAt < nearestExpiryAt)
          ) {
            nearestExpiryAt = lot.expiryAt;
          }
        }
      }

      const usableStock = roundQuantity(usable).toNumber();
      const expiredStock = roundQuantity(expired).toNumber();
      const minStock = toDecimal(item.minStockQty).toNumber();

      return {
        ...item,
        usableStock,
        expiredStock,
        activeLotCount,
        nearestExpiryAt,
        isLowStock: usableStock < minStock,
      };
    });

    if (query.lowStock) {
      enriched = enriched.filter((i) => i.isLowStock);
    }

    if (expiryCutoff) {
      enriched = enriched.filter(
        (i) => i.nearestExpiryAt !== null && i.nearestExpiryAt <= expiryCutoff,
      );
    }

    const dir = query.sortOrder === 'desc' ? -1 : 1;
    enriched.sort((a, b) => {
      switch (query.sortBy) {
        case 'usableStock':
          return (a.usableStock - b.usableStock) * dir;
        case 'createdAt':
          return (a.createdAt.getTime() - b.createdAt.getTime()) * dir;
        case 'nearestExpiry': {
          const at = a.nearestExpiryAt?.getTime() ?? Number.MAX_SAFE_INTEGER;
          const bt = b.nearestExpiryAt?.getTime() ?? Number.MAX_SAFE_INTEGER;
          return (at - bt) * dir;
        }
        case 'name':
        default:
          return a.name.localeCompare(b.name) * (query.sortOrder === 'desc' ? -1 : 1);
      }
    });

    const total = enriched.length;
    const start = (query.page - 1) * query.limit;
    const paged = enriched.slice(start, start + query.limit);

    return buildPaginatedResponse(paged, total, query.page, query.limit);
  }

  async getItem(householdId: string, itemId: string) {
    const now = new Date();
    const item = await this.prisma.item.findFirst({
      where: { id: itemId, householdId },
      include: {
        lots: {
          include: { store: { select: { id: true, name: true } } },
          orderBy: [{ expiryAt: 'asc' }, { boughtAt: 'asc' }],
        },
        storeMappings: {
          include: {
            store: { select: { id: true, name: true } },
            aisle: { select: { id: true, name: true, sortOrder: true } },
          },
        },
      },
    });

    if (!item) {
      throw new NotFoundException('Inventory item not found');
    }

    let usable = new Decimal(0);
    let expired = new Decimal(0);

    const lots = item.lots.map((lot) => {
      const remaining = toDecimal(lot.quantity).sub(toDecimal(lot.consumedQty));
      const isExpired = lot.expiryAt !== null && lot.expiryAt <= now;
      if (remaining.gt(0)) {
        const converted = areUnitsCompatible(lot.unit, item.defaultUnit)
          ? convertQuantity(remaining, lot.unit, item.defaultUnit)
          : remaining;
        if (isExpired) {
          expired = expired.add(converted);
        } else {
          usable = usable.add(converted);
        }
      }
      return {
        ...lot,
        remainingQty: roundQuantity(remaining).toNumber(),
        isExpired,
      };
    });

    return {
      ...item,
      lots,
      usableStock: roundQuantity(usable).toNumber(),
      expiredStock: roundQuantity(expired).toNumber(),
      isLowStock: usable.lt(toDecimal(item.minStockQty)),
    };
  }

  async updateItem(
    householdId: string,
    actorUserId: string,
    itemId: string,
    dto: UpdateItemDto,
  ) {
    const existing = await this.prisma.item.findFirst({
      where: { id: itemId, householdId },
    });
    if (!existing) {
      throw new NotFoundException('Inventory item not found');
    }

    const normalizedBarcode =
      dto.barcode !== undefined
        ? this.normalizeBarcode(dto.barcode)
        : existing.barcode;

    if (normalizedBarcode && normalizedBarcode !== existing.barcode) {
      const duplicate = await this.prisma.item.findFirst({
        where: {
          householdId,
          barcode: normalizedBarcode,
          id: { not: itemId },
        },
      });
      if (duplicate) {
        throw new ConflictException(
          `Another item in this household already uses barcode ${normalizedBarcode}`,
        );
      }
    }

    const nextMin =
      dto.minStockQty !== undefined
        ? new Decimal(dto.minStockQty)
        : toDecimal(existing.minStockQty);
    const nextMax =
      dto.maxStockQty === null
        ? null
        : dto.maxStockQty !== undefined
          ? new Decimal(dto.maxStockQty)
          : existing.maxStockQty
            ? toDecimal(existing.maxStockQty)
            : null;

    if (nextMax !== null && nextMax.lt(nextMin)) {
      throw new BadRequestException(
        'maxStockQty cannot be less than minStockQty',
      );
    }

    emitHouseholdEvent(householdId, 'inventory.item.updated', { entity: 'Inventory' });
    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.item.update({
        where: { id: itemId },
        data: {
          ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
          ...(dto.brand !== undefined
            ? { brand: dto.brand?.trim() || null }
            : {}),
          ...(dto.barcode !== undefined ? { barcode: normalizedBarcode } : {}),
          ...(dto.category !== undefined
            ? { category: dto.category.trim() || 'Uncategorized' }
            : {}),
          ...(dto.defaultUnit !== undefined
            ? { defaultUnit: dto.defaultUnit }
            : {}),
          ...(dto.minStockQty !== undefined
            ? { minStockQty: nextMin.toDecimalPlaces(3).toNumber() }
            : {}),
          ...(dto.maxStockQty !== undefined
            ? {
                maxStockQty: nextMax
                  ? nextMax.toDecimalPlaces(3).toNumber()
                  : null,
              }
            : {}),
          ...(dto.shelfLifeDays !== undefined
            ? { shelfLifeDays: dto.shelfLifeDays }
            : {}),
          ...(dto.notes !== undefined
            ? { notes: dto.notes?.trim() || null }
            : {}),
          ...(dto.isArchived !== undefined
            ? { isArchived: dto.isArchived }
            : {}),
        },
      });

      await this.activityService.log(
        {
          householdId,
          actorUserId,
          action: 'ITEM_UPDATED',
          entityType: 'Item',
          entityId: itemId,
        },
        tx,
      );

      return updated;
    });
  }

  async deleteItem(
    householdId: string,
    actorUserId: string,
    itemId: string,
    options: { force?: boolean; archive?: boolean } = {},
  ) {
    const item = await this.prisma.item.findFirst({
      where: { id: itemId, householdId },
      include: { lots: true },
    });
    if (!item) {
      throw new NotFoundException('Inventory item not found');
    }

    const activeStockExists = item.lots.some((lot) =>
      toDecimal(lot.quantity).sub(toDecimal(lot.consumedQty)).gt(0),
    );

    if (options.archive) {
      await this.prisma.$transaction(async (tx) => {
        await tx.item.update({
          where: { id: itemId },
          data: { isArchived: true },
        });
        await this.activityService.log(
          {
            householdId,
            actorUserId,
            action: 'ITEM_ARCHIVED',
            entityType: 'Item',
            entityId: itemId,
          },
          tx,
        );
      });
      emitHouseholdEvent(householdId, 'inventory.item.archived', { entity: 'Item', entityId: itemId });
      return { archived: true, id: itemId };
    }

    if (activeStockExists && !options.force) {
      throw new ConflictException(
        'Cannot safely delete item with remaining lot stock. Consume/dispose lots, pass archive=true, or pass force=true.',
      );
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.item.delete({ where: { id: itemId } });
      await this.activityService.log(
        {
          householdId,
          actorUserId,
          action: 'ITEM_DELETED',
          entityType: 'Item',
          entityId: itemId,
          metadata: { name: item.name },
        },
        tx,
      );
    });

    emitHouseholdEvent(householdId, 'inventory.item.deleted', { entity: 'Item', entityId: itemId });
    return { deleted: true, id: itemId };
  }

  async getCategories(householdId: string) {
    const grouped = await this.prisma.item.groupBy({
      by: ['category'],
      where: { householdId, isArchived: false },
      _count: { id: true },
      orderBy: { category: 'asc' },
    });

    return grouped.map((g) => ({
      category: g.category,
      itemCount: g._count.id,
    }));
  }

  async listLotsForItem(householdId: string, itemId: string) {
    const item = await this.prisma.item.findFirst({
      where: { id: itemId, householdId },
      select: { id: true, name: true, defaultUnit: true },
    });
    if (!item) {
      throw new NotFoundException('Inventory item not found');
    }

    const lots = await this.prisma.inventoryLot.findMany({
      where: { itemId },
      include: { store: { select: { id: true, name: true } } },
    });

    const now = new Date();
    const sorted = this.sortLotsFefoFifo(lots);
    return sorted.map((lot) => {
      const remaining = toDecimal(lot.quantity).sub(toDecimal(lot.consumedQty));
      return {
        ...lot,
        remainingQty: roundQuantity(remaining).toNumber(),
        isExpired: lot.expiryAt !== null && lot.expiryAt <= now,
      };
    });
  }

  async addLot(
    householdId: string,
    actorUserId: string,
    itemId: string,
    dto: CreateLotDto,
  ) {
    const item = await this.prisma.item.findFirst({
      where: { id: itemId, householdId },
    });
    if (!item) {
      throw new NotFoundException('Inventory item not found');
    }

    if (!areUnitsCompatible(dto.unit, item.defaultUnit)) {
      throw new UnprocessableEntityException(
        `Unit ${dto.unit} is incompatible with item default unit ${item.defaultUnit}`,
      );
    }

    if (dto.storeId) {
      const store = await this.prisma.store.findFirst({
        where: { id: dto.storeId, householdId },
      });
      if (!store) {
        throw new NotFoundException('Store not found in this household');
      }
    }

    const boughtAt = dto.boughtAt ? new Date(dto.boughtAt) : new Date();
    const expiryAt = dto.expiryAt
      ? new Date(dto.expiryAt)
      : item.shelfLifeDays
        ? new Date(boughtAt.getTime() + item.shelfLifeDays * 24 * 60 * 60 * 1000)
        : null;

    const normalizedQty = convertQuantity(dto.quantity, dto.unit, item.defaultUnit);

    emitHouseholdEvent(householdId, 'inventory.lot.added', { entity: 'Inventory' });
    return this.prisma.$transaction(async (tx) => {
      const lot = await tx.inventoryLot.create({
        data: {
          itemId,
          storeId: dto.storeId ?? null,
          quantity: new Decimal(dto.quantity).toDecimalPlaces(3).toNumber(),
          consumedQty: 0,
          unit: dto.unit,
          unitPrice:
            dto.unitPrice !== undefined
              ? new Decimal(dto.unitPrice).toDecimalPlaces(2).toNumber()
              : null,
          boughtAt,
          expiryAt,
          lotCode: dto.lotCode?.trim() || null,
          notes: dto.notes?.trim() || null,
        },
      });

      await tx.consumptionLog.create({
        data: {
          householdId,
          itemId,
          lotId: lot.id,
          userId: actorUserId,
          type: ConsumptionType.PURCHASE,
          quantity: new Decimal(dto.quantity).toDecimalPlaces(3).toNumber(),
          unit: dto.unit,
          normalizedQuantity: normalizedQty.toDecimalPlaces(6).toNumber(),
          reason: dto.notes?.trim() || 'Lot added',
          recordedAt: boughtAt,
        },
      });

      if (dto.storeId && dto.unitPrice !== undefined) {
        await tx.priceHistory.create({
          data: {
            householdId,
            itemId,
            storeId: dto.storeId,
            price: new Decimal(dto.unitPrice).toDecimalPlaces(2).toNumber(),
            unit: dto.unit,
            quantity: 1,
            source: 'INVENTORY_LOT',
            recordedAt: boughtAt,
          },
        });
      }

      await this.activityService.log(
        {
          householdId,
          actorUserId,
          action: 'INVENTORY_LOT_ADDED',
          entityType: 'InventoryLot',
          entityId: lot.id,
          metadata: {
            itemId,
            itemName: item.name,
            quantity: dto.quantity,
            unit: dto.unit,
          },
        },
        tx,
      );

      return lot;
    });
  }

  async updateLot(
    householdId: string,
    actorUserId: string,
    lotId: string,
    dto: UpdateLotDto,
  ) {
    const lot = await this.prisma.inventoryLot.findFirst({
      where: { id: lotId, item: { householdId } },
      include: { item: true },
    });
    if (!lot) {
      throw new NotFoundException('Inventory lot not found');
    }

    if (dto.quantity !== undefined) {
      const nextQty = new Decimal(dto.quantity);
      const consumed = toDecimal(lot.consumedQty);
      if (nextQty.lt(consumed)) {
        throw new BadRequestException(
          `Lot quantity (${nextQty.toString()}) cannot be less than already consumed quantity (${consumed.toString()})`,
        );
      }
    }

    emitHouseholdEvent(householdId, 'inventory.lot.updated', { entity: 'Inventory' });
    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.inventoryLot.update({
        where: { id: lotId },
        data: {
          ...(dto.quantity !== undefined
            ? { quantity: new Decimal(dto.quantity).toDecimalPlaces(3).toNumber() }
            : {}),
          ...(dto.expiryAt !== undefined
            ? { expiryAt: dto.expiryAt ? new Date(dto.expiryAt) : null }
            : {}),
          ...(dto.lotCode !== undefined
            ? { lotCode: dto.lotCode?.trim() || null }
            : {}),
          ...(dto.notes !== undefined
            ? { notes: dto.notes?.trim() || null }
            : {}),
        },
      });

      await this.activityService.log(
        {
          householdId,
          actorUserId,
          action: 'INVENTORY_LOT_UPDATED',
          entityType: 'InventoryLot',
          entityId: lotId,
        },
        tx,
      );

      return updated;
    });
  }

  async deleteLot(
    householdId: string,
    actorUserId: string,
    lotId: string,
    force = false,
  ) {
    const lot = await this.prisma.inventoryLot.findFirst({
      where: { id: lotId, item: { householdId } },
    });
    if (!lot) {
      throw new NotFoundException('Inventory lot not found');
    }

    if (toDecimal(lot.consumedQty).gt(0) && !force) {
      throw new ConflictException(
        'Cannot delete partially consumed lot without force=true',
      );
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.inventoryLot.delete({ where: { id: lotId } });
      await this.activityService.log(
        {
          householdId,
          actorUserId,
          action: 'INVENTORY_LOT_DELETED',
          entityType: 'InventoryLot',
          entityId: lotId,
        },
        tx,
      );
    });

    emitHouseholdEvent(householdId, 'inventory.lot.deleted', { entity: 'InventoryLot', entityId: lotId });
    return { deleted: true, id: lotId };
  }

  private sortLotsFefoFifo<
    T extends { expiryAt: Date | null; boughtAt: Date; createdAt: Date },
  >(lots: T[]): T[] {
    return [...lots].sort((a, b) => {
      if (a.expiryAt && !b.expiryAt) return -1;
      if (!a.expiryAt && b.expiryAt) return 1;
      if (a.expiryAt && b.expiryAt) {
        const expDiff = a.expiryAt.getTime() - b.expiryAt.getTime();
        if (expDiff !== 0) return expDiff;
      }
      const boughtDiff = a.boughtAt.getTime() - b.boughtAt.getTime();
      if (boughtDiff !== 0) return boughtDiff;
      return a.createdAt.getTime() - b.createdAt.getTime();
    });
  }

  async consumeItem(
    householdId: string,
    actorUserId: string,
    itemId: string,
    dto: ConsumeItemDto,
  ) {
    const now = new Date();
    const consumptionType = dto.type ?? ConsumptionType.CONSUME;

    emitHouseholdEvent(householdId, 'inventory.consumed', { entity: 'Inventory' });
    return this.prisma.$transaction(async (tx) => {
      const item = await tx.item.findFirst({
        where: { id: itemId, householdId },
        include: { lots: true },
      });
      if (!item) {
        throw new NotFoundException('Inventory item not found');
      }

      const requestUnit = dto.unit ?? item.defaultUnit;
      if (!areUnitsCompatible(requestUnit, item.defaultUnit)) {
        throw new UnprocessableEntityException(
          `Unit ${requestUnit} is incompatible with item default unit ${item.defaultUnit}`,
        );
      }

      const requestedQty = new Decimal(dto.quantity);

      // Exclude expired lots from usable inventory (FEFO + FIFO fallback)
      const usableLots = this.sortLotsFefoFifo(
        item.lots.filter((lot) => {
          const remaining = toDecimal(lot.quantity).sub(toDecimal(lot.consumedQty));
          const notExpired = lot.expiryAt === null || lot.expiryAt > now;
          return remaining.gt(0) && notExpired;
        }),
      );

      let totalAvailableInRequestUnit = new Decimal(0);
      for (const lot of usableLots) {
        const remaining = toDecimal(lot.quantity).sub(toDecimal(lot.consumedQty));
        totalAvailableInRequestUnit = totalAvailableInRequestUnit.add(
          convertQuantity(remaining, lot.unit, requestUnit),
        );
      }

      if (totalAvailableInRequestUnit.lt(requestedQty)) {
        throw new BadRequestException(
          `Insufficient usable stock for ${item.name}. Available: ${roundQuantity(totalAvailableInRequestUnit).toString()} ${requestUnit}, requested: ${requestedQty.toString()} ${requestUnit}`,
        );
      }

      let remainingToConsume = requestedQty;
      const allocations: Array<{
        lotId: string;
        consumedInLotUnit: number;
        lotUnit: string;
        expiryAt: Date | null;
      }> = [];

      for (const lot of usableLots) {
        if (remainingToConsume.lte(0)) break;

        const lotRemaining = toDecimal(lot.quantity).sub(
          toDecimal(lot.consumedQty),
        );
        const lotRemainingInReqUnit = convertQuantity(
          lotRemaining,
          lot.unit,
          requestUnit,
        );

        const takeInReqUnit = Decimal.min(
          remainingToConsume,
          lotRemainingInReqUnit,
        );
        const takeInLotUnit = convertQuantity(takeInReqUnit, requestUnit, lot.unit);
        const nextConsumed = Decimal.min(
          toDecimal(lot.quantity),
          toDecimal(lot.consumedQty).add(takeInLotUnit),
        );

        await tx.inventoryLot.update({
          where: { id: lot.id },
          data: {
            consumedQty: nextConsumed.toDecimalPlaces(3).toNumber(),
          },
        });

        const normalizedDelta = convertQuantity(
          takeInLotUnit,
          lot.unit,
          item.defaultUnit,
        );

        await tx.consumptionLog.create({
          data: {
            householdId,
            itemId,
            lotId: lot.id,
            userId: actorUserId,
            type: consumptionType,
            quantity: takeInLotUnit.toDecimalPlaces(3).toNumber(),
            unit: lot.unit,
            normalizedQuantity: normalizedDelta.toDecimalPlaces(6).toNumber(),
            reason: dto.reason?.trim() || null,
            recordedAt: now,
          },
        });

        allocations.push({
          lotId: lot.id,
          consumedInLotUnit: takeInLotUnit.toDecimalPlaces(3).toNumber(),
          lotUnit: lot.unit,
          expiryAt: lot.expiryAt,
        });

        remainingToConsume = remainingToConsume.sub(takeInReqUnit);
      }

      await this.activityService.log(
        {
          householdId,
          actorUserId,
          action:
            consumptionType === ConsumptionType.WASTE
              ? 'INVENTORY_WASTED'
              : 'INVENTORY_CONSUMED',
          entityType: 'Item',
          entityId: itemId,
          metadata: {
            quantity: requestedQty.toNumber(),
            unit: requestUnit,
            allocationsCount: allocations.length,
          },
        },
        tx,
      );

      return {
        itemId,
        consumedQuantity: requestedQty.toNumber(),
        unit: requestUnit,
        type: consumptionType,
        allocations,
      };
    });
  }

  async adjustLot(
    householdId: string,
    actorUserId: string,
    lotId: string,
    dto: AdjustLotDto,
  ) {
    emitHouseholdEvent(householdId, 'inventory.lot.adjusted', { entity: 'Inventory' });
    return this.prisma.$transaction(async (tx) => {
      const lot = await tx.inventoryLot.findFirst({
        where: { id: lotId, item: { householdId } },
        include: { item: true },
      });
      if (!lot) {
        throw new NotFoundException('Inventory lot not found');
      }

      const adjUnit = dto.unit ?? lot.unit;
      if (!areUnitsCompatible(adjUnit, lot.unit)) {
        throw new UnprocessableEntityException(
          `Adjustment unit ${adjUnit} is incompatible with lot unit ${lot.unit}`,
        );
      }

      const deltaInLotUnit = convertQuantity(dto.quantity, adjUnit, lot.unit);
      const currentQty = toDecimal(lot.quantity);
      const currentConsumed = toDecimal(lot.consumedQty);
      const currentRemaining = currentQty.sub(currentConsumed);

      let nextQty = currentQty;
      let nextConsumed = currentConsumed;

      if (dto.type === ConsumptionType.ADJUSTMENT_ADD) {
        nextQty = currentQty.add(deltaInLotUnit);
      } else {
        if (deltaInLotUnit.gt(currentRemaining)) {
          throw new BadRequestException(
            `Adjustment (${roundQuantity(deltaInLotUnit).toString()} ${lot.unit}) exceeds remaining lot quantity (${roundQuantity(currentRemaining).toString()} ${lot.unit})`,
          );
        }
        nextConsumed = currentConsumed.add(deltaInLotUnit);
      }

      const updated = await tx.inventoryLot.update({
        where: { id: lotId },
        data: {
          quantity: nextQty.toDecimalPlaces(3).toNumber(),
          consumedQty: nextConsumed.toDecimalPlaces(3).toNumber(),
        },
      });

      const normalizedQty = convertQuantity(
        deltaInLotUnit,
        lot.unit,
        lot.item.defaultUnit,
      );

      await tx.consumptionLog.create({
        data: {
          householdId,
          itemId: lot.itemId,
          lotId: lot.id,
          userId: actorUserId,
          type: dto.type,
          quantity: deltaInLotUnit.toDecimalPlaces(3).toNumber(),
          unit: lot.unit,
          normalizedQuantity: normalizedQty.toDecimalPlaces(6).toNumber(),
          reason: dto.reason?.trim() || null,
        },
      });

      await this.activityService.log(
        {
          householdId,
          actorUserId,
          action: 'INVENTORY_LOT_ADJUSTED',
          entityType: 'InventoryLot',
          entityId: lotId,
          metadata: {
            type: dto.type,
            quantity: dto.quantity,
            unit: adjUnit,
          },
        },
        tx,
      );

      return {
        ...updated,
        remainingQty: roundQuantity(nextQty.sub(nextConsumed)).toNumber(),
      };
    });
  }

  async getHistory(householdId: string, query: StockHistoryQueryDto) {
    const where: Prisma.ConsumptionLogWhereInput = {
      householdId,
      ...(query.itemId ? { itemId: query.itemId } : {}),
      ...(query.type ? { type: query.type } : {}),
      ...(query.search
        ? {
            OR: [
              { reason: { contains: query.search, mode: 'insensitive' } },
              { item: { name: { contains: query.search, mode: 'insensitive' } } },
            ],
          }
        : {}),
    };

    const [items, total] = await this.prisma.$transaction([
      this.prisma.consumptionLog.findMany({
        where,
        include: {
          item: { select: { id: true, name: true, defaultUnit: true } },
          user: { select: { id: true, name: true, email: true } },
        },
        orderBy: { recordedAt: query.sortOrder },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      this.prisma.consumptionLog.count({ where }),
    ]);

    return buildPaginatedResponse(items, total, query.page, query.limit);
  }

  async getLowStock(householdId: string) {
    return this.calculationService.computeLowStockSuggestions(householdId);
  }

  async getExpiring(householdId: string, days = 7) {
    const buckets = await this.calculationService.computeExpiryBuckets(householdId);
    if (days <= 1) {
      return { expired: buckets.expired, within1Day: buckets.within1Day };
    }
    if (days <= 3) {
      return {
        expired: buckets.expired,
        within1Day: buckets.within1Day,
        within3Days: buckets.within3Days,
      };
    }
    return buckets;
  }
}
