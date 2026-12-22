import { requirePageAdmin } from '@/lib/auth/guards';
import { adminClient } from '@/lib/supabase/admin';
import { Badge } from '@/components/ui/badge';
import { formatMinor, toMinor } from '@/lib/domain/money';
import { formatDate } from '@/lib/utils';

export const dynamic = 'force-dynamic';

export default async function AdminSettlementsPage({ searchParams }: { searchParams: { scope?: string } }) {
  await requirePageAdmin();
  const admin = adminClient();
  let query = admin
    .from('settlements')
    .select('id, scope, plan_id, group_id, amount_minor, currency, method, settled_at, is_deleted, plans(name), groups(name)')
    .order('settled_at', { ascending: false })
    .limit(100);
  if (searchParams.scope) query = query.eq('scope', searchParams.scope);
  const { data } = await query;

  const rows = (data ?? []) as unknown as {
    id: string;
    scope: 'plan' | 'group';
    amount_minor: number;
    currency: string;
    method: string;
    settled_at: string;
    is_deleted: boolean;
    plans: { name: string } | null;
    groups: { name: string } | null;
  }[];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-semibold tracking-tight">Settlements</h1>
        <div className="flex gap-2 text-sm">
          <a href="/admin/settlements" className="rounded-full border border-border px-3 py-1">All</a>
          <a href="/admin/settlements?scope=plan" className="rounded-full border border-border px-3 py-1">Plan</a>
          <a href="/admin/settlements?scope=group" className="rounded-full border border-border px-3 py-1">Group</a>
        </div>
      </div>
      <div className="overflow-x-auto rounded-xl border border-border">
        <table className="w-full text-sm">
          <thead className="bg-muted/60 text-xs uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className="px-3 py-2 text-left">Scope</th>
              <th className="px-3 py-2 text-left">Belongs to</th>
              <th className="px-3 py-2 text-right">Amount</th>
              <th className="px-3 py-2 text-left">Method</th>
              <th className="px-3 py-2 text-left">Date</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {rows.map((row) => (
              <tr key={row.id}>
                <td className="px-3 py-2">
                  <Badge tone={row.scope === 'group' ? 'accent' : 'neutral'}>{row.scope}</Badge>
                  {row.is_deleted ? <Badge tone="negative" className="ml-1">deleted</Badge> : null}
                </td>
                <td className="px-3 py-2">{row.scope === 'plan' ? row.plans?.name ?? '—' : row.groups?.name ?? '—'}</td>
                <td className="px-3 py-2 text-right tabular">{formatMinor(toMinor(row.amount_minor), row.currency)}</td>
                <td className="px-3 py-2">{row.method}</td>
                <td className="px-3 py-2 text-muted-foreground">{formatDate(row.settled_at)}</td>
              </tr>
            ))}
            {rows.length === 0 ? (
              <tr><td colSpan={5} className="px-3 py-8 text-center text-muted-foreground">No settlements recorded.</td></tr>
            ) : null}
          </tbody>
        </table>
      </div>
    </div>
  );
}
