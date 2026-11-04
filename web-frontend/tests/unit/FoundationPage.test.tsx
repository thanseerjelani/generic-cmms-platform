/**
 * Smoke test for the FoundationPage component.
 *
 * Verifies the page renders correctly in the Vitest + jsdom environment with
 * React Testing Library. No network requests or router context are needed.
 */
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { FoundationPage } from '@/features/foundation/pages/FoundationPage';

describe('FoundationPage', () => {
  it('renders the CMMS Platform heading', () => {
    render(<FoundationPage />);
    expect(screen.getByRole('heading', { name: /CMMS Platform/i })).toBeInTheDocument();
  });

  it('shows the Milestone 0 foundation badge', () => {
    render(<FoundationPage />);
    expect(screen.getByText(/Milestone 0/i)).toBeInTheDocument();
  });

  it('lists key stack labels', () => {
    render(<FoundationPage />);
    expect(screen.getByText('React 18')).toBeInTheDocument();
    expect(screen.getByText('Tailwind CSS v3')).toBeInTheDocument();
    expect(screen.getByText('TypeScript')).toBeInTheDocument();
  });
});
