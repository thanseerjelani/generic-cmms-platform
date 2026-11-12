import { Alert } from '@/components/feedback/Alert';
import { Table } from '@/components/ui/Table';
import { useAuthStore } from '@/store/auth.store';
import type { Shift } from '@/types/api';

import { ShiftsHeader } from '../components/ShiftsHeader';
import { ShiftModal } from '../components/dialogs/ShiftModal';
import { useShiftsActions } from '../hooks/useShiftsActions';
import { useShiftsData } from '../hooks/useShiftsData';
import { getShiftTableColumns } from '../utils/shifts.columns';

export function ShiftsPage() {
  const { hasPermission } = useAuthStore();
  const canManage = hasPermission('shifts.manage');

  const { shifts, isLoading, error, setError, loadShifts } = useShiftsData();

  const {
    modalOpen,
    editingShift,
    isSubmitting,
    openCreateModal,
    openEditModal,
    closeModal,
    handleSaveShift,
    handleDeactivate,
  } = useShiftsActions({
    loadShifts,
    setError,
  });

  const shiftColumns = getShiftTableColumns({
    canManage,
    onEdit: openEditModal,
    onDeactivate: handleDeactivate,
  });

  return (
    <div className="space-y-6">
      {/* Header */}
      <ShiftsHeader canManage={canManage} onCreateClick={openCreateModal} />

      {error && (
        <Alert type="error" title="Shift Error">
          {error}
        </Alert>
      )}

      {/* Table */}
      {isLoading ? (
        <div className="rounded-md border border-border bg-card p-8 text-center text-muted-foreground">
          <div className="inline-flex items-center gap-2">
            <div className="h-4 w-4 animate-spin rounded-full border-2 border-primary border-t-transparent" />
            Loading shifts...
          </div>
        </div>
      ) : (
        <Table<Shift>
          columns={shiftColumns}
          data={shifts}
          rowKey="id"
          emptyMessage='No shifts defined. Click "Create Shift" to establish maintenance coverage.'
        />
      )}

      {/* Create / Edit Shift Modal */}
      <ShiftModal
        isOpen={modalOpen}
        onClose={closeModal}
        editingShift={editingShift}
        isSubmitting={isSubmitting}
        onSubmit={handleSaveShift}
      />
    </div>
  );
}
