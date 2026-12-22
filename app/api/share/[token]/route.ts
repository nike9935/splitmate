import { NextResponse, type NextRequest } from 'next/server';
import { headers } from 'next/headers';
import { loadPublicPlan } from '@/lib/share/public-plan';
import { rateLimit, clientIp } from '@/lib/rate-limit';

export const dynamic = 'force-dynamic';

export async function GET(_request: NextRequest, { params }: { params: { token: string } }) {
  const limit = rateLimit(`share-api:${clientIp(headers())}`, 60);
  if (!limit.ok) {
    return NextResponse.json(
      { error: 'rate_limited', message: 'Too many requests.' },
      { status: 429, headers: { 'retry-after': String(limit.retryAfterSeconds) } },
    );
  }

  let view: Awaited<ReturnType<typeof loadPublicPlan>> = null;
  try {
    view = await loadPublicPlan(params.token);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'unknown error';
    // A misconfigured deployment must not look like a dead link.
    return NextResponse.json(
      { error: 'unavailable', message: 'Shared links are unavailable right now.' },
      { status: message.includes('environment variables') ? 503 : 404 },
    );
  }
  if (!view) {
    return NextResponse.json({ error: 'not_found', message: 'This link is no longer available.' }, { status: 404 });
  }

  // Explicit whitelist projection — never `select *`.
  return NextResponse.json(
    {
      plan: {
        name: view.planName,
        description: view.description,
        groupName: view.groupName,
        currency: view.currency,
        startDate: view.startDate,
        endDate: view.endDate,
        totalSpendMinor: view.totalSpendMinor,
      },
      members: view.members,
      expenses: view.expenses,
      balances: { simplified: view.transfers, pairwise: view.pairwise, netByPerson: view.netByPerson },
    },
    { headers: { 'cache-control': 'no-store' } },
  );
}

/** There are no mutation endpoints on the public share route. */
export async function POST() {
  return NextResponse.json({ error: 'method_not_allowed' }, { status: 405, headers: { allow: 'GET' } });
}
export const PUT = POST;
export const PATCH = POST;
export const DELETE = POST;
