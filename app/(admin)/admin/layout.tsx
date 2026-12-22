import Link from 'next/link';
import { requirePageAdmin } from '@/lib/auth/guards';
import { Badge } from '@/components/ui/badge';
import { ThemeToggle } from '@/components/domain/theme-toggle';
import { logoutAction } from '@/lib/actions/auth';
import { Button } from '@/components/ui/button';

const links = [
  { href: '/admin', label: 'Overview' },
  { href: '/admin/users', label: 'Users' },
  { href: '/admin/groups', label: 'Groups' },
  { href: '/admin/plans', label: 'Plans' },
  { href: '/admin/expenses', label: 'Expenses' },
  { href: '/admin/settlements', label: 'Settlements' },
  { href: '/admin/invites', label: 'Invites' },
  { href: '/admin/share-links', label: 'Share links' },
  { href: '/admin/audit', label: 'Audit log' },
  { href: '/admin/settings', label: 'Settings' },
];

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const profile = await requirePageAdmin();

  return (
    <div className="min-h-screen">
      <header className="border-b border-border bg-card">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-3">
            <Link href="/admin" className="font-semibold">
              SplitMate admin
            </Link>
            <Badge tone="warning">{profile.admin_role ?? 'support'}</Badge>
          </div>
          <div className="flex items-center gap-2">
            <Link href="/dashboard" className="text-sm text-muted-foreground hover:underline">
              Back to app
            </Link>
            <ThemeToggle />
            <form action={logoutAction}>
              <Button type="submit" variant="ghost" size="sm">
                Log out
              </Button>
            </form>
          </div>
        </div>
        <nav className="mx-auto flex max-w-6xl gap-1 overflow-x-auto px-4 pb-2 text-sm">
          {links.map((link) => (
            <Link key={link.href} href={link.href} className="whitespace-nowrap rounded-md px-3 py-1.5 text-muted-foreground hover:bg-muted hover:text-foreground">
              {link.label}
            </Link>
          ))}
        </nav>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-6">{children}</main>
    </div>
  );
}
