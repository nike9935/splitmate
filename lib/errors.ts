import { ZodError } from 'zod';

export type ActionResult = { ok: true; message?: string; data?: unknown } | { ok: false; error: string; fieldErrors?: Record<string, string> };

export class AppError extends Error {
  readonly code: string;
  readonly status: number;
  readonly fieldErrors?: Record<string, string>;
  constructor(code: string, message: string, status = 400, fieldErrors?: Record<string, string>) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.status = status;
    this.fieldErrors = fieldErrors;
  }
}

export class UnauthorizedError extends AppError {
  constructor(message = 'Please log in to continue.') {
    super('unauthorized', message, 401);
  }
}

export class ForbiddenError extends AppError {
  constructor(message = 'You do not have access to that.') {
    super('forbidden', message, 403);
  }
}

export class NotFoundError extends AppError {
  constructor(message = 'Not found.') {
    super('not_found', message, 404);
  }
}

export class ValidationError extends AppError {
  constructor(message: string, fieldErrors?: Record<string, string>) {
    super('validation_error', message, 422, fieldErrors);
  }
}

/** Convert anything thrown inside an action into a user-safe result. */
export function toActionResult(error: unknown): ActionResult {
  if (error instanceof ZodError) {
    return {
      ok: false,
      error: 'Please fix the highlighted fields.',
      fieldErrors: fieldErrorsFromZod(error.issues),
    };
  }
  if (error instanceof AppError) {
    return { ok: false, error: error.message, fieldErrors: error.fieldErrors };
  }
  if (error && typeof error === 'object' && 'code' in error) {
    const code = String((error as { code: unknown }).code);
    // Postgres / PostgREST error codes we can translate for humans.
    const map: Record<string, string> = {
      '23505': 'That already exists.',
      '42501': 'You do not have permission to do that.',
      '23514': 'That value is not allowed.',
      '22023': 'That value is not valid.',
      P0002: 'That record no longer exists.',
    };
    if (map[code]) return { ok: false, error: map[code] as string };
  }
  const message = error instanceof Error ? error.message : 'Something went wrong. Please try again.';
  return { ok: false, error: message };
}

export function fieldErrorsFromZod(issues: { path: (string | number)[]; message: string }[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of issues) {
    const key = issue.path.join('.') || 'form';
    if (!out[key]) out[key] = issue.message;
  }
  return out;
}
