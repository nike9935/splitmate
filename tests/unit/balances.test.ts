import { describe, expect, it } from 'vitest';
import {
  assertNetsZero,
  computeBalances,
  netSumOf,
  planNets,
  type Ledger,
} from '@/lib/domain/balances';
import { expense, ledger, plan, randomLedger, settlement } from './fixtures';

const net = (result: ReturnType<typeof computeBalances>, id: string) => result.nets.get(id) ?? 0n;

describe('plan balances', () => {
  const book = ledger({
    groups: [{ id: 'g1', members: ['a', 'b', 'c'] }],
    plans: [plan('pl1', 'g1', ['a', 'b', 'c'])],
    expenses: [expense('e1', 'pl1', 'a', { a: 40000, b: 40000, c: 40000 })],
  });

  it('computes paid / owed / net and nets to zero', () => {
    const result = computeBalances(book, { kind: 'plan', id: 'pl1' });
    expect(net(result, 'a')).toBe(80000n);
    expect(net(result, 'b')).toBe(-40000n);
    expect(net(result, 'c')).toBe(-40000n);
    expect(result.netSum).toBe(0n);
    expect(result.totalSpendMinor).toBe(120000n);
    assertNetsZero(result);
  });

  it('reports pairwise debts (debtor → creditor)', () => {
    const result = computeBalances(book, { kind: 'plan', id: 'pl1' });
    expect(result.pairwise).toEqual([
      { from: 'b', to: 'a', amountMinor: 40000n },
      { from: 'c', to: 'a', amountMinor: 40000n },
    ]);
  });

  it('reduces the right direction when a settlement is recorded', () => {
    const withSettlement = ledger({
      ...book,
      settlements: [settlement('s1', 'plan', { planId: 'pl1' }, 'b', 'a', 40000)],
    });
    const result = computeBalances(withSettlement, { kind: 'plan', id: 'pl1' });
    expect(net(result, 'a')).toBe(40000n);
    expect(net(result, 'b')).toBe(0n);
    expect(net(result, 'c')).toBe(-40000n);
    expect(result.netSum).toBe(0n);
    expect(result.pairwise).toEqual([{ from: 'c', to: 'a', amountMinor: 40000n }]);
  });

  it('ignores soft-deleted expenses and settlements', () => {
    const deleted = ledger({
      ...book,
      expenses: [{ ...expense('e1', 'pl1', 'a', { a: 40000, b: 40000, c: 40000 }), isDeleted: true }],
    });
    const result = computeBalances(deleted, { kind: 'plan', id: 'pl1' });
    expect(result.netSum).toBe(0n);
    expect(result.totalSpendMinor).toBe(0n);
  });
});

