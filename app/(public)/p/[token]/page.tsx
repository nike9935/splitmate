import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { headers } from 'next/headers';
import { loadPublicPlan, registerView } from '@/lib/share/public-plan';
import { formatMinor } from '@/lib/domain/money';
import { rateLimit, clientIp } from '@/lib/rate-limit';
import { Avatar } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { formatDate } from '@/lib/utils';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  robots: { index: false, follow: false },
  title: 'Shared plan · SplitMate',
};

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

export default async function PublicPlanPage({ params }: { params: { token: string } }) {
  const limit = rateLimit(`share-page:${clientIp(headers())}`, 60);
  if (!limit.ok) {
    return (
      <main className="mx-auto max-w-lg px-4 py-20 text-center">
        <h1 className="text-xl font-semibold">Too many requests</h1>
        <p className="mt-2 text-sm text-muted-foreground">Try again in {limit.retryAfterSeconds} seconds.</p>
      </main>
    );
  }

  const view = await loadPublicPlan(params.token).catch(() => null);
  if (!view) notFound();

  void registerView(params.token);

  const currency = view.currency;
  const transfers = view.simplifyDebts ? view.transfers : view.pairwise;

  return (
    <main className="mx-auto max-w-3xl px-4 py-10">
      <div className="mb-6 flex items-center justify-between">
        <span className="flex items-center gap-2 font-semibold">
          <span aria-hidden="true" className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-primary text-primary-foreground">₹</span>
          SplitMate
        </span>
        <Badge tone="neutral">Read-only · no login needed</Badge>
      </div>

      <h1 className="text-2xl font-semibold tracking-tight">{view.planName}</h1>
      <p className="mt-1 text-sm text-muted-foreground">
        {view.groupName ? `${view.groupName} · ` : ''}
        {formatDate(view.startDate)} – {formatDate(view.endDate)} · {view.memberNames.length} members
      </p>

      <div className="mt-4 grid gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-border p-4">
          <p className="text-xs uppercase tracking-wide text-muted-foreground">Total spend</p>
          <p className="mt-1 text-xl font-semibold tabular">{formatMinor(BigInt(view.totalSpendMinor), currency)}</p>
        </div>
        <div className="rounded-xl border border-border p-4">
          <p className="text-xs uppercase tracking-wide text-muted-foreground">Expenses</p>
          <p className="mt-1 text-xl font-semibold tabular">{view.expenses.length}</p>
        </div>
        <div className="rounded-xl border border-border p-4">
          <p className="text-xs uppercase tracking-wide text-muted-foreground">Members</p>
          <div className="mt-2 flex -space-x-2">
            {view.members.slice(0, 6).map((m) => (
              <span key={m.name} className="rounded-full ring-2 ring-background">
                <Avatar id={m.name} name={m.name} src={m.avatarUrl} size="sm" />
              </span>
            ))}
          </div>
        </div>
      </div>

      <section className="mt-8">
        <h2 className="mb-2 text-lg font-semibold">Expenses</h2>
        {view.expenses.length === 0 ? (
          <p className="rounded-xl border border-dashed border-border px-4 py-8 text-center text-sm text-muted-foreground">No expenses yet.</p>
        ) : (
          <ul className="divide-y divide-border rounded-xl border border-border">
            {view.expenses.map((expense, index) => (
              <li key={index} className="px-4 py-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="font-medium">
                      <span aria-hidden="true" className="mr-1.5">{CATEGORY_ICONS[expense.category] ?? '📦'}</span>
                      {expense.description}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {formatDate(expense.date)} · paid by {expense.paidByName}
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {expense.shares.map((s) => `${s.name} ${formatMinor(BigInt(s.amountMinor), currency)}`).join(' · ')}
                    </p>
                  </div>
                  <p className="tabular font-semibold">{formatMinor(BigInt(expense.amountMinor), currency)}</p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="mt-8">
        <h2 className="mb-2 text-lg font-semibold">{view.simplifyDebts ? 'Fewest payments to settle' : 'Who owes whom'}</h2>
        {transfers.length === 0 ? (
          <p className="rounded-xl border border-dashed border-border px-4 py-8 text-center text-sm text-muted-foreground">Everything is settled.</p>
        ) : (
          <ul className="divide-y divide-border rounded-xl border border-border">
            {transfers.map((transfer, index) => (
              <li key={index} className="flex items-center justify-between gap-2 px-4 py-2 text-sm">
                <span>
                  {transfer.fromName} pays {transfer.toName}
                </span>
                <span className="tabular font-medium">{formatMinor(BigInt(transfer.amountMinor), currency)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <footer className="mt-10 rounded-xl bg-muted px-4 py-3 text-sm text-muted-foreground">
        Want to add an expense? Ask {view.ownerName} for an invite, or log in if you&apos;re already a member.
      </footer>
    </main>
  );
}
