'use server';

import { revalidatePath } from 'next/cache';
import { adminClient } from '../supabase/admin';
import { requireGroupMember, requirePlanMember, requestMeta } from '../auth/guards';
import { settlementSchema } from '../validation/settlements';
import { toActionResult, ValidationError, type ActionResult } from '../errors';
import { writeAudit, notify } from '../audit';
import { toMinorNumber } from '../domain/money';
import { str } from './utils';

export async function createSettlementAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  try {
    const input = settlementSchema.parse({
      scope: str(formData, 'scope'),
      planId: str(formData, 'planId') || undefined,
      groupId: str(formData, 'groupId') || undefined,
      fromProfileId: str(formData, 'fromProfileId'),
      toProfileId: str(formData, 'toProfileId'),
      amountText: str(formData, 'amountText'),
      method: str(formData, 'method') || 'cash',
      note: str(formData, 'note'),
      settledAt: str(formData, 'settledAt') || undefined,
      clientGeneratedId: str(formData, 'clientGeneratedId') || undefined,
    });

    const admin = adminClient();
    let currency = 'INR';
    let profileId = '';
    let label = '';
    let planGroupId: string | null = null;

    if (input.scope === 'plan') {
      const { profile, plan } = await requirePlanMember(input.planId as string);
      profileId = profile.id;
      currency = plan.currency;
      label = plan.name;
      planGroupId = plan.group_id;

      const { data: members } = await admin
        .from('plan_members')
        .select('profile_id')
        .eq('plan_id', input.planId as string)
        .eq('status', 'active');
      const ids = new Set(((members ?? []) as { profile_id: string }[]).map((m) => m.profile_id));
      if (!ids.has(input.toProfileId) || !ids.has(input.fromProfileId)) {
        throw new ValidationError('Both people must be members of this plan.');
      }
    } else {
      const { profile, group } = await requireGroupMember(input.groupId as string);
      profileId = profile.id;
      currency = group.default_currency;
      label = group.name;

      const { data: members } = await admin
        .from('group_members')
        .select('profile_id')
        .eq('group_id', input.groupId as string)
        .eq('status', 'active');
      const ids = new Set(((members ?? []) as { profile_id: string }[]).map((m) => m.profile_id));
      if (!ids.has(input.toProfileId) || !ids.has(input.fromProfileId)) {
        throw new ValidationError('Both people must be members of this group.');
      }
    }

    const { data: created, error } = await admin
      .from('settlements')
      .insert({
        scope: input.scope,
        plan_id: input.scope === 'plan' ? input.planId : null,
        group_id: input.scope === 'group' ? input.groupId : null,
        from_profile_id: input.fromProfileId,
        to_profile_id: input.toProfileId,
        amount_minor: toMinorNumber(input.amountMinor),
        currency,
        method: input.method,
        note: input.note,
        settled_at: input.settledAt ? new Date(input.settledAt).toISOString() : new Date().toISOString(),
        recorded_by: profileId,
        client_generated_id: input.clientGeneratedId ?? null,
      })
      .select('id')
      .single<{ id: string }>();

    if (error) {
      if (error.code === '23505') return { ok: true, message: 'That settlement was already recorded.' };
      throw new ValidationError(error.message);
    }

    await writeAudit({
      actorType: 'user',
      actorId: profileId,
      action: 'settlement.create',
      entityType: 'settlement',
      entityId: created.id,
      after: {
        scope: input.scope,
        planId: input.planId ?? null,
        groupId: input.groupId ?? null,
        from: input.fromProfileId,
        to: input.toProfileId,
        amount_minor: toMinorNumber(input.amountMinor),
        method: input.method,
      },
      ...requestMeta(),
    });

    await notify([
      {
        profileId: input.toProfileId === profileId ? input.fromProfileId : input.toProfileId,
        type: 'settlement',
        title: `Settlement recorded in ${label}`,
        body: `${input.method.toUpperCase()} · ${input.scope === 'group' ? 'whole group' : 'single plan'}`,
        link: input.scope === 'plan' ? `/plans/${input.planId}` : `/groups/${input.groupId}`,
      },
    ]);

    revalidatePath('/dashboard');
    if (input.scope === 'plan' && input.planId) {
      revalidatePath(`/plans/${input.planId}`);
      revalidatePath(`/plans/${input.planId}/balances`);
    }
    if (input.scope === 'group' && input.groupId) revalidatePath(`/groups/${input.groupId}`);
    if (planGroupId) revalidatePath(`/groups/${planGroupId}`);

    return { ok: true, message: 'Settlement recorded.' };
  } catch (error) {
    return toActionResult(error);
  }
}

export async function deleteSettlementAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  try {
    const settlementId = str(formData, 'settlementId');
    const admin = adminClient();
    const { data: settlement } = await admin
      .from('settlements')
      .select('id, scope, plan_id, group_id, recorded_by, from_profile_id, to_profile_id, amount_minor')
      .eq('id', settlementId)
      .maybeSingle<{
        id: string;
        scope: 'plan' | 'group';
        plan_id: string | null;
        group_id: string | null;
        recorded_by: string;
        from_profile_id: string;
        to_profile_id: string;
        amount_minor: number;
      }>();
    if (!settlement) throw new ValidationError('That settlement no longer exists.');

    const { profile } = settlement.scope === 'plan'
      ? await requirePlanMember(settlement.plan_id as string)
      : await requireGroupMember(settlement.group_id as string);

    if (settlement.recorded_by !== profile.id) {
      throw new ValidationError('Only the person who recorded this settlement can delete it.');
    }

    await admin.from('settlements').update({ is_deleted: true }).eq('id', settlementId);
    await writeAudit({
      actorType: 'user',
      actorId: profile.id,
      action: 'settlement.delete',
      entityType: 'settlement',
      entityId: settlementId,
      before: settlement,
      after: { is_deleted: true },
      ...requestMeta(),
    });

    revalidatePath('/dashboard');
    if (settlement.plan_id) revalidatePath(`/plans/${settlement.plan_id}/balances`);
    if (settlement.group_id) revalidatePath(`/groups/${settlement.group_id}`);
    return { ok: true, message: 'Settlement removed.' };
  } catch (error) {
    return toActionResult(error);
  }
}
