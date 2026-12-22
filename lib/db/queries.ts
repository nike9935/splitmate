import 'server-only';
import { adminClient } from '../supabase/admin';
import { logger } from '../logger';
import type { AuditRow, ExpenseRow, GroupRow, PlanRow, ProfileLite, SettlementRow } from './types';

const PROFILE_COLUMNS =
  'id, auth_user_id, display_name, email, avatar_url, is_placeholder, is_active, is_admin, admin_role, default_currency, phone, is_verified, created_at, last_seen_at';

export async function getProfileMap(ids: string[]): Promise<Map<string, ProfileLite>> {
  const unique = [...new Set(ids.filter(Boolean))];
  const map = new Map<string, ProfileLite>();
  if (unique.length === 0) return map;
  const { data, error } = await adminClient().from('profiles').select(PROFILE_COLUMNS).in('id', unique);
  if (error) logger.error('getProfileMap failed', { error: error.message });
  for (const row of (data ?? []) as ProfileLite[]) map.set(row.id, row);
  return map;
}

export async function getProfileById(id: string): Promise<ProfileLite | null> {
  const { data } = await adminClient().from('profiles').select(PROFILE_COLUMNS).eq('id', id).maybeSingle<ProfileLite>();
  return data ?? null;
}

export async function getProfileByEmail(email: string): Promise<ProfileLite | null> {
  const { data } = await adminClient()
    .from('profiles')
    .select(PROFILE_COLUMNS)
    .ilike('email', email.trim().toLowerCase())
    .maybeSingle<ProfileLite>();
  return data ?? null;
}

export interface FriendEntry {
  friendshipId: string;
  status: 'pending' | 'accepted' | 'blocked';
  direction: 'outgoing' | 'incoming';
  other: ProfileLite;
}

export async function listFriendships(profileId: string): Promise<FriendEntry[]> {
  const admin = adminClient();
  const { data, error } = await admin
    .from('friendships')
    .select('id, requester_id, addressee_id, status, created_at')
    .or(`requester_id.eq.${profileId},addressee_id.eq.${profileId}`);
  if (error) {
    logger.error('listFriendships failed', { error: error.message });
    return [];
  }

  const rows = (data ?? []) as { id: string; requester_id: string; addressee_id: string; status: FriendEntry['status'] }[];
  const others = rows.map((r) => (r.requester_id === profileId ? r.addressee_id : r.requester_id));
  const profiles = await getProfileMap(others);

  return rows
    .map((row) => {
      const otherId = row.requester_id === profileId ? row.addressee_id : row.requester_id;
      const other = profiles.get(otherId);
      if (!other) return null;
      return {
        friendshipId: row.id,
        status: row.status,
        direction: row.requester_id === profileId ? ('outgoing' as const) : ('incoming' as const),
        other,
      };
    })
    .filter((v): v is FriendEntry => v !== null);
}

export async function listPlaceholderFriends(profileId: string): Promise<ProfileLite[]> {
  const { data } = await adminClient()
    .from('profiles')
    .select(PROFILE_COLUMNS)
    .eq('created_by', profileId)
    .eq('is_placeholder', true)
    .eq('is_active', true);
  return (data ?? []) as ProfileLite[];
}

export interface GroupSummary {
  group: GroupRow;
  role: 'owner' | 'admin' | 'member';
  memberCount: number;
  planCount: number;
  members: ProfileLite[];
}

export async function listGroupsForProfile(profileId: string): Promise<GroupSummary[]> {
  const admin = adminClient();
  const { data: memberships } = await admin
    .from('group_members')
    .select('group_id, role')
    .eq('profile_id', profileId)
    .eq('status', 'active');
  const rows = (memberships ?? []) as { group_id: string; role: GroupSummary['role'] }[];
  if (rows.length === 0) return [];

  const groupIds = rows.map((r) => r.group_id);
  const [{ data: groups }, { data: allMembers }, { data: plans }] = await Promise.all([
    admin
      .from('groups')
      .select('id, name, description, emoji, default_currency, created_by, is_archived, created_at')
      .in('id', groupIds),
    admin.from('group_members').select('group_id, profile_id').in('group_id', groupIds).eq('status', 'active'),
    admin.from('plans').select('id, group_id').in('group_id', groupIds),
  ]);

  const memberRows = (allMembers ?? []) as { group_id: string; profile_id: string }[];
  const profileMap = await getProfileMap(memberRows.map((m) => m.profile_id));

  return ((groups ?? []) as GroupRow[])
    .map((group) => {
      const membership = rows.find((r) => r.group_id === group.id);
      if (!membership) return null;
      const members = memberRows
        .filter((m) => m.group_id === group.id)
        .map((m) => profileMap.get(m.profile_id))
        .filter((p): p is ProfileLite => Boolean(p));
      return {
        group,
        role: membership.role,
        memberCount: members.length,
        planCount: ((plans ?? []) as { id: string; group_id: string }[]).filter((p) => p.group_id === group.id).length,
        members,
      };
    })
    .filter((g): g is GroupSummary => g !== null)
    .sort((a, b) => a.group.name.localeCompare(b.group.name));
}

export async function getGroupWithMembers(groupId: string): Promise<{ group: GroupRow; members: (ProfileLite & { role: string; status: string })[] } | null> {
  const admin = adminClient();
  const { data: group } = await admin
    .from('groups')
    .select('id, name, description, emoji, default_currency, created_by, is_archived, created_at')
    .eq('id', groupId)
    .maybeSingle<GroupRow>();
  if (!group) return null;

  const { data: members } = await admin.from('group_members').select('profile_id, role, status').eq('group_id', groupId);
  const rows = (members ?? []) as { profile_id: string; role: string; status: string }[];
  const profileMap = await getProfileMap(rows.map((m) => m.profile_id));
  return {
    group,
    members: rows
      .map((m) => {
        const profile = profileMap.get(m.profile_id);
        return profile ? { ...profile, role: m.role, status: m.status } : null;
      })
      .filter((m): m is ProfileLite & { role: string; status: string } => m !== null),
  };
}

