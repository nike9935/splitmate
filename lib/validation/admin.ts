import { z } from 'zod';
import { currencySchema, requiredEmail, uuidSchema } from './common';

export const adminUserUpdateSchema = z.object({
  profileId: uuidSchema,
  displayName: z.string().trim().min(1).max(80),
  email: z.union([requiredEmail, z.literal(''), z.undefined()]).transform((v) => (v ? v : null)),
  phone: z.union([z.string().trim().max(20), z.literal(''), z.undefined()]).transform((v) => (v ? v : null)),
  isVerified: z.boolean().default(false),
  isActive: z.boolean().default(true),
  isPlaceholder: z.boolean().default(false),
  isAdmin: z.boolean().default(false),
  adminRole: z.enum(['super_admin', 'support']).nullable().default(null),
  defaultCurrency: currencySchema.default('INR'),
});

export const adminCreateUserSchema = z.object({
  displayName: z.string().trim().min(1, 'Name is required.').max(80),
  email: requiredEmail,
  password: z.string().min(8, 'Use at least 8 characters.').optional(),
  isVerified: z.boolean().default(true),
  isAdmin: z.boolean().default(false),
  adminRole: z.enum(['super_admin', 'support']).nullable().default(null),
});

export const adminDeactivateSchema = z.object({ profileId: uuidSchema, active: z.boolean() });
export const adminMergeSchema = z.object({ loserId: uuidSchema, survivorId: uuidSchema });
export const adminDeleteSchema = z.object({ profileId: uuidSchema, confirmation: z.string().trim().min(1) });
export const adminSettingSchema = z.object({ key: z.string().trim().min(1).max(60), value: z.unknown() });
export const adminExpenseSchema = z.object({
  expenseId: uuidSchema,
  description: z.string().trim().min(1).max(200),
  amountText: z.string().trim().min(1),
  category: z.enum(['food', 'travel', 'stay', 'shopping', 'utilities', 'entertainment', 'health', 'other']),
});
