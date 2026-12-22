import Link from 'next/link';
import { Plus } from 'lucide-react';
import { requirePageProfile } from '@/lib/auth/guards';
import { listFriendships, listGroupsForProfile } from '@/lib/db/queries';
import { loadGlobalLedger } from '@/lib/db/ledger';
import { computeBalances } from '@/lib/domain/balances';
import { Button } from '@/components/ui/button';
import { Input, Select, Textarea } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { AvatarStack } from '@/components/ui/avatar';
import { BalanceAmount } from '@/components/ui/money';
import { EmptyState } from '@/components/ui/empty-state';
import { PageHeader } from '@/components/domain/page-header';
import { DialogForm } from '@/components/domain/dialog-form';
import { createGroupAction } from '@/lib/actions/groups';

export const metadata = { title: 'Groups · SplitMate' };
export const dynamic = 'force-dynamic';

const EMOJIS = ['🏝️', '🏔️', '🏠', '🎉', '🚗', '🍜', '🎓', '💼'];

export default async function GroupsPage() {
  const profile = await requirePageProfile('/groups');
  const [groups, friendships, ledger] = await Promise.all([
    listGroupsForProfile(profile.id),
    listFriendships(profile.id),
    loadGlobalLedger(profile.id),
  ]);

  const accepted = friendships.filter((f) => f.status === 'accepted');

  return (
    <div>
      <PageHeader
        title="Groups"
        subtitle="A group holds plans — a trip, an event, a month of shared rent."
        actions={
          <DialogForm
            trigger={
              <Button size="sm">
                <Plus className="h-4 w-4" aria-hidden="true" /> New group
              </Button>
            }
            title="Create a group"
            description="Pick the friends who share this part of your life."
            action={createGroupAction}
            submitLabel="Create group"
          >
            <div className="space-y-1">
              <Label htmlFor="group-name">Name</Label>
              <Input id="group-name" name="name" required maxLength={100} placeholder="Goa Trip" />
            </div>
            <div className="space-y-1">
              <Label htmlFor="group-emoji">Emoji</Label>
              <Select id="group-emoji" name="emoji" defaultValue="🏝️">
                {EMOJIS.map((emoji) => (
                  <option key={emoji} value={emoji}>
                    {emoji}
                  </option>
                ))}
              </Select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="group-currency">Currency</Label>
              <Select id="group-currency" name="currency" defaultValue={profile.default_currency}>
                {['INR', 'USD', 'EUR', 'GBP', 'AED', 'SGD'].map((code) => (
                  <option key={code} value={code}>
                    {code}
                  </option>
                ))}
              </Select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="group-description">Description (optional)</Label>
              <Textarea id="group-description" name="description" rows={2} maxLength={500} />
            </div>
            <fieldset className="space-y-2">
              <legend className="text-sm font-medium">Members from your friends</legend>
              {accepted.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  No friends yet — you can create the group now and add people later.
                </p>
              ) : (
                <ul className="max-h-48 space-y-1 overflow-y-auto rounded-lg border border-border p-2">
                  {accepted.map((f) => (
                    <li key={f.other.id}>
                      <label className="flex min-h-[36px] items-center gap-2 text-sm">
                        <input type="checkbox" name="memberIds" value={f.other.id} className="h-4 w-4" />
                        {f.other.display_name}
                        {f.other.is_placeholder ? <span className="text-xs text-muted-foreground">(not registered)</span> : null}
                      </label>
                    </li>
                  ))}
                </ul>
              )}
            </fieldset>
          </DialogForm>
        }
      />

      {groups.length === 0 ? (
        <EmptyState
          title="No groups yet"
          description="Create a group for your next trip, your flat, or that wedding everyone is chipping in for."
        />
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {groups.map(({ group, memberCount, planCount, members, role }) => {
            const result = computeBalances(ledger, { kind: 'group', id: group.id });
            const mine = result.nets.get(profile.id) ?? 0n;
            return (
              <Link key={group.id} href={`/groups/${group.id}`} className="rounded-xl border border-border bg-card p-4 hover:bg-muted/40">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate font-medium">
                      <span aria-hidden="true" className="mr-1.5">{group.emoji ?? '🏝️'}</span>
                      {group.name}
                    </p>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {memberCount} members · {planCount} plans · you are {role}
                    </p>
                  </div>
                  <AvatarStack people={members.map((m) => ({ id: m.id, name: m.display_name, avatarUrl: m.avatar_url }))} max={3} />
                </div>
                <div className="mt-3 flex items-center justify-between">
                  <span className="text-xs text-muted-foreground">Your position in this group</span>
                  <BalanceAmount minor={mine} currency={group.default_currency} />
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
