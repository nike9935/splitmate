import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Plus, Share2 } from 'lucide-react';
import { requirePageProfile } from '@/lib/auth/guards';
import { getPlan, listPlanMembers, listPlanExpenses, getProfileMap, getGroupWithMembers, listSettlements } from '@/lib/db/queries';
import { buildLedger } from '@/lib/db/ledger';
import { computeBalances } from '@/lib/domain/balances';
import { formatMinor, toMinor } from '@/lib/domain/money';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Avatar, AvatarStack } from '@/components/ui/avatar';
import { BalanceAmount } from '@/components/ui/money';
import { EmptyState } from '@/components/ui/empty-state';
import { PageHeader, SummaryCard } from '@/components/domain/page-header';
import { SettleSheet } from '@/components/domain/settle-sheet';
import { InlineActionForm } from '@/components/domain/action-form';
import { softDeleteExpenseAction } from '@/lib/actions/expenses';
import { formatDate } from '@/lib/utils';

export const dynamic = 'force-dynamic';

const CATEGORY_ICONS: Record<string, string> = {
  food: '🍜',
  travel: '🚕',
  stay: '🏨',
  shopping: '🛍️',
  utilities: '💡',
  entertainment: '🎟️',
  health: '💊',
  other: '📦',
};

const TABS = [
  { key: 'expenses', label: 'Expenses' },
  { key: 'balances', label: 'Balances' },
  { key: 'members', label: 'Members' },
  { key: 'settings', label: 'Settings' },
] as const;

