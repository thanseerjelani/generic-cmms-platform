import { Alert } from '@/components/feedback/Alert';
import { Table } from '@/components/ui/Table';
import { useAuthStore } from '@/store/auth.store';
import type { Department } from '@/types/api';

import { DepartmentsHeader } from '../components/DepartmentsHeader';
import { DepartmentModal } from '../components/dialogs/DepartmentModal';
import { useDepartmentsActions } from '../hooks/useDepartmentsActions';
import { useDepartmentsData } from '../hooks/useDepartmentsData';
import { getDepartmentTableColumns } from '../utils/departments.columns';

export function DepartmentsPage() {
  const { hasPermission } = useAuthStore();
  const canManage = hasPermission('departments.manage');

  const { departments, isLoading, error, setError, loadDepartments } = useDepartmentsData();

  const {
    modalOpen,
    editingDept,
    isSubmitting,
    openCreateModal,
    openEditModal,
    closeModal,
    handleSaveDepartment,
    handleArchive,
  } = useDepartmentsActions({
    loadDepartments,
    setError,
  });

  const departmentColumns = getDepartmentTableColumns({
    canManage,
    onEdit: openEditModal,
    onArchive: handleArchive,
  });

  return (
    <div className="space-y-6">
      <DepartmentsHeader canManage={canManage} onCreateClick={openCreateModal} />

      {error && (
        <Alert type="error" title="Department Error">
          {error}
        </Alert>
      )}

      {/* Table */}
      {isLoading ? (
        <div className="rounded-md border border-border bg-card p-8 text-center text-muted-foreground">
          <div className="inline-flex items-center gap-2">
            <div className="h-4 w-4 animate-spin rounded-full border-2 border-primary border-t-transparent" />
            Loading departments...
          </div>
        </div>
      ) : (
        <Table<Department>
          columns={departmentColumns}
          data={departments}
          rowKey="id"
          emptyMessage='No departments found. Click "Create Department" to define your first division.'
        />
      )}

      {/* Create / Edit Department Modal */}
      <DepartmentModal
        isOpen={modalOpen}
        onClose={closeModal}
        editingDept={editingDept}
        isSubmitting={isSubmitting}
        onSubmit={handleSaveDepartment}
      />
    </div>
  );
}
