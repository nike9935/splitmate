import Link from 'next/link';
import { Button } from '@/components/ui/button';

export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-screen max-w-lg flex-col items-center justify-center gap-4 px-4 text-center">
      <p className="text-sm font-medium uppercase tracking-wide text-muted-foreground">404</p>
      <h1 className="text-2xl font-semibold">This link is no longer available</h1>
      <p className="text-sm text-muted-foreground">
        The page may have been moved, the share link revoked, or you may not have access to it.
      </p>
      <Button asChild>
        <Link href="/dashboard">Back to SplitMate</Link>
      </Button>
    </main>
  );
}
