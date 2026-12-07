import Decimal from 'decimal.js';

export interface ConsumptionObservation {
  recordedAt: Date;
  normalizedQuantity: Decimal;
}

export interface ForecastInput {
  itemId: string;
  itemName: string;
  unit: string;
  usableStock: Decimal;
  pendingGroceryQty: Decimal;
  minStockQty: Decimal;
  maxStockQty: Decimal | null;
  observations: ConsumptionObservation[];
  lookbackDays: number;
  targetCoverDays: number;
  now: Date;
}

export interface RestockForecastResult {
  itemId: string;
  itemName: string;
  unit: string;
  usableStock: number;
  pendingGroceryQty: number;
  averageDailyConsumption: number | null;
  estimatedDaysRemaining: number | null;
  expectedRestockDate: string | null;
  suggestedQuantity: number;
  confidence: 'HIGH' | 'MEDIUM' | 'LOW' | 'INSUFFICIENT_DATA';
  method: string;
  observationCount: number;
}

export interface ForecastingProvider {
  readonly name: string;
  forecastItem(input: ForecastInput): RestockForecastResult;
}

export class StatisticalForecastingProvider implements ForecastingProvider {
  readonly name = 'statistical-moving-rate-v1';

  forecastItem(input: ForecastInput): RestockForecastResult {
    const observationCount = input.observations.length;
    const usable = input.usableStock.toDecimalPlaces(3).toNumber();
    const pending = input.pendingGroceryQty.toDecimalPlaces(3).toNumber();

    // Do not pretend to have predictive accuracy when history is insufficient
    if (observationCount < 2) {
      const targetFallback = input.maxStockQty ?? input.minStockQty.mul(2);
      const deficit = Decimal.max(
        0,
        targetFallback.sub(input.usableStock).sub(input.pendingGroceryQty),
      );
      return {
        itemId: input.itemId,
        itemName: input.itemName,
        unit: input.unit,
        usableStock: usable,
        pendingGroceryQty: pending,
        averageDailyConsumption: null,
        estimatedDaysRemaining: null,
        expectedRestockDate: null,
        suggestedQuantity: deficit.toDecimalPlaces(3).toNumber(),
        confidence: 'INSUFFICIENT_DATA',
        method: this.name,
        observationCount,
      };
    }

    const totalConsumed = input.observations.reduce(
      (acc, obs) => acc.add(obs.normalizedQuantity),
      new Decimal(0),
    );

    if (totalConsumed.lte(0)) {
      return {
        itemId: input.itemId,
        itemName: input.itemName,
        unit: input.unit,
        usableStock: usable,
        pendingGroceryQty: pending,
        averageDailyConsumption: 0,
        estimatedDaysRemaining: null,
        expectedRestockDate: null,
        suggestedQuantity: 0,
        confidence: 'INSUFFICIENT_DATA',
        method: this.name,
        observationCount,
      };
    }

    const sortedDates = [...input.observations]
      .map((o) => o.recordedAt.getTime())
      .sort((a, b) => a - b);
    const earliestMs = sortedDates[0];
    const spanDaysRaw = (input.now.getTime() - earliestMs) / (24 * 60 * 60 * 1000);
    // Clamp span between 1 day and lookbackDays to avoid zero-division or distortion
    const effectiveSpanDays = Math.min(
      input.lookbackDays,
      Math.max(1, Math.ceil(spanDaysRaw)),
    );

    const avgDaily = totalConsumed.div(effectiveSpanDays);
    const estimatedDaysRemaining = avgDaily.gt(0)
      ? input.usableStock.div(avgDaily)
      : null;

    let expectedRestockDate: string | null = null;
    if (estimatedDaysRemaining !== null) {
      const daysUntilMin =
        avgDaily.gt(0) && input.usableStock.gt(input.minStockQty)
          ? input.usableStock.sub(input.minStockQty).div(avgDaily)
          : new Decimal(0);
      const restockMs =
        input.now.getTime() + daysUntilMin.toNumber() * 24 * 60 * 60 * 1000;
      expectedRestockDate = new Date(restockMs).toISOString();
    }

    const targetStockForCover = Decimal.max(
      avgDaily.mul(input.targetCoverDays),
      input.maxStockQty ?? input.minStockQty.mul(2),
    );
    const suggestedQuantity = Decimal.max(
      0,
      targetStockForCover.sub(input.usableStock).sub(input.pendingGroceryQty),
    );

    let confidence: 'HIGH' | 'MEDIUM' | 'LOW' = 'LOW';
    if (observationCount >= 7 && effectiveSpanDays >= 10) {
      confidence = 'HIGH';
    } else if (observationCount >= 4 && effectiveSpanDays >= 5) {
      confidence = 'MEDIUM';
    }

    return {
      itemId: input.itemId,
      itemName: input.itemName,
      unit: input.unit,
      usableStock: usable,
      pendingGroceryQty: pending,
      averageDailyConsumption: avgDaily.toDecimalPlaces(4).toNumber(),
      estimatedDaysRemaining:
        estimatedDaysRemaining !== null
          ? estimatedDaysRemaining.toDecimalPlaces(2).toNumber()
          : null,
      expectedRestockDate,
      suggestedQuantity: suggestedQuantity.toDecimalPlaces(3).toNumber(),
      confidence,
      method: this.name,
      observationCount,
    };
  }
}
