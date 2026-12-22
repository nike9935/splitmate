'use server';

import { revalidatePath } from 'next/cache';
import { adminClient } from '../supabase/admin';
import { requireAdmin, requestMeta } from '../auth/guards';
import { toActionResult, ValidationError, ForbiddenError, type ActionResult } from '../errors';
import { writeAudit, notify } from '../audit';
import {
  adminCreateUserSchema,
  adminDeactivateSchema,
  adminDeleteSchema,
  adminExpenseSchema,
  adminMergeSchema,
  adminUserUpdateSchema,
} from '../validation/admin';
import { largestRemainder } from '../domain/splits';
import { parseAmountToMinor, toMinor, toMinorNumber } from '../domain/money';
import { bool, str } from './utils';

async function actor() {
  const profile = await requireAdmin('support');
  const meta = requestMeta();
  return { profile, meta };
}

export async function adminUpdateUserAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  try {
    const { profile, meta } = await actor();
    const input = adminUserUpdateSchema.parse({
      profileId: str(formData, 'profileId'),
      displayName: str(formData, 'displayName'),
      email: str(formData, 'email'),
      phone: str(formData, 'phone'),
      isVerified: bool(formData, 'isVerified'),
      isActive: bool(formData, 'isActive'),
      isPlaceholder: bool(formData, 'isPlaceholder'),
      isAdmin: bool(formData, 'isAdmin'),
      adminRole: str(formData, 'adminRole') || null,
      defaultCurrency: str(formData, 'defaultCurrency') || 'INR',
    });

    if (input.isAdmin && profile.admin_role !== 'super_admin') {
      throw new ForbiddenError('Only a super admin can grant admin access.');
    }

    const admin = adminClient();
    const { data: before } = await admin.from('profiles').select('*').eq('id', input.profileId).maybeSingle();
    if (!before) throw new ValidationError('That person no longer exists.');

    const { error } = await admin
      .from('profiles')
      .update({
        display_name: input.displayName,
        email: input.email,
        phone: input.phone,
        is_verified: input.isVerified,
        is_active: input.isActive,
        is_placeholder: input.isPlaceholder,
        is_admin: input.isAdmin,
        admin_role: input.isAdmin ? input.adminRole : null,
        default_currency: input.defaultCurrency,
      })
      .eq('id', input.profileId);
    if (error) throw new ValidationError(error.message);

    await writeAudit({
      actorType: 'admin',
      actorId: profile.id,
      action: 'admin.user.update',
      entityType: 'profile',
      entityId: input.profileId,
      before,
      after: input,
      ...meta,
    });

    revalidatePath('/admin/users');
    revalidatePath(`/admin/users/${input.profileId}`);
    return { ok: true, message: 'Change saved and logged.' };
  } catch (error) {
    return toActionResult(error);
  }
}

export async function adminCreateUserAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  try {
    const { profile, meta } = await actor();
    const input = adminCreateUserSchema.parse({
      displayName: str(formData, 'displayName'),
      email: str(formData, 'email'),
      password: str(formData, 'password') || undefined,
      isVerified: bool(formData, 'isVerified'),
      isAdmin: bool(formData, 'isAdmin'),
      adminRole: str(formData, 'adminRole') || null,
    });

    if (input.isAdmin && profile.admin_role !== 'super_admin') {
      throw new ForbiddenError('Only a super admin can create another admin.');
    }

    const admin = adminClient();
    const password = input.password ?? `${Math.random().toString(36).slice(2)}Aa1!`;
    const { data: created, error } = await admin.auth.admin.createUser({
      email: input.email,
      password,
      email_confirm: true,
      user_metadata: { display_name: input.displayName },
    });
    if (error) throw new ValidationError(error.message);

    const userId = created.user?.id;
    if (!userId) throw new ValidationError('The auth user could not be created.');

    const { data: claim, error: claimError } = await admin.rpc('claim_or_create_profile', {
      p_auth_user_id: userId,
      p_email: input.email,
      p_display_name: input.displayName,
    });
    if (claimError) throw new ValidationError(claimError.message);

    const profileId = (claim as { profile_id?: string } | null)?.profile_id ?? null;
    if (profileId) {
      await admin
        .from('profiles')
        .update({
          is_verified: input.isVerified,
          is_admin: input.isAdmin,
          admin_role: input.isAdmin ? input.adminRole : null,
        })
        .eq('id', profileId);
    }

    await writeAudit({
      actorType: 'admin',
      actorId: profile.id,
      action: 'admin.user.create',
      entityType: 'profile',
      entityId: profileId,
      after: { email: input.email, displayName: input.displayName, isAdmin: input.isAdmin },
      ...meta,
    });

    revalidatePath('/admin/users');
    return { ok: true, message: `User created. Temporary password: ${password}` };
  } catch (error) {
    return toActionResult(error);
  }
}

