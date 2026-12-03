/**
 * Compatible Assets Tab, Documents Tab, and Audit History Tab for Material Details (Stage I-6).
 */

import React, { useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  FileText,
  History,
  Link2,
  Plus,
  Search,
  Trash2,
  Upload,
  Wrench,
  X,
} from 'lucide-react';
import { Alert } from '@/components/feedback/Alert';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { Modal } from '@/components/ui/Modal';
import { inventoryApi } from '@/features/inventory/api/inventory.api';
import {
  useAddCompatibleAssetMutation,
  useAttachExistingDocumentMutation,
  useDetachMaterialDocumentMutation,
  useRemoveCompatibleAssetMutation,
  useUploadMaterialDocumentMutation,
} from '@/features/inventory/hooks/useInventoryMutations';
import {
  useAvailableInventoryFilesQuery,
  useMaterialCompatibleAssetsQuery,
  useMaterialDocumentsQuery,
  useMaterialHistoryQuery,
} from '@/features/inventory/hooks/useInventoryQueries';
import {
  extractInventoryApiError,
  formatDateTime,
  formatFileSize,
  triggerBlobDownload,
} from '@/features/inventory/utils/inventory.utils';
import { assetsApi } from '@/lib/api/assets.api';
import { useAuthStore } from '@/store/auth.store';
import { toast } from '@/store/toast.store';
import type {
  MaterialCompatibleAsset,
  MaterialDocument,
} from '@/features/inventory/types/inventory.types';

// =============================================================================
// 1. Compatible Assets Tab
// =============================================================================

export interface MaterialCompatibleAssetsTabProps {
  materialId: string;
}

