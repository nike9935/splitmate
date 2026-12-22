import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requirePageAdmin } from '@/lib/auth/guards';
import { adminClient } from '@/lib/supabase/admin';
import { getProfileById, listFriendships, listGroupsForProfile } from '@/lib/db/queries';
import { Badge } from '@/components/ui/badge';
import { Input, Select } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { ActionForm } from '@/components/domain/action-form';
import { adminDeleteUserAction, adminMergeProfilesAction, adminNotifyUserAction, adminSetActiveAction, adminUpdateUserAction } from '@/lib/actions/admin';
import { formatDate } from '@/lib/utils';

export const dynamic = 'force-dynamic';

export default async function AdminUserDetailPage({ params }: { params: { profileId: string } }) {
  const me = await requirePageAdmin();
  const profile = await getProfileById(params.profileId);
  if (!profile) notFound();

  const [friendships, groups, auditRes] = await Promise.all([
    listFriendships(profile.id),
    listGroupsForProfile(profile.id),
    adminClient()
      .from('audit_logs')
      .select('id, action, entity_type, created_at, actor_type')
      .eq('actor_id', profile.id)
      .order('created_at', { ascending: false })
      .limit(20),
  ]);

  const audit = (auditRes.data ?? []) as { id: number; action: string; entity_type: string; created_at: string; actor_type: string }[];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{profile.display_name}</h1>
          <p className="text-sm text-muted-foreground">
            {profile.email ?? 'no email'} · joined {formatDate(profile.created_at ?? null)}
          </p>
        </div>
        <div className="flex gap-2">
          <Badge tone={profile.is_placeholder ? 'warning' : 'accent'}>{profile.is_placeholder ? 'placeholder' : 'registered'}</Badge>
          <Badge tone={profile.is_active ? 'positive' : 'negative'}>{profile.is_active ? 'active' : 'inactive'}</Badge>
          {profile.is_admin ? <Badge tone="positive">{profile.admin_role ?? 'admin'}</Badge> : null}
        </div>
      </div>

      <section className="rounded-xl border border-border p-4">
        <h2 className="mb-3 font-semibold">Overview</h2>
        <ActionForm action={adminUpdateUserAction} submitLabel="Save and log" size="sm">
          <input type="hidden" name="profileId" value={profile.id} />
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="displayName">Display name</Label>
              <Input id="displayName" name="displayName" defaultValue={profile.display_name} required maxLength={80} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="email">Email</Label>
              <Input id="email" name="email" type="email" defaultValue={profile.email ?? ''} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="phone">Phone</Label>
              <Input id="phone" name="phone" defaultValue={profile.phone ?? ''} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="defaultCurrency">Currency</Label>
              <Select id="defaultCurrency" name="defaultCurrency" defaultValue={profile.default_currency}>
                {['INR', 'USD', 'EUR', 'GBP', 'AED', 'SGD'].map((code) => (
                  <option key={code} value={code}>{code}</option>
                ))}
              </Select>
            </div>
          </div>
          <div className="flex flex-wrap gap-4 pt-2 text-sm">
            <label className="flex items-center gap-2">
              <input type="checkbox" name="isVerified" defaultChecked={profile.is_verified} className="h-4 w-4" /> Verified
            </label>
            <label className="flex items-center gap-2">
              <input type="checkbox" name="isActive" defaultChecked={profile.is_active} className="h-4 w-4" /> Active
            </label>
            <label className="flex items-center gap-2">
              <input type="checkbox" name="isPlaceholder" defaultChecked={profile.is_placeholder} className="h-4 w-4" /> Placeholder
            </label>
            {me.admin_role === 'super_admin' ? (
              <>
                <label className="flex items-center gap-2">
                  <input type="checkbox" name="isAdmin" defaultChecked={profile.is_admin} className="h-4 w-4" /> Admin
                </label>
                <Select name="adminRole" defaultValue={profile.admin_role ?? ''} className="h-9 w-40">
                  <option value="">no role</option>
                  <option value="support">support</option>
                  <option value="super_admin">super_admin</option>
                </Select>
              </>
            ) : null}
          </div>
        </ActionForm>
      </section>

      <section className="rounded-xl border border-border p-4">
        <h2 className="mb-2 font-semibold">Friends ({friendships.length})</h2>
        <ul className="text-sm">
          {friendships.map((f) => (
            <li key={f.friendshipId} className="flex justify-between py-1">
              <span>{f.other.display_name}</span>
              <span className="text-muted-foreground">{f.status}</span>
            </li>
          ))}
          {friendships.length === 0 ? <li className="text-muted-foreground">No friendships.</li> : null}
        </ul>
      </section>

      <section className="rounded-xl border border-border p-4">
        <h2 className="mb-2 font-semibold">Groups ({groups.length})</h2>
        <ul className="text-sm">
          {groups.map((g) => (
            <li key={g.group.id} className="flex justify-between py-1">
              <Link href={`/admin/groups?q=${encodeURIComponent(g.group.name)}`} className="text-primary hover:underline">
                {g.group.name}
              </Link>
              <span className="text-muted-foreground">{g.role} · {g.planCount} plans</span>
            </li>
          ))}
          {groups.length === 0 ? <li className="text-muted-foreground">Not in any group.</li> : null}
        </ul>
      </section>

      <section className="rounded-xl border border-border p-4">
        <h2 className="mb-2 font-semibold">Recent audit entries</h2>
        <ul className="space-y-1 text-sm">
          {audit.map((row) => (
            <li key={row.id} className="flex justify-between gap-2">
              <span>{row.action}</span>
              <span className="text-muted-foreground">{formatDate(row.created_at)}</span>
            </li>
          ))}
          {audit.length === 0 ? <li className="text-muted-foreground">No entries.</li> : null}
        </ul>
      </section>

      <section className="rounded-xl border border-border p-4">
        <h2 className="mb-2 font-semibold">Actions</h2>
        <div className="flex flex-wrap gap-3">
          <ActionForm action={adminSetActiveAction} submitLabel={profile.is_active ? 'Deactivate' : 'Reactivate'} variant="outline" size="sm">
            <input type="hidden" name="profileId" value={profile.id} />
            <input type="hidden" name="active" value={profile.is_active ? 'false' : 'true'} />
          </ActionForm>
        </div>
        <div className="mt-4">
          <ActionForm action={adminNotifyUserAction} submitLabel="Send notification" variant="outline" size="sm">
            <input type="hidden" name="profileId" value={profile.id} />
            <div className="space-y-1">
              <Label htmlFor="message">Message</Label>
              <Input id="message" name="message" maxLength={300} required />
            </div>
          </ActionForm>
        </div>
      </section>

      {me.admin_role === 'super_admin' ? (
        <>
          <section className="rounded-xl border border-border p-4">
            <h2 className="mb-2 font-semibold">Merge into another profile</h2>
            <p className="mb-2 text-sm text-muted-foreground">
              Moves every friendship, group, plan, expense, settlement and invite from this profile to the survivor, then deactivates this one.
            </p>
            <ActionForm action={adminMergeProfilesAction} submitLabel="Merge profiles" variant="outline" size="sm">
              <input type="hidden" name="loserId" value={profile.id} />
              <div className="space-y-1">
                <Label htmlFor="survivorId">Survivor profile id</Label>
                <Input id="survivorId" name="survivorId" required placeholder="uuid of the profile to keep" />
              </div>
            </ActionForm>
          </section>

          <section className="rounded-xl border border-destructive/40 p-4">
            <h2 className="mb-2 font-semibold text-destructive">Delete user</h2>
            <ActionForm action={adminDeleteUserAction} submitLabel="Delete this user" variant="destructive" size="sm">
              <input type="hidden" name="profileId" value={profile.id} />
              <div className="space-y-1">
                <Label htmlFor="confirmation">Type the email to confirm</Label>
                <Input id="confirmation" name="confirmation" required />
              </div>
            </ActionForm>
          </section>
        </>
      ) : null}

      <Button asChild variant="ghost" size="sm">
        <Link href="/admin/users">Back to users</Link>
      </Button>
    </div>
  );
}
