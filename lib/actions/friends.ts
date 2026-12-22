'use server';

import { revalidatePath } from 'next/cache';
import { adminClient } from '../supabase/admin';
import { requireProfile, requestMeta } from '../auth/guards';
import { addFriendSchema } from '../validation/friends';
import { toActionResult, ValidationError, type ActionResult } from '../errors';
import { writeAudit, notify } from '../audit';
import { sendEmail, inviteEmail } from '../email';
import { newToken } from '../ids';
import { appUrl } from '../env';
import { getProfileByEmail } from '../db/queries';
import { bool, str } from './utils';

/**
 * Adding a friend never requires the friend to have an account (§7).
 *  - email matches a registered user → pending friend request
 *  - email matches a placeholder → accepted friendship immediately
 *  - no match → create a placeholder profile + accepted friendship
 */
export async function addFriendAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  try {
    const me = await requireProfile();
    const input = addFriendSchema.parse({
      name: str(formData, 'name'),
      email: str(formData, 'email'),
      phone: str(formData, 'phone'),
      sendInvite: bool(formData, 'sendInvite'),
    });

    const admin = adminClient();
    let target = input.email ? await getProfileByEmail(input.email) : null;
    let createdPlaceholder = false;

    if (!target) {
      const { data, error } = await admin
        .from('profiles')
        .insert({
          display_name: input.name,
          email: input.email,
          phone: input.phone,
          is_placeholder: true,
          created_by: me.id,
        })
        .select('id, display_name, email, is_placeholder, auth_user_id')
        .single<{ id: string; display_name: string; email: string | null; is_placeholder: boolean; auth_user_id: string | null }>();
      if (error) throw new ValidationError(error.message);
      target = { ...data, avatar_url: null, is_active: true, is_admin: false, admin_role: null, default_currency: 'INR' };
      createdPlaceholder = true;
    }

    if (target.id === me.id) throw new ValidationError('You cannot add yourself.');

    const [a, b] = [me.id, target.id].sort();
    const { data: existing } = await admin
      .from('friendships')
      .select('id, status')
      .eq('requester_id', a)
      .eq('addressee_id', b)
      .maybeSingle<{ id: string; status: string }>();

    if (existing) {
      if (existing.status === 'blocked') throw new ValidationError('That person is blocked.');
      if (existing.status === 'accepted') return { ok: true, message: 'You are already friends.' };
      return { ok: true, message: 'A friend request is already pending.' };
    }

    const isRegistered = !target.is_placeholder && Boolean(target.auth_user_id);
    const { error: friendshipError } = await admin.from('friendships').insert({
      requester_id: me.id,
      addressee_id: target.id,
      status: isRegistered ? 'pending' : 'accepted',
      created_by: me.id,
      responded_at: isRegistered ? null : new Date().toISOString(),
    });
    if (friendshipError) throw new ValidationError(friendshipError.message);

    await writeAudit({
      actorType: 'user',
      actorId: me.id,
      action: 'friend.add',
      entityType: 'profile',
      entityId: target.id,
      after: { name: target.display_name, email: target.email, createdPlaceholder, pending: isRegistered },
      ...requestMeta(),
    });

    if (isRegistered) {
      await notify([
        {
          profileId: target.id,
          type: 'friend_request',
          title: `${me.display_name} wants to be friends`,
          body: 'Accept to start splitting expenses together.',
          link: '/friends',
        },
      ]);
    }

    if (input.sendInvite && input.email) {
      const token = newToken(24);
      await admin.from('invites').insert({
        type: 'app',
        email: input.email,
        token,
        invited_by: me.id,
        status: 'pending',
      });
      await sendEmail({
        to: input.email,
        subject: `${me.display_name} added you on SplitMate`,
        text: inviteEmail({ inviterName: me.display_name, targetName: target.display_name, token, what: 'SplitMate' }),
      });
    }

    revalidatePath('/friends');
    revalidatePath('/dashboard');
    return {
      ok: true,
      message: isRegistered
        ? `Friend request sent to ${target.display_name}.`
        : `${target.display_name} added. They can be in expenses right away.`,
    };
  } catch (error) {
    return toActionResult(error);
  }
}

