'use server';

import { revalidatePath } from 'next/cache';
import { adminClient } from '../supabase/admin';
import { requireGroupMember, requireProfile, requestMeta } from '../auth/guards';
import { createGroupSchema, groupInviteSchema, groupMemberSchema, groupRoleSchema, updateGroupSchema } from '../validation/groups';
import { toActionResult, ValidationError, type ActionResult } from '../errors';
import { writeAudit, notify } from '../audit';
import { newToken } from '../ids';
import { sendEmail, inviteEmail } from '../email';
import { loadGlobalLedger } from '../db/ledger';
import { computeBalances } from '../domain/balances';
import { formatMinor } from '../domain/money';
import { bool, list, str } from './utils';
import { getSetting } from '../db/queries';

export async function createGroupAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  try {
    const me = await requireProfile();
    const input = createGroupSchema.parse({
      name: str(formData, 'name'),
      description: str(formData, 'description'),
      emoji: str(formData, 'emoji') || '🏝️',
      currency: str(formData, 'currency') || me.default_currency,
      memberIds: list(formData, 'memberIds'),
    });

    const maxMembers = await getSetting('max_members_per_plan', 50);
    if (input.memberIds.length + 1 > maxMembers) {
      throw new ValidationError(`Groups are limited to ${maxMembers} members on this plan.`);
    }

    const admin = adminClient();
    const { data: group, error } = await admin
      .from('groups')
      .insert({
        name: input.name,
        description: input.description,
        emoji: input.emoji,
        default_currency: input.currency,
        created_by: me.id,
      })
      .select('id, name')
      .single<{ id: string; name: string }>();
    if (error) throw new ValidationError(error.message);

    const rows: { group_id: string; profile_id: string; role: 'owner' | 'admin' | 'member'; invited_by: string }[] = [
      { group_id: group.id, profile_id: me.id, role: 'owner', invited_by: me.id },
    ];
    for (const profileId of [...new Set(input.memberIds)]) {
      if (profileId === me.id) continue;
      rows.push({ group_id: group.id, profile_id: profileId, role: 'member', invited_by: me.id });
    }
    const { error: memberError } = await admin.from('group_members').insert(rows);
    if (memberError) throw new ValidationError(memberError.message);

    await writeAudit({
      actorType: 'user',
      actorId: me.id,
      action: 'group.create',
      entityType: 'group',
      entityId: group.id,
      after: { name: input.name, members: rows.length },
      ...requestMeta(),
    });

    await notify(
      rows
        .filter((r) => r.profile_id !== me.id)
        .map((r) => ({
          profileId: r.profile_id,
          type: 'group_added',
          title: `${me.display_name} added you to ${input.name}`,
          link: `/groups/${group.id}`,
        })),
    );

    revalidatePath('/groups');
    revalidatePath('/dashboard');
    return { ok: true, message: `Group "${group.name}" created.`, data: { groupId: group.id } };
  } catch (error) {
    return toActionResult(error);
  }
}

export async function updateGroupAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  try {
    const input = updateGroupSchema.parse({
      groupId: str(formData, 'groupId'),
      name: str(formData, 'name'),
      description: str(formData, 'description'),
      emoji: str(formData, 'emoji') || '🏝️',
    });
    const { profile } = await requireGroupMember(input.groupId, { role: 'admin' });

    const admin = adminClient();
    const { data: before } = await admin.from('groups').select('name, description, emoji').eq('id', input.groupId).maybeSingle();
    const { error } = await admin
      .from('groups')
      .update({ name: input.name, description: input.description, emoji: input.emoji })
      .eq('id', input.groupId);
    if (error) throw new ValidationError(error.message);

    await writeAudit({
      actorType: 'user',
      actorId: profile.id,
      action: 'group.update',
      entityType: 'group',
      entityId: input.groupId,
      before,
      after: { name: input.name, description: input.description, emoji: input.emoji },
      ...requestMeta(),
    });

    revalidatePath(`/groups/${input.groupId}`);
    revalidatePath('/groups');
    return { ok: true, message: 'Group updated.' };
  } catch (error) {
    return toActionResult(error);
  }
}

