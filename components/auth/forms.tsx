'use client';

import Link from 'next/link';
import { useFormState } from 'react-dom';
import { useState } from 'react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { SubmitButton } from '@/components/domain/submit-button';
import { forgotPasswordAction, loginAction, magicLinkAction, resetPasswordAction, signupAction } from '@/lib/actions/auth';
import type { ActionResult } from '@/lib/errors';

const initial: ActionResult = { ok: true };

function Banner({ state }: { state: ActionResult }) {
  if (!state) return null;
  if (!state.ok) {
    return (
      <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">
        {state.error}
      </p>
    );
  }
  if (state.message) {
    return (
      <p role="status" className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-200">
        {state.message}
      </p>
    );
  }
  return null;
}

function PasswordInput({ id, name, autoComplete }: { id: string; name: string; autoComplete: string }) {
  const [visible, setVisible] = useState(false);
  return (
    <div className="relative">
      <Input id={id} name={name} type={visible ? 'text' : 'password'} autoComplete={autoComplete} required minLength={8} className="pr-16" />
      <button
        type="button"
        onClick={() => setVisible((v) => !v)}
        className="absolute right-2 top-1/2 -translate-y-1/2 rounded px-2 py-1 text-xs text-muted-foreground hover:bg-muted"
        aria-label={visible ? 'Hide password' : 'Show password'}
      >
        {visible ? 'Hide' : 'Show'}
      </button>
    </div>
  );
}

export function LoginForm({ next, notice }: { next: string; notice?: string }) {
  const [state, action] = useFormState(loginAction, initial);
  const [magicState, magicAction] = useFormState(magicLinkAction, initial);

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Welcome back</h1>
        <p className="mt-1 text-sm text-muted-foreground">Log in to see who owes what.</p>
      </div>
      {notice ? <p className="rounded-lg bg-muted px-3 py-2 text-sm">{notice}</p> : null}

      <form action={action} className="space-y-4">
        <input type="hidden" name="next" value={next} />
        <div className="space-y-1">
          <Label htmlFor="email">Email</Label>
          <Input id="email" name="email" type="email" autoComplete="email" required />
        </div>
        <div className="space-y-1">
          <div className="flex items-center justify-between">
            <Label htmlFor="password">Password</Label>
            <Link href="/forgot-password" className="text-xs text-primary hover:underline">
              Forgot?
            </Link>
          </div>
          <PasswordInput id="password" name="password" autoComplete="current-password" />
        </div>
        <Banner state={state} />
        <SubmitButton label="Log in" pendingLabel="Logging in…" className="w-full" />
      </form>

      <div className="space-y-2 border-t border-border pt-4">
        <form action={magicAction} className="space-y-2">
          <Label htmlFor="magic-email" className="text-xs text-muted-foreground">
            Or get a one-time sign-in link
          </Label>
          <div className="flex gap-2">
            <Input id="magic-email" name="email" type="email" placeholder="you@example.com" />
            <SubmitButton label="Send link" pendingLabel="…" variant="outline" />
          </div>
        </form>
        <Banner state={magicState} />
      </div>

      <p className="text-sm text-muted-foreground">
        New here?{' '}
        <Link href="/signup" className="font-medium text-primary hover:underline">
          Create an account
        </Link>
      </p>
    </div>
  );
}

export function SignupForm() {
  const [state, action] = useFormState(signupAction, initial);
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Create your account</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          If a friend already added you by email, everything they recorded shows up automatically.
        </p>
      </div>
      <form action={action} className="space-y-4">
        <div className="space-y-1">
          <Label htmlFor="displayName">Your name</Label>
          <Input id="displayName" name="displayName" autoComplete="name" required maxLength={80} />
        </div>
        <div className="space-y-1">
          <Label htmlFor="email">Email</Label>
          <Input id="email" name="email" type="email" autoComplete="email" required />
        </div>
        <div className="space-y-1">
          <Label htmlFor="password">Password</Label>
          <PasswordInput id="password" name="password" autoComplete="new-password" />
          <p className="text-xs text-muted-foreground">At least 8 characters. Avoid your name or a common password.</p>
        </div>
        <Banner state={state} />
        <SubmitButton label="Create account" pendingLabel="Creating…" className="w-full" />
      </form>
      <p className="text-sm text-muted-foreground">
        Already have an account?{' '}
        <Link href="/login" className="font-medium text-primary hover:underline">
          Log in
        </Link>
      </p>
    </div>
  );
}

export function ForgotPasswordForm() {
  const [state, action] = useFormState(forgotPasswordAction, initial);
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Reset your password</h1>
        <p className="mt-1 text-sm text-muted-foreground">We will email you a link to set a new one.</p>
      </div>
      <form action={action} className="space-y-4">
        <div className="space-y-1">
          <Label htmlFor="email">Email</Label>
          <Input id="email" name="email" type="email" autoComplete="email" required />
        </div>
        <Banner state={state} />
        <SubmitButton label="Send reset link" pendingLabel="Sending…" className="w-full" />
      </form>
      <p className="text-sm text-muted-foreground">
        <Link href="/login" className="font-medium text-primary hover:underline">
          Back to log in
        </Link>
      </p>
    </div>
  );
}

export function ResetPasswordForm() {
  const [state, action] = useFormState(resetPasswordAction, initial);
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Set a new password</h1>
        <p className="mt-1 text-sm text-muted-foreground">Choose something you have not used before.</p>
      </div>
      <form action={action} className="space-y-4">
        <div className="space-y-1">
          <Label htmlFor="password">New password</Label>
          <PasswordInput id="password" name="password" autoComplete="new-password" />
        </div>
        <div className="space-y-1">
          <Label htmlFor="confirmPassword">Confirm password</Label>
          <PasswordInput id="confirmPassword" name="confirmPassword" autoComplete="new-password" />
        </div>
        <Banner state={state} />
        <SubmitButton label="Save password" pendingLabel="Saving…" className="w-full" />
      </form>
    </div>
  );
}
