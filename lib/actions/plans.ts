'use server';

import { revalidatePath } from 'next/cache';
import { adminClient } from '../supabase/admin';
import { requirePlanMember, requireProfile, requestMeta } from '../auth/guards';
import { createPlanSchema, planDeleteSchema, planMemberSchema, planStatusSchema, updatePlanSchema } from '../validation/plans';
import { toActionResult, ValidationError, type ActionResult } from '../errors';
import { writeAudit, notify } from '../audit';
import { computeBalances } from '../domain/balances';
import { buildLedger } from '../db/ledger';
import { bool, list, str } from './utils';

export async function createPlanAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  try {
    const me = await requireProfile();
    const input = createPlanSchema.parse({
      groupId: str(formData, 'groupId') || undefined,
      name: str(formData, 'name'),
      description: str(formData, 'description'),
      currency: str(formData, 'currency') || me.default_currency,
      startDate: str(formData, 'startDate') || undefined,
      endDate: str(formData, 'endDate') || undefined,
      memberIds: list(formData, 'memberIds'),
    });

    const admin = adminClient();
    let currency = input.currency;
    let memberIds = [...new Set(input.memberIds)];

    if (input.groupId) {
      const { data: membership } = await admin
        .from('group_members')
        .select('role, status')
        .eq('group_id', input.groupId)
        .eq('profile_id', me.id)
        .maybeSingle<{ role: string; status: string }>();
      if (!membership || membership.status !== 'active') throw new ValidationError('You are not a member of that group.');

      const { data: group } = await admin
        .from('groups')
        .select('default_currency')
        .eq('id', input.groupId)
        .maybeSingle<{ default_currency: string }>();
      if (group) currency = group.default_currency;

      // Plan members must be active members of the group.
      const { data: groupMembers } = await admin
        .from('group_members')
        .select('profile_id')
        .eq('group_id', input.groupId)
        .eq('status', 'active');
      const allowed = new Set(((groupMembers ?? []) as { profile_id: string }[]).map((g) => g.profile_id));
      memberIds = memberIds.filter((id) => allowed.has(id));
      if (!memberIds.includes(me.id)) memberIds.push(me.id);
    } else if (!memberIds.includes(me.id)) {
      memberIds.push(me.id);
    }

    if (memberIds.length === 0) throw new ValidationError('Add at least one member.');

    const { data: plan, error } = await admin
      .from('plans')
      .insert({
        group_id: input.groupId ?? null,
        name: input.name,
        description: input.description,
        currency,
        start_date: input.startDate,
        end_date: input.endDate,
        created_by: me.id,
      })
      .select('id, name')
      .single<{ id: string; name: string }>();
    if (error) throw new ValidationError(error.message);

    const { error: memberError } = await admin.from('plan_members').insert(
      memberIds.map((profileId) => ({
        plan_id: plan.id,
        profile_id: profileId,
        role: profileId === me.id ? ('owner' as const) : ('member' as const),
        added_by: me.id,
      })),
    );
    if (memberError) throw new ValidationError(memberError.message);

    await writeAudit({
      actorType: 'user',
      actorId: me.id,
      action: 'plan.create',
      entityType: 'plan',
      entityId: plan.id,
      after: { name: input.name, groupId: input.groupId ?? null, members: memberIds.length },
      ...requestMeta(),
    });

    await notify(
      memberIds
        .filter((id) => id !== me.id)
        .map((profileId) => ({
          profileId,
          type: 'plan_added',
          title: `${me.display_name} added you to ${input.name}`,
          link: `/plans/${plan.id}`,
        })),
    );

    revalidatePath('/dashboard');
    if (input.groupId) revalidatePath(`/groups/${input.groupId}`);
    return { ok: true, message: `Plan "${plan.name}" created.`, data: { planId: plan.id } };
  } catch (error) {
    return toActionResult(error);
  }
}

export async function updatePlanAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  try {
    const input = updatePlanSchema.parse({
      planId: str(formData, 'planId'),
      name: str(formData, 'name'),
      description: str(formData, 'description'),
      startDate: str(formData, 'startDate') || undefined,
      endDate: str(formData, 'endDate') || undefined,
      simplifyDebts: bool(formData, 'simplifyDebts'),
    });
    const { profile, plan } = await requirePlanMember(input.planId, { role: 'admin' });

    const admin = adminClient();
    const { error } = await admin
      .from('plans')
      .update({
        name: input.name,
        description: input.description,
        start_date: input.startDate,
        end_date: input.endDate,
        simplify_debts: input.simplifyDebts,
      })
      .eq('id', input.planId);
    if (error) throw new ValidationError(error.message);

    await writeAudit({
      actorType: 'user',
      actorId: profile.id,
      action: 'plan.update',
      entityType: 'plan',
      entityId: input.planId,
      before: plan,
      after: input,
      ...requestMeta(),
    });

    revalidatePath(`/plans/${input.planId}`);
    revalidatePath(`/plans/${input.planId}/settings`);
    return { ok: true, message: 'Plan updated.' };
  } catch (error) {
    return toActionResult(error);
  }
}