export async function listPlansForGroup(groupId: string): Promise<PlanRow[]> {
  const { data } = await adminClient()
    .from('plans')
    .select('id, group_id, name, description, currency, start_date, end_date, status, simplify_debts, is_public, created_by, created_at')
    .eq('group_id', groupId)
    .order('created_at', { ascending: false });
  return (data ?? []) as PlanRow[];
}

export async function getPlan(planId: string): Promise<PlanRow | null> {
  const { data } = await adminClient()
    .from('plans')
    .select('id, group_id, name, description, currency, start_date, end_date, status, simplify_debts, is_public, created_by, created_at')
    .eq('id', planId)
    .maybeSingle<PlanRow>();
  return data ?? null;
}

export async function listPlanMembers(planId: string): Promise<(ProfileLite & { role: string; status: string })[]> {
  const { data } = await adminClient().from('plan_members').select('profile_id, role, status').eq('plan_id', planId);
  const rows = (data ?? []) as { profile_id: string; role: string; status: string }[];
  const profileMap = await getProfileMap(rows.map((r) => r.profile_id));
  return rows
    .map((r) => {
      const profile = profileMap.get(r.profile_id);
      return profile ? { ...profile, role: r.role, status: r.status } : null;
    })
    .filter((p): p is ProfileLite & { role: string; status: string } => p !== null);
}

export async function listPlanExpenses(planId: string): Promise<ExpenseRow[]> {
  const { data } = await adminClient()
    .from('expenses')
    .select(
      'id, plan_id, description, amount_minor, currency, category, split_type, paid_by, expense_date, notes, receipt_path, created_by, is_deleted, created_at, expense_participants(profile_id, share_amount_minor, share_weight)',
    )
    .eq('plan_id', planId)
    .eq('is_deleted', false)
    .order('expense_date', { ascending: false })
    .order('created_at', { ascending: false });
  return (data ?? []) as ExpenseRow[];
}

export async function getExpense(expenseId: string): Promise<ExpenseRow | null> {
  const { data } = await adminClient()
    .from('expenses')
    .select(
      'id, plan_id, description, amount_minor, currency, category, split_type, paid_by, expense_date, notes, receipt_path, created_by, is_deleted, created_at, expense_participants(profile_id, share_amount_minor, share_weight)',
    )
    .eq('id', expenseId)
    .maybeSingle<ExpenseRow>();
  return data ?? null;
}

export async function listSettlements(params: { planId?: string; groupId?: string }): Promise<SettlementRow[]> {
  const admin = adminClient();
  let query = admin
    .from('settlements')
    .select('id, scope, plan_id, group_id, from_profile_id, to_profile_id, amount_minor, currency, method, note, settled_at, recorded_by, is_deleted')
    .eq('is_deleted', false)
    .order('settled_at', { ascending: false });
  if (params.planId) query = query.eq('plan_id', params.planId);
  if (params.groupId) query = query.eq('group_id', params.groupId);
  const { data } = await query;
  return (data ?? []) as SettlementRow[];
}

export async function recentActivity(profileId: string, limit = 20): Promise<AuditRow[]> {
  const admin = adminClient();
  const [{ data: planMembers }, { data: groupMembers }] = await Promise.all([
    admin.from('plan_members').select('plan_id').eq('profile_id', profileId),
    admin.from('group_members').select('group_id').eq('profile_id', profileId),
  ]);
  const planIds = ((planMembers ?? []) as { plan_id: string }[]).map((p) => p.plan_id);
  const groupIds = ((groupMembers ?? []) as { group_id: string }[]).map((g) => g.group_id);

  const filters: string[] = [`actor_id.eq.${profileId}`];
  if (planIds.length > 0) filters.push(`entity_id.in.(${planIds.join(',')})`);
  if (groupIds.length > 0) filters.push(`entity_id.in.(${groupIds.join(',')})`);

  const { data, error } = await admin
    .from('audit_logs')
    .select('id, actor_type, actor_id, action, entity_type, entity_id, before_data, after_data, ip, user_agent, created_at')
    .or(filters.join(','))
    .order('created_at', { ascending: false })
    .limit(limit);

  if (error) {
    logger.warn('recentActivity failed', { error: error.message });
    return [];
  }
  return (data ?? []) as AuditRow[];
}

export async function getShareLink(planId: string): Promise<{
  id: string;
  token: string;
  is_active: boolean;
  expires_at: string | null;
  view_count: number;
  last_viewed_at: string | null;
} | null> {
  const { data } = await adminClient()
    .from('share_links')
    .select('id, token, is_active, expires_at, view_count, last_viewed_at')
    .eq('plan_id', planId)
    .eq('is_active', true)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  return (data as { id: string; token: string; is_active: boolean; expires_at: string | null; view_count: number; last_viewed_at: string | null } | null) ?? null;
}

export async function getSetting<T>(key: string, fallback: T): Promise<T> {
  const { data } = await adminClient().from('app_settings').select('value').eq('key', key).maybeSingle<{ value: T }>();
  return data?.value ?? fallback;
}

export async function unreadNotifications(profileId: string): Promise<number> {
  const { count } = await adminClient()
    .from('notifications')
    .select('id', { count: 'exact', head: true })
    .eq('profile_id', profileId)
    .is('read_at', null);
  return count ?? 0;
}
