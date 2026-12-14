import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { EvidenceAttachmentList } from '@/features/work-orders/components/EvidenceAttachmentList';
import { EvidencePreviewModal } from '@/features/work-orders/components/EvidencePreviewModal';
import { WorkOrderDetailPage } from '@/features/work-orders/pages/WorkOrderDetailPage';
import type { WorkOrderCheckpointEvidence } from '@/features/work-orders/types/execution.types';
import type { WorkOrderDetail } from '@/features/work-orders/types/workOrder.types';

const mockDownloadEvidence = vi.fn();
const mockDetailQuery = vi.fn();
const mockExecutionQuery = vi.fn();

vi.mock('@/store/auth.store', () => ({
  useAuthStore: () => ({
    user: {
      id: 'mgr-1',
      full_name: 'Manager User',
      effective_permissions: ['work_orders.read'],
    },
    hasPermission: (p: string) => p === 'work_orders.read',
  }),
}));

vi.mock('@/features/work-orders/api/workOrders.api', () => ({
  workOrdersApi: {
    downloadExecutionEvidence: (...args: unknown[]) => mockDownloadEvidence(...args),
  },
}));

vi.mock('@/features/work-orders/hooks/useWorkOrderQueries', () => ({
  useWorkOrderDetailQuery: (...args: unknown[]) => mockDetailQuery(...args),
  useWorkOrderExecutionQuery: (...args: unknown[]) => mockExecutionQuery(...args),
}));

