'use client';

import { useMemo, useRef, useState } from 'react';
import { useFormState } from 'react-dom';
import { useRouter } from 'next/navigation';
import { Paperclip, Plus, Trash2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input, Select, Textarea } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { SubmitButton } from './submit-button';
import { createReceiptUploadTarget, saveExpenseAction, updateExpenseAction } from '@/lib/actions/expenses';
import { computeShares, SplitError, type SplitRequest } from '@/lib/domain/splits';
import { formatMinor, parseAmountToMinor } from '@/lib/domain/money';
import type { ActionResult } from '@/lib/errors';
import { cn } from '@/lib/utils';

const initial: ActionResult = { ok: true };

const CATEGORIES = [
  { value: 'food', label: 'Food', icon: '🍜' },
  { value: 'travel', label: 'Travel', icon: '🚕' },
  { value: 'stay', label: 'Stay', icon: '🏨' },
  { value: 'shopping', label: 'Shopping', icon: '🛍️' },
  { value: 'utilities', label: 'Utilities', icon: '💡' },
  { value: 'entertainment', label: 'Fun', icon: '🎟️' },
  { value: 'health', label: 'Health', icon: '💊' },
  { value: 'other', label: 'Other', icon: '📦' },
] as const;

const SPLIT_MODES = [
  { value: 'equal', label: 'Equally' },
  { value: 'exact', label: 'Exact amounts' },
  { value: 'percentage', label: 'Percentages' },
  { value: 'shares', label: 'Shares' },
  { value: 'items', label: 'By items' },
] as const;

export interface ExpenseFormMember {
  id: string;
  name: string;
}

export interface ExpenseFormValues {
  id?: string;
  description: string;
  amountText: string;
  category: string;
  splitType: string;
  paidBy: string;
  expenseDate: string;
  notes: string;
  receiptPath: string | null;
  participants: { profileId: string; amountText: string; weight: string }[];
  items?: { label: string; amountText: string; participantIds: string[] }[];
  taxText?: string;
}

