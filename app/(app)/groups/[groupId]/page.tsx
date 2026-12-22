import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowRight, Plus } from 'lucide-react';
import { requirePageProfile } from '@/lib/auth/guards';
import { getGroupWithMembers, listFriendships, listPlansForGroup, listSettlements, getProfileMap } from '@/lib/db/queries';
import { buildLedger } from '@/lib/db/ledger';
import { computeBalances } from '@/lib/domain/balances';
import { formatMinor } from '@/lib/domain/money';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Avatar, AvatarStack } from '@/components/ui/avatar';
import { Input, Select } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { BalanceAmount } from '@/components/ui/money';
import { EmptyState } from '@/components/ui/empty-state';
import { PageHeader, SummaryCard } from '@/components/domain/page-header';
import { DialogForm } from '@/components/domain/dialog-form';
import { InlineActionForm } from '@/components/domain/action-form';
import { SettleSheet } from '@/components/domain/settle-sheet';
import { createPlanAction } from '@/lib/actions/plans';
import {
  addGroupMemberAction,
  inviteToGroupAction,
  removeGroupMemberAction,
  setGroupRoleAction,
} from '@/lib/actions/groups';
import { formatDate } from '@/lib/utils';

export const dynamic = 'force-dynamic';

const TABS = [
  { key: 'plans', label: 'Plans' },
  { key: 'members', label: 'Members' },
  { key: 'balances', label: 'Balances' },
  { key: 'settings', label: 'Settings' },
] as const;

