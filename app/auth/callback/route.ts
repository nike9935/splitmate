import { NextResponse, type NextRequest } from 'next/server';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { logger } from '@/lib/logger';

/** Supabase magic-link / password-recovery / OAuth landing point. */
export async function GET(request: NextRequest) {
  const url = new URL(request.url);
  const code = url.searchParams.get('code');
  const tokenHash = url.searchParams.get('token_hash');
  const type = url.searchParams.get('type');
  const next = url.searchParams.get('next') ?? '/dashboard';
  const safeNext = next.startsWith('/') && !next.startsWith('//') ? next : '/dashboard';

  try {
    const supabase = createSupabaseServerClient();
    if (code) {
      await supabase.auth.exchangeCodeForSession(code);
    } else if (tokenHash && type) {
      await supabase.auth.verifyOtp({ token_hash: tokenHash, type: type as 'email' | 'recovery' | 'magiclink' });
    }
  } catch (error) {
    logger.warn('auth callback failed', { error: error instanceof Error ? error.message : String(error) });
    return NextResponse.redirect(new URL('/login?error=callback', url.origin));
  }

  return NextResponse.redirect(new URL(safeNext, url.origin));
}
