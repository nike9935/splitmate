'use server';

import { revalidatePath } from 'next/cache';
import { adminClient } from '../supabase/admin';
import { requireProfile, requestMeta } from '../auth/guards';
import { toActionResult, ValidationError, type ActionResult } from '../errors';
import { writeAudit, notify } from '../audit';
import { str } from './utils';

export interface InviteDetails {
  id: string;
  type: 'app' | 'group' | 'plan';
  email: string | null;
  status: 'pending' | 'accepted' | 'revoked' | 'expired';
  expires_at: string;
  groupId: string | null;
  planId: string | null;
  invitedBy: string;
  targetName: string;
  memberNames: string[];
}

export async function getInviteByToken(token: string): Promise<InviteDetails | null> {
  const admin = adminClient();
  const { data: invite } = await admin
    .from('invites')
    .select('id, type, email, status, expires_at, group_id, plan_id, invited_by')
    .eq('token', token)
    .maybeSingle<{
      id: string;
      type: 'app' | 'group' | 'plan';
      email: string | null;
      status: 'pending' | 'accepted' | 'revoked' | 'expired';
      expires_at: string;
      group_id: string | null;
      plan_id: string | null;
      invited_by: string;
    }>();
  if (!invite) return null;

  const expired = new Date(invite.expires_at).getTime() < Date.now();
  const status = expired && invite.status === 'pending' ? 'expired' : invite.status;

  let targetName = 'SplitMate';
  let memberIds: string[] = [];
  if (invite.group_id) {
    const [{ data: group }, { data: members }] = await Promise.all([
      admin.from('groups').select('name').eq('id', invite.group_id).maybeSingle<{ name: string }>(),
      admin.from('group_members').select('profile_id').eq('group_id', invite.group_id).eq('status', 'active'),
    ]);
    targetName = group?.name ?? 'a group';
    memberIds = ((members ?? []) as { profile_id: string }[]).map((m) => m.profile_id);
  } else if (invite.plan_id) {
    const [{ data: plan }, { data: members }] = await Promise.all([
      admin.from('plans').select('name').eq('id', invite.plan_id).maybeSingle<{ name: string }>(),
      admin.from('plan_members').select('profile_id').eq('plan_id', invite.plan_id).eq('status', 'active'),
    ]);
    targetName = plan?.name ?? 'a plan';
    memberIds = ((members ?? []) as { profile_id: string }[]).map((m) => m.profile_id);
  }

  const { data: profiles } = memberIds.length
    ? await admin.from('profiles').select('display_name').in('id', memberIds.slice(0, 8))
    : { data: [] };

  return {
    id: invite.id,
    type: invite.type,
    email: invite.email,
    status,
    expires_at: invite.expires_at,
    groupId: invite.group_id,
    planId: invite.plan_id,
    invitedBy: invite.invited_by,
    targetName,
    memberNames: ((profiles ?? []) as { display_name: string }[]).map((p) => p.display_name),
  };
}

export async function acceptInviteAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  try {
    const token = str(formData, 'token');
    const me = await requireProfile();
    const invite = await getInviteByToken(token);
    if (!invite) throw new ValidationError('That invite does not exist.');
    if (invite.status !== 'pending') throw new ValidationError(`That invite is ${invite.status}.`);

    const admin = adminClient();

    if (invite.groupId) {
      const { error } = await admin
        .from('group_members')
        .upsert(
          { group_id: invite.groupId, profile_id: me.id, role: 'member', status: 'active', invited_by: invite.invitedBy },
          { onConflict: 'group_id,profile_id' },
        );
      if (error) throw new ValidationError(error.message);
    }
    if (invite.planId) {
      const { error } = await admin
        .from('plan_members')
        .upsert(
          { plan_id: invite.planId, profile_id: me.id, role: 'member', status: 'active', added_by: invite.invitedBy },
          { onConflict: 'plan_id,profile_id' },
        );
      if (error) throw new ValidationError(error.message);
    }

    await admin
      .from('invites')
      .update({ status: 'accepted', accepted_by: me.id, accepted_at: new Date().toISOString() })
      .eq('id', invite.id);

    await writeAudit({
      actorType: 'user',
      actorId: me.id,
      action: 'invite.accept',
      entityType: 'invite',
      entityId: invite.id,
      before: { status: 'pending' },
      after: { status: 'accepted' },
      ...requestMeta(),
    });

    await notify([
      {
        profileId: invite.invitedBy,
        type: 'invite_accepted',
        title: `${me.display_name} joined ${invite.targetName}`,
        link: invite.groupId ? `/groups/${invite.groupId}` : invite.planId ? `/plans/${invite.planId}` : '/dashboard',
      },
    ]);

    revalidatePath('/dashboard');
    if (invite.groupId) revalidatePath(`/groups/${invite.groupId}`);
    if (invite.planId) revalidatePath(`/plans/${invite.planId}`);

    return {
      ok: true,
      message: `You are in. Welcome to ${invite.targetName}.`,
      data: { redirect: invite.groupId ? `/groups/${invite.groupId}` : invite.planId ? `/plans/${invite.planId}` : '/dashboard' },
    };
  } catch (error) {
    return toActionResult(error);
  }
}

export async function revokeInviteAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  try {
    const inviteId = str(formData, 'inviteId');
    const me = await requireProfile();
    const admin = adminClient();
    const { data: invite } = await admin
      .from('invites')
      .select('id, invited_by, status')
      .eq('id', inviteId)
      .maybeSingle<{ id: string; invited_by: string; status: string }>();
    if (!invite) throw new ValidationError('That invite no longer exists.');
    if (invite.invited_by !== me.id && !me.is_admin) throw new ValidationError('You cannot revoke that invite.');

    await admin.from('invites').update({ status: 'revoked' }).eq('id', inviteId);
    await writeAudit({
      actorType: 'user',
      actorId: me.id,
      action: 'invite.revoke',
      entityType: 'invite',
      entityId: inviteId,
      before: invite,
      after: { status: 'revoked' },
      ...requestMeta(),
    });
    return { ok: true, message: 'Invite revoked.' };
  } catch (error) {
    return toActionResult(error);
  }
}
