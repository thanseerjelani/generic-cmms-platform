import type { Role } from '@/types/api';

export const BUILT_IN_ROLE_RANK: Record<string, number> = {
  ADMIN: 1,
  MANAGER: 2,
  SUPERVISOR: 3,
  TECHNICIAN: 4,
  OPERATOR: 4,
};

/**
 * Deterministically sorts roles in hierarchy order:
 * 1. ADMIN
 * 2. MANAGER
 * 3. SUPERVISOR
 * 4. TECHNICIAN
 * 5. Custom roles (alphabetically sorted by name)
 */
export function sortRoles(rolesList: Role[]): Role[] {
  return [...rolesList].sort((a, b) => {
    const rankA = BUILT_IN_ROLE_RANK[a.code] ?? 999;
    const rankB = BUILT_IN_ROLE_RANK[b.code] ?? 999;
    if (rankA !== rankB) {
      return rankA - rankB;
    }
    return a.name.localeCompare(b.name);
  });
}

