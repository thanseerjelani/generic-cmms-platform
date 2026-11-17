import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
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

  const renderHeader = (
    props: Partial<Parameters<typeof GlobalHeader>[0]> = {},
    initialPath = '/',
  ) => {
    const defaultProps = {
      user: mockUserSingleRole,
      isMobileMenuOpen: false,
      onToggleMobileMenu: vi.fn(),
      onLogout: vi.fn(),
      ...props,
    };

    return {
      ...render(
        <MemoryRouter initialEntries={[initialPath]}>
          <GlobalHeader {...defaultProps} />
        </MemoryRouter>,
      ),
      props: defaultProps,
    };
  };

  it('renders dynamic page title from the active route instead of org/environment labels', () => {
    renderHeader({}, '/invitations');

    expect(screen.getByRole('heading', { level: 1, name: 'Employee Invitations' })).toBeInTheDocument();
    expect(screen.queryByText(/ON-PREMISES/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Acme Global/i)).not.toBeInTheDocument();
  });

  it('renders dashboard title on the root route', () => {
    renderHeader({}, '/');
    expect(screen.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeInTheDocument();
  });

  it('renders theme toggle, notifications, fullscreen, and profile controls without QR scan', () => {
    renderHeader();

    expect(screen.getByRole('group', { name: /color theme/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /light theme/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /system theme/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /dark theme/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /notifications/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /enter full screen/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /user account menu/i })).toBeInTheDocument();
    expect(screen.queryByLabelText(/qr/i)).not.toBeInTheDocument();
  });

  it('opens notifications menu and links to the notifications page', () => {
    renderHeader();

    fireEvent.click(screen.getByRole('button', { name: /notifications/i }));
    expect(screen.getByText('No notifications')).toBeInTheDocument();

    const viewAll = screen.getByRole('link', { name: /view all notifications/i });
    expect(viewAll).toHaveAttribute('href', '/notifications');
  });

  it('shows role badge inside the profile menu, not in the header chrome', () => {
    renderHeader({ user: mockUserSingleRole });

    expect(screen.queryByText('Supervisor')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /user account menu/i }));
    expect(screen.getByText('Supervisor')).toBeInTheDocument();
  });

  it('shows primary role badge for multi-role users in the profile menu', () => {
    renderHeader({ user: mockUserMultiRole });

    fireEvent.click(screen.getByRole('button', { name: /user account menu/i }));
    expect(screen.getByText('Manager')).toBeInTheDocument();
    expect(screen.getByText('My Account')).toBeInTheDocument();
  });

  it('meets mobile menu accessibility requirements (44px target, aria-expanded, aria-controls)', () => {
    const onToggleMobileMenu = vi.fn();
    const { rerender } = render(
      <MemoryRouter>
        <GlobalHeader
          user={mockUserSingleRole}
          isMobileMenuOpen={false}
          onToggleMobileMenu={onToggleMobileMenu}
          onLogout={vi.fn()}
        />
      </MemoryRouter>,
    );

    const mobileBtn = screen.getByRole('button', { name: /open navigation menu/i });
    expect(mobileBtn).toHaveAttribute('aria-expanded', 'false');
    expect(mobileBtn).toHaveAttribute('aria-controls', 'mobile-navigation-drawer');
    expect(mobileBtn.className).toContain('min-h-[44px]');
    expect(mobileBtn.className).toContain('min-w-[44px]');

    fireEvent.click(mobileBtn);
    expect(onToggleMobileMenu).toHaveBeenCalledTimes(1);

    rerender(
      <MemoryRouter>
        <GlobalHeader
          user={mockUserSingleRole}
          isMobileMenuOpen={true}
          onToggleMobileMenu={onToggleMobileMenu}
          onLogout={vi.fn()}
        />
      </MemoryRouter>,
    );

    const openBtn = screen.getByRole('button', { name: /close navigation menu/i });
    expect(openBtn).toHaveAttribute('aria-expanded', 'true');
  });

  it('ensures sign out is accessible via UserProfileMenu', () => {
    const onLogout = vi.fn();
    renderHeader({ onLogout });

    const menuTrigger = screen.getByRole('button', { name: /user account menu/i });
    fireEvent.click(menuTrigger);

    const signOutBtn = screen.getByRole('menuitem', { name: /sign out/i });
    fireEvent.click(signOutBtn);

    expect(onLogout).toHaveBeenCalledTimes(1);
  });
});
