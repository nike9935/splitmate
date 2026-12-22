import 'server-only';
import { logger } from './logger';
import { appUrl } from './env';

export interface EmailInput {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

/**
 * Fire-and-forget email. If RESEND_API_KEY is absent we log the message and
 * carry on — email must never fail the action that triggered it.
 */
export async function sendEmail(input: EmailInput): Promise<void> {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.EMAIL_FROM ?? 'SplitMate <no-reply@example.com>';
  if (!apiKey) {
    logger.info('email skipped (no RESEND_API_KEY)', { to: input.to, subject: input.subject, text: input.text });
    return;
  }
  try {
    const { Resend } = await import('resend');
    const resend = new Resend(apiKey);
    await resend.emails.send({ from, to: input.to, subject: input.subject, text: input.text, html: input.html });
  } catch (error) {
    logger.warn('email send failed', { to: input.to, error: error instanceof Error ? error.message : String(error) });
  }
}

export function inviteEmail(params: { inviterName: string; targetName: string; token: string; what: string }): EmailInput['text'] {
  return `${params.inviterName} added you to ${params.what} on SplitMate — sign up to see what you owe.\n\n${appUrl(`/invite/${params.token}`)}\n\nFree to use. Your data stays in your own Supabase project.`;
}
