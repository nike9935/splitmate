'use server';

import { revalidatePath } from 'next/cache';
import { adminClient } from '../supabase/admin';
import { requirePlanMember, requestMeta } from '../auth/guards';
import { expenseIdSchema, expensePayloadSchema, type ExpensePayload } from '../validation/expenses';
import { toActionResult, ValidationError, type ActionResult } from '../errors';
import { writeAudit, notify } from '../audit';
import { computeShares, type SplitRequest } from '../domain/splits';
import { parseAmountToMinor, toMinorNumber } from '../domain/money';
import { json, str } from './utils';

function buildSplitRequest(payload: ExpensePayload, totalMinor: bigint): SplitRequest {
  switch (payload.splitType) {
    case 'exact':
      return {
        type: 'exact',
        totalMinor,
        entries: payload.participants.map((p) => ({
          profileId: p.profileId,
          amountMinor: p.amountText ? parseAmountToMinor(p.amountText) : 0n,
        })),
      };
    case 'percentage':
      return {
        type: 'percentage',
        totalMinor,
        entries: payload.participants.map((p) => ({ profileId: p.profileId, weight: p.weight || '0' })),
      };
    case 'shares':
      return {
        type: 'shares',
        totalMinor,
        entries: payload.participants.map((p) => ({ profileId: p.profileId, weight: p.weight || '0' })),
      };
    case 'items':
      return {
        type: 'items',
        totalMinor,
        items: payload.items.map((item) => ({
          label: item.label,
          amountMinor: parseAmountToMinor(item.amountText),
          participantIds: item.participantIds,
        })),
        taxMinor: payload.taxText ? parseAmountToMinor(payload.taxText) : undefined,
      };
    case 'equal':
    default:
      return { type: 'equal', totalMinor, participantIds: payload.participants.map((p) => p.profileId) };
  }
}

export async function saveExpenseAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  try {
    const raw = json(formData, 'payload');
    const payload = expensePayloadSchema.parse(raw);
    const { profile, plan } = await requirePlanMember(payload.planId);
    if (plan.status !== 'active') throw new ValidationError('This plan is not active, so expenses cannot be added.');

    const admin = adminClient();
    const { data: members } = await admin
      .from('plan_members')
      .select('profile_id, status')
      .eq('plan_id', payload.planId)
      .eq('status', 'active');
    const memberIds = new Set(((members ?? []) as { profile_id: string }[]).map((m) => m.profile_id));

    if (!memberIds.has(payload.paidBy)) throw new ValidationError('The payer must be an active member of this plan.');
    for (const participant of payload.participants) {
      if (!memberIds.has(participant.profileId)) {
        throw new ValidationError('Everyone in the split must be an active member of this plan.');
      }
    }

    const shares = computeShares(buildSplitRequest(payload, payload.amountMinor));
    const participants = [...shares.entries()].map(([profileId, shareMinor]) => ({
      profile_id: profileId,
      share_amount_minor: toMinorNumber(shareMinor),
      share_weight:
        payload.splitType === 'percentage' || payload.splitType === 'shares'
          ? payload.participants.find((p) => p.profileId === profileId)?.weight ?? null
          : null,
    }));

    const { data, error } = await admin.rpc('create_expense', {
      p_plan_id: payload.planId,
      p_description: payload.description,
      p_amount_minor: toMinorNumber(payload.amountMinor),
      p_currency: plan.currency,
      p_category: payload.category,
      p_split_type: payload.splitType,
      p_paid_by: payload.paidBy,
      p_expense_date: payload.expenseDate,
      p_notes: payload.notes,
      p_receipt_path: payload.receiptPath,
      p_client_generated_id: payload.clientGeneratedId,
      p_created_by: profile.id,
      p_participants: participants,
    });

    if (error) throw new ValidationError(error.message);
    const expenseId = (data as { expense_id?: string } | null)?.expense_id ?? null;
    const idempotent = Boolean((data as { idempotent?: boolean } | null)?.idempotent);

    if (!idempotent) {
      await writeAudit({
        actorType: 'user',
        actorId: profile.id,
        action: 'expense.create',
        entityType: 'expense',
        entityId: expenseId,
        after: {
          plan_id: payload.planId,
          description: payload.description,
          amount_minor: toMinorNumber(payload.amountMinor),
          split_type: payload.splitType,
          paid_by: payload.paidBy,
          participants,
        },
        ...requestMeta(),
      });

      await notify(
        [...shares.keys()]
          .filter((id) => id !== profile.id)
          .map((profileId) => ({
            profileId,
            type: 'expense_added',
            title: `${payload.description} in ${plan.name}`,
            body: `${profile.display_name} added an expense.`,
            link: `/plans/${payload.planId}`,
          })),
      );
    }

    revalidatePath(`/plans/${payload.planId}`);
    revalidatePath(`/plans/${payload.planId}/balances`);
    revalidatePath('/dashboard');
    if (plan.group_id) revalidatePath(`/groups/${plan.group_id}`);

    return { ok: true, message: idempotent ? 'That expense was already saved.' : 'Expense saved.', data: { expenseId } };
  } catch (error) {
    return toActionResult(error);
  }
}

