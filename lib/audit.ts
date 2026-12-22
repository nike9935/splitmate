import 'server-only';
import { adminClient } from './supabase/admin';
import { logger } from './logger';

export type AuditActorType = 'user' | 'admin' | 'system';

export interface AuditInput {
  actorType: AuditActorType;
  actorId: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  before?: unknown;
  after?: unknown;
  ip?: string | null;
  userAgent?: string | null;
}

function jsonSafe(value: unknown): unknown {
  if (value === undefined) return null;
  return JSON.parse(JSON.stringify(value, (_k, v) => (typeof v === 'bigint' ? v.toString() : v)));
}

/** Every admin and destructive action writes one of these. Never throws. */
export async function writeAudit(input: AuditInput): Promise<void> {
  try {
    const { error } = await adminClient().from('audit_logs').insert({
      actor_type: input.actorType,
      actor_id: input.actorId,
      action: input.action,
      entity_type: input.entityType,
      entity_id: input.entityId ?? null,
      before_data: jsonSafe(input.before),
      after_data: jsonSafe(input.after),
      ip: input.ip ?? null,
      user_agent: input.userAgent ?? null,
    });
    if (error) logger.error('audit insert failed', { error: error.message, action: input.action });
  } catch (error) {
    logger.error('audit insert threw', { error: error instanceof Error ? error.message : String(error) });
  }
}

export interface NotificationInput {
  profileId: string;
  type: string;
  title: string;
  body?: string;
  link?: string;
}

export async function notify(notifications: NotificationInput[]): Promise<void> {
  if (notifications.length === 0) return;
  try {
    const { error } = await adminClient().from('notifications').insert(
      notifications.map((n) => ({
        profile_id: n.profileId,
        type: n.type,
        title: n.title,
        body: n.body ?? null,
        link: n.link ?? null,
      })),
    );
    if (error) logger.warn('notification insert failed', { error: error.message });
  } catch (error) {
    logger.warn('notification insert threw', { error: error instanceof Error ? error.message : String(error) });
  }
}
