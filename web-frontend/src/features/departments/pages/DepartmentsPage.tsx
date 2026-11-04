import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Archive, Edit2, Plus, X } from 'lucide-react';
import { z } from 'zod';

import { Alert } from '@/components/feedback/Alert';
import { SelectField, TextField, TextareaField } from '@/components/forms';
import { Button } from '@/components/ui/Button';
import { departmentsApi } from '@/lib/api/departments.api';
import { useAuthStore } from '@/store/auth.store';
import type { Department } from '@/types/api';

const deptSchema = z.object({
  department_code: z.string().min(1, 'Code is required').max(40),
  name: z.string().min(2, 'Name is required').max(120),
  description: z.string().optional(),
  status: z.enum(['ACTIVE', 'INACTIVE', 'ARCHIVED']).default('ACTIVE'),
});

type DeptFormData = z.infer<typeof deptSchema>;

export function DepartmentsPage() {
  const { hasPermission } = useAuthStore();
  const canManage = hasPermission('departments.manage');

  const [departments, setDepartments] = useState<Department[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingDept, setEditingDept] = useState<Department | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<DeptFormData>({
    resolver: zodResolver(deptSchema),
    mode: 'onTouched',
    reValidateMode: 'onChange',
    defaultValues: {
      department_code: '',
      name: '',
      description: '',
      status: 'ACTIVE',
    },
  });

  const loadDepartments = async () => {
    setIsLoading(true);
    try {
      const data = await departmentsApi.listDepartments();
      setDepartments(data);
    } catch {
      setError('Unable to load organizational departments.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadDepartments();
  }, []);

  const openCreateModal = () => {
    setEditingDept(null);
    reset({
      department_code: '',
      name: '',
      description: '',
      status: 'ACTIVE',
    });
    setModalOpen(true);
  };

  const openEditModal = (dept: Department) => {
    setEditingDept(dept);
    reset({
      department_code: dept.department_code,
      name: dept.name,
      description: dept.description || '',
      status: dept.status,
    });
    setModalOpen(true);
  };

  const onSubmit = async (data: DeptFormData) => {
    setIsSubmitting(true);
    setError(null);

    try {
      if (editingDept) {
        await departmentsApi.updateDepartment(editingDept.id, {
          name: data.name,
          description: data.description || null,
          status: data.status,
        });
      } else {
        await departmentsApi.createDepartment({
          department_code: data.department_code.toUpperCase(),
          name: data.name,
          description: data.description || null,
          status: data.status,
        });
      }
      setModalOpen(false);
      await loadDepartments();
    } catch (err: unknown) {
      const errorObj = err as { response?: { data?: { message?: string } } };
      setError(errorObj.response?.data?.message || 'Operation failed.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleArchive = async (id: string) => {
    if (!window.confirm('Are you sure you want to archive this department?')) return;
    try {
      await departmentsApi.deleteDepartment(id);
      await loadDepartments();
    } catch {
      setError('Failed to archive department.');
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-border pb-4">
        <div>
          <h1 className="font-display text-xl font-bold tracking-tight text-foreground sm:text-2xl">
            Departments
          </h1>
          <p className="text-xs text-muted-foreground">
            Manage organizational plant divisions and maintenance allocations.
          </p>
        </div>

        {canManage && (
          <Button
            variant="primary"
            size="sm"
            onClick={openCreateModal}
            leftIcon={<Plus className="h-4 w-4" />}
          >
            Create Department
          </Button>
        )}
      </div>

      {error && (
        <Alert type="error" title="Department Error">
          {error}
        </Alert>
      )}

      {/* Table */}
      <div className="rounded-md border border-border bg-card overflow-hidden">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-border bg-muted/40 font-mono text-[11px] font-semibold text-muted-foreground uppercase">
            <tr>
              <th className="px-4 py-3">Code</th>
              <th className="px-4 py-3">Name</th>
              <th className="px-4 py-3">Description</th>
              <th className="px-4 py-3">Status</th>
              {canManage && <th className="px-4 py-3 text-right">Actions</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {isLoading ? (
              <tr>
                <td colSpan={canManage ? 5 : 4} className="p-8 text-center text-muted-foreground">
                  <div className="inline-flex items-center gap-2">
                    <div className="h-4 w-4 animate-spin rounded-full border-2 border-primary border-t-transparent" />
                    Loading departments...
                  </div>
                </td>
              </tr>
            ) : departments.length === 0 ? (
              <tr>
                <td colSpan={canManage ? 5 : 4} className="p-8 text-center text-muted-foreground">
                  No departments found. Click &quot;Create Department&quot; to define your first division.
                </td>
              </tr>
            ) : (
              departments.map((dept) => (
                <tr key={dept.id} className="hover:bg-muted/30 transition-colors">
                  <td className="px-4 py-3 font-mono font-semibold text-foreground">
                    {dept.department_code}
                  </td>
                  <td className="px-4 py-3 font-medium text-foreground">{dept.name}</td>
                  <td className="px-4 py-3 text-muted-foreground max-w-xs truncate">
                    {dept.description || '—'}
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`inline-flex rounded px-2 py-0.5 text-[10px] font-bold uppercase ${
                        dept.status === 'ACTIVE'
                          ? 'bg-success/10 text-success'
                          : 'bg-muted text-muted-foreground'
                      }`}
                    >
                      {dept.status}
                    </span>
                  </td>
                  {canManage && (
                    <td className="px-4 py-3 text-right space-x-2">
                      <button
                        type="button"
                        onClick={() => openEditModal(dept)}
                        aria-label="Edit department"
                        className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                      >
                        <Edit2 className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleArchive(dept.id)}
                        aria-label="Archive department"
                        className="rounded p-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                      >
                        <Archive className="h-3.5 w-3.5" />
                      </button>
                    </td>
                  )}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Modal Dialog */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="fixed inset-0 bg-background/80 backdrop-blur-sm" onClick={() => setModalOpen(false)} />
          <div className="relative w-full max-w-md rounded-lg border border-border bg-card p-6 shadow-lg z-10 space-y-4">
            <div className="flex items-center justify-between border-b border-border pb-3">
              <h2 className="font-display text-base font-bold text-foreground">
                {editingDept ? 'Edit Department' : 'Create New Department'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded p-1 text-muted-foreground hover:text-foreground"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
              <TextField
                id="department_code"
                label="Department Code"
                required
                disabled={!!editingDept}
                placeholder="e.g. MECH-MAINT"
                error={errors.department_code?.message}
                {...register('department_code')}
              />

              <TextField
                id="name"
                label="Department Name"
                required
                placeholder="e.g. Mechanical Maintenance"
                error={errors.name?.message}
                {...register('name')}
              />

              <TextareaField
                id="description"
                label="Description"
                placeholder="Operational scope, equipment lines..."
                error={errors.description?.message}
                {...register('description')}
              />

              {editingDept && (
                <SelectField
                  id="status"
                  label="Operational Status"
                  options={[
                    { value: 'ACTIVE', label: 'Active' },
                    { value: 'INACTIVE', label: 'Inactive' },
                    { value: 'ARCHIVED', label: 'Archived' },
                  ]}
                  error={errors.status?.message}
                  {...register('status')}
                />
              )}

              <div className="flex justify-end gap-2 pt-2 border-t border-border">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setModalOpen(false)}
                >
                  Cancel
                </Button>
                <Button type="submit" variant="primary" size="sm" isLoading={isSubmitting}>
                  {editingDept ? 'Save Changes' : 'Create Department'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