function newId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export function ExpenseForm({
  mode,
  planId,
  currency,
  members,
  meId,
  values,
}: {
  mode: 'create' | 'edit';
  planId: string;
  currency: string;
  members: ExpenseFormMember[];
  meId: string;
  values?: ExpenseFormValues;
}) {
  const router = useRouter();
  const [clientId] = useState(values?.id ?? newId());
  const [description, setDescription] = useState(values?.description ?? '');
  const [amountText, setAmountText] = useState(values?.amountText ?? '');
  const [category, setCategory] = useState(values?.category ?? 'food');
  const [splitType, setSplitType] = useState(values?.splitType ?? 'equal');
  const [paidBy, setPaidBy] = useState(values?.paidBy ?? meId);
  const [expenseDate, setExpenseDate] = useState(values?.expenseDate ?? new Date().toISOString().slice(0, 10));
  const [notes, setNotes] = useState(values?.notes ?? '');
  const [receiptPath, setReceiptPath] = useState<string | null>(values?.receiptPath ?? null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const [included, setIncluded] = useState<Set<string>>(
    () => new Set(values ? values.participants.map((p) => p.profileId) : members.map((m) => m.id)),
  );
  const [exact, setExact] = useState<Record<string, string>>(() =>
    Object.fromEntries(values?.participants.map((p) => [p.profileId, p.amountText]) ?? []),
  );
  const [weights, setWeights] = useState<Record<string, string>>(() =>
    Object.fromEntries(values?.participants.map((p) => [p.profileId, p.weight]) ?? []),
  );
  const [items, setItems] = useState<{ label: string; amountText: string; participantIds: string[] }[]>(
    values?.items ?? [{ label: '', amountText: '', participantIds: members.map((m) => m.id) }],
  );
  const [taxText, setTaxText] = useState(values?.taxText ?? '');

  const [state, formAction] = useFormState(mode === 'edit' ? updateExpenseAction : saveExpenseAction, initial);

  const participantList = useMemo(() => members.filter((m) => included.has(m.id)), [members, included]);

  const totalMinor = useMemo(() => {
    try {
      return parseAmountToMinor(amountText);
    } catch {
      return 0n;
    }
  }, [amountText]);

  const splitResult = useMemo(() => {
    if (totalMinor <= 0n) return { ok: false as const, message: 'Enter an amount to see the split.' };
    const request: SplitRequest = (() => {
      switch (splitType) {
        case 'exact':
          return {
            type: 'exact',
            totalMinor,
            entries: participantList.map((m) => {
              try {
                return { profileId: m.id, amountMinor: exact[m.id] ? parseAmountToMinor(exact[m.id] as string) : 0n };
              } catch {
                return { profileId: m.id, amountMinor: 0n };
              }
            }),
          };
        case 'percentage':
          return { type: 'percentage', totalMinor, entries: participantList.map((m) => ({ profileId: m.id, weight: weights[m.id] || '0' })) };
        case 'shares':
          return { type: 'shares', totalMinor, entries: participantList.map((m) => ({ profileId: m.id, weight: weights[m.id] || '0' })) };
        case 'items': {
          const lines = items
            .filter((i) => i.label.trim() && i.amountText.trim())
            .map((i) => {
              try {
                return { label: i.label, amountMinor: parseAmountToMinor(i.amountText), participantIds: i.participantIds };
              } catch {
                return { label: i.label, amountMinor: 0n, participantIds: i.participantIds };
              }
            });
          return {
            type: 'items',
            totalMinor,
            items: lines,
            taxMinor: taxText ? (() => { try { return parseAmountToMinor(taxText); } catch { return 0n; } })() : undefined,
          };
        }
        default:
          return { type: 'equal', totalMinor, participantIds: participantList.map((m) => m.id) };
      }
    })();

    try {
      const shares = computeShares(request);
      const sum = [...shares.values()].reduce((a, b) => a + b, 0n);
      return { ok: true as const, shares, sum };
    } catch (error) {
      return { ok: false as const, message: error instanceof SplitError ? error.message : 'Check the split.' };
    }
  }, [totalMinor, splitType, participantList, exact, weights, items, taxText]);

  const payload = useMemo(
    () =>
      JSON.stringify({
        planId,
        description,
        amountText,
        category,
        splitType,
        paidBy,
        expenseDate,
        notes,
        receiptPath,
        clientGeneratedId: clientId,
        participants: members.map((m) => ({
          profileId: m.id,
          amountText: exact[m.id] ?? '',
          weight: weights[m.id] ?? '',
        })).filter((p) => included.has(p.profileId)),
        items: splitType === 'items' ? items : [],
        taxText,
      }),
    [planId, description, amountText, category, splitType, paidBy, expenseDate, notes, receiptPath, clientId, members, exact, weights, included, items, taxText],
  );

  const canSave = Boolean(description.trim()) && totalMinor > 0n && splitResult.ok && participantList.length > 0;

  async function uploadReceipt(file: File) {
    setUploadError(null);
    if (file.size > 5 * 1024 * 1024) {
      setUploadError('Receipts must be 5 MB or smaller.');
      return;
    }
    setUploading(true);
    try {
      const target = await createReceiptUploadTarget(planId, clientId, file.name);
      if (!target.ok) {
        setUploadError(target.error);
        return;
      }
      const data = target.data as { path: string; token: string; signedUrl: string };
      const response = await fetch(data.signedUrl, {
        method: 'PUT',
        body: file,
        headers: { 'content-type': file.type || 'application/octet-stream', 'x-upsert': 'false' },
      });
      if (!response.ok) {
        setUploadError('Upload failed. Try a smaller file.');
        return;
      }
      setReceiptPath(data.path);
    } catch {
      setUploadError('Upload failed. Please try again.');
    } finally {
      setUploading(false);
    }
  }

  return (
    <form action={formAction} className="space-y-6">
      <input type="hidden" name="payload" value={payload} />
      {mode === 'edit' && values?.id ? <input type="hidden" name="expenseId" value={values.id} /> : null}

      <div className="space-y-2">
        <Label htmlFor="description">What was it for?</Label>
        <Input
          id="description"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="Dinner at Ritz"
          maxLength={200}
          required
        />
      </div>

      <div className="space-y-2">
        <Label htmlFor="amountText">Amount ({currency})</Label>
        <Input
          id="amountText"
          value={amountText}
          onChange={(e) => setAmountText(e.target.value)}
          inputMode="decimal"
          placeholder="1200.00"
          className="h-14 text-2xl font-semibold tabular"
          required
        />
      </div>

      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">Category</legend>
        <div className="flex flex-wrap gap-2">
          {CATEGORIES.map((c) => (
            <button
              key={c.value}
              type="button"
              aria-pressed={category === c.value}
              onClick={() => setCategory(c.value)}
              className={cn(
                'inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-border px-3 text-sm',
                category === c.value ? 'border-primary bg-primary/10 font-medium text-primary' : 'text-muted-foreground hover:bg-muted',
              )}
            >
              <span aria-hidden="true">{c.icon}</span>
              {c.label}
            </button>
          ))}
        </div>
      </fieldset>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="paidBy">Who actually paid?</Label>
          <Select id="paidBy" value={paidBy} onChange={(e) => setPaidBy(e.target.value)}>
            {members.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </Select>
        </div>
        <div className="space-y-2">
          <Label htmlFor="expenseDate">Date</Label>
          <Input id="expenseDate" type="date" value={expenseDate} onChange={(e) => setExpenseDate(e.target.value)} />
        </div>
      </div>

      <fieldset className="space-y-3">
        <legend className="text-sm font-medium">Split</legend>
        <div className="flex flex-wrap gap-1 rounded-lg bg-muted p-1">
          {SPLIT_MODES.map((mode) => (
            <button
              key={mode.value}
              type="button"
              aria-pressed={splitType === mode.value}
              onClick={() => setSplitType(mode.value)}
              className={cn(
                'min-h-[36px] flex-1 whitespace-nowrap rounded-md px-2 text-xs font-medium sm:text-sm',
                splitType === mode.value ? 'bg-background shadow-sm' : 'text-muted-foreground',
              )}
            >
              {mode.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <Button type="button" variant="outline" size="sm" onClick={() => setIncluded(new Set(members.map((m) => m.id)))}>
            Select all
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={() => setIncluded(new Set([meId]))}>
            Only me
          </Button>
          <span className="text-muted-foreground">{participantList.length} of {members.length} included</span>
        </div>

        <ul className="divide-y divide-border rounded-lg border border-border">
          {members.map((m) => {
            const isIn = included.has(m.id);
            const share = splitResult.ok ? splitResult.shares.get(m.id) : undefined;
            return (
              <li key={m.id} className="flex flex-wrap items-center gap-2 px-3 py-2">
                <label className="flex min-h-[40px] flex-1 items-center gap-2">
                  <input
                    type="checkbox"
                    className="h-4 w-4 rounded border-input"
                    checked={isIn}
                    onChange={(e) => {
                      const next = new Set(included);
                      if (e.target.checked) next.add(m.id);
                      else next.delete(m.id);
                      setIncluded(next);
                    }}
                  />
                  <span className="text-sm">{m.name}</span>
                </label>

                {isIn && splitType === 'exact' ? (
                  <Input
                    aria-label={`Amount for ${m.name}`}
                    className="h-9 w-28 text-right tabular"
                    inputMode="decimal"
                    value={exact[m.id] ?? ''}
                    onChange={(e) => setExact({ ...exact, [m.id]: e.target.value })}
                    placeholder="0.00"
                  />
                ) : null}

                {isIn && (splitType === 'percentage' || splitType === 'shares') ? (
                  <Input
                    aria-label={`${splitType === 'percentage' ? 'Percent' : 'Shares'} for ${m.name}`}
                    className="h-9 w-24 text-right tabular"
                    inputMode="decimal"
                    value={weights[m.id] ?? ''}
                    onChange={(e) => setWeights({ ...weights, [m.id]: e.target.value })}
                    placeholder={splitType === 'percentage' ? '%' : '1'}
                  />
                ) : null}

                {splitResult.ok && share !== undefined ? (
                  <span className="w-24 text-right text-sm tabular text-muted-foreground">{formatMinor(share, currency)}</span>
                ) : null}
              </li>
            );
          })}
        </ul>

        {splitType === 'items' ? (
          <div className="space-y-2 rounded-lg border border-border p-3">
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Items</p>
            {items.map((item, index) => (
              <div key={index} className="space-y-2 rounded-md bg-muted/50 p-2">
                <div className="flex gap-2">
                  <Input
                    aria-label={`Item ${index + 1} label`}
                    placeholder="Pizza"
                    value={item.label}
                    onChange={(e) => {
                      const next = [...items];
                      next[index] = { ...item, label: e.target.value };
                      setItems(next);
                    }}
                  />
                  <Input
                    aria-label={`Item ${index + 1} amount`}
                    className="w-28 text-right tabular"
                    inputMode="decimal"
                    placeholder="0.00"
                    value={item.amountText}
                    onChange={(e) => {
                      const next = [...items];
                      next[index] = { ...item, amountText: e.target.value };
                      setItems(next);
                    }}
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={`Remove item ${index + 1}`}
                    onClick={() => setItems(items.filter((_, i) => i !== index))}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
                <div className="flex flex-wrap gap-2">
                  {members.map((m) => {
                    const checked = item.participantIds.includes(m.id);
                    return (
                      <label key={m.id} className="flex items-center gap-1 text-xs">
                        <input
                          type="checkbox"
                          className="h-3.5 w-3.5"
                          checked={checked}
                          onChange={(e) => {
                            const next = [...items];
                            next[index] = {
                              ...item,
                              participantIds: e.target.checked
                                ? [...item.participantIds, m.id]
                                : item.participantIds.filter((id) => id !== m.id),
                            };
                            setItems(next);
                          }}
                        />
                        {m.name}
                      </label>
                    );
                  })}
                </div>
              </div>
            ))}
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setItems([...items, { label: '', amountText: '', participantIds: members.map((m) => m.id) }])}
              >
                <Plus className="h-4 w-4" /> Add item
              </Button>
              <div className="flex items-center gap-2">
                <Label htmlFor="taxText" className="text-xs">Tax / tip</Label>
                <Input id="taxText" className="h-9 w-28 text-right tabular" inputMode="decimal" value={taxText} onChange={(e) => setTaxText(e.target.value)} placeholder="0.00" />
              </div>
            </div>
          </div>
        ) : null}

        <div
          role="status"
          className={cn(
            'rounded-lg px-3 py-2 text-sm',
            splitResult.ok
              ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-200'
              : 'bg-amber-50 text-amber-900 dark:bg-amber-900/30 dark:text-amber-200',
          )}
        >
          {splitResult.ok
            ? `All ${formatMinor(splitResult.sum, currency)} assigned`
            : splitResult.message}
        </div>
      </fieldset>

      <div className="space-y-2">
        <Label htmlFor="notes">Notes (optional)</Label>
        <Textarea id="notes" value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} maxLength={1000} />
      </div>

      <div className="space-y-2">
        <Label htmlFor="receipt">Receipt (optional, image or PDF up to 5 MB)</Label>
        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={fileRef}
            id="receipt"
            type="file"
            accept="image/png,image/jpeg,image/webp,application/pdf"
            className="text-sm"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void uploadReceipt(file);
            }}
          />
          {uploading ? <span className="text-xs text-muted-foreground">Uploading…</span> : null}
          {receiptPath ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-1 text-xs">
              <Paperclip className="h-3 w-3" /> attached
              <button type="button" aria-label="Remove receipt" onClick={() => setReceiptPath(null)}>
                <X className="h-3 w-3" />
              </button>
            </span>
          ) : null}
        </div>
        {uploadError ? <p role="alert" className="text-xs text-destructive">{uploadError}</p> : null}
      </div>

      {mode === 'edit' ? (
        <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-900/30 dark:text-amber-200">
          Saving will change balances for {participantList.length} {participantList.length === 1 ? 'person' : 'people'}.
        </p>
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

      <div className="sticky bottom-16 z-10 flex gap-2 rounded-xl border border-border bg-card/95 p-3 backdrop-blur md:bottom-0">
        <Button type="button" variant="outline" className="flex-1" onClick={() => router.back()}>
          Cancel
        </Button>
        <SubmitButton label={mode === 'edit' ? 'Save changes' : 'Save expense'} pendingLabel="Saving…" disabled={!canSave} className="flex-1" />
      </div>
    </form>
  );
}