export async function updateExpenseAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  try {
    const expenseId = str(formData, 'expenseId');
    const payload = expensePayloadSchema.parse(json(formData, 'payload'));
    const { profile, plan } = await requirePlanMember(payload.planId);

    const admin = adminClient();
    const { data: existing } = await admin
      .from('expenses')
      .select('id, plan_id, description, amount_minor, split_type, paid_by, created_by, is_deleted')
      .eq('id', expenseId)
      .maybeSingle<{
        id: string;
        plan_id: string;
        description: string;
        amount_minor: number;
        split_type: string;
        paid_by: string;
        created_by: string;
        is_deleted: boolean;
      }>();
    if (!existing) throw new ValidationError('That expense no longer exists.');
    if (existing.plan_id !== payload.planId) throw new ValidationError('That expense belongs to another plan.');
    if (existing.created_by !== profile.id) {
      const { data: membership } = await admin
        .from('plan_members')
        .select('role')
        .eq('plan_id', payload.planId)
        .eq('profile_id', profile.id)
        .maybeSingle<{ role: string }>();
      if (!membership || (membership.role !== 'owner' && membership.role !== 'admin')) {
        throw new ValidationError('Only the person who added this expense (or a plan admin) can edit it.');
      }
    }

    const shares = computeShares(buildSplitRequest(payload, payload.amountMinor));
    const participants = [...shares.entries()].map(([profileId, shareMinor]) => ({
      profile_id: profileId,
      share_amount_minor: toMinorNumber(shareMinor),
      share_weight:
        payload.splitType === 'percentage' || payload.splitType === 'shares'
          ? payload.participants.find((p) => p.profileId === profileId)?.weight ?? null
          : null,
    }));

    const { error } = await admin.rpc('update_expense', {
      p_expense_id: expenseId,
      p_description: payload.description,
      p_amount_minor: toMinorNumber(payload.amountMinor),
      p_category: payload.category,
      p_split_type: payload.splitType,
      p_paid_by: payload.paidBy,
      p_expense_date: payload.expenseDate,
      p_notes: payload.notes,
      p_receipt_path: payload.receiptPath,
      p_updated_by: profile.id,
      p_participants: participants,
    });
    if (error) throw new ValidationError(error.message);

    await writeAudit({
      actorType: 'user',
      actorId: profile.id,
      action: 'expense.update',
      entityType: 'expense',
      entityId: expenseId,
      before: existing,
      after: { description: payload.description, amount_minor: toMinorNumber(payload.amountMinor), participants },
      ...requestMeta(),
    });

    revalidatePath(`/plans/${payload.planId}`);
    revalidatePath(`/plans/${payload.planId}/balances`);
    revalidatePath('/dashboard');
    if (plan.group_id) revalidatePath(`/groups/${plan.group_id}`);
    return { ok: true, message: 'Expense updated.' };
  } catch (error) {
    return toActionResult(error);
  }
}

export async function softDeleteExpenseAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  try {
    const { expenseId } = expenseIdSchema.parse({ expenseId: str(formData, 'expenseId') });
    const admin = adminClient();
    const { data: expense } = await admin
      .from('expenses')
      .select('id, plan_id, description, amount_minor, is_deleted, created_by')
      .eq('id', expenseId)
      .maybeSingle<{ id: string; plan_id: string; description: string; amount_minor: number; is_deleted: boolean; created_by: string }>();
    if (!expense) throw new ValidationError('That expense no longer exists.');

    const { profile, plan } = await requirePlanMember(expense.plan_id);

    await admin
      .from('expenses')
      .update({ is_deleted: true, deleted_at: new Date().toISOString(), deleted_by: profile.id })
      .eq('id', expenseId);

    await writeAudit({
      actorType: 'user',
      actorId: profile.id,
      action: 'expense.delete',
      entityType: 'expense',
      entityId: expenseId,
      before: expense,
      after: { is_deleted: true },
      ...requestMeta(),
    });

    revalidatePath(`/plans/${expense.plan_id}`);
    revalidatePath(`/plans/${expense.plan_id}/balances`);
    revalidatePath('/dashboard');
    if (plan.group_id) revalidatePath(`/groups/${plan.group_id}`);
    return { ok: true, message: 'Expense deleted.' };
  } catch (error) {
    return toActionResult(error);
  }
}

export async function restoreExpenseAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  try {
    const { expenseId } = expenseIdSchema.parse({ expenseId: str(formData, 'expenseId') });
    const admin = adminClient();
    const { data: expense } = await admin.from('expenses').select('id, plan_id').eq('id', expenseId).maybeSingle<{ id: string; plan_id: string }>();
    if (!expense) throw new ValidationError('That expense no longer exists.');
    const { profile } = await requirePlanMember(expense.plan_id, { role: 'admin' });

    await admin.from('expenses').update({ is_deleted: false, deleted_at: null, deleted_by: null }).eq('id', expenseId);
    await writeAudit({
      actorType: 'user',
      actorId: profile.id,
      action: 'expense.restore',
      entityType: 'expense',
      entityId: expenseId,
      after: { is_deleted: false },
      ...requestMeta(),
    });
    revalidatePath(`/plans/${expense.plan_id}`);
    return { ok: true, message: 'Expense restored.' };
  } catch (error) {
    return toActionResult(error);
  }
}

/** Used by the receipt uploader: returns a signed URL the client posts the file to. */
export async function createReceiptUploadTarget(planId: string, expenseId: string, fileName: string): Promise<ActionResult> {
  try {
    await requirePlanMember(planId);
    const safeName = fileName.replace(/[^a-zA-Z0-9._-]/g, '_').slice(-60);
    const path = `${planId}/${expenseId}-${Date.now()}-${safeName}`;
    const { data, error } = await adminClient().storage.from('receipts').createSignedUploadUrl(path);
    if (error) throw new ValidationError(error.message);
    return { ok: true, data: { path, token: data.token, signedUrl: data.signedUrl } };
  } catch (error) {
    return toActionResult(error);
  }
}

