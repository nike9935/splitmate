import { NextResponse, type NextRequest } from 'next/server';
import { adminClient } from '@/lib/supabase/admin';
import { getCurrentProfile } from '@/lib/auth/session';

export const dynamic = 'force-dynamic';

/**
 * Programmatic admin stats. Authorisation is re-checked here — the hidden menu
 * item is not security.
 */
export async function GET(request: NextRequest) {
  const profile = await getCurrentProfile();
  if (!profile || !profile.is_admin || !profile.is_active) {
    return NextResponse.json({ error: 'forbidden' }, { status: 403 });
  }

  const admin = adminClient();
  const exportUsers = new URL(request.url).searchParams.get('export') === 'users';

  if (exportUsers) {
    const { data } = await admin
      .from('profiles')
      .select('id, display_name, email, is_placeholder, is_active, is_admin, created_at')
      .order('created_at', { ascending: false });
    const rows = (data ?? []) as Record<string, unknown>[];
    const header = ['id', 'display_name', 'email', 'is_placeholder', 'is_active', 'is_admin', 'created_at'];
    const csv = [
      header.join(','),
      ...rows.map((row) =>
        header
          .map((key) => {
            const value = row[key];
            const text = value === null || value === undefined ? '' : String(value);
            return `"${text.replace(/"/g, '""')}"`;
          })
          .join(','),
      ),
    ].join('\n');
    return new NextResponse(csv, {
      headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'attachment; filename="splitmate-users.csv"' },
    });
  }

  const [users, groups, plans, expenses, settlements] = await Promise.all([
    admin.from('profiles').select('id', { count: 'exact', head: true }),
    admin.from('groups').select('id', { count: 'exact', head: true }),
    admin.from('plans').select('id', { count: 'exact', head: true }),
    admin.from('expenses').select('id', { count: 'exact', head: true }),
    admin.from('settlements').select('id', { count: 'exact', head: true }),
  ]);

  return NextResponse.json({
    users: users.count ?? 0,
    groups: groups.count ?? 0,
    plans: plans.count ?? 0,
    expenses: expenses.count ?? 0,
    settlements: settlements.count ?? 0,
    generatedAt: new Date().toISOString(),
  });
}
