/**
 * ChooseExistingDocModal — Attach an existing organization document to an asset without re-uploading bytes.
 * Scoped strictly to documents uploaded or referenced within caller's organization.
 */

import React, { useState } from 'react';
import { Check, FileText, Loader2, Search, X } from 'lucide-react';
import { Alert } from '@/components/feedback/Alert';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { useAvailableDocumentsQuery } from '@/features/assets/hooks/useAssetDocuments';
import { formatBytes } from '@/lib/utils';
import type { AvailableFileItem } from '@/features/assets/types/asset.types';

export const DOCUMENT_CATEGORIES = [
  { value: 'MANUAL', label: 'User Manual / Guide' },
  { value: 'WARRANTY', label: 'Warranty / Certificate' },
  { value: 'SCHEMATIC', label: 'Schematic / Blueprint' },
  { value: 'SPECIFICATION', label: 'Technical Specification' },
  { value: 'INSPECTION', label: 'Inspection / Audit Report' },
  { value: 'OTHER', label: 'General / Other' },
] as const;

export interface ChooseExistingDocModalProps {
  isOpen: boolean;
  onClose: () => void;
  onAttach: (
    fileObjectId: string,
    category: string,
    caption?: string,
    fileItem?: AvailableFileItem
  ) => Promise<void> | void;
  isAttaching?: boolean;
}

export const ChooseExistingDocModal: React.FC<ChooseExistingDocModalProps> = ({
  isOpen,
  onClose,
  onAttach,
  isAttaching = false,
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedFile, setSelectedFile] = useState<AvailableFileItem | null>(null);
  const [category, setCategory] = useState<string>('OTHER');
  const [caption, setCaption] = useState('');
  const [error, setError] = useState<string | null>(null);

  const { data: files = [], isLoading, isError } = useAvailableDocumentsQuery(
    searchTerm.trim() || undefined,
    isOpen
  );

  const handleClose = () => {
    setSelectedFile(null);
    setSearchTerm('');
    setCategory('OTHER');
    setCaption('');
    setError(null);
    onClose();
  };

  const handleConfirmAttach = async () => {
    if (!selectedFile) return;
    setError(null);
    try {
      await onAttach(selectedFile.id, category, caption.trim() || undefined, selectedFile);
      handleClose();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to attach existing document.';
      setError(msg);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={handleClose}
      className="max-w-xl"
      data-testid="choose-existing-doc-modal"
    >
      <div className="space-y-4">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-border pb-3">
          <div>
            <h3 className="font-display text-lg font-bold text-foreground">
              Choose Existing Document
            </h3>
            <p className="text-xs text-muted-foreground">
              Attach an existing document from your organization without re-uploading the file.
            </p>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Close dialog"
            className="rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {error && (
          <Alert type="error" title="Attachment Failed">
            {error}
          </Alert>
        )}

        {/* Search */}
        <div className="relative">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search documents by filename..."
            data-testid="existing-doc-search"
            className="w-full rounded-md border border-border bg-background py-2 pl-9 pr-3 text-sm text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
          />
        </div>

        {/* File List */}
        <div className="max-h-60 overflow-y-auto space-y-2 rounded-md border border-border p-2 bg-muted/20">
          {isLoading && (
            <div className="flex items-center justify-center p-8 text-muted-foreground">
              <Loader2 className="h-5 w-5 animate-spin mr-2 text-primary" />
              <span className="text-xs">Loading available documents...</span>
            </div>
          )}

          {isError && (
            <div className="p-4 text-center text-xs text-destructive">
              Failed to load organization documents.
            </div>
          )}

          {!isLoading && !isError && files.length === 0 && (
            <div className="p-6 text-center text-xs text-muted-foreground" data-testid="no-existing-docs">
              No matching documents found in your organization.
            </div>
          )}

          {!isLoading &&
            files.map((file) => {
              const isSelected = selectedFile?.id === file.id;
              return (
                <div
                  key={file.id}
                  data-testid={`existing-doc-item-${file.id}`}
                  onClick={() => setSelectedFile(file)}
                  className={`flex items-center justify-between p-3 rounded-lg border cursor-pointer transition-all ${
                    isSelected
                      ? 'border-primary bg-primary/10 text-foreground'
                      : 'border-border/70 bg-card hover:bg-muted/50 text-muted-foreground hover:text-foreground'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <FileText className={`h-5 w-5 shrink-0 ${isSelected ? 'text-primary' : 'text-muted-foreground'}`} />
                    <div className="min-w-0">
                      <div className="text-sm font-medium truncate text-foreground">
                        {file.file_name}
                      </div>
                      <div className="text-[11px] text-muted-foreground font-mono">
                        {formatBytes(file.file_size_bytes)} · {file.mime_type}
                      </div>
                    </div>
                  </div>
                  {isSelected && (
                    <div className="h-5 w-5 rounded-full bg-primary text-primary-foreground flex items-center justify-center shrink-0">
                      <Check className="h-3.5 w-3.5" />
                    </div>
                  )}
                </div>
              );
            })}
        </div>

        {/* Selected file options */}
        {selectedFile && (
          <div className="space-y-3 rounded-lg border border-border bg-card p-3">
            <div className="text-xs font-semibold text-foreground">
              Attachment Details for: <span className="font-mono text-primary">{selectedFile.file_name}</span>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1">
                  Category
                </label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="w-full rounded-md border border-border bg-background px-3 py-1.5 text-xs text-foreground focus:border-primary focus:outline-none"
                  data-testid="existing-doc-category-select"
                >
                  {DOCUMENT_CATEGORIES.map((cat) => (
                    <option key={cat.value} value={cat.value}>
                      {cat.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1">
                  Caption / Notes (Optional)
                </label>
                <input
                  type="text"
                  value={caption}
                  onChange={(e) => setCaption(e.target.value)}
                  placeholder="e.g., Line 4 Specification"
                  className="w-full rounded-md border border-border bg-background px-3 py-1.5 text-xs text-foreground focus:border-primary focus:outline-none"
                  data-testid="existing-doc-caption-input"
                />
              </div>
            </div>
          </div>
        )}

        {/* Actions */}
        <div className="flex justify-end gap-2 border-t border-border pt-3">
          <Button type="button" variant="outline" size="sm" onClick={handleClose}>
            Cancel
          </Button>
          <Button
            type="button"
            variant="primary"
            size="sm"
            disabled={!selectedFile}
            isLoading={isAttaching}
            onClick={handleConfirmAttach}
            data-testid="attach-existing-doc-btn"
          >
            Attach Document
          </Button>
        </div>
      </div>
    </Modal>
  );
};