export async function addGroupMemberAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  try {
    const input = groupMemberSchema.parse({ groupId: str(formData, 'groupId'), profileId: str(formData, 'profileId') });
    const { profile } = await requireGroupMember(input.groupId);

    const admin = adminClient();
    const { error } = await admin.from('group_members').upsert(
      { group_id: input.groupId, profile_id: input.profileId, role: 'member', status: 'active', invited_by: profile.id },
      { onConflict: 'group_id,profile_id' },
    );
    if (error) throw new ValidationError(error.message);

    await writeAudit({
      actorType: 'user',
      actorId: profile.id,
      action: 'group.member.add',
      entityType: 'group',
      entityId: input.groupId,
      after: { profileId: input.profileId },
      ...requestMeta(),
    });

    revalidatePath(`/groups/${input.groupId}`);
    return { ok: true, message: 'Member added.' };
  } catch (error) {
    return toActionResult(error);
  }
}

export async function inviteToGroupAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  try {
    const input = groupInviteSchema.parse({ groupId: str(formData, 'groupId'), email: str(formData, 'email') });
    const { profile, group } = await requireGroupMember(input.groupId);
    const admin = adminClient();

    const { data: existing } = await admin
      .from('profiles')
      .select('id, is_placeholder, auth_user_id')
      .ilike('email', input.email)
      .maybeSingle<{ id: string; is_placeholder: boolean; auth_user_id: string | null }>();

    let profileId = existing?.id;
    if (!profileId) {
      const { data: created, error } = await admin
        .from('profiles')
        .insert({ display_name: input.email.split('@')[0] ?? 'Friend', email: input.email, is_placeholder: true, created_by: profile.id })
        .select('id')
        .single<{ id: string }>();
      if (error) throw new ValidationError(error.message);
      profileId = created.id;
    }

    await admin
      .from('group_members')
      .upsert({ group_id: input.groupId, profile_id: profileId, role: 'member', status: 'active', invited_by: profile.id }, { onConflict: 'group_id,profile_id' });

    const token = newToken(24);
    await admin.from('invites').insert({
      type: 'group',
      email: input.email,
      token,
      group_id: input.groupId,
      invited_by: profile.id,
      status: 'pending',
    });

    await sendEmail({
      to: input.email,
      subject: `${profile.display_name} invited you to ${group.name} on SplitMate`,
      text: inviteEmail({ inviterName: profile.display_name, targetName: input.email, token, what: group.name }),
    });

    await writeAudit({
      actorType: 'user',
      actorId: profile.id,
      action: 'group.invite',
      entityType: 'group',
      entityId: input.groupId,
      after: { email: input.email, profileId },
      ...requestMeta(),
    });

    revalidatePath(`/groups/${input.groupId}`);
    return { ok: true, message: `Invite sent to ${input.email}.` };
  } catch (error) {
    return toActionResult(error);
  }
}

export async function removeGroupMemberAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  try {
    const input = groupMemberSchema.parse({ groupId: str(formData, 'groupId'), profileId: str(formData, 'profileId') });
    const { profile, group } = await requireGroupMember(input.groupId, { role: 'admin' });

    if (input.profileId === group.created_by) throw new ValidationError('The group owner cannot be removed.');

    const ledger = await loadGlobalLedger(profile.id);
    const groupLedger = await (await import('../db/ledger')).buildLedger({ groupIds: [input.groupId] });
    const balances = computeBalances(groupLedger, { kind: 'group', id: input.groupId }, { includeSettledArchived: true });
    const member = balances.members.find((m) => m.profileId === input.profileId);
    if (member && member.netMinor !== 0n) {
      throw new ValidationError(
        `This member has an unsettled balance of ${formatMinor(member.netMinor < 0n ? -member.netMinor : member.netMinor, group.default_currency)}. Settle up first.`,
      );
    }
    void ledger;

    const admin = adminClient();
    await admin
      .from('group_members')
      .update({ status: 'removed' })
      .eq('group_id', input.groupId)
      .eq('profile_id', input.profileId);

    await writeAudit({
      actorType: 'user',
      actorId: profile.id,
      action: 'group.member.remove',
      entityType: 'group',
      entityId: input.groupId,
      before: { profileId: input.profileId, status: 'active' },
      after: { profileId: input.profileId, status: 'removed' },
      ...requestMeta(),
    });

    revalidatePath(`/groups/${input.groupId}`);
    return { ok: true, message: 'Member removed.' };
  } catch (error) {
    return toActionResult(error);
  }
}

