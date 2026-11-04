import { describe, expect, it } from 'vitest';

import {
  formatShiftTime,
  formatWorkingDays,
  getRoleBadgeClass,
  getUserStatusBadgeClass,
} from '@/features/users/utils/userDetails.utils';

describe('userDetails.utils', () => {
  describe('formatWorkingDays', () => {
    it('returns "Days unassigned" when days array is empty or undefined', () => {
      expect(formatWorkingDays(undefined)).toBe('Days unassigned');
      expect(formatWorkingDays([])).toBe('Days unassigned');
    });

    it('formats day indices correctly', () => {
      expect(formatWorkingDays([1, 2, 3, 4, 5])).toBe('Mon, Tue, Wed, Thu, Fri');
      expect(formatWorkingDays([6, 7])).toBe('Sat, Sun');
      expect(formatWorkingDays([1, 8])).toBe('Mon, Day 8');
    });
  });

  describe('formatShiftTime', () => {
    it('returns empty string when start or end time is missing', () => {
      expect(formatShiftTime(undefined, '17:00:00')).toBe('');
      expect(formatShiftTime('08:00:00', undefined)).toBe('');
    });

    it('formats regular shifts without midnight crossing', () => {
      expect(formatShiftTime('08:00:00', '17:00:00', false)).toBe('08:00 – 17:00');
    });

    it('formats shifts that cross midnight with indicator', () => {
      expect(formatShiftTime('22:00:00', '06:00:00', true)).toBe('22:00 – 06:00 (+1 day)');
    });
  });

  describe('getRoleBadgeClass', () => {
    it('returns primary styling for system roles', () => {
      expect(getRoleBadgeClass(true)).toContain('text-primary');
    });

    it('returns indigo styling for custom roles', () => {
      expect(getRoleBadgeClass(false)).toContain('text-indigo-600');
    });
  });

  describe('getUserStatusBadgeClass', () => {
    it('returns appropriate styling for each status', () => {
      expect(getUserStatusBadgeClass('ACTIVE')).toContain('text-success');
      expect(getUserStatusBadgeClass('SUSPENDED')).toContain('text-warning');
      expect(getUserStatusBadgeClass('DISABLED')).toContain('text-destructive');
      expect(getUserStatusBadgeClass('DEACTIVATED')).toContain('text-destructive');
      expect(getUserStatusBadgeClass('UNKNOWN')).toContain('text-muted-foreground');
    });
  });
});

