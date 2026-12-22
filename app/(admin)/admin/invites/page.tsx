import { requirePageAdmin } from '@/lib/auth/guards';
import { adminClient } from '@/lib/supabase/admin';
import { Badge } from '@/components/ui/badge';
import { InlineActionForm } from '@/components/domain/action-form';
import { revokeInviteAction } from '@/lib/actions/invites';
import { formatDate } from '@/lib/utils';

export const dynamic = 'force-dynamic';

export default async function AdminInvitesPage() {
  await requirePageAdmin();
  const { data } = await adminClient()
    .from('invites')
    .select('id, type, email, status, token, expires_at, created_at, groups(name), plans(name)')
    .order('created_at', { ascending: false })
    .limit(100);

  const rows = (data ?? []) as unknown as {
    id: string;
    type: string;
    email: string | null;
    status: string;
    token: string;
    expires_at: string;
    created_at: string;
    groups: { name: string } | null;
    plans: { name: string } | null;
  }[];

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold tracking-tight">Invites</h1>
      <div className="overflow-x-auto rounded-xl border border-border">
        <table className="w-full text-sm">
          <thead className="bg-muted/60 text-xs uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className="px-3 py-2 text-left">Email</th>
              <th className="px-3 py-2 text-left">Type</th>
              <th className="px-3 py-2 text-left">Target</th>
              <th className="px-3 py-2 text-left">Status</th>
              <th className="px-3 py-2 text-left">Expires</th>
              <th className="px-3 py-2 text-left">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {rows.map((row) => (
              <tr key={row.id}>
                <td className="px-3 py-2">{row.email ?? '—'}</td>
                <td className="px-3 py-2">{row.type}</td>
                <td className="px-3 py-2">{row.groups?.name ?? row.plans?.name ?? '—'}</td>
                <td className="px-3 py-2">
                  <Badge tone={row.status === 'pending' ? 'warning' : row.status === 'accepted' ? 'positive' : 'neutral'}>{row.status}</Badge>
                </td>
                <td className="px-3 py-2 text-muted-foreground">{formatDate(row.expires_at)}</td>
                <td className="px-3 py-2">
                  {row.status === 'pending' ? (
                    <InlineActionForm action={revokeInviteAction} fields={{ inviteId: row.id }} label="Revoke" size="sm" variant="ghost" />
                  ) : null}
                </td>
              </tr>
            ))}
            {rows.length === 0 ? (
              <tr><td colSpan={6} className="px-3 py-8 text-center text-muted-foreground">No invites yet.</td></tr>
            ) : null}
          </tbody>
        </table>
      </div>
    </div>
  );
}
