import React, { useState, useMemo } from 'react';
import { ChevronDown, ChevronUp, ChevronsUpDown } from 'lucide-react';
import {
  defaultTableTheme,
  type TableThemeConfig,
} from '@/types/tableTheme';

export type { TableThemeConfig };

// ============================================================================
// TYPES
// ============================================================================
export interface TableColumn<T> {
  key: string;
  title: React.ReactNode;
  align?: 'left' | 'center' | 'right';
  sortable?: boolean;
  render?: (row: T, index: number) => React.ReactNode;
  className?: string;
}

export interface TableProps<T extends object> {
  columns: TableColumn<T>[];
  data: T[];
  rowKey?: keyof T | ((row: T) => string | number);
  /** 
   * Dynamic Header Background Override
   * Overrides the universal blue-600 color on this specific page.
   * e.g., headerBg="bg-emerald-600" or headerBg="bg-indigo-700"
   */
  headerBg?: string;
  /** Dynamic Header Text Color Override (e.g., headerText="text-white") */
  headerText?: string;
  /** Full theme override object for granular customization */
  themeOverrides?: Partial<TableThemeConfig>;
  emptyMessage?: string;
  onRowClick?: (row: T) => void;
  className?: string;
}

// ============================================================================
// REUSABLE TABLE COMPONENT
// ============================================================================
export function Table<T extends object>({
  columns,
  data,
  rowKey = 'id' as keyof T,
  headerBg,
  headerText,
  themeOverrides,
  emptyMessage = 'No records found.',
  onRowClick,
  className = '',
}: TableProps<T>) {
  // Merge: defaultTableTheme (universal blue-600) -> themeOverrides -> direct headerBg/headerText props
  const theme = useMemo(() => ({
    ...defaultTableTheme,
    ...themeOverrides,
    ...(headerBg ? { headerBg } : {}),
    ...(headerText ? { headerText } : {}),
  }), [headerBg, headerText, themeOverrides]);

  // Sorting state
  const [sortKey, setSortKey] = useState<string | null>(null);
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('asc');

  const handleSort = (key: string) => {
    if (sortKey === key) {
      setSortOrder(prev => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortOrder('asc');
    }
  };

  const sortedData = useMemo(() => {
    if (!sortKey) return data;
    return [...data].sort((a, b) => {
      const aVal = (a as Record<string, unknown>)[sortKey];
      const bVal = (b as Record<string, unknown>)[sortKey];
      if (aVal === bVal) return 0;
      if (aVal == null) return 1;
      if (bVal == null) return -1;
      if (typeof aVal === 'number' && typeof bVal === 'number') {
        return sortOrder === 'asc' ? aVal - bVal : bVal - aVal;
      }
      return sortOrder === 'asc'
        ? String(aVal).localeCompare(String(bVal))
        : String(bVal).localeCompare(String(aVal));
    });
  }, [data, sortKey, sortOrder]);

  const getRowKey = (row: T, index: number): string | number => {
    if (typeof rowKey === 'function') return rowKey(row);
    return ((row as Record<string, unknown>)[rowKey as string] as string | number) ?? index;
  };

  const getAlignClass = (align?: 'left' | 'center' | 'right') => {
    if (align === 'center') return 'text-center';
    if (align === 'right') return 'text-right';
    return 'text-left';
  };

  return (
    <div className={`w-full overflow-hidden rounded-lg border ${theme.borderColor} ${theme.cardBg} ${className}`}>
      <div className="overflow-x-auto">
        <table className={`w-full border-collapse text-xs sm:text-sm ${theme.textColor}`}>
          {/* Header */}
          <thead>
            <tr className={`border-b ${theme.borderColor} ${theme.headerBg}`}>
              {columns.map((col) => {
                const isSorted = sortKey === col.key;
                return (
                  <th
                    key={col.key}
                    scope="col"
                    className={`px-4 py-3 font-semibold uppercase tracking-wider ${theme.headerText} ${getAlignClass(col.align)} ${
                      col.sortable ? 'cursor-pointer select-none' : ''
                    } ${col.className || ''}`}
                    onClick={() => col.sortable && handleSort(col.key)}
                  >
                    <div className={`inline-flex items-center gap-1.5 ${col.align === 'right' ? 'justify-end' : col.align === 'center' ? 'justify-center' : 'justify-start'}`}>
                      <span>{col.title}</span>
                      {col.sortable && (
                        <span className="opacity-80">
                          {isSorted ? (
                            sortOrder === 'asc' ? (
                              <ChevronUp className="h-3.5 w-3.5" />
                            ) : (
                              <ChevronDown className="h-3.5 w-3.5" />
                            )
                          ) : (
                            <ChevronsUpDown className="h-3.5 w-3.5 opacity-50" />
                          )}
                        </span>
                      )}
                    </div>
                  </th>
                );
              })}
            </tr>
          </thead>

          {/* Body */}
          <tbody className={`divide-y ${theme.borderColor}`}>
            {sortedData.length > 0 ? (
              sortedData.map((row, index) => {
                const isAlt = index % 2 === 1;
                const rowClass = isAlt ? theme.altRowBg : theme.rowBg;

                return (
                  <tr
                    key={getRowKey(row, index)}
                    onClick={() => onRowClick?.(row)}
                    className={`transition-colors ${rowClass} ${theme.rowHoverBg} ${onRowClick ? 'cursor-pointer' : ''}`}
                  >
                    {columns.map((col) => (
                      <td
                        key={col.key}
                        className={`px-4 py-3 ${getAlignClass(col.align)} ${col.className || ''}`}
                      >
                        {col.render
                          ? col.render(row, index)
                          : ((row as Record<string, unknown>)[col.key] as React.ReactNode) ?? '—'}
                      </td>
                    ))}
                  </tr>
                );
              })
            ) : (
              <tr>
                <td
                  colSpan={columns.length}
                  className="px-4 py-8 text-center text-muted-foreground"
                >
                  {emptyMessage}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export default Table;
