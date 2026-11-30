/**
 * Step 1: Template Download and File Upload (Bulk Asset Upload).
 * Aligned visually and structurally with LocationImportWizard's ImportStepUpload.
 * Supports Blank/Sample CSV & XLSX template downloads, canonical column guide,
 * drag-and-drop file selection, and 5 MB / extension usability checks.
 */

import React, { useCallback, useRef, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  FileSpreadsheet,
  FileText,
  HelpCircle,
  ShieldCheck,
  Upload,
  X,
} from 'lucide-react';
import { Alert } from '@/components/feedback/Alert';
import { Button } from '@/components/ui/Button';
import type { TemplateDownloadKey } from '@/features/assets/hooks/useAssetImportMutations';
import {
  ASSET_IMPORT_MAX_FILE_SIZE_MB,
  ASSET_IMPORT_MAX_ROWS,
  formatFileSize,
  validateImportFileClient,
} from '@/features/assets/utils/asset-export-import.utils';
import type { AssetImportTemplateFormat } from '@/features/assets/types/asset.types';

export interface AssetImportStepUploadProps {
  selectedFile: File | null;
  onFileSelect: (file: File | null) => void;
  onContinue: () => void;
  onDownloadTemplate: (format: AssetImportTemplateFormat, sample: boolean) => Promise<void>;
  downloadingKey: TemplateDownloadKey | null;
  downloadError: string | null;
  isValidating: boolean;
}

const CANONICAL_COLUMN_SPECS: ReadonlyArray<{
  header: string;
  required: boolean;
  rules: string;
}> = [
  {
    header: 'Asset Name',
    required: true,
    rules: 'Primary name of the new Asset (max 120 characters). Asset Codes are auto-generated.',
  },
  {
    header: 'Status',
    required: false,
    rules: 'Active, Inactive, Under Maintenance, or Decommissioned. Defaults to Active if blank.',
  },
  {
    header: 'Asset Level',
    required: false,
    rules: 'Unassigned, Component, Equipment, Station, Line, Area, or Plant. Defaults to Unassigned.',
  },
  {
    header: 'Criticality',
    required: false,
    rules: 'Low, Medium, High, or Critical (leave blank if unassigned).',
  },
  {
    header: 'Category Name',
    required: false,
    rules: 'Must match an active Asset Category name in your organization (case-insensitive).',
  },
  {
    header: 'Location Code',
    required: false,
    rules: 'Must match an active, permitted leaf Location Code (no active sub-locations).',
  },
  {
    header: 'Department Code',
    required: false,
    rules: 'Exact active Department Code (preferred) or unambiguous Department Name.',
  },
  {
    header: 'Parent Asset Code',
    required: false,
    rules: 'Existing Asset Code in your organization (intra-file parent references are not allowed).',
  },
  {
    header: 'Manufacturer / Model / Serial Number',
    required: false,
    rules: 'Optional equipment identification attributes (duplicate serials trigger non-blocking warnings).',
  },
  {
    header: 'Dates & Production Metrics',
    required: false,
    rules: 'Dates in YYYY-MM-DD format; positive decimals for production hours, cycle time, and capacity.',
  },
];

