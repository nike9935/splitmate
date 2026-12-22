'use server';

import { revalidatePath } from 'next/cache';
import { adminClient } from '../supabase/admin';
import { requirePlanMember, requestMeta } from '../auth/guards';
import { toActionResult, ValidationError, type ActionResult } from '../errors';
import { writeAudit } from '../audit';
import { newToken } from '../ids';
import { appUrl } from '../env';
import { getSetting } from '../db/queries';
import { str } from './utils';

export async function createShareLinkAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  try {
    const planId = str(formData, 'planId');
    const { profile, plan } = await requirePlanMember(planId, { role: 'admin' });

    if (!(await getSetting('public_sharing_enabled', true))) {
      throw new ValidationError('Public sharing is turned off by the admin right now.');
    }

    const admin = adminClient();
    await admin.from('share_links').update({ is_active: false, revoked_at: new Date().toISOString() }).eq('plan_id', planId).eq('is_active', true);

    const token = newToken(32);
    const { data, error } = await admin
      .from('share_links')
      .insert({ plan_id: planId, token, created_by: profile.id })
      .select('token')
      .single<{ token: string }>();
    if (error) throw new ValidationError(error.message);

    await admin.from('plans').update({ is_public: true }).eq('id', planId);

    await writeAudit({
      actorType: 'user',
      actorId: profile.id,
      action: 'share.create',
      entityType: 'plan',
      entityId: planId,
      after: { token: data.token },
      ...requestMeta(),
    });

    revalidatePath(`/plans/${planId}`);
    revalidatePath(`/plans/${planId}/settings`);
    return { ok: true, message: 'Public link created.', data: { url: appUrl(`/p/${data.token}`) } };
  } catch (error) {
    return toActionResult(error);
  }
}

export async function revokeShareLinkAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  try {
    const planId = str(formData, 'planId');
    const { profile } = await requirePlanMember(planId, { role: 'admin' });
    const admin = adminClient();
    await admin.from('share_links').update({ is_active: false, revoked_at: new Date().toISOString() }).eq('plan_id', planId).eq('is_active', true);
    await admin.from('plans').update({ is_public: false }).eq('id', planId);
    await writeAudit({
      actorType: 'user',
      actorId: profile.id,
      action: 'share.revoke',
      entityType: 'plan',
      entityId: planId,
      ...requestMeta(),
    });
    revalidatePath(`/plans/${planId}`);
    revalidatePath(`/plans/${planId}/settings`);
    return { ok: true, message: 'Public link revoked. It no longer works.' };
  } catch (error) {
    return toActionResult(error);
  }
}

export async function regenerateShareLinkAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  const revoke = await revokeShareLinkAction(_prev, formData);
  if (!revoke.ok) return revoke;
  return createShareLinkAction(_prev, formData);
}