export async function adminSetActiveAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  try {
    const { profile, meta } = await actor();
    const input = adminDeactivateSchema.parse({ profileId: str(formData, 'profileId'), active: bool(formData, 'active') });
    if (input.profileId === profile.id) throw new ValidationError('You cannot deactivate yourself.');

    const admin = adminClient();
    const { data: before } = await admin.from('profiles').select('is_active').eq('id', input.profileId).maybeSingle<{ is_active: boolean }>();
    await admin.from('profiles').update({ is_active: input.active }).eq('id', input.profileId);

    await writeAudit({
      actorType: 'admin',
      actorId: profile.id,
      action: input.active ? 'admin.user.reactivate' : 'admin.user.deactivate',
      entityType: 'profile',
      entityId: input.profileId,
      before,
      after: { is_active: input.active },
      ...meta,
    });

    revalidatePath('/admin/users');
    return { ok: true, message: 'Change saved and logged.' };
  } catch (error) {
    return toActionResult(error);
  }
}

export async function adminDeleteUserAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  try {
    const profile = await requireAdmin('super_admin');
    const meta = requestMeta();
    const input = adminDeleteSchema.parse({ profileId: str(formData, 'profileId'), confirmation: str(formData, 'confirmation') });

    const admin = adminClient();
    const { data: before } = await admin.from('profiles').select('id, email, display_name').eq('id', input.profileId).maybeSingle<{
      id: string;
      email: string | null;
      display_name: string;
    }>();
    if (!before) throw new ValidationError('That person no longer exists.');
    if (input.confirmation.trim().toLowerCase() !== (before.email ?? before.display_name).toLowerCase()) {
      throw new ValidationError('Type the exact email (or name) to confirm.');
    }
    if (before.id === profile.id) throw new ValidationError('You cannot delete yourself.');

    // Soft-delete first, then remove the auth user; rows are kept for audit.
    await admin.from('profiles').update({ is_active: false, email: null, auth_user_id: null, is_placeholder: true }).eq('id', input.profileId);
    const { data: authProfile } = await admin.from('profiles').select('auth_user_id').eq('id', input.profileId).maybeSingle();
    void authProfile;

    await writeAudit({
      actorType: 'admin',
      actorId: profile.id,
      action: 'admin.user.delete',
      entityType: 'profile',
      entityId: input.profileId,
      before,
      after: { deactivated: true, detached: true },
      ...meta,
    });

    revalidatePath('/admin/users');
    return { ok: true, message: 'User deactivated and detached from their login. History is preserved.' };
  } catch (error) {
    return toActionResult(error);
  }
}

export async function adminMergeProfilesAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  try {
    const profile = await requireAdmin('super_admin');
    const meta = requestMeta();
    const input = adminMergeSchema.parse({ loserId: str(formData, 'loserId'), survivorId: str(formData, 'survivorId') });

    const { data, error } = await adminClient().rpc('merge_profiles', { p_loser: input.loserId, p_survivor: input.survivorId });
    if (error) throw new ValidationError(error.message);

    await writeAudit({
      actorType: 'admin',
      actorId: profile.id,
      action: 'admin.user.merge',
      entityType: 'profile',
      entityId: input.survivorId,
      before: { loser: input.loserId, survivor: input.survivorId },
      after: data,
      ...meta,
    });

    revalidatePath('/admin/users');
    return { ok: true, message: 'Profiles merged and logged.' };
  } catch (error) {
    return toActionResult(error);
  }
}

