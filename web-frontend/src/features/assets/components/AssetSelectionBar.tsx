/**
 * Asset Selection Bar for page-level selection, count display, and clear control.
 */

import React, { useEffect, useRef } from 'react';
import { Archive, X } from 'lucide-react';
import { Button } from '@/components/ui/Button';

export interface AssetSelectionBarProps {
  pageItemCount: number;
  selectedOnPageCount: number;
  selectedTotalCount: number;
  onToggleSelectAllPage: () => void;
  onClearSelection: () => void;
  canArchive?: boolean;
  onArchiveSelected?: () => void;
  isArchiving?: boolean;
  disabled?: boolean;
}

export const AssetSelectionBar: React.FC<AssetSelectionBarProps> = ({
  pageItemCount,
  selectedOnPageCount,
  selectedTotalCount,
  onToggleSelectAllPage,
  onClearSelection,
  canArchive = false,
  onArchiveSelected,
  isArchiving = false,
  disabled = false,
}) => {
  const checkboxRef = useRef<HTMLInputElement>(null);
  const allSelected = pageItemCount > 0 && selectedOnPageCount === pageItemCount;
  const someSelected = selectedOnPageCount > 0 && selectedOnPageCount < pageItemCount;

  useEffect(() => {
    if (checkboxRef.current) {
      checkboxRef.current.indeterminate = someSelected;
    }
  }, [someSelected]);

  return (
    <div
      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-card px-3.5 py-2.5 shadow-card"
      data-testid="asset-selection-bar"
    >
      <div className="flex items-center gap-3">
        <label className="inline-flex cursor-pointer select-none items-center gap-2 text-xs font-medium text-foreground">
          <input
            ref={checkboxRef}
            type="checkbox"
            checked={allSelected}
            disabled={disabled || pageItemCount === 0}
            onChange={onToggleSelectAllPage}
            aria-label="Select all on this page"
            data-testid="select-all-page-checkbox"
            className="h-4 w-4 rounded border-input text-primary focus:ring-ring disabled:opacity-50"
          />
          <span>Select all on this page</span>
        </label>

        {selectedTotalCount > 0 && (
          <span
            className="inline-flex items-center rounded-md border border-primary/30 bg-primary/10 px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-primary"
            data-testid="selected-count-badge"
          >
            {selectedTotalCount} selected
          </span>
        )}
      </div>

      {selectedTotalCount > 0 && (
        <div className="flex items-center gap-2">
          {canArchive && onArchiveSelected && (
            <Button
              type="button"
              variant="destructive"
              size="sm"
              onClick={onArchiveSelected}
              disabled={disabled || isArchiving}
              isLoading={isArchiving}
              leftIcon={<Archive className="h-3.5 w-3.5" />}
              data-testid="archive-selected-btn"
            >
              Archive Selected
            </Button>
          )}
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onClearSelection}
            disabled={disabled || isArchiving}
            leftIcon={<X className="h-3.5 w-3.5" />}
            data-testid="clear-selection-btn"
          >
            Clear Selection
          </Button>
        </div>
      )}
    </div>
  );
};
