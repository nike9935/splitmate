import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requirePageProfile } from '@/lib/auth/guards';
import { getPlan, listPlanMembers, listSettlements } from '@/lib/db/queries';
import { buildLedger } from '@/lib/db/ledger';
import { computeBalances } from '@/lib/domain/balances';
import { formatMinor, toMinor } from '@/lib/domain/money';
import { Button } from '@/components/ui/button';
import { BalanceAmount } from '@/components/ui/money';
import { EmptyState } from '@/components/ui/empty-state';
import { PageHeader, SummaryCard } from '@/components/domain/page-header';
import { SettleSheet } from '@/components/domain/settle-sheet';
import { InlineActionForm } from '@/components/domain/action-form';
import { toggleSimplifyAction } from '@/lib/actions/plans';
import { deleteSettlementAction } from '@/lib/actions/settlements';
import { formatDate } from '@/lib/utils';

export const dynamic = 'force-dynamic';

export default async function PlanBalancesPage({ params }: { params: { planId: string } }) {
  const profile = await requirePageProfile(`/plans/${params.planId}/balances`);
  const plan = await getPlan(params.planId);
  if (!plan) notFound();

  const [members, ledger, settlements] = await Promise.all([
    listPlanMembers(plan.id),
    buildLedger({ planIds: [plan.id] }),
    listSettlements({ planId: plan.id }),
  ]);
  if (!members.some((m) => m.id === profile.id && m.status === 'active')) notFound();

  const balances = computeBalances(ledger, { kind: 'plan', id: plan.id });
  const nameOf = (id: string) => members.find((m) => m.id === id)?.display_name ?? 'Someone';
  const transfers = plan.simplify_debts ? balances.simplified : balances.pairwise;
  const netsObject = Object.fromEntries([...balances.nets.entries()].map(([id, v]) => [id, v.toString()]));
  const settlePeople = balances.members.map((m) => ({ id: m.profileId, name: nameOf(m.profileId) }));

  return (
    <div>
      <PageHeader
        title={`${plan.name} balances`}
        subtitle={<Link href={`/plans/${plan.id}`} className="text-primary hover:underline">Back to the plan</Link>}
      />

      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <SummaryCard label="Total spend" value={formatMinor(balances.totalSpendMinor, plan.currency)} />
        <SummaryCard label="Your net" value={<BalanceAmount minor={balances.nets.get(profile.id) ?? 0n} currency={plan.currency} />} />
        <SummaryCard label="Settlements" value={String(settlements.length)} />
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-border p-3">
        <div className="flex-1">
          <p className="text-sm font-medium">Simplify debts</p>
          <p className="text-xs text-muted-foreground">
            {plan.simplify_debts
              ? `Showing the fewest payments: ${balances.simplified.length}. Both views show the same net per person.`
              : `Showing every pairwise debt: ${balances.pairwise.length}.`}
          </p>
        </div>
        <InlineActionForm
          action={toggleSimplifyAction}
          fields={{ planId: plan.id, simplify: plan.simplify_debts ? 'false' : 'true' }}
          label={plan.simplify_debts ? 'Show all pairwise' : 'Simplify'}
          variant="outline"
        />
      </div>

      {transfers.length === 0 ? (
        <EmptyState title="All settled" description="Nobody owes anybody on this plan." />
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

      <div className="mt-6 overflow-x-auto rounded-xl border border-border">
        <table className="w-full text-sm">
          <thead className="bg-muted/60 text-xs uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className="px-3 py-2 text-left">Person</th>
              <th className="px-3 py-2 text-right">Paid</th>
              <th className="px-3 py-2 text-right">Owed</th>
              <th className="px-3 py-2 text-right">Settled out</th>
              <th className="px-3 py-2 text-right">Net</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {balances.members.map((row) => (
              <tr key={row.profileId}>
                <td className="px-3 py-2">{nameOf(row.profileId)}</td>
                <td className="px-3 py-2 text-right tabular">{formatMinor(row.paidMinor, plan.currency)}</td>
                <td className="px-3 py-2 text-right tabular">{formatMinor(row.owedMinor, plan.currency)}</td>
                <td className="px-3 py-2 text-right tabular">{formatMinor(row.settledOutMinor - row.settledInMinor, plan.currency)}</td>
                <td className="px-3 py-2 text-right">
                  <BalanceAmount minor={row.netMinor} currency={plan.currency} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <section className="mt-6">
        <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground">Settlement history</h2>
        {settlements.length === 0 ? (
          <p className="rounded-xl border border-dashed border-border px-4 py-6 text-center text-sm text-muted-foreground">
            No settlements recorded on this plan yet.
          </p>
        ) : (
          <ul className="divide-y divide-border rounded-xl border border-border text-sm">
            {settlements.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2">
                <span>
                  {nameOf(s.from_profile_id)} → {nameOf(s.to_profile_id)} ·{' '}
                  <span className="tabular font-medium">{formatMinor(toMinor(s.amount_minor), plan.currency)}</span> · {s.method}
                </span>
                <span className="flex items-center gap-3 text-xs text-muted-foreground">
                  {formatDate(s.settled_at)}
                  {s.recorded_by === profile.id ? (
                    <InlineActionForm
                      action={deleteSettlementAction}
                      fields={{ settlementId: s.id }}
                      label="Undo"
                      variant="ghost"
                      size="sm"
                      confirm="Remove this settlement? Balances go back to what they were."
                    />
                  ) : null}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
