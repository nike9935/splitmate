import Link from 'next/link';
import { Plus, UserPlus, Users } from 'lucide-react';
import { requirePageProfile } from '@/lib/auth/guards';
import { loadGlobalLedger } from '@/lib/db/ledger';
import { computeBalances } from '@/lib/domain/balances';
import { formatMinor } from '@/lib/domain/money';
import { listGroupsForProfile, listPlanMembers, getProfileMap, recentActivity, getPlan } from '@/lib/db/queries';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { AvatarStack } from '@/components/ui/avatar';
import { BalanceAmount, Money } from '@/components/ui/money';
import { EmptyState } from '@/components/ui/empty-state';
import { PageHeader, SummaryCard } from '@/components/domain/page-header';
import { relativeTime } from '@/lib/utils';

export const metadata = { title: 'Dashboard · SplitMate' };
export const dynamic = 'force-dynamic';

export default async function DashboardPage({ searchParams }: { searchParams: { claimed?: string } }) {
  const profile = await requirePageProfile('/dashboard');
  const [ledger, groups, activity] = await Promise.all([
    loadGlobalLedger(profile.id),
    listGroupsForProfile(profile.id),
    recentActivity(profile.id, 12),
  ]);

  const global = computeBalances(ledger, { kind: 'global' });
  const me = global.nets.get(profile.id) ?? 0n;
  const owedToMe = global.members.reduce((sum, m) => (m.netMinor > 0n ? sum + m.netMinor : sum), 0n);
  const iOwe = global.members.reduce((sum, m) => (m.netMinor < 0n ? sum - m.netMinor : sum), 0n);

  // My position inside each group, from the group scope (§8.4.1).
  const groupPositions = new Map<string, bigint>();
  for (const entry of groups) {
    const result = computeBalances(ledger, { kind: 'group', id: entry.group.id });
    groupPositions.set(entry.group.id, result.nets.get(profile.id) ?? 0n);
  }

  const payerNames = await getProfileMap(global.members.map((m) => m.profileId));
  const nameOf = (id: string) => payerNames.get(id)?.display_name ?? 'Someone';

  const recentPlanIds = [...new Set(activity.map((a) => a.entity_id).filter((v): v is string => Boolean(v)))].slice(0, 6);
  const planNames = new Map<string, string>();
  for (const planId of recentPlanIds) {
    const plan = await getPlan(planId);
    if (plan) planNames.set(plan.id, plan.name);
  }

  const isEmpty = ledger.plans.length === 0;

  return (
    <div>
      <PageHeader
        title={`Hi, ${profile.display_name.split(' ')[0]}`}
        subtitle={
          searchParams.claimed === '1'
            ? 'We found history linked to your email and moved it into your account.'
            : 'Here is where everything stands right now.'
        }
        actions={
          <>
            <Button asChild size="sm">
              <Link href={groups[0] ? `/groups/${groups[0].group.id}` : '/groups'}>
                <Plus className="h-4 w-4" aria-hidden="true" /> Add expense
              </Link>
            </Button>
            <Button asChild variant="outline" size="sm">
              <Link href="/groups">
                <Users className="h-4 w-4" aria-hidden="true" /> Create group
              </Link>
            </Button>
            <Button asChild variant="outline" size="sm">
              <Link href="/friends">
                <UserPlus className="h-4 w-4" aria-hidden="true" /> Add friend
              </Link>
            </Button>
          </>
        }
      />

      <div className="grid gap-3 sm:grid-cols-3">
        <SummaryCard label="You are owed" value={formatMinor(owedToMe, profile.default_currency)} tone="positive" hint="Across every plan you are in" />
        <SummaryCard label="You owe" value={formatMinor(iOwe, profile.default_currency)} tone="negative" hint="Settle up whenever you like" />
        <SummaryCard label="Net" value={<BalanceAmount minor={me} currency={profile.default_currency} />} hint="Zero means everything is square" />
      </div>

      {isEmpty ? (
        <div className="mt-6">
          <EmptyState
            title="Nothing tracked yet"
            description="Add a friend, create a group, then add your first expense. Each step takes under a minute."
            action={
              <div className="flex flex-wrap justify-center gap-2">
                <Button asChild size="sm">
                  <Link href="/friends">Add a friend</Link>
                </Button>
                <Button asChild size="sm" variant="outline">
                  <Link href="/groups">Create a group</Link>
                </Button>
              </div>
            }
          />
        </div>
      ) : null}

      <section className="mt-8">
        <h2 className="mb-3 text-lg font-semibold">Your groups</h2>
        {groups.length === 0 ? (
          <EmptyState title="No groups yet" description="A group holds plans — a trip, an event, a month of shared rent." action={<Button asChild size="sm"><Link href="/groups">Create your first group</Link></Button>} />
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            {groups.map(({ group, memberCount, planCount, members }) => (
              <Link key={group.id} href={`/groups/${group.id}`} className="block rounded-xl border border-border bg-card p-4 hover:bg-muted/40">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate font-medium">
                      <span aria-hidden="true" className="mr-1.5">{group.emoji ?? '🏝️'}</span>
                      {group.name}
                    </p>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {memberCount} {memberCount === 1 ? 'member' : 'members'} · {planCount} {planCount === 1 ? 'plan' : 'plans'}
                    </p>
                  </div>
                  <AvatarStack people={members.map((m) => ({ id: m.id, name: m.display_name, avatarUrl: m.avatar_url }))} max={3} />
                </div>
                <div className="mt-3 flex items-center justify-between">
                  <span className="text-xs text-muted-foreground">Your position</span>
                  <BalanceAmount minor={groupPositions.get(group.id) ?? 0n} currency={group.default_currency} />
                </div>
              </Link>
            ))}
          </div>
        )}
      </section>

      <section className="mt-8">
        <h2 className="mb-3 text-lg font-semibold">Recent activity</h2>
        {activity.length === 0 ? (
          <p className="rounded-xl border border-dashed border-border px-4 py-8 text-center text-sm text-muted-foreground">
            Nothing yet. Expenses, settlements and edits show up here.
          </p>
        ) : (
          <Card>
            <CardContent className="divide-y divide-border p-0">
              {activity.map((row) => (
                <div key={row.id} className="flex items-start justify-between gap-3 px-4 py-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm">
                      <span className="font-medium">{nameOf(row.actor_id ?? '')}</span>{' '}
                      {describeAction(row.action)}
                      {row.entity_id && planNames.get(row.entity_id) ? (
                        <span className="text-muted-foreground"> in {planNames.get(row.entity_id)}</span>
                      ) : null}
                    </p>
                    <p className="mt-0.5 text-xs text-muted-foreground">{relativeTime(row.created_at)}</p>
                  </div>
                  <Badge tone={row.action.includes('delete') ? 'negative' : 'neutral'}>{row.action.split('.')[0]}</Badge>
                </div>
              ))}
            </CardContent>
          </Card>
        )}
      </section>
    </div>
  );
}

function describeAction(action: string): string {
  const map: Record<string, string> = {
    'expense.create': 'added an expense',
    'expense.update': 'edited an expense',
    'expense.delete': 'deleted an expense',
    'expense.restore': 'restored an expense',
    'settlement.create': 'recorded a settlement',
    'settlement.delete': 'removed a settlement',
    'plan.create': 'created a plan',
    'plan.update': 'updated a plan',
    'group.create': 'created a group',
    'group.update': 'updated a group',
    'group.member.add': 'added a member',
    'group.member.remove': 'removed a member',
    'friend.add': 'added a friend',
    'share.create': 'created a public link',
    'share.revoke': 'revoked a public link',
    'invite.accept': 'joined',
  };
  return map[action] ?? action.replace(/\./g, ' ');
}
