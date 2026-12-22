import 'server-only';
import { cache } from 'react';
import { createSupabaseServerClient } from '../supabase/server';
import { adminClient } from '../supabase/admin';
import { logger } from '../logger';

export interface ProfileRow {
  id: string;
  auth_user_id: string | null;
  display_name: string;
  email: string | null;
  phone: string | null;
  avatar_url: string | null;
  is_placeholder: boolean;
  is_verified: boolean;
  is_active: boolean;
  is_admin: boolean;
  admin_role: 'super_admin' | 'support' | null;
  default_currency: string;
  claimed_at: string | null;
  created_at: string;
}

export const getAuthUser = cache(async () => {
  try {
    const supabase = createSupabaseServerClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    return user ?? null;
  } catch (error) {
    logger.warn('getAuthUser failed', { error: error instanceof Error ? error.message : String(error) });
    return null;
  }
});

export const getCurrentProfile = cache(async (): Promise<ProfileRow | null> => {
  const user = await getAuthUser();
  if (!user) return null;
  const { data, error } = await adminClient()
    .from('profiles')
    .select('id, auth_user_id, display_name, email, phone, avatar_url, is_placeholder, is_verified, is_active, is_admin, admin_role, default_currency, claimed_at, created_at')
    .eq('auth_user_id', user.id)
    .maybeSingle<ProfileRow>();
  if (error) {
    logger.error('getCurrentProfile failed', { error: error.message });
    return null;
  }
  return data;
});

/** Read-only impersonation is a session flag set by an admin, never a real token. */
export async function getImpersonation(): Promise<{ profileId: string; label: string } | null> {
  const { cookies } = await import('next/headers');
  const raw = cookies().get('sm_impersonate')?.value;
  if (!raw) return null;
  try {
    const parsed = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')) as { profileId: string; label: string };
    if (!parsed.profileId) return null;
    return parsed;
  } catch {
    return null;
  }
}
