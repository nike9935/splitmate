import { requirePageProfile } from '@/lib/auth/guards';
import { getImpersonation } from '@/lib/auth/session';
import { getSetting } from '@/lib/db/queries';
import { AppShell } from '@/components/domain/app-shell';

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const profile = await requirePageProfile();
  const [maintenance, broadcast, impersonation] = await Promise.all([
    getSetting('maintenance_mode', false),
    getSetting<string | null>('broadcast_banner', null),
    getImpersonation(),
  ]);

  const banner = maintenance
    ? 'SplitMate is in maintenance mode — reads work, writes may be slow.'
    : typeof broadcast === 'string' && broadcast.trim()
      ? broadcast
      : null;

  return (
    <AppShell profile={profile} banner={banner} impersonating={impersonation?.label ?? null}>
      {children}
    </AppShell>
  );
}