export async function toggleSimplifyAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  try {
    const planId = str(formData, 'planId');
    const simplify = bool(formData, 'simplify');
    const { profile } = await requirePlanMember(planId);
    const admin = adminClient();
    await admin.from('plans').update({ simplify_debts: simplify }).eq('id', planId);
    await writeAudit({
      actorType: 'user',
      actorId: profile.id,
      action: 'plan.simplify.toggle',
      entityType: 'plan',
      entityId: planId,
      after: { simplify_debts: simplify },
      ...requestMeta(),
    });
    revalidatePath(`/plans/${planId}`);
    revalidatePath(`/plans/${planId}/balances`);
    return { ok: true, message: simplify ? 'Showing the fewest payments.' : 'Showing every pairwise debt.' };
  } catch (error) {
    return toActionResult(error);
  }
}

export async function addPlanMemberAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  try {
    const input = planMemberSchema.parse({ planId: str(formData, 'planId'), profileId: str(formData, 'profileId') });
    const { profile, plan } = await requirePlanMember(input.planId, { role: 'admin' });

    if (plan.group_id) {
      const { data: groupMember } = await adminClient()
        .from('group_members')
        .select('status')
        .eq('group_id', plan.group_id)
        .eq('profile_id', input.profileId)
        .maybeSingle<{ status: string }>();
      if (!groupMember || groupMember.status !== 'active') {
        throw new ValidationError('Only active members of the group can join this plan.');
      }
    }

    const { error } = await adminClient()
      .from('plan_members')
      .upsert(
        { plan_id: input.planId, profile_id: input.profileId, role: 'member', status: 'active', added_by: profile.id },
        { onConflict: 'plan_id,profile_id' },
      );
    if (error) throw new ValidationError(error.message);

    await writeAudit({
      actorType: 'user',
      actorId: profile.id,
      action: 'plan.member.add',
      entityType: 'plan',
      entityId: input.planId,
      after: { profileId: input.profileId },
      ...requestMeta(),
    });
    revalidatePath(`/plans/${input.planId}`);
    return { ok: true, message: 'Member added to the plan.' };
  } catch (error) {
    return toActionResult(error);
  }
}

export async function removePlanMemberAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  try {
    const input = planMemberSchema.parse({ planId: str(formData, 'planId'), profileId: str(formData, 'profileId') });
    const { profile, plan } = await requirePlanMember(input.planId, { role: 'admin' });
    if (input.profileId === plan.created_by) throw new ValidationError('The plan owner cannot be removed.');

    const ledger = await buildLedger({ planIds: [input.planId] });
    const balances = computeBalances(ledger, { kind: 'plan', id: input.planId });
    const member = balances.members.find((m) => m.profileId === input.profileId);
    if (member && member.netMinor !== 0n) {
      throw new ValidationError('This member has expenses or a balance on this plan. Settle and delete their expenses first.');
    }

    await adminClient()
      .from('plan_members')
      .update({ status: 'removed' })
      .eq('plan_id', input.planId)
      .eq('profile_id', input.profileId);

    await writeAudit({
      actorType: 'user',
      actorId: profile.id,
      action: 'plan.member.remove',
      entityType: 'plan',
      entityId: input.planId,
      before: { profileId: input.profileId, status: 'active' },
      after: { profileId: input.profileId, status: 'removed' },
      ...requestMeta(),
    });
    revalidatePath(`/plans/${input.planId}`);
    return { ok: true, message: 'Member removed from the plan.' };
  } catch (error) {
    return toActionResult(error);
  }
}

export async function setPlanStatusAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  try {
    const input = planStatusSchema.parse({ planId: str(formData, 'planId'), status: str(formData, 'status') });
    const { profile, plan } = await requirePlanMember(input.planId, { role: 'admin' });
    const admin = adminClient();
    const { error } = await admin
      .from('plans')
      .update({ status: input.status, archived_at: input.status === 'archived' ? new Date().toISOString() : null })
      .eq('id', input.planId);
    if (error) throw new ValidationError(error.message);

    await writeAudit({
      actorType: 'user',
      actorId: profile.id,
      action: `plan.status.${input.status}`,
      entityType: 'plan',
      entityId: input.planId,
      before: { status: plan.status },
      after: { status: input.status },
      ...requestMeta(),
    });
    revalidatePath(`/plans/${input.planId}`);
    revalidatePath(`/plans/${input.planId}/settings`);
    revalidatePath('/dashboard');
    return { ok: true, message: `Plan marked ${input.status}.` };
  } catch (error) {
    return toActionResult(error);
  }
}

export async function deletePlanAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  try {
    const input = planDeleteSchema.parse({ planId: str(formData, 'planId'), confirmation: str(formData, 'confirmation') });
    const { profile, plan } = await requirePlanMember(input.planId, { role: 'owner' });
    if (input.confirmation.trim() !== plan.name) throw new ValidationError(`Type "${plan.name}" to confirm.`);

    const admin = adminClient();
    const { error } = await admin.from('plans').delete().eq('id', input.planId);
    if (error) throw new ValidationError(error.message);

    await writeAudit({
      actorType: 'user',
      actorId: profile.id,
      action: 'plan.delete',
      entityType: 'plan',
      entityId: input.planId,
      before: { name: plan.name },
      ...requestMeta(),
    });

    revalidatePath('/dashboard');
    if (plan.group_id) revalidatePath(`/groups/${plan.group_id}`);
    return { ok: true, message: 'Plan deleted.', data: { groupId: plan.group_id } };
  } catch (error) {
    return toActionResult(error);
  }
}
