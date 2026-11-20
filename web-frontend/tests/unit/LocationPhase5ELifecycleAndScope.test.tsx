/**
 * Comprehensive Unit and Integration Tests for Location Lifecycle Operations,
 * Subtree Management & User Location Scope Administration (Phase 5E).
 */

import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

import { useAuthStore } from '@/store/auth.store';
import { LocationDetailsHeader } from '@/features/locations/components/LocationDetailsHeader';
import { LocationLifecycleDialog } from '@/features/locations/components/dialogs/LocationLifecycleDialog';
import { LocationSubtreeActionDialog } from '@/features/locations/components/dialogs/LocationSubtreeActionDialog';
import { LocationPicker } from '@/features/locations/components/LocationPicker';
import { UserLocationScopeTab } from '@/features/users/components/details/UserLocationScopeTab';
import { ManageUserLocationScopeModal } from '@/features/users/components/details/dialogs/ManageUserLocationScopeModal';
import { UserDetailsTabs } from '@/features/users/components/details/UserDetailsTabs';
import { UserDetailsPage } from '@/features/users/pages/UserDetailsPage';
import type {
  LocationDetail,
  LocationTreeNode,
  SubtreeDryRunOut,
  SubtreeExecuteOut,
  UserLocationScopesOut,
} from '@/features/locations/types/location.types';
import type { CurrentUser, UserDetail } from '@/types/api';

// ── Mock Axios Client ────────────────────────────────────────────────────────

const { mockApiClient } = vi.hoisted(() => {
  const client = {
    get: vi.fn(),
    post: vi.fn(),
    put: vi.fn(),
    patch: vi.fn(),
    delete: vi.fn(),
  };
  return { mockApiClient: client };
});

vi.mock('@/lib/axios/client', () => ({
  apiClient: mockApiClient,
  default: mockApiClient,
}));

// ── Test Fixtures ────────────────────────────────────────────────────────────

const LOCATION_1_ID = '11111111-1111-1111-1111-111111111111';
const LOCATION_2_ID = '22222222-2222-2222-2222-222222222222';
const USER_1_ID = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const USER_2_ID = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
const ORG_ID = '99999999-9999-9999-9999-999999999999';

const baseActiveLocation: LocationDetail = {
  id: LOCATION_1_ID,
  location_code: 'PLANT-01',
  name: 'Main Processing Plant',
  location_type_id: 'type-plant',
  type_code: 'PLANT',
  type_name: 'Industrial Plant',
  parent_location_id: null,
  status: 'ACTIVE',
  sort_order: 1,
  version: 3,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-02T00:00:00Z',
  breadcrumbs: [],
  teams: [],
  attachments: [],
};

const baseInactiveLocation: LocationDetail = {
  ...baseActiveLocation,
  status: 'INACTIVE',
  version: 4,
};

const baseArchivedLocation: LocationDetail = {
  ...baseActiveLocation,
  status: 'ARCHIVED',
  version: 5,
};

const testUser: UserDetail = {
  id: USER_2_ID,
  user_code: 'USR-002',
  email: 'tech@example.com',
  full_name: 'Jane Technician',
  mobile_number: null,
  employee_id: null,
  department_id: null,
  status: 'ACTIVE',
  force_password_change: false,
  email_verified_at: null,
  activated_at: null,
  last_login_at: null,
  organization_id: ORG_ID,
  roles: [],
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
};

const mockDryRunSuccess: SubtreeDryRunOut = {
  root_location_id: LOCATION_1_ID,
  root_location_code: 'PLANT-01',
  root_location_name: 'Main Processing Plant',
  operation_type: 'DEACTIVATE_SUBTREE',
  current_root_status: 'ACTIVE',
  current_root_version: 3,
  snapshot_hash: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
  generated_at: '2026-11-17T12:00:00Z',
  total_nodes_discovered: 3,
  total_nodes_to_change: 2,
  total_nodes_unchanged: 1,
  total_blockers: 0,
  can_execute: true,
  nodes: [
    {
      id: LOCATION_1_ID,
      location_code: 'PLANT-01',
      name: 'Main Processing Plant',
      location_type_code: 'PLANT',
      parent_location_id: null,
      depth: 1,
      current_status: 'ACTIVE',
      proposed_status: 'INACTIVE',
      will_change: true,
      current_version: 3,
      blockers: [],
    },
    {
      id: LOCATION_2_ID,
      location_code: 'AREA-01',
      name: 'Packaging Area',
      location_type_code: 'AREA',
      parent_location_id: LOCATION_1_ID,
      depth: 2,
      current_status: 'ACTIVE',
      proposed_status: 'INACTIVE',
      will_change: true,
      current_version: 1,
      blockers: [],
    },
  ],
  blockers: [],
};

const mockDryRunBlocked: SubtreeDryRunOut = {
  ...mockDryRunSuccess,
  total_blockers: 1,
  can_execute: false,
  nodes: [
    {
      ...mockDryRunSuccess.nodes[0],
      blockers: [
        {
          location_id: LOCATION_1_ID,
          location_code: 'PLANT-01',
          blocker_code: 'LOCATION_BLOCKED_BY_DEPENDENCIES',
          message: 'Active work orders exist on equipment in this location',
          category: 'DEPENDENCY',
          metadata: {},
        },
      ],
    },
  ],
  blockers: [
    {
      location_id: LOCATION_1_ID,
      location_code: 'PLANT-01',
      blocker_code: 'LOCATION_BLOCKED_BY_DEPENDENCIES',
      message: 'Active work orders exist on equipment in this location',
      category: 'DEPENDENCY',
      metadata: {},
    },
  ],
};

