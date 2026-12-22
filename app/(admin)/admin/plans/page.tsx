import Link from 'next/link';
import { requirePageAdmin } from '@/lib/auth/guards';
import { adminClient } from '@/lib/supabase/admin';
import { Badge } from '@/components/ui/badge';
import { InlineActionForm } from '@/components/domain/action-form';
import { adminForceSettlePlanAction } from '@/lib/actions/admin';
import { formatDate } from '@/lib/utils';

export const dynamic = 'force-dynamic';

export default async function AdminPlansPage() {
  await requirePageAdmin();
  const { data } = await adminClient()
    .from('plans')
    .select('id, name, currency, status, is_public, start_date, end_date, created_at, expenses(count)')
    .order('created_at', { ascending: false })
    .limit(100);

  const rows = (data ?? []) as unknown as {
    id: string;
    name: string;
    currency: string;
    status: string;
    is_public: boolean;
    start_date: string | null;
    end_date: string | null;
    created_at: string;
    expenses: { count: number }[];
  }[];

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold tracking-tight">Plans</h1>
      <div className="overflow-x-auto rounded-xl border border-border">
        <table className="w-full text-sm">
          <thead className="bg-muted/60 text-xs uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className="px-3 py-2 text-left">Plan</th>
              <th className="px-3 py-2 text-left">Dates</th>
              <th className="px-3 py-2 text-left">Expenses</th>
              <th className="px-3 py-2 text-left">Status</th>
              <th className="px-3 py-2 text-left">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {rows.map((row) => (
              <tr key={row.id}>
                <td className="px-3 py-2 font-medium">
                  <Link href={`/plans/${row.id}`} className="text-primary hover:underline">{row.name}</Link>
                  <span className="ml-1 text-xs text-muted-foreground">{row.currency}</span>
                </td>
                <td className="px-3 py-2 text-muted-foreground">{formatDate(row.start_date)} – {formatDate(row.end_date)}</td>
                <td className="px-3 py-2">{row.expenses?.[0]?.count ?? 0}</td>
                <td className="px-3 py-2">
                  <Badge tone={row.status === 'active' ? 'positive' : 'warning'}>{row.status}</Badge>
                  {row.is_public ? <Badge tone="accent" className="ml-1">public</Badge> : null}
                </td>
                <td className="px-3 py-2">
                  {row.status !== 'settled' ? (
                    <InlineActionForm action={adminForceSettlePlanAction} fields={{ planId: row.id }} label="Force settle" size="sm" confirm="Mark this plan settled?" />
                  ) : null}
                </td>
              </tr>
            ))}
            {rows.length === 0 ? (
              <tr><td colSpan={5} className="px-3 py-8 text-center text-muted-foreground">No plans yet.</td></tr>
            ) : null}
          </tbody>
        </table>
      </div>
    </div>
  );
}
