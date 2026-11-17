/**
 * Comprehensive Unit and Integration Tests for Location Details,
 * Team Responsibility & Document Management (Phase 5D).
 */

import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

import { locationsApi } from '@/lib/api/locations.api';
import { useAuthStore } from '@/store/auth.store';
import { LocationDetailsHeader } from '@/features/locations/components/LocationDetailsHeader';
import { LocationOverviewTab } from '@/features/locations/components/LocationOverviewTab';
import { LocationTeamsPanel } from '@/features/locations/components/LocationTeamsPanel';
import { LocationDocumentPanel } from '@/features/locations/components/LocationDocumentPanel';
import { EditLocationModal } from '@/features/locations/components/dialogs/EditLocationModal';
import { AssignTeamModal } from '@/features/locations/components/dialogs/AssignTeamModal';
import { LocationDetailsPage } from '@/features/locations/pages/LocationDetailsPage';
import { LocationTable } from '@/features/locations/components/LocationTable';
import type {
  LocationDetail,
  LocationListResponse,
} from '@/features/locations/types/location.types';
import type { CurrentUser, Team, Department } from '@/types/api';

// ── Mock Axios Client ────────────────────────────────────────────────────────

const { mockApiClient } = vi.hoisted(() => {
  const client = {
    get: vi.fn(),
    post: vi.fn(),
    patch: vi.fn(),
    delete: vi.fn(),
  };
  return { mockApiClient: client };
});

vi.mock('@/lib/axios/client', () => ({
  apiClient: mockApiClient,
  default: mockApiClient,
}));

// ── Mock URL.createObjectURL & URL.revokeObjectURL ───────────────────────────

const mockCreateObjectURL = vi.fn().mockReturnValue('blob:http://localhost/test-blob');
const mockRevokeObjectURL = vi.fn();

// ── Fixture UUIDs ────────────────────────────────────────────────────────────

const ROOT_LOCATION_ID = '11111111-1111-1111-1111-111111111111';
const CHILD_LOCATION_ID = '22222222-2222-2222-2222-222222222222';
const SITE_TYPE_ID = '33333333-3333-3333-3333-333333333333';
const OPS_DEPT_ID = '44444444-4444-4444-4444-444444444444';
const FAC_DEPT_ID = '55555555-5555-5555-5555-555555555555';
const MECH_TEAM_ID = '66666666-6666-6666-6666-666666666666';
const ELEC_TEAM_ID = '77777777-7777-7777-7777-777777777777';
const HVAC_TEAM_ID = '88888888-8888-8888-8888-888888888888';
const ADMIN_USER_ID = '99999999-9999-9999-9999-999999999999';
const DOC_ATTACHMENT_ID = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const IMG_ATTACHMENT_ID = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
const OBJ_FILE_1 = 'cccccccc-cccc-cccc-cccc-cccccccccccc';
const OBJ_FILE_2 = 'dddddddd-dddd-dddd-dddd-dddddddddddd';

// ── Fixture Data ─────────────────────────────────────────────────────────────

const mockAdminUser: CurrentUser = {
  id: ADMIN_USER_ID,
  user_code: 'USR-001',
  organization_id: 'org-test-uuid',
  full_name: 'Admin User',
  email: 'admin@cmms.internal',
  status: 'ACTIVE',
  roles: ['ADMIN'],
  effective_permissions: [
    'locations.read',
    'locations.update',
    'locations.move',
    'locations.change_code',
    'locations.manage_responsibility',
    'locations.documents.read',
    'locations.documents.upload',
    'teams.read',
    'departments.read',
  ],
};

