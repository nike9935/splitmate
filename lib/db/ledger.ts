import 'server-only';
import { adminClient } from '../supabase/admin';
import { toMinor } from '../domain/money';
import type { Ledger, LedgerExpense, LedgerPlan, LedgerSettlement } from '../domain/balances';
import { logger } from '../logger';

interface PlanQueryRow {
  id: string;
  name: string;
  group_id: string | null;
  status: 'active' | 'settled' | 'archived';
}

interface ExpenseQueryRow {
  id: string;
  plan_id: string;
  amount_minor: number;
  paid_by: string;
  expense_participants: { profile_id: string; share_amount_minor: number }[] | null;
}

interface SettlementQueryRow {
  id: string;
  scope: 'plan' | 'group';
  plan_id: string | null;
  group_id: string | null;
  from_profile_id: string;
  to_profile_id: string;
  amount_minor: number;
}

/**
 * Build the pure-domain ledger (lib/domain/balances.ts) from the database, so the
 * plan, group and dashboard views all run the exact same, unit-tested maths.
 */
export async function buildLedger(options: {
  planIds?: string[];
  groupIds?: string[];
  includeDeleted?: boolean;
}): Promise<Ledger> {
  const admin = adminClient();
  let planIds = options.planIds ?? [];

  if (options.groupIds && options.groupIds.length > 0) {
    const { data: groupPlans, error } = await admin.from('plans').select('id').in('group_id', options.groupIds);
    if (error) logger.error('ledger plans query failed', { error: error.message });
    planIds = [...new Set([...planIds, ...((groupPlans ?? []) as { id: string }[]).map((p) => p.id)])];
  }

  if (planIds.length === 0) {
    const groupIds = options.groupIds ?? [];
    if (groupIds.length === 0) return { plans: [], groups: [], expenses: [], settlements: [] };
  }

  const [plansRes, membersRes, expensesRes, settlementsRes, groupsRes, groupMembersRes] = await Promise.all([
    planIds.length > 0
      ? admin.from('plans').select('id, name, group_id, status').in('id', planIds)
      : Promise.resolve({ data: [], error: null }),
    planIds.length > 0
      ? admin.from('plan_members').select('plan_id, profile_id, status').in('plan_id', planIds)
      : Promise.resolve({ data: [], error: null }),
    planIds.length > 0
      ? admin
          .from('expenses')
          .select('id, plan_id, amount_minor, paid_by, is_deleted, expense_participants(profile_id, share_amount_minor)')
          .in('plan_id', planIds)
      : Promise.resolve({ data: [], error: null }),
    planIds.length > 0
      ? admin
          .from('settlements')
          .select('id, scope, plan_id, group_id, from_profile_id, to_profile_id, amount_minor, is_deleted')
          .in('plan_id', planIds)
      : Promise.resolve({ data: [], error: null }),
    (options.groupIds ?? []).length > 0
      ? admin.from('groups').select('id, name').in('id', options.groupIds ?? [])
      : Promise.resolve({ data: [], error: null }),
    (options.groupIds ?? []).length > 0
      ? admin.from('group_members').select('group_id, profile_id, status').in('group_id', options.groupIds ?? [])
      : Promise.resolve({ data: [], error: null }),
  ]);

  const plans = (plansRes.data ?? []) as PlanQueryRow[];
  const members = (membersRes.data ?? []) as { plan_id: string; profile_id: string; status: string }[];
  const expenses = (expensesRes.data ?? []) as (ExpenseQueryRow & { is_deleted: boolean })[];
  const planSettlements = (settlementsRes.data ?? []) as (SettlementQueryRow & { is_deleted: boolean })[];

  const membersByPlan = new Map<string, string[]>();
  for (const member of members) {
    if (member.status !== 'active') continue;
    const list = membersByPlan.get(member.plan_id) ?? [];
    list.push(member.profile_id);
    membersByPlan.set(member.plan_id, list);
  }

  const ledgerPlans: LedgerPlan[] = plans.map((p) => ({
    id: p.id,
    name: p.name,
    groupId: p.group_id,
    status: p.status,
    members: membersByPlan.get(p.id) ?? [],
  }));

  const ledgerExpenses: LedgerExpense[] = expenses
    .filter((e) => options.includeDeleted || !e.is_deleted)
    .map((e) => ({
      id: e.id,
      planId: e.plan_id,
      amountMinor: toMinor(e.amount_minor),
      paidBy: e.paid_by,
      shares: (e.expense_participants ?? []).map((s) => ({
        profileId: s.profile_id,
        shareMinor: toMinor(s.share_amount_minor),
      })),
    }));

  const ledgerSettlements: LedgerSettlement[] = planSettlements.map((s) => ({
    id: s.id,
    scope: s.scope,
    planId: s.plan_id,
    groupId: s.group_id,
    fromProfileId: s.from_profile_id,
    toProfileId: s.to_profile_id,
    amountMinor: toMinor(s.amount_minor),
    isDeleted: s.is_deleted,
  }));

  // Group-scoped settlements for the groups involved.
  const groupIds = options.groupIds ?? [];
  if (groupIds.length > 0) {
    const { data } = await admin
      .from('settlements')
      .select('id, scope, plan_id, group_id, from_profile_id, to_profile_id, amount_minor, is_deleted')
      .in('group_id', groupIds);
    for (const s of (data ?? []) as (SettlementQueryRow & { is_deleted: boolean })[]) {
      if (!ledgerSettlements.some((x) => x.id === s.id)) {
        ledgerSettlements.push({
          id: s.id,
          scope: s.scope,
          planId: s.plan_id,
          groupId: s.group_id,
          fromProfileId: s.from_profile_id,
          toProfileId: s.to_profile_id,
          amountMinor: toMinor(s.amount_minor),
          isDeleted: s.is_deleted,
        });
      }
    }
  }

  const groupRows = (groupsRes.data ?? []) as { id: string; name: string }[];
  const groupMemberRows = (groupMembersRes.data ?? []) as { group_id: string; profile_id: string; status: string }[];
  const ledgerGroups = groupRows.map((g) => ({
    id: g.id,
    name: g.name,
    members: groupMemberRows.filter((m) => m.group_id === g.id && m.status === 'active').map((m) => m.profile_id),
    removedMembers: groupMemberRows.filter((m) => m.group_id === g.id && m.status === 'removed').map((m) => m.profile_id),
  }));

  return { plans: ledgerPlans, groups: ledgerGroups, expenses: ledgerExpenses, settlements: ledgerSettlements };
}

/** Plan ids a person can see, plus the groups they belong to. */
export async function membershipIndex(profileId: string): Promise<{ planIds: string[]; groupIds: string[] }> {
  const admin = adminClient();
  const [{ data: planMembers }, { data: groupMembers }] = await Promise.all([
    admin.from('plan_members').select('plan_id').eq('profile_id', profileId).eq('status', 'active'),
    admin.from('group_members').select('group_id').eq('profile_id', profileId).eq('status', 'active'),
  ]);
  return {
    planIds: ((planMembers ?? []) as { plan_id: string }[]).map((p) => p.plan_id),
    groupIds: ((groupMembers ?? []) as { group_id: string }[]).map((g) => g.group_id),
  };
}

export async function loadGlobalLedger(profileId: string): Promise<Ledger> {
  const { planIds, groupIds } = await membershipIndex(profileId);
  const ledger = await buildLedger({ planIds, groupIds });
  return ledger;
}
