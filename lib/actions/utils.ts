import { ZodError } from 'zod';
import { ActionResult, ValidationError, fieldErrorsFromZod } from '../errors';

export function str(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === 'string' ? value : '';
}

export function bool(formData: FormData, key: string): boolean {
  const value = formData.get(key);
  return value === 'on' || value === 'true' || value === '1';
}

export function list(formData: FormData, key: string): string[] {
  return formData
    .getAll(key)
    .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
    .map((v) => v.trim());
}

export function json(formData: FormData, key: string): unknown {
  const raw = formData.get(key);
  if (typeof raw !== 'string') return undefined;
  try {
    return JSON.parse(raw);
  } catch {
    throw new ValidationError('That form was malformed. Please try again.');
  }
}

/** Turn a ZodError into our ValidationError so the action wrapper reports fields. */
export function fromZod(error: unknown): never {
  if (error instanceof ZodError) {
    throw new ValidationError('Please fix the highlighted fields.', fieldErrorsFromZod(error.issues));
  }
  throw error;
}

export function ok(message?: string): ActionResult {
  return message ? { ok: true, message } : { ok: true };
}
