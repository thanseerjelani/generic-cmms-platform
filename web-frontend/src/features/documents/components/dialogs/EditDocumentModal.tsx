/**
 * EditDocumentModal — Update metadata, related assets, assigned team member, and tags
 * for an existing document.
 */

import React, { useEffect, useMemo, useState } from 'react';
import { Building2, Check, ChevronDown, Search, Truck, Users, X } from 'lucide-react';

import { Alert } from '@/components/feedback/Alert';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { useUpdateDocumentMutation } from '@/features/documents/hooks/useDocumentMutations';
import {
  useDocumentAssetOptionsQuery,
  useDocumentUserOptionsQuery,
  useDocumentVendorOptionsQuery,
} from '@/features/documents/hooks/useDocumentPickerOptions';
import type { DocumentItem } from '@/features/documents/types/document.types';
import {
  MAX_DESCRIPTION_LENGTH,
  extractApiErrorMessage,
  parseCommaSeparatedTags,
} from '@/features/documents/utils/document.utils';
import { toast } from '@/store/toast.store';

export interface EditDocumentModalProps {
  document: DocumentItem | null;
  onClose: () => void;
}

export const EditDocumentModal: React.FC<EditDocumentModalProps> = ({ document, onClose }) => {
  const isOpen = document !== null;
  const updateMutation = useUpdateDocumentMutation();
  const assetsQuery = useDocumentAssetOptionsQuery(isOpen);
  const usersQuery = useDocumentUserOptionsQuery(isOpen);
  const vendorsQuery = useDocumentVendorOptionsQuery(isOpen);

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [selectedAssetIds, setSelectedAssetIds] = useState<string[]>([]);
  const [assignedUserId, setAssignedUserId] = useState<string | null>(null);
  const [vendorId, setVendorId] = useState<string | null>(null);
  const [tagsInput, setTagsInput] = useState('');
  const [error, setError] = useState<string | null>(null);

  const [assetPickerOpen, setAssetPickerOpen] = useState(false);
  const [assetSearch, setAssetSearch] = useState('');
  const [memberPickerOpen, setMemberPickerOpen] = useState(false);
  const [memberSearch, setMemberSearch] = useState('');
  const [vendorPickerOpen, setVendorPickerOpen] = useState(false);
  const [vendorSearch, setVendorSearch] = useState('');

  useEffect(() => {
    if (document) {
      setTitle(document.title);
      setDescription(document.description ?? '');
      setSelectedAssetIds(document.related_assets.map((a) => a.id));
      setAssignedUserId(document.assigned_user_id);
      setVendorId(document.vendor_id);
      setTagsInput((document.tags ?? []).join(', '));
      setError(null);
      setAssetPickerOpen(false);
      setMemberPickerOpen(false);
      setVendorPickerOpen(false);
      setAssetSearch('');
      setMemberSearch('');
      setVendorSearch('');
    }
  }, [document]);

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

  const selectedAssets = useMemo(() => {
    const map = new Map<string, { id: string; name: string }>();
    for (const a of document?.related_assets ?? []) {
      map.set(a.id, { id: a.id, name: a.name });
    }
    for (const a of assets) {
      map.set(a.id, { id: a.id, name: a.name });
    }
    return selectedAssetIds
      .map((id) => map.get(id))
      .filter((item): item is { id: string; name: string } => Boolean(item));
  }, [assets, document, selectedAssetIds]);

  const selectedMemberName = useMemo(() => {
    if (!assignedUserId) return null;
    const found = users.find((u) => u.id === assignedUserId);
    if (found) return found.display_name;
    if (document?.assigned_user_id === assignedUserId) {
      return document.assigned_user_name ?? 'Assigned Member';
    }
    return null;
  }, [assignedUserId, document, users]);

  const filteredVendors = useMemo(() => {
    const q = vendorSearch.trim().toLowerCase();
    if (!q) return vendors;
    return vendors.filter(
      (v) =>
        v.name.toLowerCase().includes(q) || v.vendor_code.toLowerCase().includes(q)
    );
  }, [vendors, vendorSearch]);

  const selectedVendorName = useMemo(() => {
    if (!vendorId) return null;
    const found = vendors.find((v) => v.id === vendorId);
    if (found) return found.name;
    if (document?.vendor_id === vendorId) return 'Related vendor';
    return null;
  }, [vendorId, document, vendors]);

  const toggleAsset = (assetId: string) => {
    setSelectedAssetIds((prev) =>
      prev.includes(assetId) ? prev.filter((id) => id !== assetId) : [...prev, assetId]
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!document || !title.trim()) return;

    setError(null);
    try {
      await updateMutation.mutateAsync({
        documentId: document.id,
        payload: {
          title: title.trim(),
          description: description.trim(),
          tags: parseCommaSeparatedTags(tagsInput),
          related_asset_ids: selectedAssetIds,
          assigned_user_id: assignedUserId,
          clear_assigned_user: assignedUserId === null,
          vendor_id: vendorId,
        },
      });
      toast.success('Document updated successfully.');
      onClose();
    } catch (err) {
      setError(extractApiErrorMessage(err, 'Failed to update document.'));
    }
  };

  const handleSafeClose = () => {
    if (updateMutation.isPending) return;
    onClose();
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={handleSafeClose}
      className="max-w-2xl !p-0 !space-y-0 overflow-hidden"
      data-testid="edit-document-modal"
    >
      <form onSubmit={handleSubmit} className="flex max-h-[85vh] flex-col">
        <div className="flex items-center justify-between border-b border-border px-6 py-4">
          <h2 className="text-base font-semibold text-foreground">Edit Document</h2>
          <button
            type="button"
            onClick={handleSafeClose}
            aria-label="Close edit dialog"
            className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto px-6 py-5">
          {error && (
            <Alert type="error" title="Update failed">
              {error}
            </Alert>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label htmlFor="edit-doc-name" className="block text-xs font-medium text-foreground">
                Document Name <span className="text-destructive">*</span>
              </label>
              <input
                id="edit-doc-name"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                required
                maxLength={255}
                className="h-10 w-full rounded-md border border-border bg-card px-3 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="edit-doc-type" className="block text-xs font-medium text-foreground">
                Document Type
              </label>
              <input
                id="edit-doc-type"
                type="text"
                readOnly
                value={document?.document_type ?? ''}
                className="h-10 w-full rounded-md border border-border bg-muted/40 px-3 font-mono text-xs text-muted-foreground"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="edit-doc-description"
              className="block text-xs font-medium text-foreground"
            >
              Description
            </label>
            <textarea
              id="edit-doc-description"
              value={description}
              onChange={(e) => setDescription(e.target.value.slice(0, MAX_DESCRIPTION_LENGTH))}
              maxLength={MAX_DESCRIPTION_LENGTH}
              rows={3}
              className="w-full rounded-md border border-border bg-card px-3 py-2 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
            <div className="text-right font-mono text-[11px] tabular-nums text-muted-foreground">
              {description.length}/{MAX_DESCRIPTION_LENGTH}
            </div>
          </div>

          {/* Related Assets */}
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-foreground">Related Assets</label>
            <button
              type="button"
              onClick={() => {
                setAssetPickerOpen((prev) => !prev);
                setMemberPickerOpen(false);
              }}
              className="flex min-h-[40px] w-full items-center justify-between gap-2 rounded-md border border-border bg-card px-3 py-2 text-left text-xs text-foreground hover:bg-muted/30"
            >
              <span className="flex min-w-0 items-center gap-2">
                <Building2 className="h-4 w-4 shrink-0 text-muted-foreground" />
                {selectedAssets.length === 0 ? (
                  <span className="text-muted-foreground">Select assets (optional)</span>
                ) : (
                  <span className="truncate font-medium">
                    {selectedAssets.map((a) => a.name).join(', ')}
                  </span>
                )}
              </span>
              <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" />
            </button>

            {assetPickerOpen && (
              <div className="rounded-lg border border-border bg-popover p-2 shadow-card-elevated space-y-2">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                  <input
                    type="text"
                    value={assetSearch}
                    onChange={(e) => setAssetSearch(e.target.value)}
                    placeholder="Search assets..."
                    className="h-8 w-full rounded-md border border-border bg-background pl-8 pr-3 text-xs text-foreground"
                  />
                </div>
                <div className="max-h-36 space-y-0.5 overflow-y-auto">
                  {filteredAssets.map((asset) => {
                    const checked = selectedAssetIds.includes(asset.id);
                    return (
                      <button
                        key={asset.id}
                        type="button"
                        onClick={() => toggleAsset(asset.id)}
                        className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs hover:bg-muted"
                      >
                        <span
                          className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                            checked
                              ? 'border-primary bg-primary text-primary-foreground'
                              : 'border-input bg-background'
                          }`}
                        >
                          {checked && <Check className="h-3 w-3" />}
                        </span>
                        <span className="truncate font-medium">{asset.name}</span>
                        <span className="ml-auto font-mono text-[10px] text-muted-foreground">
                          {asset.asset_code}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Assigned Team Member */}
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
                }}
                className="flex min-h-[40px] flex-1 items-center justify-between gap-2 rounded-md border border-border bg-card px-3 py-2 text-left text-xs text-foreground hover:bg-muted/30"
              >
                <span className="flex min-w-0 items-center gap-2">
                  <Users className="h-4 w-4 shrink-0 text-muted-foreground" />
                  {selectedMemberName ? (
                    <span className="truncate font-medium">{selectedMemberName}</span>
                  ) : (
                    <span className="text-muted-foreground">Select team member (optional)</span>
                  )}
                </span>
                <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" />
              </button>
              {assignedUserId && (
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
              <div className="rounded-lg border border-border bg-popover p-2 shadow-card-elevated space-y-2">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                  <input
                    type="text"
                    value={memberSearch}
                    onChange={(e) => setMemberSearch(e.target.value)}
                    placeholder="Search team members..."
                    className="h-8 w-full rounded-md border border-border bg-background pl-8 pr-3 text-xs text-foreground"
                  />
                </div>
                <div className="max-h-36 space-y-0.5 overflow-y-auto">
                  {filteredUsers.map((member) => {
                    const selected = assignedUserId === member.id;
                    return (
                      <button
                        key={member.id}
                        type="button"
                        onClick={() => {
                          setAssignedUserId(selected ? null : member.id);
                          setMemberPickerOpen(false);
                        }}
                        className={`flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left text-xs ${
                          selected ? 'bg-primary/10 text-primary' : 'hover:bg-muted'
                        }`}
                      >
                        <span className="truncate font-medium">{member.display_name}</span>
                        {selected && <Check className="h-3.5 w-3.5" />}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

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
                data-testid="edit-related-vendor-trigger"
                className="flex min-h-[40px] flex-1 items-center justify-between gap-2 rounded-md border border-border bg-card px-3 py-2 text-left text-xs text-foreground hover:bg-muted/30"
              >
                <span className="flex min-w-0 items-center gap-2">
                  <Truck className="h-4 w-4 shrink-0 text-muted-foreground" />
                  {selectedVendorName ? (
                    <span className="truncate font-medium">{selectedVendorName}</span>
                  ) : (
                    <span className="text-muted-foreground">Select vendor (optional)</span>
                  )}
                </span>
                <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" />
              </button>
              {vendorId && (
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
                data-testid="edit-related-vendor-dropdown"
                className="rounded-lg border border-border bg-popover p-2 shadow-card-elevated space-y-2"
              >
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                  <input
                    type="text"
                    value={vendorSearch}
                    onChange={(e) => setVendorSearch(e.target.value)}
                    placeholder="Search vendors..."
                    className="h-8 w-full rounded-md border border-border bg-background pl-8 pr-3 text-xs text-foreground"
                  />
                </div>
                <div className="max-h-36 space-y-0.5 overflow-y-auto">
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
                          className={`flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left text-xs ${
                            selected ? 'bg-primary/10 text-primary' : 'hover:bg-muted'
                          }`}
                        >
                          <span className="truncate font-medium">{vendor.name}</span>
                          {selected && <Check className="h-3.5 w-3.5" />}
                        </button>
                      );
                    })
                  )}
                </div>
              </div>
            )}
          </div>

          <div className="space-y-1.5">
            <label htmlFor="edit-doc-tags" className="block text-xs font-medium text-foreground">
              Tags/Metadata
            </label>
            <input
              id="edit-doc-tags"
              type="text"
              value={tagsInput}
              onChange={(e) => setTagsInput(e.target.value)}
              placeholder="Enter tags separated by commas"
              className="h-10 w-full rounded-md border border-border bg-card px-3 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-border bg-card px-6 py-4">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleSafeClose}
            disabled={updateMutation.isPending}
          >
            Cancel
          </Button>
          <Button
            type="submit"
            variant="primary"
            size="sm"
            disabled={!title.trim() || updateMutation.isPending}
            isLoading={updateMutation.isPending}
          >
            Save Changes
          </Button>
        </div>
      </form>
    </Modal>
  );
};
