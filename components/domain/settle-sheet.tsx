'use client';

import { useMemo, useState } from 'react';
import { useFormState } from 'react-dom';
import { ArrowRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Input, Select, Textarea } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { SubmitButton } from './submit-button';
import { createSettlementAction } from '@/lib/actions/settlements';
import { formatMinor, formatSignedMinor } from '@/lib/domain/money';
import type { ActionResult } from '@/lib/errors';

const initial: ActionResult = { ok: true };

export interface SettlePerson {
  id: string;
  name: string;
}

export interface SettleTransfer {
  from: string;
  to: string;
  amountMinor: string;
}

export function SettleSheet({
  scope,
  planId,
  groupId,
  currency,
  members,
  transfers,
  nets,
  meId,
  label,
  breakdown,
  trigger,
}: {
  scope: 'plan' | 'group';
  planId?: string;
  groupId?: string;
  currency: string;
  members: SettlePerson[];
  transfers: SettleTransfer[];
  nets: Record<string, string>;
  meId: string;
  label: string;
  breakdown?: { name: string; amountMinor: string; planName: string }[];
  trigger?: React.ReactNode;
}) {
  const first = transfers[0];
  const [from, setFrom] = useState(first?.from ?? meId);
  const [to, setTo] = useState(first?.to ?? members.find((m) => m.id !== meId)?.id ?? '');
  const [amountText, setAmountText] = useState(first ? (Number(first.amountMinor) / 100).toFixed(2) : '');
  const [state, formAction] = useFormState(createSettlementAction, initial);

  const nameOf = (id: string) => members.find((m) => m.id === id)?.name ?? 'Someone';

  const preview = useMemo(() => {
    const amount = Math.round(Number(amountText || '0') * 100);
    const before = { from: BigInt(nets[from] ?? '0'), to: BigInt(nets[to] ?? '0') };
    if (!Number.isFinite(amount) || amount <= 0) return { before, after: before };
    return { before, after: { from: before.from + BigInt(amount), to: before.to - BigInt(amount) } };
  }, [amountText, from, to, nets]);

  return (
    <Dialog>
      <DialogTrigger asChild>
        {trigger ?? (
          <Button variant="outline" size="sm">
            Settle up
          </Button>
        )}
      </DialogTrigger>
      <DialogContent aria-describedby="settle-scope">
        <DialogHeader>
          <DialogTitle>Settle up</DialogTitle>
          <DialogDescription id="settle-scope">
            Settling: <span className="font-medium text-foreground">{label}</span> ({scope})
          </DialogDescription>
        </DialogHeader>

        <form action={formAction} className="space-y-4">
          <input type="hidden" name="scope" value={scope} />
          {planId ? <input type="hidden" name="planId" value={planId} /> : null}
          {groupId ? <input type="hidden" name="groupId" value={groupId} /> : null}

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label htmlFor="fromProfileId">From</Label>
              <Select
                id="fromProfileId"
                name="fromProfileId"
                value={from}
                onChange={(e) => {
                  setFrom(e.target.value);
                  const match = transfers.find((t) => t.from === e.target.value);
                  if (match) {
                    setTo(match.to);
                    setAmountText((Number(match.amountMinor) / 100).toFixed(2));
                  }
                }}
              >
                {members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </Select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="toProfileId">To</Label>
              <Select id="toProfileId" name="toProfileId" value={to} onChange={(e) => setTo(e.target.value)}>
                {members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </Select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label htmlFor="amountText">Amount ({currency})</Label>
              <Input
                id="amountText"
                name="amountText"
                inputMode="decimal"
                value={amountText}
                onChange={(e) => setAmountText(e.target.value)}
                required
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="method">Method</Label>
              <Select id="method" name="method" defaultValue="upi">
                <option value="upi">UPI</option>
                <option value="cash">Cash</option>
                <option value="bank">Bank transfer</option>
                <option value="card">Card</option>
                <option value="other">Other</option>
              </Select>
            </div>
          </div>

          <div className="space-y-1">
            <Label htmlFor="note">Note (optional)</Label>
            <Textarea id="note" name="note" rows={2} placeholder="Paid via GPay at the hotel" />
          </div>

          <div className="rounded-lg bg-muted p-3 text-sm">
            <p className="mb-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">Balance preview</p>
            <div className="flex flex-wrap items-center gap-2">
              <span>{nameOf(from)}</span>
              <span className="tabular">{formatSignedMinor(preview.before.from, currency)}</span>
              <ArrowRight className="h-3 w-3" aria-hidden="true" />
              <span className="tabular font-medium">{formatSignedMinor(preview.after.from, currency)}</span>
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-2">
              <span>{nameOf(to)}</span>
              <span className="tabular">{formatSignedMinor(preview.before.to, currency)}</span>
              <ArrowRight className="h-3 w-3" aria-hidden="true" />
              <span className="tabular font-medium">{formatSignedMinor(preview.after.to, currency)}</span>
            </div>
          </div>

          {breakdown && breakdown.length > 0 ? (
            <details className="rounded-lg border border-border p-3 text-sm">
              <summary className="cursor-pointer font-medium">Settle this debt across plans</summary>
              <ul className="mt-2 space-y-1 text-muted-foreground">
                {breakdown.map((row, index) => (
                  <li key={index} className="flex justify-between gap-2">
                    <span>{formatMinor(BigInt(row.amountMinor), currency)} from {row.planName}</span>
                  </li>
                ))}
              </ul>
            </details>
          ) : null}

          {state && !state.ok ? (
            <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">
              {state.error}
            </p>
          ) : null}
          {state && state.ok && state.message ? (
            <p role="status" className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-200">
              {state.message}
            </p>
          ) : null}

          <SubmitButton label="Record settlement" pendingLabel="Recording…" className="w-full" />
        </form>
      </DialogContent>
    </Dialog>
  );
}