vi.mock('@/features/work-orders/hooks/useWorkOrderMutations', () => ({
  useWorkOrderActionMutation: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));

const sampleEvidence: WorkOrderCheckpointEvidence[] = [
  {
    id: 'ev-photo',
    work_order_id: 'wo-1',
    work_order_checklist_id: 'wocl-1',
    checklist_template_version_id: 'ver-1',
    template_checkpoint_id: 'cp-1',
    occurrence_checkpoint_rule_id: null,
    evidence_type: 'PHOTO',
    file_object_id: 'f-1',
    file_name: 'gauge_photo.png',
    content_type: 'image/png',
    file_size_bytes: 2048,
    checksum_sha256: 'abc123',
    uploaded_by_user_id: 'tech-1',
    created_at: '2026-12-10T10:00:00Z',
    deleted_at: null,
  },
  {
    id: 'ev-video',
    work_order_id: 'wo-1',
    work_order_checklist_id: 'wocl-1',
    checklist_template_version_id: 'ver-1',
    template_checkpoint_id: 'cp-1',
    occurrence_checkpoint_rule_id: null,
    evidence_type: 'VIDEO',
    file_object_id: 'f-2',
    file_name: 'spindle_run.mp4',
    content_type: 'video/mp4',
    file_size_bytes: 1048576,
    checksum_sha256: 'def456',
    uploaded_by_user_id: 'tech-1',
    created_at: '2026-12-10T10:05:00Z',
    deleted_at: null,
  },
  {
    id: 'ev-pdf',
    work_order_id: 'wo-1',
    work_order_checklist_id: 'wocl-1',
    checklist_template_version_id: 'ver-1',
    template_checkpoint_id: 'cp-1',
    occurrence_checkpoint_rule_id: null,
    evidence_type: 'DOCUMENT',
    file_object_id: 'f-3',
    file_name: 'calibration_cert.pdf',
    content_type: 'application/pdf',
    file_size_bytes: 4096,
    checksum_sha256: 'ghi789',
    uploaded_by_user_id: 'tech-1',
    created_at: '2026-12-10T10:10:00Z',
    deleted_at: null,
  },
];

const sampleWorkOrder: WorkOrderDetail = {
  id: 'wo-1',
  work_order_number: 'WO-000501',
  organization_id: 'org-1',
  title: 'PM Inspection — CNC Lathe',
  description: null,
  work_type: 'PM',
  priority: 'MEDIUM',
  source_type: 'PM_OCCURRENCE',
  asset_id: 'asset-1',
  asset_code: 'CNC-01',
  asset_name: 'CNC Lathe 01',
  location_id: null,
  assignee_name: 'Alex Tech',
  status: 'COMPLETED',
  requires_verification: false,
  requires_approval: false,
  approved_at: null,
  scheduled_start_at: '2026-12-10T08:00:00Z',
  due_at: '2026-12-10T12:00:00Z',
  started_at: '2026-12-10T08:15:00Z',
  completed_at: '2026-12-10T10:15:00Z',
  verified_at: null,
  closed_at: null,
  cancelled_at: null,
  cancellation_reason: null,
  active_assignment: null,
  pm_occurrence_id: null,
  pm_schedule_id: null,
  pm_assignment_batch_id: null,
  created_at: '2026-12-10T07:00:00Z',
  updated_at: '2026-12-10T10:15:00Z',
  completion_notes: null,
  verification_notes: null,
  closure_notes: null,
  correlation_id: null,
  origin: null,
  assignments: [],
  status_history: [],
  checklist: {
    id: 'chk-1',
    checklist_template_id: 'tpl-1',
    checklist_template_version_id: 'ver-1',
    template_code_snapshot: 'CHK-1',
    template_name_snapshot: 'Cleaning & Housekeeping',
    version_number_snapshot: 1,
    is_multi_checklist: false,
    checklist_sources_snapshot: [],
    checkpoint_rules_snapshot: [],
    created_at: '2026-12-10T07:00:00Z',
  },
};

describe('In-App Evidence Viewer & Gallery', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    Object.defineProperty(URL, 'createObjectURL', {
      value: vi.fn(() => 'blob:mock-evidence'),
      writable: true,
    });
    Object.defineProperty(URL, 'revokeObjectURL', {
      value: vi.fn(),
      writable: true,
    });

    mockDownloadEvidence.mockImplementation((_woId: string, evidenceId: string) => {
      if (evidenceId === 'ev-video') {
        return Promise.resolve(new Blob(['mp4'], { type: 'video/mp4' }));
      }
      if (evidenceId === 'ev-pdf') {
        return Promise.resolve(new Blob(['%PDF-1.4'], { type: 'application/pdf' }));
      }
      return Promise.resolve(new Blob(['png'], { type: 'image/png' }));
    });
  });

  it('supports viewing photo, video, and PDF inline inside EvidencePreviewModal with carousel controls', async () => {
    function Harness() {
      const [activeId, setActiveId] = useState<string | null>('ev-photo');
      return (
        <EvidencePreviewModal
          workOrderId="wo-1"
          items={sampleEvidence}
          activeEvidenceId={activeId}
          onSelectEvidence={setActiveId}
          onClose={() => setActiveId(null)}
        />
      );
    }

    render(<Harness />);

    // 1. Photo renders inline with zoom controls
    await waitFor(() => {
      expect(screen.getByAltText('gauge_photo.png')).toBeInTheDocument();
    });
    expect(screen.getByText('100%')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
    expect(screen.getByText('125%')).toBeInTheDocument();

    // 2. Next switches to Video player inline
    fireEvent.click(screen.getByRole('button', { name: 'Next evidence' }));
    await waitFor(() => {
      expect(document.querySelector('video')).not.toBeNull();
    });

    // 3. Next switches to PDF iframe inline
    fireEvent.click(screen.getByRole('button', { name: 'Next evidence' }));
    await waitFor(() => {
      expect(screen.getByTitle('calibration_cert.pdf')).toBeInTheDocument();
    });
  });

  it('renders both View and Download controls on EvidenceAttachmentList cards', () => {
    const onView = vi.fn();
    const onDownload = vi.fn();

    render(
      <EvidenceAttachmentList
        evidence={sampleEvidence}
        onView={onView}
        onDownload={onDownload}
        layout="gallery"
      />
    );

    fireEvent.click(screen.getByRole('button', { name: 'Preview gauge_photo.png' }));
    expect(onView).toHaveBeenCalledWith(sampleEvidence[0]);

    fireEvent.click(screen.getByRole('button', { name: 'Download spindle_run.mp4' }));
    expect(onDownload).toHaveBeenCalledWith(sampleEvidence[1]);
  });

  it('shows Uploaded Execution Evidence gallery on WorkOrderDetailPage and previews on click', async () => {
    mockDetailQuery.mockReturnValue({
      data: sampleWorkOrder,
      isLoading: false,
      isError: false,
    });
    mockExecutionQuery.mockReturnValue({
      data: {
        work_order: sampleWorkOrder,
        responses: [],
        evidence: sampleEvidence,
        completeness: {
          total_checkpoints: 0,
          required_checkpoints: 0,
          required_answered: 0,
          required_unanswered: 0,
          optional_answered: 0,
          missing_required_photo_count: 0,
          missing_required_video_count: 0,
          missing_required_document_count: 0,
          missing_items: [],
          ready_for_submission: true,
        },
      },
      isLoading: false,
      isError: false,
    });

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/work-orders/wo-1']}>
          <Routes>
            <Route path="/work-orders/:workOrderId" element={<WorkOrderDetailPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );

    expect(screen.getByText('Uploaded Execution Evidence')).toBeInTheDocument();
    expect(screen.getByText('3 files')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Preview gauge_photo.png' }));
    await waitFor(() => {
      expect(screen.getByTestId('evidence-preview-modal')).toBeInTheDocument();
      expect(screen.getByAltText('gauge_photo.png')).toBeInTheDocument();
    });
  });
});