/** Admin expense edit: the amount can change, shares are rescaled proportionally. */
export async function adminUpdateExpenseAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  try {
    const { profile, meta } = await actor();
    const input = adminExpenseSchema.parse({
      expenseId: str(formData, 'expenseId'),
      description: str(formData, 'description'),
      amountText: str(formData, 'amountText'),
      category: str(formData, 'category'),
    });

    const admin = adminClient();
    const { data: before } = await admin
      .from('expenses')
      .select('id, plan_id, description, amount_minor, category, expense_participants(profile_id, share_amount_minor)')
      .eq('id', input.expenseId)
      .maybeSingle<{
        id: string;
        plan_id: string;
        description: string;
        amount_minor: number;
        category: string;
        expense_participants: { profile_id: string; share_amount_minor: number }[];
      }>();
    if (!before) throw new ValidationError('That expense no longer exists.');

    const newTotal = parseAmountToMinor(input.amountText);
    const existingShares = before.expense_participants.map((p) => ({
      profileId: p.profile_id,
      weight: toMinor(p.share_amount_minor).toString(),
    }));
    const rescaled = largestRemainder(newTotal, existingShares);

    const { error } = await admin
      .from('expenses')
      .update({ description: input.description, amount_minor: toMinorNumber(newTotal), category: input.category })
      .eq('id', input.expenseId);
    if (error) throw new ValidationError(error.message);

    for (const [profileId, shareMinor] of rescaled) {
      await admin
        .from('expense_participants')
        .update({ share_amount_minor: toMinorNumber(shareMinor) })
        .eq('expense_id', input.expenseId)
        .eq('profile_id', profileId);
    }

    await writeAudit({
      actorType: 'admin',
      actorId: profile.id,
      action: 'admin.expense.update',
      entityType: 'expense',
      entityId: input.expenseId,
      before,
      after: { description: input.description, amount_minor: toMinorNumber(newTotal), shares: [...rescaled.entries()].map(([p, a]) => [p, a.toString()]) },
      ...meta,
    });

    revalidatePath('/admin/expenses');
    revalidatePath(`/plans/${before.plan_id}`);
    return { ok: true, message: 'Change saved and logged.' };
  } catch (error) {
    return toActionResult(error);
  }
}

export async function adminForceSettlePlanAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  try {
    const { profile, meta } = await actor();
    const planId = str(formData, 'planId');
    const admin = adminClient();
    const { data: before } = await admin.from('plans').select('status').eq('id', planId).maybeSingle<{ status: string }>();
    await admin.from('plans').update({ status: 'settled' }).eq('id', planId);
    await writeAudit({
      actorType: 'admin',
      actorId: profile.id,
      action: 'admin.plan.force_settle',
      entityType: 'plan',
      entityId: planId,
      before,
      after: { status: 'settled' },
      ...meta,
    });
    revalidatePath('/admin/plans');
    return { ok: true, message: 'Plan marked settled and logged.' };
  } catch (error) {
    return toActionResult(error);
  }
}

export async function adminUpdateSettingAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  try {
    const { profile, meta } = await actor();
    const key = str(formData, 'key');
    const raw = str(formData, 'value');
    if (!key) throw new ValidationError('Missing setting key.');

    let value: unknown = raw;
    if (raw === 'true') value = true;
    else if (raw === 'false') value = false;
    else if (/^-?\d+$/.test(raw)) value = Number(raw);

    const admin = adminClient();
    const { data: before } = await admin.from('app_settings').select('value').eq('key', key).maybeSingle<{ value: unknown }>();
    const { error } = await admin
      .from('app_settings')
      .upsert({ key, value, updated_by: profile.id, updated_at: new Date().toISOString() }, { onConflict: 'key' });
    if (error) throw new ValidationError(error.message);

    await writeAudit({
      actorType: 'admin',
      actorId: profile.id,
      action: 'admin.settings.update',
      entityType: 'app_settings',
      entityId: null,
      before,
      after: { key, value },
      ...meta,
    });

    revalidatePath('/admin/settings');
    return { ok: true, message: 'Change saved and logged.' };
  } catch (error) {
    return toActionResult(error);
  }
}

export async function adminBroadcastAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  try {
    const { profile, meta } = await actor();
    const message = str(formData, 'message').trim();
    if (!message) throw new ValidationError('Write the announcement first.');
    if (message.length > 300) throw new ValidationError('Keep it under 300 characters.');

    const admin = adminClient();
    await admin.from('app_settings').upsert(
      { key: 'broadcast_banner', value: message, updated_by: profile.id, updated_at: new Date().toISOString() },
      { onConflict: 'key' },
    );
    await writeAudit({
      actorType: 'admin',
      actorId: profile.id,
      action: 'admin.broadcast',
      entityType: 'app_settings',
      before: null,
      after: { message },
      ...meta,
    });
    revalidatePath('/admin/settings');
    return { ok: true, message: 'Announcement is live.' };
  } catch (error) {
    return toActionResult(error);
  }
}

export async function adminNotifyUserAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  try {
    const { profile, meta } = await actor();
    const profileId = str(formData, 'profileId');
    const message = str(formData, 'message').trim();
    if (!profileId || !message) throw new ValidationError('Pick a person and write a message.');
    await notify([{ profileId, type: 'admin_message', title: 'Message from SplitMate support', body: message }]);
    await writeAudit({
      actorType: 'admin',
      actorId: profile.id,
      action: 'admin.user.notify',
      entityType: 'profile',
      entityId: profileId,
      after: { message },
      ...meta,
    });
    return { ok: true, message: 'Notification sent and logged.' };
  } catch (error) {
    return toActionResult(error);
  }
}
