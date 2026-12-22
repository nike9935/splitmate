import { describe, expect, it } from 'vitest';
import { applyTransfers, simplifyDebts } from '@/lib/domain/simplify';
import { netSumOf } from '@/lib/domain/balances';
import { randomLedger, rng } from './fixtures';
import { computeBalances } from '@/lib/domain/balances';

function randomNets(seed: number, size: number): Map<string, bigint> {
  const random = rng(seed);
  const nets = new Map<string, bigint>();
  let total = 0n;
  for (let i = 0; i < size - 1; i += 1) {
    const value = BigInt(Math.floor(random() * 200_000) - 100_000);
    nets.set(`p${i + 1}`, value);
    total += value;
  }
  nets.set(`p${size}`, -total);
  return nets;
}

describe('simplifyDebts', () => {
  it('clears a hand-written ledger with one transfer', () => {
    const nets = new Map([
      ['a', -5000n],
      ['b', 5000n],
    ]);
    expect(simplifyDebts(nets)).toEqual([{ from: 'a', to: 'b', amountMinor: 5000n }]);
  });

  it('produces at most n-1 transfers that settle every balance to zero (500 fuzz cases)', () => {
    for (let seed = 1; seed <= 500; seed += 1) {
      const size = (seed % 7) + 2;
      const nets = randomNets(seed, size);
      expect(netSumOf(nets)).toBe(0n);

      const transfers = simplifyDebts(nets);
      expect(transfers.length).toBeLessThanOrEqual(size - 1);
      for (const t of transfers) {
        expect(t.from).not.toBe(t.to);
        expect(t.amountMinor).toBeGreaterThan(0n);
      }
      const after = applyTransfers(nets, transfers);
      for (const value of after.values()) expect(value).toBe(0n);
    }
  });

  it('is deterministic and tie-breaks by profileId', () => {
    const nets = new Map([
      ['z', -100n],
      ['a', -100n],
      ['m', 100n],
      ['b', 100n],
    ]);
    const ser = (v: unknown) => JSON.stringify(v, (_k, x) => (typeof x === 'bigint' ? x.toString() : x));
    const first = ser(simplifyDebts(nets));
    for (let i = 0; i < 50; i += 1) expect(ser(simplifyDebts(nets))).toBe(first);
    expect(simplifyDebts(nets)[0]).toEqual({ from: 'a', to: 'b', amountMinor: 100n });
  });

  it('returns nothing when everything is settled', () => {
    expect(simplifyDebts(new Map([['a', 0n], ['b', 0n]]))).toEqual([]);
  });

  it('simplifies a group ledger down to at most n-1 payments', () => {
    for (let seed = 1; seed <= 60; seed += 1) {
      const book = randomLedger(seed, { members: 5, plans: 3, expenses: 30 });
      const groupId = book.groups[0]!.id;
      const result = computeBalances(book, { kind: 'group', id: groupId });
      expect(result.netSum).toBe(0n);
      expect(result.simplified.length).toBeLessThanOrEqual(result.members.length - 1);
      const after = applyTransfers(result.nets, result.simplified);
      for (const value of after.values()) expect(value).toBe(0n);
    }
  });
});
