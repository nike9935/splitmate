'use server';

import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { createSupabaseServerClient } from '../supabase/server';
import { adminClient } from '../supabase/admin';
import { appUrl } from '../env';
import { forgotPasswordSchema, loginSchema, resetPasswordSchema, signupSchema } from '../validation/auth';
import { toActionResult, ValidationError, type ActionResult } from '../errors';
import { writeAudit } from '../audit';
import { requestMeta } from '../auth/guards';
import { getSetting } from '../db/queries';
import { str } from './utils';
import { logger } from '../logger';
import { rateLimit, clientIp } from '../rate-limit';
import { headers } from 'next/headers';

function safeNext(raw: string): string {
  if (!raw.startsWith('/') || raw.startsWith('//')) return '/dashboard';
  return raw;
}

export async function signupAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  try {
    const signupsEnabled = await getSetting('signups_enabled', true);
    if (!signupsEnabled) throw new ValidationError('Sign-ups are paused right now. Please try again later.');

    const limit = rateLimit(`signup:${clientIp(headers())}`, 10);
    if (!limit.ok) throw new ValidationError('Too many attempts. Try again in a minute.');

    const input = signupSchema.parse({
      displayName: str(formData, 'displayName'),
      email: str(formData, 'email'),
      password: str(formData, 'password'),
    });

    const supabase = createSupabaseServerClient();
    const { data, error } = await supabase.auth.signUp({
      email: input.email,
      password: input.password,
      options: { data: { display_name: input.displayName } },
    });

    if (error) throw new ValidationError(error.message);

    const userId = data.user?.id;
    if (!userId) throw new ValidationError('We could not create that account. Please try again.');

    // Claim a placeholder with this email, or create a fresh registered profile.
    const { data: claim, error: claimError } = await adminClient().rpc('claim_or_create_profile', {
      p_auth_user_id: userId,
      p_email: input.email,
      p_display_name: input.displayName,
    });

    if (claimError) {
      if (claimError.code === '23505') {
        throw new ValidationError('An account already exists for this email. Log in instead.');
      }
      logger.error('claim_or_create_profile failed', { error: claimError.message });
      throw new ValidationError('We could not finish setting up your profile. Please log in.');
    }

    const claimed = Boolean((claim as { claimed_placeholder?: boolean } | null)?.claimed_placeholder);
    await writeAudit({
      actorType: 'user',
      actorId: (claim as { profile_id?: string } | null)?.profile_id ?? null,
      action: claimed ? 'user.signup.claim_placeholder' : 'user.signup',
      entityType: 'profile',
      entityId: (claim as { profile_id?: string } | null)?.profile_id ?? null,
      after: { email: input.email, claimed },
      ...requestMeta(),
    });

    revalidatePath('/dashboard');

    if (!data.session) {
      redirect('/login?check-email=1');
    }
    redirect(claimed ? '/dashboard?claimed=1' : '/dashboard');
  } catch (error) {
    if (isRedirect(error)) throw error;
    return toActionResult(error);
  }
}

export async function loginAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  try {
    const limit = rateLimit(`login:${clientIp(headers())}`, 20);
    if (!limit.ok) throw new ValidationError('Too many attempts. Try again in a minute.');

    const input = loginSchema.parse({ email: str(formData, 'email'), password: str(formData, 'password') });
    const supabase = createSupabaseServerClient();
    const { error } = await supabase.auth.signInWithPassword({ email: input.email, password: input.password });
    if (error) throw new ValidationError('That email and password do not match.');

    const { data: profile } = await adminClient()
      .from('profiles')
      .select('id, is_active')
      .eq('auth_user_id', (await supabase.auth.getUser()).data.user?.id ?? '')
      .maybeSingle<{ id: string; is_active: boolean }>();

    if (profile && !profile.is_active) {
      await supabase.auth.signOut();
      throw new ValidationError('This account has been deactivated. Please contact support.');
    }
    if (profile) {
      await adminClient().from('profiles').update({ last_seen_at: new Date().toISOString() }).eq('id', profile.id);
    }

    const next = safeNext(str(formData, 'next'));
    revalidatePath('/dashboard');
    redirect(next);
  } catch (error) {
    if (isRedirect(error)) throw error;
    return toActionResult(error);
  }
}

export async function logoutAction(): Promise<void> {
  const supabase = createSupabaseServerClient();
  await supabase.auth.signOut();
  revalidatePath('/');
  redirect('/login');
}

