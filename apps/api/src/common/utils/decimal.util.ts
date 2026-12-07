import { Prisma } from '@prisma/client';
import Decimal from 'decimal.js';

export function toDecimal(value: Prisma.Decimal | Decimal.Value | null | undefined): Decimal {
  if (value === null || value === undefined) {
    return new Decimal(0);
  }
  return new Decimal(value.toString());
}

export function toNumber(value: Prisma.Decimal | Decimal.Value | null | undefined): number {
  if (value === null || value === undefined) {
    return 0;
  }
  return Number(new Decimal(value.toString()).toString());
}

export function serializePrismaDecimals<T>(input: T): T {
  if (input === null || input === undefined) {
    return input;
  }

  if (input instanceof Prisma.Decimal || input instanceof Decimal) {
    return Number(input.toString()) as unknown as T;
  }

  if (input instanceof Date) {
    return input;
  }

  if (Array.isArray(input)) {
    return input.map((item) => serializePrismaDecimals(item)) as unknown as T;
  }

  if (typeof input === 'object') {
    // Handle duck-typed Prisma Decimal objects across module boundaries
    const record = input as Record<string, unknown>;
    if (
      typeof record.s === 'number' &&
      typeof record.e === 'number' &&
      Array.isArray(record.d) &&
      typeof (record as { toFixed?: unknown }).toFixed === 'function'
    ) {
      return Number(String(input)) as unknown as T;
    }

    const result: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(record)) {
      result[key] = serializePrismaDecimals(val);
    }
    return result as T;
  }

  return input;
}
