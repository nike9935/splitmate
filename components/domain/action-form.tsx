'use client';

import type { ReactNode } from 'react';
import { useFormState } from 'react-dom';
import type { ActionResult } from '@/lib/errors';
import { cn } from '@/lib/utils';
import { SubmitButton } from './submit-button';

const initial: ActionResult = { ok: true };

/**
 * Thin wrapper around a Server Action with inline field/form errors, a success
 * message and a pending state. Progressive enhancement: it works without JS.
 */
export function ActionForm({
  action,
  children,
  submitLabel = 'Save',
  pendingLabel,
  className,
  footer,
  showSubmit = true,
  variant = 'default',
  size = 'default',
  buttonClassName,
  bannerClassName,
}: {
  action: (prev: ActionResult, formData: FormData) => Promise<ActionResult>;
  children?: ReactNode;
  submitLabel?: string;
  pendingLabel?: string;
  className?: string;
  footer?: ReactNode;
  showSubmit?: boolean;
  variant?: 'default' | 'secondary' | 'outline' | 'ghost' | 'destructive';
  size?: 'default' | 'sm' | 'lg';
  buttonClassName?: string;
  bannerClassName?: string;
}) {
  const [state, formAction] = useFormState(action, initial);

  return (
    <form action={formAction} className={cn('space-y-4', className)}>
      {children}
      {state && !state.ok ? (
        <p role="alert" className={cn('rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive', bannerClassName)}>
          {state.error}
        </p>
      ) : null}
      {state && state.ok && state.message ? (
        <p role="status" className={cn('rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-200', bannerClassName)}>
          {state.message}
        </p>
      ) : null}
      {footer ? <div className="flex flex-wrap items-center gap-2">{footer}</div> : null}
      {showSubmit ? (
        <SubmitButton label={submitLabel} pendingLabel={pendingLabel} variant={variant} size={size} className={buttonClassName} />
      ) : null}
    </form>
  );
}

/** A compact one-click form for toggles, deletes and other single-value actions. */
export function InlineActionForm({
  action,
  fields,
  label,
  variant = 'ghost',
  size = 'sm',
  confirm,
  className,
  icon,
}: {
  action: (prev: ActionResult, formData: FormData) => Promise<ActionResult>;
  fields: Record<string, string>;
  label: string;
  variant?: 'default' | 'secondary' | 'outline' | 'ghost' | 'destructive';
  size?: 'default' | 'sm' | 'lg';
  confirm?: string;
  className?: string;
  icon?: ReactNode;
}) {
  const [state, formAction] = useFormState(action, initial);
  return (
    <form
      action={formAction}
      className={cn('inline-flex flex-col gap-1', className)}
      onSubmit={(event) => {
        if (confirm && !window.confirm(confirm)) event.preventDefault();
      }}
    >
      {Object.entries(fields).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      <SubmitButton label={label} pendingLabel="…" variant={variant} size={size} className="whitespace-nowrap">
        {icon}
      </SubmitButton>
      {state && !state.ok ? (
        <span role="alert" className="text-xs text-destructive">
          {state.error}
        </span>
      ) : null}
    </form>
  );
}
