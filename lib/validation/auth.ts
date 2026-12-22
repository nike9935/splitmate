import { z } from 'zod';
import { requiredEmail } from './common';

export const passwordSchema = z
  .string()
  .min(8, 'Use at least 8 characters.')
  .max(72, 'Keep it under 72 characters.');

export const signupSchema = z.object({
  displayName: z.string().trim().min(1, 'Tell us your name.').max(80, 'Keep it under 80 characters.'),
  email: requiredEmail,
  password: passwordSchema,
});

export const loginSchema = z.object({
  email: requiredEmail,
  password: z.string().min(1, 'Enter your password.'),
});

export const forgotPasswordSchema = z.object({ email: requiredEmail });

export const resetPasswordSchema = z.object({
  password: passwordSchema,
  confirmPassword: passwordSchema,
}).refine((v) => v.password === v.confirmPassword, { message: 'Passwords do not match.', path: ['confirmPassword'] });

export type SignupInput = z.infer<typeof signupSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