export default async function GroupPage({
  params,
  searchParams,
}: {
  params: { groupId: string };
  searchParams: { tab?: string; simplified?: string; archived?: string };
}) {
  const profile = await requirePageProfile(`/groups/${params.groupId}`);
  const data = await getGroupWithMembers(params.groupId);
  if (!data) notFound();
  const { group, members } = data;

  const me = members.find((m) => m.id === profile.id);
  if (!me || me.status !== 'active') notFound();

  const tab = (TABS.find((t) => t.key === searchParams.tab)?.key ?? 'plans') as (typeof TABS)[number]['key'];
  const simplified = searchParams.simplified !== '0';
  const includeArchived = searchParams.archived === '1';

  const [plans, ledger, groupSettlements, friendships] = await Promise.all([
    listPlansForGroup(group.id),
    buildLedger({ groupIds: [group.id] }),
    listSettlements({ groupId: group.id }),
    listFriendships(profile.id),
  ]);

  const balances = computeBalances(ledger, { kind: 'group', id: group.id }, { includeSettledArchived: includeArchived });
  const myNet = balances.nets.get(profile.id) ?? 0n;
  const currency = group.default_currency;
  const nameOf = (id: string) => members.find((m) => m.id === id)?.display_name ?? 'Someone';

  const transfers = simplified ? balances.simplified : balances.pairwise;
  const people = members.map((m) => ({ id: m.id, name: m.display_name }));
  const netsObject = Object.fromEntries([...balances.nets.entries()].map(([id, v]) => [id, v.toString()]));

  const settlePeople = [...new Set([...balances.members.map((m) => m.profileId), ...members.map((m) => m.id)])].map((id) => ({
    id,
    name: nameOf(id),
  }));

  const totalCreditors = new Set(transfers.map((t) => t.to)).size;
  const settleAllAmount = transfers.reduce((sum, t) => (t.to === transfers[0]?.to ? sum + t.amountMinor : sum), 0n);

  const friendOptions = friendships.filter((f) => f.status === 'accepted' && !members.some((m) => m.id === f.other.id));

  const settlementProfiles = await getProfileMap(groupSettlements.flatMap((s) => [s.from_profile_id, s.to_profile_id]));

  return (
    <div>
      <PageHeader
        title={
          <>
            <span aria-hidden="true" className="mr-2">{group.emoji ?? '🏝️'}</span>
            {group.name}
          </>
        }
        subtitle={
          <span className="flex flex-wrap items-center gap-2">
            <AvatarStack people={members.map((m) => ({ id: m.id, name: m.display_name, avatarUrl: m.avatar_url }))} max={5} />
            <span>
              {members.filter((m) => m.status === 'active').length} members · {plans.length} plans
            </span>
            {group.is_archived ? <Badge tone="warning">Archived</Badge> : null}
          </span>
        }
        actions={
          tab === 'plans' ? (
            <DialogForm
              trigger={
                <Button size="sm">
                  <Plus className="h-4 w-4" aria-hidden="true" /> New plan
                </Button>
              }
              title="Create a plan"
              description="A plan is one trip, one event or one month of shared costs."
              action={createPlanAction}
              submitLabel="Create plan"
            >
              <input type="hidden" name="groupId" value={group.id} />
              <div className="space-y-1">
                <Label htmlFor="plan-name">Name</Label>
                <Input id="plan-name" name="name" required maxLength={120} placeholder="Goa Dec 2026" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label htmlFor="plan-start">Start</Label>
                  <Input id="plan-start" name="startDate" type="date" />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="plan-end">End</Label>
                  <Input id="plan-end" name="endDate" type="date" />
                </div>
              </div>
              <fieldset className="space-y-2">
                <legend className="text-sm font-medium">Members from this group</legend>
                <ul className="max-h-48 space-y-1 overflow-y-auto rounded-lg border border-border p-2">
                  {members
                    .filter((m) => m.status === 'active')
                    .map((m) => (
                      <li key={m.id}>
                        <label className="flex min-h-[36px] items-center gap-2 text-sm">
                          <input type="checkbox" name="memberIds" value={m.id} className="h-4 w-4" defaultChecked />
                          {m.display_name}
                        </label>
                      </li>
                    ))}
                </ul>
              </fieldset>
            </DialogForm>
          ) : null
        }
      />

      <div className="mb-4 flex gap-1 overflow-x-auto rounded-lg bg-muted p-1">
        {TABS.map((t) => (
          <Link
            key={t.key}
            href={`/groups/${group.id}?tab=${t.key}`}
            aria-current={tab === t.key ? 'page' : undefined}
            className={`min-h-[36px] whitespace-nowrap rounded-md px-3 py-1.5 text-sm font-medium ${
              tab === t.key ? 'bg-background shadow-sm' : 'text-muted-foreground'
            }`}
          >
            {t.label}
          </Link>
        ))}
      </div>

      {tab === 'plans' ? (
        plans.length === 0 ? (
          <EmptyState title="No plans in this group yet" description="Create one to start tracking expenses." />
        ) : (
          <ul className="divide-y divide-border rounded-xl border border-border">
            {plans.map((plan) => {
              const planBalance = computeBalances(ledger, { kind: 'plan', id: plan.id });
              const mine = planBalance.nets.get(profile.id) ?? 0n;
              return (
                <li key={plan.id}>
                  <Link href={`/plans/${plan.id}`} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 hover:bg-muted/40">
                    <div className="min-w-0">
                      <p className="truncate font-medium">{plan.name}</p>
                      <p className="text-xs text-muted-foreground">
                        {formatDate(plan.start_date)} – {formatDate(plan.end_date)} · {formatMinor(planBalance.totalSpendMinor, plan.currency)} spent
                      </p>
                    </div>
                    <div className="flex items-center gap-3">
                      {plan.status !== 'active' ? <Badge tone={plan.status === 'archived' ? 'warning' : 'positive'}>{plan.status}</Badge> : null}
                      <BalanceAmount minor={mine} currency={plan.currency} />
                      <ArrowRight className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                    </div>
                  </Link>
                </li>
              );
            })}
          </ul>
        )
      ) : null}

      {tab === 'members' ? (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2">
            <DialogForm
              trigger={<Button size="sm" variant="outline">Add from friends</Button>}
              title="Add a friend to this group"
              action={addGroupMemberAction}
              submitLabel="Add member"
            >
              <input type="hidden" name="groupId" value={group.id} />
              <div className="space-y-1">
                <Label htmlFor="member-select">Friend</Label>
                <Select id="member-select" name="profileId" required>
                  {friendOptions.length === 0 ? <option value="">No friends left to add</option> : null}
                  {friendOptions.map((f) => (
                    <option key={f.other.id} value={f.other.id}>
                      {f.other.display_name}
                    </option>
                  ))}
                </Select>
              </div>
            </DialogForm>
            <DialogForm
              trigger={<Button size="sm" variant="outline">Invite by email</Button>}
              title="Invite someone by email"
              description="We create a placeholder for them and email an invite link."
              action={inviteToGroupAction}
              submitLabel="Send invite"
            >
              <input type="hidden" name="groupId" value={group.id} />
              <div className="space-y-1">
                <Label htmlFor="invite-email">Email</Label>
                <Input id="invite-email" name="email" type="email" required />
              </div>
            </DialogForm>
          </div>

          <ul className="divide-y divide-border rounded-xl border border-border">
            {members.map((member) => {
              const net = balances.nets.get(member.id) ?? 0n;
              return (
                <li key={member.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                  <div className="flex items-center gap-3">
                    <Avatar id={member.id} name={member.display_name} src={member.avatar_url} />
                    <div>
                      <p className="font-medium">
                        {member.display_name} {member.id === profile.id ? <span className="text-xs text-muted-foreground">(you)</span> : null}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {member.role} · {member.status}
                        {member.is_placeholder ? ' · not registered' : ''}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <BalanceAmount minor={net} currency={currency} />
                    {member.role === 'owner' && me.role === 'owner' && member.id !== profile.id ? (
                      <InlineActionForm action={setGroupRoleAction} fields={{ groupId: group.id, profileId: member.id, role: 'admin' }} label="Make admin" size="sm" />
                    ) : null}
                    {member.role === 'admin' && me.role === 'owner' ? (
                      <InlineActionForm action={setGroupRoleAction} fields={{ groupId: group.id, profileId: member.id, role: 'member' }} label="Make member" size="sm" />
                    ) : null}
                    {member.id !== profile.id && (me.role === 'owner' || me.role === 'admin') ? (
                      <InlineActionForm
                        action={removeGroupMemberAction}
                        fields={{ groupId: group.id, profileId: member.id }}
                        label="Remove"
                        variant="ghost"
                        size="sm"
                        confirm="Remove this member from the group?"
                      />
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}

      {tab === 'balances' ? (
        <div className="space-y-6">
          <div className="grid gap-3 sm:grid-cols-4">
            <SummaryCard label="Group spend" value={formatMinor(balances.totalSpendMinor, currency)} />
            <SummaryCard label="Plans counted" value={String(balances.planCount)} />
            <SummaryCard label="Members" value={String(members.filter((m) => m.status === 'active').length)} />
            <SummaryCard label="Your net" value={<BalanceAmount minor={myNet} currency={currency} />} />
          </div>

          <div className="flex flex-wrap items-center gap-2 text-sm">
            <Link href={`/groups/${group.id}?tab=balances&simplified=${simplified ? '0' : '1'}`} className="rounded-full border border-border px-3 py-1.5">
              Simplify debts: <span className="font-medium">{simplified ? 'on' : 'off'}</span>
            </Link>
            <Link href={`/groups/${group.id}?tab=balances&archived=${includeArchived ? '0' : '1'}&simplified=${simplified ? '1' : '0'}`} className="rounded-full border border-border px-3 py-1.5">
              Include settled/archived plans: <span className="font-medium">{includeArchived ? 'on' : 'off'}</span>
            </Link>
          </div>

          <section>
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-lg font-semibold">Who owes whom in this group</h2>
              <p className="text-sm text-muted-foreground">
                {transfers.length === 0
                  ? 'Everything is settled.'
                  : simplified
                    ? `${transfers.length} ${transfers.length === 1 ? 'payment settles' : 'payments settle'} everything across ${balances.planCount} ${balances.planCount === 1 ? 'plan' : 'plans'}`
                    : `${transfers.length} pairwise ${transfers.length === 1 ? 'debt' : 'debts'}`}
              </p>
            </div>

            {transfers.length === 0 ? (
              <EmptyState title="All square" description="No outstanding balances in this group." />
            ) : (
              <ul className="divide-y divide-border rounded-xl border border-border">
                {transfers.map((transfer, index) => (
                  <li key={`${transfer.from}-${transfer.to}-${index}`} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                    <p className="text-sm">
                      <span className="font-medium">{nameOf(transfer.from)}</span> pays{' '}
                      <span className="font-medium">{nameOf(transfer.to)}</span>{' '}
                      <span className="tabular font-semibold">{formatMinor(transfer.amountMinor, currency)}</span>
                    </p>
                    <SettleSheet
                      scope="group"
                      groupId={group.id}
                      currency={currency}
                      members={settlePeople}
                      meId={profile.id}
                      label={`${group.name} (group)`}
                      transfers={[{ from: transfer.from, to: transfer.to, amountMinor: transfer.amountMinor.toString() }]}
                      nets={netsObject}
                      trigger={<Button size="sm" variant="outline">Settle</Button>}
                    />
                  </li>
                ))}
              </ul>
            )}

            {totalCreditors === 1 && transfers.length > 1 ? (
              <div className="mt-3">
                <SettleSheet
                  scope="group"
                  groupId={group.id}
                  currency={currency}
                  members={settlePeople}
                  meId={profile.id}
                  label={`${group.name} (group)`}
                  transfers={[{ from: profile.id, to: transfers[0]?.to ?? '', amountMinor: settleAllAmount.toString() }]}
                  nets={netsObject}
                  trigger={<Button size="sm">Settle all</Button>}
                />
              </div>
            ) : null}
          </section>

          <section>
            <h2 className="mb-2 text-lg font-semibold">Per member</h2>
            <div className="overflow-x-auto rounded-xl border border-border">
              <table className="w-full text-sm">
                <thead className="bg-muted/60 text-xs uppercase tracking-wide text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2 text-left">Person</th>
                    <th className="px-3 py-2 text-right">Paid</th>
                    <th className="px-3 py-2 text-right">Share</th>
                    <th className="px-3 py-2 text-right">Settled</th>
                    <th className="px-3 py-2 text-right">Net for group</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {balances.members.map((row) => {
                    const contributions = balances.planContributions.get(row.profileId) ?? [];
                    return (
                      <tr key={row.profileId}>
                        <td className="px-3 py-2">
                          <p className="font-medium">
                            {nameOf(row.profileId)} {row.isRemoved ? <Badge tone="warning">Removed from group</Badge> : null}
                          </p>
                          {contributions.length > 0 ? (
                            <details className="mt-1">
                              <summary className="cursor-pointer text-xs text-muted-foreground">Per-plan breakdown</summary>
                              <ul className="mt-1 space-y-0.5 text-xs text-muted-foreground">
                                {contributions.map((c) => (
                                  <li key={c.planId}>
                                    <Link href={`/plans/${c.planId}`} className="hover:underline">
                                      {c.planName ?? 'Plan'}
                                    </Link>
                                    : {formatMinor(c.netMinor, currency)} {c.status !== 'active' ? `(${c.status})` : ''}
                                  </li>
                                ))}
                              </ul>
                            </details>
                          ) : null}
                        </td>
                        <td className="px-3 py-2 text-right tabular">{formatMinor(row.paidMinor, currency)}</td>
                        <td className="px-3 py-2 text-right tabular">{formatMinor(row.owedMinor, currency)}</td>
                        <td className="px-3 py-2 text-right tabular">
                          {formatMinor(row.settledOutMinor - row.settledInMinor, currency)}
                        </td>
                        <td className="px-3 py-2 text-right">
                          <BalanceAmount minor={row.netMinor} currency={currency} />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <p className="mt-2 text-xs text-muted-foreground">
              Group totals include group-scoped settlements and leave each plan&apos;s own balances untouched. Nets always add up to zero.
            </p>
          </section>

          <section>
            <h2 className="mb-2 text-lg font-semibold">Group-level settlements</h2>
            {groupSettlements.length === 0 ? (
              <p className="rounded-xl border border-dashed border-border px-4 py-6 text-center text-sm text-muted-foreground">
                No group-level settlements yet. Plan-level settlements appear on each plan.
              </p>
            ) : (
              <ul className="divide-y divide-border rounded-xl border border-border">
                {groupSettlements.map((settlement) => (
                  <li key={settlement.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
                    <span>
                      {settlementProfiles.get(settlement.from_profile_id)?.display_name ?? 'Someone'} →{' '}
                      {settlementProfiles.get(settlement.to_profile_id)?.display_name ?? 'Someone'} ·{' '}
                      <span className="tabular font-medium">{formatMinor(BigInt(settlement.amount_minor), currency)}</span> · {settlement.method}
                    </span>
                    <span className="text-xs text-muted-foreground">{formatDate(settlement.settled_at)}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      ) : null}

      {tab === 'settings' ? (
        <div className="space-y-4">
          <p className="text-sm text-muted-foreground">
            Rename, archive or delete this group from the{' '}
            <Link href={`/groups/${group.id}/settings`} className="text-primary hover:underline">
              group settings page
            </Link>
            .
          </p>
          <div className="rounded-xl border border-border p-4">
            <h2 className="font-semibold">Members</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              {members.filter((m) => m.status === 'active').length} active, {members.filter((m) => m.status === 'removed').length} removed.
            </p>
          </div>
        </div>
      ) : null}
    </div>
  );
}