export async function setGroupRoleAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  try {
    const input = groupRoleSchema.parse({
      groupId: str(formData, 'groupId'),
      profileId: str(formData, 'profileId'),
      role: str(formData, 'role'),
    });
    const { profile } = await requireGroupMember(input.groupId, { role: 'owner' });
    const admin = adminClient();
    const { error } = await admin
      .from('group_members')
      .update({ role: input.role })
      .eq('group_id', input.groupId)
      .eq('profile_id', input.profileId);
    if (error) throw new ValidationError(error.message);

    await writeAudit({
      actorType: 'user',
      actorId: profile.id,
      action: 'group.role.set',
      entityType: 'group',
      entityId: input.groupId,
      after: { profileId: input.profileId, role: input.role },
      ...requestMeta(),
    });
    revalidatePath(`/groups/${input.groupId}`);
    return { ok: true, message: 'Role updated.' };
  } catch (error) {
    return toActionResult(error);
  }
}

export async function archiveGroupAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  try {
    const groupId = str(formData, 'groupId');
    const archive = bool(formData, 'archive');
    const { profile } = await requireGroupMember(groupId, { role: 'owner' });
    const admin = adminClient();
    await admin.from('groups').update({ is_archived: archive }).eq('id', groupId);
    await writeAudit({
      actorType: 'user',
      actorId: profile.id,
      action: archive ? 'group.archive' : 'group.unarchive',
      entityType: 'group',
      entityId: groupId,
      after: { is_archived: archive },
      ...requestMeta(),
    });
    revalidatePath('/groups');
    revalidatePath(`/groups/${groupId}`);
    return { ok: true, message: archive ? 'Group archived.' : 'Group restored.' };
  } catch (error) {
    return toActionResult(error);
  }
}

export async function deleteGroupAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  try {
    const groupId = str(formData, 'groupId');
    const confirmation = str(formData, 'confirmation');
    const { profile, group } = await requireGroupMember(groupId, { role: 'owner' });

    if (confirmation.trim() !== group.name) {
      throw new ValidationError(`Type "${group.name}" to confirm.`);
    }

    const groupLedger = await (await import('../db/ledger')).buildLedger({ groupIds: [groupId] });
    const balances = computeBalances(groupLedger, { kind: 'group', id: groupId }, { includeSettledArchived: true });
    const unsettled = balances.members.filter((m) => m.netMinor !== 0n);
    if (unsettled.length > 0) {
      throw new ValidationError('This group still has unsettled balances. Settle up or archive it instead.');
    }

    const admin = adminClient();
    const { error } = await admin.from('groups').delete().eq('id', groupId);
    if (error) throw new ValidationError(error.message);

    await writeAudit({
      actorType: 'user',
      actorId: profile.id,
      action: 'group.delete',
      entityType: 'group',
      entityId: groupId,
      before: { name: group.name },
      ...requestMeta(),
    });

    revalidatePath('/groups');
    return { ok: true, message: 'Group deleted.' };
  } catch (error) {
    return toActionResult(error);
  }
}

export async function addFriendsToGroupAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  try {
    const groupId = str(formData, 'groupId');
    const ids = list(formData, 'memberIds');
    const { profile } = await requireGroupMember(groupId);
    const admin = adminClient();
    if (ids.length > 0) {
      const { error } = await admin.from('group_members').upsert(
        ids.map((profileId) => ({ group_id: groupId, profile_id: profileId, role: 'member' as const, invited_by: profile.id })),
        { onConflict: 'group_id,profile_id' },
      );
      if (error) throw new ValidationError(error.message);
    }
    revalidatePath(`/groups/${groupId}`);
    return { ok: true, message: `${ids.length} member(s) added.` };
  } catch (error) {
    return toActionResult(error);
  }
}

