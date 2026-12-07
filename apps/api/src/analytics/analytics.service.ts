import { Injectable } from '@nestjs/common';
import { ConsumptionType, GroceryEntryStatus, GroceryListStatus } from '@prisma/client';
import Decimal from 'decimal.js';
import { toDecimal } from '../common/utils/decimal.util';
import { InventoryCalculationService } from '../inventory/inventory-calculation.service';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class AnalyticsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly calculationService: InventoryCalculationService,
  ) {}

  async getOverview(householdId: string, days = 30) {
    const now = new Date();
    const cutoff = new Date(now.getTime() - days * 24 * 60 * 60 * 1000);

    const [
      snapshots,
      expiryBuckets,
      pendingGroceryCount,
      recentPriceRows,
      recentLogs,
      recipeCount,
      storeCount,
    ] = await Promise.all([
      this.calculationService.computeHouseholdStockSnapshots(householdId, now),
      this.calculationService.computeExpiryBuckets(householdId, now),
      this.prisma.groceryEntry.count({
        where: {
          status: GroceryEntryStatus.PENDING,
          groceryList: { householdId, status: GroceryListStatus.ACTIVE },
        },
      }),
      this.prisma.priceHistory.findMany({
        where: { householdId, recordedAt: { gte: cutoff } },
        select: { price: true },
      }),
      this.prisma.consumptionLog.findMany({
        where: {
          householdId,
          recordedAt: { gte: cutoff },
          type: { in: [ConsumptionType.CONSUME, ConsumptionType.WASTE] },
        },
        select: { type: true, normalizedQuantity: true, quantity: true },
      }),
      this.prisma.recipe.count({ where: { householdId } }),
      this.prisma.store.count({ where: { householdId } }),
    ]);

    const totalSpend = recentPriceRows.reduce(
      (sum, row) => sum.add(toDecimal(row.price)),
      new Decimal(0),
    );

    let consumedTotal = new Decimal(0);
    let wastedTotal = new Decimal(0);
    for (const log of recentLogs) {
      const q = toDecimal(log.normalizedQuantity ?? log.quantity);
      if (log.type === ConsumptionType.WASTE) {
        wastedTotal = wastedTotal.add(q);
      } else {
        consumedTotal = consumedTotal.add(q);
      }
    }

    const totalOutflow = consumedTotal.add(wastedTotal);
    const wasteRatioPct = totalOutflow.gt(0)
      ? wastedTotal.div(totalOutflow).mul(100).toDecimalPlaces(2).toNumber()
      : 0;

    return {
      periodDays: days,
      totalItems: snapshots.length,
      activeLotsCount: snapshots.reduce((acc, s) => acc + s.activeLotCount, 0),
      lowStockItemsCount: snapshots.filter((s) => s.isLowStock).length,
      expiredLotsCount: expiryBuckets.expired.length,
      expiringWithin3DaysCount:
        expiryBuckets.within1Day.length + expiryBuckets.within3Days.length,
      expiringWithin7DaysCount:
        expiryBuckets.within1Day.length +
        expiryBuckets.within3Days.length +
        expiryBuckets.within7Days.length,
      pendingGroceryEntriesCount: pendingGroceryCount,
      recipeCount,
      storeCount,
      recordedSpend: totalSpend.toDecimalPlaces(2).toNumber(),
      wasteRatioPercent: wasteRatioPct,
    };
  }

  async getConsumptionTrends(householdId: string, days = 30) {
    const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
    const logs = await this.prisma.consumptionLog.findMany({
      where: { householdId, recordedAt: { gte: cutoff } },
      include: { item: { select: { id: true, name: true, category: true, defaultUnit: true } } },
      orderBy: { recordedAt: 'asc' },
    });

    const byType: Record<string, number> = {};
    const byItem = new Map<
      string,
      {
        itemId: string;
        itemName: string;
        unit: string;
        consumed: Decimal;
        wasted: Decimal;
        purchased: Decimal;
      }
    >();

    for (const log of logs) {
      byType[log.type] = (byType[log.type] ?? 0) + 1;
      const qty = toDecimal(log.normalizedQuantity ?? log.quantity);
      const entry = byItem.get(log.itemId) ?? {
        itemId: log.itemId,
        itemName: log.item.name,
        unit: log.item.defaultUnit,
        consumed: new Decimal(0),
        wasted: new Decimal(0),
        purchased: new Decimal(0),
      };

      if (log.type === ConsumptionType.CONSUME) entry.consumed = entry.consumed.add(qty);
      else if (log.type === ConsumptionType.WASTE || log.type === ConsumptionType.EXPIRED_DISPOSAL) {
        entry.wasted = entry.wasted.add(qty);
      } else if (log.type === ConsumptionType.PURCHASE) {
        entry.purchased = entry.purchased.add(qty);
      }

      byItem.set(log.itemId, entry);
    }

    const items = [...byItem.values()].map((i) => ({
      itemId: i.itemId,
      itemName: i.itemName,
      unit: i.unit,
      consumed: i.consumed.toDecimalPlaces(3).toNumber(),
      wasted: i.wasted.toDecimalPlaces(3).toNumber(),
      purchased: i.purchased.toDecimalPlaces(3).toNumber(),
    }));

    return {
      periodDays: days,
      eventCountsByType: byType,
      items,
    };
  }

  async getSpendBreakdown(householdId: string, days = 30) {
    const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
    const prices = await this.prisma.priceHistory.findMany({
      where: { householdId, recordedAt: { gte: cutoff } },
      include: {
        store: { select: { id: true, name: true } },
        item: { select: { id: true, category: true } },
      },
    });

    const byStore = new Map<string, { storeId: string; storeName: string; total: Decimal; count: number }>();
    const byCategory = new Map<string, { category: string; total: Decimal; count: number }>();
    let grandTotal = new Decimal(0);

    for (const p of prices) {
      const val = toDecimal(p.price);
      grandTotal = grandTotal.add(val);

      const s = byStore.get(p.storeId) ?? {
        storeId: p.storeId,
        storeName: p.store.name,
        total: new Decimal(0),
        count: 0,
      };
      s.total = s.total.add(val);
      s.count += 1;
      byStore.set(p.storeId, s);

      const cat = p.item.category;
      const c = byCategory.get(cat) ?? { category: cat, total: new Decimal(0), count: 0 };
      c.total = c.total.add(val);
      c.count += 1;
      byCategory.set(cat, c);
    }

    return {
      periodDays: days,
      totalSpend: grandTotal.toDecimalPlaces(2).toNumber(),
      byStore: [...byStore.values()].map((s) => ({
        storeId: s.storeId,
        storeName: s.storeName,
        totalSpend: s.total.toDecimalPlaces(2).toNumber(),
        observations: s.count,
      })),
      byCategory: [...byCategory.values()].map((c) => ({
        category: c.category,
        totalSpend: c.total.toDecimalPlaces(2).toNumber(),
        observations: c.count,
      })),
    };
  }

  async getCategoryBreakdown(householdId: string) {
    const snapshots = await this.calculationService.computeHouseholdStockSnapshots(householdId);
    const map = new Map<
      string,
      { category: string; itemCount: number; lowStockCount: number; activeLots: number }
    >();

    for (const s of snapshots) {
      const cur = map.get(s.category) ?? {
        category: s.category,
        itemCount: 0,
        lowStockCount: 0,
        activeLots: 0,
      };
      cur.itemCount += 1;
      if (s.isLowStock) cur.lowStockCount += 1;
      cur.activeLots += s.activeLotCount;
      map.set(s.category, cur);
    }

    return [...map.values()].sort((a, b) => a.category.localeCompare(b.category));
  }
}
