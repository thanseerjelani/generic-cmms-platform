/**
 * UserExportModal — Export Users or Invitations directory data (CSV / XLSX).
 * Mirrors the AssetExportModal UX (scope + format selection) with client-side
 * generation from the already-filtered directory lists.
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { Download, FileBadge, FileSpreadsheet, FileText, Info, X } from 'lucide-react';
import { Alert } from '@/components/feedback/Alert';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { toast } from '@/store/toast.store';
import type { Department, InvitationOut, UserListItem } from '@/types/api';

const EXPORT_MAX_ROWS = 5000;

type ExportView = 'users' | 'invitations';
type ExportScope = 'all_matching' | 'current_page';
type ExportFormat = 'csv' | 'xlsx' | 'pdf';

export interface UserExportModalProps {
  isOpen: boolean;
  onClose: () => void;
  view: ExportView;
  /** All rows matching the active filters/search (all pages). */
  allUsers: UserListItem[];
  allInvitations: InvitationOut[];
  /** Rows visible on the current page for the "current page" scope. */
  pageUsers: UserListItem[];
  pageInvitations: InvitationOut[];
  departments: Department[];
}

function escapeCsvCell(value: string): string {
  return `"${value.replace(/"/g, '""')}"`;
}

function downloadCsv(filename: string, headers: string[], rows: string[][]) {
  const lines = [headers.join(','), ...rows.map((r) => r.map(escapeCsvCell).join(','))];
  const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export const UserExportModal: React.FC<UserExportModalProps> = ({
  isOpen,
  onClose,
  view,
  allUsers,
  allInvitations,
  pageUsers,
  pageInvitations,
  departments,
}) => {
  const [scope, setScope] = useState<ExportScope>('all_matching');
  const [format, setFormat] = useState<ExportFormat>('csv');
  const [isExporting, setIsExporting] = useState(false);
  const exportInFlightRef = useRef(false);

  const isUsersView = view === 'users';
  const allRows = isUsersView ? allUsers : allInvitations;
  const pageRows = isUsersView ? pageUsers : pageInvitations;
  const totalMatchingCount = allRows.length;
  const currentPageCount = pageRows.length;

  useEffect(() => {
    if (isOpen) {
      setScope('all_matching');
      setFormat('csv');
    }
  }, [isOpen, view]);

  const scopeOptions = useMemo(() => {
    const entity = isUsersView ? 'Users' : 'Invitations';
    const options: Array<{
      value: ExportScope;
      title: string;
      description: string;
      count: number;
    }> = [
      {
        value: 'all_matching',
        title: `Export All Matching ${entity} (${totalMatchingCount.toLocaleString()})`,
        description: `Exports every ${entity.toLowerCase()} matching your active filters and search.`,
        count: totalMatchingCount,
      },
    ];
    if (currentPageCount > 0 && currentPageCount < totalMatchingCount) {
      options.push({
        value: 'current_page',
        title: `Export Current Page Only (${currentPageCount.toLocaleString()})`,
        description: `Exports only the ${currentPageCount.toLocaleString()} rows visible on this page.`,
        count: currentPageCount,
      });
    }
    return options;
  }, [isUsersView, totalMatchingCount, currentPageCount]);

  const departmentById = useMemo(() => {
    const map = new Map<string, Department>();
    departments.forEach((d) => map.set(d.id, d));
    return map;
  }, [departments]);

  const handleClose = () => {
    if (isExporting) return;
    onClose();
  };

  const handleExport = async () => {
    if (isExporting || exportInFlightRef.current) return;
    exportInFlightRef.current = true;
    setIsExporting(true);

    const rows = scope === 'current_page' ? pageRows : allRows;
    const timestamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const entity = isUsersView ? 'users' : 'invitations';

    try {
      let headers: string[];
      let data: string[][];
      let sheetName: string;
      let baseName: string;

      if (isUsersView) {
        headers = [
          'Full Name',
          'Email',
          'Employee ID',
          'Department Code',
          'Department Name',
          'Roles',
          'Mobile Number',
          'Status',
        ];
        data = (rows as UserListItem[]).map((u) => {
          const dept = u.department_id ? departmentById.get(u.department_id) : undefined;
          return [
            u.full_name,
            u.email,
            u.employee_id || u.user_code,
            dept?.department_code || '',
            dept?.name || '',
            u.roles.join('; '),
            u.mobile_number || '',
            u.status,
          ];
        });
        sheetName = 'Users';
        baseName = 'maintops_users_export';
      } else {
        headers = ['Name', 'Email', 'Invitation Status', 'Expires At'];
        data = (rows as InvitationOut[]).map((inv) => [
          inv.full_name || inv.email,
          inv.email,
          inv.status,
          new Date(inv.expires_at).toLocaleDateString(),
        ]);
        sheetName = 'Invitations';
        baseName = 'maintops_invitations_export';
      }

      if (format === 'csv') {
        downloadCsv(`${baseName}_${timestamp}.csv`, headers, data);
      } else if (format === 'xlsx') {
        const ws = XLSX.utils.aoa_to_sheet([headers, ...data]);
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, sheetName);
        XLSX.writeFile(wb, `${baseName}_${timestamp}.xlsx`);
      } else {
        const doc = new jsPDF({ orientation: 'landscape' });
        doc.setFontSize(14);
        doc.text(`MaintOps ${isUsersView ? 'Users' : 'Invitations'} Export`, 14, 15);
        doc.setFontSize(9);
        doc.setTextColor(110);
        doc.text(
          `Generated: ${new Date().toLocaleString()}  •  Rows: ${data.length.toLocaleString()}`,
          14,
          22
        );
        autoTable(doc, {
          head: [headers],
          body: data,
          startY: 28,
          styles: { fontSize: 7.5, cellPadding: 1.5 },
          headStyles: { fillColor: [37, 99, 235], textColor: 255, fontStyle: 'bold' },
        });
        doc.save(`${baseName}_${timestamp}.pdf`);
      }
      toast.success(`Export started: ${entity} (${rows.length.toLocaleString()} rows)`);
      onClose();
    } finally {
      setIsExporting(false);
      exportInFlightRef.current = false;
    }
  };

  const selectedScopeCount =
    scope === 'current_page' ? currentPageCount : totalMatchingCount;
  const exceedsLimit = selectedScopeCount > EXPORT_MAX_ROWS;

  return (
    <Modal isOpen={isOpen} onClose={handleClose} className="max-w-xl" data-testid="user-export-modal">
      <div className="space-y-5">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-border pb-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-primary/30 bg-primary/10 text-primary">
              <Download className="h-4 w-4" aria-hidden="true" />
            </div>
            <div>
              <h2 className="font-display text-base font-bold tracking-tight text-foreground">
                Export {isUsersView ? 'Users' : 'Invitations'}
              </h2>
              <p className="text-xs text-muted-foreground">
                Download directory records respecting active filters and search.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            disabled={isExporting}
            aria-label="Close export modal"
            className="rounded-md p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-50"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scope Selection */}
        <fieldset className="space-y-2.5" disabled={isExporting}>
          <legend className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Export Scope
          </legend>
          <div className="space-y-2">
            {scopeOptions.map((option) => {
              const isChecked = scope === option.value;
              return (
                <label
                  key={option.value}
                  className={`flex cursor-pointer items-start gap-3 rounded-lg border p-3 transition-colors ${
                    isChecked
                      ? 'border-primary bg-primary/5'
                      : 'border-border bg-card hover:border-primary/40 hover:bg-muted/30'
                  } ${isExporting ? 'cursor-not-allowed opacity-60' : ''}`}
                >
                  <input
                    type="radio"
                    name="user-export-scope"
                    value={option.value}
                    checked={isChecked}
                    onChange={() => setScope(option.value)}
                    className="mt-0.5 h-4 w-4 border-input text-primary focus:ring-ring"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-semibold text-foreground">{option.title}</div>
                    <p className="mt-0.5 text-[11px] leading-relaxed text-muted-foreground">
                      {option.description}
                    </p>
                  </div>
                </label>
              );
            })}
          </div>
          <div className="flex items-start gap-2 rounded-md border border-border/60 bg-muted/50 px-3 py-2 text-[11px] text-muted-foreground">
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-info" aria-hidden="true" />
            <span>
              Exports the rows matching your current tab, filters, and search — identical to the
              assets export flow.
            </span>
          </div>
        </fieldset>

        {/* Format Selection */}
        <fieldset className="space-y-2.5" disabled={isExporting}>
          <legend className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            File Format
          </legend>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            <label
              className={`flex cursor-pointer items-center gap-2.5 rounded-lg border p-3 transition-colors ${
                format === 'csv'
                  ? 'border-primary bg-primary/5'
                  : 'border-border bg-card hover:border-primary/40 hover:bg-muted/30'
              } ${isExporting ? 'cursor-not-allowed opacity-60' : ''}`}
            >
              <input
                type="radio"
                name="user-export-format"
                value="csv"
                checked={format === 'csv'}
                onChange={() => setFormat('csv')}
                className="h-4 w-4 border-input text-primary focus:ring-ring"
              />
              <FileText className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
              <div className="min-w-0">
                <div className="text-xs font-semibold text-foreground">CSV (.csv)</div>
                <div className="text-[11px] text-muted-foreground">Full data (UTF-8)</div>
              </div>
            </label>
            <label
              className={`flex cursor-pointer items-center gap-2.5 rounded-lg border p-3 transition-colors ${
                format === 'xlsx'
                  ? 'border-primary bg-primary/5'
                  : 'border-border bg-card hover:border-primary/40 hover:bg-muted/30'
              } ${isExporting ? 'cursor-not-allowed opacity-60' : ''}`}
            >
              <input
                type="radio"
                name="user-export-format"
                value="xlsx"
                checked={format === 'xlsx'}
                onChange={() => setFormat('xlsx')}
                className="h-4 w-4 border-input text-primary focus:ring-ring"
              />
              <FileSpreadsheet className="h-4 w-4 shrink-0 text-success" aria-hidden="true" />
              <div className="min-w-0">
                <div className="text-xs font-semibold text-foreground">Excel (.xlsx)</div>
                <div className="text-[11px] text-muted-foreground">Full workbook</div>
              </div>
            </label>
            <label
              className={`flex cursor-pointer items-center gap-2.5 rounded-lg border p-3 transition-colors ${
                format === 'pdf'
                  ? 'border-primary bg-primary/5'
                  : 'border-border bg-card hover:border-primary/40 hover:bg-muted/30'
              } ${isExporting ? 'cursor-not-allowed opacity-60' : ''}`}
            >
              <input
                type="radio"
                name="user-export-format"
                value="pdf"
                checked={format === 'pdf'}
                onChange={() => setFormat('pdf')}
                className="h-4 w-4 border-input text-primary focus:ring-ring"
              />
              <FileBadge className="h-4 w-4 shrink-0 text-destructive" aria-hidden="true" />
              <div className="min-w-0">
                <div className="text-xs font-semibold text-foreground">PDF (.pdf)</div>
                <div className="text-[11px] text-muted-foreground">Printable register</div>
              </div>
            </label>
          </div>
          {format === 'pdf' && (
            <div className="flex items-start gap-2 rounded-md border border-border/60 bg-muted/40 px-3 py-2 text-[11px] text-muted-foreground">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-info" aria-hidden="true" />
              <span>
                PDF generates a print-ready landscape register with all exported columns. Choose
                CSV or Excel (.xlsx) for machine-readable data.
              </span>
            </div>
          )}
        </fieldset>

        {/* Active Context Summary */}
        <div className="flex flex-wrap items-center gap-2 rounded-md border border-border/60 bg-muted/40 px-3 py-2 text-[11px] text-muted-foreground">
          <span>
            Tab:{' '}
            <strong className="font-mono text-foreground">
              {isUsersView ? 'Users' : 'Invitations'}
            </strong>
          </span>
          <span aria-hidden="true">•</span>
          <span>
            Matching rows:{' '}
            <strong className="font-mono tabular-nums text-foreground">
              {totalMatchingCount.toLocaleString()}
            </strong>
          </span>
          <span aria-hidden="true">•</span>
          <span>
            Max export limit:{' '}
            <strong className="font-mono tabular-nums text-foreground">
              {EXPORT_MAX_ROWS.toLocaleString()}
            </strong>{' '}
            rows
          </span>
        </div>

        {exceedsLimit && (
          <Alert type="warning" title="Matching Result Exceeds Export Ceiling">
            The current selection matches{' '}
            <span className="font-mono tabular-nums font-semibold">
              {selectedScopeCount.toLocaleString()}
            </span>{' '}
            rows, which exceeds the {EXPORT_MAX_ROWS.toLocaleString()}-row export limit. Narrow
            your filters before exporting.
          </Alert>
        )}

        {/* Footer Actions */}
        <div className="flex items-center justify-end gap-2 border-t border-border pt-3">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleClose}
            disabled={isExporting}
          >
            Cancel
          </Button>
          <Button
            type="button"
            variant="primary"
            size="sm"
            onClick={() => void handleExport()}
            isLoading={isExporting}
            disabled={isExporting || selectedScopeCount === 0 || exceedsLimit}
            leftIcon={<Download className="h-3.5 w-3.5" />}
          >
            {isExporting
              ? 'Generating Export...'
              : `Export ${format.toUpperCase()} (${selectedScopeCount.toLocaleString()})`}
          </Button>
        </div>
      </div>
    </Modal>
  );
};

export default UserExportModal;
