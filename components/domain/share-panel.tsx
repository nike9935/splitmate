'use client';

import { useEffect, useRef, useState } from 'react';
import { useFormState } from 'react-dom';
import { Copy, Link2, RefreshCw, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { SubmitButton } from './submit-button';
import { createShareLinkAction, regenerateShareLinkAction, revokeShareLinkAction } from '@/lib/actions/share';
import type { ActionResult } from '@/lib/errors';

const initial: ActionResult = { ok: true };

export function SharePanel({
  planId,
  url,
  viewCount,
  lastViewedAt,
}: {
  planId: string;
  url: string | null;
  viewCount: number;
  lastViewedAt: string | null;
}) {
  const [createState, createAction] = useFormState(createShareLinkAction, initial);
  const [revokeState, revokeAction] = useFormState(revokeShareLinkAction, initial);
  const [regenState, regenAction] = useFormState(regenerateShareLinkAction, initial);
  const [copied, setCopied] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const urlFrom = (state: ActionResult): string | null => {
    if (!state.ok || !state.data) return null;
    const candidate = (state.data as { url?: unknown }).url;
    return typeof candidate === 'string' ? candidate : null;
  };

  const liveUrl: string | null = urlFrom(createState) ?? urlFrom(regenState) ?? (revokeState.ok && revokeState.message ? null : url);

  const revoked = revokeState.ok && Boolean(revokeState.message);

  useEffect(() => {
    const target = liveUrl ?? url;
    if (!target || !canvasRef.current) return;
    let cancelled = false;
    void (async () => {
      try {
        const QRCode = (await import('qrcode')).default;
        if (cancelled || !canvasRef.current) return;
        await QRCode.toCanvas(canvasRef.current, target, { width: 132, margin: 1 });
      } catch {
        // QR is a convenience; the link above is the source of truth.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [liveUrl, url]);

  async function copy() {
    const target = liveUrl ?? url;
    if (!target) return;
    try {
      await navigator.clipboard.writeText(target);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className="space-y-4">
      {url && !revoked ? (
        <div className="space-y-3">
          <div className="flex flex-col gap-2 sm:flex-row">
            <Input readOnly value={liveUrl ?? url} aria-label="Public link" className="font-mono text-xs" />
            <Button type="button" variant="outline" onClick={copy} className="shrink-0">
              <Copy className="h-4 w-4" aria-hidden="true" /> {copied ? 'Copied' : 'Copy'}
            </Button>
          </div>
          <div className="flex flex-wrap items-center gap-4">
            <canvas ref={canvasRef} width={132} height={132} className="rounded-lg border border-border bg-white p-1" aria-label="QR code for the public link" />
            <div className="text-sm text-muted-foreground">
              <p>Views: {viewCount}</p>
              <p>Last viewed: {lastViewedAt ? new Date(lastViewedAt).toLocaleString('en-IN') : 'never'}</p>
              <p className="mt-1 max-w-xs text-xs">Anyone with this link can read the plan. They can never edit it, and emails are never shown.</p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <form action={regenAction}>
              <input type="hidden" name="planId" value={planId} />
              <SubmitButton label="Regenerate" pendingLabel="…" variant="outline" size="sm">
                <RefreshCw className="h-4 w-4" aria-hidden="true" />
              </SubmitButton>
            </form>
            <form action={revokeAction}>
              <input type="hidden" name="planId" value={planId} />
              <SubmitButton label="Revoke link" pendingLabel="…" variant="destructive" size="sm">
                <Trash2 className="h-4 w-4" aria-hidden="true" />
              </SubmitButton>
            </form>
          </div>
        </div>
      ) : (
        <form action={createAction} className="space-y-2">
          <input type="hidden" name="planId" value={planId} />
          <p className="text-sm text-muted-foreground">
            Create a read-only link anyone can open without an account. It shows the expenses, who paid and the balances — never emails or receipts.
          </p>
          <SubmitButton label="Create public link" pendingLabel="Creating…" size="sm">
            <Link2 className="h-4 w-4" aria-hidden="true" />
          </SubmitButton>
        </form>
      )}

      {[createState, revokeState, regenState]
        .filter((s) => s && !s.ok)
        .map((s, index) =>
          s && !s.ok ? (
            <p key={index} role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">
              {s.error}
            </p>
          ) : null,
        )}
    </div>
  );
}
