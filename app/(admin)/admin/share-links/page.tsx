import { requirePageAdmin } from '@/lib/auth/guards';
import { adminClient } from '@/lib/supabase/admin';
import { Badge } from '@/components/ui/badge';
import { formatDateTime } from '@/lib/utils';

export const dynamic = 'force-dynamic';

export default async function AdminShareLinksPage() {
  await requirePageAdmin();
  const { data } = await adminClient()
    .from('share_links')
    .select('id, token, is_active, view_count, last_viewed_at, created_at, revoked_at, plans(name)')
    .order('created_at', { ascending: false })
    .limit(100);

  const rows = (data ?? []) as unknown as {
    id: string;
    token: string;
    is_active: boolean;
    view_count: number;
    last_viewed_at: string | null;
    created_at: string;
    revoked_at: string | null;
    plans: { name: string } | null;
  }[];

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold tracking-tight">Share links</h1>
      <div className="overflow-x-auto rounded-xl border border-border">
        <table className="w-full text-sm">
          <thead className="bg-muted/60 text-xs uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className="px-3 py-2 text-left">Plan</th>
              <th className="px-3 py-2 text-left">Status</th>
              <th className="px-3 py-2 text-right">Views</th>
              <th className="px-3 py-2 text-left">Last viewed</th>
              <th className="px-3 py-2 text-left">Created</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {rows.map((row) => (
              <tr key={row.id}>
                <td className="px-3 py-2">{row.plans?.name ?? '—'}</td>
                <td className="px-3 py-2">
                  {row.is_active && !row.revoked_at ? <Badge tone="positive">active</Badge> : <Badge tone="neutral">revoked</Badge>}
                </td>
                <td className="px-3 py-2 text-right tabular">{row.view_count}</td>
                <td className="px-3 py-2 text-muted-foreground">{row.last_viewed_at ? formatDateTime(row.last_viewed_at) : 'never'}</td>
                <td className="px-3 py-2 text-muted-foreground">{formatDateTime(row.created_at)}</td>
              </tr>
            ))}
            {rows.length === 0 ? (
              <tr><td colSpan={5} className="px-3 py-8 text-center text-muted-foreground">No share links created yet.</td></tr>
            ) : null}
          </tbody>
        </table>
      </div>
    </div>
  );
}
