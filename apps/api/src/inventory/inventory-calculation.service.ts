import { Injectable } from '@nestjs/common';
import {
  ConsumptionType,
  GroceryEntryStatus,
  GroceryListStatus,
  Unit,
} from '@prisma/client';
import Decimal from 'decimal.js';
import {
  areUnitsCompatible,
  convertQuantity,
  roundQuantity,
} from '../common/units/unit-converter';
import { toDecimal } from '../common/utils/decimal.util';
import { PrismaService } from '../prisma/prisma.service';
import {
  ForecastingProvider,
  RestockForecastResult,
  StatisticalForecastingProvider,
} from './forecasting.provider';

export interface ItemStockSnapshot {
  itemId: string;
  name: string;
  brand: string | null;
  category: string;
  defaultUnit: Unit;
  minStockQty: number;
  maxStockQty: number | null;
  usableStock: number;
  expiredStock: number;
  pendingGroceryQty: number;
  recommendedRestockQty: number;
  isLowStock: boolean;
  activeLotCount: number;
  nearestExpiryAt: Date | null;
}

export interface ExpiringLotInfo {
  lotId: string;
  itemId: string;
  itemName: string;
  category: string;
  remainingQty: number;
  unit: Unit;
  expiryAt: Date;
  daysUntilExpiry: number;
}

export interface ExpiryBuckets {
  expired: ExpiringLotInfo[];
  within1Day: ExpiringLotInfo[];
  within3Days: ExpiringLotInfo[];
  within7Days: ExpiringLotInfo[];
}

@Injectable()
export class InventoryCalculationService {
  private readonly forecastingProvider: ForecastingProvider =
    new StatisticalForecastingProvider();

  constructor(private readonly prisma: PrismaService) {}

  async computeHouseholdStockSnapshots(
    householdId: string,
    now: Date = new Date(),
  ): Promise<ItemStockSnapshot[]> {
    const items = await this.prisma.item.findMany({
      where: { householdId, isArchived: false },
      include: {
        lots: true,
        groceryEntries: {
          where: {
            status: GroceryEntryStatus.PENDING,
            groceryList: { status: GroceryListStatus.ACTIVE },
          },
          select: { quantity: true, unit: true },
        },
      },
      orderBy: { name: 'asc' },
    });

    return items.map((item) => {
      let usable = new Decimal(0);
      let expired = new Decimal(0);
      let activeLotCount = 0;
      let nearestExpiryAt: Date | null = null;

      for (const lot of item.lots) {
        const remaining = toDecimal(lot.quantity).sub(toDecimal(lot.consumedQty));
        if (remaining.lte(0)) continue;

        const convertedRemaining = areUnitsCompatible(lot.unit, item.defaultUnit)
          ? convertQuantity(remaining, lot.unit, item.defaultUnit)
          : remaining;

        const isExpired = lot.expiryAt !== null && lot.expiryAt <= now;
        if (isExpired) {
          expired = expired.add(convertedRemaining);
        } else {
          usable = usable.add(convertedRemaining);
          activeLotCount += 1;
          if (
            lot.expiryAt !== null &&
            (nearestExpiryAt === null || lot.expiryAt < nearestExpiryAt)
          ) {
            nearestExpiryAt = lot.expiryAt;
          }
        }
      }

      let pendingGrocery = new Decimal(0);
      for (const entry of item.groceryEntries) {
        if (areUnitsCompatible(entry.unit, item.defaultUnit)) {
          pendingGrocery = pendingGrocery.add(
            convertQuantity(toDecimal(entry.quantity), entry.unit, item.defaultUnit),
          );
        } else {
          pendingGrocery = pendingGrocery.add(toDecimal(entry.quantity));
        }
      }

      const minStock = toDecimal(item.minStockQty);
      const maxStock = item.maxStockQty ? toDecimal(item.maxStockQty) : null;
      const isLowStock = usable.lt(minStock);

      let recommendedRestock = new Decimal(0);
      if (isLowStock) {
        const target = maxStock ?? minStock.mul(2);
        recommendedRestock = Decimal.max(
          0,
          target.sub(usable).sub(pendingGrocery),
        );
      }

      return {
        itemId: item.id,
        name: item.name,
        brand: item.brand,
        category: item.category,
        defaultUnit: item.defaultUnit,
        minStockQty: roundQuantity(minStock).toNumber(),
        maxStockQty: maxStock ? roundQuantity(maxStock).toNumber() : null,
        usableStock: roundQuantity(usable).toNumber(),
        expiredStock: roundQuantity(expired).toNumber(),
        pendingGroceryQty: roundQuantity(pendingGrocery).toNumber(),
        recommendedRestockQty: roundQuantity(recommendedRestock).toNumber(),
        isLowStock,
        activeLotCount,
        nearestExpiryAt,
      };
    });
  }

