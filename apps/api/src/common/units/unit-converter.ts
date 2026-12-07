import { Unit } from '@prisma/client';
import Decimal from 'decimal.js';

export class IncompatibleUnitsError extends Error {
  constructor(fromUnit: Unit, toUnit: Unit) {
    super(`Cannot convert between incompatible units: ${fromUnit} and ${toUnit}`);
    this.name = 'IncompatibleUnitsError';
  }
}

type UnitFamily =
  | 'MASS'
  | 'VOLUME'
  | 'COUNT'
  | 'PACK'
  | 'BOTTLE'
  | 'CAN'
  | 'BOX'
  | 'BAG';

interface UnitDefinition {
  family: UnitFamily;
  factorToBase: string;
}

const UNIT_DEFINITIONS: Record<Unit, UnitDefinition> = {
  [Unit.GRAM]: { family: 'MASS', factorToBase: '1' },
  [Unit.KILOGRAM]: { family: 'MASS', factorToBase: '1000' },

  [Unit.MILLILITER]: { family: 'VOLUME', factorToBase: '1' },
  [Unit.LITER]: { family: 'VOLUME', factorToBase: '1000' },
  [Unit.TEASPOON]: { family: 'VOLUME', factorToBase: '5' },
  [Unit.TABLESPOON]: { family: 'VOLUME', factorToBase: '15' },

  [Unit.PIECE]: { family: 'COUNT', factorToBase: '1' },
  [Unit.DOZEN]: { family: 'COUNT', factorToBase: '12' },

  [Unit.PACK]: { family: 'PACK', factorToBase: '1' },
  [Unit.BOTTLE]: { family: 'BOTTLE', factorToBase: '1' },
  [Unit.CAN]: { family: 'CAN', factorToBase: '1' },
  [Unit.BOX]: { family: 'BOX', factorToBase: '1' },
  [Unit.BAG]: { family: 'BAG', factorToBase: '1' },
};

export function areUnitsCompatible(fromUnit: Unit, toUnit: Unit): boolean {
  return UNIT_DEFINITIONS[fromUnit].family === UNIT_DEFINITIONS[toUnit].family;
}

export function convertQuantity(
  amount: Decimal.Value,
  fromUnit: Unit,
  toUnit: Unit,
): Decimal {
  const value = new Decimal(amount);
  if (value.isNaN() || !value.isFinite()) {
    throw new Error('Quantity must be a finite number');
  }
  if (fromUnit === toUnit) {
    return value;
  }

  const fromDef = UNIT_DEFINITIONS[fromUnit];
  const toDef = UNIT_DEFINITIONS[toUnit];

  if (fromDef.family !== toDef.family) {
    throw new IncompatibleUnitsError(fromUnit, toUnit);
  }

  const baseAmount = value.mul(fromDef.factorToBase);
  return baseAmount.div(toDef.factorToBase);
}

export function roundQuantity(value: Decimal.Value, decimalPlaces = 3): Decimal {
  return new Decimal(value).toDecimalPlaces(decimalPlaces, Decimal.ROUND_HALF_UP);
}
