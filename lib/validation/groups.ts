import { z } from 'zod';
import { currencySchema, uuidSchema } from './common';

export const createGroupSchema = z.object({
  name: z.string().trim().min(1, 'Give the group a name.').max(100, 'Keep it under 100 characters.'),
  description: z.union([z.string().trim().max(500), z.literal(''), z.undefined()]).transform((v) => (v ? v : null)),
  emoji: z.string().trim().max(8).default('🏝️'),
  currency: currencySchema.default('INR'),
  memberIds: z.array(uuidSchema).max(50, 'Free plan supports up to 50 members.').default([]),
});

export const updateGroupSchema = z.object({
  groupId: uuidSchema,
  name: z.string().trim().min(1, 'Give the group a name.').max(100),
  description: z.union([z.string().trim().max(500), z.literal(''), z.undefined()]).transform((v) => (v ? v : null)),
  emoji: z.string().trim().max(8).default('🏝️'),
});

export const groupMemberSchema = z.object({ groupId: uuidSchema, profileId: uuidSchema });
export const groupInviteSchema = z.object({ groupId: uuidSchema, email: z.string().trim().email('That email does not look right.') });
export const groupRoleSchema = z.object({ groupId: uuidSchema, profileId: uuidSchema, role: z.enum(['owner', 'admin', 'member']) });
