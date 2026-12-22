import 'server-only';
import { redirect } from 'next/navigation';
import { headers } from 'next/headers';
import { getCurrentProfile, getAuthUser, type ProfileRow } from './session';
import { adminClient } from '../supabase/admin';
import { ForbiddenError, NotFoundError, UnauthorizedError } from '../errors';
import { atLeast } from './rbac';

export type { ProfileRow };

export async function requireProfile(): Promise<ProfileRow> {
  const user = await getAuthUser();
  if (!user) throw new UnauthorizedError();
  const profile = await getCurrentProfile();
  if (!profile) throw new UnauthorizedError('No profile is linked to this login yet.');
  if (!profile.is_active) throw new ForbiddenError('This account has been deactivated. Contact support.');
  return profile;
}

/** For pages: send an anonymous visitor to /login instead of throwing. */
export async function requirePageProfile(nextPath = '/dashboard'): Promise<ProfileRow> {
  const user = await getAuthUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(nextPath)}`);
  const profile = await getCurrentProfile();
  if (!profile) redirect('/login?error=no-profile');
  if (!profile.is_active) redirect('/login?error=deactivated');
  return profile;
}

export interface PlanMembership {
  planId: string;
  profileId: string;
  role: 'owner' | 'admin' | 'member';
  plan: {
    id: string;
    name: string;
    group_id: string | null;
    currency: string;
    status: 'active' | 'settled' | 'archived';
    simplify_debts: boolean;
    is_public: boolean;
    start_date: string | null;
    end_date: string | null;
    created_by: string;
    description: string | null;
  };
}

export async function requirePlanMember(
  planId: string,
  options: { role?: 'member' | 'admin' | 'owner'; allowArchived?: boolean } = {},
): Promise<PlanMembership & { profile: ProfileRow }> {
  const profile = await requireProfile();
  const admin = adminClient();

  const { data: plan, error } = await admin
    .from('plans')
    .select('id, name, group_id, currency, status, simplify_debts, is_public, start_date, end_date, created_by, description')
    .eq('id', planId)
    .maybeSingle<PlanMembership['plan']>();

  if (error) throw new NotFoundError('That plan could not be loaded.');
  if (!plan) throw new NotFoundError('That plan does not exist.');

  const { data: membership } = await admin
    .from('plan_members')
    .select('role, status')
    .eq('plan_id', planId)
    .eq('profile_id', profile.id)
    .maybeSingle<{ role: 'owner' | 'admin' | 'member'; status: 'active' | 'removed' }>();

  if (!membership || membership.status !== 'active') {
    throw new ForbiddenError('You are not a member of that plan.');
  }
  if (options.role && !atLeast(membership.role, options.role)) {
    throw new ForbiddenError('You need a higher role on this plan for that.');
  }
  if (!options.allowArchived && plan.status !== 'active' && options.role) {
    throw new ForbiddenError('This plan is not active.');
  }

  return { planId, profileId: profile.id, role: membership.role, plan, profile };
}

export interface GroupMembership {
  groupId: string;
  profileId: string;
  role: 'owner' | 'admin' | 'member';
  group: { id: string; name: string; default_currency: string; is_archived: boolean; created_by: string; emoji: string | null; description: string | null };
}

export async function requireGroupMember(
  groupId: string,
  options: { role?: 'member' | 'admin' | 'owner' } = {},
): Promise<GroupMembership & { profile: ProfileRow }> {
  const profile = await requireProfile();
  const admin = adminClient();

  const { data: group, error } = await admin
    .from('groups')
    .select('id, name, default_currency, is_archived, created_by, emoji, description')
    .eq('id', groupId)
    .maybeSingle<GroupMembership['group']>();

  if (error) throw new NotFoundError('That group could not be loaded.');
  if (!group) throw new NotFoundError('That group does not exist.');

  const { data: membership } = await admin
    .from('group_members')
    .select('role, status')
    .eq('group_id', groupId)
    .eq('profile_id', profile.id)
    .maybeSingle<{ role: 'owner' | 'admin' | 'member'; status: 'active' | 'removed' }>();

  if (!membership || membership.status !== 'active') {
    throw new ForbiddenError('You are not a member of that group.');
  }
  if (options.role && !atLeast(membership.role, options.role)) {
    throw new ForbiddenError('You need a higher role on this group for that.');
  }

  return { groupId, profileId: profile.id, role: membership.role, group, profile };
}

export async function requireAdmin(role?: 'support' | 'super_admin'): Promise<ProfileRow> {
  const profile = await requireProfile();
  if (!profile.is_admin) throw new ForbiddenError('Admin access only.');
  if (role === 'super_admin' && profile.admin_role !== 'super_admin') {
    throw new ForbiddenError('Only a super admin can do that.');
  }
  return profile;
}

export async function requirePageAdmin(): Promise<ProfileRow> {
  const profile = await requirePageProfile('/admin');
  if (!profile.is_admin) redirect('/dashboard');
  return profile;
}

/** Request metadata for audit rows. Safe to call outside a request (returns nulls). */
export function requestMeta(): { ip: string | null; userAgent: string | null } {
  try {
    const h = headers();
    const forwarded = h.get('x-forwarded-for');
    return {
      ip: forwarded ? forwarded.split(',')[0]?.trim() ?? null : h.get('x-real-ip'),
      userAgent: h.get('user-agent'),
    };
  } catch {
    return { ip: null, userAgent: null };
  }
}
