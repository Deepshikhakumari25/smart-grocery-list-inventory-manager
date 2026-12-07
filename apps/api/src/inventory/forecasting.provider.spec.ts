import Decimal from 'decimal.js';
import { StatisticalForecastingProvider } from './forecasting.provider';

describe('StatisticalForecastingProvider', () => {
  const provider = new StatisticalForecastingProvider();
  const now = new Date('2026-12-07T12:00:00Z');

  it('returns INSUFFICIENT_DATA when fewer than 2 observations exist', () => {
    const res = provider.forecastItem({
      itemId: 'item-1',
      itemName: 'Oats',
      unit: 'KILOGRAM',
      usableStock: new Decimal(1),
      pendingGroceryQty: new Decimal(0),
      minStockQty: new Decimal(2),
      maxStockQty: new Decimal(4),
      observations: [
        {
          recordedAt: new Date('2026-12-06T12:00:00Z'),
          normalizedQuantity: new Decimal(0.5),
        },
      ],
      lookbackDays: 30,
      targetCoverDays: 7,
      now,
    });

    expect(res.confidence).toBe('INSUFFICIENT_DATA');
    expect(res.averageDailyConsumption).toBeNull();
    expect(res.estimatedDaysRemaining).toBeNull();
    expect(res.suggestedQuantity).toBe(3);
  });

  it('calculates daily rate, days remaining, and suggested restock cleanly', () => {
    const res = provider.forecastItem({
      itemId: 'item-2',
      itemName: 'Whole Milk',
      unit: 'LITER',
      usableStock: new Decimal(2),
      pendingGroceryQty: new Decimal(1),
      minStockQty: new Decimal(1),
      maxStockQty: new Decimal(6),
      observations: [
        { recordedAt: new Date('2026-11-27T12:00:00Z'), normalizedQuantity: new Decimal(1) },
        { recordedAt: new Date('2026-11-29T12:00:00Z'), normalizedQuantity: new Decimal(1) },
        { recordedAt: new Date('2026-12-01T12:00:00Z'), normalizedQuantity: new Decimal(1) },
        { recordedAt: new Date('2026-12-03T12:00:00Z'), normalizedQuantity: new Decimal(1) },
        { recordedAt: new Date('2026-12-05T12:00:00Z'), normalizedQuantity: new Decimal(1) },
      ],
      lookbackDays: 30,
      targetCoverDays: 7,
      now,
    });

    expect(res.averageDailyConsumption).toBe(0.5);
    expect(res.estimatedDaysRemaining).toBe(4);
    expect(res.expectedRestockDate).not.toBeNull();
    // Target cover: max(0.5 * 7, 6) = 6 -> 6 - usable(2) - pending(1) = 3
    expect(res.suggestedQuantity).toBe(3);
    expect(res.confidence).toBe('MEDIUM');
  });
});
