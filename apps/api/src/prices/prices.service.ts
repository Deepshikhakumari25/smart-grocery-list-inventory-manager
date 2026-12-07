import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import Decimal from 'decimal.js';
import { buildPaginatedResponse } from '../common/dto/pagination.dto';
import {
  areUnitsCompatible,
  convertQuantity,
} from '../common/units/unit-converter';
import { toDecimal } from '../common/utils/decimal.util';
import { PrismaService } from '../prisma/prisma.service';
import { PriceHistoryQueryDto, RecordPriceDto } from './dto/prices.dto';

@Injectable()
export class PricesService {
  constructor(private readonly prisma: PrismaService) {}

  async recordPrice(householdId: string, dto: RecordPriceDto) {
    const [household, item, store] = await Promise.all([
      this.prisma.household.findUnique({
        where: { id: householdId },
        select: { currency: true },
      }),
      this.prisma.item.findFirst({ where: { id: dto.itemId, householdId } }),
      this.prisma.store.findFirst({ where: { id: dto.storeId, householdId } }),
    ]);

    if (!item) throw new NotFoundException('Item not found in this household');
    if (!store) throw new NotFoundException('Store not found in this household');

    return this.prisma.priceHistory.create({
      data: {
        householdId,
        itemId: dto.itemId,
        storeId: dto.storeId,
        price: new Decimal(dto.price).toDecimalPlaces(2).toNumber(),
        unit: dto.unit ?? item.defaultUnit,
        quantity: dto.quantity
          ? new Decimal(dto.quantity).toDecimalPlaces(3).toNumber()
          : 1,
        currency: (dto.currency ?? household?.currency ?? 'USD').toUpperCase(),
        source: dto.source ?? 'MANUAL',
        recordedAt: dto.recordedAt ? new Date(dto.recordedAt) : new Date(),
      },
      include: {
        store: { select: { id: true, name: true } },
        item: { select: { id: true, name: true, defaultUnit: true } },
      },
    });
  }