const mockSubtreeExecuteSuccess: SubtreeExecuteOut = {
  operation_id: '99999999-9999-9999-9999-999999999999',
  root_location_id: LOCATION_1_ID,
  operation_type: 'DEACTIVATE_SUBTREE',
  total_nodes_discovered: 3,
  locations_changed: 2,
  locations_unchanged: 1,
  final_root_status: 'INACTIVE',
  executed_at: '2026-11-17T12:01:00Z',
  affected_location_ids: [LOCATION_1_ID, LOCATION_2_ID],
  audit_event_count: 2,
};

// ── Query Client Wrapper Helper ──────────────────────────────────────────────

function createTestQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
        staleTime: 0,
      },
      mutations: {
        retry: false,
      },
    },
  });
}

function renderWithClient(ui: React.ReactElement, queryClient = createTestQueryClient()) {
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
}

// ── Test Suites ──────────────────────────────────────────────────────────────

describe('Phase 5E: Lifecycle Operations, Subtree Management & User Location Scopes', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAuthStore.setState({
      user: {
        id: USER_1_ID,
        user_code: 'ADM-001',
        email: 'admin@example.com',
        first_name: 'Admin',
        last_name: 'User',
        full_name: 'Admin User',
        status: 'ACTIVE',
        organization_id: ORG_ID,
        roles: ['ADMIN'],
        effective_permissions: [
          'locations.read',
          'locations.update',
          'locations.move',
          'locations.deactivate',
          'locations.reactivate',
          'locations.archive',
          'locations.deactivate_subtree',
          'locations.archive_subtree',
          'locations.manage_scopes',
          'users.read',
        ],
      } as CurrentUser,
      isAuthenticated: true,
      hasPermission: (perm: string) =>
        [
          'locations.read',
          'locations.update',
          'locations.move',
          'locations.deactivate',
          'locations.reactivate',
          'locations.archive',
          'locations.deactivate_subtree',
          'locations.archive_subtree',
          'locations.manage_scopes',
          'users.read',
        ].includes(perm),
    });
  });

  afterEach(() => {
    cleanup();
  });

  // ───────────────────────────────────────────────────────────────────────────
  // 1. Individual Lifecycle Tests
  // ───────────────────────────────────────────────────────────────────────────

  describe('1. Individual Lifecycle Actions & State-Aware Controls', () => {
    it('renders Deactivate and Deactivate Subtree buttons when location is ACTIVE', () => {
      render(
        <MemoryRouter>
          <LocationDetailsHeader
            location={baseActiveLocation}
            canEdit={true}
            canMove={true}
            canDeactivate={true}
            canReactivate={true}
            canArchive={true}
            canDeactivateSubtree={true}
            canArchiveSubtree={true}
            onOpenEdit={vi.fn()}
            onOpenMove={vi.fn()}
            onOpenDeactivate={vi.fn()}
            onOpenReactivate={vi.fn()}
            onOpenArchive={vi.fn()}
            onOpenSubtreeDeactivate={vi.fn()}
            onOpenSubtreeArchive={vi.fn()}
          />
        </MemoryRouter>,
      );

      expect(screen.getByTestId('header-deactivate-btn')).toBeInTheDocument();
      expect(screen.getByTestId('header-deactivate-subtree-btn')).toBeInTheDocument();
      expect(screen.queryByTestId('header-reactivate-btn')).not.toBeInTheDocument();
      expect(screen.queryByTestId('header-archive-btn')).not.toBeInTheDocument();
      expect(screen.queryByTestId('header-archive-subtree-btn')).not.toBeInTheDocument();
    });

    it('renders Reactivate, Archive, and Archive Subtree buttons when location is INACTIVE', () => {
      render(
        <MemoryRouter>
          <LocationDetailsHeader
            location={baseInactiveLocation}
            canEdit={true}
            canMove={true}
            canDeactivate={true}
            canReactivate={true}
            canArchive={true}
            canDeactivateSubtree={true}
            canArchiveSubtree={true}
            onOpenEdit={vi.fn()}
            onOpenMove={vi.fn()}
            onOpenDeactivate={vi.fn()}
            onOpenReactivate={vi.fn()}
            onOpenArchive={vi.fn()}
            onOpenSubtreeDeactivate={vi.fn()}
            onOpenSubtreeArchive={vi.fn()}
          />
        </MemoryRouter>,
      );

      expect(screen.getByTestId('header-reactivate-btn')).toBeInTheDocument();
      expect(screen.getByTestId('header-archive-btn')).toBeInTheDocument();
      expect(screen.getByTestId('header-archive-subtree-btn')).toBeInTheDocument();
      expect(screen.queryByTestId('header-deactivate-btn')).not.toBeInTheDocument();
      expect(screen.queryByTestId('header-deactivate-subtree-btn')).not.toBeInTheDocument();
    });

    it('renders no lifecycle mutation controls when location is ARCHIVED', () => {
      render(
        <MemoryRouter>
          <LocationDetailsHeader
            location={baseArchivedLocation}
            canEdit={true}
            canMove={true}
            canDeactivate={true}
            canReactivate={true}
            canArchive={true}
            canDeactivateSubtree={true}
            canArchiveSubtree={true}
            onOpenEdit={vi.fn()}
            onOpenMove={vi.fn()}
            onOpenDeactivate={vi.fn()}
            onOpenReactivate={vi.fn()}
            onOpenArchive={vi.fn()}
            onOpenSubtreeDeactivate={vi.fn()}
            onOpenSubtreeArchive={vi.fn()}
          />
        </MemoryRouter>,
      );

      expect(screen.queryByTestId('header-deactivate-btn')).not.toBeInTheDocument();
      expect(screen.queryByTestId('header-reactivate-btn')).not.toBeInTheDocument();
      expect(screen.queryByTestId('header-archive-btn')).not.toBeInTheDocument();
      expect(screen.queryByTestId('header-deactivate-subtree-btn')).not.toBeInTheDocument();
      expect(screen.queryByTestId('header-archive-subtree-btn')).not.toBeInTheDocument();
    });

    it('submits exact expected version and reason on Deactivate confirmation', async () => {
      const user = userEvent.setup();
      mockApiClient.post.mockResolvedValueOnce({
        data: { ...baseActiveLocation, status: 'INACTIVE', version: 4 },
      });
      const onSuccess = vi.fn();
      const onClose = vi.fn();

      renderWithClient(
        <LocationLifecycleDialog
          isOpen={true}
          onClose={onClose}
          location={baseActiveLocation}
          action="DEACTIVATE"
          onSuccess={onSuccess}
        />,
      );

      expect(screen.getByText(/Deactivate Location: Main Processing Plant/i)).toBeInTheDocument();
      expect(screen.getByText(/v3/i)).toBeInTheDocument();

      const reasonInput = screen.getByTestId('lifecycle-reason-input');
      await user.type(reasonInput, 'Scheduled seasonal shutdown');

      const confirmBtn = screen.getByRole('button', { name: /Deactivate Location/i });
      await user.click(confirmBtn);

      await waitFor(() => {
        expect(mockApiClient.post).toHaveBeenCalledWith(
          `/locations/${LOCATION_1_ID}/deactivate`,
          {
            version: 3,
            reason: 'Scheduled seasonal shutdown',
          },
        );
      });
      expect(onSuccess).toHaveBeenCalled();
      expect(onClose).toHaveBeenCalled();
    });

    it('submits exact version payload on Reactivate confirmation', async () => {
      const user = userEvent.setup();
      mockApiClient.post.mockResolvedValueOnce({
        data: { ...baseInactiveLocation, status: 'ACTIVE', version: 5 },
      });
      const onSuccess = vi.fn();

      renderWithClient(
        <LocationLifecycleDialog
          isOpen={true}
          onClose={vi.fn()}
          location={baseInactiveLocation}
          action="REACTIVATE"
          onSuccess={onSuccess}
        />,
      );

      expect(screen.getByText(/Reactivate Location: Main Processing Plant/i)).toBeInTheDocument();

      const confirmBtn = screen.getByRole('button', { name: /Reactivate Location/i });
      await user.click(confirmBtn);

      await waitFor(() => {
        expect(mockApiClient.post).toHaveBeenCalledWith(
          `/locations/${LOCATION_1_ID}/reactivate`,
          { version: 4 },
        );
      });
      expect(onSuccess).toHaveBeenCalled();
    });

    it('submits exact version and reason on Archive confirmation', async () => {
      const user = userEvent.setup();
      mockApiClient.post.mockResolvedValueOnce({
        data: { ...baseInactiveLocation, status: 'ARCHIVED', version: 5 },
      });
      const onSuccess = vi.fn();

      renderWithClient(
        <LocationLifecycleDialog
          isOpen={true}
          onClose={vi.fn()}
          location={baseInactiveLocation}
          action="ARCHIVE"
          onSuccess={onSuccess}
        />,
      );

      expect(screen.getByText(/Archive Location: Main Processing Plant/i)).toBeInTheDocument();

      const reasonInput = screen.getByTestId('lifecycle-reason-input');
      await user.type(reasonInput, 'Facility decommissioned');

      const confirmBtn = screen.getByRole('button', { name: /Archive Location/i });
      await user.click(confirmBtn);

      await waitFor(() => {
        expect(mockApiClient.post).toHaveBeenCalledWith(
          `/locations/${LOCATION_1_ID}/archive`,
          {
            version: 4,
            reason: 'Facility decommissioned',
          },
        );
      });
      expect(onSuccess).toHaveBeenCalled();
    });

    it('surfaces LOCATION_HAS_ACTIVE_CHILDREN blocker error accurately', async () => {
      const user = userEvent.setup();
      mockApiClient.post.mockRejectedValueOnce({
        isAxiosError: true,
        response: {
          status: 409,
          data: {
            error_code: 'LOCATION_HAS_ACTIVE_CHILDREN',
            message: 'Cannot deactivate location because it has active child locations.',
          },
        },
      });

      renderWithClient(
        <LocationLifecycleDialog
          isOpen={true}
          onClose={vi.fn()}
          location={baseActiveLocation}
          action="DEACTIVATE"
        />,
      );

      const confirmBtn = screen.getByTestId('confirm-dialog-confirm');
      await user.click(confirmBtn);

      await waitFor(() => {
        expect(screen.getByTestId('lifecycle-error-alert')).toBeInTheDocument();
      });
      expect(
        screen.getByText(/Cannot deactivate this location because active child locations exist/i),
      ).toBeInTheDocument();
    });

    it('surfaces PARENT_NOT_ACTIVE blocker on reactivation conflict', async () => {
      const user = userEvent.setup();
      mockApiClient.post.mockRejectedValueOnce({
        isAxiosError: true,
        response: {
          status: 409,
          data: {
            error_code: 'PARENT_NOT_ACTIVE',
            message: 'Parent location is not active.',
          },
        },
      });

      renderWithClient(
        <LocationLifecycleDialog
          isOpen={true}
          onClose={vi.fn()}
          location={baseInactiveLocation}
          action="REACTIVATE"
        />,
      );

      const confirmBtn = screen.getByTestId('confirm-dialog-confirm');
      await user.click(confirmBtn);

      await waitFor(() => {
        expect(screen.getByTestId('lifecycle-error-alert')).toBeInTheDocument();
      });
      expect(
        screen.getByText(/Cannot reactivate this location because its parent location is not active/i),
      ).toBeInTheDocument();
    });

    it('surfaces CHILDREN_NOT_ARCHIVED blocker on archive conflict', async () => {
      const user = userEvent.setup();
      mockApiClient.post.mockRejectedValueOnce({
        isAxiosError: true,
        response: {
          status: 409,
          data: {
            error_code: 'CHILDREN_NOT_ARCHIVED',
            message: 'Some child locations are not archived.',
          },
        },
      });

      renderWithClient(
        <LocationLifecycleDialog
          isOpen={true}
          onClose={vi.fn()}
          location={baseInactiveLocation}
          action="ARCHIVE"
        />,
      );

      const confirmBtn = screen.getByTestId('confirm-dialog-confirm');
      await user.click(confirmBtn);

      await waitFor(() => {
        expect(screen.getByTestId('lifecycle-error-alert')).toBeInTheDocument();
      });
      expect(
        screen.getByText(/Cannot archive this location because some child locations are not archived/i),
      ).toBeInTheDocument();
    });

    it('handles optimistic concurrency conflict without silent retry', async () => {
      const user = userEvent.setup();
      mockApiClient.post.mockRejectedValueOnce({
        isAxiosError: true,
        response: {
          status: 409,
          data: {
            error_code: 'LOCATION_LIFECYCLE_CONFLICT',
            message: 'Location version conflict. Current version is 4.',
          },
        },
      });

      renderWithClient(
        <LocationLifecycleDialog
          isOpen={true}
          onClose={vi.fn()}
          location={baseActiveLocation}
          action="DEACTIVATE"
        />,
      );

      const confirmBtn = screen.getByTestId('confirm-dialog-confirm');
      await user.click(confirmBtn);

      await waitFor(() => {
        expect(screen.getByTestId('lifecycle-error-alert')).toBeInTheDocument();
      });
      expect(
        screen.getByText(/Location version conflict/i),
      ).toBeInTheDocument();
      // Verify no second automatic retry call was made
      expect(mockApiClient.post).toHaveBeenCalledTimes(1);
    });
  });

  // ───────────────────────────────────────────────────────────────────────────
  // 2. Subtree Lifecycle Tests
  // ───────────────────────────────────────────────────────────────────────────

  describe('2. Subtree Lifecycle Dry-Run & Atomic Execution', () => {
    it('executes dry-run preview automatically on dialog opening and displays metrics', async () => {
      mockApiClient.post.mockResolvedValueOnce({ data: mockDryRunSuccess });

      renderWithClient(
        <LocationSubtreeActionDialog
          isOpen={true}
          onClose={vi.fn()}
          location={baseActiveLocation}
          operation="DEACTIVATE_SUBTREE"
        />,
      );

      await waitFor(() => {
        expect(mockApiClient.post).toHaveBeenCalledWith(
          `/locations/${LOCATION_1_ID}/deactivate-subtree/dry-run`,
          {},
          expect.anything(),
        );
      });

      // Verify header and metrics
      expect(screen.getByText(/Subtree Deactivation: Main Processing Plant/i)).toBeInTheDocument();
      expect(screen.getByText('3')).toBeInTheDocument(); // Discovered nodes
      expect(screen.getByText('2')).toBeInTheDocument(); // Will change
      expect(screen.getByText('0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef')).toBeInTheDocument();
      expect(screen.getByText(/Subtree Verified:/i)).toBeInTheDocument();
      expect(screen.getByTestId('subtree-confirm-execute-btn')).toBeEnabled();
    });

    it('disables execution and surfaces blockers when can_execute is false', async () => {
      mockApiClient.post.mockResolvedValueOnce({ data: mockDryRunBlocked });

      renderWithClient(
        <LocationSubtreeActionDialog
          isOpen={true}
          onClose={vi.fn()}
          location={baseActiveLocation}
          operation="DEACTIVATE_SUBTREE"
        />,
      );

      await waitFor(() => {
        expect(screen.getByText(/Execution Blocked:/i)).toBeInTheDocument();
      });

      expect(screen.getByText(/1 blocking condition/i)).toBeInTheDocument();
      expect(screen.getByText(/LOCATION_BLOCKED_BY_DEPENDENCIES/i)).toBeInTheDocument();
      expect(screen.getByTestId('subtree-confirm-execute-btn')).toBeDisabled();
    });

    it('submits exact expected_root_version, snapshot_hash, and confirm: true on execution', async () => {
      const user = userEvent.setup();
      mockApiClient.post
        .mockResolvedValueOnce({ data: mockDryRunSuccess }) // dry-run
        .mockResolvedValueOnce({ data: mockSubtreeExecuteSuccess }); // execute

      const onSuccess = vi.fn();
      const onClose = vi.fn();

      renderWithClient(
        <LocationSubtreeActionDialog
          isOpen={true}
          onClose={onClose}
          location={baseActiveLocation}
          operation="DEACTIVATE_SUBTREE"
          onSuccess={onSuccess}
        />,
      );

      await waitFor(() => {
        expect(screen.getByTestId('subtree-confirm-execute-btn')).toBeEnabled();
      });

      const reasonInput = screen.getByTestId('subtree-reason-input');
      await user.type(reasonInput, 'Bulk line maintenance');

      const executeBtn = screen.getByTestId('subtree-confirm-execute-btn');
      await user.click(executeBtn);

      await waitFor(() => {
        expect(mockApiClient.post).toHaveBeenCalledWith(
          `/locations/${LOCATION_1_ID}/deactivate-subtree/execute`,
          {
            expected_root_version: 3,
            snapshot_hash: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
            confirm: true,
            reason: 'Bulk line maintenance',
          },
        );
      });
      expect(onSuccess).toHaveBeenCalledWith(mockSubtreeExecuteSuccess);
      expect(onClose).toHaveBeenCalled();
    });

    it('discards preview and requires fresh dry-run on 409 hash mismatch / concurrency conflict', async () => {
      const user = userEvent.setup();
      mockApiClient.post
        .mockResolvedValueOnce({ data: mockDryRunSuccess })
        .mockRejectedValueOnce({
          isAxiosError: true,
          response: {
            status: 409,
            data: {
              message: 'Snapshot hash mismatch: subtree state or dependencies changed since dry-run. Please perform a fresh dry-run.',
            },
          },
        });

      renderWithClient(
        <LocationSubtreeActionDialog
          isOpen={true}
          onClose={vi.fn()}
          location={baseActiveLocation}
          operation="DEACTIVATE_SUBTREE"
        />,
      );

      await waitFor(() => {
        expect(screen.getByTestId('subtree-confirm-execute-btn')).toBeEnabled();
      });

      await user.click(screen.getByTestId('subtree-confirm-execute-btn'));

      await waitFor(() => {
        expect(screen.getByTestId('subtree-error-alert')).toBeInTheDocument();
      });

      expect(
        screen.getByText(/Concurrency conflict: Snapshot hash mismatch/i),
      ).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Run Fresh Dry-Run Preview/i })).toBeInTheDocument();
      // Execute button should now be disabled because preview was discarded
      expect(screen.getByTestId('subtree-confirm-execute-btn')).toBeDisabled();
    });
  });

  // ───────────────────────────────────────────────────────────────────────────
  // 3. User Location Scope Tests
  // ───────────────────────────────────────────────────────────────────────────

  describe('3. User Location Scope Administration', () => {
    it('displays GLOBAL ACCESS badge and unrestricted explanation for global user', async () => {
      const globalScope: UserLocationScopesOut = {
        user_id: USER_2_ID,
        scope_mode: 'GLOBAL',
        scopes: [],
        scope_count: 0,
      };
      mockApiClient.get.mockResolvedValueOnce({ data: globalScope });

      renderWithClient(
        <UserLocationScopeTab user={testUser} isSelf={false} />,
      );

      await waitFor(() => {
        expect(screen.getByTestId('scope-mode-badge')).toBeInTheDocument();
      });

      expect(screen.getByText(/GLOBAL ACCESS/i)).toBeInTheDocument();
      expect(
        screen.getByText(/This user has unrestricted, organization-wide location access/i),
      ).toBeInTheDocument();
      expect(screen.queryByText(/Assigned Hierarchy Roots/i)).not.toBeInTheDocument();
    });

    it('displays RESTRICTED ACCESS badge, root count, and assigned roots table', async () => {
      const restrictedScope: UserLocationScopesOut = {
        user_id: USER_2_ID,
        scope_mode: 'RESTRICTED',
        scopes: [
          {
            location_id: LOCATION_1_ID,
            location_code: 'PLANT-01',
            location_name: 'Main Processing Plant',
            location_type: 'PLANT',
            status: 'ACTIVE',
          },
          {
            location_id: LOCATION_2_ID,
            location_code: 'AREA-01',
            location_name: 'Packaging Area',
            location_type: 'AREA',
            status: 'ACTIVE',
          },
        ],
        scope_count: 2,
      };
      mockApiClient.get.mockResolvedValueOnce({ data: restrictedScope });

      renderWithClient(
        <UserLocationScopeTab user={testUser} isSelf={false} />,
      );

      await waitFor(() => {
        expect(screen.getByTestId('scope-mode-badge')).toBeInTheDocument();
      });

      expect(screen.getByText(/RESTRICTED ACCESS \(2 Roots\)/i)).toBeInTheDocument();
      expect(
        screen.getByText(/Automatic Descendant Inheritance:/i),
      ).toBeInTheDocument();
      expect(screen.getByTestId(`scope-root-row-${LOCATION_1_ID}`)).toBeInTheDocument();
      expect(screen.getByTestId(`scope-root-row-${LOCATION_2_ID}`)).toBeInTheDocument();
    });

    it('disables Manage Scope and renders self-scope warning when viewing own profile', async () => {
      const globalScope: UserLocationScopesOut = {
        user_id: USER_1_ID,
        scope_mode: 'GLOBAL',
        scopes: [],
        scope_count: 0,
      };
      mockApiClient.get.mockResolvedValueOnce({ data: globalScope });

      const selfUser: UserDetail = {
        ...testUser,
        id: USER_1_ID,
        user_code: 'ADM-001',
      };

      renderWithClient(
        <UserLocationScopeTab user={selfUser} isSelf={true} />,
      );

      await waitFor(() => {
        expect(screen.getByTestId('manage-scope-btn')).toBeDisabled();
      });

      expect(
        screen.getByText(/Platform security policies strictly prevent administrators from modifying their own location scope/i),
      ).toBeInTheDocument();
    });

    it('submits atomic GLOBAL scope replacement payload: { scope_mode: "GLOBAL", location_ids: [] }', async () => {
      const user = userEvent.setup();
      const currentScope: UserLocationScopesOut = {
        user_id: USER_2_ID,
        scope_mode: 'RESTRICTED',
        scopes: [
          {
            location_id: LOCATION_1_ID,
            location_code: 'PLANT-01',
            location_name: 'Main Processing Plant',
            location_type: 'PLANT',
            status: 'ACTIVE',
          },
        ],
        scope_count: 1,
      };
      mockApiClient.put.mockResolvedValueOnce({
        data: {
          user_id: USER_2_ID,
          scope_mode: 'GLOBAL',
          scopes: [],
          scope_count: 0,
        },
      });

      const onSuccess = vi.fn();
      const onClose = vi.fn();

      renderWithClient(
        <ManageUserLocationScopeModal
          isOpen={true}
          onClose={onClose}
          user={testUser}
          currentScope={currentScope}
          isSelf={false}
          onSuccess={onSuccess}
        />,
      );

      // Select Global Access radio
      const globalRadio = screen.getByTestId('scope-mode-global-radio');
      await user.click(globalRadio);

      const saveBtn = screen.getByTestId('save-location-scopes-btn');
      await user.click(saveBtn);

      await waitFor(() => {
        expect(mockApiClient.put).toHaveBeenCalledWith(
          `/users/${USER_2_ID}/location-scopes`,
          {
            scope_mode: 'GLOBAL',
            location_ids: [],
          },
        );
      });
      expect(onSuccess).toHaveBeenCalled();
      expect(onClose).toHaveBeenCalled();
    });

    it('rejects saving RESTRICTED scope when 0 locations are selected', async () => {
      const user = userEvent.setup();
      const currentScope: UserLocationScopesOut = {
        user_id: USER_2_ID,
        scope_mode: 'GLOBAL',
        scopes: [],
        scope_count: 0,
      };

      renderWithClient(
        <ManageUserLocationScopeModal
          isOpen={true}
          onClose={vi.fn()}
          user={testUser}
          currentScope={currentScope}
          isSelf={false}
        />,
      );

      // Switch to RESTRICTED mode (starts with 0 roots)
      const restrictedRadio = screen.getByTestId('scope-mode-restricted-radio');
      await user.click(restrictedRadio);

      const saveBtn = screen.getByTestId('save-location-scopes-btn');
      await user.click(saveBtn);

      expect(
        screen.getByText(/At least one location root must be assigned when scope is RESTRICTED/i),
      ).toBeInTheDocument();
      expect(mockApiClient.put).not.toHaveBeenCalled();
    });

    it('prohibits self-scope modification and blocks modal submission', async () => {
      const currentScope: UserLocationScopesOut = {
        user_id: USER_1_ID,
        scope_mode: 'GLOBAL',
        scopes: [],
        scope_count: 0,
      };

      const selfUser: UserDetail = {
        ...testUser,
        id: USER_1_ID,
      };

      renderWithClient(
        <ManageUserLocationScopeModal
          isOpen={true}
          onClose={vi.fn()}
          user={selfUser}
          currentScope={currentScope}
          isSelf={true}
        />,
      );

      expect(
        screen.getByText(/Backend security policy prohibits administrators from modifying their own location access scope/i),
      ).toBeInTheDocument();

      const saveBtn = screen.getByTestId('save-location-scopes-btn');
      expect(saveBtn).toBeDisabled();
      expect(mockApiClient.put).not.toHaveBeenCalled();
    });
  });

  // ───────────────────────────────────────────────────────────────────────────
  // 4. User Details Page Integration Tests
  // ───────────────────────────────────────────────────────────────────────────

  describe('4. User Details Page Tab Integration', () => {
    it('renders Location Scope tab when actor possesses locations.manage_scopes', () => {
      render(
        <UserDetailsTabs
          activeTab="overview"
          onTabChange={vi.fn()}
          teamCount={2}
          canManageScopes={true}
        />,
      );

      expect(screen.getByTestId('tab-location-scope')).toBeInTheDocument();
    });

    it('does NOT render Location Scope tab when canManageScopes is false', () => {
      render(
        <UserDetailsTabs
          activeTab="overview"
          onTabChange={vi.fn()}
          teamCount={2}
          canManageScopes={false}
        />,
      );

      expect(screen.queryByTestId('tab-location-scope')).not.toBeInTheDocument();
    });
  });

  // ───────────────────────────────────────────────────────────────────────────
  // 5. LocationPicker Selection Policy & Non-Active Status Eligibility
  // ───────────────────────────────────────────────────────────────────────────

  describe('5. LocationPicker Selection Policy & Non-Active Status Eligibility', () => {
    const mockTreeNodes: LocationTreeNode[] = [
      {
        id: 'tree-loc-active',
        location_code: 'ACTIVE-01',
        name: 'Active Facility',
        location_type_id: 'type-facility',
        type_code: 'FACILITY',
        type_name: 'Facility',
        status: 'ACTIVE',
        sort_order: 1,
        has_children: false,
        children: [],
      },
      {
        id: 'tree-loc-inactive',
        location_code: 'INACT-01',
        name: 'Inactive Warehouse',
        location_type_id: 'type-warehouse',
        type_code: 'WAREHOUSE',
        type_name: 'Warehouse',
        status: 'INACTIVE',
        sort_order: 2,
        has_children: false,
        children: [],
      },
      {
        id: 'tree-loc-archived',
        location_code: 'ARCH-01',
        name: 'Archived Site',
        location_type_id: 'type-site',
        type_code: 'SITE',
        type_name: 'Site',
        status: 'ARCHIVED',
        sort_order: 3,
        has_children: false,
        children: [],
      },
    ];

    it('rejects INACTIVE and ARCHIVED nodes when allowAnyStatus is omitted or false (default parent picker)', async () => {
      const user = userEvent.setup();
      mockApiClient.get.mockResolvedValueOnce({ data: mockTreeNodes });
      const onSelect = vi.fn();
      const onClose = vi.fn();

      renderWithClient(
        <LocationPicker
          isOpen={true}
          onClose={onClose}
          onSelect={onSelect}
          title="Select Parent Location"
        />,
      );

      await waitFor(() => {
        expect(screen.getByText('Active Facility')).toBeInTheDocument();
      });

      expect(screen.getByText('Inactive Warehouse')).toBeInTheDocument();
      expect(screen.getByText('Archived Site')).toBeInTheDocument();

      // INACTIVE and ARCHIVED nodes have reasons displayed
      expect(screen.getByText('Location is INACTIVE')).toBeInTheDocument();
      expect(screen.getByText('Location is ARCHIVED')).toBeInTheDocument();

      // Clicking inactive node should not select it
      await user.click(screen.getByText('Inactive Warehouse'));
      const selectBtn = screen.getByRole('button', { name: 'Select Location' });
      expect(selectBtn).toBeDisabled();

      // Clicking active node should enable selection button
      await user.click(screen.getByText('Active Facility'));
      expect(selectBtn).not.toBeDisabled();

      await user.click(selectBtn);
      expect(onSelect).toHaveBeenCalledWith({
        id: 'tree-loc-active',
        name: 'Active Facility',
        location_code: 'ACTIVE-01',
        type_code: 'FACILITY',
        status: 'ACTIVE',
      });
      expect(onClose).toHaveBeenCalled();
    });

    it('permits selecting ACTIVE, INACTIVE, and ARCHIVED nodes when allowAnyStatus={true}', async () => {
      const user = userEvent.setup();
      mockApiClient.get.mockResolvedValueOnce({ data: mockTreeNodes });
      const onSelect = vi.fn();
      const onClose = vi.fn();

      renderWithClient(
        <LocationPicker
          isOpen={true}
          onClose={onClose}
          onSelect={onSelect}
          allowAnyStatus={true}
          title="Select Location Scope Root"
        />,
      );

      await waitFor(() => {
        expect(screen.getByText('Active Facility')).toBeInTheDocument();
      });

      // No "Location is INACTIVE" or "Location is ARCHIVED" rejection pills
      expect(screen.queryByText('Location is INACTIVE')).not.toBeInTheDocument();
      expect(screen.queryByText('Location is ARCHIVED')).not.toBeInTheDocument();

      // Clicking INACTIVE node selects it
      await user.click(screen.getByText('Inactive Warehouse'));
      const selectBtn = screen.getByRole('button', { name: 'Select Location' });
      expect(selectBtn).not.toBeDisabled();

      await user.click(selectBtn);
      expect(onSelect).toHaveBeenCalledWith({
        id: 'tree-loc-inactive',
        name: 'Inactive Warehouse',
        location_code: 'INACT-01',
        type_code: 'WAREHOUSE',
        status: 'INACTIVE',
      });
      expect(onClose).toHaveBeenCalled();
    });

    it('ManageUserLocationScopeModal adds non-active location root and submits replacement', async () => {
      const user = userEvent.setup();
      mockApiClient.get.mockImplementation((url: string) => {
        if (url.includes('/locations/tree')) {
          return Promise.resolve({ data: mockTreeNodes });
        }
        return Promise.resolve({ data: {} });
      });
      mockApiClient.put.mockResolvedValueOnce({
        data: {
          user_id: USER_2_ID,
          scope_mode: 'RESTRICTED',
          scopes: [
            {
              location_id: 'tree-loc-archived',
              location_code: 'ARCH-01',
              location_name: 'Archived Site',
              location_type: 'SITE',
              status: 'ARCHIVED',
            },
          ],
          scope_count: 1,
        },
      });

      const currentScope: UserLocationScopesOut = {
        user_id: USER_2_ID,
        scope_mode: 'GLOBAL',
        scopes: [],
        scope_count: 0,
      };

      const onSuccess = vi.fn();
      const onClose = vi.fn();

      renderWithClient(
        <ManageUserLocationScopeModal
          isOpen={true}
          onClose={onClose}
          user={testUser}
          currentScope={currentScope}
          isSelf={false}
          onSuccess={onSuccess}
        />,
      );

      // Switch to RESTRICTED mode
      const restrictedRadio = screen.getByTestId('scope-mode-restricted-radio');
      await user.click(restrictedRadio);

      // Click "Add Scope Root"
      const addRootBtn = screen.getByTestId('add-scope-root-btn');
      await user.click(addRootBtn);

      // LocationPicker should be open with allowAnyStatus={true}
      await waitFor(() => {
        expect(screen.getByText('Archived Site')).toBeInTheDocument();
      });

      // Select Archived Site
      await user.click(screen.getByText('Archived Site'));
      const pickerConfirmBtn = screen.getByRole('button', { name: 'Select Location' });
      await user.click(pickerConfirmBtn);

      // Verify Archived Site was added to selected roots with status ARCHIVED
      await waitFor(() => {
        expect(screen.getByText('ARCH-01')).toBeInTheDocument();
        expect(screen.getByText('ARCHIVED')).toBeInTheDocument();
      });

      // Submit modal
      const saveBtn = screen.getByTestId('save-location-scopes-btn');
      await user.click(saveBtn);

      await waitFor(() => {
        expect(mockApiClient.put).toHaveBeenCalledWith(
          `/users/${USER_2_ID}/location-scopes`,
          {
            scope_mode: 'RESTRICTED',
            location_ids: ['tree-loc-archived'],
          },
        );
      });
      expect(onSuccess).toHaveBeenCalled();
      expect(onClose).toHaveBeenCalled();
    });
  });

  // ───────────────────────────────────────────────────────────────────────────
  // 6. User Details Page Canonical Self-Identity Tests
  // ───────────────────────────────────────────────────────────────────────────

  describe('6. User Details Page Canonical Self-Identity', () => {
    const fullMockUser: UserDetail = {
      id: 'target-user-uuid',
      user_code: 'SHARED-CODE',
      email: 'target@example.com',
      full_name: 'Target Employee',
      mobile_number: null,
      employee_id: 'EMP-01',
      department_id: null,
      status: 'ACTIVE',
      force_password_change: false,
      email_verified_at: null,
      activated_at: null,
      last_login_at: null,
      organization_id: ORG_ID,
      roles: [],
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
    };

    beforeEach(() => {
      mockApiClient.get.mockImplementation((url: string) => {
        if (url.includes('/users/target-user-uuid/effective-permissions')) {
          return Promise.resolve({
            data: {
              user_id: 'target-user-uuid',
              permissions: [],
              total_permissions: 0,
              modules: [],
            },
          });
        }
        if (url.includes('/users/target-user-uuid/teams')) {
          return Promise.resolve({ data: [] });
        }
        if (url.includes('/users/target-user-uuid/location-scopes')) {
          return Promise.resolve({
            data: {
              user_id: 'target-user-uuid',
              scope_mode: 'GLOBAL',
              scopes: [],
              scope_count: 0,
            },
          });
        }
        if (url.includes('/email-change/pending')) {
          return Promise.resolve({ data: null });
        }
        if (url.includes('/users/target-user-uuid')) {
          return Promise.resolve({ data: fullMockUser });
        }
        if (url.includes('/roles')) {
          return Promise.resolve({ data: [] });
        }
        if (url.includes('/departments')) {
          return Promise.resolve({ data: [] });
        }
        return Promise.resolve({ data: {} });
      });
    });

    it('blocks self-scope modification when currentUser.id === user.id', async () => {
      const user = userEvent.setup();
      // Actor has same ID as target user
      useAuthStore.getState().setSession(
        {
          id: 'target-user-uuid',
          email: 'admin@plant.local',
          full_name: 'Admin Self',
          user_code: 'DIFFERENT-CODE',
          status: 'ACTIVE',
          organization_id: ORG_ID,
          roles: ['ADMIN'],
          effective_permissions: ['users.read', 'locations.manage_scopes'],
        },
        'token-123',
      );

      render(
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <MemoryRouter initialEntries={['/users/target-user-uuid']}>
            <Routes>
              <Route path="/users/:userIdentifier" element={<UserDetailsPage />} />
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>,
      );

      await waitFor(() => {
        expect(screen.getByRole('heading', { level: 1, name: 'Target Employee' })).toBeInTheDocument();
      });

      // Switch to Location Scope tab
      const scopeTab = screen.getByTestId('tab-location-scope');
      await user.click(scopeTab);

      // Self-identity warning is rendered and Manage Scope button is disabled
      await waitFor(() => {
        expect(screen.getByTestId('manage-scope-btn')).toBeDisabled();
      });
      expect(
        screen.getByText(/Platform security policies strictly prevent administrators from modifying their own location scope/i),
      ).toBeInTheDocument();
    });

    it('permits scope modification when currentUser.id !== user.id even if user_code is identical', async () => {
      const user = userEvent.setup();
      // Actor has DIFFERENT id, but identical user_code
      useAuthStore.getState().setSession(
        {
          id: 'different-actor-uuid',
          email: 'admin@plant.local',
          full_name: 'Admin Actor',
          user_code: 'SHARED-CODE',
          status: 'ACTIVE',
          organization_id: ORG_ID,
          roles: ['ADMIN'],
          effective_permissions: ['users.read', 'locations.manage_scopes'],
        },
        'token-123',
      );

      render(
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <MemoryRouter initialEntries={['/users/target-user-uuid']}>
            <Routes>
              <Route path="/users/:userIdentifier" element={<UserDetailsPage />} />
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>,
      );

      await waitFor(() => {
        expect(screen.getByRole('heading', { level: 1, name: 'Target Employee' })).toBeInTheDocument();
      });

      // Switch to Location Scope tab
      const scopeTab = screen.getByTestId('tab-location-scope');
      await user.click(scopeTab);

      // Since currentUser.id !== user.id, isSelf is false -> Manage Scope button is enabled!
      await waitFor(() => {
        expect(screen.getByTestId('manage-scope-btn')).not.toBeDisabled();
      });
      expect(
        screen.queryByText(/Platform security policies strictly prevent administrators from modifying their own location scope/i),
      ).not.toBeInTheDocument();
    });
  });
});