describe('group totals (§8.4.1)', () => {
  // Two plans in one group with different payers.
  const book: Ledger = ledger({
    groups: [{ id: 'g1', members: ['a', 'b', 'c', 'd'] }],
    plans: [plan('pl1', 'g1', ['a', 'b', 'c']), plan('pl2', 'g1', ['a', 'b', 'c', 'd'])],
    expenses: [
      expense('e1', 'pl1', 'a', { a: 50000, b: 50000 }), // b owes a 500
      expense('e2', 'pl2', 'b', { a: 30000, b: 30000, c: 30000 }), // a,c owe b 300 each
    ],
  });

  it('equals the sum of the individual plan nets', () => {
    const group = computeBalances(book, { kind: 'group', id: 'g1' });
    const plan1 = planNets(book, 'pl1');
    const plan2 = planNets(book, 'pl2');
    for (const id of ['a', 'b', 'c', 'd']) {
      expect(net(group, id)).toBe((plan1.get(id) ?? 0n) + (plan2.get(id) ?? 0n));
    }
    expect(net(group, 'a')).toBe(20000n); // +500 paid -300 share
    expect(net(group, 'b')).toBe(10000n); // -500 share +600 paid -... see below
    expect(net(group, 'c')).toBe(-30000n);
    expect(net(group, 'd')).toBe(0n);
    expect(group.netSum).toBe(0n);
    expect(group.planCount).toBe(2);
    assertNetsZero(group);
  });

  it('shows a member who is in the group but in no plan with a zero balance', () => {
    const withOutsider = ledger({
      ...book,
      groups: [{ id: 'g1', members: ['a', 'b', 'c', 'd', 'e'] }],
    });
    const group = computeBalances(withOutsider, { kind: 'group', id: 'g1' });
    expect(group.nets.get('e')).toBe(0n);
    expect(group.members.find((m) => m.profileId === 'e')?.netMinor).toBe(0n);
  });

  it('sums pairwise across plans', () => {
    const group = computeBalances(book, { kind: 'group', id: 'g1' });
    const find = (from: string, to: string) =>
      group.pairwise.find((p) => p.from === from && p.to === to)?.amountMinor ?? 0n;
    // b owes a 500 from pl1; a owes b 300 from pl2 → net b owes a 200
    expect(find('b', 'a')).toBe(20000n);
    expect(find('c', 'b')).toBe(30000n);
  });

  it('never double-counts a plan-scoped settlement in the group aggregate', () => {
    const withSettlement = ledger({
      ...book,
      settlements: [settlement('s1', 'plan', { planId: 'pl1' }, 'b', 'a', 50000)],
    });
    const group = computeBalances(withSettlement, { kind: 'group', id: 'g1' });
    const plan1 = planNets(withSettlement, 'pl1');
    const plan2 = planNets(withSettlement, 'pl2');
    expect(net(group, 'b')).toBe((plan1.get('b') ?? 0n) + (plan2.get('b') ?? 0n));
    expect(net(group, 'a')).toBe((plan1.get('a') ?? 0n) + (plan2.get('a') ?? 0n));
    expect(group.netSum).toBe(0n);
  });
});

describe('group-scoped settlements', () => {
  const book: Ledger = ledger({
    groups: [{ id: 'g1', members: ['a', 'b', 'c'] }],
    plans: [plan('pl1', 'g1', ['a', 'b', 'c']), plan('pl2', 'g1', ['a', 'b', 'c'])],
    expenses: [
      expense('e1', 'pl1', 'a', { a: 50000, b: 50000 }),
      expense('e2', 'pl2', 'b', { a: 20000, b: 20000 }),
    ],
    settlements: [settlement('s1', 'group', { groupId: 'g1' }, 'b', 'a', 30000)],
  });

  it('changes group and global totals but leaves every plan net untouched', () => {
    const withoutGroupSettlement: Ledger = { ...book, settlements: [] };
    const before = {
      pl1: planNets(withoutGroupSettlement, 'pl1'),
      pl2: planNets(withoutGroupSettlement, 'pl2'),
      group: computeBalances(withoutGroupSettlement, { kind: 'group', id: 'g1' }),
      global: computeBalances(withoutGroupSettlement, { kind: 'global' }),
    };
    const after = {
      pl1: planNets(book, 'pl1'),
      pl2: planNets(book, 'pl2'),
      group: computeBalances(book, { kind: 'group', id: 'g1' }),
      global: computeBalances(book, { kind: 'global' }),
    };

    expect([...after.pl1.entries()]).toEqual([...before.pl1.entries()]);
    expect([...after.pl2.entries()]).toEqual([...before.pl2.entries()]);

    // b paid a 300 at group level: b's debt shrinks by 300, a's credit too.
    expect(net(after.group, 'b')).toBe(net(before.group, 'b') + 30000n);
    expect(net(after.group, 'a')).toBe(net(before.group, 'a') - 30000n);
    expect(net(after.global, 'a')).toBe(net(before.global, 'a') - 30000n);
    expect(after.group.netSum).toBe(0n);
    expect(after.global.netSum).toBe(0n);
  });

  it('does not leak into a plan-scoped balance', () => {
    const planOnly = computeBalances(book, { kind: 'plan', id: 'pl1' });
    expect(net(planOnly, 'b')).toBe(-50000n);
    expect(planOnly.netSum).toBe(0n);
  });
});

