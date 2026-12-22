import type { NextRequest } from 'next/server';
import { updateSession } from '@/lib/supabase/middleware';

export async function middleware(request: NextRequest) {
  return updateSession(request);
}

export const config = {
  matcher: [
    /*
     * Everything except static assets and the public share page, so that
     * /p/[token] stays reachable without a session.
     */
    '/((?!_next/static|_next/image|favicon.ico|p/|api/share/|api/health|.*\\.(?:svg|png|jpg|jpeg|webp|ico)$).*)',
  ],
};
