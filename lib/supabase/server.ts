import 'server-only';
import { createServerClient, type CookieOptions } from '@supabase/ssr';
import { cookies } from 'next/headers';
import { getEnv } from '../env';

type CookieToSet = { name: string; value: string; options?: CookieOptions };

/**
 * Session-scoped client (anon key + the user's cookies). Used for auth flows and
 * for reading the signed-in user. All data reads/writes that need to bypass RLS
 * go through `adminClient()` after a server-side authorisation check.
 */
export function createSupabaseServerClient() {
  const env = getEnv();
  const cookieStore = cookies();

  return createServerClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(list: CookieToSet[]) {
        try {
          for (const { name, value, options } of list) cookieStore.set(name, value, options);
        } catch {
          // Called from a Server Component render: cookies are read-only there.
          // The middleware refreshes the session instead.
        }
      },
    },
  });
}
