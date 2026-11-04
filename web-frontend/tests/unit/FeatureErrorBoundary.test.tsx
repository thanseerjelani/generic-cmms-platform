import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';

import { FeatureErrorBoundary } from '@/error-boundaries/FeatureErrorBoundary';

function BrokenComponent(): JSX.Element {
  throw new Error('Crashing child feature component');
}

function GoodComponent(): JSX.Element {
  return <div>Healthy Feature Component</div>;
}

describe('FeatureErrorBoundary', () => {
  it('renders children when no rendering exception occurs', () => {
    render(
      <MemoryRouter>
        <FeatureErrorBoundary featureName="Good Feature">
          <GoodComponent />
        </FeatureErrorBoundary>
      </MemoryRouter>,
    );

    expect(screen.getByText('Healthy Feature Component')).toBeInTheDocument();
  });

  it('catches rendering crash and displays isolated feature fallback without taking down parent', () => {
    // Suppress console.error during deliberate error test
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});

    render(
      <MemoryRouter>
        <div>
          <nav>Parent Navigation Is Intact</nav>
          <FeatureErrorBoundary featureName="Telemetry Module">
            <BrokenComponent />
          </FeatureErrorBoundary>
        </div>
      </MemoryRouter>,
    );

    // Parent navigation is still rendered
    expect(screen.getByText('Parent Navigation Is Intact')).toBeInTheDocument();

    // Feature error boundary caught the error and rendered fallback
    expect(screen.getByText(/Telemetry Module Execution Error/i)).toBeInTheDocument();
    expect(screen.getByText(/Feature Boundary Isolated/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /retry view/i })).toBeInTheDocument();

    spy.mockRestore();
  });
});
