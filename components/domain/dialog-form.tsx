'use client';

import type { ReactNode } from 'react';
import { useFormState } from 'react-dom';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { SubmitButton } from './submit-button';
import type { ActionResult } from '@/lib/errors';

const initial: ActionResult = { ok: true };

/** A dialog that wraps a Server Action form, with inline errors and a pending state. */
export function DialogForm({
  trigger,
  title,
  description,
  action,
  children,
  submitLabel,
  pendingLabel,
  className,
}: {
  trigger: ReactNode;
  title: string;
  description?: string;
  action: (prev: ActionResult, formData: FormData) => Promise<ActionResult>;
  children: ReactNode;
  submitLabel: string;
  pendingLabel?: string;
  className?: string;
}) {
  const [state, formAction] = useFormState(action, initial);

  return (
    <Dialog>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className={className}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description ? <DialogDescription>{description}</DialogDescription> : null}
        </DialogHeader>
        <form action={formAction} className="space-y-4">
          {children}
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
          <SubmitButton label={submitLabel} pendingLabel={pendingLabel} className="w-full" />
        </form>
      </DialogContent>
    </Dialog>
  );
}
