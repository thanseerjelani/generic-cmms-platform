/**
 * Searchable Parent Asset Picker Modal.
 * Queries backend GET /api/v1/assets with pagination (never loads full asset table into memory),
 * permits any Asset Level, and disables self / descendant candidates to prevent hierarchy cycles.
 */

import React, { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, GitBranch, Search, X, XCircle } from 'lucide-react';
import { Alert } from '@/components/feedback/Alert';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { AssetLevelBadge, AssetStatusBadge } from '@/features/assets/components/AssetStatusBadge';
import { useAssetsQuery } from '@/features/assets/hooks/useAssets';
import { extractApiErrorMessage } from '@/features/assets/utils/asset-view.utils';
import type { AssetParentSummary } from '@/features/assets/types/asset.types';

export interface ParentAssetPickerModalProps {
  isOpen: boolean;
  onClose: () => void;
  selectedParent: AssetParentSummary | null;
  onSelect: (parent: AssetParentSummary | null) => void;
  disallowedAssetIds?: Set<string>;
}

export const ParentAssetPickerModal: React.FC<ParentAssetPickerModalProps> = ({
  isOpen,
  onClose,
  selectedParent,
  onSelect,
  disallowedAssetIds,
}) => {
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [page, setPage] = useState(1);

  useEffect(() => {
    const timer = setTimeout(() => {
      const trimmed = searchInput.trim();
      setDebouncedSearch((prev) => {
        if (prev !== trimmed) setPage(1);
        return trimmed;
      });
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    if (!isOpen) {
      setSearchInput('');
      setDebouncedSearch('');
      setPage(1);
    }
  }, [isOpen]);

  const assetsQuery = useAssetsQuery({
    enabled: isOpen,
    params: {
      search: debouncedSearch || undefined,
      is_archived: false,
      include_archived: false,
      sort_by: 'name',
      sort_desc: false,
      page,
      page_size: 25,
    },
  });

  const items = assetsQuery.data?.items ?? [];
  const totalPages = Math.max(1, assetsQuery.data?.total_pages ?? 1);
  const total = assetsQuery.data?.total ?? 0;

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      className="max-w-2xl"
      data-testid="parent-asset-picker-modal"
    >
      <div className="flex items-center justify-between border-b border-border pb-3">
        <div className="flex items-center gap-2">
          <GitBranch className="h-4 w-4 text-primary" aria-hidden="true" />
          <h3 className="font-display text-base font-bold text-foreground">Select Parent Asset</h3>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close parent asset selector"
          className="rounded-md p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Search bar */}
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
        <input
          type="text"
          value={searchInput}
          onChange={(e) => setSearchInput(e.target.value)}
          placeholder="Search parent assets by name, code, or model..."
          data-testid="parent-picker-search-input"
          className="h-9 w-full rounded-md border border-input bg-background pl-9 pr-8 text-xs text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />
        {searchInput && (
          <button
            type="button"
            onClick={() => {
              setSearchInput('');
              setDebouncedSearch('');
              setPage(1);
            }}
            aria-label="Clear parent asset search"
            className="absolute right-2.5 top-2 rounded p-0.5 text-muted-foreground hover:text-foreground"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      {/* Standalone / Clear Option */}
      <button
        type="button"
        onClick={() => {
          onSelect(null);
          onClose();
        }}
        data-testid="parent-picker-none-option"
        className={`flex w-full items-center justify-between rounded-md border px-3 py-2 text-left text-xs transition-colors ${
          selectedParent === null
            ? 'border-primary bg-primary/5 font-medium text-primary'
            : 'border-border bg-card text-foreground hover:bg-muted/40'
        }`}
      >
        <span className="inline-flex items-center gap-2">
          <XCircle className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
          <span>No Parent (Standalone Root Asset)</span>
        </span>
        {selectedParent === null && (
          <span className="rounded bg-primary/15 px-1.5 py-0.5 font-mono text-[10px] text-primary">
            Selected
          </span>
        )}
      </button>

      {/* Asset Candidates */}
      <div className="h-[320px] overflow-y-auto rounded-lg border border-border bg-card">
        {assetsQuery.isError ? (
          <div className="p-4">
            <Alert type="error" title="Unable to search assets">
              {extractApiErrorMessage(assetsQuery.error)}
            </Alert>
          </div>
        ) : assetsQuery.isLoading ? (
          <div className="space-y-2 p-3">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="h-10 w-full animate-pulse rounded bg-muted/70" />
            ))}
          </div>
        ) : items.length === 0 ? (
          <div className="p-8 text-center text-xs text-muted-foreground">
            No accessible assets matched your search.
          </div>
        ) : (
          <ul className="divide-y divide-border" data-testid="parent-picker-list">
            {items.map((candidate) => {
              const isDisallowed = disallowedAssetIds?.has(candidate.id) ?? false;
              const isSelected = selectedParent?.id === candidate.id;
              return (
                <li key={candidate.id}>
                  <button
                    type="button"
                    disabled={isDisallowed}
                    onClick={() => {
                      onSelect({
                        id: candidate.id,
                        asset_code: candidate.asset_code,
                        name: candidate.name,
                        asset_level: candidate.asset_level,
                      });
                      onClose();
                    }}
                    data-testid={`parent-candidate-${candidate.id}`}
                    title={
                      isDisallowed
                        ? 'Cannot select this asset or its descendants as parent'
                        : undefined
                    }
                    className={`flex w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left text-xs transition-colors ${
                      isDisallowed
                        ? 'cursor-not-allowed bg-muted/30 opacity-50'
                        : isSelected
                          ? 'bg-primary/5 text-primary'
                          : 'hover:bg-muted/40'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="truncate font-semibold text-foreground">
                          {candidate.name}
                        </span>
                        <span className="shrink-0 font-mono text-[11px] tabular-nums text-muted-foreground">
                          {candidate.asset_code}
                        </span>
                      </div>
                      {candidate.location && (
                        <div className="mt-0.5 truncate text-[11px] text-muted-foreground">
                          {candidate.location.name} ({candidate.location.location_code})
                        </div>
                      )}
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                      <AssetLevelBadge level={candidate.asset_level} />
                      <AssetStatusBadge status={candidate.status} />
                      {isDisallowed && (
                        <span className="rounded bg-destructive/10 px-1.5 py-0.5 font-mono text-[10px] text-destructive">
                          Self / Descendant
                        </span>
                      )}
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {/* Pagination + Footer */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3 text-xs">
        <span className="font-mono tabular-nums text-muted-foreground">
          {total.toLocaleString()} accessible assets · Page {page} of {totalPages}
        </span>

        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={page <= 1 || assetsQuery.isFetching}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            leftIcon={<ChevronLeft className="h-3.5 w-3.5" />}
          >
            Prev
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={page >= totalPages || assetsQuery.isFetching}
            onClick={() => setPage((p) => p + 1)}
            rightIcon={<ChevronRight className="h-3.5 w-3.5" />}
          >
            Next
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={onClose}>
            Cancel
          </Button>
        </div>
      </div>
    </Modal>
  );
};
