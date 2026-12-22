import Link from 'next/link';
import { requirePageAdmin } from '@/lib/auth/guards';
import { adminClient } from '@/lib/supabase/admin';
import { Badge } from '@/components/ui/badge';
import { formatDate } from '@/lib/utils';

export const dynamic = 'force-dynamic';

export default async function AdminGroupsPage() {
  await requirePageAdmin();
  const { data } = await adminClient()
    .from('groups')
    .select('id, name, emoji, default_currency, is_archived, created_at, group_members(count), plans(count)')
    .order('created_at', { ascending: false })
    .limit(100);

  const rows = (data ?? []) as unknown as {
    id: string;
    name: string;
    emoji: string | null;
    default_currency: string;
    is_archived: boolean;
    created_at: string;
    group_members: { count: number }[];
    plans: { count: number }[];
  }[];

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold tracking-tight">Groups</h1>
      <div className="overflow-x-auto rounded-xl border border-border">
        <table className="w-full text-sm">
          <thead className="bg-muted/60 text-xs uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className="px-3 py-2 text-left">Group</th>
              <th className="px-3 py-2 text-left">Members</th>
              <th className="px-3 py-2 text-left">Plans</th>
              <th className="px-3 py-2 text-left">Status</th>
              <th className="px-3 py-2 text-left">Created</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {rows.map((row) => (
              <tr key={row.id}>
                <td className="px-3 py-2 font-medium">
                  <span aria-hidden="true" className="mr-1.5">{row.emoji ?? '🏝️'}</span>
                  {row.name}
                </td>
                <td className="px-3 py-2">{row.group_members?.[0]?.count ?? 0}</td>
                <td className="px-3 py-2">{row.plans?.[0]?.count ?? 0}</td>
                <td className="px-3 py-2">{row.is_archived ? <Badge tone="warning">archived</Badge> : <Badge tone="positive">active</Badge>}</td>
                <td className="px-3 py-2 text-muted-foreground">{formatDate(row.created_at)}</td>
              </tr>
            ))}
            {rows.length === 0 ? (
              <tr><td colSpan={5} className="px-3 py-8 text-center text-muted-foreground">No groups yet.</td></tr>
            ) : null}
          </tbody>
        </table>
      </div>
      <Link href="/admin" className="text-sm text-primary hover:underline">Back to overview</Link>
    </div>
  );
}
