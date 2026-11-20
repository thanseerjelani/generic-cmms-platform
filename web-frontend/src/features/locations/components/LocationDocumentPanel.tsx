/**
 * LocationDocumentPanel Component.
 * Comprehensive Location Document & Attachment Management:
 * - Drag-and-drop file upload zone with file size & type validation (PDF, PNG, JPG, DOCX, XLSX, max 20MB)
 * - Tabular list of attached files with metadata (size, MIME type, SHA-256 hash, upload date)
 * - In-app preview modal for PDF and image attachments with strict ObjectURL revocation
 * - Secure binary blob download via centralized Axios client
 * - Deletion workflow with mandatory ConfirmDialog integration
 * - Permission awareness (locations.documents.read, locations.documents.upload)
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  Eye,
  FileSpreadsheet,
  FileText,
  ImageIcon,
  Paperclip,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react';
import axios from 'axios';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { Alert } from '@/components/feedback/Alert';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { locationsApi } from '@/lib/api/locations.api';
import {
  useDeleteLocationDocumentMutation,
  useUploadLocationDocumentMutation,
} from '@/features/locations/hooks/useLocationDocumentsMutation';
import { useLocationDocumentsQuery } from '@/features/locations/hooks/useLocationDocumentsQuery';
import type {
  LocationAttachment,
  LocationDetail,
} from '@/features/locations/types/location.types';

export interface LocationDocumentPanelProps {
  location: LocationDetail;
  canUpload?: boolean;
  canRead?: boolean;
}

const MAX_FILE_SIZE_BYTES = 20 * 1024 * 1024; // 20 MB

const ALLOWED_MIME_TYPES = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
]);

const ALLOWED_EXTENSIONS = ['.pdf', '.png', '.jpg', '.jpeg', '.docx', '.xlsx'];

export const LocationDocumentPanel: React.FC<LocationDocumentPanelProps> = ({
  location,
  canUpload = false,
  canRead = true,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isDragOver, setIsDragOver] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [copiedHash, setCopiedHash] = useState<string | null>(null);

  // Preview Modal state
  const [previewAttachment, setPreviewAttachment] =
    useState<LocationAttachment | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const previewUrlRef = useRef<string | null>(null);
  const [isPreviewLoading, setIsPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);

  // Delete confirmation state
  const [attachmentToDelete, setAttachmentToDelete] =
    useState<LocationAttachment | null>(null);

  // Download state tracker
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  const isArchived = location.status === 'ARCHIVED';

  // Dedicated query to fetch documents and keep them fresh
  const { data: documentsData } = useLocationDocumentsQuery(location.id, {
    enabled: canRead,
  });

  const attachments = Array.isArray(documentsData)
    ? documentsData
    : Array.isArray(location.attachments)
    ? location.attachments
    : [];

  // Revoke object URL on preview close or unmount
  const closePreview = useCallback(() => {
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = null;
    }
    setPreviewUrl(null);
    setPreviewAttachment(null);
    setPreviewError(null);
    setIsPreviewLoading(false);
  }, []);

  useEffect(() => {
    return () => {
      if (previewUrlRef.current) {
        URL.revokeObjectURL(previewUrlRef.current);
        previewUrlRef.current = null;
      }
    };
  }, []);

  const uploadMutation = useUploadLocationDocumentMutation({
    onSuccess: () => {
      setValidationError(null);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    },
    onError: (err) => {
      const msg =
        axios.isAxiosError(err) && err.response?.data?.message
          ? String(err.response.data.message)
          : err.message || 'Failed to upload document';
      setValidationError(msg);
    },
  });

  const deleteMutation = useDeleteLocationDocumentMutation({
    onSuccess: () => {
      setAttachmentToDelete(null);
    },
  });

  // Client-side file validation and upload initiation
  const handleProcessFile = async (file: File) => {
    setValidationError(null);

    // File size check
    if (file.size > MAX_FILE_SIZE_BYTES) {
      setValidationError(
        `File "${file.name}" exceeds the maximum allowed size of 20MB.`,
      );
      return;
    }

    // MIME type check
    const isExtensionMatch = ALLOWED_EXTENSIONS.some((ext) =>
      file.name.toLowerCase().endsWith(ext),
    );
    if (!ALLOWED_MIME_TYPES.has(file.type) && !isExtensionMatch) {
      setValidationError(
        `Unsupported file type for "${file.name}". Supported formats: PDF, PNG, JPG, DOCX, XLSX.`,
      );
      return;
    }

    const formData = new FormData();
    formData.append('file', file);
    formData.append('category', 'DOCUMENT');
    formData.append('caption', file.name);

    await uploadMutation.mutateAsync({
      locationId: location.id,
      formData,
    });
  };

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      void handleProcessFile(file);
    }
  };

  // Drag and drop handlers
  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    if (!canUpload || isArchived) return;
    setIsDragOver(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(false);
    if (!canUpload || isArchived) return;

    const file = e.dataTransfer.files?.[0];
    if (file) {
      void handleProcessFile(file);
    }
  };

  // Binary Blob Download
  const handleDownload = async (att: LocationAttachment) => {
    setDownloadingId(att.id);
    try {
      const blob = await locationsApi.downloadLocationDocument(
        location.id,
        att.id,
      );
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = att.file_name;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    } catch {
      setValidationError(`Failed to download "${att.file_name}".`);
    } finally {
      setDownloadingId(null);
    }
  };

  // In-app Preview
  const handleOpenPreview = async (att: LocationAttachment) => {
    setPreviewAttachment(att);
    setIsPreviewLoading(true);
    setPreviewError(null);

    try {
      const blob = await locationsApi.downloadLocationDocument(
        location.id,
        att.id,
      );
      // Explicit MIME type resolution for proper browser iframe/img rendering
      const previewBlob = new Blob([blob], { type: att.content_type });
      const objectUrl = URL.createObjectURL(previewBlob);
      previewUrlRef.current = objectUrl;
      setPreviewUrl(objectUrl);
    } catch {
      setPreviewError(`Failed to load preview for "${att.file_name}".`);
    } finally {
      setIsPreviewLoading(false);
    }
  };

  // Copy SHA-256 Checksum
  const handleCopyHash = (hash: string) => {
    void navigator.clipboard.writeText(hash);
    setCopiedHash(hash);
    setTimeout(() => {
      setCopiedHash(null);
    }, 2000);
  };

  const formatFileSize = (bytes: number): string => {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  };

  const getFileIcon = (contentType: string) => {
    if (contentType.startsWith('image/')) {
      return <ImageIcon className="h-4 w-4 text-primary shrink-0" />;
    }
    if (contentType.includes('spreadsheet') || contentType.includes('excel')) {
      return <FileSpreadsheet className="h-4 w-4 text-success shrink-0" />;
    }
    return <FileText className="h-4 w-4 text-info shrink-0" />;
  };

  const isPreviewable = (contentType: string) =>
    contentType === 'application/pdf' || contentType.startsWith('image/');

  return (
    <div className="space-y-6">
      {/* Upload Zone (guarded by locations.documents.upload) */}
      {canUpload && (
        <div className="space-y-2">
          <div
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
            onClick={() => {
              if (!isArchived && !uploadMutation.isPending) {
                fileInputRef.current?.click();
              }
            }}
            className={`rounded-lg border-2 border-dashed p-6 text-center transition-all cursor-pointer ${
              isArchived
                ? 'opacity-60 cursor-not-allowed border-border bg-muted/20'
                : isDragOver
                ? 'border-primary bg-primary/5 ring-2 ring-primary/20'
                : 'border-border hover:border-primary/50 bg-card hover:bg-muted/30'
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,.png,.jpg,.jpeg,.docx,.xlsx,application/pdf,image/png,image/jpeg"
              onChange={handleFileInputChange}
              disabled={isArchived || uploadMutation.isPending}
              className="hidden"
            />

            <UploadCloud
              className={`mx-auto h-8 w-8 mb-2 ${
                isDragOver ? 'text-primary' : 'text-muted-foreground/60'
              }`}
            />

            <p className="text-xs font-semibold text-foreground">
              {uploadMutation.isPending
                ? 'Uploading document...'
                : 'Click or drag files here to upload'}
            </p>

            <p className="mt-1 text-[11px] text-muted-foreground">
              Supports PDF, PNG, JPG, Word (.docx), and Excel (.xlsx) up to 20MB.
            </p>
          </div>

          {validationError && (
            <Alert type="error" title="Document Error">
              {validationError}
            </Alert>
          )}
        </div>
      )}

      {/* Attachments List */}
      <div className="space-y-3">
        <div className="flex items-center justify-between border-b border-border pb-2">
          <h3 className="font-display text-sm font-semibold text-foreground flex items-center gap-1.5">
            <Paperclip className="h-4 w-4 text-primary" />
            <span>Attached Documents</span>
            <span className="font-mono text-xs text-muted-foreground">
              ({attachments.length})
            </span>
          </h3>
        </div>

        {attachments.length === 0 ? (
          <div className="rounded-lg border border-dashed border-border p-8 text-center bg-card">
            <Paperclip className="mx-auto h-8 w-8 text-muted-foreground/40 mb-2" />
            <p className="text-sm font-medium text-foreground">
              No Documents Attached
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              {canUpload
                ? 'Upload floor plans, P&ID schematics, operating manuals, or safety datasheets.'
                : 'No documents have been attached to this location.'}
            </p>
          </div>
        ) : (
          <div className="rounded-md border border-border bg-card overflow-hidden shadow-xs">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-border bg-muted/30 font-mono text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">
                <tr>
                  <th className="px-3.5 py-2.5">Document Name</th>
                  <th className="px-3.5 py-2.5">Size</th>
                  <th className="px-3.5 py-2.5">SHA-256 Hash</th>
                  <th className="px-3.5 py-2.5">Uploaded</th>
                  <th className="px-3.5 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {attachments.map((att) => {
                  const previewable = isPreviewable(att.content_type);
                  const isDownloading = downloadingId === att.id;

                  return (
                    <tr
                      key={att.id}
                      className="transition-colors hover:bg-muted/40"
                    >
                      {/* Name & Type */}
                      <td className="px-3.5 py-2.5 font-medium text-foreground">
                        <div className="flex items-center gap-2">
                          {getFileIcon(att.content_type)}
                          <span
                            className="truncate max-w-[220px]"
                            title={att.file_name}
                          >
                            {att.file_name}
                          </span>
                        </div>
                      </td>

                      {/* Size */}
                      <td className="px-3.5 py-2.5 font-mono text-muted-foreground whitespace-nowrap">
                        {formatFileSize(att.file_size_bytes)}
                      </td>

                      {/* SHA-256 Hash */}
                      <td className="px-3.5 py-2.5 whitespace-nowrap">
                        <div className="flex items-center gap-1.5 font-mono text-[11px] text-muted-foreground">
                          <span title={att.checksum_sha256}>
                            {att.checksum_sha256.slice(0, 8)}...
                            {att.checksum_sha256.slice(-6)}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleCopyHash(att.checksum_sha256)}
                            className="rounded p-1 hover:bg-muted hover:text-foreground transition-colors"
                            title="Copy full SHA-256 checksum"
                            aria-label="Copy SHA-256 checksum"
                          >
                            {copiedHash === att.checksum_sha256 ? (
                              <Check className="h-3 w-3 text-success" />
                            ) : (
                              <Copy className="h-3 w-3" />
                            )}
                          </button>
                        </div>
                      </td>

                      {/* Created At */}
                      <td className="px-3.5 py-2.5 font-mono text-muted-foreground whitespace-nowrap">
                        {new Date(att.created_at).toLocaleDateString(undefined, {
                          year: 'numeric',
                          month: 'short',
                          day: 'numeric',
                        })}
                      </td>

                      {/* Actions */}
                      <td className="px-3.5 py-2.5 text-right whitespace-nowrap">
                        <div className="flex items-center justify-end gap-1">
                          {/* Preview Button */}
                          {previewable && (
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => handleOpenPreview(att)}
                              className="h-7 px-2 text-[11px]"
                              title="Preview document in browser"
                              leftIcon={<Eye className="h-3 w-3" />}
                            >
                              Preview
                            </Button>
                          )}

                          {/* Download Button */}
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => handleDownload(att)}
                            isLoading={isDownloading}
                            className="h-7 px-2 text-[11px]"
                            title="Download document content"
                            leftIcon={<Download className="h-3 w-3" />}
                          >
                            Download
                          </Button>

                          {/* Delete Button */}
                          {canUpload && (
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => setAttachmentToDelete(att)}
                              disabled={isArchived}
                              className="h-7 px-2 text-[11px] text-destructive hover:bg-destructive/10"
                              title="Delete document attachment"
                              leftIcon={<Trash2 className="h-3 w-3" />}
                            >
                              Delete
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* In-App Document Preview Modal */}
      <Modal
        isOpen={Boolean(previewAttachment)}
        onClose={closePreview}
        className="max-w-4xl max-h-[90vh] flex flex-col"
        data-testid="document-preview-modal"
      >
        <div className="flex items-center justify-between border-b border-border pb-3 shrink-0">
          <div className="truncate max-w-[80%]">
            <h3 className="font-display text-sm font-semibold text-foreground truncate">
              {previewAttachment?.file_name}
            </h3>
            <p className="text-[11px] font-mono text-muted-foreground mt-0.5">
              {previewAttachment?.content_type} (
              {previewAttachment
                ? formatFileSize(previewAttachment.file_size_bytes)
                : ''}
              )
            </p>
          </div>
          <button
            type="button"
            onClick={closePreview}
            className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
            aria-label="Close preview"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-auto py-4 flex items-center justify-center min-h-[400px]">
          {isPreviewLoading ? (
            <p className="text-xs font-mono text-muted-foreground animate-pulse">
              Loading document preview...
            </p>
          ) : previewError ? (
            <Alert type="error" title="Preview Error">
              {previewError}
            </Alert>
          ) : previewUrl ? (
            previewAttachment?.content_type.startsWith('image/') ? (
              <img
                src={previewUrl}
                alt={previewAttachment.file_name}
                className="max-h-[70vh] max-w-full rounded object-contain border border-border"
              />
            ) : (
              <iframe
                src={previewUrl}
                title={previewAttachment?.file_name}
                className="w-full h-[70vh] rounded border border-border"
              />
            )
          ) : null}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-border pt-3 shrink-0">
          {previewAttachment && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => handleDownload(previewAttachment)}
              leftIcon={<Download className="h-3 w-3" />}
            >
              Download
            </Button>
          )}
          <Button variant="secondary" size="sm" onClick={closePreview}>
            Close
          </Button>
        </div>
      </Modal>

      {/* Mandatory ConfirmDialog for Attachment Deletion */}
      <ConfirmDialog
        isOpen={Boolean(attachmentToDelete)}
        onClose={() => setAttachmentToDelete(null)}
        onConfirm={async () => {
          if (!attachmentToDelete) return;
          await deleteMutation.mutateAsync({
            locationId: location.id,
            attachmentId: attachmentToDelete.id,
          });
        }}
        variant="destructive"
        title="Delete Document Attachment"
        confirmText="Delete Document"
        isLoading={deleteMutation.isPending}
        description={
          attachmentToDelete ? (
            <p className="text-xs">
              Are you sure you want to permanently delete{' '}
              <strong className="font-semibold text-foreground">
                "{attachmentToDelete.file_name}"
              </strong>{' '}
              from this location? This action cannot be undone.
            </p>
          ) : undefined
        }
      />
    </div>
  );
};
