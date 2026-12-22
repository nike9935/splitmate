import { requirePageAdmin } from '@/lib/auth/guards';
import { adminClient } from '@/lib/supabase/admin';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { formatDateTime } from '@/lib/utils';

export const dynamic = 'force-dynamic';

export default async function AdminAuditPage({ searchParams }: { searchParams: { action?: string; entity?: string } }) {
  await requirePageAdmin();
  const admin = adminClient();
  let query = admin
    .from('audit_logs')
    .select('id, actor_type, actor_id, action, entity_type, entity_id, before_data, after_data, ip, created_at')
    .order('created_at', { ascending: false })
    .limit(100);
  if (searchParams.action) query = query.ilike('action', `%${searchParams.action}%`);
  if (searchParams.entity) query = query.eq('entity_type', searchParams.entity);
  const { data } = await query;

  const rows = (data ?? []) as {
    id: number;
    actor_type: string;
    actor_id: string | null;
    action: string;
    entity_type: string;
    entity_id: string | null;
    before_data: unknown;
    after_data: unknown;
    ip: string | null;
    created_at: string;
  }[];

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold tracking-tight">Audit log</h1>
      <form action="/admin/audit" className="flex flex-wrap gap-2">
        <Input name="action" defaultValue={searchParams.action ?? ''} placeholder="Filter by action, e.g. expense" className="max-w-xs" />
        <Input name="entity" defaultValue={searchParams.entity ?? ''} placeholder="Entity type" className="max-w-[10rem]" />
        <button type="submit" className="rounded-lg border border-border px-3 text-sm">Filter</button>
      </form>

      <ul className="space-y-2">
        {rows.map((row) => (
          <li key={row.id} className="rounded-xl border border-border p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-sm font-medium">{row.action}</p>
                <p className="text-xs text-muted-foreground">
                  {row.actor_type} · {row.entity_type} · {formatDateTime(row.created_at)} {row.ip ? `· ${row.ip}` : ''}
                </p>
              </div>
              <Badge tone={row.actor_type === 'admin' ? 'warning' : 'neutral'}>{row.actor_type}</Badge>
            </div>
            <details className="mt-2">
              <summary className="cursor-pointer text-xs text-muted-foreground">before / after</summary>
              <pre className="mt-1 overflow-x-auto rounded-lg bg-muted p-2 text-[11px] leading-relaxed">
{JSON.stringify({ before: row.before_data, after: row.after_data }, null, 2)}
              </pre>
            </details>
          </li>
        ))}
        {rows.length === 0 ? <li className="py-8 text-center text-sm text-muted-foreground">No audit entries match.</li> : null}
      </ul>
    </div>
  );
}
