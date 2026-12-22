import { simplifyDebts, type Transfer } from './simplify';
import type { ProfileId } from './splits';

export type { ProfileId };

export type PlanStatus = 'active' | 'settled' | 'archived';
export type SettlementScope = 'plan' | 'group';

export interface LedgerExpense {
  id: string;
  planId: string;
  amountMinor: bigint;
  paidBy: ProfileId;
  shares: { profileId: ProfileId; shareMinor: bigint }[];
  isDeleted?: boolean;
}

export interface LedgerSettlement {
  id: string;
  scope: SettlementScope;
  planId?: string | null;
  groupId?: string | null;
  fromProfileId: ProfileId;
  toProfileId: ProfileId;
  amountMinor: bigint;
  isDeleted?: boolean;
}

export interface LedgerPlan {
  id: string;
  name?: string;
  groupId: string | null;
  status: PlanStatus;
  members: ProfileId[];
}

export interface LedgerGroup {
  id: string;
  name?: string;
  members: ProfileId[];
  /** People removed from the group who may still owe money — never hidden. */
  removedMembers?: ProfileId[];
}

export interface Ledger {
  plans: LedgerPlan[];
  groups: LedgerGroup[];
  expenses: LedgerExpense[];
  settlements: LedgerSettlement[];
}

export type Scope =
  | { kind: 'plan'; id: string }
  | { kind: 'group'; id: string }
  | { kind: 'global' };

export interface ComputeOptions {
  /** Include fully-settled and archived plans that net to zero. Default false. */
  includeSettledArchived?: boolean;
}

export interface MemberBalance {
  profileId: ProfileId;
  paidMinor: bigint;
  owedMinor: bigint;
  settledOutMinor: bigint;
  settledInMinor: bigint;
  netMinor: bigint;
  /** true when the person is in the scope's member list but removed/archived. */
  isRemoved?: boolean;
}

export interface PairDebt {
  /** `from` owes `to` this amount (always positive). */
  from: ProfileId;
  to: ProfileId;
  amountMinor: bigint;
}

export interface PlanContribution {
  planId: string;
  planName?: string;
  status: PlanStatus;
  netMinor: bigint;
}

export interface BalanceResult {
  scope: Scope;
  members: MemberBalance[];
  nets: Map<ProfileId, bigint>;
  /** Pairwise debts, aggregated: `from` owes `to`. */
  pairwise: PairDebt[];
  /** Greedy projection (display only). */
  simplified: Transfer[];
  totalSpendMinor: bigint;
  planContributions: Map<ProfileId, PlanContribution[]>;
  netSum: bigint;
  planCount: number;
}

const pairKey = (from: ProfileId, to: ProfileId) => `${from}\u0000${to}`;

function addTo(map: Map<ProfileId, bigint>, id: ProfileId, amount: bigint): void {
  map.set(id, (map.get(id) ?? 0n) + amount);
}

/** a owes b, recorded in a debtor→creditor matrix. */
function addDebt(matrix: Map<string, bigint>, debtor: ProfileId, creditor: ProfileId, amount: bigint): void {
  if (debtor === creditor || amount === 0n) return;
  const key = pairKey(debtor, creditor);
  matrix.set(key, (matrix.get(key) ?? 0n) + amount);
}

