import { randomBytes, randomUUID } from 'node:crypto';

/** 32-byte base64url token for share links and invites. */
export function newToken(bytes = 32): string {
  return randomBytes(bytes).toString('base64url');
}

export function newUuid(): string {
  return randomUUID();
}

/** Stable key for a form mount, so a double submit creates one row. */
export function newClientGeneratedId(): string {
  return randomUUID();
}

export function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}
