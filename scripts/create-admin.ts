/**
 * Promote (or create) the first admin: `npm run create-admin`.
 * Uses ADMIN_BOOTSTRAP_EMAIL / ADMIN_BOOTSTRAP_PASSWORD from the environment.
 */
import { config } from 'dotenv';
import { createClient } from '@supabase/supabase-js';

config({ path: '.env.local' });
config({ path: '.env' });

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const email = process.env.ADMIN_BOOTSTRAP_EMAIL ?? '';
const password = process.env.ADMIN_BOOTSTRAP_PASSWORD;

if (!url || !serviceKey) {
  console.error('Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY.');
  process.exit(1);
}
if (!email) {
  console.error('Set ADMIN_BOOTSTRAP_EMAIL (and optionally ADMIN_BOOTSTRAP_PASSWORD) first.');
  process.exit(1);
}

const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

async function main() {
  const { data: existing } = await admin.from('profiles').select('id, auth_user_id').ilike('email', email).maybeSingle();

  let profileId = existing?.id ?? null;
  let authUserId = existing?.auth_user_id ?? null;

  if (!authUserId && password) {
    const { data, error } = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { display_name: 'Admin' },
    });
    if (error && !/already/i.test(error.message)) throw new Error(error.message);
    authUserId = data?.user?.id ?? null;
    if (!authUserId) {
      const { data: list } = await admin.auth.admin.listUsers();
      authUserId = list?.users.find((u) => u.email?.toLowerCase() === email.toLowerCase())?.id ?? null;
    }
  }

  if (authUserId) {
    const { data, error } = await admin.rpc('claim_or_create_profile', {
      p_auth_user_id: authUserId,
      p_email: email,
      p_display_name: 'Admin',
    });
    if (error) throw new Error(error.message);
    profileId = (data as { profile_id: string }).profile_id;
  }

  if (!profileId) throw new Error('Could not resolve a profile for that email.');

  const { error } = await admin
    .from('profiles')
    .update({ is_admin: true, admin_role: 'super_admin', is_active: true, is_verified: true })
    .eq('id', profileId);
  if (error) throw new Error(error.message);

  await admin.from('audit_logs').insert({
    actor_type: 'system',
    action: 'admin.bootstrap',
    entity_type: 'profile',
    entity_id: profileId,
    after_data: { email, admin_role: 'super_admin' },
  });

  console.log(`Done. ${email} is now a super admin. Log in normally and open /admin.`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
