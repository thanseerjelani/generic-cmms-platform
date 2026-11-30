/**
 * Step 1: Template Download and File Upload.
 * Supports CSV/XLSX download, drag-and-drop file upload, format and size validation.
 */

import React, { useState, useRef, useCallback } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  FileSpreadsheet,
  FileText,
  HelpCircle,
  ShieldCheck,
  Upload,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Alert } from '@/components/feedback/Alert';
import { useOrganizationSettingsQuery } from '@/features/locations/hooks/useOrganizationSettingsQuery';

export interface ImportStepUploadProps {
  selectedFile: File | null;
  onFileSelect: (file: File | null) => void;
  onContinue: () => void;
  onDownloadTemplate: (format: 'csv' | 'xlsx') => Promise<void>;
  isDownloadingTemplate: boolean;
  downloadError: string | null;
}

const DEFAULT_MAX_FILE_SIZE_MB = 20;

export const ImportStepUpload: React.FC<ImportStepUploadProps> = ({
  selectedFile,
  onFileSelect,
  onContinue,
  onDownloadTemplate,
  isDownloadingTemplate,
  downloadError,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [showInstructions, setShowInstructions] = useState(false);

  // Retrieve effective organization setting if exposed
  const { data: orgSettings } = useOrganizationSettingsQuery();
  const maxFileSizeMb = Number(
    orgSettings?.settings_json?.['location.import_max_file_size_mb'] ??
      DEFAULT_MAX_FILE_SIZE_MB,
  );
  const maxFileSizeBytes = maxFileSizeMb * 1024 * 1024;

  const validateAndSetFile = useCallback(
    (file: File) => {
      setValidationError(null);

      // Check extension
      const fileNameLower = file.name.toLowerCase();
      const isCsv = fileNameLower.endsWith('.csv');
      const isXlsx = fileNameLower.endsWith('.xlsx');

      if (!isCsv && !isXlsx) {
        setValidationError(
          `Unsupported file format "${file.name}". Please upload a valid .csv or .xlsx template.`,
        );
        onFileSelect(null);
        return;
      }

      // Check client-side file size guard
      if (file.size > maxFileSizeBytes) {
        setValidationError(
          `File size (${(file.size / (1024 * 1024)).toFixed(1)} MB) exceeds the maximum allowed limit of ${maxFileSizeMb} MB.`,
        );
        onFileSelect(null);
        return;
      }

      onFileSelect(file);
    },
    [maxFileSizeBytes, maxFileSizeMb, onFileSelect],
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
      validateAndSetFile(e.dataTransfer.files[0]);
    }
  };

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      validateAndSetFile(e.target.files[0]);
    }
  };

  const handleRemoveFile = () => {
    onFileSelect(null);
    setValidationError(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const formatFileSize = (bytes: number): string => {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  };

  return (
    <div className="space-y-5">
      {/* ── 1. Template Download Card ─────────────────────────────────────────── */}
      <div className="rounded-xl border border-border bg-card p-5 shadow-card space-y-4">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-start gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-primary/20 bg-primary/10 text-primary">
              <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />
            </div>
            <div>
              <h3 className="font-display text-sm font-semibold tracking-tight text-foreground">
                Download Standard Template
              </h3>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Start with the canonical MaintOps template containing all required headers and
                column ordering.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Button
              type="button"
              variant="outline"
              size="sm"
              leftIcon={<FileText className="h-3.5 w-3.5 text-primary" />}
              onClick={() => onDownloadTemplate('csv')}
              disabled={isDownloadingTemplate}
              data-testid="download-csv-template-btn"
            >
              CSV Template
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              leftIcon={<FileSpreadsheet className="h-3.5 w-3.5 text-success" />}
              onClick={() => onDownloadTemplate('xlsx')}
              disabled={isDownloadingTemplate}
              data-testid="download-xlsx-template-btn"
            >
              XLSX Template
            </Button>
          </div>
        </div>

        {downloadError && (
          <Alert type="error" title="Download Error">
            {downloadError}
          </Alert>
        )}

        {/* Toggleable Column Format Guide */}
        <div className="border-t border-border/70 pt-3">
          <button
            type="button"
            onClick={() => setShowInstructions((prev) => !prev)}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-primary transition-colors hover:text-primary/80"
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
                  <tr className="hover:bg-muted/30">
                    <td className="px-2.5 py-1.5 font-mono font-medium text-foreground">location_code</td>
                    <td className="px-2.5 py-1.5 text-muted-foreground">Conditional</td>
                    <td className="px-2.5 py-1.5 text-muted-foreground">Optional if AUTO code generation is active; required in MANUAL mode.</td>
                  </tr>
                  <tr className="hover:bg-muted/30">
                    <td className="px-2.5 py-1.5 font-mono font-medium text-foreground">name</td>
                    <td className="px-2.5 py-1.5 font-semibold text-destructive">Required</td>
                    <td className="px-2.5 py-1.5 text-muted-foreground">Primary name of the location.</td>
                  </tr>
                  <tr className="hover:bg-muted/30">
                    <td className="px-2.5 py-1.5 font-mono font-medium text-foreground">type_code</td>
                    <td className="px-2.5 py-1.5 font-semibold text-destructive">Required</td>
                    <td className="px-2.5 py-1.5 text-muted-foreground">Valid code matching an active location type (e.g. PLANT, BUILDING).</td>
                  </tr>
                  <tr className="hover:bg-muted/30">
                    <td className="px-2.5 py-1.5 font-mono font-medium text-foreground">parent_code</td>
                    <td className="px-2.5 py-1.5 text-muted-foreground">Optional</td>
                    <td className="px-2.5 py-1.5 text-muted-foreground">Code of the parent location. Leave blank to create a root location.</td>
                  </tr>
                  <tr className="hover:bg-muted/30">
                    <td className="px-2.5 py-1.5 font-mono font-medium text-foreground">status</td>
                    <td className="px-2.5 py-1.5 text-muted-foreground">Optional</td>
                    <td className="px-2.5 py-1.5 text-muted-foreground">ACTIVE, INACTIVE, or ARCHIVED. Defaults to ACTIVE if blank.</td>
                  </tr>
                  <tr className="hover:bg-muted/30">
                    <td className="px-2.5 py-1.5 font-mono font-medium text-foreground">description</td>
                    <td className="px-2.5 py-1.5 text-muted-foreground">Optional</td>
                    <td className="px-2.5 py-1.5 text-muted-foreground">Detailed descriptive information.</td>
                  </tr>
                  <tr className="hover:bg-muted/30">
                    <td className="px-2.5 py-1.5 font-mono font-medium text-foreground">address</td>
                    <td className="px-2.5 py-1.5 text-muted-foreground">Optional</td>
                    <td className="px-2.5 py-1.5 text-muted-foreground">Physical or geographical address.</td>
                  </tr>
                  <tr className="hover:bg-muted/30">
                    <td className="px-2.5 py-1.5 font-mono font-medium text-foreground">timezone</td>
                    <td className="px-2.5 py-1.5 text-muted-foreground">Optional</td>
                    <td className="px-2.5 py-1.5 text-muted-foreground">Valid IANA timezone identifier (e.g. UTC, Asia/Kolkata).</td>
                  </tr>
                  <tr className="hover:bg-muted/30">
                    <td className="px-2.5 py-1.5 font-mono font-medium text-foreground">department</td>
                    <td className="px-2.5 py-1.5 text-muted-foreground">Optional</td>
                    <td className="px-2.5 py-1.5 text-muted-foreground">Active department code or name.</td>
                  </tr>
                  <tr className="hover:bg-muted/30">
                    <td className="px-2.5 py-1.5 font-mono font-medium text-foreground">barcode_value</td>
                    <td className="px-2.5 py-1.5 text-muted-foreground">Optional</td>
                    <td className="px-2.5 py-1.5 text-muted-foreground">Unique barcode or scannable identifier string.</td>
                  </tr>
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
              Upload Location File
            </h3>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Select a completed spreadsheet to run dry-run validation before any Locations are
              saved.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="rounded-md border border-border bg-muted/60 px-2 py-0.5 font-mono text-[11px] font-medium text-muted-foreground">
              .CSV / .XLSX
            </span>
            <span className="rounded-md border border-border bg-muted/60 px-2 py-0.5 font-mono text-[11px] tabular-nums text-muted-foreground">
              Max {maxFileSizeMb} MB
            </span>
          </div>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          className="hidden"
          onChange={handleFileInputChange}
          data-testid="location-import-file-input"
        />

        {!selectedFile ? (
          <div
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
            onClick={() => fileInputRef.current?.click()}
            className={`cursor-pointer rounded-xl border-2 border-dashed px-6 py-10 text-center transition-all ${
              isDragging
                ? 'border-primary bg-primary/5 scale-[0.995]'
                : 'border-border/90 bg-muted/20 hover:border-primary/60 hover:bg-primary/5'
            }`}
            data-testid="file-dropzone"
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
                  Supported formats: .csv, .xlsx • Maximum file size: {maxFileSizeMb} MB
                </p>
              </div>
            </div>
          </div>
        ) : (
          <div
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-primary/30 bg-primary/5 p-4"
            data-testid="selected-file-card"
          >
            <div className="flex min-w-0 items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-primary/20 bg-card text-primary shadow-card">
                {selectedFile.name.toLowerCase().endsWith('.xlsx') ? (
                  <FileSpreadsheet className="h-5 w-5" aria-hidden="true" />
                ) : (
                  <FileText className="h-5 w-5" aria-hidden="true" />
                )}
              </div>
              <div className="min-w-0">
                <p
                  className="truncate text-sm font-semibold text-foreground"
                  data-testid="selected-file-name"
                >
                  {selectedFile.name}
                </p>
                <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  <span className="font-mono tabular-nums">{formatFileSize(selectedFile.size)}</span>
                  <span aria-hidden="true">•</span>
                  <span className="rounded border border-border bg-card px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase text-foreground">
                    {selectedFile.name.toLowerCase().endsWith('.xlsx') ? 'XLSX' : 'CSV'}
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
              >
                Change File
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={handleRemoveFile}
                className="text-muted-foreground hover:text-destructive"
                title="Remove file"
                data-testid="remove-file-btn"
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
          </div>
        )}

        {validationError && (
          <Alert type="error" title="Invalid File">
            {validationError}
          </Alert>
        )}

        {/* Integrated Action Footer */}
        <div className="flex flex-col gap-3 border-t border-border/70 pt-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <ShieldCheck className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
            <span>
              Dry-run validation checks every row first — no Locations are created until you confirm
              in Step 3.
            </span>
          </div>
          <Button
            type="button"
            variant="primary"
            onClick={onContinue}
            disabled={!selectedFile || Boolean(validationError)}
            data-testid="start-validation-btn"
          >
            Validate File
          </Button>
        </div>
      </div>
    </div>
  );
};