export const MaterialCompatibleAssetsTab: React.FC<MaterialCompatibleAssetsTabProps> = ({
  materialId,
}) => {
  const { hasPermission } = useAuthStore();
  const canManage = hasPermission('inventory.materials.manage_relationships');
  const canReadAssets = hasPermission('assets.read');

  const compatQuery = useMaterialCompatibleAssetsQuery(materialId);
  const addMutation = useAddCompatibleAssetMutation();
  const removeMutation = useRemoveCompatibleAssetMutation();

  const [addModalOpen, setAddModalOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [note, setNote] = useState('');
  const [searching, setSearching] = useState(false);
  const [assetResults, setAssetResults] = useState<
    Array<{ id: string; asset_code: string; name: string; status: string }>
  >([]);
  const [addError, setAddError] = useState<string | null>(null);
  const [removeTarget, setRemoveTarget] = useState<MaterialCompatibleAsset | null>(null);

  const items = compatQuery.data?.items ?? [];

  const handleSearchAssets = async () => {
    if (!canReadAssets) return;
    setSearching(true);
    setAddError(null);
    try {
      const res = await assetsApi.listAssets({
        search: search.trim() || undefined,
        status: 'ACTIVE',
        is_archived: false,
        page: 1,
        page_size: 25,
      });
      setAssetResults(
        res.items.map((a) => ({
          id: a.id,
          asset_code: a.asset_code,
          name: a.name,
          status: a.status,
        }))
      );
    } catch (err) {
      setAddError(extractInventoryApiError(err));
    } finally {
      setSearching(false);
    }
  };

  const handleLinkAsset = async (assetId: string) => {
    setAddError(null);
    try {
      await addMutation.mutateAsync({
        materialId,
        payload: {
          asset_id: assetId,
          compatibility_note: note.trim() || null,
        },
      });
      toast.success('Compatible asset linked.');
      setNote('');
      setAddModalOpen(false);
    } catch (err) {
      setAddError(extractInventoryApiError(err));
    }
  };

  const handleConfirmRemove = async () => {
    if (!removeTarget) return;
    try {
      await removeMutation.mutateAsync({ materialId, assetId: removeTarget.asset_id });
      toast.success(`Removed compatible asset ${removeTarget.asset_code}.`);
      setRemoveTarget(null);
    } catch (err) {
      toast.error(extractInventoryApiError(err));
    }
  };

  return (
    <div className="space-y-4" data-testid="material-tab-compatible-assets">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h3 className="font-display text-sm font-semibold text-foreground">Compatible Assets</h3>
          <p className="text-xs text-muted-foreground">
            Plant assets and equipment that use this material.
          </p>
        </div>
        {canManage && canReadAssets && (
          <Button
            type="button"
            variant="primary"
            size="sm"
            onClick={() => {
              setAddError(null);
              setAddModalOpen(true);
            }}
            leftIcon={<Plus className="h-3.5 w-3.5" />}
            data-testid="add-compatible-asset-btn"
          >
            Add Compatible Asset
          </Button>
        )}
      </div>

      {compatQuery.isError && (
        <Alert type="error">{extractInventoryApiError(compatQuery.error)}</Alert>
      )}

      {compatQuery.isLoading ? (
        <div className="h-24 animate-pulse rounded-lg border border-border bg-card" />
      ) : items.length === 0 ? (
        <div
          className="rounded-lg border border-dashed border-border bg-card p-8 text-center"
          data-testid="compatible-assets-empty"
        >
          <Wrench className="mx-auto mb-2 h-6 w-6 text-muted-foreground" />
          <p className="text-sm font-medium text-foreground">No compatible assets linked</p>
          <p className="mt-1 text-xs text-muted-foreground">
            Link active plant assets to document where this spare part or consumable is used.
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-border bg-card shadow-card">
          <table className="w-full min-w-[700px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-border bg-muted/40 font-semibold uppercase text-muted-foreground">
                <th className="px-4 py-2.5">Asset Code</th>
                <th className="px-4 py-2.5">Asset Name</th>
                <th className="px-4 py-2.5">Level</th>
                <th className="px-4 py-2.5">Status</th>
                <th className="px-4 py-2.5">Compatibility Note</th>
                {canManage && <th className="px-4 py-2.5 text-right">Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {items.map((link) => (
                <tr key={link.id} data-testid={`compat-asset-row-${link.asset_code}`}>
                  <td className="px-4 py-2.5 font-mono font-semibold text-primary">
                    {link.asset_code}
                  </td>
                  <td className="px-4 py-2.5 font-medium text-foreground">
                    {link.asset_name}
                    {(link.manufacturer || link.model) && (
                      <div className="text-[11px] font-normal text-muted-foreground">
                        {[link.manufacturer, link.model].filter(Boolean).join(' · ')}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-2.5 text-muted-foreground">{link.asset_level}</td>
                  <td className="px-4 py-2.5">
                    <span
                      className={`inline-flex rounded border px-1.5 py-0.5 text-[11px] font-medium ${
                        link.is_archived
                          ? 'border-destructive/30 bg-destructive/10 text-destructive'
                          : link.asset_status === 'ACTIVE'
                            ? 'border-success/30 bg-success/10 text-success'
                            : 'border-warning/30 bg-warning/10 text-warning'
                      }`}
                    >
                      {link.is_archived ? 'Archived' : link.asset_status}
                    </span>
                  </td>
                  <td className="px-4 py-2.5 text-foreground">
                    {link.compatibility_note ?? '—'}
                  </td>
                  {canManage && (
                    <td className="px-4 py-2.5 text-right">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => setRemoveTarget(link)}
                        aria-label={`Remove ${link.asset_code}`}
                        data-testid={`remove-compat-asset-${link.asset_code}`}
                      >
                        <Trash2 className="h-3.5 w-3.5 text-destructive" />
                      </Button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Modal
        isOpen={addModalOpen}
        onClose={() => setAddModalOpen(false)}
        className="max-w-xl"
        data-testid="add-compatible-asset-modal"
      >
        <div className="flex items-center justify-between border-b border-border pb-3">
          <h3 className="font-display text-base font-bold text-foreground">Add Compatible Asset</h3>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setAddModalOpen(false)}
            aria-label="Close modal"
          >
            <X className="h-4 w-4" />
          </Button>
        </div>

        {addError && <Alert type="error">{addError}</Alert>}

        <div className="space-y-3">
          <div className="space-y-1">
            <label htmlFor="compat-note-input" className="block text-xs font-medium text-foreground">
              Compatibility Note (optional)
            </label>
            <input
              id="compat-note-input"
              type="text"
              maxLength={500}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="e.g. Drive-end shaft seal"
              className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground"
            />
          </div>

          <div className="flex gap-2">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search active assets by code or name..."
                data-testid="compat-asset-search-input"
                className="h-9 w-full rounded-md border border-input bg-background pl-8 pr-3 text-sm text-foreground"
              />
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              isLoading={searching}
              onClick={() => void handleSearchAssets()}
              data-testid="compat-asset-search-btn"
            >
              Search
            </Button>
          </div>

          <div className="max-h-60 divide-y divide-border overflow-y-auto rounded-md border border-border">
            {assetResults.length === 0 ? (
              <div className="p-4 text-center text-xs text-muted-foreground">
                Search for active plant assets to link to this material.
              </div>
            ) : (
              assetResults.map((asset) => {
                const alreadyLinked = items.some((i) => i.asset_id === asset.id);
                return (
                  <div
                    key={asset.id}
                    className="flex items-center justify-between px-3 py-2 text-xs"
                  >
                    <div>
                      <span className="font-mono font-semibold text-primary">
                        {asset.asset_code}
                      </span>{' '}
                      <span className="font-medium text-foreground">{asset.name}</span>
                    </div>
                    <Button
                      type="button"
                      variant="primary"
                      size="sm"
                      disabled={alreadyLinked || addMutation.isPending}
                      onClick={() => void handleLinkAsset(asset.id)}
                      data-testid={`link-asset-${asset.asset_code}`}
                    >
                      {alreadyLinked ? 'Linked' : 'Link'}
                    </Button>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        isOpen={removeTarget !== null}
        onClose={() => setRemoveTarget(null)}
        onConfirm={handleConfirmRemove}
        variant="destructive"
        title={`Remove compatible asset ${removeTarget?.asset_code ?? ''}?`}
        description="This removes the compatibility link only; the Asset record itself is unaffected."
        confirmText="Remove Link"
        isLoading={removeMutation.isPending}
        data-testid="confirm-remove-compat-asset-dialog"
      />
    </div>
  );
};

// =============================================================================
// 2. Material Documents Tab
// =============================================================================

export interface MaterialDocumentsTabProps {
  materialId: string;
}

export const MaterialDocumentsTab: React.FC<MaterialDocumentsTabProps> = ({ materialId }) => {
  const { hasPermission } = useAuthStore();
  const canManage = hasPermission('inventory.materials.manage_relationships');

  const docsQuery = useMaterialDocumentsQuery(materialId);
  const uploadMutation = useUploadMaterialDocumentMutation();
  const attachExistingMutation = useAttachExistingDocumentMutation();
  const detachMutation = useDetachMaterialDocumentMutation();

  const fileInputRef = useRef<HTMLInputElement>(null);
  const [uploadModalOpen, setUploadModalOpen] = useState(false);
  const [existingModalOpen, setExistingModalOpen] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [docType, setDocType] = useState('DATASHEET');
  const [caption, setCaption] = useState('');
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [existingSearch, setExistingSearch] = useState('');
  const [detachTarget, setDetachTarget] = useState<MaterialDocument | null>(null);
  const [previewDoc, setPreviewDoc] = useState<{
    fileName: string;
    contentType: string;
    blobUrl: string;
  } | null>(null);

  const availableFilesQuery = useAvailableInventoryFilesQuery(existingSearch, existingModalOpen);
  const docs = docsQuery.data?.items ?? [];

  const handleUploadSubmit = async () => {
    if (!selectedFile) return;
    setUploadError(null);
    try {
      await uploadMutation.mutateAsync({
        materialId,
        file: selectedFile,
        documentType: docType,
        caption: caption.trim() || undefined,
      });
      toast.success(`Uploaded "${selectedFile.name}".`);
      setSelectedFile(null);
      setCaption('');
      setUploadModalOpen(false);
    } catch (err) {
      setUploadError(extractInventoryApiError(err));
    }
  };

  const handleAttachExisting = async (fileObjectId: string) => {
    try {
      await attachExistingMutation.mutateAsync({
        materialId,
        file_object_id: fileObjectId,
        document_type: 'DOCUMENT',
      });
      toast.success('Existing file attached to material.');
      setExistingModalOpen(false);
    } catch (err) {
      toast.error(extractInventoryApiError(err));
    }
  };

  const handlePreview = async (doc: MaterialDocument) => {
    try {
      const blob = await inventoryApi.getDocumentContentBlob(materialId, doc.id, false);
      const url = URL.createObjectURL(blob);
      setPreviewDoc({
        fileName: doc.file_name,
        contentType: doc.content_type,
        blobUrl: url,
      });
    } catch (err) {
      toast.error(extractInventoryApiError(err));
    }
  };

  const handleDownload = async (doc: MaterialDocument) => {
    try {
      const blob = await inventoryApi.getDocumentContentBlob(materialId, doc.id, true);
      triggerBlobDownload(blob, doc.file_name);
    } catch (err) {
      toast.error(extractInventoryApiError(err));
    }
  };

  const handleConfirmDetach = async () => {
    if (!detachTarget) return;
    try {
      await detachMutation.mutateAsync({ materialId, documentId: detachTarget.id });
      toast.success(`Detached "${detachTarget.file_name}".`);
      setDetachTarget(null);
    } catch (err) {
      toast.error(extractInventoryApiError(err));
    }
  };

  return (
    <div className="space-y-4" data-testid="material-tab-documents">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-display text-sm font-semibold text-foreground">
            Material Documents
          </h3>
          <p className="text-xs text-muted-foreground">
            Datasheets, manuals, drawings, and certificates stored via shared FileManagementService.
          </p>
        </div>

        {canManage && (
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setExistingModalOpen(true)}
              leftIcon={<Link2 className="h-3.5 w-3.5" />}
              data-testid="attach-existing-doc-btn"
            >
              Attach Existing
            </Button>
            <Button
              type="button"
              variant="primary"
              size="sm"
              onClick={() => {
                setUploadError(null);
                setUploadModalOpen(true);
              }}
              leftIcon={<Upload className="h-3.5 w-3.5" />}
              data-testid="upload-material-doc-btn"
            >
              Upload Document
            </Button>
          </div>
        )}
      </div>

      {docsQuery.isError && <Alert type="error">{extractInventoryApiError(docsQuery.error)}</Alert>}

      {docsQuery.isLoading ? (
        <div className="h-24 animate-pulse rounded-lg border border-border bg-card" />
      ) : docs.length === 0 ? (
        <div
          className="rounded-lg border border-dashed border-border bg-card p-8 text-center"
          data-testid="material-documents-empty"
        >
          <FileText className="mx-auto mb-2 h-6 w-6 text-muted-foreground" />
          <p className="text-sm font-medium text-foreground">No documents attached</p>
          <p className="mt-1 text-xs text-muted-foreground">
            Upload a PDF, image, DOCX, or XLSX file (up to 20 MB) or link an existing organization
            document.
          </p>
        </div>
      ) : (
        <div className="divide-y divide-border rounded-lg border border-border bg-card shadow-card">
          {docs.map((doc) => (
            <div
              key={doc.id}
              data-testid={`material-doc-row-${doc.file_name}`}
              className="flex flex-col justify-between gap-3 px-4 py-3 sm:flex-row sm:items-center"
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <FileText className="h-4 w-4 shrink-0 text-primary" />
                  <span className="truncate text-sm font-medium text-foreground">
                    {doc.file_name}
                  </span>
                  <span className="rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                    {doc.document_type}
                  </span>
                </div>
                <div className="mt-0.5 text-xs text-muted-foreground">
                  {formatFileSize(doc.file_size_bytes)} · {formatDateTime(doc.created_at)}
                  {doc.caption ? ` · ${doc.caption}` : ''}
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-1.5">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => void handlePreview(doc)}
                  leftIcon={<Eye className="h-3.5 w-3.5" />}
                  data-testid={`preview-doc-${doc.file_name}`}
                >
                  Preview
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => void handleDownload(doc)}
                  leftIcon={<Download className="h-3.5 w-3.5" />}
                  data-testid={`download-doc-${doc.file_name}`}
                >
                  Download
                </Button>
                {canManage && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setDetachTarget(doc)}
                    aria-label={`Detach ${doc.file_name}`}
                    data-testid={`detach-doc-${doc.file_name}`}
                  >
                    <Trash2 className="h-3.5 w-3.5 text-destructive" />
                  </Button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Upload Document Modal */}
      <Modal
        isOpen={uploadModalOpen}
        onClose={() => setUploadModalOpen(false)}
        className="max-w-md"
        data-testid="upload-material-doc-modal"
      >
        <div className="flex items-center justify-between border-b border-border pb-3">
          <h3 className="font-display text-base font-bold text-foreground">Upload Document</h3>
          <Button type="button" variant="ghost" size="sm" onClick={() => setUploadModalOpen(false)}>
            <X className="h-4 w-4" />
          </Button>
        </div>

        {uploadError && <Alert type="error">{uploadError}</Alert>}

        <div className="space-y-3">
          <div className="space-y-1">
            <label htmlFor="mat-doc-type" className="block text-xs font-medium text-foreground">
              Document Type
            </label>
            <select
              id="mat-doc-type"
              value={docType}
              onChange={(e) => setDocType(e.target.value)}
              className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground"
            >
              <option value="DATASHEET">Datasheet</option>
              <option value="MANUAL">Manual</option>
              <option value="DRAWING">Drawing</option>
              <option value="MSDS">Safety Data Sheet (MSDS)</option>
              <option value="CERTIFICATE">Certificate</option>
              <option value="DOCUMENT">General Document</option>
            </select>
          </div>

          <div className="space-y-1">
            <label htmlFor="mat-doc-caption" className="block text-xs font-medium text-foreground">
              Caption (optional)
            </label>
            <input
              id="mat-doc-caption"
              type="text"
              maxLength={500}
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
              placeholder="e.g. OEM Technical Specification Rev 2"
              className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground"
            />
          </div>

          <div className="space-y-1">
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,.png,.jpg,.jpeg,.docx,.xlsx"
              onChange={(e) => setSelectedFile(e.target.files?.[0] ?? null)}
              data-testid="material-doc-file-input"
              className="block w-full text-xs text-muted-foreground file:mr-3 file:rounded-md file:border file:border-border file:bg-muted file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-foreground"
            />
            <p className="text-[11px] text-muted-foreground">
              Allowed: PDF, PNG, JPG, DOCX, XLSX (max 20 MB).
            </p>
          </div>

          <div className="flex justify-end gap-2 border-t border-border pt-3">
            <Button type="button" variant="outline" size="sm" onClick={() => setUploadModalOpen(false)}>
              Cancel
            </Button>
            <Button
              type="button"
              variant="primary"
              size="sm"
              disabled={!selectedFile}
              isLoading={uploadMutation.isPending}
              onClick={() => void handleUploadSubmit()}
              data-testid="confirm-upload-doc-btn"
            >
              Upload &amp; Attach
            </Button>
          </div>
        </div>
      </Modal>

      {/* Attach Existing Org File Modal */}
      <Modal
        isOpen={existingModalOpen}
        onClose={() => setExistingModalOpen(false)}
        className="max-w-lg"
        data-testid="attach-existing-doc-modal"
      >
        <div className="flex items-center justify-between border-b border-border pb-3">
          <h3 className="font-display text-base font-bold text-foreground">
            Attach Existing Organization File
          </h3>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setExistingModalOpen(false)}
          >
            <X className="h-4 w-4" />
          </Button>
        </div>

        <input
          type="text"
          value={existingSearch}
          onChange={(e) => setExistingSearch(e.target.value)}
          placeholder="Search organization files by name..."
          className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground"
        />

        <div className="max-h-64 divide-y divide-border overflow-y-auto rounded-md border border-border">
          {availableFilesQuery.isLoading ? (
            <div className="p-4 text-center text-xs text-muted-foreground">Loading files...</div>
          ) : (availableFilesQuery.data ?? []).length === 0 ? (
            <div className="p-4 text-center text-xs text-muted-foreground">
              No existing organization files found.
            </div>
          ) : (
            (availableFilesQuery.data ?? []).map((f) => {
              const alreadyAttached = docs.some((d) => d.file_object_id === f.id);
              return (
                <div key={f.id} className="flex items-center justify-between px-3 py-2 text-xs">
                  <div className="min-w-0 flex-1 pr-2">
                    <div className="truncate font-medium text-foreground">{f.file_name}</div>
                    <div className="text-[11px] text-muted-foreground">
                      {formatFileSize(f.file_size_bytes)} · {formatDateTime(f.created_at)}
                    </div>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={alreadyAttached || attachExistingMutation.isPending}
                    onClick={() => void handleAttachExisting(f.id)}
                  >
                    {alreadyAttached ? 'Attached' : 'Attach'}
                  </Button>
                </div>
              );
            })
          )}
        </div>
      </Modal>

      {/* Protected Preview Modal */}
      <Modal
        isOpen={previewDoc !== null}
        onClose={() => {
          if (previewDoc) URL.revokeObjectURL(previewDoc.blobUrl);
          setPreviewDoc(null);
        }}
        className="max-w-3xl"
        data-testid="material-doc-preview-modal"
      >
        <div className="flex items-center justify-between border-b border-border pb-3">
          <h3 className="truncate font-display text-sm font-bold text-foreground">
            {previewDoc?.fileName}
          </h3>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              if (previewDoc) URL.revokeObjectURL(previewDoc.blobUrl);
              setPreviewDoc(null);
            }}
          >
            <X className="h-4 w-4" />
          </Button>
        </div>
        {previewDoc &&
          (previewDoc.contentType.startsWith('image/') ? (
            <img
              src={previewDoc.blobUrl}
              alt={previewDoc.fileName}
              className="max-h-[65vh] w-full rounded object-contain"
            />
          ) : previewDoc.contentType === 'application/pdf' ? (
            <iframe
              src={previewDoc.blobUrl}
              title={previewDoc.fileName}
              className="h-[65vh] w-full rounded border border-border"
            />
          ) : (
            <div className="p-6 text-center text-xs text-muted-foreground">
              Inline preview is available for PDF and image files. Use Download to open this file.
            </div>
          ))}
      </Modal>

      <ConfirmDialog
        isOpen={detachTarget !== null}
        onClose={() => setDetachTarget(null)}
        onConfirm={handleConfirmDetach}
        variant="warning"
        title={`Detach "${detachTarget?.file_name ?? ''}"?`}
        description="This removes the document link from this material. Shared files still referenced by other Materials, Assets, or Locations will NOT be deleted."
        confirmText="Detach Document"
        isLoading={detachMutation.isPending}
        data-testid="confirm-detach-doc-dialog"
      />
    </div>
  );
};

// =============================================================================
// 3. Audit History Tab
// =============================================================================

export interface MaterialHistoryTabProps {
  materialId: string;
}

export const MaterialHistoryTab: React.FC<MaterialHistoryTabProps> = ({ materialId }) => {
  const [page, setPage] = useState(1);
  const pageSize = 25;
  const historyQuery = useMaterialHistoryQuery(materialId, page, pageSize);

  const items = historyQuery.data?.items ?? [];
  const total = historyQuery.data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div className="space-y-4" data-testid="material-tab-history">
      {historyQuery.isError && (
        <Alert type="error">{extractInventoryApiError(historyQuery.error)}</Alert>
      )}

      {historyQuery.isLoading ? (
        <div className="h-24 animate-pulse rounded-lg border border-border bg-card" />
      ) : items.length === 0 ? (
        <div className="rounded-lg border border-dashed border-border bg-card p-8 text-center">
          <History className="mx-auto mb-2 h-6 w-6 text-muted-foreground" />
          <p className="text-sm font-medium text-foreground">No audit history entries yet</p>
          <p className="mt-1 text-xs text-muted-foreground">
            Relationship changes and document actions recorded for this material appear here.
          </p>
        </div>
      ) : (
        <>
          <div className="divide-y divide-border rounded-lg border border-border bg-card shadow-card">
            {items.map((entry) => (
              <div key={entry.id} className="flex items-start justify-between gap-4 px-4 py-3 text-xs">
                <div className="space-y-0.5">
                  <div className="font-mono font-semibold text-foreground">{entry.event_code}</div>
                  <div className="text-muted-foreground">
                    Actor: {entry.actor_name ?? entry.actor_user_id ?? 'System'}
                  </div>
                </div>
                <div className="shrink-0 font-mono tabular-nums text-muted-foreground">
                  {formatDateTime(entry.occurred_at)}
                </div>
              </div>
            ))}
          </div>

          {totalPages > 1 && (
            <div className="flex items-center justify-end gap-1.5 text-xs">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={page <= 1}
                onClick={() => setPage((p) => p - 1)}
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </Button>
              <span className="px-2 font-mono tabular-nums">
                Page {page} / {totalPages}
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => p + 1)}
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </Button>
            </div>
          )}
        </>
      )}
    </div>
  );
};
