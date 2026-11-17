import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';

import { ThemeToggle } from '@/components/common/ThemeToggle';
import { useUIStore } from '@/store/ui.store';

describe('ThemeToggle', () => {
  beforeEach(() => {
    localStorage.clear();
    useUIStore.getState().setTheme('light');
  });

  it('renders segmented light, system, and dark theme controls', () => {
    render(<ThemeToggle />);
    expect(screen.getByRole('group', { name: /color theme/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /light theme/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /system theme/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /dark theme/i })).toBeInTheDocument();
  });

  it('selects dark and system themes from the segmented control', () => {
    render(<ThemeToggle />);

    fireEvent.click(screen.getByRole('button', { name: /dark theme/i }));
    expect(useUIStore.getState().theme).toBe('dark');
    expect(localStorage.getItem('cmms_theme')).toBe('dark');

    fireEvent.click(screen.getByRole('button', { name: /system theme/i }));
    expect(useUIStore.getState().theme).toBe('system');
    expect(localStorage.getItem('cmms_theme')).toBe('system');

    fireEvent.click(screen.getByRole('button', { name: /light theme/i }));
    expect(useUIStore.getState().theme).toBe('light');
    expect(localStorage.getItem('cmms_theme')).toBe('light');
  });
});
