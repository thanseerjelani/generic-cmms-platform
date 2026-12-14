import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { NotificationsMenu } from '@/components/navigation/NotificationsMenu';
import { NotificationsPage } from '@/features/notifications/pages/NotificationsPage';
import type { InAppNotification } from '@/features/notifications/types/notification.types';

const mockListQuery = vi.fn();
const mockUnreadQuery = vi.fn();
const mockMarkReadMutateAsync = vi.fn();
const mockMarkAllMutateAsync = vi.fn();

vi.mock('@/features/notifications/hooks/useNotificationQueries', () => ({
  useNotificationsListQuery: (...args: unknown[]) => mockListQuery(...args),
  useUnreadNotificationCountQuery: (...args: unknown[]) => mockUnreadQuery(...args),
}));

vi.mock('@/features/notifications/hooks/useNotificationMutations', () => ({
  useMarkNotificationReadMutation: () => ({
    mutateAsync: mockMarkReadMutateAsync,
    isPending: false,
  }),
  useMarkAllNotificationsReadMutation: () => ({
    mutateAsync: mockMarkAllMutateAsync,
    isPending: false,
  }),
}));

function renderUi(ui: React.ReactElement) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>
  );
}

const sampleNotifications: InAppNotification[] = [
  {
    id: 'notif-1',
    event_type: 'work_order.completed.v1',
    category: 'WORK_ORDER',
    title: 'Work Order Completed: WO-000042',
    message: 'Abhishek Tech completed WO-000042 (CNC Lathe 01).',
    entity_type: 'WORK_ORDER',
    entity_id: 'wo-42',
    action_url: '/work-orders/wo-42',
    actor_user_id: 'tech-1',
    actor_name: 'Abhishek Tech',
    metadata_json: {},
    is_read: false,
    read_at: null,
    created_at: new Date().toISOString(),
  },
  {
    id: 'notif-2',
    event_type: 'pm.assignment.activated.v1',
    category: 'PM_ASSIGNMENT',
    title: 'PM Assignment Activated: PMB-000010',
    message: 'Rita Manager activated PM assignment PMB-000010 for CNC Lathe 01.',
    entity_type: 'PM_ASSIGNMENT_BATCH',
    entity_id: 'batch-10',
    action_url: '/pm/assignments',
    actor_user_id: 'mgr-1',
    actor_name: 'Rita Manager',
    metadata_json: {},
    is_read: true,
    read_at: new Date().toISOString(),
    created_at: new Date().toISOString(),
  },
];

describe('NotificationsMenu & NotificationsPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockMarkReadMutateAsync.mockResolvedValue({});
    mockMarkAllMutateAsync.mockResolvedValue({ marked_count: 1 });
    mockUnreadQuery.mockReturnValue({
      data: { unread_count: 1 },
      isLoading: false,
    });
    mockListQuery.mockReturnValue({
      data: {
        items: sampleNotifications,
        total: 2,
        unread_count: 1,
        page: 1,
        page_size: 20,
      },
      isLoading: false,
      isError: false,
    });
  });

  it('renders header bell unread badge, opens latest notifications popover, and marks all read', () => {
    renderUi(<NotificationsMenu />);

    expect(screen.getByTestId('notifications-unread-badge')).toHaveTextContent('1');

    fireEvent.click(screen.getByRole('button', { name: /Notifications \(1 unread\)/i }));

    expect(screen.getByText('Work Order Completed: WO-000042')).toBeInTheDocument();
    expect(screen.getByText('PM Assignment Activated: PMB-000010')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /View all notifications/i })).toHaveAttribute(
      'href',
      '/notifications'
    );

    fireEvent.click(screen.getByRole('button', { name: /Mark all read/i }));
    expect(mockMarkAllMutateAsync).toHaveBeenCalledTimes(1);
  });

  it('renders dedicated NotificationsPage with filters and mark-read actions', () => {
    renderUi(<NotificationsPage />);

    expect(screen.getByText('Work Order Completed: WO-000042')).toBeInTheDocument();
    expect(screen.getByText('PM Assignment Activated: PMB-000010')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Mark Read/i }));
    expect(mockMarkReadMutateAsync).toHaveBeenCalledWith('notif-1');

    fireEvent.click(screen.getByRole('button', { name: /Unread \(1\)/i }));
    expect(mockListQuery).toHaveBeenLastCalledWith(
      expect.objectContaining({ unread_only: true, page: 1 })
    );
  });
});
