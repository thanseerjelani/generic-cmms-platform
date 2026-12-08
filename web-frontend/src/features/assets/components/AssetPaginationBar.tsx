/**
 * Backend Pagination Bar for Asset Master.
 * Wraps the shared TablePagination component while preserving asset test IDs and page sizes.
 */

import React from 'react';
import { TablePagination } from '@/components/ui/TablePagination';

export interface AssetPaginationBarProps {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  onPageChange: (nextPage: number) => void;
  onPageSizeChange: (nextSize: number) => void;
  embedded?: boolean;
}

export const AssetPaginationBar: React.FC<AssetPaginationBarProps> = ({
  page,
  pageSize,
  total,
  totalPages,
  onPageChange,
  onPageSizeChange,
  embedded = false,
}) => {
  return (
    <TablePagination
      page={page}
      pageSize={pageSize}
      total={total}
      totalPages={totalPages}
      onPageChange={onPageChange}
      onPageSizeChange={onPageSizeChange}
      selectAriaLabel="Assets per page"
      containerClassName={
        embedded
          ? 'flex items-center justify-between border-t border-border px-4 py-3'
          : 'flex items-center justify-between rounded-lg border border-border bg-card px-4 py-3 shadow-card'
      }
      containerTestId="asset-pagination-bar"
      selectTestId="page-size-select"
      pageLabelTestId="pagination-page-label"
      prevTestId="pagination-prev-btn"
      nextTestId="pagination-next-btn"
    />
  );
};
