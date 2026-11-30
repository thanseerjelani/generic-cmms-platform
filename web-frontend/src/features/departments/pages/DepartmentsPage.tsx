import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  Building2,
  ChevronDown,
  ChevronUp,
  Clock,
  Edit2,
  MapPin,
  MoreVertical,
  Pencil,
  Plus,
  Moon,
  Power,
  PowerOff,
  RefreshCw,
  Search,
  Sun,
  Trash2,
  X,
} from 'lucide-react';
import { z } from 'zod';

import { SelectField, TextField, TextareaField } from '@/components/forms';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { SelectLocationModal } from '@/features/departments/components/SelectLocationModal';
import { CreateLocationModal } from '@/features/locations/components/dialogs/CreateLocationModal';
import { departmentsApi } from '@/lib/api/departments.api';
import { locationsApi } from '@/lib/api/locations.api';
import { shiftsApi } from '@/lib/api/shifts.api';
import { useAuthStore } from '@/store/auth.store';
import { confirmAction, confirmDelete } from '@/store/confirm.store';
import { toast } from '@/store/toast.store';
import type { Department, Shift } from '@/types/api';

const deptSchema = z.object({
  department_code: z.string().min(1, 'Code is required').max(40),
  name: z.string().min(2, 'Name is required').max(120),
  description: z.string().optional(),
  status: z.enum(['ACTIVE', 'INACTIVE', 'ARCHIVED']).default('ACTIVE'),
});

type DeptFormData = z.infer<typeof deptSchema>;

const TABLE_PAGE_SIZE = 5;
const EDIT_LOCATION_KEY = '__edit__';

interface ShiftDraft {
  key: string;
  id?: string;
  name: string;
  start_time: string;
  end_time: string;
  is_night_shift: boolean;
}

interface DeptDraft {
  key: string;
  department_code: string;
  name: string;
  description: string;
  location_id: string | null;
  location_name: string;
  location_code: string;
  address: string;
}

