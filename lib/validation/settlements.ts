import { z } from 'zod';
import { amountTextSchema, isoDateSchema, optionalIsoDate, uuidSchema } from './common';

export const METHODS = ['cash', 'upi', 'bank', 'card', 'other'] as const;

export const settlementSchema = z
  .object({
    scope: z.enum(['plan', 'group']),
    planId: uuidSchema.optional(),
    groupId: uuidSchema.optional(),
    fromProfileId: uuidSchema,
    toProfileId: uuidSchema,
    amountText: z.string().trim().min(1, 'Enter an amount.'),
    method: z.enum(METHODS).default('cash'),
    note: z.union([z.string().trim().max(300), z.literal(''), z.undefined()]).transform((v) => (v ? v : null)),
    settledAt: optionalIsoDate,
    clientGeneratedId: uuidSchema.optional(),
  })
  .refine((v) => v.fromProfileId !== v.toProfileId, { message: 'Pick two different people.', path: ['toProfileId'] })
  .refine((v) => (v.scope === 'plan' ? Boolean(v.planId) : Boolean(v.groupId)), {
    message: 'A settlement needs a plan or a group.',
    path: ['scope'],
  })
  .transform((v) => ({ ...v, amountMinor: amountTextSchema.parse(v.amountText) }));

export const settlementIdSchema = z.object({ settlementId: uuidSchema });
export const settlementDateSchema = isoDateSchema.optional();
