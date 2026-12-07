import { Unit } from '@prisma/client';
import {
  areUnitsCompatible,
  convertQuantity,
  IncompatibleUnitsError,
} from './unit-converter';

describe('UnitConverter', () => {
  it('converts grams to kilograms and back accurately', () => {
    expect(convertQuantity(1000, Unit.GRAM, Unit.KILOGRAM).toNumber()).toBe(1);
    expect(convertQuantity(2.5, Unit.KILOGRAM, Unit.GRAM).toNumber()).toBe(2500);
  });

  it('converts milliliters, liters, tablespoons, and teaspoons', () => {
    expect(convertQuantity(1000, Unit.MILLILITER, Unit.LITER).toNumber()).toBe(1);
    expect(convertQuantity(1.5, Unit.LITER, Unit.MILLILITER).toNumber()).toBe(1500);
    expect(convertQuantity(1, Unit.TABLESPOON, Unit.TEASPOON).toNumber()).toBe(3);
  });

  it('converts pieces and dozens', () => {
    expect(convertQuantity(12, Unit.PIECE, Unit.DOZEN).toNumber()).toBe(1);
    expect(convertQuantity(2, Unit.DOZEN, Unit.PIECE).toNumber()).toBe(24);
  });

  it('prevents invalid conversions between unrelated units', () => {
    expect(areUnitsCompatible(Unit.GRAM, Unit.LITER)).toBe(false);
    expect(areUnitsCompatible(Unit.PACK, Unit.PIECE)).toBe(false);
    expect(() => convertQuantity(500, Unit.GRAM, Unit.LITER)).toThrow(
      IncompatibleUnitsError,
    );
    expect(() => convertQuantity(1, Unit.BOTTLE, Unit.LITER)).toThrow(
      IncompatibleUnitsError,
    );
  });
});