export async function magicLinkAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  try {
    const enabled = await getSetting('magic_link_enabled', true);
    if (!enabled) throw new ValidationError('Magic links are turned off right now.');
    const email = str(formData, 'email').trim().toLowerCase();
    if (!email) throw new ValidationError('Enter your email first.');

    const supabase = createSupabaseServerClient();
    const { error } = await supabase.auth.signInWithOtp({
      email,
      options: { emailRedirectTo: appUrl('/auth/callback?next=/dashboard') },
    });
    if (error) throw new ValidationError(error.message);
    return { ok: true, message: 'Check your inbox for a sign-in link.' };
  } catch (error) {
    return toActionResult(error);
  }
}

export async function forgotPasswordAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  try {
    const input = forgotPasswordSchema.parse({ email: str(formData, 'email') });
    const supabase = createSupabaseServerClient();
    await supabase.auth.resetPasswordForEmail(input.email, { redirectTo: appUrl('/auth/callback?next=/reset-password') });
    // Always the same answer: never reveal whether an account exists.
    return { ok: true, message: 'If that email has an account, a reset link is on its way.' };
  } catch (error) {
    return toActionResult(error);
  }
}

export async function resetPasswordAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  try {
    const input = resetPasswordSchema.parse({
      password: str(formData, 'password'),
      confirmPassword: str(formData, 'confirmPassword'),
    });
    const supabase = createSupabaseServerClient();
    const { error } = await supabase.auth.updateUser({ password: input.password });
    if (error) throw new ValidationError(error.message);
    redirect('/dashboard');
  } catch (error) {
    if (isRedirect(error)) throw error;
    return toActionResult(error);
  }
}

export async function updateProfileAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  try {
    const { requireProfile } = await import('../auth/guards');
    const profile = await requireProfile();
    const displayName = str(formData, 'displayName').trim();
    const currency = str(formData, 'defaultCurrency').trim().toUpperCase() || 'INR';
    if (displayName.length < 1) throw new ValidationError('Name cannot be empty.');
    if (!/^[A-Z]{3}$/.test(currency)) throw new ValidationError('Use a 3-letter currency code.');

    const { error } = await adminClient()
      .from('profiles')
      .update({ display_name: displayName.slice(0, 80), default_currency: currency })
      .eq('id', profile.id);
    if (error) throw new ValidationError(error.message);

    await writeAudit({
      actorType: 'user',
      actorId: profile.id,
      action: 'profile.update',
      entityType: 'profile',
      entityId: profile.id,
      before: { display_name: profile.display_name, default_currency: profile.default_currency },
      after: { display_name: displayName, default_currency: currency },
      ...requestMeta(),
    });

    revalidatePath('/account');
    return { ok: true, message: 'Profile saved.' };
  } catch (error) {
    return toActionResult(error);
  }
}

function isRedirect(error: unknown): boolean {
  return Boolean(error && typeof error === 'object' && 'digest' in error && String((error as { digest: unknown }).digest).startsWith('NEXT_REDIRECT'));
}

export async function deleteAccountAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  try {
    const { requireProfile } = await import('../auth/guards');
    const { loadGlobalLedger } = await import('../db/ledger');
    const { computeBalances } = await import('../domain/balances');
    const { formatMinor } = await import('../domain/money');

    const profile = await requireProfile();
    const confirmation = str(formData, 'confirmation').trim().toLowerCase();
    if (!profile.email || confirmation !== profile.email.toLowerCase()) {
      throw new ValidationError('Type your email exactly to confirm.');
    }

    const ledger = await loadGlobalLedger(profile.id);
    const global = computeBalances(ledger, { kind: 'global' });
    const mine = global.nets.get(profile.id) ?? 0n;
    if (mine !== 0n) {
      throw new ValidationError(
        `You still have an open balance of ${formatMinor(mine < 0n ? -mine : mine, profile.default_currency)}. Settle up before deleting your account.`,
      );
    }

    const admin = adminClient();
    await admin
      .from('profiles')
      .update({ is_active: false, is_placeholder: true, auth_user_id: null, email: null })
      .eq('id', profile.id);

    await writeAudit({
      actorType: 'user',
      actorId: profile.id,
      action: 'user.delete',
      entityType: 'profile',
      entityId: profile.id,
      before: { email: profile.email, display_name: profile.display_name },
      after: { is_active: false, detached: true },
      ...requestMeta(),
    });

    const supabase = createSupabaseServerClient();
    await supabase.auth.signOut();
    redirect('/');
  } catch (error) {
    if (isRedirect(error)) throw error;
    return toActionResult(error);
  }
}
