import { requirePageAdmin } from '@/lib/auth/guards';
import { adminClient } from '@/lib/supabase/admin';
import { envHealth } from '@/lib/env';
import { SummaryCard } from '@/components/domain/page-header';
import { TrendChart } from '@/components/admin/charts';
import { formatMinor } from '@/lib/domain/money';
import { Badge } from '@/components/ui/badge';

export const dynamic = 'force-dynamic';

export default async function AdminDashboard() {
  await requirePageAdmin();
  const admin = adminClient();

  const since = new Date(Date.now() - 30 * 86400000).toISOString();
  const [registeredRes, placeholderRes, groupRes, planRes, expenseRes, settlementRes, linkRes, inviteRes, expenseSum, signups, recentExpenses] =
    await Promise.all([
      admin.from('profiles').select('id', { count: 'exact', head: true }).eq('is_placeholder', false),
      admin.from('profiles').select('id', { count: 'exact', head: true }).eq('is_placeholder', true),
      admin.from('groups').select('id', { count: 'exact', head: true }),
      admin.from('plans').select('id', { count: 'exact', head: true }),
      admin.from('expenses').select('id', { count: 'exact', head: true }),
      admin.from('settlements').select('id', { count: 'exact', head: true }),
      admin.from('share_links').select('id', { count: 'exact', head: true }).eq('is_active', true),
      admin.from('invites').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
      admin.from('expenses').select('amount_minor').eq('is_deleted', false),
      admin.from('profiles').select('created_at').gte('created_at', since),
      admin.from('expenses').select('created_at').gte('created_at', since),
    ]);

  const registered = registeredRes.count ?? 0;
  const placeholders = placeholderRes.count ?? 0;
  const groups = groupRes.count ?? 0;
  const plans = planRes.count ?? 0;
  const expenses = expenseRes.count ?? 0;
  const settlements = settlementRes.count ?? 0;
  const activeLinks = linkRes.count ?? 0;
  const pendingInvites = inviteRes.count ?? 0;

  const totalValue = ((expenseSum.data ?? []) as { amount_minor: number }[]).reduce((sum, row) => sum + BigInt(row.amount_minor), 0n);

  const bucket = (rows: { created_at: string }[]) => {
    const map = new Map<string, number>();
    for (let i = 29; i >= 0; i -= 1) {
      const date = new Date(Date.now() - i * 86400000).toISOString().slice(5, 10);
      map.set(date, 0);
    }
    for (const row of rows) {
      const key = row.created_at.slice(5, 10);
      if (map.has(key)) map.set(key, (map.get(key) ?? 0) + 1);
    }
    return [...map.entries()].map(([date, value]) => ({ date, count: value }));
  };

  const health = envHealth();

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold tracking-tight">Overview</h1>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <SummaryCard label="Registered users" value={String(registered)} hint={`${placeholders} placeholder people`} />
        <SummaryCard label="Groups" value={String(groups)} />
        <SummaryCard label="Plans" value={String(plans)} />
        <SummaryCard label="Expenses" value={String(expenses)} hint={`${formatMinor(totalValue)} tracked`} />
        <SummaryCard label="Settlements" value={String(settlements)} />
        <SummaryCard label="Active share links" value={String(activeLinks)} />
        <SummaryCard label="Pending invites" value={String(pendingInvites)} />
        <SummaryCard label="Env health" value={Object.values(health).every(Boolean) ? 'All set' : 'Incomplete'} />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="rounded-xl border border-border p-4">
          <h2 className="mb-2 font-semibold">Signups, last 30 days</h2>
          <TrendChart data={bucket((signups.data ?? []) as { created_at: string }[])} label="Signups" />
        </section>
        <section className="rounded-xl border border-border p-4">
          <h2 className="mb-2 font-semibold">Expenses created, last 30 days</h2>
          <TrendChart data={bucket((recentExpenses.data ?? []) as { created_at: string }[])} label="Expenses" />
        </section>
      </div>

      <section className="rounded-xl border border-border p-4">
        <h2 className="mb-2 font-semibold">System</h2>
        <ul className="grid gap-2 text-sm sm:grid-cols-2">
          {Object.entries(health).map(([key, ok]) => (
            <li key={key} className="flex items-center justify-between gap-2">
              <span className="text-muted-foreground">{key}</span>
              <Badge tone={ok ? 'positive' : 'negative'}>{ok ? 'configured' : 'missing'}</Badge>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
