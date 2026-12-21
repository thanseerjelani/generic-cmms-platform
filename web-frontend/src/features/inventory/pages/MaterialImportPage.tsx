/**
 * MaterialImportPage — 3-step all-or-nothing Bulk Material Upload wizard (/inventory/import).
 * 1. Select & Upload (template download + client-side .csv/.xlsx / 5 MB validation)
 * 2. Dry-Run Validation (valid/invalid counts, file & row diagnostics, blocks commit on errors)
 * 3. Atomic Commit (explicit ConfirmDialog -> all-or-nothing persistence + generated MAT codes)
 */

import { useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Upload,
  XCircle,
} from 'lucide-react';
import { Alert } from '@/components/feedback/Alert';
import { SubPageContainer } from '@/components/layout/SubPageContainer';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { inventoryApi } from '@/features/inventory/api/inventory.api';
import {
  useCommitBulkImportMutation,
  useValidateBulkImportMutation,
} from '@/features/inventory/hooks/useInventoryMutations';
import {
  extractInventoryApiError,
  formatFileSize,
  triggerBlobDownload,
} from '@/features/inventory/utils/inventory.utils';
import { toast } from '@/store/toast.store';
import type {
  BulkMaterialCommitResponse,
  BulkMaterialValidationResponse,
} from '@/features/inventory/types/inventory.types';

const MAX_IMPORT_BYTES = 5 * 1024 * 1024;

function isSupportedImportFile(file: File): boolean {
  const name = file.name.toLowerCase();
  return name.endsWith('.csv') || name.endsWith('.xlsx');
}