export default async function PlanPage({
  params,
  searchParams,
}: {
  params: { planId: string };
  searchParams: { tab?: string; category?: string };
}) {
  const profile = await requirePageProfile(`/plans/${params.planId}`);
  const plan = await getPlan(params.planId);
  if (!plan) notFound();

  const tab = (TABS.find((t) => t.key === searchParams.tab)?.key ?? 'expenses') as (typeof TABS)[number]['key'];
  const [members, expenses, ledger, settlements] = await Promise.all([
    listPlanMembers(plan.id),
    listPlanExpenses(plan.id),
    buildLedger({ planIds: [plan.id] }),
    listSettlements({ planId: plan.id }),
  ]);

  const isMember = members.some((m) => m.id === profile.id && m.status === 'active');
  if (!isMember) notFound();

  const group = plan.group_id ? await getGroupWithMembers(plan.group_id) : null;
  const balances = computeBalances(ledger, { kind: 'plan', id: plan.id });
  const myNet = balances.nets.get(profile.id) ?? 0n;
  const nameOf = (id: string) => members.find((m) => m.id === id)?.display_name ?? 'Someone';
  const profiles = await getProfileMap([...new Set(expenses.map((e) => e.paid_by))]);

  const filtered = searchParams.category ? expenses.filter((e) => e.category === searchParams.category) : expenses;
  const byDate = new Map<string, typeof filtered>();
  for (const expense of filtered) {
    const list = byDate.get(expense.expense_date) ?? [];
    list.push(expense);
    byDate.set(expense.expense_date, list);
  }

  const transfers = plan.simplify_debts ? balances.simplified : balances.pairwise;
  const netsObject = Object.fromEntries([...balances.nets.entries()].map(([id, v]) => [id, v.toString()]));
  const settlePeople = balances.members.map((m) => ({ id: m.profileId, name: nameOf(m.profileId) }));

  return (
    <div>
      <PageHeader
        title={plan.name}
        subtitle={
          <span className="flex flex-wrap items-center gap-2">
            <AvatarStack people={members.map((m) => ({ id: m.id, name: m.display_name, avatarUrl: m.avatar_url }))} max={5} />
            <span>
              {formatDate(plan.start_date)} – {formatDate(plan.end_date)} · {formatMinor(balances.totalSpendMinor, plan.currency)} spent
            </span>
            {plan.status !== 'active' ? <Badge tone={plan.status === 'archived' ? 'warning' : 'positive'}>{plan.status}</Badge> : null}
            {group ? (
              <Link href={`/groups/${group.group.id}`} className="text-primary hover:underline">
                {group.group.emoji} {group.group.name}
              </Link>
            ) : null}
          </span>
        }
        actions={
          <>
            <Button asChild size="sm">
              <Link href={`/plans/${plan.id}/expenses/new`}>
                <Plus className="h-4 w-4" aria-hidden="true" /> Add expense
              </Link>
            </Button>
            <Button asChild variant="outline" size="sm">
              <Link href={`/plans/${plan.id}/settings#share`}>
                <Share2 className="h-4 w-4" aria-hidden="true" /> Share
              </Link>
            </Button>
          </>
        }
      />

      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <SummaryCard label="Total spend" value={formatMinor(balances.totalSpendMinor, plan.currency)} />
        <SummaryCard label="Your position" value={<BalanceAmount minor={myNet} currency={plan.currency} />} />
        <SummaryCard label="Expenses" value={String(expenses.length)} hint={`${members.filter((m) => m.status === 'active').length} active members`} />
      </div>

      <div className="mb-4 flex gap-1 overflow-x-auto rounded-lg bg-muted p-1">
        {TABS.map((t) => (
          <Link
            key={t.key}
            href={`/plans/${plan.id}?tab=${t.key}`}
            aria-current={tab === t.key ? 'page' : undefined}
            className={`min-h-[36px] whitespace-nowrap rounded-md px-3 py-1.5 text-sm font-medium ${
              tab === t.key ? 'bg-background shadow-sm' : 'text-muted-foreground'
            }`}
          >
            {t.label}
          </Link>
        ))}
      </div>

      {tab === 'expenses' ? (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2 text-xs">
            <Link href={`/plans/${plan.id}`} className={`rounded-full border px-3 py-1.5 ${!searchParams.category ? 'border-primary text-primary' : 'border-border'}`}>
              All
            </Link>
            {Object.entries(CATEGORY_ICONS).map(([key, icon]) => (
              <Link
                key={key}
                href={`/plans/${plan.id}?category=${key}`}
                className={`rounded-full border px-3 py-1.5 ${searchParams.category === key ? 'border-primary text-primary' : 'border-border'}`}
              >
                <span aria-hidden="true">{icon}</span> {key}
              </Link>
            ))}
          </div>

          {filtered.length === 0 ? (
            <EmptyState
              title="No expenses yet"
              description="Add the first one — it takes about twenty seconds."
              action={
                <Button asChild size="sm">
                  <Link href={`/plans/${plan.id}/expenses/new`}>Add expense</Link>
                </Button>
              }
            />
          ) : (
            <div className="space-y-6">
              {[...byDate.entries()].map(([date, list]) => (
                <section key={date}>
                  <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{formatDate(date)}</h2>
                  <ul className="divide-y divide-border rounded-xl border border-border">
                    {list.map((expense) => {
                      const mine = expense.expense_participants.find((p) => p.profile_id === profile.id);
                      const shareMinor = mine ? toMinor(mine.share_amount_minor) : 0n;
                      const iPaid = expense.paid_by === profile.id;
                      const delta = iPaid ? toMinor(expense.amount_minor) - shareMinor : -shareMinor;
                      return (
                        <li key={expense.id} className="px-4 py-3">
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="truncate font-medium">
                                <span aria-hidden="true" className="mr-1.5">{CATEGORY_ICONS[expense.category] ?? '📦'}</span>
                                {expense.description}
                              </p>
                              <p className="text-xs text-muted-foreground">
                                Paid by {profiles.get(expense.paid_by)?.display_name ?? nameOf(expense.paid_by)} ·{' '}
                                {expense.split_type} split · {expense.expense_participants.length} people
                              </p>
                            </div>
                            <div className="text-right">
                              <p className="tabular font-semibold">{formatMinor(toMinor(expense.amount_minor), plan.currency)}</p>
                              <p className="text-xs text-muted-foreground">
                                {!mine ? 'not involved' : delta > 0n ? `you lent ${formatMinor(delta, plan.currency)}` : delta < 0n ? `you borrowed ${formatMinor(-delta, plan.currency)}` : 'settled'}
                              </p>
                            </div>
                          </div>
                          <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                            <Link href={`/plans/${plan.id}/expenses/${expense.id}/edit`} className="text-primary hover:underline">
                              Edit
                            </Link>
                            <Link href={`/plans/${plan.id}/expenses/new?from=${expense.id}`} className="text-primary hover:underline">
                              Duplicate
                            </Link>
                            <InlineActionForm
                              action={softDeleteExpenseAction}
                              fields={{ expenseId: expense.id }}
                              label="Delete"
                              variant="ghost"
                              size="sm"
                              confirm="Delete this expense? Balances update immediately."
                            />
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              ))}
            </div>
          )}
        </div>
      ) : null}

      {tab === 'balances' ? (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href={`/plans/${plan.id}?tab=balances`}
              className="rounded-full border border-border px-3 py-1.5 text-sm"
            >
              Simplify debts: <span className="font-medium">{plan.simplify_debts ? 'on' : 'off'}</span>
            </Link>
            <Link href={`/plans/${plan.id}/balances`} className="text-sm text-primary hover:underline">
              Full balances view →
            </Link>
          </div>

          {transfers.length === 0 ? (
            <EmptyState title="All settled" description="No outstanding balances on this plan." />
          ) : (
            <ul className="divide-y divide-border rounded-xl border border-border">
              {transfers.map((transfer, index) => (
                <li key={index} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                  <p className="text-sm">
                    <span className="font-medium">{nameOf(transfer.from)}</span> pays{' '}
                    <span className="font-medium">{nameOf(transfer.to)}</span>{' '}
                    <span className="tabular font-semibold">{formatMinor(transfer.amountMinor, plan.currency)}</span>
                  </p>
                  <SettleSheet
                    scope="plan"
                    planId={plan.id}
                    currency={plan.currency}
                    members={settlePeople}
                    meId={profile.id}
                    label={`${plan.name} (plan)`}
                    transfers={[{ from: transfer.from, to: transfer.to, amountMinor: transfer.amountMinor.toString() }]}
                    nets={netsObject}
                    trigger={<Button size="sm" variant="outline">Settle</Button>}
                  />
                </li>
              ))}
            </ul>
          )}

          <div className="overflow-x-auto rounded-xl border border-border">
            <table className="w-full text-sm">
              <thead className="bg-muted/60 text-xs uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th className="px-3 py-2 text-left">Person</th>
                  <th className="px-3 py-2 text-right">Paid</th>
                  <th className="px-3 py-2 text-right">Owed</th>
                  <th className="px-3 py-2 text-right">Net</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {balances.members.map((row) => (
                  <tr key={row.profileId}>
                    <td className="px-3 py-2">{nameOf(row.profileId)}</td>
                    <td className="px-3 py-2 text-right tabular">{formatMinor(row.paidMinor, plan.currency)}</td>
                    <td className="px-3 py-2 text-right tabular">{formatMinor(row.owedMinor, plan.currency)}</td>
                    <td className="px-3 py-2 text-right">
                      <BalanceAmount minor={row.netMinor} currency={plan.currency} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {settlements.length > 0 ? (
            <section>
              <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground">Settlements on this plan</h2>
              <ul className="divide-y divide-border rounded-xl border border-border text-sm">
                {settlements.map((s) => (
                  <li key={s.id} className="flex items-center justify-between gap-2 px-4 py-2">
                    <span>
                      {nameOf(s.from_profile_id)} → {nameOf(s.to_profile_id)} · {formatMinor(toMinor(s.amount_minor), plan.currency)} · {s.method}
                    </span>
                    <span className="text-xs text-muted-foreground">{formatDate(s.settled_at)}</span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </div>
      ) : null}

      {tab === 'members' ? (
        <ul className="divide-y divide-border rounded-xl border border-border">
          {members.map((member) => (
            <li key={member.id} className="flex items-center justify-between gap-3 px-4 py-3">
              <div className="flex items-center gap-3">
                <Avatar id={member.id} name={member.display_name} src={member.avatar_url} />
                <div>
                  <p className="font-medium">
                    {member.display_name} {member.id === profile.id ? <span className="text-xs text-muted-foreground">(you)</span> : null}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {member.role} · {member.status}
                  </p>
                </div>
              </div>
              <BalanceAmount minor={balances.nets.get(member.id) ?? 0n} currency={plan.currency} />
            </li>
          ))}
        </ul>
      ) : null}

      {tab === 'settings' ? (
        <div className="space-y-3">
          <p className="text-sm text-muted-foreground">
            Rename, change dates, archive, mark settled or delete this plan from the{' '}
            <Link href={`/plans/${plan.id}/settings`} className="text-primary hover:underline">
              plan settings page
            </Link>
            . The public share link lives there too.
          </p>
        </div>
      ) : null}
    </div>
  );
}
