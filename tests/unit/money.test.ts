import { describe, expect, it } from 'vitest';
import {
  MAX_AMOUNT_MINOR,
  MoneyError,
  assertWithinCap,
  formatMinor,
  formatMinorPlain,
  formatSignedMinor,
  parseAmountToMinor,
  sumMinor,
  toMinor,
  toMinorNumber,
} from '@/lib/domain/money';

describe('money parsing', () => {
  it('parses plain and decorated input into minor units', () => {
    expect(parseAmountToMinor('1234.50')).toBe(123450n);
    expect(parseAmountToMinor('1,234.50')).toBe(123450n);
    expect(parseAmountToMinor('₹ 1,234.5')).toBe(123450n);
    expect(parseAmountToMinor('0.05')).toBe(5n);
    expect(parseAmountToMinor('7')).toBe(700n);
    expect(parseAmountToMinor('0')).toBe(0n);
  });

  it('round-trips through the plain formatter', () => {
    for (const raw of ['1234.50', '0.01', '999999.99', '12']) {
      expect(formatMinorPlain(parseAmountToMinor(raw))).toBe(Number(raw).toFixed(2));
    }
  });

  it('rejects bad input instead of guessing', () => {
    expect(() => parseAmountToMinor('')).toThrow(MoneyError);
    expect(() => parseAmountToMinor('12.345')).toThrow(MoneyError);
    expect(() => parseAmountToMinor('-5')).toThrow(MoneyError);
    expect(() => parseAmountToMinor('abc')).toThrow(MoneyError);
    expect(() => parseAmountToMinor('1.2.3')).toThrow(MoneyError);
  });
});

describe('money formatting', () => {
  it('formats with Indian grouping and the currency symbol', () => {
    expect(formatMinor(123450n)).toBe('₹1,234.50');
    expect(formatMinor(12345678n)).toBe('₹1,23,456.78');
    expect(formatMinor(-40000n)).toBe('-₹400.00');
    expect(formatMinor(100n, 'USD', 'en-US')).toBe('$1.00');
  });

  it('formats signed balance deltas', () => {
    expect(formatSignedMinor(40000n)).toBe('+₹400.00');
    expect(formatSignedMinor(-40000n)).toBe('-₹400.00');
    expect(formatSignedMinor(0n)).toBe('₹0.00');
  });
});

describe('money boundaries', () => {
  it('converts database values without float maths', () => {
    expect(toMinor(123450)).toBe(123450n);
    expect(toMinor('123450')).toBe(123450n);
    expect(toMinor(null)).toBe(0n);
    expect(() => toMinor(1.5)).toThrow(MoneyError);
    expect(toMinorNumber(123450n)).toBe(123450);
  });

  it('enforces the ₹10 crore cap', () => {
    expect(() => assertWithinCap(0n)).toThrow();
    expect(() => assertWithinCap(MAX_AMOUNT_MINOR + 1n)).toThrow();
    expect(() => assertWithinCap(MAX_AMOUNT_MINOR)).not.toThrow();
  });

  it('sums iterables', () => {
    expect(sumMinor([1n, 2n, 3n])).toBe(6n);
    expect(sumMinor([])).toBe(0n);
  });
});
