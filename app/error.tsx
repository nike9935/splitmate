'use client';

import { useEffect } from 'react';
import { Button } from '@/components/ui/button';

export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    // Never leak a stack trace to the UI; the request id is enough for support.
    console.error('app error', { message: error.message, digest: error.digest });
  }, [error]);

  return (
    <main className="mx-auto flex min-h-screen max-w-lg flex-col items-center justify-center gap-4 px-4 text-center">
      <h1 className="text-2xl font-semibold">Something went wrong</h1>
      <p className="text-sm text-muted-foreground">
        We could not finish that. Your data is safe — try again, and if it keeps happening send support the request id below.
      </p>
      <Button onClick={reset}>Try again</Button>
      <p className="text-xs text-muted-foreground">Request id: {error.digest ?? 'n/a'}</p>
    </main>
  );
}
