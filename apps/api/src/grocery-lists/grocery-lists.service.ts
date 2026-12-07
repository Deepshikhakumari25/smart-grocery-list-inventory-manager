import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  ConsumptionType,
  GroceryEntrySource,
  GroceryEntryStatus,
  Prisma,
  Unit,
} from '@prisma/client';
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
  AddGroceryEntryDto,
  BulkReceiveGroceryDto,
  CheckGroceryEntryDto,
  CreateGroceryListDto,
  GroceryListDetailQueryDto,
  GroceryListQueryDto,
  QuickAddGroceryEntryDto,
  ReceiveGroceryEntryDto,
  UpdateGroceryEntryDto,
  UpdateGroceryListDto,
} from './dto/grocery-lists.dto';

@Injectable()
export class GroceryListsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly activityService: ActivityService,
  ) {}

  async createList(
    householdId: string,
    userId: string,
    dto: CreateGroceryListDto,
  ) {
    emitHouseholdEvent(householdId, 'grocery.list.created', { entity: 'GroceryList' });
    return this.prisma.$transaction(async (tx) => {
      const list = await tx.groceryList.create({
        data: {
          householdId,
          name: dto.name.trim(),
          createdById: userId,
        },
      });

      await this.activityService.log(
        {
          householdId,
          actorUserId: userId,
          action: 'GROCERY_LIST_CREATED',
          entityType: 'GroceryList',
          entityId: list.id,
          metadata: { name: list.name },
        },
        tx,
      );

      return list;
    });
  }

  async listLists(householdId: string, query: GroceryListQueryDto) {
    const where: Prisma.GroceryListWhereInput = {
      householdId,
      ...(query.status ? { status: query.status } : {}),
      ...(query.search
        ? { name: { contains: query.search, mode: 'insensitive' } }
        : {}),
    };

    const [lists, total] = await this.prisma.$transaction([
      this.prisma.groceryList.findMany({
        where,
        include: {
          _count: { select: { entries: true } },
        },
        orderBy: { updatedAt: query.sortOrder },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      this.prisma.groceryList.count({ where }),
    ]);

    return buildPaginatedResponse(lists, total, query.page, query.limit);
  }

  async getListDetail(
    householdId: string,
    listId: string,
    query: GroceryListDetailQueryDto = {},
  ) {
    const list = await this.prisma.groceryList.findFirst({
      where: { id: listId, householdId },
      include: {
        entries: {
          include: {
            item: {
              select: {
                id: true,
                name: true,
                brand: true,
                category: true,
                defaultUnit: true,
              },
            },
            addedByUser: { select: { id: true, name: true } },
            checkedBy: { select: { id: true, name: true } },
            purchasedBy: { select: { id: true, name: true } },
          },
          orderBy: [{ status: 'asc' }, { checked: 'asc' }, { createdAt: 'asc' }],
        },
      },
    });

    if (!list) {
      throw new NotFoundException('Grocery list not found');
    }

    let aisleMap = new Map<
      string,
      { aisleName: string; sortOrder: number }
    >();
    if (query.storeId) {
      const store = await this.prisma.store.findFirst({
        where: { id: query.storeId, householdId },
      });
      if (!store) {
        throw new NotFoundException('Store not found in this household');
      }
      const mappings = await this.prisma.storeItemMapping.findMany({
        where: { storeId: query.storeId },
        include: { aisle: true },
      });
      for (const m of mappings) {
        if (m.aisle) {
          aisleMap.set(m.itemId, {
            aisleName: m.aisle.name,
            sortOrder: m.aisle.sortOrder,
          });
        }
      }
    }

    const enrichedEntries = list.entries.map((entry) => {
      const aisleInfo = entry.itemId ? aisleMap.get(entry.itemId) : undefined;
      return {
        ...entry,
        displayName: entry.item?.name ?? entry.customText ?? 'Unnamed item',
        resolvedCategory:
          entry.category ?? entry.item?.category ?? 'Uncategorized',
        aisle: aisleInfo?.aisleName ?? 'Unassigned Aisle',
        aisleSortOrder: aisleInfo?.sortOrder ?? 9999,
      };
    });

    const groupBy = query.groupBy ?? 'category';
    const grouped: Record<string, typeof enrichedEntries> = {};

    if (groupBy === 'aisle') {
      const sorted = [...enrichedEntries].sort(
        (a, b) => a.aisleSortOrder - b.aisleSortOrder,
      );
      for (const entry of sorted) {
        grouped[entry.aisle] = grouped[entry.aisle] ?? [];
        grouped[entry.aisle].push(entry);
      }
    } else if (groupBy === 'status') {
      for (const entry of enrichedEntries) {
        const key = entry.status;
        grouped[key] = grouped[key] ?? [];
        grouped[key].push(entry);
      }
    } else {
      for (const entry of enrichedEntries) {
        const key = entry.resolvedCategory;
        grouped[key] = grouped[key] ?? [];
        grouped[key].push(entry);
      }
    }

    return {
      ...list,
      entries: enrichedEntries,
      groupedEntries: grouped,
    };
  }

  async updateList(
    householdId: string,
    userId: string,
    listId: string,
    dto: UpdateGroceryListDto,
  ) {
    const existing = await this.prisma.groceryList.findFirst({
      where: { id: listId, householdId },
    });
    if (!existing) {
      throw new NotFoundException('Grocery list not found');
    }

    emitHouseholdEvent(householdId, 'grocery.list.updated', { entity: 'GroceryList' });
    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.groceryList.update({
        where: { id: listId },
        data: {
          ...(dto.name ? { name: dto.name.trim() } : {}),
          ...(dto.status ? { status: dto.status } : {}),
        },
      });

      await this.activityService.log(
        {
          householdId,
          actorUserId: userId,
          action: 'GROCERY_LIST_UPDATED',
          entityType: 'GroceryList',
          entityId: listId,
        },
        tx,
      );

      return updated;
    });
  }

  async deleteList(householdId: string, userId: string, listId: string) {
    const existing = await this.prisma.groceryList.findFirst({
      where: { id: listId, householdId },
    });
    if (!existing) {
      throw new NotFoundException('Grocery list not found');
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.groceryList.delete({ where: { id: listId } });
      await this.activityService.log(
        {
          householdId,
          actorUserId: userId,
          action: 'GROCERY_LIST_DELETED',
          entityType: 'GroceryList',
          entityId: listId,
          metadata: { name: existing.name },
        },
        tx,
      );
    });

    emitHouseholdEvent(householdId, 'grocery.list.deleted', { entity: 'GroceryList', entityId: listId });
    return { deleted: true, id: listId };
  }

  async searchProducts(householdId: string, queryText: string) {
    const q = (queryText ?? '').trim();
    return this.prisma.item.findMany({
      where: {
        householdId,
        isArchived: false,
        ...(q
          ? {
              OR: [
                { name: { contains: q, mode: 'insensitive' } },
                { brand: { contains: q, mode: 'insensitive' } },
                { barcode: { contains: q, mode: 'insensitive' } },
              ],
            }
          : {}),
      },
      select: {
        id: true,
        name: true,
        brand: true,
        category: true,
        defaultUnit: true,
      },
      take: 25,
      orderBy: { name: 'asc' },
    });
  }

  async addEntry(
    householdId: string,
    userId: string,
    listId: string,
    dto: AddGroceryEntryDto,
  ) {
    const list = await this.prisma.groceryList.findFirst({
      where: { id: listId, householdId },
    });
    if (!list) {
      throw new NotFoundException('Grocery list not found');
    }

    if (!dto.itemId && (!dto.customText || !dto.customText.trim())) {
      throw new BadRequestException(
        'Either itemId or customText must be provided',
      );
    }

    let linkedItem: {
      id: string;
      name: string;
      category: string;
      defaultUnit: Unit;
    } | null = null;

    if (dto.itemId) {
      linkedItem = await this.prisma.item.findFirst({
        where: { id: dto.itemId, householdId },
        select: { id: true, name: true, category: true, defaultUnit: true },
      });
      if (!linkedItem) {
        throw new NotFoundException('Inventory item not found in this household');
      }
    }

    const entryUnit = dto.unit ?? linkedItem?.defaultUnit ?? Unit.PIECE;
    if (linkedItem && !areUnitsCompatible(entryUnit, linkedItem.defaultUnit)) {
      throw new UnprocessableEntityException(
        `Unit ${entryUnit} is incompatible with item default unit ${linkedItem.defaultUnit}`,
      );
    }

    const quantity = new Decimal(dto.quantity ?? 1);
    const normalizedCustom = dto.customText?.trim() || null;

    emitHouseholdEvent(householdId, 'grocery.entry.added', { entity: 'GroceryList' });
    return this.prisma.$transaction(async (tx) => {
      const existingPending = linkedItem
        ? await tx.groceryEntry.findFirst({
            where: {
              groceryListId: listId,
              itemId: linkedItem.id,
              status: GroceryEntryStatus.PENDING,
            },
          })
        : await tx.groceryEntry.findFirst({
            where: {
              groceryListId: listId,
              itemId: null,
              status: GroceryEntryStatus.PENDING,
              customText: {
                equals: normalizedCustom ?? '',
                mode: 'insensitive',
              },
            },
          });

      if (existingPending) {
        if (!dto.mergeDuplicates) {
          throw new ConflictException(
            'A pending grocery entry for this item already exists on the list',
          );
        }

        if (!areUnitsCompatible(entryUnit, existingPending.unit)) {
          throw new UnprocessableEntityException(
            `Cannot merge duplicate entry with incompatible units (${entryUnit} vs ${existingPending.unit})`,
          );
        }

        const addedInExistingUnit = convertQuantity(
          quantity,
          entryUnit,
          existingPending.unit,
        );
        const mergedQty = toDecimal(existingPending.quantity).add(
          addedInExistingUnit,
        );

        return tx.groceryEntry.update({
          where: { id: existingPending.id },
          data: {
            quantity: roundQuantity(mergedQty).toNumber(),
            ...(dto.neededBy ? { neededBy: new Date(dto.neededBy) } : {}),
          },
          include: {
            item: { select: { id: true, name: true, category: true, defaultUnit: true } },
          },
        });
      }

      const created = await tx.groceryEntry.create({
        data: {
          groceryListId: listId,
          itemId: linkedItem?.id ?? null,
          customText: linkedItem ? null : normalizedCustom,
          category: dto.category?.trim() ?? linkedItem?.category ?? 'Uncategorized',
          quantity: roundQuantity(quantity).toNumber(),
          unit: entryUnit,
          status: GroceryEntryStatus.PENDING,
          checked: false,
          neededBy: dto.neededBy ? new Date(dto.neededBy) : null,
          source: dto.source ?? GroceryEntrySource.MANUAL,
          addedBy: userId,
          notes: dto.notes?.trim() || null,
        },
        include: {
          item: { select: { id: true, name: true, category: true, defaultUnit: true } },
        },
      });

      await this.activityService.log(
        {
          householdId,
          actorUserId: userId,
          action: 'GROCERY_ENTRY_ADDED',
          entityType: 'GroceryEntry',
          entityId: created.id,
          metadata: {
            listId,
            label: linkedItem?.name ?? normalizedCustom,
            quantity: quantity.toNumber(),
            unit: entryUnit,
          },
        },
        tx,
      );

      return created;
    });
  }

  async quickAdd(
    householdId: string,
    userId: string,
    listId: string,
    dto: QuickAddGroceryEntryDto,
  ) {
    const text = dto.text.trim();
    const matchedItem = await this.prisma.item.findFirst({
      where: {
        householdId,
        isArchived: false,
        name: { equals: text, mode: 'insensitive' },
      },
      select: { id: true, defaultUnit: true },
    });

    return this.addEntry(householdId, userId, listId, {
      itemId: matchedItem?.id,
      customText: matchedItem ? undefined : text,
      quantity: dto.quantity ?? 1,
      unit: dto.unit ?? matchedItem?.defaultUnit ?? Unit.PIECE,
      source: GroceryEntrySource.QUICK_ADD,
      mergeDuplicates: true,
    });
  }

  async updateEntry(
    householdId: string,
    listId: string,
    entryId: string,
    dto: UpdateGroceryEntryDto,
  ) {
    const entry = await this.prisma.groceryEntry.findFirst({
      where: {
        id: entryId,
        groceryListId: listId,
        groceryList: { householdId },
      },
      include: { item: true },
    });
    if (!entry) {
      throw new NotFoundException('Grocery entry not found');
    }

    if (
      dto.unit &&
      entry.item &&
      !areUnitsCompatible(dto.unit, entry.item.defaultUnit)
    ) {
      throw new UnprocessableEntityException(
        `Unit ${dto.unit} is incompatible with item default unit ${entry.item.defaultUnit}`,
      );
    }

    emitHouseholdEvent(householdId, 'grocery.entry.updated', { entity: 'GroceryEntry', entityId: entryId });
    return this.prisma.groceryEntry.update({
      where: { id: entryId },
      data: {
        ...(dto.customText !== undefined
          ? { customText: dto.customText.trim() || null }
          : {}),
        ...(dto.category !== undefined ? { category: dto.category.trim() } : {}),
        ...(dto.quantity !== undefined
          ? { quantity: roundQuantity(dto.quantity).toNumber() }
          : {}),
        ...(dto.unit !== undefined ? { unit: dto.unit } : {}),
        ...(dto.status !== undefined ? { status: dto.status } : {}),
        ...(dto.neededBy !== undefined
          ? { neededBy: dto.neededBy ? new Date(dto.neededBy) : null }
          : {}),
        ...(dto.notes !== undefined
          ? { notes: dto.notes?.trim() || null }
          : {}),
      },
    });
  }

  async removeEntry(
    householdId: string,
    userId: string,
    listId: string,
    entryId: string,
  ) {
    const entry = await this.prisma.groceryEntry.findFirst({
      where: {
        id: entryId,
        groceryListId: listId,
        groceryList: { householdId },
      },
    });
    if (!entry) {
      throw new NotFoundException('Grocery entry not found');
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.groceryEntry.delete({ where: { id: entryId } });
      await this.activityService.log(
        {
          householdId,
          actorUserId: userId,
          action: 'GROCERY_ENTRY_REMOVED',
          entityType: 'GroceryEntry',
          entityId: entryId,
          metadata: { listId },
        },
        tx,
      );
    });

    emitHouseholdEvent(householdId, 'grocery.entry.deleted', { entity: 'GroceryEntry', entityId: entryId });
    return { deleted: true, id: entryId };
  }

  // Checking an entry strictly updates list UI state and NEVER modifies inventory stock
  async checkEntry(
    householdId: string,
    userId: string,
    listId: string,
    entryId: string,
    dto: CheckGroceryEntryDto,
  ) {
    const entry = await this.prisma.groceryEntry.findFirst({
      where: {
        id: entryId,
        groceryListId: listId,
        groceryList: { householdId },
      },
    });
    if (!entry) {
      throw new NotFoundException('Grocery entry not found');
    }

    emitHouseholdEvent(householdId, 'grocery.entry.checked', { entity: 'GroceryList' });
    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.groceryEntry.update({
        where: { id: entryId },
        data: {
          checked: dto.checked,
          checkedAt: dto.checked ? new Date() : null,
          checkedById: dto.checked ? userId : null,
        },
      });

      await this.activityService.log(
        {
          householdId,
          actorUserId: userId,
          action: dto.checked ? 'GROCERY_ENTRY_CHECKED' : 'GROCERY_ENTRY_UNCHECKED',
          entityType: 'GroceryEntry',
          entityId: entryId,
          metadata: { listId },
        },
        tx,
      );

      return updated;
    });
  }

  // Separate explicit receive-purchase action creates inventory lots & price history
  async receiveEntryPurchase(
    householdId: string,
    userId: string,
    listId: string,
    entryId: string,
    dto: ReceiveGroceryEntryDto,
  ) {
    emitHouseholdEvent(householdId, 'grocery.entry.received', { entity: 'GroceryList' });
    return this.prisma.$transaction(async (tx) => {
      const entry = await tx.groceryEntry.findFirst({
        where: {
          id: entryId,
          groceryListId: listId,
          groceryList: { householdId },
        },
        include: { item: true },
      });
      if (!entry) {
        throw new NotFoundException('Grocery entry not found');
      }
      if (entry.status === GroceryEntryStatus.PURCHASED) {
        throw new ConflictException('This grocery entry has already been received');
      }

      if (dto.storeId) {
        const store = await tx.store.findFirst({
          where: { id: dto.storeId, householdId },
        });
        if (!store) {
          throw new NotFoundException('Store not found in this household');
        }
      }

      let item = entry.item;
      if (!item && dto.createItemIfMissing) {
        const name = entry.customText?.trim() || 'Purchased Item';
        item = await tx.item.create({
          data: {
            householdId,
            name,
            category: entry.category ?? 'Uncategorized',
            defaultUnit: dto.unit ?? entry.unit,
          },
        });
      }

      const receiveQty = new Decimal(dto.quantity ?? entry.quantity);
      const receiveUnit = dto.unit ?? entry.unit;
      const now = new Date();

      let createdLot = null;
      if (item) {
        if (!areUnitsCompatible(receiveUnit, item.defaultUnit)) {
          throw new UnprocessableEntityException(
            `Received unit ${receiveUnit} is incompatible with item unit ${item.defaultUnit}`,
          );
        }

        const expiryAt = dto.expiryAt
          ? new Date(dto.expiryAt)
          : item.shelfLifeDays
            ? new Date(now.getTime() + item.shelfLifeDays * 24 * 60 * 60 * 1000)
            : null;

        createdLot = await tx.inventoryLot.create({
          data: {
            itemId: item.id,
            storeId: dto.storeId ?? null,
            quantity: roundQuantity(receiveQty).toNumber(),
            consumedQty: 0,
            unit: receiveUnit,
            unitPrice:
              dto.unitPrice !== undefined
                ? new Decimal(dto.unitPrice).toDecimalPlaces(2).toNumber()
                : null,
            boughtAt: now,
            expiryAt,
            notes: dto.notes?.trim() || `Purchased from grocery list`,
          },
        });

        const normalizedQty = convertQuantity(
          receiveQty,
          receiveUnit,
          item.defaultUnit,
        );
        await tx.consumptionLog.create({
          data: {
            householdId,
            itemId: item.id,
            lotId: createdLot.id,
            userId,
            type: ConsumptionType.PURCHASE,
            quantity: roundQuantity(receiveQty).toNumber(),
            unit: receiveUnit,
            normalizedQuantity: normalizedQty.toDecimalPlaces(6).toNumber(),
            reason: 'Received from grocery list',
            recordedAt: now,
          },
        });

        if (dto.storeId && dto.unitPrice !== undefined) {
          await tx.priceHistory.create({
            data: {
              householdId,
              itemId: item.id,
              storeId: dto.storeId,
              price: new Decimal(dto.unitPrice).toDecimalPlaces(2).toNumber(),
              unit: receiveUnit,
              quantity: 1,
              source: 'GROCERY_PURCHASE',
              recordedAt: now,
            },
          });
        }
      }

      const updatedEntry = await tx.groceryEntry.update({
        where: { id: entryId },
        data: {
          itemId: item?.id ?? entry.itemId,
          checked: true,
          checkedAt: entry.checkedAt ?? now,
          checkedById: entry.checkedById ?? userId,
          status: GroceryEntryStatus.PURCHASED,
          purchasedAt: now,
          purchasedById: userId,
        },
      });

      await this.activityService.log(
        {
          householdId,
          actorUserId: userId,
          action: 'GROCERY_ENTRY_RECEIVED',
          entityType: 'GroceryEntry',
          entityId: entryId,
          metadata: {
            listId,
            lotCreatedId: createdLot?.id ?? null,
            quantity: receiveQty.toNumber(),
            unit: receiveUnit,
          },
        },
        tx,
      );

      return {
        entry: updatedEntry,
        createdLot,
      };
    });
  }

  async bulkReceivePurchased(
    householdId: string,
    userId: string,
    listId: string,
    dto: BulkReceiveGroceryDto,
  ) {
    const entries = await this.prisma.groceryEntry.findMany({
      where: {
        groceryListId: listId,
        groceryList: { householdId },
        status: GroceryEntryStatus.PENDING,
        ...(dto.entryIds && dto.entryIds.length > 0
          ? { id: { in: dto.entryIds } }
          : { checked: true }),
      },
      select: { id: true },
    });

    const results = [];
    for (const e of entries) {
      const res = await this.receiveEntryPurchase(
        householdId,
        userId,
        listId,
        e.id,
        { storeId: dto.storeId },
      );
      results.push(res);
    }

    return { receivedCount: results.length, results };
  }
}
