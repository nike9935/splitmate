import { z } from 'zod';
import { amountTextSchema, isoDateSchema, optionalIsoDate, parseJsonField, uuidSchema } from './common';

export const CATEGORIES = ['food', 'travel', 'stay', 'shopping', 'utilities', 'entertainment', 'health', 'other'] as const;
export const SPLIT_TYPES = ['equal', 'exact', 'percentage', 'shares', 'items'] as const;

const participantSchema = z.object({
  profileId: uuidSchema,
  amountText: z.string().trim().default(''),
  weight: z.string().trim().default(''),
});

const itemSchema = z.object({
  label: z.string().trim().min(1, 'Every item needs a label.').max(120),
  amountText: z.string().trim().min(1, 'Every item needs an amount.'),
  participantIds: z.array(uuidSchema).min(1, 'Pick who shared this item.'),
});

export const expensePayloadSchema = z
  .object({
    planId: uuidSchema,
    description: z.string().trim().min(1, 'What was this for?').max(200, 'Keep it under 200 characters.'),
    amountText: z.string().trim().min(1, 'Enter an amount.'),
    category: z.enum(CATEGORIES).default('other'),
    splitType: z.enum(SPLIT_TYPES).default('equal'),
    paidBy: uuidSchema,
    expenseDate: isoDateSchema,
    notes: z.union([z.string().trim().max(1000), z.literal(''), z.undefined()]).transform((v) => (v ? v : null)),
    receiptPath: z.union([z.string().trim().max(300), z.literal(''), z.undefined()]).transform((v) => (v ? v : null)),
    clientGeneratedId: uuidSchema,
    participants: z.array(participantSchema).min(1, 'Pick at least one person.').max(200),
    items: z.array(itemSchema).max(100).default([]),
    taxText: z.string().trim().default(''),
  })
  .transform((value) => ({ ...value, amountMinor: amountTextSchema.parse(value.amountText) }));

export type ExpensePayload = z.infer<typeof expensePayloadSchema>;

export const expenseFormSchema = z.object({ payload: z.preprocess(parseJsonField, expensePayloadSchema) });

export const expenseIdSchema = z.object({ expenseId: uuidSchema });
export const expenseRestoreSchema = z.object({ expenseId: uuidSchema, planId: uuidSchema });
export const expenseDateSchema = optionalIsoDate;