export function MaterialImportPage() {
  const navigate = useNavigate();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [clientError, setClientError] = useState<string | null>(null);
  const [validation, setValidation] = useState<BulkMaterialValidationResponse | null>(null);
  const [commitResult, setCommitResult] = useState<BulkMaterialCommitResponse | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [downloadingTemplate, setDownloadingTemplate] = useState(false);

  const validateMutation = useValidateBulkImportMutation();
  const commitMutation = useCommitBulkImportMutation();

  const handleDownloadTemplate = async (includeSample: boolean) => {
    setDownloadingTemplate(true);
    try {
      const blob = await inventoryApi.downloadImportTemplate(includeSample);
      triggerBlobDownload(
        blob,
        includeSample ? 'material-bulk-template-sample.csv' : 'material-bulk-template.csv'
      );
      toast.success('CSV template downloaded.');
    } catch (err) {
      toast.error(extractInventoryApiError(err));
    } finally {
      setDownloadingTemplate(false);
    }
  };

  const handleFileSelected = (file: File | null) => {
    setClientError(null);
    setValidation(null);
    setCommitResult(null);
    if (!file) {
      setSelectedFile(null);
      return;
    }
    if (!isSupportedImportFile(file)) {
      setClientError('Only .csv and .xlsx files are supported for bulk Material upload.');
      setSelectedFile(null);
      return;
    }
    if (file.size === 0) {
      setClientError('The selected file is empty.');
      setSelectedFile(null);
      return;
    }
    if (file.size > MAX_IMPORT_BYTES) {
      setClientError('File exceeds the 5 MB limit.');
      setSelectedFile(null);
      return;
    }
    setSelectedFile(file);
  };

  const handleValidate = async () => {
    if (!selectedFile) return;
    setClientError(null);
    try {
      const result = await validateMutation.mutateAsync(selectedFile);
      setValidation(result);
      setStep(2);
    } catch (err) {
      setClientError(extractInventoryApiError(err));
    }
  };

  const handleConfirmCommit = async () => {
    if (!selectedFile) return;
    try {
      const res = await commitMutation.mutateAsync(selectedFile);
      setCommitResult(res);
      setConfirmOpen(false);
      setStep(3);
      toast.success(`Imported ${res.imported_count} material(s) successfully.`);
    } catch (err) {
      setConfirmOpen(false);
      setClientError(extractInventoryApiError(err));
    }
  };

  return (
    <SubPageContainer
      data-testid="material-import-page"
      className="w-full"
      header={{
        backTo: '/inventory',
        backLabel: 'Back to Parts Inventory',
        backTestId: 'back-to-inventory-from-import',
        title: 'Bulk Material Upload',
        subtitle: 'Import multiple materials via CSV or Excel with dry-run validation and atomic commit',
      }}
    >
      <div className="space-y-5">
        {/* 3-Step Indicator */}
        <ol className="grid grid-cols-1 gap-3 rounded-lg border border-border bg-card p-4 shadow-card sm:grid-cols-3">
          {[
            { num: 1, title: 'Select & Upload', desc: 'Template & file selection' },
            { num: 2, title: 'Dry-Run Validation', desc: 'Row checks & error diagnostics' },
            { num: 3, title: 'Atomic Commit', desc: 'All-or-nothing creation' },
          ].map((s) => {
            const isActive = step === s.num;
            const isCompleted = step > s.num;
            return (
              <li key={s.num} className="flex items-center gap-3">
                <span
                  className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full font-mono text-xs font-bold ${
                    isActive
                      ? 'bg-primary text-primary-foreground'
                      : isCompleted
                        ? 'bg-success text-success-foreground'
                        : 'bg-muted text-muted-foreground'
                  }`}
                >
                  {s.num}
                </span>
                <div>
                  <div className="text-xs font-semibold text-foreground">{s.title}</div>
                  <div className="text-[11px] text-muted-foreground">{s.desc}</div>
                </div>
              </li>
            );
          })}
        </ol>

        {clientError && <Alert type="error">{clientError}</Alert>}

        {/* Step 1: Template & Upload */}
        {step === 1 && (
          <div className="space-y-4">
            <div className="flex flex-col justify-between gap-3 rounded-lg border border-border bg-card p-5 shadow-card sm:flex-row sm:items-center">
              <div>
                <h2 className="text-sm font-semibold text-foreground">
                  Download Standard CSV Template
                </h2>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Material Codes are auto-generated on import. Cost, SAP, ABC, Site, and Work Order
                  columns are not permitted.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  isLoading={downloadingTemplate}
                  onClick={() => void handleDownloadTemplate(false)}
                  leftIcon={<Download className="h-3.5 w-3.5" />}
                  data-testid="download-blank-csv-btn"
                >
                  Blank CSV
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  isLoading={downloadingTemplate}
                  onClick={() => void handleDownloadTemplate(true)}
                  leftIcon={<FileSpreadsheet className="h-3.5 w-3.5" />}
                  data-testid="download-sample-csv-btn"
                >
                  Sample CSV
                </Button>
              </div>
            </div>

            <div className="flex flex-col items-center justify-center rounded-lg border-2 border-dashed border-border bg-card px-6 py-10 text-center">
              <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-primary/10 text-primary">
                <Upload className="h-6 w-6" />
              </div>
              <p className="text-sm font-medium text-foreground">
                Select a CSV or Excel file to validate and import
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                Supported formats: .csv, .xlsx · Maximum file size: 5 MB · Maximum rows: 500
              </p>

              <input
                ref={fileInputRef}
                type="file"
                accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                onChange={(e) => handleFileSelected(e.target.files?.[0] ?? null)}
                className="sr-only"
                data-testid="bulk-csv-file-input"
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="mt-4"
                onClick={() => fileInputRef.current?.click()}
                data-testid="browse-csv-btn"
              >
                Choose CSV or Excel File
              </Button>

              {selectedFile && (
                <div
                  className="mt-4 rounded-md border border-border bg-muted/40 px-3 py-2 text-xs text-foreground"
                  data-testid="selected-csv-summary"
                >
                  Selected: <span className="font-mono font-semibold">{selectedFile.name}</span> (
                  {formatFileSize(selectedFile.size)})
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => navigate('/inventory')}>
                Cancel
              </Button>
              <Button
                type="button"
                variant="primary"
                disabled={!selectedFile}
                isLoading={validateMutation.isPending}
                onClick={() => void handleValidate()}
                data-testid="validate-csv-btn"
              >
                Validate File
              </Button>
            </div>
          </div>
        )}

        {/* Step 2: Dry-Run Validation Results */}
        {step === 2 && validation && (
          <div className="space-y-4" data-testid="bulk-validation-results">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="rounded-lg border border-border bg-card p-4 shadow-card">
                <div className="text-xs text-muted-foreground">Total Rows</div>
                <div
                  className="mt-1 font-mono text-xl font-bold tabular-nums text-foreground"
                  data-testid="validation-total-rows"
                >
                  {validation.total_rows}
                </div>
              </div>
              <div className="rounded-lg border border-success/30 bg-success/5 p-4 shadow-card">
                <div className="text-xs text-success">Valid Rows</div>
                <div
                  className="mt-1 font-mono text-xl font-bold tabular-nums text-success"
                  data-testid="validation-valid-rows"
                >
                  {validation.valid_rows}
                </div>
              </div>
              <div className="rounded-lg border border-destructive/30 bg-destructive/5 p-4 shadow-card">
                <div className="text-xs text-destructive">Invalid Rows</div>
                <div
                  className="mt-1 font-mono text-xl font-bold tabular-nums text-destructive"
                  data-testid="validation-invalid-rows"
                >
                  {validation.invalid_rows}
                </div>
              </div>
            </div>

            {validation.file_errors.length > 0 && (
              <Alert type="error" title="File validation errors">
                <ul className="list-disc space-y-1 pl-4 text-xs">
                  {validation.file_errors.map((err, i) => (
                    <li key={i}>{err}</li>
                  ))}
                </ul>
              </Alert>
            )}

            {!validation.can_commit && validation.file_errors.length === 0 && (
              <Alert type="warning" title="Fix errors before importing">
                Bulk upload is strictly all-or-nothing. Correct the invalid row(s) below and
                re-upload your file before committing.
              </Alert>
            )}

            {validation.rows.length > 0 && (
              <div className="overflow-x-auto rounded-lg border border-border bg-card shadow-card">
                <table className="w-full min-w-[640px] border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-border bg-muted/40 font-semibold uppercase text-muted-foreground">
                      <th className="px-3 py-2.5">Row</th>
                      <th className="px-3 py-2.5">Material Name</th>
                      <th className="px-3 py-2.5">Category</th>
                      <th className="px-3 py-2.5">Unit</th>
                      <th className="px-3 py-2.5">Opening Qty</th>
                      <th className="px-3 py-2.5">Status / Errors</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {validation.rows.map((row) => (
                      <tr
                        key={row.row_number}
                        className={row.is_valid ? '' : 'bg-destructive/5'}
                      >
                        <td className="px-3 py-2 font-mono tabular-nums">{row.row_number}</td>
                        <td className="px-3 py-2 font-medium text-foreground">
                          {row.material_name ?? '—'}
                        </td>
                        <td className="px-3 py-2">{row.category_name ?? '—'}</td>
                        <td className="px-3 py-2 font-mono">{row.unit_code ?? '—'}</td>
                        <td className="px-3 py-2 font-mono tabular-nums">
                          {row.opening_stock_quantity ?? '0'}
                        </td>
                        <td className="px-3 py-2">
                          {row.is_valid ? (
                            <span className="inline-flex items-center gap-1 text-success">
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              Valid
                            </span>
                          ) : (
                            <div className="space-y-0.5 text-destructive">
                              {row.errors.map((e, i) => (
                                <div key={i} className="flex items-start gap-1">
                                  <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                                  <span>{e}</span>
                                </div>
                              ))}
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <div className="flex items-center justify-between gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setStep(1);
                  setValidation(null);
                }}
              >
                Choose Another File
              </Button>
              <Button
                type="button"
                variant="primary"
                disabled={!validation.can_commit}
                isLoading={commitMutation.isPending}
                onClick={() => setConfirmOpen(true)}
                data-testid="commit-csv-btn"
              >
                Import {validation.valid_rows} Material(s)
              </Button>
            </div>
          </div>
        )}

        {/* Step 3: Commit Result */}
        {step === 3 && commitResult && (
          <div
            className="space-y-4 rounded-lg border border-success/30 bg-card p-5 shadow-card"
            data-testid="bulk-commit-success"
          >
            <div className="flex items-center gap-3">
              <CheckCircle2 className="h-6 w-6 text-success" />
              <div>
                <h2 className="font-display text-base font-bold text-foreground">
                  Successfully Imported {commitResult.imported_count} Material(s)
                </h2>
                <p className="text-xs text-muted-foreground">
                  All materials were created atomically with unique generated Material Codes.
                </p>
              </div>
            </div>

            <div className="overflow-x-auto rounded-lg border border-border">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-border bg-muted/40 font-semibold uppercase text-muted-foreground">
                    <th className="px-3 py-2">Material Code</th>
                    <th className="px-3 py-2">Material Name</th>
                    <th className="px-3 py-2 text-right">Opening Stock</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {commitResult.created_materials.map((m) => (
                    <tr key={m.id}>
                      <td className="px-3 py-2 font-mono font-semibold text-primary">
                        <Link to={`/inventory/${encodeURIComponent(m.material_code)}`} className="hover:underline">
                          {m.material_code}
                        </Link>
                      </td>
                      <td className="px-3 py-2 text-foreground">{m.material_name}</td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums">
                        {m.opening_stock_quantity}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setStep(1);
                  setSelectedFile(null);
                  setValidation(null);
                  setCommitResult(null);
                }}
              >
                Upload Another File
              </Button>
              <Button type="button" variant="primary" onClick={() => navigate('/inventory')}>
                Return to Parts Inventory
              </Button>
            </div>
          </div>
        )}
      </div>

      <ConfirmDialog
        isOpen={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        onConfirm={handleConfirmCommit}
        variant="primary"
        icon={<AlertTriangle className="h-5 w-5 shrink-0 text-primary" />}
        title={`Commit ${validation?.valid_rows ?? 0} material(s)?`}
        description="All validated rows will be persisted atomically with auto-generated Material Codes and opening stock receipts where applicable."
        confirmText="Confirm Import"
        isLoading={commitMutation.isPending}
        data-testid="confirm-bulk-import-dialog"
      />
    </SubPageContainer>
  );
}
