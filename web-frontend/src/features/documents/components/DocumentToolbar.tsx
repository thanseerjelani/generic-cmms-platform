/**
 * Search bar, Filters toggle + collapsible filter panel, and List/Grid view switcher
 * for the Documents module.
 */

import React from 'react';
import { Filter, LayoutGrid, List, Search, X } from 'lucide-react';

import { Button } from '@/components/ui/Button';
import type {
  AssetPickerOption,
  UserPickerOption,
} from '@/features/documents/hooks/useDocumentPickerOptions';
import type {
  DocumentScope,
  DocumentViewMode,
} from '@/features/documents/types/document.types';
import { DOCUMENT_TYPE_OPTIONS } from '@/features/documents/utils/document.utils';

export interface DocumentToolbarProps {
  search: string;
  onSearchChange: (value: string) => void;
  filtersOpen: boolean;
  onToggleFilters: () => void;
  viewMode: DocumentViewMode;
  onViewModeChange: (mode: DocumentViewMode) => void;
  documentType: string;
  onDocumentTypeChange: (value: string) => void;
  assetId: string;
  onAssetIdChange: (value: string) => void;
  assignedUserId: string;
  onAssignedUserIdChange: (value: string) => void;
  scope: DocumentScope | undefined;
  onScopeChange: (value: DocumentScope | undefined) => void;
  onClearFilters: () => void;
  activeFilterCount: number;
  assets: AssetPickerOption[];
  users: UserPickerOption[];
}

export const DocumentToolbar: React.FC<DocumentToolbarProps> = ({
  search,
  onSearchChange,
  filtersOpen,
  onToggleFilters,
  viewMode,
  onViewModeChange,
  documentType,
  onDocumentTypeChange,
  assetId,
  onAssetIdChange,
  assignedUserId,
  onAssignedUserIdChange,
  scope,
  onScopeChange,
  onClearFilters,
  activeFilterCount,
  assets,
  users,
}) => {
  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
        {/* Search Input */}
        <div className="relative flex-1">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <input
            type="text"
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Search documents..."
            aria-label="Search documents"
            data-testid="documents-search-input"
            className="h-10 w-full rounded-lg border border-border bg-card pl-9 pr-9 text-xs text-foreground placeholder:text-muted-foreground shadow-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
          {search && (
            <button
              type="button"
              onClick={() => onSearchChange('')}
              aria-label="Clear search"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        {/* Filters + View Switcher */}
        <div className="flex items-center gap-2 shrink-0">
          <Button
            type="button"
            variant={filtersOpen || activeFilterCount > 0 ? 'secondary' : 'outline'}
            size="md"
            onClick={onToggleFilters}
            leftIcon={<Filter className="h-3.5 w-3.5" />}
            aria-expanded={filtersOpen}
            data-testid="documents-filters-toggle-btn"
          >
            <span>Filters</span>
            {activeFilterCount > 0 && (
              <span className="ml-1 inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-primary px-1 font-mono text-[10px] font-semibold text-primary-foreground">
                {activeFilterCount}
              </span>
            )}
          </Button>

          <div
            role="group"
            aria-label="Document view mode"
            className="inline-flex h-10 items-center rounded-lg border border-border bg-card p-1 shadow-card"
          >
            <button
              type="button"
              onClick={() => onViewModeChange('list')}
              aria-label="List view"
              aria-pressed={viewMode === 'list'}
              data-testid="documents-view-list-btn"
              className={`flex h-8 w-8 items-center justify-center rounded-md transition-colors ${
                viewMode === 'list'
                  ? 'bg-primary text-primary-foreground shadow-xs'
                  : 'text-muted-foreground hover:bg-muted hover:text-foreground'
              }`}
            >
              <List className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => onViewModeChange('grid')}
              aria-label="Grid view"
              aria-pressed={viewMode === 'grid'}
              data-testid="documents-view-grid-btn"
              className={`flex h-8 w-8 items-center justify-center rounded-md transition-colors ${
                viewMode === 'grid'
                  ? 'bg-primary text-primary-foreground shadow-xs'
                  : 'text-muted-foreground hover:bg-muted hover:text-foreground'
              }`}
            >
              <LayoutGrid className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Collapsible Filter Panel */}
      {filtersOpen && (
        <div
          data-testid="documents-filter-panel"
          className="animate-fade-in-fast rounded-lg border border-border bg-card p-4 shadow-card"
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="space-y-1">
              <label
                htmlFor="doc-filter-type"
                className="block text-[11px] font-medium text-muted-foreground"
              >
                Document Type
              </label>
              <select
                id="doc-filter-type"
                value={documentType}
                onChange={(e) => onDocumentTypeChange(e.target.value)}
                className="h-9 w-full rounded-md border border-border bg-background px-2.5 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <option value="">All Types</option>
                {DOCUMENT_TYPE_OPTIONS.map((type) => (
                  <option key={type} value={type}>
                    {type}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label
                htmlFor="doc-filter-scope"
                className="block text-[11px] font-medium text-muted-foreground"
              >
                Scope
              </label>
              <select
                id="doc-filter-scope"
                value={scope ?? ''}
                onChange={(e) =>
                  onScopeChange(
                    e.target.value ? (e.target.value as DocumentScope) : undefined
                  )
                }
                className="h-9 w-full rounded-md border border-border bg-background px-2.5 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <option value="">All Documents</option>
                <option value="asset">Asset Specific</option>
                <option value="team">Team Specific</option>
                <option value="vendor">Vendor Specific</option>
              </select>
            </div>

            <div className="space-y-1">
              <label
                htmlFor="doc-filter-asset"
                className="block text-[11px] font-medium text-muted-foreground"
              >
                Related Asset
              </label>
              <select
                id="doc-filter-asset"
                value={assetId}
                onChange={(e) => onAssetIdChange(e.target.value)}
                className="h-9 w-full rounded-md border border-border bg-background px-2.5 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <option value="">All Assets</option>
                {assets.map((asset) => (
                  <option key={asset.id} value={asset.id}>
                    {asset.name} ({asset.asset_code})
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label
                htmlFor="doc-filter-member"
                className="block text-[11px] font-medium text-muted-foreground"
              >
                Assigned Team Member
              </label>
              <select
                id="doc-filter-member"
                value={assignedUserId}
                onChange={(e) => onAssignedUserIdChange(e.target.value)}
                className="h-9 w-full rounded-md border border-border bg-background px-2.5 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <option value="">All Team Members</option>
                {users.map((user) => (
                  <option key={user.id} value={user.id}>
                    {user.display_name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {activeFilterCount > 0 && (
            <div className="mt-3 flex justify-end border-t border-border pt-3">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={onClearFilters}
                leftIcon={<X className="h-3.5 w-3.5" />}
              >
                Clear Filters
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
