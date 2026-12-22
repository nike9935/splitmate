import Link from 'next/link';
import { requirePageAdmin } from '@/lib/auth/guards';
import { adminClient } from '@/lib/supabase/admin';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { DialogForm } from '@/components/domain/dialog-form';
import { adminCreateUserAction } from '@/lib/actions/admin';
import { formatDate } from '@/lib/utils';

export const dynamic = 'force-dynamic';

export default async function AdminUsersPage({ searchParams }: { searchParams: { q?: string; filter?: string } }) {
  const me = await requirePageAdmin();
  const admin = adminClient();
  const q = searchParams.q?.trim() ?? '';

  let query = admin
    .from('profiles')
    .select('id, display_name, email, is_placeholder, is_active, is_admin, admin_role, is_verified, created_at, last_seen_at')
    .order('created_at', { ascending: false })
    .limit(100);

  if (q) query = query.or(`display_name.ilike.%${q}%,email.ilike.%${q}%`);
  if (searchParams.filter === 'registered') query = query.eq('is_placeholder', false);
  if (searchParams.filter === 'placeholder') query = query.eq('is_placeholder', true);
  if (searchParams.filter === 'inactive') query = query.eq('is_active', false);
  if (searchParams.filter === 'admin') query = query.eq('is_admin', true);

  const { data } = await query;
  const rows = (data ?? []) as {
    id: string;
    display_name: string;
    email: string | null;
    is_placeholder: boolean;
    is_active: boolean;
    is_admin: boolean;
    admin_role: string | null;
    is_verified: boolean;
    created_at: string;
    last_seen_at: string | null;
  }[];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">Users</h1>
        <DialogForm
          trigger={<Button size="sm">Create user</Button>}
          title="Create a user manually"
          description="Creates a confirmed Supabase auth user and links (or claims) the profile."
          action={adminCreateUserAction}
          submitLabel="Create user"
        >
          <div className="space-y-1">
            <Label htmlFor="displayName">Name</Label>
            <Input id="displayName" name="displayName" required maxLength={80} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="email">Email</Label>
            <Input id="email" name="email" type="email" required />
          </div>
          <div className="space-y-1">
            <Label htmlFor="password">Temporary password (optional)</Label>
            <Input id="password" name="password" minLength={8} placeholder="Generated if left blank" />
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="isVerified" defaultChecked className="h-4 w-4" /> Mark verified
          </label>
          {me.admin_role === 'super_admin' ? (
            <>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" name="isAdmin" className="h-4 w-4" /> Grant admin access
              </label>
              <div className="space-y-1">
                <Label htmlFor="adminRole">Admin role</Label>
                <select id="adminRole" name="adminRole" className="h-11 w-full rounded-lg border border-input bg-background px-3 text-sm">
                  <option value="">—</option>
                  <option value="support">support</option>
                  <option value="super_admin">super_admin</option>
                </select>
              </div>
            </>
          ) : null}
        </DialogForm>
      </div>

      <form className="flex flex-wrap gap-2" action="/admin/users">
        <Input name="q" defaultValue={q} placeholder="Search name or email" className="max-w-xs" />
        <select name="filter" defaultValue={searchParams.filter ?? ''} className="h-11 rounded-lg border border-input bg-background px-3 text-sm">
          <option value="">Everyone</option>
          <option value="registered">Registered</option>
          <option value="placeholder">Placeholders</option>
          <option value="inactive">Inactive</option>
          <option value="admin">Admins</option>
        </select>
        <Button type="submit" variant="outline">Filter</Button>
      </form>

      <div className="overflow-x-auto rounded-xl border border-border">
        <table className="w-full text-sm">
          <thead className="bg-muted/60 text-xs uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className="px-3 py-2 text-left">Name</th>
              <th className="px-3 py-2 text-left">Email</th>
              <th className="px-3 py-2 text-left">Type</th>
              <th className="px-3 py-2 text-left">Status</th>
              <th className="px-3 py-2 text-left">Joined</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {rows.map((row) => (
              <tr key={row.id} className="hover:bg-muted/40">
                <td className="px-3 py-2">
                  <Link href={`/admin/users/${row.id}`} className="font-medium text-primary hover:underline">
                    {row.display_name}
                  </Link>
                </td>
                <td className="px-3 py-2 text-muted-foreground">{row.email ?? '—'}</td>
                <td className="px-3 py-2">
                  {row.is_placeholder ? <Badge tone="warning">placeholder</Badge> : <Badge tone="accent">registered</Badge>}
                  {row.is_admin ? <Badge tone="positive" className="ml-1">admin</Badge> : null}
                </td>
                <td className="px-3 py-2">{row.is_active ? 'active' : <span className="text-destructive">inactive</span>}</td>
                <td className="px-3 py-2 text-muted-foreground">{formatDate(row.created_at)}</td>
              </tr>
            ))}
            {rows.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-3 py-8 text-center text-muted-foreground">
                  No users match that search.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-muted-foreground">Showing up to 100 users. CSV export: {`/api/admin/stats?export=users`}.</p>
    </div>
  );
}