const mockSampleLocationDetail: LocationDetail = {
  id: ROOT_LOCATION_ID,
  location_code: 'PLANT-A',
  name: 'Manufacturing Plant Alpha',
  location_type_id: SITE_TYPE_ID,
  type_code: 'SITE',
  type_name: 'Production Site',
  parent_location_id: null,
  status: 'ACTIVE',
  description: 'Primary high-capacity manufacturing facility.',
  address: '100 Industrial Parkway, Sector 4',
  timezone: 'America/New_York',
  department_id: OPS_DEPT_ID,
  department_name: 'Operations & Maintenance',
  barcode_value: 'BAR-PLANT-001',
  sort_order: 10,
  version: 3,
  created_at: '2026-01-15T08:00:00Z',
  updated_at: '2026-03-20T14:30:00Z',
  archived_at: null,
  created_by_user_id: ADMIN_USER_ID,
  updated_by_user_id: ADMIN_USER_ID,
  breadcrumbs: [
    {
      id: ROOT_LOCATION_ID,
      location_code: 'PLANT-A',
      name: 'Manufacturing Plant Alpha',
      type_code: 'SITE',
    },
  ],
  resolved_site_id: ROOT_LOCATION_ID,
  resolved_site_code: 'PLANT-A',
  resolved_site_name: 'Manufacturing Plant Alpha',
  resolved_timezone: 'America/New_York',
  teams: [
    {
      team_id: MECH_TEAM_ID,
      team_code: 'MECH-01',
      team_name: 'Mechanical Reliability Team',
      responsibility_type: 'PRIMARY',
    },
    {
      team_id: ELEC_TEAM_ID,
      team_code: 'ELEC-01',
      team_name: 'Electrical Systems Team',
      responsibility_type: 'SUPPORTING',
    },
  ],
  attachments: [
    {
      id: DOC_ATTACHMENT_ID,
      location_id: ROOT_LOCATION_ID,
      file_object_id: OBJ_FILE_1,
      file_name: 'Plant_A_FloorPlan.pdf',
      content_type: 'application/pdf',
      file_size_bytes: 1048576, // 1 MB
      checksum_sha256: 'a1b2c3d4e5f67890123456789abcdef0123456789abcdef0123456789abcdef0',
      category: 'DOCUMENT',
      caption: 'Plant A FloorPlan',
      sort_order: 1,
      created_at: '2026-02-01T10:00:00Z',
    },
    {
      id: IMG_ATTACHMENT_ID,
      location_id: ROOT_LOCATION_ID,
      file_object_id: OBJ_FILE_2,
      file_name: 'Piping_Layout.png',
      content_type: 'image/png',
      file_size_bytes: 524288, // 512 KB
      checksum_sha256: 'f0e1d2c3b4a567890123456789abcdef0123456789abcdef0123456789abcdef1',
      category: 'DOCUMENT',
      caption: 'Piping Layout',
      sort_order: 2,
      created_at: '2026-02-10T11:00:00Z',
    },
  ],
};

const mockChildLocationDetail: LocationDetail = {
  ...mockSampleLocationDetail,
  id: CHILD_LOCATION_ID,
  location_code: 'LINE-1',
  name: 'Assembly Line 1',
  type_code: 'LINE',
  type_name: 'Production Line',
  parent_location_id: ROOT_LOCATION_ID,
  version: 1,
  breadcrumbs: [
    {
      id: ROOT_LOCATION_ID,
      location_code: 'PLANT-A',
      name: 'Manufacturing Plant Alpha',
      type_code: 'SITE',
    },
    {
      id: CHILD_LOCATION_ID,
      location_code: 'LINE-1',
      name: 'Assembly Line 1',
      type_code: 'LINE',
    },
  ],
  teams: [],
  attachments: [],
};

const mockActiveTeams: Team[] = [
  {
    id: MECH_TEAM_ID,
    organization_id: 'org-test-uuid',
    name: 'Mechanical Reliability Team',
    team_code: 'MECH-01',
    description: null,
    department_id: OPS_DEPT_ID,
    team_lead_user_id: null,
    status: 'ACTIVE',
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    member_count: 5,
  },
  {
    id: ELEC_TEAM_ID,
    organization_id: 'org-test-uuid',
    name: 'Electrical Systems Team',
    team_code: 'ELEC-01',
    description: null,
    department_id: OPS_DEPT_ID,
    team_lead_user_id: null,
    status: 'ACTIVE',
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    member_count: 4,
  },
  {
    id: HVAC_TEAM_ID,
    organization_id: 'org-test-uuid',
    name: 'HVAC & Facilities Team',
    team_code: 'HVAC-01',
    description: null,
    department_id: FAC_DEPT_ID,
    team_lead_user_id: null,
    status: 'ACTIVE',
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    member_count: 3,
  },
];

const mockDepartments: Department[] = [
  {
    id: OPS_DEPT_ID,
    organization_id: 'org-test-uuid',
    department_code: 'OPS',
    name: 'Operations & Maintenance',
    description: null,
    status: 'ACTIVE',
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  },
  {
    id: FAC_DEPT_ID,
    organization_id: 'org-test-uuid',
    department_code: 'FAC',
    name: 'Facilities Management',
    description: null,
    status: 'ACTIVE',
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  },
];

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

function renderWithProviders(
  ui: React.ReactElement,
  { route = `/locations/${ROOT_LOCATION_ID}` } = {},
) {
  const queryClient = createTestQueryClient();
  return {
    ...render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={[route]}>
          <Routes>
            <Route path="/locations/:locationId" element={ui} />
            <Route
              path="/locations"
              element={<div data-testid="locations-explorer-page">Locations Explorer</div>}
            />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    ),
    queryClient,
  };
}

