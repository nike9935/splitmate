import { z } from 'zod';
import { currencySchema, optionalIsoDate, uuidSchema } from './common';

export const createPlanSchema = z
  .object({
    groupId: uuidSchema.optional(),
    name: z.string().trim().min(1, 'Give the plan a name.').max(120, 'Keep it under 120 characters.'),
    description: z.union([z.string().trim().max(500), z.literal(''), z.undefined()]).transform((v) => (v ? v : null)),
    currency: currencySchema.default('INR'),
    startDate: optionalIsoDate,
    endDate: optionalIsoDate,
    memberIds: z.array(uuidSchema).min(1, 'Add at least one member.').max(50).default([]),
  })
  .refine((v) => !v.startDate || !v.endDate || v.endDate >= v.startDate, {
    message: 'The end date cannot be before the start date.',
    path: ['endDate'],
  });

export const updatePlanSchema = z
  .object({
    planId: uuidSchema,
    name: z.string().trim().min(1, 'Give the plan a name.').max(120),
    description: z.union([z.string().trim().max(500), z.literal(''), z.undefined()]).transform((v) => (v ? v : null)),
    startDate: optionalIsoDate,
    endDate: optionalIsoDate,
    simplifyDebts: z.boolean().default(true),
  })
  .refine((v) => !v.startDate || !v.endDate || v.endDate >= v.startDate, {
    message: 'The end date cannot be before the start date.',
    path: ['endDate'],
  });

export const planMemberSchema = z.object({ planId: uuidSchema, profileId: uuidSchema });
export const planStatusSchema = z.object({ planId: uuidSchema, status: z.enum(['active', 'settled', 'archived']) });
export const planDeleteSchema = z.object({ planId: uuidSchema, confirmation: z.string().trim().min(1) });
