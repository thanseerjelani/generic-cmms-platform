/**
 * Backend Pagination Bar for Asset Master.
 * Supports default page size 50 (with 25, 50, 100 options), result range display, and Previous/Next controls.
 */

import React from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui/Button';

export interface AssetPaginationBarProps {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  onPageChange: (nextPage: number) => void;
  onPageSizeChange: (nextSize: number) => void;
}

export const AssetPaginationBar: React.FC<AssetPaginationBarProps> = ({
  page,
  pageSize,
  total,
  totalPages,
  onPageChange,
  onPageSizeChange,
}) => {
  const safeTotalPages = Math.max(1, totalPages || Math.ceil(total / pageSize));
  const startRecord = total > 0 ? (page - 1) * pageSize + 1 : 0;
  const endRecord = total > 0 ? Math.min(page * pageSize, total) : 0;

  return (
    <div
      className="flex flex-col gap-3 rounded-lg border border-border bg-card px-4 py-3 text-xs shadow-card sm:flex-row sm:items-center sm:justify-between"
      data-testid="asset-pagination-bar"
    >
      <div className="flex flex-wrap items-center gap-3 text-muted-foreground">
        <span className="font-mono tabular-nums" data-testid="pagination-range-text">
          Showing {startRecord} to {endRecord} of {total.toLocaleString()}
        </span>

        <label className="inline-flex items-center gap-1.5">
          <span>Show:</span>
          <select
            value={pageSize}
            onChange={(e) => onPageSizeChange(Number(e.target.value))}
            aria-label="Assets per page"
            data-testid="page-size-select"
            className="h-8 rounded-md border border-input bg-background px-2 font-mono text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <option value={25}>25</option>
            <option value={50}>50</option>
            <option value={100}>100</option>
          </select>
          <span>per page</span>
        </label>
      </div>

      <div className="flex items-center gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={page <= 1}
          onClick={() => onPageChange(page - 1)}
          leftIcon={<ChevronLeft className="h-3.5 w-3.5" />}
          data-testid="pagination-prev-btn"
        >
          Previous
        </Button>

        <span
          className="px-2 font-mono text-xs tabular-nums text-foreground"
          data-testid="pagination-page-label"
        >
          Page {page} of {safeTotalPages}
        </span>

        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={page >= safeTotalPages || total === 0}
          onClick={() => onPageChange(page + 1)}
          rightIcon={<ChevronRight className="h-3.5 w-3.5" />}
          data-testid="pagination-next-btn"
        >
          Next
        </Button>
      </div>
    </div>
  );
};
