import type { UserRole } from '../../../store/auth.store';

export const ALLOWED_MOBILE_ROLE = 'TECHNICIAN' as const;

/**
 * Restricts mobile app access strictly to accounts with the TECHNICIAN role.
 */
export function hasTechnicianMobileAccess(roles?: Array<UserRole | string> | null): boolean {
  if (!Array.isArray(roles) || roles.length === 0) {
    return false;
  }

  return roles.some((role) => {
    const code = typeof role === 'string' ? role : role?.code;
    return code?.toUpperCase() === ALLOWED_MOBILE_ROLE;
  });
}