  async computeLowStockSuggestions(
    householdId: string,
    now: Date = new Date(),
  ): Promise<ItemStockSnapshot[]> {
    const snapshots = await this.computeHouseholdStockSnapshots(householdId, now);
    return snapshots.filter(
      (s) => s.isLowStock && s.recommendedRestockQty > 0,
    );
  }

  async computeExpiryBuckets(
    householdId: string,
    now: Date = new Date(),
  ): Promise<ExpiryBuckets> {
    const sevenDaysAhead = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
    const lots = await this.prisma.inventoryLot.findMany({
      where: {
        item: { householdId, isArchived: false },
        expiryAt: { not: null, lte: sevenDaysAhead },
      },
      include: {
        item: { select: { id: true, name: true, category: true } },
      },
      orderBy: { expiryAt: 'asc' },
    });

    const buckets: ExpiryBuckets = {
      expired: [],
      within1Day: [],
      within3Days: [],
      within7Days: [],
    };

    for (const lot of lots) {
      const remaining = toDecimal(lot.quantity).sub(toDecimal(lot.consumedQty));
      if (remaining.lte(0) || !lot.expiryAt) continue;

      const diffMs = lot.expiryAt.getTime() - now.getTime();
      const daysUntilExpiry = Number((diffMs / (24 * 60 * 60 * 1000)).toFixed(2));

      const entry: ExpiringLotInfo = {
        lotId: lot.id,
        itemId: lot.item.id,
        itemName: lot.item.name,
        category: lot.item.category,
        remainingQty: roundQuantity(remaining).toNumber(),
        unit: lot.unit,
        expiryAt: lot.expiryAt,
        daysUntilExpiry,
      };

      if (diffMs <= 0) {
        buckets.expired.push(entry);
      } else if (diffMs <= 1 * 24 * 60 * 60 * 1000) {
        buckets.within1Day.push(entry);
      } else if (diffMs <= 3 * 24 * 60 * 60 * 1000) {
        buckets.within3Days.push(entry);
      } else {
        buckets.within7Days.push(entry);
      }
    }

    return buckets;
  }

  async computeRestockPredictions(
    householdId: string,
    lookbackDays = 30,
    targetCoverDays = 7,
    now: Date = new Date(),
  ): Promise<RestockForecastResult[]> {
    const cutoff = new Date(now.getTime() - lookbackDays * 24 * 60 * 60 * 1000);

    const [snapshots, logs, items] = await Promise.all([
      this.computeHouseholdStockSnapshots(householdId, now),
      this.prisma.consumptionLog.findMany({
        where: {
          householdId,
          type: { in: [ConsumptionType.CONSUME, ConsumptionType.WASTE] },
          recordedAt: { gte: cutoff },
        },
        select: {
          itemId: true,
          quantity: true,
          unit: true,
          normalizedQuantity: true,
          recordedAt: true,
        },
      }),
      this.prisma.item.findMany({
        where: { householdId, isArchived: false },
        select: { id: true, defaultUnit: true },
      }),
    ]);

    const itemUnitMap = new Map(items.map((i) => [i.id, i.defaultUnit]));
    const logsByItem = new Map<
      string,
      Array<{ recordedAt: Date; normalizedQuantity: Decimal }>
    >();

    for (const log of logs) {
      const targetUnit = itemUnitMap.get(log.itemId);
      if (!targetUnit) continue;

      let normQty: Decimal;
      if (log.normalizedQuantity !== null) {
        normQty = toDecimal(log.normalizedQuantity);
      } else if (areUnitsCompatible(log.unit, targetUnit)) {
        normQty = convertQuantity(toDecimal(log.quantity), log.unit, targetUnit);
      } else {
        normQty = toDecimal(log.quantity);
      }

      const list = logsByItem.get(log.itemId) ?? [];
      list.push({ recordedAt: log.recordedAt, normalizedQuantity: normQty });
      logsByItem.set(log.itemId, list);
    }

    return snapshots.map((snap) =>
      this.forecastingProvider.forecastItem({
        itemId: snap.itemId,
        itemName: snap.name,
        unit: snap.defaultUnit,
        usableStock: new Decimal(snap.usableStock),
        pendingGroceryQty: new Decimal(snap.pendingGroceryQty),
        minStockQty: new Decimal(snap.minStockQty),
        maxStockQty: snap.maxStockQty !== null ? new Decimal(snap.maxStockQty) : null,
        observations: logsByItem.get(snap.itemId) ?? [],
        lookbackDays,
        targetCoverDays,
        now,
      }),
    );
  }
}
