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

/**
 * Format bytes into human readable binary units (B, KB, MB, GB).
 */
export function formatBytes(bytes: number): string {
  if (bytes <= 0 || isNaN(bytes)) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Returns true when the given string matches a standard UUID format.
 */
export function isUuid(value: string | null | undefined): boolean {
  if (!value) return false;
  return UUID_REGEX.test(value.trim());
}


