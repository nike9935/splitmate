import { describe, expect, it } from 'vitest';
import { Decimal } from 'decimal.js';
import {
  SplitError,
  computeShares,
  largestRemainder,
  splitEqual,
  splitExact,
  splitItems,
  splitPercentage,
  splitShares,
  sumShares,
} from '@/lib/domain/splits';

const ids = (n: number) => Array.from({ length: n }, (_, i) => `p${i + 1}`);

describe('equal split', () => {
  it('splits ₹1.00 three ways as 34/33/33', () => {
    const shares = splitEqual(100n, ids(3));
    expect([...shares.values()]).toEqual([34n, 33n, 33n]);
    expect(sumShares(shares)).toBe(100n);
  });

  it('always sums exactly, for 1..13 participants', () => {
    for (let n = 1; n <= 13; n += 1) {
      const shares = splitEqual(1000n, ids(n));
      expect(sumShares(shares)).toBe(1000n);
      expect([...shares.values()].every((v) => v >= 0n)).toBe(true);
    }
  });

  it('is deterministic for the same participant order', () => {
    const a = [...splitEqual(1001n, ['x', 'y', 'z']).entries()];
    const b = [...splitEqual(1001n, ['x', 'y', 'z']).entries()];
    expect(a).toEqual(b);
  });

  it('rejects an empty or duplicated participant list', () => {
    expect(() => splitEqual(100n, [])).toThrow(SplitError);
    expect(() => splitEqual(100n, ['a', 'a'])).toThrow(SplitError);
  });
});

describe('exact split', () => {
  it('accepts a matching total', () => {
    const shares = splitExact(120000n, [
      { profileId: 'a', amountMinor: 40000n },
      { profileId: 'b', amountMinor: 80000n },
    ]);
    expect(sumShares(shares)).toBe(120000n);
  });

  it('rejects a mismatch with a helpful message', () => {
    expect(() =>
      splitExact(120000n, [
        { profileId: 'a', amountMinor: 40000n },
        { profileId: 'b', amountMinor: 70000n },
      ]),
    ).toThrow(/left to assign/);
  });

  it('rejects negative shares', () => {
    expect(() => splitExact(100n, [{ profileId: 'a', amountMinor: -100n }])).toThrow(SplitError);
  });
});

describe('percentage split', () => {
  it('handles 33.33 / 33.33 / 33.34 on ₹1,000 exactly', () => {
    const shares = splitPercentage(100000n, [
      { profileId: 'a', weight: '33.33' },
      { profileId: 'b', weight: '33.33' },
      { profileId: 'c', weight: '33.34' },
    ]);
    expect(sumShares(shares)).toBe(100000n);
    expect(shares.get('c')).toBe(33340n);
  });

  it('rejects percentages that do not total 100', () => {
    expect(() =>
      splitPercentage(100000n, [
        { profileId: 'a', weight: 50 },
        { profileId: 'b', weight: 40 },
      ]),
    ).toThrow(/not 100/);
  });

  it('supports a zero percentage participant', () => {
    const shares = splitPercentage(10000n, [
      { profileId: 'a', weight: 100 },
      { profileId: 'b', weight: 0 },
    ]);
    expect(shares.get('b')).toBe(0n);
    expect(shares.get('a')).toBe(10000n);
  });
});

