import Link from 'next/link';
import { UserPlus } from 'lucide-react';
import { requirePageProfile } from '@/lib/auth/guards';
import { listFriendships, listPlaceholderFriends, getProfileMap } from '@/lib/db/queries';
import { loadGlobalLedger } from '@/lib/db/ledger';
import { computeBalances } from '@/lib/domain/balances';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Avatar } from '@/components/ui/avatar';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { EmptyState } from '@/components/ui/empty-state';
import { PageHeader } from '@/components/domain/page-header';
import { DialogForm } from '@/components/domain/dialog-form';
import { InlineActionForm } from '@/components/domain/action-form';
import { BalanceAmount } from '@/components/ui/money';
import { addFriendAction, invitePlaceholderAction, removeFriendAction, respondFriendRequestAction } from '@/lib/actions/friends';
import { formatDate } from '@/lib/utils';

export const metadata = { title: 'Friends · SplitMate' };
export const dynamic = 'force-dynamic';

const TABS = [
  { key: 'all', label: 'All' },
  { key: 'owed', label: 'Owed to you' },
  { key: 'owe', label: 'You owe' },
  { key: 'pending', label: 'Pending requests' },
  { key: 'placeholders', label: 'Not on SplitMate yet' },
] as const;

export default async function FriendsPage({ searchParams }: { searchParams: { tab?: string } }) {
  const profile = await requirePageProfile('/friends');
  const tab = (TABS.find((t) => t.key === searchParams.tab)?.key ?? 'all') as (typeof TABS)[number]['key'];

  const [friendships, placeholders, ledger] = await Promise.all([
    listFriendships(profile.id),
    listPlaceholderFriends(profile.id),
    loadGlobalLedger(profile.id),
  ]);

  const global = computeBalances(ledger, { kind: 'global' });
  const pairNet = (otherId: string): bigint => {
    const pair = global.pairwise.find(
      (p) => (p.from === profile.id && p.to === otherId) || (p.from === otherId && p.to === profile.id),
    );
    if (!pair) return 0n;
    return pair.from === otherId ? pair.amountMinor : -pair.amountMinor;
  };

  const accepted = friendships.filter((f) => f.status === 'accepted');
  const pending = friendships.filter((f) => f.status === 'pending' && f.direction === 'incoming');
  const outgoing = friendships.filter((f) => f.status === 'pending' && f.direction === 'outgoing');

  const withBalance = accepted
    .map((f) => ({ ...f, net: pairNet(f.other.id) }))
    .sort((a, b) => (a.other.display_name < b.other.display_name ? -1 : 1));

  const rows =
    tab === 'owed'
      ? withBalance.filter((f) => f.net > 0n)
      : tab === 'owe'
        ? withBalance.filter((f) => f.net < 0n)
        : tab === 'pending'
          ? []
          : tab === 'placeholders'
            ? []
            : withBalance;

  const friendIds = new Set(accepted.map((f) => f.other.id));

  return (
    <div>
      <PageHeader
        title="Friends"
        subtitle="Add anyone by name. They do not need an account to be in your expenses."
        actions={
          <DialogForm
            trigger={
              <Button size="sm">
                <UserPlus className="h-4 w-4" aria-hidden="true" /> Add friend
              </Button>
            }
            title="Add a friend"
            description="They don't need an account. You can add expenses with them right now; if they sign up with this email later, all their history links up automatically."
            action={addFriendAction}
            submitLabel="Add friend"
          >
            <div className="space-y-1">
              <Label htmlFor="friend-name">Name (required)</Label>
              <Input id="friend-name" name="name" required maxLength={80} placeholder="Kabir" />
            </div>
            <div className="space-y-1">
              <Label htmlFor="friend-email">Email (optional)</Label>
              <Input id="friend-email" name="email" type="email" placeholder="kabir@example.com" />
            </div>
            <div className="space-y-1">
              <Label htmlFor="friend-phone">Phone (optional)</Label>
              <Input id="friend-phone" name="phone" inputMode="tel" placeholder="+91 98765 43210" />
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" name="sendInvite" className="h-4 w-4" /> Add friend &amp; send invite
            </label>
          </DialogForm>
        }
      />

      <div className="mb-4 flex gap-1 overflow-x-auto rounded-lg bg-muted p-1">
        {TABS.map((t) => (
          <Link
            key={t.key}
            href={`/friends?tab=${t.key}`}
            aria-current={tab === t.key ? 'page' : undefined}
            className={`min-h-[36px] whitespace-nowrap rounded-md px-3 py-1.5 text-sm font-medium ${
              tab === t.key ? 'bg-background shadow-sm' : 'text-muted-foreground'
            }`}
          >
            {t.label}
            {t.key === 'pending' && pending.length > 0 ? <span className="ml-1 text-xs">({pending.length})</span> : null}
          </Link>
        ))}
      </div>

      {tab === 'pending' ? (
        pending.length === 0 ? (
          <EmptyState title="No pending requests" description="Friend requests you receive show up here." />
        ) : (
          <ul className="divide-y divide-border rounded-xl border border-border">
            {pending.map((f) => (
              <li key={f.friendshipId} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                <div className="flex items-center gap-3">
                  <Avatar id={f.other.id} name={f.other.display_name} src={f.other.avatar_url} />
                  <div>
                    <p className="font-medium">{f.other.display_name}</p>
                    <p className="text-xs text-muted-foreground">{f.other.email ?? 'no email'}</p>
                  </div>
                </div>
                <div className="flex gap-2">
                  <InlineActionForm action={respondFriendRequestAction} fields={{ friendshipId: f.friendshipId, decision: 'accept' }} label="Accept" variant="default" size="sm" />
                  <InlineActionForm action={respondFriendRequestAction} fields={{ friendshipId: f.friendshipId, decision: 'decline' }} label="Decline" variant="outline" size="sm" />
                </div>
              </li>
            ))}
          </ul>
        )
      ) : tab === 'placeholders' ? (
        placeholders.length === 0 ? (
          <EmptyState title="No placeholder people" description="People you add by name who have not signed up appear here." />
        ) : (
          <ul className="divide-y divide-border rounded-xl border border-border">
            {placeholders.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                <div className="flex items-center gap-3">
                  <Avatar id={p.id} name={p.display_name} src={p.avatar_url} />
                  <div>
                    <p className="font-medium">{p.display_name}</p>
                    <p className="text-xs text-muted-foreground">{p.email ?? 'Not registered · no email'}</p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Badge tone={p.email ? 'warning' : 'neutral'}>{p.email ? 'Invite available' : 'Not invited'}</Badge>
                  {p.email ? (
                    <InlineActionForm action={invitePlaceholderAction} fields={{ profileId: p.id }} label="Invite" variant="outline" size="sm" />
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        )
      ) : rows.length === 0 ? (
        <EmptyState
          title="No friends here yet"
          description="Add someone by name — no account needed — and start splitting."
        />
      ) : (
        <ul className="divide-y divide-border rounded-xl border border-border">
          {rows.map((f) => (
            <li key={f.friendshipId} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
              <div className="flex min-w-0 items-center gap-3">
                <Avatar id={f.other.id} name={f.other.display_name} src={f.other.avatar_url} />
                <div className="min-w-0">
                  <p className="truncate font-medium">{f.other.display_name}</p>
                  <p className="truncate text-xs text-muted-foreground">
                    {f.other.is_placeholder ? (f.other.email ? `${f.other.email} · not registered` : 'Not registered · no email') : f.other.email ?? '—'}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-3">
                <BalanceAmount minor={f.net} currency={profile.default_currency} />
                <InlineActionForm
                  action={removeFriendAction}
                  fields={{ friendshipId: f.friendshipId }}
                  label="Remove"
                  variant="ghost"
                  size="sm"
                  confirm="Remove this friend? You can add them again later."
                />
              </div>
            </li>
          ))}
        </ul>
      )}

      {outgoing.length > 0 ? (
        <section className="mt-8">
          <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground">Requests you sent</h2>
          <ul className="divide-y divide-border rounded-xl border border-border">
            {outgoing.map((f) => (
              <li key={f.friendshipId} className="flex items-center justify-between gap-3 px-4 py-3">
                <div className="flex items-center gap-3">
                  <Avatar id={f.other.id} name={f.other.display_name} src={f.other.avatar_url} />
                  <p className="text-sm">{f.other.display_name}</p>
                </div>
                <Badge tone="warning">Pending</Badge>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {friendIds.size === 0 ? null : (
        <p className="mt-6 text-xs text-muted-foreground">
          Balances above are the pairwise totals from every plan you share. Removing a friend with an unsettled balance is blocked — settle up first.
        </p>
      )}
      <p className="mt-2 text-xs text-muted-foreground">Member since {formatDate(profile.created_at)}</p>
    </div>
  );
}
