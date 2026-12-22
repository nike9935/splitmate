import { z } from 'zod';
import { parseAmountToMinor } from '../domain/money';

export const uuidSchema = z.string().uuid('That identifier is not valid.');

export const currencySchema = z
  .string()
  .trim()
  .length(3)
  .transform((v) => v.toUpperCase())
  .refine((v) => /^[A-Z]{3}$/.test(v), 'Use a 3-letter currency code.');

export const nameSchema = z.string().trim().min(1, 'This is required.').max(80, 'Keep it under 80 characters.');

export const optionalEmail = z
  .union([z.string().trim().email('That email does not look right.'), z.literal(''), z.undefined()])
  .transform((v) => (v === '' || v === undefined ? null : v.toLowerCase()));

export const requiredEmail = z.string().trim().toLowerCase().email('That email does not look right.');

/** Money arrives as text from the form and leaves as bigint minor units. */
export const amountTextSchema = z
  .string()
  .trim()
  .min(1, 'Enter an amount.')
  .superRefine((value, ctx) => {
    try {
      parseAmountToMinor(value);
    } catch (error) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: error instanceof Error ? error.message : 'Invalid amount.' });
    }
  })
  .transform((value) => parseAmountToMinor(value));

export const isoDateSchema = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date like 2026-12-22.')
  .refine((v) => !Number.isNaN(Date.parse(v)), 'That date is not valid.');

export const optionalIsoDate = z.union([isoDateSchema, z.literal(''), z.undefined()]).transform((v) => (v ? v : null));

export function parseJsonField<T>(raw: unknown): unknown {
  if (typeof raw !== 'string') return raw;
  try {
    return JSON.parse(raw);
  } catch {
    return raw;
  }
}
