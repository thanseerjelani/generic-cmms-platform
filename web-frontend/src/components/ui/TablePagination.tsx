import React from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronLeft, ChevronRight } from 'lucide-react';

export type SortDirection = 'asc' | 'desc';

export interface SortableTableHeaderProps {
  label: string;
  active: boolean;
  direction: SortDirection;
  onSort: () => void;
  align?: 'left' | 'center' | 'right';
}

/**
 * Reusable clickable column header with ascending/descending sort indicator.
 */
export const SortableTableHeader: React.FC<SortableTableHeaderProps> = ({
  label,
  active,
  direction,
  onSort,
  align = 'left',
}) => {
  const justifyClass =
    align === 'right'
      ? 'justify-end'
      : align === 'center'
        ? 'justify-center'
        : 'justify-start';

  return (
    <button
      type="button"
      onClick={onSort}
      className={`inline-flex w-full items-center gap-1 text-left ${justifyClass} font-semibold transition-colors hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
        active ? 'text-foreground' : ''
      }`}
    >
      <span>{label}</span>
      {!active ? (
        <ArrowUpDown className="h-3 w-3 opacity-50 shrink-0" aria-hidden="true" />
      ) : direction === 'desc' ? (
        <ArrowDown className="h-3 w-3 text-primary shrink-0" aria-hidden="true" />
      ) : (
        <ArrowUp className="h-3 w-3 text-primary shrink-0" aria-hidden="true" />
      )}
    </button>
  );
};

/**
 * Pure helper to sort table rows by a selected field getter.
 */
export function sortTableItems<T>(
  items: T[],
  sortField: string | null,
  direction: SortDirection,
  getters: Record<string, (item: T) => string | number | boolean | null | undefined>,
): T[] {
  if (!sortField || !getters[sortField]) return items;
  const getter = getters[sortField];
  const factor = direction === 'asc' ? 1 : -1;

  return [...items].sort((a, b) => {
    const valA = getter(a);
    const valB = getter(b);

    if (valA == null && valB == null) return 0;
    if (valA == null) return 1;
    if (valB == null) return -1;

    if (typeof valA === 'number' && typeof valB === 'number') {
      return (valA - valB) * factor;
    }
    if (typeof valA === 'boolean' && typeof valB === 'boolean') {
      return (Number(valA) - Number(valB)) * factor;
    }

    return String(valA).localeCompare(String(valB), undefined, { numeric: true, sensitivity: 'base' }) * factor;
  });
}

export interface TablePaginationProps {
  page: number;
  pageSize: number;
  total: number;
  totalPages?: number;
  onPageChange: (nextPage: number) => void;
  onPageSizeChange?: (nextSize: number) => void;
  pageSizeOptions?: number[];
  disabled?: boolean;
  selectAriaLabel?: string;
  containerClassName?: string;
  containerTestId?: string;
  selectTestId?: string;
  pageLabelTestId?: string;
  prevTestId?: string;
  nextTestId?: string;
}

const DEFAULT_PAGE_SIZE_OPTIONS = [10, 15, 20, 50, 100];

/**
 * Standardized table/list pagination bar matching UsersPage ergonomics:
 * "Rows per page" selector on the left and "Page X of Y" + prev/next controls on the right.
 */
export const TablePagination: React.FC<TablePaginationProps> = ({
  page,
  pageSize,
  total,
  totalPages,
  onPageChange,
  onPageSizeChange,
  pageSizeOptions = DEFAULT_PAGE_SIZE_OPTIONS,
  disabled = false,
  selectAriaLabel = 'Rows per page',
  containerClassName = 'flex items-center justify-between border-t border-border px-4 py-3',
  containerTestId,
  selectTestId,
  pageLabelTestId,
  prevTestId,
  nextTestId,
}) => {
  const safeTotalPages = Math.max(1, totalPages ?? Math.ceil(total / pageSize));
  const normalizedOptions = pageSizeOptions.includes(pageSize)
    ? pageSizeOptions
    : [...pageSizeOptions, pageSize].sort((a, b) => a - b);

  return (
    <div className={containerClassName} data-testid={containerTestId}>
      <div className="flex items-center gap-2">
        {onPageSizeChange ? (
          <>
            <span className="text-xs text-muted-foreground">Rows per page:</span>
            <select
              value={pageSize}
              onChange={(e) => onPageSizeChange(Number(e.target.value))}
              disabled={disabled}
              aria-label={selectAriaLabel}
              data-testid={selectTestId}
              className="h-8 rounded-md border border-border bg-card px-2 text-xs text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
            >
              {normalizedOptions.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          </>
        ) : (
          <span className="text-xs text-muted-foreground font-mono tabular-nums">
            {total.toLocaleString()} {total === 1 ? 'record' : 'records'}
          </span>
        )}
      </div>

      <div className="flex items-center gap-2">
        <span
          className="text-xs text-muted-foreground font-mono tabular-nums"
          data-testid={pageLabelTestId}
        >
          Page {page} of {safeTotalPages}
        </span>
        <div className="flex gap-1">
          <button
            type="button"
            onClick={() => onPageChange(Math.max(1, page - 1))}
            disabled={disabled || page <= 1}
            aria-label="Previous page"
            data-testid={prevTestId}
            className="px-2 py-1 text-sm font-bold leading-none text-foreground disabled:cursor-not-allowed disabled:opacity-40 hover:text-primary"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => onPageChange(Math.min(safeTotalPages, page + 1))}
            disabled={disabled || page >= safeTotalPages || total === 0}
            aria-label="Next page"
            data-testid={nextTestId}
            className="px-2 py-1 text-sm font-bold leading-none text-foreground disabled:cursor-not-allowed disabled:opacity-40 hover:text-primary"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );
};
