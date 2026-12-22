export type AdminRole = 'super_admin' | 'support';

export const ROLE_WEIGHT: Record<'member' | 'admin' | 'owner', number> = { member: 1, admin: 2, owner: 3 };

export function atLeast(role: string, minimum: 'member' | 'admin' | 'owner'): boolean {
  const weight = ROLE_WEIGHT[(role as 'member' | 'admin' | 'owner') ?? 'member'] ?? 0;
  return weight >= ROLE_WEIGHT[minimum];
}

export function isSuperAdmin(profile: { is_admin: boolean; admin_role: AdminRole | null }): boolean {
  return profile.is_admin && profile.admin_role === 'super_admin';
}

export function canManageAdmins(profile: { is_admin: boolean; admin_role: AdminRole | null }): boolean {
  return isSuperAdmin(profile);
}

/** Destructive admin operations (delete user, merge profiles) are super-admin only. */
export function canDestroy(profile: { is_admin: boolean; admin_role: AdminRole | null }): boolean {
  return isSuperAdmin(profile);
}

export function canEditSensitive(profile: { is_admin: boolean; admin_role: AdminRole | null }): boolean {
  return profile.is_admin && (profile.admin_role === 'super_admin' || profile.admin_role === 'support');
}
