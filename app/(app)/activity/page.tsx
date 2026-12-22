import Link from 'next/link';
import { requirePageProfile } from '@/lib/auth/guards';
import { recentActivity, getProfileMap } from '@/lib/db/queries';
import { Badge } from '@/components/ui/badge';
import { PageHeader } from '@/components/domain/page-header';
import { EmptyState } from '@/components/ui/empty-state';
import { formatDateTime } from '@/lib/utils';

export const metadata = { title: 'Activity · SplitMate' };
export const dynamic = 'force-dynamic';

export default async function ActivityPage({ searchParams }: { searchParams: { type?: string } }) {
  const profile = await requirePageProfile('/activity');
  const rows = await recentActivity(profile.id, 100);
  const filtered = searchParams.type ? rows.filter((r) => r.action.startsWith(searchParams.type as string)) : rows;
  const people = await getProfileMap(rows.map((r) => r.actor_id).filter((v): v is string => Boolean(v)));

  const types = ['expense', 'settlement', 'plan', 'group', 'friend', 'share'];

  return (
    <div>
      <PageHeader title="Activity" subtitle="Everything that changed in your groups and plans, newest first." />

      <div className="mb-4 flex flex-wrap gap-2 text-xs">
        <Link href="/activity" className={`rounded-full border px-3 py-1.5 ${!searchParams.type ? 'border-primary text-primary' : 'border-border'}`}>
          All
        </Link>
        {types.map((type) => (
          <Link
            key={type}
            href={`/activity?type=${type}`}
            className={`rounded-full border px-3 py-1.5 ${searchParams.type === type ? 'border-primary text-primary' : 'border-border'}`}
          >
            {type}
          </Link>
        ))}
      </div>

      {filtered.length === 0 ? (
        <EmptyState title="Nothing here yet" description="Add an expense or settle up and it will appear in this feed." />
      ) : (
        <ul className="divide-y divide-border rounded-xl border border-border">
          {filtered.map((row) => (
            <li key={row.id} className="flex flex-wrap items-start justify-between gap-2 px-4 py-3">
              <div className="min-w-0">
                <p className="text-sm">
                  <span className="font-medium">{people.get(row.actor_id ?? '')?.display_name ?? 'Someone'}</span>{' '}
                  <span className="text-muted-foreground">{row.action.replace(/[._]/g, ' ')}</span>
                  {row.entity_type ? <span className="text-muted-foreground"> · {row.entity_type}</span> : null}
                </p>
                <p className="mt-0.5 text-xs text-muted-foreground">{formatDateTime(row.created_at)}</p>
              </div>
              <Badge tone={row.action.includes('delete') ? 'negative' : 'neutral'}>{row.actor_type}</Badge>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
