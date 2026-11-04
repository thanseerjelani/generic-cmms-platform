import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';

import { ThemeToggle } from '@/components/common/ThemeToggle';
import { useUIStore } from '@/store/ui.store';

describe('ThemeToggle', () => {
  beforeEach(() => {
    localStorage.clear();
    useUIStore.getState().setTheme('light');
  });

  it('renders theme toggle button with accessible aria-label', () => {
    render(<ThemeToggle />);
    const button = screen.getByRole('button', { name: /click for dark theme/i });
    expect(button).toBeInTheDocument();
  });

  it('cycles from light to dark to system theme on consecutive clicks', () => {
    render(<ThemeToggle />);

    // Click 1: light -> dark
    const button = screen.getByRole('button', { name: /click for dark theme/i });
    fireEvent.click(button);
    expect(useUIStore.getState().theme).toBe('dark');
    expect(localStorage.getItem('cmms_theme')).toBe('dark');

    // Click 2: dark -> system
    fireEvent.click(screen.getByRole('button', { name: /click for system theme/i }));
    expect(useUIStore.getState().theme).toBe('system');
    expect(localStorage.getItem('cmms_theme')).toBe('system');

    // Click 3: system -> light
    fireEvent.click(screen.getByRole('button', { name: /click for light theme/i }));
    expect(useUIStore.getState().theme).toBe('light');
    expect(localStorage.getItem('cmms_theme')).toBe('light');
  });
});
