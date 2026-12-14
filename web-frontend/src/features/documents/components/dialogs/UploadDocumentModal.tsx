/**
 * UploadDocumentModal — Supports selecting or dropping single or multiple files at once,
 * auto-detecting Document Type, editing per-file titles, and associating Related Assets,
 * Assigned Team Member, Related Vendor, and Tags/Metadata.
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Building2,
  Check,
  ChevronDown,
  FileText,
  Search,
  Truck,
  Upload,
  Users,
  X,
} from 'lucide-react';

import { Alert } from '@/components/feedback/Alert';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { useUploadDocumentsMutation } from '@/features/documents/hooks/useDocumentMutations';
import {
  useDocumentAssetOptionsQuery,
  useDocumentUserOptionsQuery,
  useDocumentVendorOptionsQuery,
} from '@/features/documents/hooks/useDocumentPickerOptions';
import {
  ALLOWED_DOCUMENT_ACCEPT,
  MAX_DESCRIPTION_LENGTH,
  SUPPORTED_FILE_TYPES_SUMMARY,
  deriveDefaultDocumentName,
  detectDocumentType,
  extractApiErrorMessage,
  formatFileSize,
  getDocumentTypeBadgeClasses,
  parseCommaSeparatedTags,
  validateDocumentFiles,
} from '@/features/documents/utils/document.utils';
import { toast } from '@/store/toast.store';

interface QueuedFile {
  id: string;
  file: File;
  title: string;
  documentType: string;
}

export interface UploadDocumentModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const UploadDocumentModal: React.FC<UploadDocumentModalProps> = ({ isOpen, onClose }) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const uploadMutation = useUploadDocumentsMutation();

  const assetsQuery = useDocumentAssetOptionsQuery(isOpen);
  const usersQuery = useDocumentUserOptionsQuery(isOpen);
  const vendorsQuery = useDocumentVendorOptionsQuery(isOpen);

  const [queuedFiles, setQueuedFiles] = useState<QueuedFile[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [singleDocumentName, setSingleDocumentName] = useState('');
  const [description, setDescription] = useState('');
  const [selectedAssetIds, setSelectedAssetIds] = useState<string[]>([]);
  const [assignedUserId, setAssignedUserId] = useState<string | null>(null);
  const [vendorId, setVendorId] = useState<string | null>(null);
  const [tagsInput, setTagsInput] = useState('');
  const [validationErrors, setValidationErrors] = useState<string[]>([]);
  const [submitError, setSubmitError] = useState<string | null>(null);

  // Picker popover toggles & search inputs
  const [assetPickerOpen, setAssetPickerOpen] = useState(false);
  const [assetSearch, setAssetSearch] = useState('');
  const [memberPickerOpen, setMemberPickerOpen] = useState(false);
  const [memberSearch, setMemberSearch] = useState('');
  const [vendorPickerOpen, setVendorPickerOpen] = useState(false);
  const [vendorSearch, setVendorSearch] = useState('');

  // Reset form state whenever modal closes
  useEffect(() => {
    if (!isOpen) {
      setQueuedFiles([]);
      setIsDragging(false);
      setSingleDocumentName('');
      setDescription('');
      setSelectedAssetIds([]);
      setAssignedUserId(null);
      setVendorId(null);
      setTagsInput('');
      setValidationErrors([]);
      setSubmitError(null);
      setAssetPickerOpen(false);
      setAssetSearch('');
      setMemberPickerOpen(false);
      setMemberSearch('');
      setVendorPickerOpen(false);
      setVendorSearch('');
    }
  }, [isOpen]);

  const assets = useMemo(() => assetsQuery.data ?? [], [assetsQuery.data]);
  const users = useMemo(() => usersQuery.data ?? [], [usersQuery.data]);
  const vendors = useMemo(() => vendorsQuery.data ?? [], [vendorsQuery.data]);

  const filteredAssets = useMemo(() => {
    const q = assetSearch.trim().toLowerCase();
    if (!q) return assets;
    return assets.filter(
      (a) => a.name.toLowerCase().includes(q) || a.asset_code.toLowerCase().includes(q)
    );
  }, [assets, assetSearch]);

  const filteredUsers = useMemo(() => {
    const q = memberSearch.trim().toLowerCase();
    if (!q) return users;
    return users.filter(
      (u) =>
        u.display_name.toLowerCase().includes(q) ||
        u.full_name.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q)
    );
  }, [users, memberSearch]);

  const selectedAssets = useMemo(
    () => assets.filter((a) => selectedAssetIds.includes(a.id)),
    [assets, selectedAssetIds]
  );

  const selectedMember = useMemo(
    () => users.find((u) => u.id === assignedUserId) ?? null,
    [users, assignedUserId]
  );

  const filteredVendors = useMemo(() => {
    const q = vendorSearch.trim().toLowerCase();
    if (!q) return vendors;
    return vendors.filter(
      (v) =>
        v.name.toLowerCase().includes(q) || v.vendor_code.toLowerCase().includes(q)
    );
  }, [vendors, vendorSearch]);

  const selectedVendor = useMemo(
    () => vendors.find((v) => v.id === vendorId) ?? null,
    [vendors, vendorId]
  );

  const detectedTypeDisplay = useMemo(() => {
    if (queuedFiles.length === 0) return '';
    const uniqueTypes = Array.from(new Set(queuedFiles.map((q) => q.documentType)));
    if (uniqueTypes.length === 1) return uniqueTypes[0];
    return `Multiple (${uniqueTypes.join(', ')})`;
  }, [queuedFiles]);

  const appendFiles = (incoming: FileList | File[]) => {
    const fileArray = Array.from(incoming);
    if (fileArray.length === 0) return;

    const { valid, errors } = validateDocumentFiles(fileArray);
    setValidationErrors(errors);
    setSubmitError(null);

    if (valid.length === 0) return;

    setQueuedFiles((prev) => {
      const existingKeys = new Set(prev.map((q) => `${q.file.name}::${q.file.size}`));
      const additions: QueuedFile[] = [];

      for (const file of valid) {
        const key = `${file.name}::${file.size}`;
        if (existingKeys.has(key)) continue;
        existingKeys.add(key);

        const docType = detectDocumentType(file.name) ?? 'OTHER';
        additions.push({
          id: `${file.name}-${file.size}-${file.lastModified}-${Math.random().toString(36).slice(2, 7)}`,
          file,
          title: deriveDefaultDocumentName(file.name),
          documentType: docType,
        });
      }

      const next = [...prev, ...additions];
      if (prev.length === 0 && next.length === 1) {
        setSingleDocumentName(next[0].title);
      }
      return next;
    });
  };

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files) {
      appendFiles(e.target.files);
    }
    e.target.value = '';
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files) {
      appendFiles(e.dataTransfer.files);
    }
  };

  const handleRemoveFile = (id: string) => {
    setQueuedFiles((prev) => {
      const next = prev.filter((item) => item.id !== id);
      if (next.length === 1) {
        setSingleDocumentName(next[0].title);
      } else if (next.length === 0) {
        setSingleDocumentName('');
      }
      return next;
    });
  };

  const handleUpdateFileTitle = (id: string, title: string) => {
    setQueuedFiles((prev) =>
      prev.map((item) => (item.id === id ? { ...item, title } : item))
    );
  };

  const toggleAssetSelection = (assetId: string) => {
    setSelectedAssetIds((prev) =>
      prev.includes(assetId) ? prev.filter((id) => id !== assetId) : [...prev, assetId]
    );
  };

  const isMultiFile = queuedFiles.length > 1;

  const canSubmit = useMemo(() => {
    if (uploadMutation.isPending) return false;
    if (queuedFiles.length === 0) return false;
    if (queuedFiles.length === 1) {
      return singleDocumentName.trim().length > 0;
    }
    return queuedFiles.every((item) => item.title.trim().length > 0);
  }, [queuedFiles, singleDocumentName, uploadMutation.isPending]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;

    setSubmitError(null);
    const titles =
      queuedFiles.length === 1
        ? [singleDocumentName.trim()]
        : queuedFiles.map((q) => q.title.trim() || deriveDefaultDocumentName(q.file.name));

    try {
      const uploaded = await uploadMutation.mutateAsync({
        files: queuedFiles.map((q) => q.file),
        titles,
        description: description.trim() || undefined,
        category: 'GENERAL',
        tags: parseCommaSeparatedTags(tagsInput),
        related_asset_ids: selectedAssetIds.length > 0 ? selectedAssetIds : undefined,
        assigned_user_id: assignedUserId,
        vendor_id: vendorId,
      });

      toast.success(
        uploaded.length === 1
          ? 'Document uploaded successfully.'
          : `${uploaded.length} documents uploaded successfully.`
      );
      onClose();
    } catch (err) {
      setSubmitError(extractApiErrorMessage(err, 'Failed to upload document(s).'));
    }
  };

  const handleSafeClose = () => {
    if (uploadMutation.isPending) return;
    onClose();
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={handleSafeClose}
      className="max-w-5xl !p-0 !space-y-0 overflow-hidden"
      data-testid="upload-document-modal"
    >
      <form onSubmit={handleSubmit} className="flex max-h-[88vh] flex-col">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-border px-6 py-4">
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-foreground">Upload Document</h2>
          </div>
          <button
            type="button"
            onClick={handleSafeClose}
            disabled={uploadMutation.isPending}
            aria-label="Close upload dialog"
            className="rounded-md p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-50"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Form Body */}
        <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
          {submitError && (
            <Alert type="error" title="Upload failed" data-testid="upload-submit-error">
              {submitError}
            </Alert>
          )}

          {/* File Dropzone */}
          <div className="space-y-2.5">
            <label className="block text-xs font-medium text-foreground">
              File <span className="text-destructive">*</span>
            </label>

            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={handleDrop}
              onClick={() => fileInputRef.current?.click()}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  fileInputRef.current?.click();
                }
              }}
              data-testid="upload-dropzone"
              className={`cursor-pointer rounded-lg border-2 border-dashed px-6 py-8 text-center transition-colors ${isDragging
                  ? 'border-primary bg-primary/5'
                  : 'border-border bg-muted/20 hover:border-primary/50 hover:bg-muted/30'
                }`}
            >
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept={ALLOWED_DOCUMENT_ACCEPT}
                onChange={handleFileInputChange}
                className="hidden"
                data-testid="upload-file-input"
              />

              <div className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-lg bg-muted/60 text-muted-foreground">
                <Upload className="h-5 w-5" aria-hidden="true" />
              </div>

              <p className="text-sm font-medium text-foreground">
                Drop your file here, or{' '}
                <span className="text-primary underline underline-offset-2">browse</span>
              </p>
              <p className="mt-1.5 text-xs text-muted-foreground">
                Supports: {SUPPORTED_FILE_TYPES_SUMMARY}
              </p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Use the file picker to select multiple files and create several documents at once.
              </p>
              <p className="mt-0.5 font-mono text-[11px] text-muted-foreground">
                Maximum 50 MB per file.
              </p>
            </div>

            {/* Selected Files Queue */}
            {queuedFiles.length > 0 && (
              <div
                data-testid="upload-selected-files"
                className="rounded-lg border border-border bg-muted/20 p-3 space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-xs font-medium text-foreground">
                    {queuedFiles.length}{' '}
                    {queuedFiles.length === 1 ? 'file selected' : 'files selected'}
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="text-xs font-medium text-primary hover:underline"
                    >
                      + Add more files
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setQueuedFiles([]);
                        setSingleDocumentName('');
                      }}
                      className="text-xs text-muted-foreground hover:text-destructive"
                    >
                      Clear all
                    </button>
                  </div>
                </div>

                <div className="max-h-48 space-y-1.5 overflow-y-auto pr-1">
                  {queuedFiles.map((item) => (
                    <div
                      key={item.id}
                      data-testid={`queued-file-${item.file.name}`}
                      className="flex items-center gap-2.5 rounded-md border border-border bg-card px-3 py-2"
                    >
                      <FileText className="h-4 w-4 shrink-0 text-info" aria-hidden="true" />
                      <div className="min-w-0 flex-1 space-y-1">
                        {isMultiFile ? (
                          <input
                            type="text"
                            value={item.title}
                            onChange={(e) => handleUpdateFileTitle(item.id, e.target.value)}
                            aria-label={`Document name for ${item.file.name}`}
                            placeholder="Enter document name"
                            className="h-7 w-full rounded border border-border bg-background px-2 text-xs font-medium text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                          />
                        ) : (
                          <div className="truncate text-xs font-medium text-foreground">
                            {item.file.name}
                          </div>
                        )}
                        <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
                          {isMultiFile && (
                            <span className="truncate max-w-[220px] font-mono">
                              {item.file.name}
                            </span>
                          )}
                          <span className="font-mono tabular-nums">
                            {formatFileSize(item.file.size)}
                          </span>
                        </div>
                      </div>
                      <span
                        className={`inline-flex shrink-0 items-center rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase ${getDocumentTypeBadgeClasses(
                          item.documentType
                        )}`}
                      >
                        {item.documentType}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleRemoveFile(item.id)}
                        aria-label={`Remove ${item.file.name}`}
                        className="rounded p-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* File Validation Errors */}
            {validationErrors.length > 0 && (
              <Alert type="error" title="Some files could not be added" data-testid="upload-file-errors">
                <ul className="list-disc pl-4 space-y-0.5">
                  {validationErrors.map((err, idx) => (
                    <li key={idx}>{err}</li>
                  ))}
                </ul>
              </Alert>
            )}

            {/* Allowed File Types Warning Banner */}
            <div
              role="note"
              className="flex items-start gap-2 rounded-md border border-warning/30 bg-warning/10 px-3.5 py-2.5 text-xs text-warning"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Only the following file types are allowed: {SUPPORTED_FILE_TYPES_SUMMARY}</span>
            </div>
          </div>

          {/* Document Name & Document Type Row */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label
                htmlFor="upload-document-name"
                className="block text-xs font-medium text-foreground"
              >
                Document Name <span className="text-destructive">*</span>
              </label>
              <input
                id="upload-document-name"
                type="text"
                value={
                  isMultiFile
                    ? `${queuedFiles.length} files — edit individual names above`
                    : singleDocumentName
                }
                disabled={isMultiFile}
                onChange={(e) => setSingleDocumentName(e.target.value)}
                placeholder="Enter document name"
                maxLength={255}
                data-testid="upload-document-name-input"
                className="h-10 w-full rounded-md border border-border bg-card px-3 text-xs text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:bg-muted/40 disabled:text-muted-foreground"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="upload-document-type"
                className="block text-xs font-medium text-foreground"
              >
                Document Type
              </label>
              <input
                id="upload-document-type"
                type="text"
                readOnly
                value={detectedTypeDisplay}
                placeholder="Auto-detected from file"
                data-testid="upload-document-type-input"
                className="h-10 w-full rounded-md border border-border bg-muted/40 px-3 font-mono text-xs text-foreground placeholder:font-sans placeholder:text-muted-foreground focus-visible:outline-none"
              />
            </div>
          </div>

          {/* Description with 0/100 Counter */}
          <div className="space-y-1.5">
            <label
              htmlFor="upload-document-description"
              className="block text-xs font-medium text-foreground"
            >
              Description
            </label>
            <textarea
              id="upload-document-description"
              value={description}
              onChange={(e) => setDescription(e.target.value.slice(0, MAX_DESCRIPTION_LENGTH))}
              placeholder="Enter document description"
              maxLength={MAX_DESCRIPTION_LENGTH}
              rows={4}
              data-testid="upload-description-input"
              className="w-full rounded-md border border-border bg-card px-3 py-2.5 text-xs text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
            <div
              className="text-right font-mono text-[11px] tabular-nums text-muted-foreground"
              data-testid="upload-description-counter"
            >
              {description.length}/{MAX_DESCRIPTION_LENGTH}
            </div>
          </div>

          {/* Related Assets Multi-Select */}
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-foreground">Related Assets</label>
            <button
              type="button"
              onClick={() => {
                setAssetPickerOpen((prev) => !prev);
                setMemberPickerOpen(false);
                setVendorPickerOpen(false);
              }}
              aria-expanded={assetPickerOpen}
              data-testid="upload-related-assets-trigger"
              className="flex min-h-[40px] w-full items-center justify-between gap-2 rounded-md border border-border bg-card px-3 py-2 text-left text-xs text-foreground transition-colors hover:bg-muted/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span className="flex min-w-0 items-center gap-2">
                <Building2 className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                {selectedAssets.length === 0 ? (
                  <span className="text-muted-foreground">Select assets (optional)</span>
                ) : (
                  <span className="truncate font-medium">
                    {selectedAssets.map((a) => a.name).join(', ')}
                  </span>
                )}
              </span>
              <ChevronDown
                className={`h-4 w-4 shrink-0 text-muted-foreground transition-transform ${assetPickerOpen ? 'rotate-180' : ''
                  }`}
              />
            </button>

            {selectedAssets.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {selectedAssets.map((asset) => (
                  <span
                    key={asset.id}
                    className="inline-flex items-center gap-1 rounded-md border border-primary/25 bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-primary"
                  >
                    <span>{asset.name}</span>
                    <button
                      type="button"
                      onClick={() => toggleAssetSelection(asset.id)}
                      aria-label={`Remove asset ${asset.name}`}
                      className="rounded hover:bg-primary/20"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}

            {assetPickerOpen && (
              <div
                data-testid="upload-related-assets-dropdown"
                className="rounded-lg border border-border bg-popover p-2 shadow-card-elevated space-y-2"
              >
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                  <input
                    type="text"
                    value={assetSearch}
                    onChange={(e) => setAssetSearch(e.target.value)}
                    placeholder="Search assets by name or code..."
                    className="h-8 w-full rounded-md border border-border bg-background pl-8 pr-3 text-xs text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                  />
                </div>
                <div className="max-h-40 space-y-0.5 overflow-y-auto">
                  {assetsQuery.isLoading ? (
                    <div className="py-3 text-center text-xs text-muted-foreground">
                      Loading assets...
                    </div>
                  ) : filteredAssets.length === 0 ? (
                    <div className="py-3 text-center text-xs text-muted-foreground">
                      No assets found.
                    </div>
                  ) : (
                    filteredAssets.map((asset) => {
                      const checked = selectedAssetIds.includes(asset.id);
                      return (
                        <button
                          key={asset.id}
                          type="button"
                          onClick={() => toggleAssetSelection(asset.id)}
                          className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors hover:bg-muted"
                        >
                          <span
                            className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${checked
                                ? 'border-primary bg-primary text-primary-foreground'
                                : 'border-input bg-background'
                              }`}
                          >
                            {checked && <Check className="h-3 w-3" />}
                          </span>
                          <span className="truncate font-medium text-foreground">{asset.name}</span>
                          <span className="ml-auto shrink-0 font-mono text-[10px] text-muted-foreground">
                            {asset.asset_code}
                          </span>
                        </button>
                      );
                    })
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Assigned Team Member Single-Select */}
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-foreground">
              Assigned Team Member
            </label>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setMemberPickerOpen((prev) => !prev);
                  setAssetPickerOpen(false);
                  setVendorPickerOpen(false);
                }}
                aria-expanded={memberPickerOpen}
                data-testid="upload-assigned-member-trigger"
                className="flex min-h-[40px] flex-1 items-center justify-between gap-2 rounded-md border border-border bg-card px-3 py-2 text-left text-xs text-foreground transition-colors hover:bg-muted/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span className="flex min-w-0 items-center gap-2">
                  <Users className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                  {selectedMember ? (
                    <span className="truncate font-medium">{selectedMember.display_name}</span>
                  ) : (
                    <span className="text-muted-foreground">Select team member (optional)</span>
                  )}
                </span>
                <ChevronDown
                  className={`h-4 w-4 shrink-0 text-muted-foreground transition-transform ${memberPickerOpen ? 'rotate-180' : ''
                    }`}
                />
              </button>
              {selectedMember && (
                <button
                  type="button"
                  onClick={() => setAssignedUserId(null)}
                  aria-label="Clear assigned team member"
                  className="inline-flex h-10 w-10 items-center justify-center rounded-md border border-border text-muted-foreground hover:bg-muted hover:text-foreground"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            {memberPickerOpen && (
              <div
                data-testid="upload-assigned-member-dropdown"
                className="rounded-lg border border-border bg-popover p-2 shadow-card-elevated space-y-2"
              >
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                  <input
                    type="text"
                    value={memberSearch}
                    onChange={(e) => setMemberSearch(e.target.value)}
                    placeholder="Search team members..."
                    className="h-8 w-full rounded-md border border-border bg-background pl-8 pr-3 text-xs text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                  />
                </div>
                <div className="max-h-40 space-y-0.5 overflow-y-auto">
                  {usersQuery.isLoading ? (
                    <div className="py-3 text-center text-xs text-muted-foreground">
                      Loading team members...
                    </div>
                  ) : filteredUsers.length === 0 ? (
                    <div className="py-3 text-center text-xs text-muted-foreground">
                      No team members found.
                    </div>
                  ) : (
                    filteredUsers.map((member) => {
                      const selected = assignedUserId === member.id;
                      return (
                        <button
                          key={member.id}
                          type="button"
                          onClick={() => {
                            setAssignedUserId(selected ? null : member.id);
                            setMemberPickerOpen(false);
                          }}
                          className={`flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-left text-xs transition-colors ${selected ? 'bg-primary/10 text-primary' : 'hover:bg-muted text-foreground'
                            }`}
                        >
                          <div className="min-w-0">
                            <div className="truncate font-medium">{member.display_name}</div>
                            <div className="truncate text-[10px] text-muted-foreground">
                              {member.email}
                            </div>
                          </div>
                          {selected && <Check className="h-3.5 w-3.5 shrink-0" />}
                        </button>
                      );
                    })
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Related Vendor */}
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-foreground">Related Vendor</label>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setVendorPickerOpen((prev) => !prev);
                  setAssetPickerOpen(false);
                  setMemberPickerOpen(false);
                }}
                aria-expanded={vendorPickerOpen}
                data-testid="upload-related-vendor-trigger"
                className="flex min-h-[40px] flex-1 items-center justify-between gap-2 rounded-md border border-border bg-card px-3 py-2 text-left text-xs text-foreground transition-colors hover:bg-muted/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span className="flex min-w-0 items-center gap-2">
                  <Truck className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                  {selectedVendor ? (
                    <span className="truncate font-medium">{selectedVendor.name}</span>
                  ) : (
                    <span className="text-muted-foreground">Select vendor (optional)</span>
                  )}
                </span>
                <ChevronDown
                  className={`h-4 w-4 shrink-0 text-muted-foreground transition-transform ${
                    vendorPickerOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>
              {selectedVendor && (
                <button
                  type="button"
                  onClick={() => setVendorId(null)}
                  aria-label="Clear related vendor"
                  className="inline-flex h-10 w-10 items-center justify-center rounded-md border border-border text-muted-foreground hover:bg-muted hover:text-foreground"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            {vendorPickerOpen && (
              <div
                data-testid="upload-related-vendor-dropdown"
                className="rounded-lg border border-border bg-popover p-2 shadow-card-elevated space-y-2"
              >
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                  <input
                    type="text"
                    value={vendorSearch}
                    onChange={(e) => setVendorSearch(e.target.value)}
                    placeholder="Search vendors..."
                    className="h-8 w-full rounded-md border border-border bg-background pl-8 pr-3 text-xs text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                  />
                </div>
                <div className="max-h-40 space-y-0.5 overflow-y-auto">
                  {vendorsQuery.isLoading ? (
                    <div className="py-3 text-center text-xs text-muted-foreground">
                      Loading vendors...
                    </div>
                  ) : filteredVendors.length === 0 ? (
                    <div className="py-3 text-center text-xs text-muted-foreground">
                      No vendors found.
                    </div>
                  ) : (
                    filteredVendors.map((vendor) => {
                      const selected = vendorId === vendor.id;
                      return (
                        <button
                          key={vendor.id}
                          type="button"
                          onClick={() => {
                            setVendorId(selected ? null : vendor.id);
                            setVendorPickerOpen(false);
                          }}
                          className={`flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-left text-xs transition-colors ${
                            selected ? 'bg-primary/10 text-primary' : 'hover:bg-muted text-foreground'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="truncate font-medium">{vendor.name}</div>
                            <div className="truncate font-mono text-[10px] text-muted-foreground">
                              {vendor.vendor_code}
                            </div>
                          </div>
                          {selected && <Check className="h-3.5 w-3.5 shrink-0" />}
                        </button>
                      );
                    })
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Tags/Metadata */}
          <div className="space-y-1.5">
            <label
              htmlFor="upload-document-tags"
              className="block text-xs font-medium text-foreground"
            >
              Tags/Metadata
            </label>
            <input
              id="upload-document-tags"
              type="text"
              value={tagsInput}
              onChange={(e) => setTagsInput(e.target.value)}
              placeholder="Enter tags separated by commas"
              data-testid="upload-tags-input"
              className="h-10 w-full rounded-md border border-border bg-card px-3 text-xs text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
          </div>
        </div>

        {/* Sticky Footer */}
        <div className="flex items-center justify-end gap-2.5 border-t border-border bg-card px-6 py-4">
          <Button
            type="button"
            variant="outline"
            size="md"
            onClick={handleSafeClose}
            disabled={uploadMutation.isPending}
          >
            Cancel
          </Button>
          <Button
            type="submit"
            variant="primary"
            size="md"
            disabled={!canSubmit}
            isLoading={uploadMutation.isPending}
            leftIcon={<Upload className="h-4 w-4" />}
            data-testid="upload-submit-btn"
          >
            {isMultiFile ? `Upload ${queuedFiles.length} Documents` : 'Upload Document'}
          </Button>
        </div>
      </form>
    </Modal>
  );
};
