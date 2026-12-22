import { requirePageProfile } from '@/lib/auth/guards';
import { loadGlobalLedger } from '@/lib/db/ledger';
import { computeBalances } from '@/lib/domain/balances';
import { formatMinor } from '@/lib/domain/money';
import { unreadNotifications } from '@/lib/db/queries';
import { Input, Select } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Avatar } from '@/components/ui/avatar';
import { PageHeader } from '@/components/domain/page-header';
import { ActionForm } from '@/components/domain/action-form';
import { deleteAccountAction, logoutAction, updateProfileAction } from '@/lib/actions/auth';
import { Button } from '@/components/ui/button';

export const metadata = { title: 'Account · SplitMate' };
export const dynamic = 'force-dynamic';

export default async function AccountPage() {
  const profile = await requirePageProfile('/account');
  const [ledger, unread] = await Promise.all([loadGlobalLedger(profile.id), unreadNotifications(profile.id)]);
  const global = computeBalances(ledger, { kind: 'global' });
  const myNet = global.nets.get(profile.id) ?? 0n;
  const unsettled = global.members.filter((m) => m.netMinor !== 0n).length;

  return (
    <div>
      <PageHeader title="Account" subtitle="Your name, currency and sign-in." />

      <div className="max-w-xl space-y-4">
        <section className="rounded-xl border border-border p-4">
          <div className="mb-4 flex items-center gap-3">
            <Avatar id={profile.id} name={profile.display_name} src={profile.avatar_url} size="lg" />
            <div>
              <p className="font-medium">{profile.display_name}</p>
              <p className="text-xs text-muted-foreground">{profile.email ?? 'no email on file'}</p>
            </div>
          </div>
          <ActionForm action={updateProfileAction} submitLabel="Save profile" size="sm">
            <div className="space-y-1">
              <Label htmlFor="displayName">Display name</Label>
              <Input id="displayName" name="displayName" defaultValue={profile.display_name} required maxLength={80} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="email">Email (read-only)</Label>
              <Input id="email" value={profile.email ?? ''} readOnly disabled />
            </div>
            <div className="space-y-1">
              <Label htmlFor="defaultCurrency">Default currency</Label>
              <Select id="defaultCurrency" name="defaultCurrency" defaultValue={profile.default_currency}>
                {['INR', 'USD', 'EUR', 'GBP', 'AED', 'SGD'].map((code) => (
                  <option key={code} value={code}>
                    {code}
                  </option>
                ))}
              </Select>
            </div>
          </ActionForm>
        </section>

        <section className="rounded-xl border border-border p-4">
          <h2 className="font-semibold">Your position</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Net {formatMinor(myNet, profile.default_currency)} · {unsettled} open {unsettled === 1 ? 'balance' : 'balances'} ·{' '}
            {unread} unread {unread === 1 ? 'notification' : 'notifications'}
          </p>
        </section>

        <section className="rounded-xl border border-border p-4">
          <h2 className="font-semibold">Sign-in</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Use the reset flow to change your password — it emails you a secure link.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button asChild variant="outline" size="sm">
              <a href="/forgot-password">Change password</a>
            </Button>
            <form action={logoutAction}>
              <Button type="submit" variant="outline" size="sm">
                Log out
              </Button>
            </form>
          </div>
        </section>

        <section className="rounded-xl border border-destructive/40 p-4">
          <h2 className="font-semibold text-destructive">Delete account</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Blocked while any balance is open. Your expenses stay with the people you shared them with, labelled as a former member.
          </p>
          <div className="mt-3">
            <ActionForm action={deleteAccountAction} submitLabel="Delete my account" variant="destructive" size="sm">
              <div className="space-y-1">
                <Label htmlFor="confirmation">Type your email to confirm</Label>
                <Input id="confirmation" name="confirmation" required />
              </div>
            </ActionForm>
          </div>
        </section>
      </div>
    </div>
  );
}