export const AssetImportStepUpload: React.FC<AssetImportStepUploadProps> = ({
  selectedFile,
  onFileSelect,
  onContinue,
  onDownloadTemplate,
  downloadingKey,
  downloadError,
  isValidating,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [clientFileError, setClientFileError] = useState<string | null>(null);
  const [showInstructions, setShowInstructions] = useState(false);

  const isDownloadingAny = downloadingKey !== null;

  const handleCandidateFile = useCallback(
    (file: File) => {
      const errorMsg = validateImportFileClient(file);
      if (errorMsg) {
        setClientFileError(errorMsg);
        onFileSelect(null);
        return;
      }
      setClientFileError(null);
      onFileSelect(file);
    },
    [onFileSelect]
  );

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);

    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      handleCandidateFile(e.dataTransfer.files[0]);
    }
  };

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      handleCandidateFile(e.target.files[0]);
    }
    e.target.value = '';
  };

  const handleRemoveFile = () => {
    onFileSelect(null);
    setClientFileError(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const isXlsx = selectedFile?.name.toLowerCase().endsWith('.xlsx') ?? false;

  return (
    <div className="space-y-5" data-testid="asset-import-step-upload">
      {/* ── 1. Template Download Card ─────────────────────────────────────────── */}
      <div className="rounded-xl border border-border bg-card p-5 shadow-card space-y-4">
        <div className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
          <div className="flex items-start gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-primary/20 bg-primary/10 text-primary">
              <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />
            </div>
            <div>
              <h3 className="font-display text-sm font-semibold tracking-tight text-foreground">
                Download Standard Template
              </h3>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Start with a blank MaintOps Asset template or download a sample pre-filled with an
                illustrative manufacturing asset row.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Button
              type="button"
              variant="outline"
              size="sm"
              leftIcon={<FileText className="h-3.5 w-3.5 text-primary" />}
              onClick={() => void onDownloadTemplate('csv', false)}
              disabled={isDownloadingAny || isValidating}
              isLoading={downloadingKey === 'csv-blank'}
              data-testid="download-blank-csv-btn"
            >
              Blank CSV
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              leftIcon={<FileSpreadsheet className="h-3.5 w-3.5 text-success" />}
              onClick={() => void onDownloadTemplate('xlsx', false)}
              disabled={isDownloadingAny || isValidating}
              isLoading={downloadingKey === 'xlsx-blank'}
              data-testid="download-blank-xlsx-btn"
            >
              Blank XLSX
            </Button>
            <span aria-hidden="true" className="hidden h-5 w-px bg-border sm:inline-block" />
            <Button
              type="button"
              variant="outline"
              size="sm"
              leftIcon={<Download className="h-3.5 w-3.5 text-info" />}
              onClick={() => void onDownloadTemplate('csv', true)}
              disabled={isDownloadingAny || isValidating}
              isLoading={downloadingKey === 'csv-sample'}
              data-testid="download-sample-csv-btn"
            >
              Sample CSV
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              leftIcon={<Download className="h-3.5 w-3.5 text-info" />}
              onClick={() => void onDownloadTemplate('xlsx', true)}
              disabled={isDownloadingAny || isValidating}
              isLoading={downloadingKey === 'xlsx-sample'}
              data-testid="download-sample-xlsx-btn"
            >
              Sample XLSX
            </Button>
          </div>
        </div>

        {downloadError && (
          <Alert type="error" title="Download Error" data-testid="template-download-error">
            {downloadError}
          </Alert>
        )}

        {/* Toggleable Column Format Guide */}
        <div className="border-t border-border/70 pt-3">
          <button
            type="button"
            onClick={() => setShowInstructions((prev) => !prev)}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-primary transition-colors hover:text-primary/80"
            data-testid="toggle-column-specs-btn"
          >
            <HelpCircle className="h-3.5 w-3.5" aria-hidden="true" />
            <span>
              {showInstructions
                ? 'Hide canonical column specifications'
                : 'View canonical column specifications'}
            </span>
            {showInstructions ? (
              <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
            )}
          </button>

          {showInstructions && (
            <div className="mt-3 overflow-x-auto rounded-lg border border-border/80 bg-muted/40 p-3 text-xs">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-border font-mono text-[11px] text-muted-foreground">
                    <th className="px-2.5 py-1.5">Column Header</th>
                    <th className="px-2.5 py-1.5">Required?</th>
                    <th className="px-2.5 py-1.5">Description &amp; Rules</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {CANONICAL_COLUMN_SPECS.map((spec) => (
                    <tr key={spec.header} className="hover:bg-muted/30">
                      <td className="px-2.5 py-1.5 font-mono font-medium text-foreground">
                        {spec.header}
                      </td>
                      <td
                        className={`px-2.5 py-1.5 ${
                          spec.required ? 'font-semibold text-destructive' : 'text-muted-foreground'
                        }`}
                      >
                        {spec.required ? 'Required' : 'Optional'}
                      </td>
                      <td className="px-2.5 py-1.5 text-muted-foreground">{spec.rules}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* ── 2. Upload & Validate Card ─────────────────────────────────────────── */}
      <div className="rounded-xl border border-border bg-card p-5 shadow-card space-y-4">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="font-display text-sm font-semibold tracking-tight text-foreground">
              Upload Asset File
            </h3>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Select a completed spreadsheet to run dry-run validation before any Assets are saved.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="rounded-md border border-border bg-muted/60 px-2 py-0.5 font-mono text-[11px] font-medium text-muted-foreground">
              .CSV / .XLSX
            </span>
            <span className="rounded-md border border-border bg-muted/60 px-2 py-0.5 font-mono text-[11px] tabular-nums text-muted-foreground">
              Max {ASSET_IMPORT_MAX_FILE_SIZE_MB} MB
            </span>
            <span className="rounded-md border border-border bg-muted/60 px-2 py-0.5 font-mono text-[11px] tabular-nums text-muted-foreground">
              Max {ASSET_IMPORT_MAX_ROWS.toLocaleString()} rows
            </span>
          </div>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          className="hidden"
          aria-label="Select asset import file"
          onChange={handleFileInputChange}
          data-testid="asset-import-file-input"
        />

        {!selectedFile ? (
          <div
            role="button"
            tabIndex={0}
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
            onClick={() => fileInputRef.current?.click()}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                fileInputRef.current?.click();
              }
            }}
            className={`cursor-pointer rounded-xl border-2 border-dashed px-6 py-10 text-center transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
              isDragging
                ? 'border-primary bg-primary/5 scale-[0.995]'
                : 'border-border/90 bg-muted/20 hover:border-primary/60 hover:bg-primary/5'
            }`}
            data-testid="asset-import-dropzone"
          >
            <div className="flex flex-col items-center justify-center gap-3">
              <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-primary/20 bg-primary/10 text-primary shadow-card">
                <Upload className="h-5 w-5" aria-hidden="true" />
              </div>
              <div>
                <p className="text-sm font-semibold text-foreground">
                  Drag and drop your CSV or XLSX file here, or{' '}
                  <span className="text-primary underline-offset-2 hover:underline">
                    browse files
                  </span>
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Supported formats: .csv, .xlsx • Maximum file size: {ASSET_IMPORT_MAX_FILE_SIZE_MB}{' '}
                  MB • Maximum data rows: {ASSET_IMPORT_MAX_ROWS.toLocaleString()}
                </p>
              </div>
            </div>
          </div>
        ) : (
          <div
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-primary/30 bg-primary/5 p-4"
            data-testid="selected-import-file-card"
          >
            <div className="flex min-w-0 items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-primary/20 bg-card text-primary shadow-card">
                {isXlsx ? (
                  <FileSpreadsheet className="h-5 w-5" aria-hidden="true" />
                ) : (
                  <FileText className="h-5 w-5" aria-hidden="true" />
                )}
              </div>
              <div className="min-w-0">
                <p
                  className="truncate text-sm font-semibold text-foreground"
                  data-testid="selected-import-file-name"
                >
                  {selectedFile.name}
                </p>
                <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  <span className="font-mono tabular-nums" data-testid="selected-import-file-size">
                    {formatFileSize(selectedFile.size)}
                  </span>
                  <span aria-hidden="true">•</span>
                  <span
                    className="rounded border border-border bg-card px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase text-foreground"
                    data-testid="selected-import-file-format"
                  >
                    {isXlsx ? 'XLSX' : 'CSV'}
                  </span>
                  <span aria-hidden="true">•</span>
                  <span className="inline-flex items-center gap-1 font-medium text-success">
                    <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                    Ready for validation
                  </span>
                </div>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => fileInputRef.current?.click()}
                disabled={isValidating}
                data-testid="change-import-file-btn"
              >
                Change File
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={handleRemoveFile}
                disabled={isValidating}
                className="text-muted-foreground hover:text-destructive"
                title="Remove file"
                aria-label="Remove selected file"
                data-testid="remove-import-file-btn"
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
          </div>
        )}

        {clientFileError && (
          <Alert type="error" title="Invalid File" data-testid="client-file-error-alert">
            {clientFileError}
          </Alert>
        )}

        {/* Integrated Action Footer */}
        <div className="flex flex-col gap-3 border-t border-border/70 pt-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <ShieldCheck className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
            <span>
              Dry-run validation checks every row first — no Assets are created until you confirm in
              Step 3.
            </span>
          </div>
          <Button
            type="button"
            variant="primary"
            onClick={onContinue}
            disabled={!selectedFile || Boolean(clientFileError) || isValidating}
            isLoading={isValidating}
            data-testid="validate-import-btn"
          >
            {isValidating ? 'Validating File...' : 'Validate File'}
          </Button>
        </div>
      </div>
    </div>
  );
};
