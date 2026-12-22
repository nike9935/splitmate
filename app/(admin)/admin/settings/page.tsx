import { requirePageAdmin } from '@/lib/auth/guards';
import { adminClient } from '@/lib/supabase/admin';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ActionForm } from '@/components/domain/action-form';
import { adminBroadcastAction, adminUpdateSettingAction } from '@/lib/actions/admin';

export const dynamic = 'force-dynamic';

const DESCRIPTIONS: Record<string, string> = {
  signups_enabled: 'Allow new accounts to be created.',
  magic_link_enabled: 'Show the magic-link sign-in option.',
  public_sharing_enabled: 'Allow plan admins to create public read-only links.',
  maintenance_mode: 'Show a maintenance banner to every user.',
  max_members_per_plan: 'Maximum members in a group or plan.',
};

export default async function AdminSettingsPage() {
  await requirePageAdmin();
  const { data } = await adminClient().from('app_settings').select('key, value, updated_at').order('key');
  const rows = (data ?? []) as { key: string; value: unknown; updated_at: string }[];

  return (
    <div className="max-w-2xl space-y-4">
      <h1 className="text-2xl font-semibold tracking-tight">Settings</h1>

      <section className="rounded-xl border border-border p-4">
        <h2 className="mb-2 font-semibold">Feature flags</h2>
        <ul className="space-y-3">
          {rows.map((row) => (
            <li key={row.key} className="border-b border-border pb-3 last:border-0 last:pb-0">
              <p className="text-sm font-medium">{row.key}</p>
              <p className="mb-2 text-xs text-muted-foreground">{DESCRIPTIONS[row.key] ?? 'Custom setting.'}</p>
              <ActionForm action={adminUpdateSettingAction} submitLabel="Save" size="sm" variant="outline">
                <input type="hidden" name="key" value={row.key} />
                <Input
                  name="value"
                  defaultValue={typeof row.value === 'string' ? row.value : String(row.value)}
                  aria-label={`Value for ${row.key}`}
                />
              </ActionForm>
            </li>
          ))}
        </ul>
        <p className="mt-3 text-xs text-muted-foreground">Values are read at request time, so changes take effect immediately.</p>
      </section>

      <section className="rounded-xl border border-border p-4">
        <h2 className="mb-2 font-semibold">Broadcast announcement</h2>
        <p className="mb-2 text-sm text-muted-foreground">Shows a banner to every signed-in user. Leave blank and save to clear it.</p>
        <ActionForm action={adminBroadcastAction} submitLabel="Publish announcement" size="sm">
          <div className="space-y-1">
            <Label htmlFor="message">Message</Label>
            <Input id="message" name="message" maxLength={300} placeholder="Scheduled maintenance at 10 pm IST" />
          </div>
        </ActionForm>
      </section>
    </div>
  );
}