describe('archived and settled plans', () => {
  const base = {
    groups: [{ id: 'g1', members: ['a', 'b'] }],
  } as const;

  it('includes an archived plan that still carries debt', () => {
    const book = ledger({
      groups: [{ id: 'g1', members: ['a', 'b'] }],
      plans: [plan('pl1', 'g1', ['a', 'b'], 'archived')],
      expenses: [expense('e1', 'pl1', 'a', { a: 50000, b: 50000 })],
    });
    const group = computeBalances(book, { kind: 'group', id: 'g1' });
    expect(net(group, 'b')).toBe(-50000n);
    expect(group.planCount).toBe(1);
    expect(group.planContributions.get('b')?.[0]?.status).toBe('archived');
  });

  it('excludes a fully settled archived plan unless the toggle is on', () => {
    const book = ledger({
      groups: [{ id: 'g1', members: ['a', 'b'] }],
      plans: [plan('pl1', 'g1', ['a', 'b'], 'archived')],
      expenses: [expense('e1', 'pl1', 'a', { a: 50000, b: 50000 })],
      settlements: [settlement('s1', 'plan', { planId: 'pl1' }, 'b', 'a', 50000)],
    });
    const off = computeBalances(book, { kind: 'group', id: 'g1' });
    expect(off.planCount).toBe(0);
    const on = computeBalances(book, { kind: 'group', id: 'g1' }, { includeSettledArchived: true });
    expect(on.planCount).toBe(1);
    expect(on.netSum).toBe(0n);
    void base;
  });

  it('keeps a removed group member with a live debt visible', () => {
    const book = ledger({
      groups: [{ id: 'g1', members: ['a'], removedMembers: ['b'] }],
      plans: [plan('pl1', 'g1', ['a', 'b'])],
      expenses: [expense('e1', 'pl1', 'a', { a: 50000, b: 50000 })],
    });
    const group = computeBalances(book, { kind: 'group', id: 'g1' });
    const b = group.members.find((m) => m.profileId === 'b');
    expect(b?.netMinor).toBe(-50000n);
    expect(b?.isRemoved).toBe(true);
    expect(group.netSum).toBe(0n);
  });
});

describe('consistency across scopes', () => {
  it('global equals the sum of every plan plus every group settlement (fuzz)', () => {
    for (let seed = 1; seed <= 40; seed += 1) {
      const book = randomLedger(seed, { members: 5, plans: 3, expenses: 25 });
      const global = computeBalances(book, { kind: 'global' });
      const perPlan = book.plans.map((p) => planNets(book, p.id));

      const groupSettlements = book.settlements.filter((s) => s.scope === 'group' && !s.isDeleted);
      for (const member of global.members) {
        let expected = 0n;
        for (const nets of perPlan) expected += nets.get(member.profileId) ?? 0n;
        for (const s of groupSettlements) {
          if (s.fromProfileId === member.profileId) expected += s.amountMinor;
          if (s.toProfileId === member.profileId) expected -= s.amountMinor;
        }
        expect(member.netMinor).toBe(expected);
      }
      expect(global.netSum).toBe(0n);

      // group scope must agree with global when there is exactly one group and no standalone plans
      const group = computeBalances(book, { kind: 'group', id: book.groups[0]!.id });
      for (const member of group.members) expect(net(group, member.profileId)).toBe(net(global, member.profileId));
    }
  });

  it('sums nets to zero for every scope in a fuzz fixture', () => {
    for (let seed = 1; seed <= 30; seed += 1) {
      const book = randomLedger(seed, { members: 6, plans: 2, expenses: 20 });
      for (const scope of [
        { kind: 'global' as const },
        { kind: 'group' as const, id: 'g1' },
        ...book.plans.map((p) => ({ kind: 'plan' as const, id: p.id })),
      ]) {
        const result = computeBalances(book, scope);
        expect(result.netSum).toBe(0n);
        expect(netSumOf(result.nets)).toBe(0n);
        assertNetsZero(result);
      }
    }
  });
});
