import { useCallback, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  AlertCircle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';

import { Alert } from '@/components/feedback/Alert';
import { Button } from '@/components/ui/Button';
import { SetupStepper, type SetupStepperStep } from '@/components/ui/SetupStepper';
import { usersApi } from '@/lib/api/users.api';
import {
  DEFAULT_COUNTRY_CODE,
  validatePhoneNumber,
} from '@/lib/validation/phone.schema';
import type { Department, Role } from '@/types/api';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const E164_RE = /^\+[1-9]\d{6,14}$/;
const PREVIEW_PAGE_SIZE = 50;

/** Normalize a mobile number to E.164; returns the raw value when it can't be normalized. */
function normalizeMobile(raw: string): string {
  const t = raw.trim();
  if (!t) return '';
  if (t.startsWith('+')) return t;
  let digits = t.replace(/\D/g, '');
  if (digits.startsWith('0')) digits = digits.slice(1);
  const res = validatePhoneNumber(digits, DEFAULT_COUNTRY_CODE);
  return res.isValid && res.e164 ? res.e164 : t;
}

const WIZARD_STEPS: SetupStepperStep[] = [
  {
    id: 'upload',
    label: '1. Select & Upload',
    description: 'Template & file selection',
  },
  {
    id: 'preview',
    label: '2. Review & Create',
    description: 'Preview extracted rows & commit',
  },
];

interface BulkUploadRow {
  id: string;
  full_name: string;
  email: string;
  employee_id: string;
  role_code: string;
  department_code: string;
  mobile_number: string;
  selected: boolean;
}

interface UserImportWizardProps {
  departments: Department[];
  roles: Role[];
  onImported: () => void;
  onExit: () => void;
}

export function UserImportWizard({
  departments,
  roles,
  onImported,
  onExit,
}: UserImportWizardProps) {
  const [uploadStep, setUploadStep] = useState<'upload' | 'preview'>('upload');
  const [editableRows, setEditableRows] = useState<BulkUploadRow[]>([]);
  const [isProcessingUpload, setIsProcessingUpload] = useState(false);
  const [uploadResult, setUploadResult] = useState<{
    message: string;
    created_count: number;
    failed_count: number;
    errors?: any[];
  } | null>(null);
  const [isParsingFile, setIsParsingFile] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'VALID' | 'ERROR'>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [previewPage, setPreviewPage] = useState(1);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Assignable roles for the role dropdown
  const assignableRoles = roles.filter((r) => r.is_assignable !== false);

  const activeDepartments = departments.filter((d) => d.status === 'ACTIVE');

  const matchRole = (raw: string) => {
    const t = raw.trim().toLowerCase();
    if (!t) return null;
    return (
      assignableRoles.find((r) => r.code.toLowerCase() === t) ??
      assignableRoles.find((r) => r.name.toLowerCase() === t) ??
      null
    );
  };

  const matchDepartment = (raw: string) => {
    const t = raw.trim().toLowerCase();
    if (!t) return null;
    return (
      activeDepartments.find((d) => d.department_code.toLowerCase() === t) ??
      activeDepartments.find((d) => d.name.toLowerCase() === t) ??
      null
    );
  };

  const getRowErrors = (row: BulkUploadRow): string[] => {
    const errs: string[] = [];
    if (!row.full_name.trim()) errs.push('Full Name is required');
    if (!row.email.trim()) errs.push('Email is required');
    else if (!EMAIL_RE.test(row.email.trim())) errs.push('Invalid email format');
    if (!row.role_code.trim()) errs.push('Role is required');
    else if (!matchRole(row.role_code)) errs.push(`Unknown Role '${row.role_code}'`);
    if (row.department_code.trim() && !matchDepartment(row.department_code)) {
      errs.push(`Unknown Department '${row.department_code}'`);
    }
    if (row.mobile_number.trim()) {
      const normalized = normalizeMobile(row.mobile_number);
      if (!E164_RE.test(normalized)) {
        errs.push('Invalid mobile number format (use E.164, e.g. +919876543210)');
      }
    }
    return errs;
  };

  const resetState = useCallback(() => {
    setUploadStep('upload');
    setEditableRows([]);
    setUploadResult(null);
    setIsParsingFile(false);
    setIsDragging(false);
    setError(null);
    setStatusFilter('ALL');
    setSearchQuery('');
    setPreviewPage(1);
    if (fileInputRef.current) fileInputRef.current.value = '';
  }, []);

  const handleCancel = useCallback(() => {
    resetState();
    onExit();
  }, [onExit, resetState]);

  const parseFileToRows = useCallback((file: File): Promise<BulkUploadRow[]> => {
    return new Promise((resolve, reject) => {
      const ext = file.name.split('.').pop()?.toLowerCase();
      const isExcel = ext === 'xlsx' || ext === 'xls';

      const buildRows = (rawRows: any[][]) => {
        if (rawRows.length === 0) {
          reject(new Error('File contains no data.'));
          return;
        }
        const headerRow = rawRows[0].map((h) =>
          String(h ?? '')
            .trim()
            .toLowerCase()
        );
        const colMap: Record<string, number> = {};
        headerRow.forEach((h, i) => {
          const synonyms: Record<string, string> = {
            'full name': 'full_name',
            full_name: 'full_name',
            name: 'full_name',
            email: 'email',
            'employee id': 'employee_id',
            employee_id: 'employee_id',
            'emp id': 'employee_id',
            'emp code': 'employee_id',
            'mobile number': 'mobile_number',
            mobile_number: 'mobile_number',
            phone: 'mobile_number',
            'role code': 'role_code',
            role_code: 'role_code',
            role: 'role_code',
            'department code': 'department_code',
            department_code: 'department_code',
            'dept code': 'department_code',
            dept_code: 'department_code',
            department: 'department_code',
            dept: 'department_code',
          };
          const key = synonyms[h];
          if (key) colMap[key] = i;
        });

        const rows: BulkUploadRow[] = [];
        for (let r = 1; r < rawRows.length; r++) {
          const row = rawRows[r];
          if (!row || !row.some((c) => c !== '' && c !== undefined && c !== null)) continue;
          rows.push({
            id: `${r}-${Math.random().toString(36).slice(2, 8)}`,
            full_name:
              colMap.full_name !== undefined ? String(row[colMap.full_name] ?? '').trim() : '',
            email: colMap.email !== undefined ? String(row[colMap.email] ?? '').trim() : '',
            employee_id:
              colMap.employee_id !== undefined ? String(row[colMap.employee_id] ?? '').trim() : '',
            role_code:
              colMap.role_code !== undefined ? String(row[colMap.role_code] ?? '').trim() : '',
            department_code:
              colMap.department_code !== undefined
                ? String(row[colMap.department_code] ?? '').trim()
                : '',
            mobile_number:
              colMap.mobile_number !== undefined
                ? String(row[colMap.mobile_number] ?? '').trim()
                : '',
            selected: true,
          });
        }
        resolve(rows);
      };

      if (isExcel) {
        const reader = new FileReader();
        reader.onload = (e) => {
          try {
            const data = new Uint8Array(e.target?.result as ArrayBuffer);
            const wb = XLSX.read(data, { type: 'array' });
            const ws = wb.Sheets[wb.SheetNames[0]];
            const json = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' }) as any[][];
            buildRows(json);
          } catch {
            reject(new Error('Failed to parse Excel file.'));
          }
        };
        reader.onerror = () => reject(new Error('Failed to read file.'));
        reader.readAsArrayBuffer(file);
      } else {
        const reader = new FileReader();
        reader.onload = (e) => {
          try {
            const text = e.target?.result as string;
            const lines = text.split(/\r?\n/);
            const json = lines
              .filter((l) => l.trim().length > 0)
              .map((l) => {
                const result: string[] = [];
                let cur = '';
                let inQuotes = false;
                for (let i = 0; i < l.length; i++) {
                  const ch = l[i];
                  if (ch === '"') {
                    if (inQuotes && l[i + 1] === '"') {
                      cur += '"';
                      i++;
                    } else {
                      inQuotes = !inQuotes;
                    }
                  } else if (ch === ',' && !inQuotes) {
                    result.push(cur);
                    cur = '';
                  } else {
                    cur += ch;
                  }
                }
                result.push(cur);
                return result;
              });
            buildRows(json);
          } catch {
            reject(new Error('Failed to parse CSV file.'));
          }
        };
        reader.onerror = () => reject(new Error('Failed to read file.'));
        reader.readAsText(file);
      }
    });
  }, []);

  const handleFileSelect = useCallback(
    async (file: File) => {
      setIsParsingFile(true);
      setError(null);
      try {
        const rows = await parseFileToRows(file);
        if (rows.length === 0) {
          setError('No data rows found in the uploaded file.');
          return;
        }
        setEditableRows(rows);
        setUploadResult(null);
        setStatusFilter('ALL');
        setSearchQuery('');
        setPreviewPage(1);
        setUploadStep('preview');
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to parse file.');
      } finally {
        setIsParsingFile(false);
      }
    },
    [parseFileToRows]
  );

  const handleCellEdit = (
    rowId: string,
    field: keyof Omit<BulkUploadRow, 'id' | 'selected'>,
    value: string
  ) => {
    setEditableRows((prev) =>
      prev.map((row) => (row.id === rowId ? { ...row, [field]: value } : row))
    );
  };

  const handleToggleRow = (rowId: string) => {
    setEditableRows((prev) =>
      prev.map((row) => (row.id === rowId ? { ...row, selected: !row.selected } : row))
    );
  };

  const handleToggleAllRows = () => {
    const allSelected = editableRows.every((r) => r.selected);
    setEditableRows((prev) => prev.map((row) => ({ ...row, selected: !allSelected })));
  };

  const handleDeleteRow = (rowId: string) => {
    setEditableRows((prev) => prev.filter((row) => row.id !== rowId));
  };

  const handleBackToUpload = () => {
    setUploadStep('upload');
    setEditableRows([]);
    setUploadResult(null);
    setError(null);
    setStatusFilter('ALL');
    setSearchQuery('');
    setPreviewPage(1);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleConfirmUpload = async () => {
    const selectedRows = editableRows.filter((r) => r.selected);
    if (selectedRows.length === 0) {
      setError('Please select at least one row to upload.');
      return;
    }
    setIsProcessingUpload(true);
    setUploadResult(null);
    try {
      const headers = [
        'full_name',
        'email',
        'employee_id',
        'role_code',
        'department_code',
        'mobile_number',
      ];
      const csvLines = [headers.join(',')];
      for (const row of selectedRows) {
        const values = [
          row.full_name,
          row.email,
          row.employee_id,
          matchRole(row.role_code)?.code ?? row.role_code,
          matchDepartment(row.department_code)?.department_code ?? row.department_code,
          normalizeMobile(row.mobile_number),
        ];
        csvLines.push(values.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(','));
      }
      const csvBlob = new Blob(['\uFEFF' + csvLines.join('\r\n')], {
        type: 'text/csv;charset=utf-8;',
      });
      const csvFile = new File([csvBlob], 'bulk_users_upload.csv', { type: 'text/csv' });

      const result = await usersApi.bulkUploadUsers(csvFile);
      setUploadResult(result);
      if (result.created_count > 0) {
        onImported();
      }
    } catch (err) {
      setUploadResult({
        message: 'Upload failed',
        created_count: 0,
        failed_count: selectedRows.length,
        errors: [{ message: err instanceof Error ? err.message : 'Unknown error' }],
      });
    } finally {
      setIsProcessingUpload(false);
    }
  };

  const selectedRowsCount = editableRows.filter((r) => r.selected).length;
  const allRowsSelected = editableRows.length > 0 && editableRows.every((r) => r.selected);

  // ── Review diagnostics (assets-style) ──────────────────────────────────────
  const validRowCount = editableRows.filter((r) => getRowErrors(r).length === 0).length;
  const errorRowCount = editableRows.length - validRowCount;

  const term = searchQuery.trim().toLowerCase();
  const filteredRows = editableRows.filter((row) => {
    const hasErrors = getRowErrors(row).length > 0;
    if (statusFilter === 'VALID' && hasErrors) return false;
    if (statusFilter === 'ERROR' && !hasErrors) return false;
    if (term) {
      const haystack = [
        row.full_name,
        row.email,
        row.employee_id,
        row.role_code,
        row.department_code,
        row.mobile_number,
      ]
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(term)) return false;
    }
    return true;
  });

  const totalPreviewPages = Math.max(1, Math.ceil(filteredRows.length / PREVIEW_PAGE_SIZE));
  const clampedPreviewPage = Math.min(previewPage, totalPreviewPages);
  const visibleRows = filteredRows.slice(
    (clampedPreviewPage - 1) * PREVIEW_PAGE_SIZE,
    clampedPreviewPage * PREVIEW_PAGE_SIZE
  );

  const selectedErrorCount = editableRows.filter(
    (r) => r.selected && getRowErrors(r).length > 0
  ).length;

  const currentStep = uploadStep === 'upload' ? 1 : 2;

  return (
    <div className="space-y-5" data-testid="user-import-wizard">
      {/* Progress Stepper */}
      <div className="rounded-xl border border-border bg-card px-5 py-4 shadow-card">
        <SetupStepper steps={WIZARD_STEPS} currentStep={currentStep} />
      </div>

      {/* Step Body */}
      <div className="rounded-lg border border-border bg-card p-6 shadow-card">
        {uploadStep === 'upload' ? (
          <div className="space-y-5">
            {/* Info box */}
            <div className="rounded-lg border border-primary/20 bg-primary/5 p-4">
              <p className="text-xs leading-relaxed text-foreground">
                Upload a <strong>.csv</strong> or <strong>.xlsx</strong> file with user details.
                Columns:{' '}
                <code className="rounded bg-muted px-1 py-0.5 font-mono text-[11px]">
                  full_name
                </code>
                , <code className="rounded bg-muted px-1 py-0.5 font-mono text-[11px]">email</code>,{' '}
                <code className="rounded bg-muted px-1 py-0.5 font-mono text-[11px]">
                  employee_id
                </code>
                ,{' '}
                <code className="rounded bg-muted px-1 py-0.5 font-mono text-[11px]">
                  role_code
                </code>
                ,{' '}
                <code className="rounded bg-muted px-1 py-0.5 font-mono text-[11px]">
                  department_code
                </code>
                ,{' '}
                <code className="rounded bg-muted px-1 py-0.5 font-mono text-[11px]">
                  mobile_number
                </code>
                . All extracted users are previewed in an editable table before being sent to the
                server in a single bulk request.
              </p>
            </div>

            {/* Template download */}
            <div className="flex items-center justify-between rounded-lg border border-border bg-muted/30 px-4 py-3">
              <div className="flex items-center gap-2">
                <Download className="h-4 w-4 text-primary" />
                <span className="text-xs text-foreground">Need a template?</span>
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  const templateData = [
                    [
                      'full_name',
                      'email',
                      'employee_id',
                      'role_code',
                      'department_code',
                      'mobile_number',
                    ],
                    [
                      'Sample User',
                      'sample.user@example.com',
                      'EMP-001',
                      'TECHNICIAN',
                      'MAINT',
                      '+919547812630',
                    ],
                  ];
                  const ws = XLSX.utils.aoa_to_sheet(templateData);
                  const wb = XLSX.utils.book_new();
                  XLSX.utils.book_append_sheet(wb, ws, 'User Import');
                  XLSX.writeFile(wb, 'user_upload_template.xlsx');
                }}
              >
                Download Template
              </Button>
            </div>

            {/* Drag & Drop Zone */}
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv,.xlsx,.xls"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleFileSelect(file);
                e.target.value = '';
              }}
            />
            <div
              role="button"
              tabIndex={0}
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={(e) => {
                e.preventDefault();
                setIsDragging(false);
              }}
              onDrop={(e) => {
                e.preventDefault();
                setIsDragging(false);
                const file = e.dataTransfer.files?.[0];
                if (file) void handleFileSelect(file);
              }}
              onClick={() => fileInputRef.current?.click()}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  fileInputRef.current?.click();
                }
              }}
              className={`cursor-pointer rounded-xl border-2 border-dashed px-6 py-16 text-center transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                isDragging
                  ? 'scale-[0.995] border-primary bg-primary/5'
                  : 'border-border bg-muted/20 hover:border-primary/60 hover:bg-primary/5'
              }`}
            >
              {isParsingFile ? (
                <div className="flex flex-col items-center gap-3">
                  <div className="h-10 w-10 animate-spin rounded-full border-2 border-primary border-t-transparent" />
                  <p className="text-sm font-semibold text-foreground">Parsing file...</p>
                </div>
              ) : (
                <div className="flex flex-col items-center gap-3">
                  <div className="flex h-14 w-14 items-center justify-center rounded-xl border border-primary/20 bg-primary/10 text-primary">
                    <Upload className="h-6 w-6" />
                  </div>
                  <div>
                    <p className="text-base font-semibold text-foreground">
                      Click or drag your user file here
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground">Supports .csv and .xlsx</p>
                  </div>
                </div>
              )}
            </div>

            {error && uploadStep === 'upload' && (
              <Alert type="error" title="Upload Error">
                {error}
              </Alert>
            )}
          </div>
        ) : (
          <div className="space-y-4">
            {/* Summary metric cards */}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-xl border border-border bg-card p-3.5 shadow-card">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  Total Rows
                </span>
                <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-foreground">
                  {editableRows.length.toLocaleString()}
                </div>
              </div>
              <div className="rounded-xl border border-border bg-card p-3.5 shadow-card">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  Valid Rows
                </span>
                <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-success">
                  {validRowCount.toLocaleString()}
                </div>
              </div>
              <div className="rounded-xl border border-border bg-card p-3.5 shadow-card">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  Error Rows
                </span>
                <div
                  className={`mt-1 font-mono text-2xl font-bold tabular-nums ${
                    errorRowCount > 0 ? 'text-destructive' : 'text-muted-foreground'
                  }`}
                >
                  {errorRowCount.toLocaleString()}
                </div>
              </div>
              <div className="rounded-xl border border-border bg-card p-3.5 shadow-card">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  Selected
                </span>
                <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-primary">
                  {selectedRowsCount.toLocaleString()}
                </div>
              </div>
            </div>

            {errorRowCount > 0 && (
              <Alert type="warning" title="Rows Requiring Attention">
                {errorRowCount.toLocaleString()} row(s) have missing or invalid values. Fix them
                inline below or deselect them before creating users.
              </Alert>
            )}

            {/* Filter pills + search */}
            <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
              <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-border bg-muted/60 p-1 text-xs">
                {(
                  [
                    { key: 'ALL', label: `All Rows (${editableRows.length})` },
                    { key: 'VALID', label: `Valid (${validRowCount})` },
                    { key: 'ERROR', label: `Errors (${errorRowCount})` },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => {
                      setStatusFilter(tab.key);
                      setPreviewPage(1);
                    }}
                    className={`rounded px-2.5 py-1 font-medium transition-colors ${
                      statusFilter === tab.key
                        ? tab.key === 'ERROR'
                          ? 'shadow-2xs bg-background font-semibold text-destructive'
                          : 'shadow-2xs bg-background font-semibold text-foreground'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <div className="relative w-full sm:w-64">
                <Search
                  className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground"
                  aria-hidden="true"
                />
                <input
                  type="text"
                  placeholder="Search rows..."
                  aria-label="Search preview rows"
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setPreviewPage(1);
                  }}
                  className="h-8 w-full rounded-md border border-border bg-background pl-8 pr-3 text-xs text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
              </div>
            </div>

            {/* Editable table */}
            <div className="overflow-hidden rounded-lg border border-border">
              <div className="max-h-[55vh] overflow-y-auto">
                <table className="w-full text-left text-xs">
                  <thead className="sticky top-0 z-10 border-b border-border bg-muted/60 font-mono text-[11px] font-semibold uppercase text-muted-foreground">
                    <tr>
                      <th className="w-10 px-3 py-3">
                        <input
                          type="checkbox"
                          checked={allRowsSelected}
                          onChange={handleToggleAllRows}
                          className="h-4 w-4 rounded border-border text-primary focus:ring-primary"
                        />
                      </th>
                      <th className="px-3 py-3">Full Name</th>
                      <th className="px-3 py-3">Email</th>
                      <th className="px-3 py-3">Employee ID</th>
                      <th className="px-3 py-3">Role</th>
                      <th className="px-3 py-3">Department</th>
                      <th className="px-3 py-3">Mobile Number</th>
                      <th className="px-3 py-3">Status</th>
                      <th className="w-10 px-3 py-3 text-right">
                        <span className="sr-only">Actions</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {visibleRows.map((row) => {
                      const rowErrs = getRowErrors(row);
                      return (
                        <tr
                          key={row.id}
                          className={`transition-colors ${
                            rowErrs.length > 0
                              ? 'bg-destructive/5'
                              : row.selected
                                ? 'bg-primary/5'
                                : 'hover:bg-muted/30'
                          }`}
                        >
                          <td className="px-3 py-2">
                            <input
                              type="checkbox"
                              checked={row.selected}
                              onChange={() => handleToggleRow(row.id)}
                              className="h-4 w-4 rounded border-border text-primary focus:ring-primary"
                            />
                          </td>
                          <td className="px-3 py-2">
                            <input
                              type="text"
                              value={row.full_name}
                              onChange={(e) => handleCellEdit(row.id, 'full_name', e.target.value)}
                              className="w-full rounded border border-border bg-background px-2 py-1 text-xs text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                              placeholder="Full name"
                            />
                          </td>
                          <td className="px-3 py-2">
                            <input
                              type="email"
                              value={row.email}
                              onChange={(e) => handleCellEdit(row.id, 'email', e.target.value)}
                              className="w-full rounded border border-border bg-background px-2 py-1 text-xs text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                              placeholder="email@example.com"
                            />
                          </td>
                          <td className="px-3 py-2">
                            <input
                              type="text"
                              value={row.employee_id}
                              onChange={(e) =>
                                handleCellEdit(row.id, 'employee_id', e.target.value)
                              }
                              className="w-full rounded border border-border bg-background px-2 py-1 text-xs text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                              placeholder="EMP-001"
                            />
                          </td>
                          <td className="px-3 py-2">
                            <select
                              value={matchRole(row.role_code)?.code ?? row.role_code}
                              onChange={(e) => handleCellEdit(row.id, 'role_code', e.target.value)}
                              className="w-full rounded border border-border bg-background px-2 py-1 text-xs text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                            >
                              <option value="">Select role...</option>
                              {assignableRoles.map((r) => (
                                <option key={r.code} value={r.code}>
                                  {r.name} ({r.code})
                                </option>
                              ))}
                              {row.role_code.trim() && !matchRole(row.role_code) && (
                                <option value={row.role_code}>
                                  {row.role_code} (not found)
                                </option>
                              )}
                            </select>
                          </td>
                          <td className="px-3 py-2">
                            <select
                              value={
                                matchDepartment(row.department_code)?.department_code ??
                                row.department_code
                              }
                              onChange={(e) =>
                                handleCellEdit(row.id, 'department_code', e.target.value)
                              }
                              className="w-full rounded border border-border bg-background px-2 py-1 text-xs text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                            >
                              <option value="">Select department...</option>
                              {activeDepartments.map((d) => (
                                <option key={d.id} value={d.department_code}>
                                  {d.name} ({d.department_code})
                                </option>
                              ))}
                              {row.department_code.trim() &&
                                !matchDepartment(row.department_code) && (
                                  <option value={row.department_code}>
                                    {row.department_code} (not found)
                                  </option>
                                )}
                            </select>
                          </td>
                          <td className="px-3 py-2">
                            <input
                              type="text"
                              value={row.mobile_number}
                              onChange={(e) =>
                                handleCellEdit(row.id, 'mobile_number', e.target.value)
                              }
                              className="w-full rounded border border-border bg-background px-2 py-1 text-xs text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                              placeholder="+919876543210"
                            />
                          </td>
                          <td className="whitespace-nowrap px-3 py-2">
                            {rowErrs.length === 0 ? (
                              <span className="inline-flex items-center gap-1 rounded bg-success/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase text-success">
                                <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                                VALID
                              </span>
                            ) : (
                              <span
                                className="inline-flex items-center gap-1 rounded bg-destructive/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase text-destructive"
                                title={rowErrs.join('\n')}
                              >
                                <AlertCircle className="h-3 w-3" aria-hidden="true" />
                                ERROR
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-2 text-right">
                            <button
                              type="button"
                              onClick={() => handleDeleteRow(row.id)}
                              title="Delete row"
                              className="rounded p-1 text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                    {filteredRows.length === 0 && (
                      <tr>
                        <td colSpan={9} className="px-3 py-8 text-center text-muted-foreground">
                          No rows match the active filter or search criteria.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Preview pagination */}
            {filteredRows.length > PREVIEW_PAGE_SIZE && (
              <div className="flex items-center justify-between">
                <span className="text-xs text-muted-foreground">
                  Page {clampedPreviewPage} of {totalPreviewPages}
                </span>
                <div className="flex gap-1">
                  <button
                    type="button"
                    onClick={() => setPreviewPage((p) => Math.max(1, p - 1))}
                    disabled={clampedPreviewPage <= 1}
                    aria-label="Previous page"
                    className="px-2 py-1 text-sm font-bold leading-none text-foreground hover:text-primary disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewPage((p) => Math.min(totalPreviewPages, p + 1))}
                    disabled={clampedPreviewPage >= totalPreviewPages}
                    aria-label="Next page"
                    className="px-2 py-1 text-sm font-bold leading-none text-foreground hover:text-primary disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>
              </div>
            )}

            {/* Upload result */}
            {uploadResult && (
              <div
                className={`rounded-lg border p-4 ${
                  uploadResult.created_count > 0 && uploadResult.failed_count === 0
                    ? 'border-success/30 bg-success/5'
                    : uploadResult.failed_count > 0
                      ? 'border-destructive/30 bg-destructive/5'
                      : 'border-border bg-muted/20'
                }`}
              >
                <p className="mb-2 text-xs font-medium text-foreground">{uploadResult.message}</p>
                <div className="flex gap-4 text-xs">
                  <span className="font-semibold text-success">
                    Created: {uploadResult.created_count}
                  </span>
                  <span
                    className={
                      uploadResult.failed_count > 0
                        ? 'font-semibold text-destructive'
                        : 'text-muted-foreground'
                    }
                  >
                    Failed: {uploadResult.failed_count}
                  </span>
                </div>
                {uploadResult.errors && uploadResult.errors.length > 0 && (
                  <ul className="mt-3 max-h-32 list-inside list-disc space-y-1 overflow-y-auto text-xs text-destructive">
                    {uploadResult.errors.map((err, idx) => (
                      <li key={idx}>{err.message || JSON.stringify(err)}</li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Footer */}
      <div className="flex items-center justify-between gap-3 rounded-lg border border-border bg-card px-6 py-4 shadow-card">
        {uploadStep === 'preview' && !uploadResult ? (
          <>
            <span className="text-xs text-muted-foreground">
              {selectedRowsCount} of {editableRows.length} row(s) selected
              {selectedErrorCount > 0 && (
                <span className="ml-2 font-medium text-destructive">
                  ({selectedErrorCount} selected row(s) have errors)
                </span>
              )}
            </span>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleBackToUpload}
                disabled={isProcessingUpload}
              >
                Back to Upload
              </Button>
              <Button
                type="button"
                variant="primary"
                size="sm"
                disabled={selectedRowsCount === 0 || isProcessingUpload || selectedErrorCount > 0}
                isLoading={isProcessingUpload}
                onClick={() => void handleConfirmUpload()}
                leftIcon={<Upload className="h-3.5 w-3.5" />}
              >
                Create {selectedRowsCount} Selected User{selectedRowsCount !== 1 ? 's' : ''}
              </Button>
            </div>
          </>
        ) : uploadResult ? (
          <div className="ml-auto">
            <Button type="button" variant="primary" size="sm" onClick={onExit}>
              Done
            </Button>
          </div>
        ) : (
          <div className="ml-auto">
            <Button type="button" variant="outline" size="sm" onClick={handleCancel}>
              Cancel
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