describe('shares split', () => {
  it('splits ₹1,001 in the ratio 2:1:1', () => {
    const shares = splitShares(100100n, [
      { profileId: 'a', weight: 2 },
      { profileId: 'b', weight: 1 },
      { profileId: 'c', weight: 1 },
    ]);
    expect(sumShares(shares)).toBe(100100n);
    expect(shares.get('a')).toBe(50050n);
    expect(shares.get('b')).toBe(25025n);
    expect(shares.get('c')).toBe(25025n);
  });

  it('breaks rounding ties by profileId for determinism', () => {
    const shares = largestRemainder(101n, [
      { profileId: 'z', weight: 1 },
      { profileId: 'a', weight: 1 },
    ]);
    expect(shares.get('a')).toBe(51n);
    expect(shares.get('z')).toBe(50n);
  });

  it('is stable across 1000 identical runs', () => {
    const run = () =>
      JSON.stringify([
        ...largestRemainder(999999n, [
          { profileId: 'p3', weight: '1.5' },
          { profileId: 'p1', weight: '1' },
          { profileId: 'p2', weight: '2.5' },
          { profileId: 'p4', weight: '0.3333' },
        ]).entries(),
      ], (_k, v) => (typeof v === 'bigint' ? v.toString() : v));
    const first = run();
    for (let i = 0; i < 1000; i += 1) expect(run()).toBe(first);
  });

  it('rejects zero total weight', () => {
    expect(() => splitShares(100n, [{ profileId: 'a', weight: 0 }])).toThrow(SplitError);
  });
});

describe('items split', () => {
  it('splits itemised lines and distributes tax proportionally', () => {
    const shares = splitItems(
      120000n,
      [
        { label: 'Pizza', amountMinor: 60000n, participantIds: ['a', 'b'] },
        { label: 'Beer', amountMinor: 40000n, participantIds: ['b', 'c'] },
      ],
      20000n,
    );
    expect(sumShares(shares)).toBe(120000n);
    // a: 30000 subtotal, b: 30000+20000, c: 20000 → tax 20000 split 3:5:2
    expect(shares.get('a')).toBe(30000n + 6000n);
    expect(shares.get('b')).toBe(50000n + 10000n);
    expect(shares.get('c')).toBe(20000n + 4000n);
  });

  it('derives the tax when it is not given', () => {
    const shares = splitItems(110000n, [{ label: 'Room', amountMinor: 100000n, participantIds: ['a', 'b'] }]);
    expect(sumShares(shares)).toBe(110000n);
    expect(shares.get('a')).toBe(55000n);
  });

  it('rejects items that exceed the total or lack participants', () => {
    expect(() => splitItems(100n, [{ label: 'X', amountMinor: 200n, participantIds: ['a'] }])).toThrow(SplitError);
    expect(() => splitItems(100n, [{ label: 'X', amountMinor: 100n, participantIds: [] }])).toThrow(SplitError);
  });

  it('handles rounding inside a line', () => {
    const shares = splitItems(100n, [{ label: 'Tea', amountMinor: 100n, participantIds: ['a', 'b', 'c'] }]);
    expect(sumShares(shares)).toBe(100n);
    expect(new Decimal(shares.get('a')!.toString()).toNumber()).toBeGreaterThan(33);
  });
});

describe('computeShares dispatch', () => {
  it('routes each split type and always returns an exact total', () => {
    const total = 123457n;
    const cases = [
      computeShares({ type: 'equal', totalMinor: total, participantIds: ids(4) }),
      computeShares({
        type: 'exact',
        totalMinor: total,
        entries: [
          { profileId: 'a', amountMinor: 23457n },
          { profileId: 'b', amountMinor: 100000n },
        ],
      }),
      computeShares({
        type: 'percentage',
        totalMinor: total,
        entries: [
          { profileId: 'a', weight: 60 },
          { profileId: 'b', weight: 40 },
        ],
      }),
      computeShares({
        type: 'shares',
        totalMinor: total,
        entries: [
          { profileId: 'a', weight: 3 },
          { profileId: 'b', weight: 2 },
        ],
      }),
      computeShares({
        type: 'items',
        totalMinor: total,
        items: [{ label: 'Line', amountMinor: total, participantIds: ids(3) }],
      }),
    ];
    for (const shares of cases) expect(sumShares(shares)).toBe(total);
  });

  it('rejects a non-positive total', () => {
    expect(() => computeShares({ type: 'equal', totalMinor: 0n, participantIds: ids(2) })).toThrow(SplitError);
  });
});
