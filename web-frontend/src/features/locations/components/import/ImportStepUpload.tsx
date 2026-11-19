/**
 * Step 1: Template Download and File Upload.
 * Supports CSV/XLSX download, drag-and-drop file upload, format and size validation.
 */

import React, { useState, useRef, useCallback } from 'react';
import {
  FileSpreadsheet,
  FileText,
  Upload,
  X,
  CheckCircle2,
  HelpCircle,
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
    <div className="space-y-6">
      {/* ── 1. Template Download Section ────────────────────────────────────────── */}
      <div className="rounded-xl border border-border bg-card p-5 shadow-xs space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-foreground">
              Download Standard Template
            </h3>
            <p className="text-xs text-muted-foreground mt-0.5">
              Start with the canonical MaintOps template containing all required headers and column ordering.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              leftIcon={<FileText className="h-4 w-4 text-emerald-600" />}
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
              leftIcon={<FileSpreadsheet className="h-4 w-4 text-emerald-700" />}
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
        <div className="pt-2 border-t border-border">
          <button
            type="button"
            onClick={() => setShowInstructions((prev) => !prev)}
            className="flex items-center gap-1.5 text-xs text-primary hover:underline font-medium"
          >
            <HelpCircle className="h-3.5 w-3.5" />
            {showInstructions ? 'Hide column specifications' : 'View canonical column specifications'}
          </button>

          {showInstructions && (
            <div className="mt-3 overflow-x-auto rounded-md border border-border text-xs bg-muted/40 p-3 space-y-2">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-border text-muted-foreground font-mono text-[11px]">
                    <th className="py-1 px-2">Column Header</th>
                    <th className="py-1 px-2">Required?</th>
                    <th className="py-1 px-2">Description & Rules</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  <tr>
                    <td className="py-1 px-2 font-mono font-medium text-foreground">location_code</td>
                    <td className="py-1 px-2 text-muted-foreground">Conditional</td>
                    <td className="py-1 px-2 text-muted-foreground">Optional if AUTO code generation is active; required in MANUAL mode.</td>
                  </tr>
                  <tr>
                    <td className="py-1 px-2 font-mono font-medium text-foreground">name</td>
                    <td className="py-1 px-2 text-destructive font-medium">Required</td>
                    <td className="py-1 px-2 text-muted-foreground">Primary name of the location.</td>
                  </tr>
                  <tr>
                    <td className="py-1 px-2 font-mono font-medium text-foreground">type_code</td>
                    <td className="py-1 px-2 text-destructive font-medium">Required</td>
                    <td className="py-1 px-2 text-muted-foreground">Valid code matching an active location type (e.g. PLANT, BUILDING).</td>
                  </tr>
                  <tr>
                    <td className="py-1 px-2 font-mono font-medium text-foreground">parent_code</td>
                    <td className="py-1 px-2 text-muted-foreground">Optional</td>
                    <td className="py-1 px-2 text-muted-foreground">Code of the parent location. Leave blank to create a root location.</td>
                  </tr>
                  <tr>
                    <td className="py-1 px-2 font-mono font-medium text-foreground">status</td>
                    <td className="py-1 px-2 text-muted-foreground">Optional</td>
                    <td className="py-1 px-2 text-muted-foreground">ACTIVE, INACTIVE, or ARCHIVED. Defaults to ACTIVE if blank.</td>
                  </tr>
                  <tr>
                    <td className="py-1 px-2 font-mono font-medium text-foreground">description</td>
                    <td className="py-1 px-2 text-muted-foreground">Optional</td>
                    <td className="py-1 px-2 text-muted-foreground">Detailed descriptive information.</td>
                  </tr>
                  <tr>
                    <td className="py-1 px-2 font-mono font-medium text-foreground">address</td>
                    <td className="py-1 px-2 text-muted-foreground">Optional</td>
                    <td className="py-1 px-2 text-muted-foreground">Physical or geographical address.</td>
                  </tr>
                  <tr>
                    <td className="py-1 px-2 font-mono font-medium text-foreground">timezone</td>
                    <td className="py-1 px-2 text-muted-foreground">Optional</td>
                    <td className="py-1 px-2 text-muted-foreground">Valid IANA timezone identifier (e.g. UTC, Asia/Kolkata).</td>
                  </tr>
                  <tr>
                    <td className="py-1 px-2 font-mono font-medium text-foreground">department</td>
                    <td className="py-1 px-2 text-muted-foreground">Optional</td>
                    <td className="py-1 px-2 text-muted-foreground">Active department code or name.</td>
                  </tr>
                  <tr>
                    <td className="py-1 px-2 font-mono font-medium text-foreground">barcode_value</td>
                    <td className="py-1 px-2 text-muted-foreground">Optional</td>
                    <td className="py-1 px-2 text-muted-foreground">Unique barcode or scannable identifier string.</td>
                  </tr>
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* ── 2. Drag & Drop File Upload Zone ──────────────────────────────────────── */}
      <div className="space-y-3">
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
            className={`border-2 border-dashed rounded-xl p-8 text-center cursor-pointer transition-all ${
              isDragging
                ? 'border-primary bg-primary/5 scale-[0.99]'
                : 'border-border hover:border-primary/50 hover:bg-muted/30'
            }`}
            data-testid="file-dropzone"
          >
            <div className="flex flex-col items-center justify-center gap-3">
              <div className="h-12 w-12 rounded-full bg-primary/10 flex items-center justify-center text-primary">
                <Upload className="h-6 w-6" />
              </div>
              <div>
                <p className="text-sm font-semibold text-foreground">
                  Drag and drop your CSV or XLSX file here, or{' '}
                  <span className="text-primary hover:underline">browse files</span>
                </p>
                <p className="text-xs text-muted-foreground mt-1">
                  Supported formats: .csv, .xlsx • Maximum file size: {maxFileSizeMb} MB
                </p>
              </div>
            </div>
          </div>
        ) : (
          <div
            className="flex items-center justify-between p-4 rounded-xl border border-border bg-card shadow-xs"
            data-testid="selected-file-card"
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="h-10 w-10 shrink-0 rounded-lg bg-primary/10 flex items-center justify-center text-primary">
                {selectedFile.name.toLowerCase().endsWith('.xlsx') ? (
                  <FileSpreadsheet className="h-5 w-5" />
                ) : (
                  <FileText className="h-5 w-5" />
                )}
              </div>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-foreground truncate" data-testid="selected-file-name">
                  {selectedFile.name}
                </p>
                <div className="flex items-center gap-2 text-xs text-muted-foreground mt-0.5">
                  <span className="font-mono">{formatFileSize(selectedFile.size)}</span>
                  <span>•</span>
                  <span className="uppercase font-mono text-[10px] bg-muted px-1.5 py-0.2 rounded font-semibold">
                    {selectedFile.name.toLowerCase().endsWith('.xlsx') ? 'XLSX' : 'CSV'}
                  </span>
                  <span>•</span>
                  <span className="text-success flex items-center gap-1 font-medium">
                    <CheckCircle2 className="h-3 w-3" />
                    Ready for validation
                  </span>
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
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
      </div>

      {/* ── 3. Step Footer Action ────────────────────────────────────────────────── */}
      <div className="flex items-center justify-end border-t border-border pt-4">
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
  );
};
