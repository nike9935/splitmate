import { z } from 'zod';
import { optionalEmail, uuidSchema } from './common';

export const addFriendSchema = z.object({
  name: z.string().trim().min(1, 'A name is required.').max(80, 'Keep it under 80 characters.'),
  email: optionalEmail,
  phone: z.union([z.string().trim().max(20), z.literal(''), z.undefined()]).transform((v) => (v ? v : null)),
  sendInvite: z.boolean().default(false),
});

export const friendSearchSchema = z.object({
  query: z.string().trim().max(80).default(''),
});

export const friendshipIdSchema = z.object({ friendshipId: uuidSchema });

export type AddFriendInput = z.infer<typeof addFriendSchema>;
