/**
 * Search bar and Type filter for the Documents module.
 */

import React from 'react';
import { Search, X } from 'lucide-react';

import { DOCUMENT_TYPE_FILTER_OPTIONS } from '@/features/documents/utils/document.utils';

export interface DocumentToolbarProps {
  search: string;
  onSearchChange: (value: string) => void;
  documentType: string;
  onDocumentTypeChange: (value: string) => void;
}

export const DocumentToolbar: React.FC<DocumentToolbarProps> = ({
  search,
  onSearchChange,
  documentType,
  onDocumentTypeChange,
}) => {
  return (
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

      {/* Type Filter */}
      <div className="flex items-center gap-2 shrink-0">
        <select
          value={documentType}
          onChange={(e) => onDocumentTypeChange(e.target.value)}
          aria-label="Filter by type"
          data-testid="documents-quick-filter-type"
          className="h-10 rounded-lg border border-border bg-card px-3 text-xs text-foreground shadow-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <option value="">All Types</option>
          {DOCUMENT_TYPE_FILTER_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
};
