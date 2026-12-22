import 'server-only';
import { adminClient } from '../supabase/admin';
import { computeBalances } from '../domain/balances';
import { toMinor } from '../domain/money';
import { buildLedger } from '../db/ledger';
import { logger } from '../logger';

/**
 * The ONLY shape the public share page and /api/share/[token] may expose.
 * display_name, avatar_url and share amounts. Never emails, phones, ids,
 * notes or receipt URLs.
 */
export interface PublicShareView {
  planName: string;
  description: string | null;
  groupName: string | null;
  currency: string;
  startDate: string | null;
  endDate: string | null;
  simplifyDebts: boolean;
  totalSpendMinor: string;
  memberNames: string[];
  members: { name: string; avatarUrl: string | null }[];
  expenses: {
    date: string;
    description: string;
    category: string;
    amountMinor: string;
    paidByName: string;
    shares: { name: string; amountMinor: string }[];
  }[];
  transfers: { fromName: string; toName: string; amountMinor: string }[];
  pairwise: { fromName: string; toName: string; amountMinor: string }[];
  netByPerson: { name: string; netMinor: string }[];
  ownerName: string;
  viewCount: number;
}

interface ShareLookup {
  planId: string;
  viewCount: number;
}

export async function resolveShareToken(token: string): Promise<ShareLookup | null> {
  if (!token || token.length < 16) return null;
  const admin = adminClient();
  const { data } = await admin
    .from('share_links')
    .select('id, plan_id, is_active, expires_at, revoked_at, view_count')
    .eq('token', token)
    .maybeSingle<{
      id: string;
      plan_id: string;
      is_active: boolean;
      expires_at: string | null;
      revoked_at: string | null;
      view_count: number;
    }>();

  if (!data) return null;
  if (!data.is_active || data.revoked_at) return null;
  if (data.expires_at && new Date(data.expires_at).getTime() < Date.now()) return null;

  const { data: plan } = await admin.from('plans').select('id, is_public').eq('id', data.plan_id).maybeSingle<{ id: string; is_public: boolean }>();
  if (!plan || !plan.is_public) return null;

  return { planId: data.plan_id, viewCount: data.view_count };
}

export async function registerView(token: string): Promise<void> {
  try {
    await adminClient().rpc('register_share_view', { p_token: token });
  } catch (error) {
    logger.warn('register_share_view failed', { error: error instanceof Error ? error.message : String(error) });
  }
}

export async function loadPublicPlan(token: string): Promise<PublicShareView | null> {
  const lookup = await resolveShareToken(token);
  if (!lookup) return null;

  const admin = adminClient();
  const { data: plan } = await admin
    .from('plans')
    .select('id, name, description, currency, start_date, end_date, simplify_debts, group_id, created_by')
    .eq('id', lookup.planId)
    .maybeSingle<{
      id: string;
      name: string;
      description: string | null;
      currency: string;
      start_date: string | null;
      end_date: string | null;
      simplify_debts: boolean;
      group_id: string | null;
      created_by: string;
    }>();
  if (!plan) return null;

  const [ledger, membersRes, groupRes, ownerRes, expensesRes] = await Promise.all([
    buildLedger({ planIds: [plan.id] }),
    admin.from('plan_members').select('profile_id, status').eq('plan_id', plan.id),
    plan.group_id ? admin.from('groups').select('name').eq('id', plan.group_id).maybeSingle<{ name: string }>() : Promise.resolve({ data: null }),
    admin.from('profiles').select('display_name').eq('id', plan.created_by).maybeSingle<{ display_name: string }>(),
    admin
      .from('expenses')
      .select('id, description, amount_minor, category, expense_date, paid_by, is_deleted, expense_participants(profile_id, share_amount_minor)')
      .eq('plan_id', plan.id)
      .eq('is_deleted', false)
      .order('expense_date', { ascending: false }),
  ]);

  const memberIds = ((membersRes.data ?? []) as { profile_id: string; status: string }[])
    .filter((m) => m.status === 'active')
    .map((m) => m.profile_id);

  const { data: profiles } = memberIds.length
    ? await admin.from('profiles').select('id, display_name, avatar_url').in('id', memberIds)
    : { data: [] };

  const nameById = new Map<string, { name: string; avatarUrl: string | null }>();
  for (const row of (profiles ?? []) as { id: string; display_name: string; avatar_url: string | null }[]) {
    nameById.set(row.id, { name: row.display_name, avatarUrl: row.avatar_url });
  }
  const nameOf = (id: string) => nameById.get(id)?.name ?? 'Member';

  const balances = computeBalances(ledger, { kind: 'plan', id: plan.id });

  return {
    planName: plan.name,
    description: plan.description,
    groupName: groupRes.data?.name ?? null,
    currency: plan.currency,
    startDate: plan.start_date,
    endDate: plan.end_date,
    simplifyDebts: plan.simplify_debts,
    totalSpendMinor: balances.totalSpendMinor.toString(),
    memberNames: [...nameById.values()].map((m) => m.name),
    members: [...nameById.values()],
    expenses: ((expensesRes.data ?? []) as {
      id: string;
      description: string;
      amount_minor: number;
      category: string;
      expense_date: string;
      paid_by: string;
      expense_participants: { profile_id: string; share_amount_minor: number }[];
    }[]).map((expense) => ({
      date: expense.expense_date,
      description: expense.description,
      category: expense.category,
      amountMinor: toMinor(expense.amount_minor).toString(),
      paidByName: nameOf(expense.paid_by),
      shares: expense.expense_participants.map((share) => ({
        name: nameOf(share.profile_id),
        amountMinor: toMinor(share.share_amount_minor).toString(),
      })),
    })),
    transfers: balances.simplified.map((t) => ({ fromName: nameOf(t.from), toName: nameOf(t.to), amountMinor: t.amountMinor.toString() })),
    pairwise: balances.pairwise.map((p) => ({ fromName: nameOf(p.from), toName: nameOf(p.to), amountMinor: p.amountMinor.toString() })),
    netByPerson: balances.members
      .filter((m) => m.netMinor !== 0n)
      .map((m) => ({ name: nameOf(m.profileId), netMinor: m.netMinor.toString() })),
    ownerName: ownerRes.data?.display_name ?? 'the plan owner',
    viewCount: lookup.viewCount,
  };
}
