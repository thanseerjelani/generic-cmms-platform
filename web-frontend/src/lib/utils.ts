/**
 * Shared utility for conditional Tailwind class merging.
 *
 * Combines clsx (conditional class logic) with tailwind-merge (deduplication
 * of conflicting Tailwind classes). Import this from any component that needs
 * to merge class names conditionally.
 *
 * Usage:
 *   import { cn } from '@/lib/utils';
 *   <div className={cn('base-class', condition && 'conditional-class', className)} />
 */
import { type ClassValue, clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

/**
 * Format a role code or identifier into a human-readable display name.
 * e.g., 'ADMIN' -> 'Admin', 'MANAGER' -> 'Manager', 'SUPERVISOR' -> 'Supervisor',
 * 'TECHNICIAN' -> 'Technician'
 */
export function formatRoleName(codeOrName: string): string {
  if (!codeOrName) return '';
  const upper = codeOrName.trim().toUpperCase();
  const builtInMap: Record<string, string> = {
    ADMIN: 'Admin',
    MANAGER: 'Manager',
    SUPERVISOR: 'Supervisor',
    TECHNICIAN: 'Technician',
    OPERATOR: 'Operator',
  };
  if (builtInMap[upper]) {
    return builtInMap[upper];
  }
  // If already mixed case (like custom role "Reliability Specialist"), return as-is
  if (/[a-z]/.test(codeOrName) && !codeOrName.includes('_')) {
    return codeOrName;
  }
  // Title case snake_case strings
  return codeOrName
    .split('_')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(' ');
}

/**
 * Format an ISO date string to a human-readable date representation.
 */
export function formatDate(dateString: string | null | undefined): string {
  if (!dateString) return '—';
  try {
    const d = new Date(dateString);
    if (isNaN(d.getTime())) return dateString;
    return new Intl.DateTimeFormat('en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    }).format(d);
  } catch {
    return dateString;
  }
}


