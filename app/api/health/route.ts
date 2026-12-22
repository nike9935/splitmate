import { NextResponse } from 'next/server';
import { envHealth } from '@/lib/env';

export const dynamic = 'force-dynamic';

export async function GET() {
  const health = envHealth();
  const configured = health.supabaseUrl && health.supabaseAnonKey && health.supabaseServiceRole;
  return NextResponse.json(
    {
      status: configured ? 'ok' : 'degraded',
      version: '1.0.0',
      commit: process.env.RENDER_GIT_COMMIT ?? 'local',
      env: health,
      time: new Date().toISOString(),
    },
    { status: configured ? 200 : 503 },
  );
}
