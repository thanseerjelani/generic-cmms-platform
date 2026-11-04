import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { GlobalErrorBoundary } from '@/error-boundaries/GlobalErrorBoundary';

function BrokenRootComponent(): JSX.Element {
  throw new Error('Fatal root crash in component tree');
}

describe('GlobalErrorBoundary', () => {
  it('renders children normally when healthy', () => {
    render(
      <GlobalErrorBoundary>
        <div>Application Root Healthy</div>
      </GlobalErrorBoundary>,
    );

    expect(screen.getByText('Application Root Healthy')).toBeInTheDocument();
  });

  it('catches fatal exception and presents safe recovery controls', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});

    render(
      <GlobalErrorBoundary>
        <BrokenRootComponent />
      </GlobalErrorBoundary>,
    );

    expect(screen.getByText('Critical System Error')).toBeInTheDocument();
    expect(screen.getByText(/Application Invariant Protection/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /try again/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /reload application/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /sign in/i })).toBeInTheDocument();

    spy.mockRestore();
  });
});
