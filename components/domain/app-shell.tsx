import Link from 'next/link';
import type { ReactNode } from 'react';
import { LogOut } from 'lucide-react';
import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { SidebarNav, TabBar } from './nav-links';
import { ThemeToggle } from './theme-toggle';
import { logoutAction } from '@/lib/actions/auth';
import type { ProfileRow } from '@/lib/auth/guards';

export function AppShell({
  profile,
  children,
  banner,
  impersonating,
}: {
  profile: ProfileRow;
  children: ReactNode;
  banner?: string | null;
  impersonating?: string | null;
}) {
  return (
    <div className="min-h-screen md:flex">
      <aside className="hidden w-64 shrink-0 border-r border-border p-4 md:flex md:flex-col md:justify-between">
        <div className="space-y-6">
          <Link href="/dashboard" className="flex items-center gap-2 px-2 text-lg font-semibold tracking-tight">
            <span aria-hidden="true" className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
              ₹
            </span>
            SplitMate
          </Link>
          <SidebarNav isAdmin={profile.is_admin} />
        </div>
        <div className="space-y-2">
          <Link href="/account" className="flex items-center gap-2 rounded-lg px-2 py-2 hover:bg-muted">
            <Avatar id={profile.id} name={profile.display_name} src={profile.avatar_url} size="sm" />
            <span className="min-w-0">
              <span className="block truncate text-sm font-medium">{profile.display_name}</span>
              <span className="block truncate text-xs text-muted-foreground">{profile.email ?? 'no email'}</span>
            </span>
          </Link>
          <div className="flex items-center gap-1">
            <ThemeToggle />
            <form action={logoutAction}>
              <Button type="submit" variant="ghost" size="sm" aria-label="Log out">
                <LogOut className="h-4 w-4" aria-hidden="true" /> Log out
              </Button>
            </form>
          </div>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex items-center justify-between gap-3 border-b border-border bg-background/90 px-4 py-3 backdrop-blur md:hidden">
          <Link href="/dashboard" className="flex items-center gap-2 font-semibold">
            <span aria-hidden="true" className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-primary text-primary-foreground">₹</span>
            SplitMate
          </Link>
          <div className="flex items-center gap-1">
            <ThemeToggle />
            <form action={logoutAction}>
              <Button type="submit" variant="ghost" size="sm">Log out</Button>
            </form>
          </div>
        </header>

        {impersonating ? (
          <div className="bg-amber-100 px-4 py-2 text-center text-sm font-medium text-amber-900 dark:bg-amber-900/40 dark:text-amber-100">
            Viewing as {impersonating} — read-only
          </div>
        ) : null}
        {banner ? (
          <div className="bg-primary/10 px-4 py-2 text-center text-sm text-foreground">{banner}</div>
        ) : null}

        <main className="mx-auto w-full max-w-5xl flex-1 px-4 pb-24 pt-6 md:pb-10">{children}</main>
      </div>

      <TabBar isAdmin={profile.is_admin} />
    </div>
  );
}