  async getItemPriceHistory(
    householdId: string,
    itemId: string,
    query: PriceHistoryQueryDto,
  ) {
    const item = await this.prisma.item.findFirst({
      where: { id: itemId, householdId },
    });
    if (!item) throw new NotFoundException('Item not found in this household');

    const where: Prisma.PriceHistoryWhereInput = {
      householdId,
      itemId,
      ...(query.storeId ? { storeId: query.storeId } : {}),
    };

    const [records, total] = await this.prisma.$transaction([
      this.prisma.priceHistory.findMany({
        where,
        include: { store: { select: { id: true, name: true, location: true } } },
        orderBy: { recordedAt: query.sortOrder },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      this.prisma.priceHistory.count({ where }),
    ]);

    return buildPaginatedResponse(records, total, query.page, query.limit);
  }

  async compareItemPricesAcrossStores(householdId: string, itemId: string) {
    const item = await this.prisma.item.findFirst({
      where: { id: itemId, householdId },
      select: { id: true, name: true, defaultUnit: true },
    });
    if (!item) throw new NotFoundException('Item not found in this household');

    const records = await this.prisma.priceHistory.findMany({
      where: { householdId, itemId },
      include: { store: { select: { id: true, name: true, location: true } } },
      orderBy: { recordedAt: 'desc' },
    });

    const byStore = new Map<
      string,
      {
        storeId: string;
        storeName: string;
        location: string | null;
        currency: string;
        latestPrice: number;
        latestNormalizedUnitPrice: number | null;
        latestRecordedAt: Date;
        minPrice: number;
        maxPrice: number;
        avgPrice: number;
        sampleCount: number;
        prices: Decimal[];
      }
    >();

    for (const rec of records) {
      const priceDec = toDecimal(rec.price);
      let normalizedPerDefault: number | null = null;
      const qtyDec = rec.quantity ? toDecimal(rec.quantity) : new Decimal(1);
      const recUnit = rec.unit ?? item.defaultUnit;

      if (qtyDec.gt(0) && areUnitsCompatible(recUnit, item.defaultUnit)) {
        const qtyInDefault = convertQuantity(qtyDec, recUnit, item.defaultUnit);
        if (qtyInDefault.gt(0)) {
          normalizedPerDefault = priceDec
            .div(qtyInDefault)
            .toDecimalPlaces(2)
            .toNumber();
        }
      }

      const existing = byStore.get(rec.storeId);
      if (!existing) {
        byStore.set(rec.storeId, {
          storeId: rec.storeId,
          storeName: rec.store.name,
          location: rec.store.location,
          currency: rec.currency,
          latestPrice: priceDec.toNumber(),
          latestNormalizedUnitPrice: normalizedPerDefault,
          latestRecordedAt: rec.recordedAt,
          minPrice: priceDec.toNumber(),
          maxPrice: priceDec.toNumber(),
          avgPrice: priceDec.toNumber(),
          sampleCount: 1,
          prices: [priceDec],
        });
      } else {
        existing.prices.push(priceDec);
        existing.sampleCount += 1;
        existing.minPrice = Math.min(existing.minPrice, priceDec.toNumber());
        existing.maxPrice = Math.max(existing.maxPrice, priceDec.toNumber());
      }
    }

    const comparisons = [...byStore.values()].map((s) => {
      const sum = s.prices.reduce((acc, p) => acc.add(p), new Decimal(0));
      const avg = sum.div(s.prices.length).toDecimalPlaces(2).toNumber();
      const { prices: _omit, ...rest } = s;
      return { ...rest, avgPrice: avg };
    });

    comparisons.sort((a, b) => {
      const ap = a.latestNormalizedUnitPrice ?? a.latestPrice;
      const bp = b.latestNormalizedUnitPrice ?? b.latestPrice;
      return ap - bp;
    });

    return {
      item,
      cheapestStore: comparisons[0] ?? null,
      stores: comparisons,
    };
  }

  async compareGroceryListCost(householdId: string, groceryListId: string) {
    const list = await this.prisma.groceryList.findFirst({
      where: { id: groceryListId, householdId },
      include: {
        entries: {
          where: { status: 'PENDING', itemId: { not: null } },
          include: { item: { select: { id: true, name: true, defaultUnit: true } } },
        },
      },
    });
    if (!list) {
      throw new NotFoundException('Grocery list not found');
    }

    const stores = await this.prisma.store.findMany({
      where: { householdId },
      select: { id: true, name: true, location: true },
    });

    const itemIds = list.entries
      .map((e) => e.itemId)
      .filter((id): id is string => Boolean(id));

    const latestPrices = await this.prisma.priceHistory.findMany({
      where: { householdId, itemId: { in: itemIds } },
      orderBy: { recordedAt: 'desc' },
    });

    const latestMap = new Map<string, typeof latestPrices[number]>();
    for (const p of latestPrices) {
      const key = `${p.storeId}:${p.itemId}`;
      if (!latestMap.has(key)) {
        latestMap.set(key, p);
      }
    }

    const storeTotals = stores.map((store) => {
      let totalEstimatedCost = new Decimal(0);
      let pricedItemsCount = 0;

      for (const entry of list.entries) {
        if (!entry.itemId || !entry.item) continue;
        const priceRec = latestMap.get(`${store.id}:${entry.itemId}`);
        if (!priceRec) continue;

        const recQty = priceRec.quantity ? toDecimal(priceRec.quantity) : new Decimal(1);
        const recUnit = priceRec.unit ?? entry.item.defaultUnit;

        if (recQty.gt(0) && areUnitsCompatible(entry.unit, recUnit)) {
          const entryInRecUnit = convertQuantity(
            toDecimal(entry.quantity),
            entry.unit,
            recUnit,
          );
          const cost = toDecimal(priceRec.price).div(recQty).mul(entryInRecUnit);
          totalEstimatedCost = totalEstimatedCost.add(cost);
          pricedItemsCount += 1;
        }
      }

      return {
        storeId: store.id,
        storeName: store.name,
        location: store.location,
        pricedItemsCount,
        totalPendingItems: list.entries.length,
        estimatedTotalCost: totalEstimatedCost.toDecimalPlaces(2).toNumber(),
      };
    });

    storeTotals.sort((a, b) => {
      if (b.pricedItemsCount !== a.pricedItemsCount) {
        return b.pricedItemsCount - a.pricedItemsCount;
      }
      return a.estimatedTotalCost - b.estimatedTotalCost;
    });

    return {
      groceryListId: list.id,
      groceryListName: list.name,
      stores: storeTotals,
    };
  }
}