function pairwiseFromMatrix(matrix: Map<string, bigint>, ids: Iterable<ProfileId>): PairDebt[] {
  const seen = new Set<string>();
  const result: PairDebt[] = [];
  const list = [...ids].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  for (const a of list) {
    for (const b of list) {
      if (a >= b) continue;
      const key = `${a}\u0000${b}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const aOwesB = (matrix.get(pairKey(a, b)) ?? 0n) - (matrix.get(pairKey(b, a)) ?? 0n);
      if (aOwesB > 0n) result.push({ from: a, to: b, amountMinor: aOwesB });
      else if (aOwesB < 0n) result.push({ from: b, to: a, amountMinor: -aOwesB });
    }
  }
  return result.sort((x, y) => {
    if (x.from !== y.from) return x.from < y.from ? -1 : 1;
    return x.to < y.to ? -1 : x.to > y.to ? 1 : 0;
  });
}

interface Accumulator {
  paid: Map<ProfileId, bigint>;
  owed: Map<ProfileId, bigint>;
  settledOut: Map<ProfileId, bigint>;
  settledIn: Map<ProfileId, bigint>;
  matrix: Map<string, bigint>;
  ids: Set<ProfileId>;
  totalSpend: bigint;
}

function emptyAccumulator(): Accumulator {
  return {
    paid: new Map(),
    owed: new Map(),
    settledOut: new Map(),
    settledIn: new Map(),
    matrix: new Map(),
    ids: new Set(),
    totalSpend: 0n,
  };
}

function accumulatePlan(acc: Accumulator, planId: string, ledger: Ledger): void {
  for (const expense of ledger.expenses) {
    if (expense.planId !== planId || expense.isDeleted) continue;
    acc.totalSpend += expense.amountMinor;
    acc.ids.add(expense.paidBy);
    addTo(acc.paid, expense.paidBy, expense.amountMinor);
    for (const share of expense.shares) {
      acc.ids.add(share.profileId);
      addTo(acc.owed, share.profileId, share.shareMinor);
      addDebt(acc.matrix, share.profileId, expense.paidBy, share.shareMinor);
    }
  }
  for (const settlement of ledger.settlements) {
    if (settlement.isDeleted || settlement.scope !== 'plan' || settlement.planId !== planId) continue;
    acc.ids.add(settlement.fromProfileId);
    acc.ids.add(settlement.toProfileId);
    addTo(acc.settledOut, settlement.fromProfileId, settlement.amountMinor);
    addTo(acc.settledIn, settlement.toProfileId, settlement.amountMinor);
    addDebt(acc.matrix, settlement.fromProfileId, settlement.toProfileId, -settlement.amountMinor);
  }
}

function accumulateGroupSettlements(acc: Accumulator, groupId: string, ledger: Ledger): void {
  for (const settlement of ledger.settlements) {
    if (settlement.isDeleted || settlement.scope !== 'group' || settlement.groupId !== groupId) continue;
    acc.ids.add(settlement.fromProfileId);
    acc.ids.add(settlement.toProfileId);
    addTo(acc.settledOut, settlement.fromProfileId, settlement.amountMinor);
    addTo(acc.settledIn, settlement.toProfileId, settlement.amountMinor);
    addDebt(acc.matrix, settlement.fromProfileId, settlement.toProfileId, -settlement.amountMinor);
  }
}

function netOf(acc: Accumulator, id: ProfileId): bigint {
  return (
    (acc.paid.get(id) ?? 0n) -
    (acc.owed.get(id) ?? 0n) +
    (acc.settledOut.get(id) ?? 0n) -
    (acc.settledIn.get(id) ?? 0n)
  );
}

function planHasActivity(acc: Accumulator): boolean {
  for (const id of acc.ids) if (netOf(acc, id) !== 0n) return true;
  for (const value of acc.matrix.values()) if (value !== 0n) return true;
  return false;
}

function shouldIncludePlan(plan: LedgerPlan, acc: Accumulator, options: ComputeOptions): boolean {
  if (plan.status === 'active') return true;
  if (options.includeSettledArchived) return true;
  return planHasActivity(acc);
}

function finalise(acc: Accumulator, scope: Scope, extraMembers: Iterable<ProfileId>, planCount: number): BalanceResult {
  const ids = new Set<ProfileId>([...acc.ids, ...extraMembers]);
  const members: MemberBalance[] = [...ids].sort().map((profileId) => ({
    profileId,
    paidMinor: acc.paid.get(profileId) ?? 0n,
    owedMinor: acc.owed.get(profileId) ?? 0n,
    settledOutMinor: acc.settledOut.get(profileId) ?? 0n,
    settledInMinor: acc.settledIn.get(profileId) ?? 0n,
    netMinor: netOf(acc, profileId),
  }));

  const nets = new Map<ProfileId, bigint>();
  for (const m of members) nets.set(m.profileId, m.netMinor);
  const netSum = members.reduce((sum, m) => sum + m.netMinor, 0n);

  return {
    scope,
    members,
    nets,
    pairwise: pairwiseFromMatrix(acc.matrix, ids),
    simplified: simplifyDebts(nets),
    totalSpendMinor: acc.totalSpend,
    planContributions: new Map(),
    netSum,
    planCount,
  };
}

/**
 * One pure function for plan, group and global balances so the three views can
 * never disagree. See spec §8.4 / §8.4.1.
 */
export function computeBalances(ledger: Ledger, scope: Scope, options: ComputeOptions = {}): BalanceResult {
  if (scope.kind === 'plan') {
    const plan = ledger.plans.find((p) => p.id === scope.id);
    if (!plan) throw new Error(`Unknown plan ${scope.id}`);
    const acc = emptyAccumulator();
    accumulatePlan(acc, plan.id, ledger);
    return finalise(acc, scope, plan.members, 1);
  }

  if (scope.kind === 'group') {
    const group = ledger.groups.find((g) => g.id === scope.id);
    if (!group) throw new Error(`Unknown group ${scope.id}`);
    const acc = emptyAccumulator();
    const contributions = new Map<ProfileId, PlanContribution[]>();
    let planCount = 0;

    for (const plan of ledger.plans) {
      if (plan.groupId !== group.id) continue;
      const planAcc = emptyAccumulator();
      accumulatePlan(planAcc, plan.id, ledger);
      if (!shouldIncludePlan(plan, planAcc, options)) continue;
      planCount += 1;
      for (const [id, amount] of planAcc.paid) addTo(acc.paid, id, amount);
      for (const [id, amount] of planAcc.owed) addTo(acc.owed, id, amount);
      for (const [id, amount] of planAcc.settledOut) addTo(acc.settledOut, id, amount);
      for (const [id, amount] of planAcc.settledIn) addTo(acc.settledIn, id, amount);
      for (const [key, amount] of planAcc.matrix) acc.matrix.set(key, (acc.matrix.get(key) ?? 0n) + amount);
      for (const id of planAcc.ids) acc.ids.add(id);
      acc.totalSpend += planAcc.totalSpend;

      for (const id of planAcc.ids) {
        const list = contributions.get(id) ?? [];
        list.push({ planId: plan.id, planName: plan.name, status: plan.status, netMinor: netOf(planAcc, id) });
        contributions.set(id, list);
      }
    }

    accumulateGroupSettlements(acc, group.id, ledger);

    const extra = [...group.members, ...(group.removedMembers ?? [])];
    const result = finalise(acc, scope, extra, planCount);
    result.planContributions = contributions;
    for (const member of result.members) {
      const removed = (group.removedMembers ?? []).includes(member.profileId);
      if (removed) member.isRemoved = true;
    }
    return result;
  }

  // global
  const acc = emptyAccumulator();
  let planCount = 0;
  for (const plan of ledger.plans) {
    const planAcc = emptyAccumulator();
    accumulatePlan(planAcc, plan.id, ledger);
    if (!shouldIncludePlan(plan, planAcc, options)) continue;
    planCount += 1;
    for (const [id, amount] of planAcc.paid) addTo(acc.paid, id, amount);
    for (const [id, amount] of planAcc.owed) addTo(acc.owed, id, amount);
    for (const [id, amount] of planAcc.settledOut) addTo(acc.settledOut, id, amount);
    for (const [id, amount] of planAcc.settledIn) addTo(acc.settledIn, id, amount);
    for (const [key, amount] of planAcc.matrix) acc.matrix.set(key, (acc.matrix.get(key) ?? 0n) + amount);
    for (const id of planAcc.ids) acc.ids.add(id);
    acc.totalSpend += planAcc.totalSpend;
  }
  for (const group of ledger.groups) accumulateGroupSettlements(acc, group.id, ledger);
  return finalise(acc, scope, [], planCount);
}

/** Per-plan net maps — the primitive the group view is built from. */
export function planNets(ledger: Ledger, planId: string): Map<ProfileId, bigint> {
  const acc = emptyAccumulator();
  accumulatePlan(acc, planId, ledger);
  const plan = ledger.plans.find((p) => p.id === planId);
  const ids = new Set<ProfileId>([...acc.ids, ...(plan?.members ?? [])]);
  const nets = new Map<ProfileId, bigint>();
  for (const id of ids) nets.set(id, netOf(acc, id));
  return nets;
}

/**
 * Σ net === 0 is an invariant of double-entry bookkeeping. A non-zero sum is a
 * bug, so we throw in development and log loudly in production.
 */
export function assertNetsZero(result: BalanceResult, label = 'balances'): void {
  if (result.netSum === 0n) return;
  const detail = result.members.map((m) => `${m.profileId}:${m.netMinor}`).join(', ');
  const message = `[${label}] nets do not sum to zero (sum=${result.netSum}). ${detail}`;
  if (process.env.NODE_ENV !== 'production') throw new Error(message);
  // eslint-disable-next-line no-console
  console.error(message);
}

export function netSumOf(nets: Map<ProfileId, bigint>): bigint {
  let total = 0n;
  for (const value of nets.values()) total += value;
  return total;
}
