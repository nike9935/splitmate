import type { Ledger, LedgerExpense, LedgerPlan, LedgerSettlement } from '@/lib/domain/balances';

export function expense(
  id: string,
  planId: string,
  paidBy: string,
  shares: Record<string, number>,
  amountMinor?: number,
): LedgerExpense {
  const entries = Object.entries(shares).map(([profileId, shareMinor]) => ({ profileId, shareMinor: BigInt(shareMinor) }));
  const total = amountMinor !== undefined ? BigInt(amountMinor) : entries.reduce((a, b) => a + b.shareMinor, 0n);
  return { id, planId, amountMinor: total, paidBy, shares: entries };
}

export function settlement(
  id: string,
  scope: 'plan' | 'group',
  target: { planId?: string; groupId?: string },
  from: string,
  to: string,
  amountMinor: number,
): LedgerSettlement {
  return {
    id,
    scope,
    planId: target.planId ?? null,
    groupId: target.groupId ?? null,
    fromProfileId: from,
    toProfileId: to,
    amountMinor: BigInt(amountMinor),
  };
}

export function plan(id: string, groupId: string | null, members: string[], status: LedgerPlan['status'] = 'active'): LedgerPlan {
  return { id, groupId, members, status };
}

export function ledger(parts: Partial<Ledger>): Ledger {
  return {
    plans: parts.plans ?? [],
    groups: parts.groups ?? [],
    expenses: parts.expenses ?? [],
    settlements: parts.settlements ?? [],
  };
}

/** Deterministic PRNG so fuzz failures are reproducible. */
export function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

export function randomLedger(seed: number, opts: { members?: number; plans?: number; expenses?: number } = {}): Ledger {
  const random = rng(seed);
  const memberCount = opts.members ?? 5;
  const planCount = opts.plans ?? 3;
  const expenseCount = opts.expenses ?? 40;
  const members = Array.from({ length: memberCount }, (_, i) => `p${i + 1}`);
  const groupId = 'g1';
  const plans: LedgerPlan[] = Array.from({ length: planCount }, (_, i) => ({
    id: `pl${i + 1}`,
    groupId,
    members,
    status: 'active',
  }));

  const expenses: LedgerExpense[] = [];
  for (let i = 0; i < expenseCount; i += 1) {
    const planRef = plans[Math.floor(random() * plans.length)];
    if (!planRef) continue;
    const payer = members[Math.floor(random() * members.length)];
    if (!payer) continue;
    const participants = members.filter(() => random() > 0.35);
    if (participants.length === 0) participants.push(payer);
    const total = Math.floor(random() * 500_000) + 100;
    const base = Math.floor(total / participants.length);
    let remainder = total - base * participants.length;
    const shares: Record<string, number> = {};
    for (const p of participants) {
      let share = base;
      if (remainder > 0) {
        share += 1;
        remainder -= 1;
      }
      shares[p] = share;
    }
    expenses.push(expense(`e${i}`, planRef.id, payer, shares, total));
  }

  const settlements: LedgerSettlement[] = [];
  for (let i = 0; i < 6; i += 1) {
    const from = members[Math.floor(random() * members.length)];
    let to = members[Math.floor(random() * members.length)];
    if (!from || !to) continue;
    if (from === to) to = members[(members.indexOf(from) + 1) % members.length] ?? from;
    if (from === to) continue;
    const useGroup = random() > 0.5;
    settlements.push(
      settlement(
        `s${i}`,
        useGroup ? 'group' : 'plan',
        useGroup ? { groupId } : { planId: plans[0]?.id ?? 'pl1' },
        from,
        to,
        Math.floor(random() * 20_000) + 100,
      ),
    );
  }

  return ledger({ plans, groups: [{ id: groupId, members }], expenses, settlements });
}