export async function respondFriendRequestAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  try {
    const me = await requireProfile();
    const friendshipId = str(formData, 'friendshipId');
    const accept = str(formData, 'decision') === 'accept';
    const admin = adminClient();

    const { data: friendship } = await admin
      .from('friendships')
      .select('id, requester_id, addressee_id, status')
      .eq('id', friendshipId)
      .maybeSingle<{ id: string; requester_id: string; addressee_id: string; status: string }>();

    if (!friendship) throw new ValidationError('That request no longer exists.');
    if (friendship.addressee_id !== me.id) throw new ValidationError('That request is not yours to answer.');
    if (friendship.status !== 'pending') throw new ValidationError('That request was already answered.');

    await admin
      .from('friendships')
      .update({ status: accept ? 'accepted' : 'blocked', responded_at: new Date().toISOString() })
      .eq('id', friendshipId);

    await writeAudit({
      actorType: 'user',
      actorId: me.id,
      action: accept ? 'friend.accept' : 'friend.decline',
      entityType: 'friendship',
      entityId: friendshipId,
      before: { status: 'pending' },
      after: { status: accept ? 'accepted' : 'blocked' },
      ...requestMeta(),
    });

    revalidatePath('/friends');
    return { ok: true, message: accept ? 'Friend request accepted.' : 'Request declined.' };
  } catch (error) {
    return toActionResult(error);
  }
}

export async function removeFriendAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  try {
    const me = await requireProfile();
    const friendshipId = str(formData, 'friendshipId');
    const admin = adminClient();

    const { data: friendship } = await admin
      .from('friendships')
      .select('id, requester_id, addressee_id')
      .eq('id', friendshipId)
      .maybeSingle<{ id: string; requester_id: string; addressee_id: string }>();
    if (!friendship) throw new ValidationError('That friendship no longer exists.');
    if (friendship.requester_id !== me.id && friendship.addressee_id !== me.id) {
      throw new ValidationError('That friendship is not yours.');
    }

    const otherId = friendship.requester_id === me.id ? friendship.addressee_id : friendship.requester_id;
    const { computeBalances } = await import('../domain/balances');
    const { loadGlobalLedger } = await import('../db/ledger');
    const ledger = await loadGlobalLedger(me.id);
    const global = computeBalances(ledger, { kind: 'global' });
    const pair = global.pairwise.find(
      (p) => (p.from === me.id && p.to === otherId) || (p.from === otherId && p.to === me.id),
    );
    if (pair && pair.amountMinor !== 0n) {
      const { formatMinor } = await import('../domain/money');
      throw new ValidationError(
        `You still have an unsettled balance of ${formatMinor(pair.amountMinor)} with this person. Settle up first.`,
      );
    }

    await admin.from('friendships').delete().eq('id', friendshipId);
    await writeAudit({
      actorType: 'user',
      actorId: me.id,
      action: 'friend.remove',
      entityType: 'friendship',
      entityId: friendshipId,
      before: friendship,
      ...requestMeta(),
    });

    revalidatePath('/friends');
    return { ok: true, message: 'Friend removed.' };
  } catch (error) {
    return toActionResult(error);
  }
}

export async function invitePlaceholderAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  try {
    const me = await requireProfile();
    const profileId = str(formData, 'profileId');
    const admin = adminClient();
    const { data: target } = await admin
      .from('profiles')
      .select('id, display_name, email, is_placeholder')
      .eq('id', profileId)
      .maybeSingle<{ id: string; display_name: string; email: string | null; is_placeholder: boolean }>();

    if (!target) throw new ValidationError('That person no longer exists.');
    if (!target.email) throw new ValidationError('Add an email for this person first.');
    if (!target.is_placeholder) return { ok: true, message: 'They already have an account.' };

    const token = newToken(24);
    await admin.from('invites').insert({
      type: 'app',
      email: target.email,
      token,
      invited_by: me.id,
      status: 'pending',
    });
    await sendEmail({
      to: target.email,
      subject: `${me.display_name} added you on SplitMate`,
      text: inviteEmail({ inviterName: me.display_name, targetName: target.display_name, token, what: 'SplitMate' }),
    });

    revalidatePath('/friends');
    return { ok: true, message: `Invite sent to ${target.email}. Link: ${appUrl(`/invite/${token}`)}` };
  } catch (error) {
    return toActionResult(error);
  }
}