function makeDraftKey() {
  return `draft-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function emptyDeptDraft(): DeptDraft {
  return {
    key: makeDraftKey(),
    department_code: '',
    name: '',
    description: '',
    location_id: null,
    location_name: '',
    location_code: '',
    address: '',
  };
}

function emptyShiftDraft(): ShiftDraft {
  return {
    key: makeDraftKey(),
    name: '',
    start_time: '06:00',
    end_time: '14:00',
    is_night_shift: false,
  };
}

function toShiftCode(name: string, index: number, departmentCode: string): string {
  const base =
    name
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, '_')
      .replace(/^_|_$/g, '')
      .slice(0, 16) || `SHIFT${index + 1}`;
  const prefix = departmentCode.replace(/[^A-Z0-9]/gi, '').slice(0, 8).toUpperCase() || 'DEPT';
  return `${prefix}_${base}_${index + 1}`.slice(0, 40);
}

function calcDurationHours(start: string, end: string, isNightShift: boolean): number {
  const [sh, sm] = start.split(':').map(Number);
  const [eh, em] = end.split(':').map(Number);
  if ([sh, sm, eh, em].some((n) => Number.isNaN(n))) return 0;
  const startM = sh * 60 + sm;
  let endM = eh * 60 + em;
  if (isNightShift || endM <= startM) endM += 24 * 60;
  return Math.max(0, Math.round(((endM - startM) / 60) * 10) / 10);
}

function formatTimeDisplay(time: string): string {
  const [hStr, mStr] = time.slice(0, 5).split(':');
  const h = Number(hStr);
  const m = Number(mStr);
  if (Number.isNaN(h) || Number.isNaN(m)) return time;
  const period = h >= 12 ? 'PM' : 'AM';
  const hour12 = h % 12 || 12;
  return `${String(hour12).padStart(2, '0')}:${String(m).padStart(2, '0')} ${period}`;
}

export function DepartmentsPage() {
  const { hasPermission } = useAuthStore();
  const canManageDepartments = hasPermission('departments.manage');
  const canReadShifts = hasPermission('shifts.read');
  const canManageShifts = hasPermission('shifts.manage');

  const [departments, setDepartments] = useState<Department[]>([]);
  const [shifts, setShifts] = useState<Shift[]>([]);
  const [isLoadingDepts, setIsLoadingDepts] = useState(true);
  const [isLoadingShifts, setIsLoadingShifts] = useState(false);

  const [deptSectionOpen, setDeptSectionOpen] = useState(true);
  const [shiftSectionOpen, setShiftSectionOpen] = useState(true);
  const [selectedDepartmentId, setSelectedDepartmentId] = useState('');
  const [deptSearch, setDeptSearch] = useState('');
  const [deptPage, setDeptPage] = useState(1);
  const [shiftPage, setShiftPage] = useState(1);
  const [deptActionsOpenId, setDeptActionsOpenId] = useState<string | null>(null);
  const [deptMenuPos, setDeptMenuPos] = useState<{ top: number; left: number } | null>(null);
  const deptActionBtnRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const deptMenuRef = useRef<HTMLDivElement | null>(null);

  const [shiftActionsOpenId, setShiftActionsOpenId] = useState<string | null>(null);
  const [shiftMenuPos, setShiftMenuPos] = useState<{ top: number; left: number } | null>(null);
  const shiftActionBtnRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const shiftMenuRef = useRef<HTMLDivElement | null>(null);

  const [deptModalOpen, setDeptModalOpen] = useState(false);
  const [editingDept, setEditingDept] = useState<Department | null>(null);
  const [isSubmittingDept, setIsSubmittingDept] = useState(false);
  const [deptDrafts, setDeptDrafts] = useState<DeptDraft[]>([emptyDeptDraft()]);
  const [locationPickerDraftKey, setLocationPickerDraftKey] = useState<string | null>(null);
  const [createLocationOpen, setCreateLocationOpen] = useState(false);
  const [editLocation, setEditLocation] = useState<{
    location_id: string | null;
    location_name: string;
    location_code: string;
    address: string;
  }>({
    location_id: null,
    location_name: '',
    location_code: '',
    address: '',
  });

  const [shiftModalOpen, setShiftModalOpen] = useState(false);
  const [shiftDrafts, setShiftDrafts] = useState<ShiftDraft[]>([emptyShiftDraft()]);
  const [isSubmittingShifts, setIsSubmittingShifts] = useState(false);
  const [editingShift, setEditingShift] = useState<Shift | null>(null);
  const [singleShiftModalOpen, setSingleShiftModalOpen] = useState(false);
  const [isSubmittingSingleShift, setIsSubmittingSingleShift] = useState(false);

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

  const singleShiftForm = useForm({
    defaultValues: {
      name: '',
      start_time: '06:00',
      end_time: '14:00',
      is_night_shift: false,
      status: 'ACTIVE' as 'ACTIVE' | 'INACTIVE',
    },
  });

  const selectedDepartment = useMemo(
    () => departments.find((d) => d.id === selectedDepartmentId) ?? null,
    [departments, selectedDepartmentId],
  );

  const departmentShifts = useMemo(
    () => shifts.filter((s) => s.department_id === selectedDepartmentId),
    [shifts, selectedDepartmentId],
  );

  const filteredDepartments = useMemo(() => {
    const term = deptSearch.trim().toLowerCase();
    if (!term) return departments;
    return departments.filter((d) => {
      const haystack = [
        d.department_code,
        d.name,
        d.description || '',
        d.address || '',
        d.default_location_name || '',
        d.default_location_code || '',
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(term);
    });
  }, [departments, deptSearch]);

  const deptTotalPages = Math.max(1, Math.ceil(filteredDepartments.length / TABLE_PAGE_SIZE));
  const shiftTotalPages = Math.max(1, Math.ceil(departmentShifts.length / TABLE_PAGE_SIZE));

  const pagedDepartments = useMemo(() => {
    const page = Math.min(deptPage, deptTotalPages);
    const start = (page - 1) * TABLE_PAGE_SIZE;
    return filteredDepartments.slice(start, start + TABLE_PAGE_SIZE);
  }, [filteredDepartments, deptPage, deptTotalPages]);

  const pagedDepartmentShifts = useMemo(() => {
    const page = Math.min(shiftPage, shiftTotalPages);
    const start = (page - 1) * TABLE_PAGE_SIZE;
    return departmentShifts.slice(start, start + TABLE_PAGE_SIZE);
  }, [departmentShifts, shiftPage, shiftTotalPages]);

  useEffect(() => {
    setDeptPage(1);
  }, [deptSearch]);

  useEffect(() => {
    setDeptPage((prev) => Math.min(prev, deptTotalPages));
  }, [deptTotalPages]);

  useEffect(() => {
    setShiftPage(1);
  }, [selectedDepartmentId]);

  useEffect(() => {
    setShiftPage((prev) => Math.min(prev, shiftTotalPages));
  }, [shiftTotalPages]);

  const loadDepartments = useCallback(async () => {
    setIsLoadingDepts(true);
    try {
      const data = await departmentsApi.listDepartments();
      setDepartments(data);
      setSelectedDepartmentId((prev) => {
        if (prev && data.some((d) => d.id === prev)) return prev;
        return '';
      });
    } catch {
      toast.error('Unable to load organizational departments.');
    } finally {
      setIsLoadingDepts(false);
    }
  }, []);

  const loadShiftsForDepartment = useCallback(async (departmentId: string) => {
    if (!departmentId || !hasPermission('shifts.read')) {
      setShifts([]);
      return;
    }
    setIsLoadingShifts(true);
    try {
      const data = await shiftsApi.listShifts({ department_id: departmentId });
      setShifts(data);
    } catch {
      toast.error('Unable to load shifts for the selected department.');
    } finally {
      setIsLoadingShifts(false);
    }
  }, [hasPermission]);

  useEffect(() => {
    loadDepartments();
  }, [loadDepartments]);

  useEffect(() => {
    if (selectedDepartmentId && canReadShifts) {
      loadShiftsForDepartment(selectedDepartmentId);
    } else {
      setShifts([]);
    }
  }, [selectedDepartmentId, canReadShifts, loadShiftsForDepartment]);

  const openCreateDeptModal = () => {
    setEditingDept(null);
    setDeptDrafts([emptyDeptDraft()]);
    setEditLocation({
      location_id: null,
      location_name: '',
      location_code: '',
      address: '',
    });
    setDeptModalOpen(true);
  };

  const updateDeptDraft = (key: string, patch: Partial<DeptDraft>) => {
    setDeptDrafts((prev) => prev.map((d) => (d.key === key ? { ...d, ...patch } : d)));
  };

  const addDeptDraft = () => {
    setDeptDrafts((prev) => [...prev, emptyDeptDraft()]);
  };

  const removeDeptDraft = (key: string) => {
    setDeptDrafts((prev) => (prev.length <= 1 ? prev : prev.filter((d) => d.key !== key)));
  };

  const openEditDeptModal = async (dept: Department) => {
    setEditingDept(dept);
    setDeptActionsOpenId(null);
    setDeptMenuPos(null);
    reset({
      department_code: dept.department_code,
      name: dept.name,
      description: dept.description || '',
      status: dept.status,
    });
    setEditLocation({
      location_id: dept.default_location_id ?? null,
      location_name: '',
      location_code: '',
      address: dept.address || '',
    });
    setDeptModalOpen(true);

    if (dept.default_location_id) {
      try {
        const detail = await locationsApi.getLocationDetail(dept.default_location_id);
        setEditLocation((prev) => ({
          ...prev,
          location_id: detail.id,
          location_name: detail.name,
          location_code: detail.location_code,
          address: prev.address || detail.address || '',
        }));
      } catch {
        // Keep ID; name may remain empty if location was removed.
      }
    }
  };

  const activeDeptForMenu = useMemo(
    () => departments.find((d) => d.id === deptActionsOpenId) ?? null,
    [departments, deptActionsOpenId],
  );

  const activeShiftForMenu = useMemo(
    () => departmentShifts.find((s) => s.id === shiftActionsOpenId) ?? null,
    [departmentShifts, shiftActionsOpenId],
  );

  const onSubmitDept = async (data: DeptFormData) => {
    if (!editingDept) return;
    setIsSubmittingDept(true);

    try {
      await departmentsApi.updateDepartment(editingDept.id, {
        name: data.name,
        description: data.description || null,
        status: data.status,
        default_location_id: editLocation.location_id,
        address: editLocation.address.trim() || null,
      });
      setDeptModalOpen(false);
      await loadDepartments();
      toast.success('Department updated successfully.');
    } catch (err: unknown) {
      const errorObj = err as { response?: { data?: { message?: string } }; message?: string };
      toast.error(
        errorObj.response?.data?.message ||
          errorObj.message ||
          'Department operation failed.',
      );
    } finally {
      setIsSubmittingDept(false);
    }
  };

  const onCreateDepartments = async () => {
    setIsSubmittingDept(true);

    const invalid = deptDrafts.some(
      (d) => !d.department_code.trim() || d.name.trim().length < 2,
    );
    if (invalid) {
      toast.error('Each department needs a code and a name (at least 2 characters).');
      setIsSubmittingDept(false);
      return;
    }

    const codes = deptDrafts.map((d) => d.department_code.trim().toUpperCase());
    if (new Set(codes).size !== codes.length) {
      toast.error('Department codes must be unique within this form.');
      setIsSubmittingDept(false);
      return;
    }

    try {
      const createdList: Department[] = [];
      for (const draft of deptDrafts) {
        const created = await departmentsApi.createDepartment({
          department_code: draft.department_code.trim().toUpperCase(),
          name: draft.name.trim(),
          description: draft.description.trim() || null,
          default_location_id: draft.location_id,
          address: draft.address.trim() || null,
          status: 'ACTIVE',
        });
        createdList.push(created);
      }

      setDeptModalOpen(false);
      setDeptDrafts([emptyDeptDraft()]);
      setLocationPickerDraftKey(null);
      await loadDepartments();
      const last = createdList[createdList.length - 1];
      if (last) {
        setSelectedDepartmentId(last.id);
        setShiftSectionOpen(true);
      }
      toast.success(
        createdList.length > 1
          ? `${createdList.length} departments created successfully.`
          : 'Department created successfully.',
      );
    } catch (err: unknown) {
      const errorObj = err as { response?: { data?: { message?: string } }; message?: string };
      toast.error(
        errorObj.response?.data?.message ||
          errorObj.message ||
          'Failed to create one or more departments.',
      );
    } finally {
      setIsSubmittingDept(false);
    }
  };

  const handleToggleDeptStatus = async (dept: Department) => {
    setDeptActionsOpenId(null);
    setDeptMenuPos(null);
    const nextStatus = dept.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE';
    const action = nextStatus === 'ACTIVE' ? 'activate' : 'deactivate';
    const { confirmed } = await confirmAction({
      title: nextStatus === 'ACTIVE' ? 'Confirm Activate' : 'Confirm Deactivate',
      message: `Are you sure you want to ${action} "${dept.name}"?`,
      confirmText: nextStatus === 'ACTIVE' ? 'Activate' : 'Deactivate',
      variant: nextStatus === 'ACTIVE' ? 'primary' : 'warning',
      showRemarks: false,
    });
    if (!confirmed) return;
    try {
      await departmentsApi.updateDepartment(dept.id, { status: nextStatus });
      await loadDepartments();
      toast.success(`Department ${action}d successfully.`);
    } catch {
      toast.error(`Failed to ${action} department.`);
    }
  };

  const handleDeleteDept = async (id: string, name?: string) => {
    setDeptActionsOpenId(null);
    setDeptMenuPos(null);
    const { confirmed } = await confirmDelete(
      name
        ? `Are you sure you want to delete "${name}"? This cannot be undone.`
        : 'Are you sure you want to delete this department? This cannot be undone.',
    );
    if (!confirmed) return;
    try {
      await departmentsApi.deleteDepartment(id);
      if (selectedDepartmentId === id) setSelectedDepartmentId('');
      await loadDepartments();
      toast.success('Department deleted successfully.');
    } catch {
      toast.error('Failed to delete department.');
    }
  };

  useLayoutEffect(() => {
    if (!deptActionsOpenId) {
      setDeptMenuPos(null);
      return;
    }
    const btn = deptActionBtnRefs.current[deptActionsOpenId];
    if (!btn) return;

    const placeMenu = () => {
      const rect = btn.getBoundingClientRect();
      const menuWidth = 160;
      const menuHeight = 148;
      const gap = 4;
      const spaceBelow = window.innerHeight - rect.bottom;
      const openUp = spaceBelow < menuHeight + gap;
      const top = openUp ? rect.top - menuHeight - gap : rect.bottom + gap;
      const left = Math.min(
        Math.max(8, rect.right - menuWidth),
        window.innerWidth - menuWidth - 8,
      );
      setDeptMenuPos({ top, left });
    };

    placeMenu();
    window.addEventListener('scroll', placeMenu, true);
    window.addEventListener('resize', placeMenu);
    return () => {
      window.removeEventListener('scroll', placeMenu, true);
      window.removeEventListener('resize', placeMenu);
    };
  }, [deptActionsOpenId]);

  useEffect(() => {
    if (!deptActionsOpenId) return;

    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      const btn = deptActionBtnRefs.current[deptActionsOpenId];
      if (deptMenuRef.current?.contains(target) || btn?.contains(target)) return;
      setDeptActionsOpenId(null);
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setDeptActionsOpenId(null);
    };

    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [deptActionsOpenId]);

  useLayoutEffect(() => {
    if (!shiftActionsOpenId) {
      setShiftMenuPos(null);
      return;
    }
    const btn = shiftActionBtnRefs.current[shiftActionsOpenId];
    if (!btn) return;

    const placeMenu = () => {
      const rect = btn.getBoundingClientRect();
      const menuWidth = 160;
      const menuHeight = 148;
      const gap = 4;
      const spaceBelow = window.innerHeight - rect.bottom;
      const openUp = spaceBelow < menuHeight + gap;
      const top = openUp ? rect.top - menuHeight - gap : rect.bottom + gap;
      const left = Math.min(
        Math.max(8, rect.right - menuWidth),
        window.innerWidth - menuWidth - 8,
      );
      setShiftMenuPos({ top, left });
    };

    placeMenu();
    window.addEventListener('scroll', placeMenu, true);
    window.addEventListener('resize', placeMenu);
    return () => {
      window.removeEventListener('scroll', placeMenu, true);
      window.removeEventListener('resize', placeMenu);
    };
  }, [shiftActionsOpenId]);

  useEffect(() => {
    if (!shiftActionsOpenId) return;

    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      const btn = shiftActionBtnRefs.current[shiftActionsOpenId];
      if (shiftMenuRef.current?.contains(target) || btn?.contains(target)) return;
      setShiftActionsOpenId(null);
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setShiftActionsOpenId(null);
    };

    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [shiftActionsOpenId]);

  const openConfigureShiftsModal = () => {
    if (!selectedDepartment) return;
    if (departmentShifts.length > 0) {
      setShiftDrafts(
        departmentShifts.map((s) => ({
          key: s.id,
          id: s.id,
          name: s.name,
          start_time: s.start_time.slice(0, 5),
          end_time: s.end_time.slice(0, 5),
          is_night_shift: s.crosses_midnight,
        })),
      );
    } else {
      setShiftDrafts([emptyShiftDraft()]);
    }
    setShiftModalOpen(true);
  };

  const updateShiftDraft = (key: string, patch: Partial<ShiftDraft>) => {
    setShiftDrafts((prev) => prev.map((d) => (d.key === key ? { ...d, ...patch } : d)));
  };

  const addShiftDraft = () => {
    setShiftDrafts((prev) => [...prev, emptyShiftDraft()]);
  };

  const removeShiftDraft = (key: string) => {
    setShiftDrafts((prev) => (prev.length <= 1 ? prev : prev.filter((d) => d.key !== key)));
  };

  const saveAllShifts = async () => {
    if (!selectedDepartment) return;

    const invalid = shiftDrafts.some(
      (d) => !d.name.trim() || !/^\d{2}:\d{2}$/.test(d.start_time) || !/^\d{2}:\d{2}$/.test(d.end_time),
    );
    if (invalid) {
      toast.error('Each shift needs a name and valid start/end times (HH:MM).');
      return;
    }

    setIsSubmittingShifts(true);

    try {
      const existingIds = new Set(departmentShifts.map((s) => s.id));
      const keptIds = new Set(shiftDrafts.filter((d) => d.id).map((d) => d.id!));

      for (const id of existingIds) {
        if (!keptIds.has(id)) {
          await shiftsApi.deleteShift(id);
        }
      }

      await Promise.all(
        shiftDrafts.map(async (draft, index) => {
          const start = `${draft.start_time}:00`;
          const end = `${draft.end_time}:00`;
          const crosses_midnight =
            draft.is_night_shift || draft.end_time <= draft.start_time;

          if (draft.id) {
            await shiftsApi.updateShift(draft.id, {
              name: draft.name.trim(),
              start_time: start,
              end_time: end,
              crosses_midnight,
              department_id: selectedDepartment.id,
              status: 'ACTIVE',
            });
          } else {
            await shiftsApi.createShift({
              shift_code: toShiftCode(draft.name, index, selectedDepartment.department_code),
              name: draft.name.trim(),
              start_time: start,
              end_time: end,
              crosses_midnight,
              working_days: [1, 2, 3, 4, 5],
              department_id: selectedDepartment.id,
              status: 'ACTIVE',
            });
          }
        }),
      );

      setShiftModalOpen(false);
      await loadShiftsForDepartment(selectedDepartment.id);
      toast.success('Shifts saved successfully.');
    } catch (err: unknown) {
      const errorObj = err as { response?: { data?: { message?: string } } };
      toast.error(errorObj.response?.data?.message || 'Failed to save shifts.');
    } finally {
      setIsSubmittingShifts(false);
    }
  };

  const openEditSingleShift = (shift: Shift) => {
    setEditingShift(shift);
    setShiftActionsOpenId(null);
    setShiftMenuPos(null);
    singleShiftForm.reset({
      name: shift.name,
      start_time: shift.start_time.slice(0, 5),
      end_time: shift.end_time.slice(0, 5),
      is_night_shift: shift.crosses_midnight,
      status: shift.status,
    });
    setSingleShiftModalOpen(true);
  };

  const onSubmitSingleShift = singleShiftForm.handleSubmit(async (data) => {
    if (!editingShift || !selectedDepartment) return;
    setIsSubmittingSingleShift(true);
    try {
      const crosses_midnight = data.is_night_shift || data.end_time <= data.start_time;
      await shiftsApi.updateShift(editingShift.id, {
        name: data.name.trim(),
        start_time: `${data.start_time}:00`,
        end_time: `${data.end_time}:00`,
        crosses_midnight,
        status: data.status,
        department_id: selectedDepartment.id,
      });
      setSingleShiftModalOpen(false);
      await loadShiftsForDepartment(selectedDepartment.id);
      toast.success('Shift updated successfully.');
    } catch (err: unknown) {
      const errorObj = err as { response?: { data?: { message?: string } } };
      toast.error(errorObj.response?.data?.message || 'Failed to update shift.');
    } finally {
      setIsSubmittingSingleShift(false);
    }
  });

  const handleToggleShiftStatus = async (shift: Shift) => {
    setShiftActionsOpenId(null);
    setShiftMenuPos(null);
    const nextStatus = shift.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE';
    const action = nextStatus === 'ACTIVE' ? 'activate' : 'deactivate';
    const { confirmed } = await confirmAction({
      title: nextStatus === 'ACTIVE' ? 'Confirm Activate' : 'Confirm Deactivate',
      message: `Are you sure you want to ${action} "${shift.name}"?`,
      confirmText: nextStatus === 'ACTIVE' ? 'Activate' : 'Deactivate',
      variant: nextStatus === 'ACTIVE' ? 'primary' : 'warning',
      showRemarks: false,
    });
    if (!confirmed) return;
    try {
      await shiftsApi.updateShift(shift.id, { status: nextStatus });
      if (selectedDepartmentId) await loadShiftsForDepartment(selectedDepartmentId);
      toast.success(`Shift ${action}d successfully.`);
    } catch {
      toast.error(`Failed to ${action} shift.`);
    }
  };

  const handleDeleteShift = async (id: string, name?: string) => {
    setShiftActionsOpenId(null);
    setShiftMenuPos(null);
    const { confirmed } = await confirmDelete(
      name
        ? `Are you sure you want to delete "${name}"? This cannot be undone.`
        : 'Are you sure you want to delete this shift? This cannot be undone.',
    );
    if (!confirmed) return;
    try {
      await shiftsApi.deleteShift(id);
      if (selectedDepartmentId) await loadShiftsForDepartment(selectedDepartmentId);
      toast.success('Shift deleted successfully.');
    } catch {
      toast.error('Failed to delete shift.');
    }
  };


  return (
    <div className="space-y-5">
      {/* ── Departments Management ─────────────────────────────────────────── */}
      <section className="rounded-xl border border-border bg-card shadow-card overflow-hidden">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between px-5 py-4 border-b border-border/70">
          <div>
            <h2 className="text-base font-bold text-foreground font-display tracking-tight">
              Departments Management
            </h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Manage organization departments and their settings
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div className="relative min-w-[12rem] flex-1 sm:flex-none sm:w-56">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <input
                type="search"
                value={deptSearch}
                onChange={(e) => setDeptSearch(e.target.value)}
                placeholder="Search departments..."
                aria-label="Search departments"
                className="h-8 w-full rounded-md border border-border bg-background pl-8 pr-8 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
              />
              {deptSearch && (
                <button
                  type="button"
                  onClick={() => setDeptSearch('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-muted-foreground hover:text-foreground"
                  aria-label="Clear search"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={() => loadDepartments()}
              leftIcon={
                <RefreshCw className={`h-3.5 w-3.5 ${isLoadingDepts ? 'animate-spin' : ''}`} />
              }
            >
              Refresh
            </Button>
            {canManageDepartments && (
              <Button
                variant="primary"
                size="sm"
                onClick={openCreateDeptModal}
                leftIcon={<Plus className="h-3.5 w-3.5" />}
              >
                Add Department
              </Button>
            )}
            <button
              type="button"
              onClick={() => setDeptSectionOpen((o) => !o)}
              className="rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
              aria-label={deptSectionOpen ? 'Collapse departments' : 'Expand departments'}
            >
              {deptSectionOpen ? (
                <ChevronUp className="h-4 w-4" />
              ) : (
                <ChevronDown className="h-4 w-4" />
              )}
            </button>
          </div>
        </div>

        {deptSectionOpen && (
          <div className="p-5">
            {isLoadingDepts ? (
              <div className="flex items-center justify-center gap-2 py-14 text-sm text-muted-foreground">
                <div className="h-4 w-4 animate-spin rounded-full border-2 border-primary border-t-transparent" />
                Loading departments...
              </div>
            ) : departments.length === 0 ? (
              <div className="flex flex-col items-center justify-center gap-3 py-14 text-center">
                <div className="flex h-14 w-14 items-center justify-center rounded-full bg-muted/60">
                  <Building2 className="h-7 w-7 text-muted-foreground/70" />
                </div>
                <p className="text-sm text-muted-foreground max-w-sm">
                  No departments found. Create your first department to get started.
                </p>
                {canManageDepartments && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={openCreateDeptModal}
                    leftIcon={<Plus className="h-3.5 w-3.5" />}
                  >
                    Add First Department
                  </Button>
                )}
              </div>
            ) : filteredDepartments.length === 0 ? (
              <div className="flex flex-col items-center justify-center gap-3 py-14 text-center">
                <div className="flex h-14 w-14 items-center justify-center rounded-full bg-muted/60">
                  <Search className="h-7 w-7 text-muted-foreground/70" />
                </div>
                <p className="text-sm text-muted-foreground max-w-sm">
                  No departments match &quot;{deptSearch.trim()}&quot;.
                </p>
                <Button variant="outline" size="sm" onClick={() => setDeptSearch('')}>
                  Clear search
                </Button>
              </div>
            ) : (
              <div className="rounded-lg border border-border overflow-x-auto">
                <table className="w-full min-w-[56rem] text-left text-xs">
                  <thead className="border-b border-border bg-muted/40 font-mono text-[11px] font-semibold text-muted-foreground uppercase">
                    <tr>
                      <th className="px-4 py-3 w-14">Sl No.</th>
                      <th className="px-4 py-3">Code</th>
                      <th className="px-4 py-3">Name</th>
                      <th className="px-4 py-3">Description</th>
                      <th className="px-4 py-3">Location</th>
                      <th className="px-4 py-3">Address</th>
                      <th className="px-4 py-3">Status</th>
                      {canManageDepartments && <th className="px-4 py-3 text-right">Actions</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {pagedDepartments.map((dept, index) => {
                      const slNo = (Math.min(deptPage, deptTotalPages) - 1) * TABLE_PAGE_SIZE + index + 1;
                      return (
                      <tr
                        key={dept.id}
                        className={`hover:bg-muted/30 transition-colors cursor-pointer ${
                          selectedDepartmentId === dept.id ? 'bg-primary/5' : ''
                        }`}
                        onClick={() => {
                          if (canReadShifts) {
                            setSelectedDepartmentId(dept.id);
                            setShiftSectionOpen(true);
                          }
                        }}
                      >
                        <td className="px-4 py-3 font-mono text-muted-foreground">{slNo}</td>
                        <td className="px-4 py-3 font-mono font-semibold text-foreground">
                          {dept.department_code}
                        </td>
                        <td className="px-4 py-3 font-medium text-foreground">{dept.name}</td>
                        <td className="px-4 py-3 text-muted-foreground max-w-xs truncate">
                          {dept.description || '—'}
                        </td>
                        <td className="px-4 py-3">
                          {dept.default_location_name ? (
                            <div>
                              <div className="font-medium text-foreground">
                                {dept.default_location_name}
                              </div>
                              {dept.default_location_code && (
                                <div className="font-mono text-[10px] text-muted-foreground">
                                  {dept.default_location_code}
                                </div>
                              )}
                            </div>
                          ) : (
                            <span className="text-muted-foreground italic">—</span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-muted-foreground max-w-[12rem] truncate">
                          {dept.address || '—'}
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
                        {canManageDepartments && (
                          <td
                            className="px-4 py-3 text-right"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <button
                              type="button"
                              ref={(el) => {
                                deptActionBtnRefs.current[dept.id] = el;
                              }}
                              onClick={() => {
                                setShiftActionsOpenId(null);
                                setDeptActionsOpenId((id) => (id === dept.id ? null : dept.id));
                              }}
                              className="rounded p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                              aria-label="Department actions"
                              aria-expanded={deptActionsOpenId === dept.id}
                              aria-haspopup="menu"
                            >
                              <MoreVertical className="h-3.5 w-3.5" />
                            </button>
                          </td>
                        )}
                      </tr>
                      );
                    })}
                  </tbody>
                </table>
                {filteredDepartments.length > TABLE_PAGE_SIZE && (
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between border-t border-border bg-muted/20 px-3 py-2 text-xs">
                    <div className="text-muted-foreground font-mono">
                      {`Showing ${(Math.min(deptPage, deptTotalPages) - 1) * TABLE_PAGE_SIZE + 1} to ${Math.min(Math.min(deptPage, deptTotalPages) * TABLE_PAGE_SIZE, filteredDepartments.length)} of ${filteredDepartments.length} records`}
                    </div>
                    <div className="flex items-center gap-2 self-end sm:self-auto">
                      <span className="text-muted-foreground">
                        Page{' '}
                        <span className="font-mono font-semibold text-foreground">
                          {Math.min(deptPage, deptTotalPages)}
                        </span>{' '}
                        of{' '}
                        <span className="font-mono font-semibold text-foreground">
                          {deptTotalPages}
                        </span>
                      </span>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setDeptPage((p) => Math.max(1, p - 1))}
                          disabled={Math.min(deptPage, deptTotalPages) <= 1}
                          aria-label="Previous departments page"
                          className="px-1 text-sm font-bold leading-none text-foreground disabled:cursor-not-allowed disabled:opacity-40 hover:text-primary"
                        >
                          &lt;
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeptPage((p) => Math.min(deptTotalPages, p + 1))}
                          disabled={Math.min(deptPage, deptTotalPages) >= deptTotalPages}
                          aria-label="Next departments page"
                          className="px-1 text-sm font-bold leading-none text-foreground disabled:cursor-not-allowed disabled:opacity-40 hover:text-primary"
                        >
                          &gt;
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </section>

      {/* ── Shift Configuration Management ─────────────────────────────────── */}
      {canReadShifts && (
        <section className="rounded-xl border border-border bg-card shadow-card overflow-hidden">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between px-5 py-4 border-b border-border/70">
            <div>
              <h2 className="text-base font-bold text-foreground font-display tracking-tight">
                Shift Configuration Management
              </h2>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Manage work shifts and schedules by department
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <Button
                variant="outline"
                size="sm"
                disabled={!selectedDepartmentId}
                onClick={() =>
                  selectedDepartmentId && loadShiftsForDepartment(selectedDepartmentId)
                }
                leftIcon={
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${isLoadingShifts ? 'animate-spin' : ''}`}
                  />
                }
              >
                Refresh
              </Button>
              <button
                type="button"
                onClick={() => setShiftSectionOpen((o) => !o)}
                className="rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                aria-label={shiftSectionOpen ? 'Collapse shifts' : 'Expand shifts'}
              >
                {shiftSectionOpen ? (
                  <ChevronUp className="h-4 w-4" />
                ) : (
                  <ChevronDown className="h-4 w-4" />
                )}
              </button>
            </div>
          </div>

          {shiftSectionOpen && (
            <div className="p-5 space-y-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-3">
                  <label
                    htmlFor="select-department"
                    className="text-xs font-semibold text-foreground whitespace-nowrap"
                  >
                    Select Department
                  </label>
                  <select
                    id="select-department"
                    value={selectedDepartmentId}
                    onChange={(e) => setSelectedDepartmentId(e.target.value)}
                    disabled={departments.length === 0}
                    className="h-9 min-w-[220px] rounded-md border border-border bg-background px-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring disabled:opacity-60"
                  >
                    <option value="">Choose a department</option>
                    {departments.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                </div>

                {selectedDepartment && canManageShifts && (
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={openConfigureShiftsModal}
                    leftIcon={<Pencil className="h-3.5 w-3.5" />}
                  >
                    Configure Shifts
                  </Button>
                )}
              </div>

              {!selectedDepartmentId ? (
                <div className="flex flex-col items-center justify-center gap-3 py-14 text-center">
                  <div className="flex h-14 w-14 items-center justify-center rounded-full bg-muted/60">
                    <Building2 className="h-7 w-7 text-muted-foreground/70" />
                  </div>
                  <p className="text-sm text-muted-foreground max-w-md">
                    Please select a department to view and configure shifts
                  </p>
                </div>
              ) : isLoadingShifts ? (
                <div className="flex items-center justify-center gap-2 py-14 text-sm text-muted-foreground">
                  <div className="h-4 w-4 animate-spin rounded-full border-2 border-primary border-t-transparent" />
                  Loading shifts...
                </div>
              ) : departmentShifts.length === 0 ? (
                <div className="flex flex-col items-center justify-center gap-3 py-12 text-center">
                  <span className="inline-flex items-center rounded-full border border-border bg-muted/50 px-3 py-1 text-[11px] font-mono text-muted-foreground">
                    {selectedDepartment?.name} | 0 shifts
                  </span>
                  <div className="flex h-14 w-14 items-center justify-center rounded-full bg-muted/60">
                    <Clock className="h-7 w-7 text-muted-foreground/70" />
                  </div>
                  <p className="text-sm text-muted-foreground max-w-md">
                    No shifts configured for this department. Configure shifts to get started.
                  </p>
                  {canManageShifts && (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={openConfigureShiftsModal}
                      leftIcon={<Plus className="h-3.5 w-3.5" />}
                    >
                      Configure Shifts
                    </Button>
                  )}
                </div>
              ) : (
                <div className="space-y-3">
                  <span className="inline-flex items-center rounded-full border border-border bg-muted/50 px-3 py-1 text-[11px] font-mono text-muted-foreground">
                    {selectedDepartment?.name} | {departmentShifts.length} shift
                    {departmentShifts.length === 1 ? '' : 's'}
                  </span>
                  <div className="rounded-lg border border-border overflow-hidden">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-border bg-muted/40 font-mono text-[11px] font-semibold text-muted-foreground uppercase">
                        <tr>
                          <th className="px-4 py-3 w-14">Sl No.</th>
                          <th className="px-4 py-3">Code</th>
                          <th className="px-4 py-3">Name</th>
                          <th className="px-4 py-3">Timing</th>
                          <th className="px-4 py-3">Type</th>
                          <th className="px-4 py-3">Status</th>
                          {canManageShifts && (
                            <th className="px-4 py-3 text-right">Actions</th>
                          )}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {pagedDepartmentShifts.map((shift, index) => {
                          const slNo =
                            (Math.min(shiftPage, shiftTotalPages) - 1) * TABLE_PAGE_SIZE +
                            index +
                            1;
                          return (
                          <tr key={shift.id} className="hover:bg-muted/30 transition-colors">
                            <td className="px-4 py-3 font-mono text-muted-foreground">{slNo}</td>
                            <td className="px-4 py-3 font-mono font-semibold text-foreground">
                              {shift.shift_code}
                            </td>
                            <td className="px-4 py-3 font-medium text-foreground">{shift.name}</td>
                            <td className="px-4 py-3 font-mono text-muted-foreground">
                              {formatTimeDisplay(shift.start_time)} –{' '}
                              {formatTimeDisplay(shift.end_time)}
                            </td>
                            <td className="px-4 py-3">
                              {shift.crosses_midnight ? (
                                <span className="inline-flex items-center gap-1 rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-semibold text-primary">
                                  <Moon className="h-3 w-3" /> Night
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 rounded bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-amber-600">
                                  <Sun className="h-3 w-3" /> Day
                                </span>
                              )}
                            </td>
                            <td className="px-4 py-3">
                              <span
                                className={`inline-flex rounded px-2 py-0.5 text-[10px] font-bold uppercase ${
                                  shift.status === 'ACTIVE'
                                    ? 'bg-success/10 text-success'
                                    : 'bg-muted text-muted-foreground'
                                }`}
                              >
                                {shift.status}
                              </span>
                            </td>
                            {canManageShifts && (
                              <td className="px-4 py-3 text-right">
                                <button
                                  type="button"
                                  ref={(el) => {
                                    shiftActionBtnRefs.current[shift.id] = el;
                                  }}
                                  onClick={() => {
                                    setDeptActionsOpenId(null);
                                    setShiftActionsOpenId((id) =>
                                      id === shift.id ? null : shift.id,
                                    );
                                  }}
                                  className="rounded p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                                  aria-label="Shift actions"
                                  aria-expanded={shiftActionsOpenId === shift.id}
                                  aria-haspopup="menu"
                                >
                                  <MoreVertical className="h-3.5 w-3.5" />
                                </button>
                              </td>
                            )}
                          </tr>
                          );
                        })}
                      </tbody>
                    </table>
                    {departmentShifts.length > TABLE_PAGE_SIZE && (
                      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between border-t border-border bg-muted/20 px-3 py-2 text-xs">
                        <div className="text-muted-foreground font-mono">
                          {`Showing ${(Math.min(shiftPage, shiftTotalPages) - 1) * TABLE_PAGE_SIZE + 1} to ${Math.min(Math.min(shiftPage, shiftTotalPages) * TABLE_PAGE_SIZE, departmentShifts.length)} of ${departmentShifts.length} records`}
                        </div>
                        <div className="flex items-center gap-2 self-end sm:self-auto">
                          <span className="text-muted-foreground">
                            Page{' '}
                            <span className="font-mono font-semibold text-foreground">
                              {Math.min(shiftPage, shiftTotalPages)}
                            </span>{' '}
                            of{' '}
                            <span className="font-mono font-semibold text-foreground">
                              {shiftTotalPages}
                            </span>
                          </span>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => setShiftPage((p) => Math.max(1, p - 1))}
                              disabled={Math.min(shiftPage, shiftTotalPages) <= 1}
                              aria-label="Previous shifts page"
                              className="px-1 text-sm font-bold leading-none text-foreground disabled:cursor-not-allowed disabled:opacity-40 hover:text-primary"
                            >
                              &lt;
                            </button>
                            <button
                              type="button"
                              onClick={() => setShiftPage((p) => Math.min(shiftTotalPages, p + 1))}
                              disabled={Math.min(shiftPage, shiftTotalPages) >= shiftTotalPages}
                              aria-label="Next shifts page"
                              className="px-1 text-sm font-bold leading-none text-foreground disabled:cursor-not-allowed disabled:opacity-40 hover:text-primary"
                            >
                              &gt;
                            </button>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {deptActionsOpenId &&
        deptMenuPos &&
        activeDeptForMenu &&
        createPortal(
          <div
            ref={deptMenuRef}
            role="menu"
            className="fixed z-[100] w-40 rounded-md border border-border bg-card py-1 shadow-lg"
            style={{ top: deptMenuPos.top, left: deptMenuPos.left }}
          >
            <button
              type="button"
              role="menuitem"
              className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs hover:bg-muted"
              onClick={() => openEditDeptModal(activeDeptForMenu)}
            >
              <Edit2 className="h-3 w-3" /> Edit
            </button>
            <button
              type="button"
              role="menuitem"
              className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs hover:bg-muted"
              onClick={() => handleToggleDeptStatus(activeDeptForMenu)}
            >
              {activeDeptForMenu.status === 'ACTIVE' ? (
                <>
                  <PowerOff className="h-3 w-3" /> Deactivate
                </>
              ) : (
                <>
                  <Power className="h-3 w-3" /> Activate
                </>
              )}
            </button>
            <button
              type="button"
              role="menuitem"
              className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs text-destructive hover:bg-destructive/10"
              onClick={() => handleDeleteDept(activeDeptForMenu.id, activeDeptForMenu.name)}
            >
              <Trash2 className="h-3 w-3" /> Delete
            </button>
          </div>,
          document.body,
        )}

      {shiftActionsOpenId &&
        shiftMenuPos &&
        activeShiftForMenu &&
        createPortal(
          <div
            ref={shiftMenuRef}
            role="menu"
            className="fixed z-[100] w-40 rounded-md border border-border bg-card py-1 shadow-lg"
            style={{ top: shiftMenuPos.top, left: shiftMenuPos.left }}
          >
            <button
              type="button"
              role="menuitem"
              className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs hover:bg-muted"
              onClick={() => openEditSingleShift(activeShiftForMenu)}
            >
              <Edit2 className="h-3 w-3" /> Edit
            </button>
            <button
              type="button"
              role="menuitem"
              className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs hover:bg-muted"
              onClick={() => handleToggleShiftStatus(activeShiftForMenu)}
            >
              {activeShiftForMenu.status === 'ACTIVE' ? (
                <>
                  <PowerOff className="h-3 w-3" /> Deactivate
                </>
              ) : (
                <>
                  <Power className="h-3 w-3" /> Activate
                </>
              )}
            </button>
            <button
              type="button"
              role="menuitem"
              className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs text-destructive hover:bg-destructive/10"
              onClick={() => handleDeleteShift(activeShiftForMenu.id, activeShiftForMenu.name)}
            >
              <Trash2 className="h-3 w-3" /> Delete
            </button>
          </div>,
          document.body,
        )}

      {/* ── Create / Edit Department Modal ─────────────────────────────────── */}
      <Modal
        isOpen={deptModalOpen}
        onClose={() => {
          setDeptModalOpen(false);
          setDeptDrafts([emptyDeptDraft()]);
        }}
        className={editingDept ? 'max-w-lg' : 'max-w-2xl'}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-bold text-foreground">
              {editingDept ? 'Edit Department' : 'Create Departments'}
            </h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {editingDept
                ? 'Update department details for your organization'
                : 'Add one or more departments, then create them all at once'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setDeptModalOpen(false);
              setDeptDrafts([emptyDeptDraft()]);
            }}
            className="rounded p-1 text-muted-foreground hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {editingDept ? (
          <form onSubmit={handleSubmit(onSubmitDept)} className="space-y-4" noValidate>
            <TextField
              id="department_code"
              label="Department Code"
              required
              disabled
              placeholder="e.g., DEPT01"
              error={errors.department_code?.message}
              {...register('department_code')}
            />

            <TextField
              id="name"
              label="Department Name"
              required
              placeholder="e.g., Electrical Dept."
              error={errors.name?.message}
              {...register('name')}
            />

            <TextareaField
              id="description"
              label="Description"
              placeholder="Enter department description..."
              error={errors.description?.message}
              {...register('description')}
            />

            <div>
              <label className="mb-1 block text-xs font-medium text-foreground">
                Default Location
              </label>
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setLocationPickerDraftKey(EDIT_LOCATION_KEY)}
                  className="flex h-9 w-full items-center gap-2 rounded-md border border-border bg-background px-3 text-left text-sm transition-colors hover:bg-muted/40 focus:outline-none focus:ring-2 focus:ring-ring"
                >
                  <MapPin className="h-4 w-4 shrink-0 text-muted-foreground" />
                  {editLocation.location_id ? (
                    <span className="min-w-0 flex-1 truncate text-foreground">
                      {editLocation.location_name || 'Selected location'}
                      {editLocation.location_code ? (
                        <span className="ml-1 font-mono text-[11px] text-muted-foreground">
                          ({editLocation.location_code})
                        </span>
                      ) : null}
                    </span>
                  ) : (
                    <span className="flex-1 text-muted-foreground">Select a location</span>
                  )}
                </button>
                {editLocation.location_id && (
                  <button
                    type="button"
                    onClick={() =>
                      setEditLocation((prev) => ({
                        ...prev,
                        location_id: null,
                        location_name: '',
                        location_code: '',
                      }))
                    }
                    className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-muted-foreground hover:text-foreground"
                    aria-label="Clear location"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-foreground">Address</label>
              <input
                type="text"
                value={editLocation.address}
                onChange={(e) =>
                  setEditLocation((prev) => ({ ...prev, address: e.target.value }))
                }
                placeholder="Enter department address..."
                className="h-9 w-full rounded-md border border-border bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
              />
            </div>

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

            <div className="flex justify-end gap-2 pt-2 border-t border-border">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setDeptModalOpen(false)}
              >
                Cancel
              </Button>
              <Button type="submit" variant="primary" size="sm" isLoading={isSubmittingDept}>
                Save Changes
              </Button>
            </div>
          </form>
        ) : (
          <div className="space-y-4">
            <div className="max-h-[55vh] space-y-3 overflow-y-auto pr-1">
              {deptDrafts.map((draft, index) => (
                <div
                  key={draft.key}
                  className="relative space-y-3 rounded-lg border border-border bg-muted/20 p-4"
                >
                  <div className="flex items-center justify-between pr-6">
                    <h3 className="text-sm font-semibold text-foreground">
                      Department {index + 1}
                    </h3>
                    {deptDrafts.length > 1 && (
                      <button
                        type="button"
                        onClick={() => removeDeptDraft(draft.key)}
                        className="absolute right-3 top-3 rounded p-1 text-muted-foreground hover:text-destructive"
                        aria-label={`Remove department ${index + 1}`}
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-xs font-medium text-foreground">
                        Department Code <span className="text-destructive">*</span>
                      </label>
                      <input
                        type="text"
                        value={draft.department_code}
                        onChange={(e) =>
                          updateDeptDraft(draft.key, { department_code: e.target.value })
                        }
                        placeholder="e.g., DEPT01"
                        className="h-9 w-full rounded-md border border-border bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                      />
                    </div>

                    <div>
                      <label className="mb-1 block text-xs font-medium text-foreground">
                        Department Name <span className="text-destructive">*</span>
                      </label>
                      <input
                        type="text"
                        value={draft.name}
                        onChange={(e) => updateDeptDraft(draft.key, { name: e.target.value })}
                        placeholder="e.g., Electrical Dept."
                        className="h-9 w-full rounded-md border border-border bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-medium text-foreground">
                      Description
                    </label>
                    <textarea
                      value={draft.description}
                      onChange={(e) =>
                        updateDeptDraft(draft.key, { description: e.target.value })
                      }
                      placeholder="Enter department description..."
                      rows={2}
                      className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-medium text-foreground">
                      Default Location
                    </label>
                    <div className="relative">
                      <button
                        type="button"
                        onClick={() => setLocationPickerDraftKey(draft.key)}
                        className="flex h-9 w-full items-center gap-2 rounded-md border border-border bg-background px-3 text-left text-sm transition-colors hover:bg-muted/40 focus:outline-none focus:ring-2 focus:ring-ring"
                      >
                        <MapPin className="h-4 w-4 shrink-0 text-muted-foreground" />
                        {draft.location_id ? (
                          <span className="min-w-0 flex-1 truncate text-foreground">
                            {draft.location_name}
                            {draft.location_code ? (
                              <span className="ml-1 font-mono text-[11px] text-muted-foreground">
                                ({draft.location_code})
                              </span>
                            ) : null}
                          </span>
                        ) : (
                          <span className="flex-1 text-muted-foreground">Select a location</span>
                        )}
                      </button>
                      {draft.location_id && (
                        <button
                          type="button"
                          onClick={() =>
                            updateDeptDraft(draft.key, {
                              location_id: null,
                              location_name: '',
                              location_code: '',
                            })
                          }
                          className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-muted-foreground hover:text-foreground"
                          aria-label="Clear location"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-medium text-foreground">
                      Address
                    </label>
                    <input
                      type="text"
                      value={draft.address}
                      onChange={(e) => updateDeptDraft(draft.key, { address: e.target.value })}
                      placeholder="Enter department address..."
                      className="h-9 w-full rounded-md border border-border bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                    />
                  </div>
                </div>
              ))}
            </div>

            <button
              type="button"
              onClick={addDeptDraft}
              className="flex w-full items-center justify-center gap-2 rounded-lg border border-dashed border-border py-3 text-sm font-medium text-muted-foreground hover:border-primary hover:text-primary transition-colors"
            >
              <Plus className="h-4 w-4" />
              Add Another Department
            </button>

            <div className="flex justify-end gap-2 pt-2 border-t border-border">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setDeptModalOpen(false);
                  setDeptDrafts([emptyDeptDraft()]);
                }}
              >
                Cancel
              </Button>
              <Button
                type="button"
                variant="primary"
                size="sm"
                isLoading={isSubmittingDept}
                onClick={onCreateDepartments}
              >
                {deptDrafts.length > 1
                  ? `Create ${deptDrafts.length} Departments`
                  : 'Create'}
              </Button>
            </div>
          </div>
        )}
      </Modal>

      <SelectLocationModal
        isOpen={Boolean(locationPickerDraftKey)}
        onClose={() => setLocationPickerDraftKey(null)}
        selectedLocationId={
          locationPickerDraftKey === EDIT_LOCATION_KEY
            ? editLocation.location_id
            : (deptDrafts.find((d) => d.key === locationPickerDraftKey)?.location_id ?? null)
        }
        onSelect={(location) => {
          if (!locationPickerDraftKey) return;
          if (locationPickerDraftKey === EDIT_LOCATION_KEY) {
            setEditLocation((prev) => ({
              location_id: location.id,
              location_name: location.name,
              location_code: location.location_code,
              address: location.address?.trim() ? location.address : prev.address,
            }));
            return;
          }
          updateDeptDraft(locationPickerDraftKey, {
            location_id: location.id,
            location_name: location.name,
            location_code: location.location_code,
            address: location.address?.trim()
              ? location.address
              : deptDrafts.find((d) => d.key === locationPickerDraftKey)?.address || '',
          });
        }}
        onAddLocation={() => setCreateLocationOpen(true)}
      />

      <CreateLocationModal
        isOpen={createLocationOpen}
        onClose={() => setCreateLocationOpen(false)}
        onCreated={(created) => {
          if (!locationPickerDraftKey || !created) return;
          if (locationPickerDraftKey === EDIT_LOCATION_KEY) {
            setEditLocation((prev) => ({
              location_id: created.id,
              location_name: created.name,
              location_code: created.location_code,
              address: created.address?.trim() ? created.address : prev.address,
            }));
          } else {
            updateDeptDraft(locationPickerDraftKey, {
              location_id: created.id,
              location_name: created.name,
              location_code: created.location_code,
              address: created.address?.trim()
                ? created.address
                : deptDrafts.find((d) => d.key === locationPickerDraftKey)?.address || '',
            });
          }
          setLocationPickerDraftKey(null);
        }}
      />

      {/* ── Configure Shifts (batch) Modal ─────────────────────────────────── */}
      <Modal
        isOpen={shiftModalOpen}
        onClose={() => setShiftModalOpen(false)}
        className="max-w-2xl"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-display text-base font-bold text-foreground">Configure Shifts</h2>
              {selectedDepartment && (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-muted/50 px-2.5 py-0.5 text-[11px] font-medium text-muted-foreground max-w-full">
                  <Building2 className="h-3 w-3 shrink-0" />
                  <span className="truncate">{selectedDepartment.name}</span>
                </span>
              )}
            </div>
            <p className="text-xs text-muted-foreground">
              Add multiple shifts and save them all at once. Click the + button to add more shifts.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShiftModalOpen(false)}
            className="rounded p-1 text-muted-foreground hover:text-foreground shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-[60vh] space-y-3 overflow-y-auto pr-1">
          {shiftDrafts.map((draft, index) => {
            const duration = calcDurationHours(
              draft.start_time,
              draft.end_time,
              draft.is_night_shift,
            );
            return (
              <div
                key={draft.key}
                className="relative rounded-lg border border-border bg-card p-4 space-y-3"
              >
                {shiftDrafts.length > 1 && (
                  <button
                    type="button"
                    onClick={() => removeShiftDraft(draft.key)}
                    className="absolute right-3 top-3 rounded p-1 text-muted-foreground hover:text-destructive"
                    aria-label={`Remove shift ${index + 1}`}
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pr-6">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-foreground">
                      Shift Name <span className="text-destructive">*</span>
                    </label>
                    <input
                      type="text"
                      value={draft.name}
                      onChange={(e) => updateShiftDraft(draft.key, { name: e.target.value })}
                      placeholder="e.g., Morning"
                      className="h-9 w-full rounded-md border border-border bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-foreground">
                      Start Time
                    </label>
                    <input
                      type="time"
                      value={draft.start_time}
                      onChange={(e) =>
                        updateShiftDraft(draft.key, { start_time: e.target.value })
                      }
                      className="h-9 w-full rounded-md border border-border bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-foreground">
                      End Time
                    </label>
                    <input
                      type="time"
                      value={draft.end_time}
                      onChange={(e) => updateShiftDraft(draft.key, { end_time: e.target.value })}
                      className="h-9 w-full rounded-md border border-border bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-foreground">
                      Duration (hours)
                    </label>
                    <input
                      type="text"
                      readOnly
                      value={duration}
                      className="h-9 w-full rounded-md border border-border bg-muted/40 px-3 text-sm text-muted-foreground"
                    />
                  </div>
                </div>

                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    role="switch"
                    aria-checked={draft.is_night_shift}
                    aria-label={draft.is_night_shift ? 'Night Shift' : 'Day Shift'}
                    onClick={() => {
                      const nextNight = !draft.is_night_shift;
                      updateShiftDraft(draft.key, {
                        is_night_shift: nextNight,
                        // Match reference timings: day 06:00–14:00, night 22:00–06:00
                        start_time: nextNight ? '22:00' : '06:00',
                        end_time: nextNight ? '06:00' : '14:00',
                      });
                    }}
                    className={`relative h-5 w-9 shrink-0 rounded-full transition-colors ${
                      draft.is_night_shift ? 'bg-primary' : 'bg-muted-foreground/30'
                    }`}
                  >
                    <span
                      className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform ${
                        draft.is_night_shift ? 'left-4' : 'left-0.5'
                      }`}
                    />
                  </button>
                  <span className="inline-flex items-center gap-1.5 text-xs font-medium text-foreground">
                    {draft.is_night_shift ? (
                      <>
                        <Moon className="h-3.5 w-3.5 text-primary" /> Night Shift
                      </>
                    ) : (
                      <>
                        <Sun className="h-3.5 w-3.5 text-amber-500" /> Day Shift
                      </>
                    )}
                  </span>
                </div>
              </div>
            );
          })}

          <button
            type="button"
            onClick={addShiftDraft}
            className="flex w-full items-center justify-center gap-2 rounded-lg border border-dashed border-border py-3 text-sm font-medium text-muted-foreground hover:border-primary hover:text-primary transition-colors"
          >
            <Plus className="h-4 w-4" />
            Add Another Shift
          </button>
        </div>

        <div className="flex justify-end gap-2 pt-2 border-t border-border">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setShiftModalOpen(false)}
          >
            Cancel
          </Button>
          <Button
            type="button"
            variant="primary"
            size="sm"
            isLoading={isSubmittingShifts}
            onClick={saveAllShifts}
          >
            Save All Shifts
          </Button>
        </div>
      </Modal>

      {/* ── Edit Single Shift Modal ────────────────────────────────────────── */}
      <Modal
        isOpen={singleShiftModalOpen}
        onClose={() => setSingleShiftModalOpen(false)}
        className="max-w-md"
      >
        <div className="flex items-center justify-between">
          <h2 className="font-display text-base font-bold text-foreground">Edit Shift</h2>
          <button
            type="button"
            onClick={() => setSingleShiftModalOpen(false)}
            className="rounded p-1 text-muted-foreground hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={onSubmitSingleShift} className="space-y-4" noValidate>
          <TextField
            id="single_shift_name"
            label="Shift Name"
            required
            {...singleShiftForm.register('name', { required: true })}
          />
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-foreground">Start Time</label>
              <input
                type="time"
                className="h-9 w-full rounded-md border border-border bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                {...singleShiftForm.register('start_time', { required: true })}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-foreground">End Time</label>
              <input
                type="time"
                className="h-9 w-full rounded-md border border-border bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                {...singleShiftForm.register('end_time', { required: true })}
              />
            </div>
          </div>
          <div className="flex items-center gap-2.5">
            <input
              type="checkbox"
              id="single_is_night_shift"
              className="rounded border-border text-primary focus:ring-ring"
              {...singleShiftForm.register('is_night_shift')}
            />
            <label
              htmlFor="single_is_night_shift"
              className="inline-flex items-center gap-1.5 text-xs text-foreground cursor-pointer"
            >
              <Moon className="h-3.5 w-3.5" /> Night Shift
            </label>
          </div>
          <SelectField
            id="single_shift_status"
            label="Status"
            options={[
              { value: 'ACTIVE', label: 'Active' },
              { value: 'INACTIVE', label: 'Inactive' },
            ]}
            {...singleShiftForm.register('status')}
          />
          <div className="flex justify-end gap-2 pt-2 border-t border-border">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setSingleShiftModalOpen(false)}
            >
              Cancel
            </Button>
            <Button type="submit" variant="primary" size="sm" isLoading={isSubmittingSingleShift}>
              Save Changes
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
