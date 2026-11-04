import { fireEvent, render, screen } from '@testing-library/react';
import { BrowserRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';

import { GlobalHeader } from '@/components/navigation/GlobalHeader';
import type { CurrentUser } from '@/types/api';

describe('GlobalHeader Component', () => {
  const mockUserSingleRole: CurrentUser = {
    id: 'usr-1',
    user_code: 'USR-0001',
    email: 'supervisor@plant.com',
    full_name: 'Jane Supervisor',
    roles: ['SUPERVISOR'],
    organization_id: 'org-1',
    status: 'ACTIVE',
  };

  const mockUserMultiRole: CurrentUser = {
    id: 'usr-2',
    user_code: 'USR-0002',
    email: 'dual@plant.com',
    full_name: 'Alex Lead',
    roles: ['MANAGER', 'SUPERVISOR'],
    organization_id: 'org-1',
    status: 'ACTIVE',
  };

  const renderHeader = (props: Partial<Parameters<typeof GlobalHeader>[0]> = {}) => {
    const defaultProps = {
      user: mockUserSingleRole,
      isMobileMenuOpen: false,
      onToggleMobileMenu: vi.fn(),
      onLogout: vi.fn(),
      organizationName: 'Precision Metalworks',
      environment: 'ON-PREMISES',
      ...props,
    };

    return {
      ...render(
        <BrowserRouter>
          <GlobalHeader {...defaultProps} />
        </BrowserRouter>,
      ),
      props: defaultProps,
    };
  };

  it('renders authentic deployment label and real organization name without fake enterprise claims', () => {
    renderHeader({ organizationName: 'Apex Industrial', environment: 'ON-PREMISES' });

    // Must show genuine environment and organization name
    expect(screen.getByText('ON-PREMISES')).toBeInTheDocument();
    expect(screen.getByText('Apex Industrial')).toBeInTheDocument();

    // Must NOT contain fabricated licensing claims
    expect(screen.queryByText(/ENTERPRISE ACTIVE/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/LICENSE/i)).not.toBeInTheDocument();
  });

  it('renders single role correctly in header and profile menu', () => {
    renderHeader({ user: mockUserSingleRole });

    // Single role displayed concisely
    expect(screen.getAllByText(/Supervisor/i)[0]).toBeInTheDocument();
    expect(screen.queryByText(/\+/)).not.toBeInTheDocument();
  });

  it('renders multi-role indicator (+1) without assuming a single primary role', () => {
    renderHeader({ user: mockUserMultiRole });

    // Shows first role and +1 count indicator for remaining roles
    expect(screen.getAllByText(/Manager/i)[0]).toBeInTheDocument();
    expect(screen.getByText('+1')).toBeInTheDocument();

    // Open UserProfileMenu
    const menuTrigger = screen.getByRole('button', { name: /user account menu/i });
    fireEvent.click(menuTrigger);

    // Both roles must be visible in the profile menu
    expect(screen.getAllByText('MANAGER').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('SUPERVISOR')).toBeInTheDocument();
    expect(screen.getByText(/Assigned Roles \(2\)/i)).toBeInTheDocument();
  });

  it('meets mobile menu accessibility requirements (44px target, aria-expanded, aria-controls)', () => {
    const onToggleMobileMenu = vi.fn();
    const { rerender } = render(
      <BrowserRouter>
        <GlobalHeader
          user={mockUserSingleRole}
          isMobileMenuOpen={false}
          onToggleMobileMenu={onToggleMobileMenu}
          onLogout={vi.fn()}
        />
      </BrowserRouter>,
    );

    const mobileBtn = screen.getByRole('button', { name: /open navigation menu/i });
    expect(mobileBtn).toHaveAttribute('aria-expanded', 'false');
    expect(mobileBtn).toHaveAttribute('aria-controls', 'mobile-navigation-drawer');
    expect(mobileBtn.className).toContain('min-h-[44px]');
    expect(mobileBtn.className).toContain('min-w-[44px]');

    fireEvent.click(mobileBtn);
    expect(onToggleMobileMenu).toHaveBeenCalledTimes(1);

    // When drawer is open
    rerender(
      <BrowserRouter>
        <GlobalHeader
          user={mockUserSingleRole}
          isMobileMenuOpen={true}
          onToggleMobileMenu={onToggleMobileMenu}
          onLogout={vi.fn()}
        />
      </BrowserRouter>,
    );

    const openBtn = screen.getByRole('button', { name: /close navigation menu/i });
    expect(openBtn).toHaveAttribute('aria-expanded', 'true');
  });

  it('ensures sign out is accessible at every viewport size via UserProfileMenu', () => {
    const onLogout = vi.fn();
    renderHeader({ onLogout });

    // Open profile menu (which is accessible on mobile and desktop)
    const menuTrigger = screen.getByRole('button', { name: /user account menu/i });
    fireEvent.click(menuTrigger);

    // Profile menu Sign out button
    const signOutBtn = screen.getAllByRole('button', { name: /sign out/i });
    expect(signOutBtn.length).toBeGreaterThan(0);

    // Click sign out inside the menu
    const menuSignOut = signOutBtn.find((btn) => btn.closest('[role="menu"]'));
    expect(menuSignOut).toBeDefined();
    fireEvent.click(menuSignOut!);

    expect(onLogout).toHaveBeenCalledTimes(1);
  });
});