describe('MaintOps M9 Phase 5D — Location Details, Teams & Documents Suite', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCreateObjectURL.mockReturnValue('blob:http://localhost/test-blob');
    window.URL.createObjectURL = mockCreateObjectURL;
    window.URL.revokeObjectURL = mockRevokeObjectURL;
    globalThis.URL.createObjectURL = mockCreateObjectURL;
    globalThis.URL.revokeObjectURL = mockRevokeObjectURL;
    HTMLAnchorElement.prototype.click = vi.fn();

    mockApiClient.get.mockImplementation((url: string) => {
      if (typeof url === 'string' && url.endsWith('/content')) {
        return Promise.resolve({
          data: new Blob(['sample pdf content'], { type: 'application/pdf' }),
        });
      }
      if (typeof url === 'string' && url.endsWith('/documents')) {
        return Promise.resolve({ data: mockSampleLocationDetail.attachments });
      }
      if (typeof url === 'string' && url.startsWith(`/locations/${ROOT_LOCATION_ID}`)) {
        return Promise.resolve({ data: mockSampleLocationDetail });
      }
      if (typeof url === 'string' && url.startsWith(`/locations/${CHILD_LOCATION_ID}`)) {
        return Promise.resolve({ data: mockChildLocationDetail });
      }
      if (url === '/teams') {
        return Promise.resolve({ data: mockActiveTeams });
      }
      if (url === '/departments') {
        return Promise.resolve({ data: mockDepartments });
      }
      return Promise.resolve({ data: {} });
    });

    useAuthStore.setState({
      user: mockAdminUser,
      isAuthenticated: true,
    });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  // ── 1. API Services Unit Tests ──────────────────────────────────────────────

  describe('Location API Services — Phase 5D Endpoints', () => {
    it('updateLocation sends PATCH /locations/:id with payload and returns updated LocationDetail', async () => {
      const updated = { ...mockSampleLocationDetail, name: 'Renamed Plant', version: 4 };
      mockApiClient.patch.mockResolvedValueOnce({ data: updated });

      const res = await locationsApi.updateLocation(ROOT_LOCATION_ID, {
        version: 3,
        name: 'Renamed Plant',
      });

      expect(mockApiClient.patch).toHaveBeenCalledWith(
        `/locations/${ROOT_LOCATION_ID}`,
        { version: 3, name: 'Renamed Plant' },
      );
      expect(res.name).toBe('Renamed Plant');
      expect(res.version).toBe(4);
    });

    it('assignLocationTeam sends POST /locations/:id/teams with team and responsibility type', async () => {
      mockApiClient.post.mockResolvedValueOnce({ data: mockSampleLocationDetail });

      const res = await locationsApi.assignLocationTeam(ROOT_LOCATION_ID, {
        team_id: HVAC_TEAM_ID,
        responsibility_type: 'SUPPORTING',
      });

      expect(mockApiClient.post).toHaveBeenCalledWith(
        `/locations/${ROOT_LOCATION_ID}/teams`,
        { team_id: HVAC_TEAM_ID, responsibility_type: 'SUPPORTING' },
      );
      expect(res.id).toBe(ROOT_LOCATION_ID);
    });

    it('removeLocationTeam sends DELETE /locations/:id/teams/:teamId and returns updated detail', async () => {
      mockApiClient.delete.mockResolvedValueOnce({ data: mockSampleLocationDetail });

      const res = await locationsApi.removeLocationTeam(ROOT_LOCATION_ID, ELEC_TEAM_ID);

      expect(mockApiClient.delete).toHaveBeenCalledWith(
        `/locations/${ROOT_LOCATION_ID}/teams/${ELEC_TEAM_ID}`,
      );
      expect(res.id).toBe(ROOT_LOCATION_ID);
    });

    it('listLocationDocuments sends GET /locations/:id/documents and returns attachment array', async () => {
      mockApiClient.get.mockResolvedValueOnce({ data: mockSampleLocationDetail.attachments });

      const res = await locationsApi.listLocationDocuments(ROOT_LOCATION_ID);

      expect(mockApiClient.get).toHaveBeenCalledWith(
        `/locations/${ROOT_LOCATION_ID}/documents`,
        { signal: undefined },
      );
      expect(res).toHaveLength(2);
      expect(res[0].file_name).toBe('Plant_A_FloorPlan.pdf');
    });

    it('uploadLocationDocument sends POST /locations/:id/documents with multipart FormData', async () => {
      const newAtt = mockSampleLocationDetail.attachments[0];
      mockApiClient.post.mockResolvedValueOnce({ data: newAtt });

      const formData = new FormData();
      formData.append('file', new Blob(['test content']), 'test.pdf');

      const res = await locationsApi.uploadLocationDocument(ROOT_LOCATION_ID, formData);

      expect(mockApiClient.post).toHaveBeenCalledWith(
        `/locations/${ROOT_LOCATION_ID}/documents`,
        formData,
        expect.objectContaining({
          headers: { 'Content-Type': 'multipart/form-data' },
        }),
      );
      expect(res.file_name).toBe('Plant_A_FloorPlan.pdf');
    });

    it('downloadLocationDocument sends GET /locations/:id/documents/:attId/content with responseType blob', async () => {
      const mockBlob = new Blob(['pdf data'], { type: 'application/pdf' });
      mockApiClient.get.mockResolvedValueOnce({ data: mockBlob });

      const res = await locationsApi.downloadLocationDocument(ROOT_LOCATION_ID, DOC_ATTACHMENT_ID);

      expect(mockApiClient.get).toHaveBeenCalledWith(
        `/locations/${ROOT_LOCATION_ID}/documents/${DOC_ATTACHMENT_ID}/content`,
        expect.objectContaining({ responseType: 'blob' }),
      );
      expect(res).toEqual(mockBlob);
    });

    it('deleteLocationDocument sends DELETE /locations/:id/documents/:attId', async () => {
      mockApiClient.delete.mockResolvedValueOnce({ data: null });

      await locationsApi.deleteLocationDocument(ROOT_LOCATION_ID, DOC_ATTACHMENT_ID);

      expect(mockApiClient.delete).toHaveBeenCalledWith(
        `/locations/${ROOT_LOCATION_ID}/documents/${DOC_ATTACHMENT_ID}`,
      );
    });
  });

  // ── 2. Header & Overview Presentation ──────────────────────────────────────

  describe('LocationDetailsHeader & LocationOverviewTab Components', () => {
    it('renders location name, code, status pill, type, resolved site, and record version in header', () => {
      const onOpenEdit = vi.fn();
      const onOpenMove = vi.fn();

      render(
        <MemoryRouter>
          <LocationDetailsHeader
            location={mockSampleLocationDetail}
            canEdit={true}
            canMove={true}
            onOpenEdit={onOpenEdit}
            onOpenMove={onOpenMove}
          />
        </MemoryRouter>,
      );

      expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Manufacturing Plant Alpha');
      expect(screen.getByText('PLANT-A')).toBeInTheDocument();
      expect(screen.getByText('ACTIVE')).toBeInTheDocument();
      expect(screen.getByText('Production Site')).toBeInTheDocument();
      expect(screen.getByText('v3')).toBeInTheDocument();
      expect(screen.getByText('Edit Details')).toBeInTheDocument();
      expect(screen.getByText('Move Location')).toBeInTheDocument();
    });

    it('renders breadcrumbs trail and navigates when clicking ancestor link', async () => {
      const user = userEvent.setup();

      render(
        <MemoryRouter initialEntries={[`/locations/${CHILD_LOCATION_ID}`]}>
          <Routes>
            <Route
              path="/locations/:locationId"
              element={
                <LocationDetailsHeader
                  location={mockChildLocationDetail}
                  canEdit={true}
                  canMove={true}
                  onOpenEdit={vi.fn()}
                  onOpenMove={vi.fn()}
                />
              }
            />
            <Route
              path={`/locations/${ROOT_LOCATION_ID}`}
              element={<div data-testid="parent-location-page">Parent Location Page</div>}
            />
          </Routes>
        </MemoryRouter>,
      );

      expect(screen.getByTitle('Manufacturing Plant Alpha (PLANT-A)')).toBeInTheDocument();
      expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Assembly Line 1');

      const parentCrumbLink = screen.getByTitle('Manufacturing Plant Alpha (PLANT-A)');
      await user.click(parentCrumbLink);

      expect(screen.getByTestId('parent-location-page')).toBeInTheDocument();
    });

    it('disables Edit and Move buttons when location status is ARCHIVED', () => {
      const archivedLocation: LocationDetail = {
        ...mockSampleLocationDetail,
        status: 'ARCHIVED',
        archived_at: '2026-03-01T00:00:00Z',
      };

      render(
        <MemoryRouter>
          <LocationDetailsHeader
            location={archivedLocation}
            canEdit={true}
            canMove={true}
            onOpenEdit={vi.fn()}
            onOpenMove={vi.fn()}
          />
        </MemoryRouter>,
      );

      const editBtn = screen.getByRole('button', { name: /Edit Details/i });
      const moveBtn = screen.getByRole('button', { name: /Move Location/i });

      expect(editBtn).toBeDisabled();
      expect(moveBtn).toBeDisabled();
    });

    it('renders comprehensive structured metadata cards in LocationOverviewTab', () => {
      render(
        <MemoryRouter>
          <LocationOverviewTab location={mockSampleLocationDetail} />
        </MemoryRouter>,
      );

      // Description
      expect(screen.getByText(/Primary high-capacity manufacturing facility/i)).toBeInTheDocument();

      // Identification card
      expect(screen.getByText('Production Site')).toBeInTheDocument();
      expect(screen.getAllByText('PLANT-A').length).toBeGreaterThanOrEqual(1);

      // Operational card
      expect(screen.getByText('Operations & Maintenance')).toBeInTheDocument();
      expect(screen.getByText('100 Industrial Parkway, Sector 4')).toBeInTheDocument();
      expect(screen.getByText('BAR-PLANT-001')).toBeInTheDocument();

      // Hierarchy card
      expect(screen.getByText('None (Root Level Location)')).toBeInTheDocument();
      expect(screen.getAllByText('America/New_York').length).toBeGreaterThanOrEqual(1);
    });
  });

  // ── 3. Edit Location Metadata & Optimistic Concurrency ──────────────────────

  describe('EditLocationModal — Concurrency Protection & RBAC', () => {
    it('populates existing metadata in form fields on open', () => {
      render(
        <QueryClientProvider client={createTestQueryClient()}>
          <EditLocationModal
            isOpen={true}
            onClose={vi.fn()}
            location={mockSampleLocationDetail}
            canChangeCode={true}
            onReload={vi.fn()}
          />
        </QueryClientProvider>,
      );

      expect(screen.getByDisplayValue('Manufacturing Plant Alpha')).toBeInTheDocument();
      expect(screen.getByDisplayValue('PLANT-A')).toBeInTheDocument();
      expect(screen.getByDisplayValue('BAR-PLANT-001')).toBeInTheDocument();
      expect(screen.getByDisplayValue('100 Industrial Parkway, Sector 4')).toBeInTheDocument();
    });

    it('disables location code field if user lacks locations.change_code permission', () => {
      render(
        <QueryClientProvider client={createTestQueryClient()}>
          <EditLocationModal
            isOpen={true}
            onClose={vi.fn()}
            location={mockSampleLocationDetail}
            canChangeCode={false}
            onReload={vi.fn()}
          />
        </QueryClientProvider>,
      );

      const codeInput = screen.getByLabelText(/Location Code/i);
      expect(codeInput).toBeDisabled();
      expect(screen.getByText(/Requires locations.change_code/i)).toBeInTheDocument();
    });

    it('submits updated metadata with authoritative expected version', async () => {
      const user = userEvent.setup();
      const onClose = vi.fn();
      mockApiClient.patch.mockResolvedValueOnce({
        data: { ...mockSampleLocationDetail, name: 'Plant Alpha Updated', version: 4 },
      });

      render(
        <QueryClientProvider client={createTestQueryClient()}>
          <EditLocationModal
            isOpen={true}
            onClose={onClose}
            location={mockSampleLocationDetail}
            canChangeCode={true}
            onReload={vi.fn()}
          />
        </QueryClientProvider>,
      );

      const nameInput = screen.getByLabelText(/Location Name/i);
      await user.clear(nameInput);
      await user.type(nameInput, 'Plant Alpha Updated');

      const saveBtn = screen.getByRole('button', { name: /Save Changes/i });
      await user.click(saveBtn);

      await waitFor(() => {
        expect(mockApiClient.patch).toHaveBeenCalledWith(
          `/locations/${ROOT_LOCATION_ID}`,
          expect.objectContaining({
            version: 3, // Authoritative version from location
            name: 'Plant Alpha Updated',
          }),
        );
        expect(onClose).toHaveBeenCalled();
      });
    });

    it('displays concurrency conflict alert (HTTP 409) and allows user to reload record', async () => {
      const user = userEvent.setup();
      const onReload = vi.fn();

      mockApiClient.patch.mockRejectedValueOnce({
        isAxiosError: true,
        response: {
          status: 409,
          data: {
            message: 'Conflict: version mismatch. Current version is 4.',
          },
        },
      });

      render(
        <QueryClientProvider client={createTestQueryClient()}>
          <EditLocationModal
            isOpen={true}
            onClose={vi.fn()}
            location={mockSampleLocationDetail}
            canChangeCode={true}
            onReload={onReload}
          />
        </QueryClientProvider>,
      );

      const saveBtn = screen.getByRole('button', { name: /Save Changes/i });
      await user.click(saveBtn);

      // Verify 409 banner appears
      await waitFor(() => {
        expect(screen.getByText(/Version Mismatch \(HTTP 409\)/i)).toBeInTheDocument();
        expect(
          screen.getByText(/Concurrency Conflict: This location has been modified/i),
        ).toBeInTheDocument();
      });

      // Save button is disabled during 409 state
      expect(saveBtn).toBeDisabled();

      // Click Reload Record
      const reloadBtn = screen.getByRole('button', { name: /Reload Record/i });
      await user.click(reloadBtn);

      expect(onReload).toHaveBeenCalled();
    });
  });

  // ── 4. Team Responsibility Assignment & Confirmation ────────────────────────

  describe('LocationTeamsPanel & AssignTeamModal Components', () => {
    it('displays assigned maintenance teams with PRIMARY highlighted', () => {
      render(
        <QueryClientProvider client={createTestQueryClient()}>
          <LocationTeamsPanel
            location={mockSampleLocationDetail}
            canManage={true}
            onOpenAssign={vi.fn()}
          />
        </QueryClientProvider>,
      );

      expect(screen.getByText('Mechanical Reliability Team')).toBeInTheDocument();
      expect(screen.getByText('MECH-01')).toBeInTheDocument();
      expect(screen.getByText('PRIMARY')).toBeInTheDocument();

      expect(screen.getByText('Electrical Systems Team')).toBeInTheDocument();
      expect(screen.getByText('ELEC-01')).toBeInTheDocument();
      expect(screen.getByText('SUPPORTING')).toBeInTheDocument();
    });

    it('opens AssignTeamModal and restricts selecting already assigned teams', async () => {
      render(
        <QueryClientProvider client={createTestQueryClient()}>
          <AssignTeamModal
            isOpen={true}
            onClose={vi.fn()}
            location={mockSampleLocationDetail}
          />
        </QueryClientProvider>,
      );

      await waitFor(() => {
        // HVAC is unassigned, should be in options
        expect(screen.getByText(/HVAC & Facilities Team/i)).toBeInTheDocument();
        // MECH and ELEC are already assigned, should NOT be in selectable options
        expect(
          screen.queryByText(/Mechanical Reliability Team \(MECH-01\)/i),
        ).not.toBeInTheDocument();
      });
    });

    it('warns and blocks submission if PRIMARY is selected when a PRIMARY team already exists', async () => {
      const user = userEvent.setup();

      render(
        <QueryClientProvider client={createTestQueryClient()}>
          <AssignTeamModal
            isOpen={true}
            onClose={vi.fn()}
            location={mockSampleLocationDetail} // Has PRIMARY team
          />
        </QueryClientProvider>,
      );

      await waitFor(() => {
        expect(screen.getByText(/HVAC & Facilities Team/i)).toBeInTheDocument();
      });

      // Select PRIMARY radio
      const primaryRadio = screen.getByLabelText(/PRIMARY/i);
      await user.click(primaryRadio);

      // Warning should be displayed
      expect(screen.getByText(/Primary Team Already Assigned/i)).toBeInTheDocument();
      expect(screen.getByText(/Mechanical Reliability Team/i)).toBeInTheDocument();

      // Submit button should be disabled
      const submitBtn = screen.getByRole('button', { name: /Confirm Assignment/i });
      expect(submitBtn).toBeDisabled();
    });

    it('submits team assignment as SUPPORTING when eligible', async () => {
      const user = userEvent.setup();
      const onClose = vi.fn();
      mockApiClient.post.mockResolvedValueOnce({ data: mockSampleLocationDetail });

      render(
        <QueryClientProvider client={createTestQueryClient()}>
          <AssignTeamModal
            isOpen={true}
            onClose={onClose}
            location={mockSampleLocationDetail}
          />
        </QueryClientProvider>,
      );

      await waitFor(() => {
        expect(screen.getByText(/HVAC & Facilities Team/i)).toBeInTheDocument();
      });

      const selectTeam = screen.getByLabelText(/Select Team/i);
      await user.selectOptions(selectTeam, HVAC_TEAM_ID);

      const submitBtn = screen.getByRole('button', { name: /Confirm Assignment/i });
      expect(submitBtn).not.toBeDisabled();
      await user.click(submitBtn);

      await waitFor(() => {
        expect(mockApiClient.post).toHaveBeenCalledWith(
          `/locations/${ROOT_LOCATION_ID}/teams`,
          {
            team_id: HVAC_TEAM_ID,
            responsibility_type: 'SUPPORTING',
          },
        );
        expect(onClose).toHaveBeenCalled();
      });
    });

    it('clicking Remove team opens ConfirmDialog and executes deletion on confirmation', async () => {
      const user = userEvent.setup();
      mockApiClient.delete.mockResolvedValueOnce({ data: mockSampleLocationDetail });

      render(
        <QueryClientProvider client={createTestQueryClient()}>
          <LocationTeamsPanel
            location={mockSampleLocationDetail}
            canManage={true}
            onOpenAssign={vi.fn()}
          />
        </QueryClientProvider>,
      );

      // Click remove on the primary team
      const removeButtons = screen.getAllByRole('button', { name: /Remove/i });
      await user.click(removeButtons[0]);

      // ConfirmDialog should be visible
      expect(screen.getByText(/Remove Team Assignment/i)).toBeInTheDocument();
      expect(
        screen.getByText(/Warning: This is the PRIMARY team for this location/i),
      ).toBeInTheDocument();

      // Click confirm
      const confirmBtn = screen.getByRole('button', { name: /Remove Team/i });
      await user.click(confirmBtn);

      await waitFor(() => {
        expect(mockApiClient.delete).toHaveBeenCalledWith(
          `/locations/${ROOT_LOCATION_ID}/teams/${MECH_TEAM_ID}`,
        );
      });
    });
  });

  // ── 5. Document Management & Binary Blob Workflows ──────────────────────────

  describe('LocationDocumentPanel — Upload, Validation, Preview & Blob Download', () => {
    it('renders attached documents with file size and truncated SHA-256 hash', async () => {
      render(
        <QueryClientProvider client={createTestQueryClient()}>
          <LocationDocumentPanel
            location={mockSampleLocationDetail}
            canUpload={true}
            canRead={true}
          />
        </QueryClientProvider>,
      );

      await waitFor(() => {
        expect(screen.getByText('Plant_A_FloorPlan.pdf')).toBeInTheDocument();
        expect(screen.getByText('1.00 MB')).toBeInTheDocument();
        expect(screen.getByText('Piping_Layout.png')).toBeInTheDocument();
        expect(screen.getByText('512.0 KB')).toBeInTheDocument();
        expect(screen.getByText(/a1b2c3d4/)).toBeInTheDocument();
      });
    });

    it('rejects files larger than 20MB with client-side validation error', async () => {
      render(
        <QueryClientProvider client={createTestQueryClient()}>
          <LocationDocumentPanel
            location={mockSampleLocationDetail}
            canUpload={true}
            canRead={true}
          />
        </QueryClientProvider>,
      );

      // Create an oversized file (21 MB)
      const oversizedFile = new File(['x'.repeat(100)], 'Huge_Model.pdf', {
        type: 'application/pdf',
      });
      Object.defineProperty(oversizedFile, 'size', { value: 21 * 1024 * 1024 });

      const input = document.querySelector('input[type="file"]') as HTMLInputElement;
      fireEvent.change(input, { target: { files: [oversizedFile] } });

      await waitFor(() => {
        expect(
          screen.getByText(/exceeds the maximum allowed size of 20MB/i),
        ).toBeInTheDocument();
      });
      expect(mockApiClient.post).not.toHaveBeenCalled();
    });

    it('rejects unsupported file extensions with client-side error', async () => {
      render(
        <QueryClientProvider client={createTestQueryClient()}>
          <LocationDocumentPanel
            location={mockSampleLocationDetail}
            canUpload={true}
            canRead={true}
          />
        </QueryClientProvider>,
      );

      const invalidFile = new File(['echo hello'], 'script.exe', {
        type: 'application/x-msdownload',
      });

      const input = document.querySelector('input[type="file"]') as HTMLInputElement;
      fireEvent.change(input, { target: { files: [invalidFile] } });

      await waitFor(() => {
        expect(screen.getByText(/Unsupported file type/i)).toBeInTheDocument();
      });
      expect(mockApiClient.post).not.toHaveBeenCalled();
    });

    it('uploads valid PDF document and refreshes list', async () => {
      mockApiClient.post.mockResolvedValueOnce({
        data: {
          id: '99999999-aaaa-bbbb-cccc-dddddddddddd',
          file_name: 'Manual.pdf',
          content_type: 'application/pdf',
          file_size_bytes: 2048,
          checksum_sha256: 'abc123456789',
          created_at: '2026-03-20T12:00:00Z',
        },
      });

      render(
        <QueryClientProvider client={createTestQueryClient()}>
          <LocationDocumentPanel
            location={mockSampleLocationDetail}
            canUpload={true}
            canRead={true}
          />
        </QueryClientProvider>,
      );

      const validFile = new File(['valid pdf content'], 'Manual.pdf', {
        type: 'application/pdf',
      });

      const input = document.querySelector('input[type="file"]') as HTMLInputElement;
      fireEvent.change(input, { target: { files: [validFile] } });

      await waitFor(() => {
        expect(mockApiClient.post).toHaveBeenCalledWith(
          `/locations/${ROOT_LOCATION_ID}/documents`,
          expect.any(FormData),
          expect.any(Object),
        );
      });
    });

    it('opens document preview modal and revokes object URL on close', async () => {
      render(
        <QueryClientProvider client={createTestQueryClient()}>
          <LocationDocumentPanel
            location={mockSampleLocationDetail}
            canUpload={true}
            canRead={true}
          />
        </QueryClientProvider>,
      );

      await waitFor(() => {
        expect(screen.getByText('Plant_A_FloorPlan.pdf')).toBeInTheDocument();
      });

      const previewButtons = screen.getAllByRole('button', { name: /Preview/i });
      fireEvent.click(previewButtons[0]);

      await waitFor(() => {
        expect(mockApiClient.get).toHaveBeenCalledWith(
          `/locations/${ROOT_LOCATION_ID}/documents/${DOC_ATTACHMENT_ID}/content`,
          expect.objectContaining({ responseType: 'blob' }),
        );
        expect(mockCreateObjectURL).toHaveBeenCalled();
        expect(document.querySelector('iframe')).not.toBeNull();
      });

      // Close preview using specific close preview button
      const closeBtn = screen.getByRole('button', { name: 'Close preview' });
      fireEvent.click(closeBtn);

      await waitFor(() => {
        expect(mockRevokeObjectURL).toHaveBeenCalledWith('blob:http://localhost/test-blob');
      });
    });

    it('downloads document blob via authenticated API client and revokes object URL', async () => {
      const user = userEvent.setup();

      render(
        <QueryClientProvider client={createTestQueryClient()}>
          <LocationDocumentPanel
            location={mockSampleLocationDetail}
            canUpload={true}
            canRead={true}
          />
        </QueryClientProvider>,
      );

      await waitFor(() => {
        expect(screen.getByText('Plant_A_FloorPlan.pdf')).toBeInTheDocument();
      });

      const downloadButtons = screen.getAllByRole('button', { name: /Download/i });
      await user.click(downloadButtons[0]);

      await waitFor(() => {
        expect(mockApiClient.get).toHaveBeenCalledWith(
          `/locations/${ROOT_LOCATION_ID}/documents/${DOC_ATTACHMENT_ID}/content`,
          expect.objectContaining({ responseType: 'blob' }),
        );
        expect(mockCreateObjectURL).toHaveBeenCalled();
        expect(mockRevokeObjectURL).toHaveBeenCalled();
      });
    });

    it('deleting an attachment triggers ConfirmDialog and deletes on confirm', async () => {
      const user = userEvent.setup();
      mockApiClient.delete.mockResolvedValueOnce({ data: null });

      render(
        <QueryClientProvider client={createTestQueryClient()}>
          <LocationDocumentPanel
            location={mockSampleLocationDetail}
            canUpload={true}
            canRead={true}
          />
        </QueryClientProvider>,
      );

      await waitFor(() => {
        expect(screen.getByText('Plant_A_FloorPlan.pdf')).toBeInTheDocument();
      });

      const deleteButtons = screen.getAllByRole('button', { name: /Delete/i });
      await user.click(deleteButtons[0]);

      // ConfirmDialog is opened
      expect(screen.getByText(/Delete Document Attachment/i)).toBeInTheDocument();
      expect(
        screen.getAllByText(/Plant_A_FloorPlan.pdf/i).length,
      ).toBeGreaterThanOrEqual(2);

      const confirmBtn = screen.getByRole('button', { name: /Delete Document/i });
      await user.click(confirmBtn);

      await waitFor(() => {
        expect(mockApiClient.delete).toHaveBeenCalledWith(
          `/locations/${ROOT_LOCATION_ID}/documents/${DOC_ATTACHMENT_ID}`,
        );
      });
    });
  });

  // ── 6. Page Orchestrator & Tab Navigation ───────────────────────────────────

  describe('LocationDetailsPage Orchestrator', () => {
    it('fetches location detail on mount and switches tabs seamlessly', async () => {
      const user = userEvent.setup();

      renderWithProviders(<LocationDetailsPage />);

      // Initial tab is Overview
      await waitFor(() => {
        expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
          'Manufacturing Plant Alpha',
        );
        expect(
          screen.getByText(/Primary high-capacity manufacturing facility/i),
        ).toBeInTheDocument();
      });

      // Switch to Maintenance Teams tab
      const teamsTab = screen.getByRole('button', { name: /Maintenance Teams/i });
      await user.click(teamsTab);

      expect(screen.getByText('Mechanical Reliability Team')).toBeInTheDocument();
      expect(screen.getByText('Electrical Systems Team')).toBeInTheDocument();

      // Switch to Documents & Attachments tab
      const docsTab = screen.getByRole('button', { name: /Documents & Attachments/i });
      await user.click(docsTab);

      await waitFor(() => {
        expect(screen.getByText('Plant_A_FloorPlan.pdf')).toBeInTheDocument();
        expect(screen.getByText('Piping_Layout.png')).toBeInTheDocument();
      });
    });

    it('renders 404 state when location is not found', async () => {
      mockApiClient.get.mockRejectedValueOnce({
        isAxiosError: true,
        response: { status: 404, data: { message: 'Not found' } },
      });

      renderWithProviders(<LocationDetailsPage />, {
        route: '/locations/00000000-0000-0000-0000-000000000000',
      });

      await waitFor(() => {
        expect(screen.getByText('Location Not Found')).toBeInTheDocument();
        expect(
          screen.getByRole('button', { name: /Return to Locations Explorer/i }),
        ).toBeInTheDocument();
      });
    });

    it('renders network error state with retry button', async () => {
      const user = userEvent.setup();
      mockApiClient.get.mockRejectedValueOnce(new Error('Network error'));

      renderWithProviders(<LocationDetailsPage />);

      await waitFor(() => {
        expect(screen.getByText('Unable to Load Location Details')).toBeInTheDocument();
        expect(screen.getByText('Network error')).toBeInTheDocument();
      });

      // Mock successful response on retry
      mockApiClient.get.mockResolvedValueOnce({ data: mockSampleLocationDetail });

      const retryBtn = screen.getByRole('button', { name: /Retry/i });
      await user.click(retryBtn);

      await waitFor(() => {
        expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
          'Manufacturing Plant Alpha',
        );
      });
    });
  });

  // ── 7. LocationTable Row Click Navigation ────────────────────────────────────

  describe('LocationTable — Navigation to Details', () => {
    it('clicking location code or name links directly to /locations/:locationId', () => {
      const mockTableData: LocationListResponse = {
        items: [
          {
            id: ROOT_LOCATION_ID,
            location_code: 'PLANT-A',
            name: 'Manufacturing Plant Alpha',
            location_type_id: SITE_TYPE_ID,
            type_code: 'SITE',
            type_name: 'Production Site',
            status: 'ACTIVE',
            sort_order: 10,
            version: 3,
            has_children: true,
            created_at: '2026-01-15T08:00:00Z',
            updated_at: '2026-03-20T14:30:00Z',
          },
        ],
        total: 1,
        page: 1,
        page_size: 50,
        total_pages: 1,
      };

      render(
        <MemoryRouter>
          <LocationTable
            data={mockTableData}
            isLoading={false}
            page={1}
            pageSize={50}
            onPageChange={vi.fn()}
          />
        </MemoryRouter>,
      );

      const codeLink = screen.getByRole('link', { name: 'PLANT-A' });
      expect(codeLink).toHaveAttribute('href', `/locations/${ROOT_LOCATION_ID}`);

      const nameLink = screen.getByRole('link', { name: 'Manufacturing Plant Alpha' });
      expect(nameLink).toHaveAttribute('href', `/locations/${ROOT_LOCATION_ID}`);
    });
  });
});
