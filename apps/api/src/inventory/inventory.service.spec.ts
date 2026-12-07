import { BadRequestException, UnprocessableEntityException } from '@nestjs/common';
import { ConsumptionType, Unit } from '@prisma/client';
import { InventoryService } from './inventory.service';

describe('InventoryService (FEFO / FIFO / Safety)', () => {
  const householdId = 'hh-1';
  const userId = 'user-1';

  function buildService(mockPrisma: Record<string, unknown>) {
    const mockActivity = { log: jest.fn().mockResolvedValue(undefined) };
    const mockCalc = {
      computeLowStockSuggestions: jest.fn(),
      computeExpiryBuckets: jest.fn(),
    };
    return new InventoryService(
      mockPrisma as never,
      mockActivity as never,
      mockCalc as never,
    );
  }

  it('consumes lots using FEFO and falls back to FIFO when expiry is null, ignoring expired lots', async () => {
    const now = Date.now();
    const expiredLot = {
      id: 'lot-expired',
      quantity: 5,
      consumedQty: 0,
      unit: Unit.KILOGRAM,
      boughtAt: new Date(now - 10 * 86400000),
      expiryAt: new Date(now - 1 * 86400000),
      createdAt: new Date(now - 10 * 86400000),
    };
    const soonLot = {
      id: 'lot-soon',
      quantity: 1,
      consumedQty: 0,
      unit: Unit.KILOGRAM,
      boughtAt: new Date(now - 2 * 86400000),
      expiryAt: new Date(now + 2 * 86400000),
      createdAt: new Date(now - 2 * 86400000),
    };
    const laterLot = {
      id: 'lot-later',
      quantity: 2,
      consumedQty: 0,
      unit: Unit.KILOGRAM,
      boughtAt: new Date(now - 5 * 86400000),
      expiryAt: new Date(now + 10 * 86400000),
      createdAt: new Date(now - 5 * 86400000),
    };
    const noExpiryOldLot = {
      id: 'lot-fifo-old',
      quantity: 1,
      consumedQty: 0,
      unit: Unit.KILOGRAM,
      boughtAt: new Date(now - 20 * 86400000),
      expiryAt: null,
      createdAt: new Date(now - 20 * 86400000),
    };

    const lotUpdates: Array<{ where: { id: string }; data: { consumedQty: number } }> = [];
    const tx = {
      item: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'item-1',
          householdId,
          name: 'Basmati Rice',
          defaultUnit: Unit.KILOGRAM,
          lots: [noExpiryOldLot, laterLot, expiredLot, soonLot],
        }),
      },
      inventoryLot: {
        update: jest.fn().mockImplementation((args) => {
          lotUpdates.push(args);
          return Promise.resolve({});
        }),
      },
      consumptionLog: { create: jest.fn().mockResolvedValue({}) },
    };

    const mockPrisma = {
      $transaction: jest.fn((cb: (t: typeof tx) => unknown) => cb(tx)),
    };

    const service = buildService(mockPrisma);
    // Request 3500 GRAM = 3.5 KG: should take 1 KG from soonLot, 2 KG from laterLot, 0.5 KG from noExpiryOldLot, and ignore expiredLot!
    const result = await service.consumeItem(householdId, userId, 'item-1', {
      quantity: 3500,
      unit: Unit.GRAM,
      type: ConsumptionType.CONSUME,
    });

    expect(result.allocations).toHaveLength(3);
    expect(result.allocations.map((a) => a.lotId)).toEqual([
      'lot-soon',
      'lot-later',
      'lot-fifo-old',
    ]);
    expect(lotUpdates).toEqual([
      { where: { id: 'lot-soon' }, data: { consumedQty: 1 } },
      { where: { id: 'lot-later' }, data: { consumedQty: 2 } },
      { where: { id: 'lot-fifo-old' }, data: { consumedQty: 0.5 } },
    ]);
  });

  it('rejects consumption exceeding usable stock (excluding expired)', async () => {
    const now = Date.now();
    const tx = {
      item: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'item-1',
          householdId,
          name: 'Milk',
          defaultUnit: Unit.LITER,
          lots: [
            {
              id: 'lot-exp',
              quantity: 10,
              consumedQty: 0,
              unit: Unit.LITER,
              boughtAt: new Date(now - 5 * 86400000),
              expiryAt: new Date(now - 1000),
              createdAt: new Date(),
            },
            {
              id: 'lot-ok',
              quantity: 1,
              consumedQty: 0,
              unit: Unit.LITER,
              boughtAt: new Date(now),
              expiryAt: new Date(now + 86400000),
              createdAt: new Date(),
            },
          ],
        }),
      },
    };
    const mockPrisma = {
      $transaction: jest.fn((cb: (t: typeof tx) => unknown) => cb(tx)),
    };

    const service = buildService(mockPrisma);
    await expect(
      service.consumeItem(householdId, userId, 'item-1', {
        quantity: 2,
        unit: Unit.LITER,
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('rejects lot addition with incompatible unit', async () => {
    const mockPrisma = {
      item: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'item-1',
          householdId,
          defaultUnit: Unit.KILOGRAM,
        }),
      },
    };
    const service = buildService(mockPrisma);
    await expect(
      service.addLot(householdId, userId, 'item-1', {
        quantity: 1,
        unit: Unit.LITER,
      }),
    ).rejects.toThrow(UnprocessableEntityException);
  });
});
