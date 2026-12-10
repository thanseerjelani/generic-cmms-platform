/**
 * Left-pane Category Tree for Parts Inventory.
 * Filters the materials table by category. Add category via + (when permitted).
 */

import React, { useState } from 'react';
import { Tooltip } from '@/components/ui/Tooltip';
import {
  ChevronDown,
  ChevronRight,
  ChevronsDown,
  ChevronsUp,
  Folder,
  FolderOpen,
  Package,
  Plus,
  RefreshCw,
  Tag,
} from 'lucide-react';
import type { MaterialCategory } from '@/features/inventory/types/inventory.types';

export interface InventoryCategoryTreeProps {
  categories: MaterialCategory[];
  isLoading?: boolean;
  selectedCategoryId: string;
  totalMaterialsCount?: number;
  canManageCategories?: boolean;
  onSelectAll: () => void;
  onSelectCategory: (categoryId: string) => void;
  onAddCategory?: () => void;
  onRefresh?: () => void;
  className?: string;
}

export const InventoryCategoryTree: React.FC<InventoryCategoryTreeProps> = ({
  categories,
  isLoading = false,
  selectedCategoryId,
  totalMaterialsCount,
  canManageCategories = false,
  onSelectAll,
  onSelectCategory,
  onAddCategory,
  onRefresh,
  className = '',
}) => {
  const [categoriesExpanded, setCategoriesExpanded] = useState(true);
  const isAllSelected = !selectedCategoryId;

  return (
    <div
      className={`flex flex-col rounded-md border border-border bg-card overflow-hidden ${className}`}
      data-testid="inventory-category-tree"
    >
      <div className="flex items-center justify-between gap-2 border-b border-border bg-muted/30 px-3 py-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="truncate font-mono text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            Inventory Tree
          </span>
          <span className="font-mono text-[11px] text-muted-foreground">
            ({categories.length})
          </span>
        </div>

        <div className="flex items-center gap-0.5 shrink-0">
          <Tooltip title="Expand all">
            <button
              type="button"
              onClick={() => setCategoriesExpanded(true)}
              aria-label="Expand all"
              className="flex h-6 w-6 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              <ChevronsDown className="h-3.5 w-3.5" />
            </button>
          </Tooltip>
          <Tooltip title="Collapse all">
            <button
              type="button"
              onClick={() => setCategoriesExpanded(false)}
              aria-label="Collapse all"
              className="flex h-6 w-6 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              <ChevronsUp className="h-3.5 w-3.5" />
            </button>
          </Tooltip>
          {onRefresh && (
            <Tooltip title="Refresh">
              <button
                type="button"
                onClick={onRefresh}
                aria-label="Refresh tree"
                className="flex h-6 w-6 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                <RefreshCw className="h-3.5 w-3.5" />
              </button>
            </Tooltip>
          )}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-2 space-y-1">
        <button
          type="button"
          onClick={onSelectAll}
          className={`flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-2 text-left text-xs transition-colors ${
            isAllSelected
              ? 'bg-primary/10 text-primary font-semibold'
              : 'text-foreground hover:bg-muted/50'
          }`}
        >
          <span className="flex items-center gap-2 min-w-0">
            <Package className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
            <span className="truncate">All Materials</span>
          </span>
          {typeof totalMaterialsCount === 'number' && (
            <span className="rounded bg-primary/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums text-primary">
              {totalMaterialsCount}
            </span>
          )}
        </button>

        <div className="pt-1">
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setCategoriesExpanded((prev) => !prev)}
              className="flex min-w-0 flex-1 items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-xs font-semibold text-muted-foreground hover:bg-muted/40 hover:text-foreground"
            >
              <span className="flex items-center gap-1.5">
                {categoriesExpanded ? (
                  <ChevronDown className="h-3.5 w-3.5 shrink-0" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5 shrink-0" />
                )}
                {categoriesExpanded ? (
                  <FolderOpen className="h-3.5 w-3.5 shrink-0 text-primary" />
                ) : (
                  <Folder className="h-3.5 w-3.5 shrink-0 text-primary" />
                )}
                <span>Categories</span>
              </span>
              <span className="font-mono text-[10px]">{categories.length}</span>
            </button>
            {canManageCategories && onAddCategory && (
              <Tooltip title="Add category">
                <button
                  type="button"
                  onClick={onAddCategory}
                  aria-label="Add category"
                  data-testid="tree-add-category-btn"
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-border text-primary transition-colors hover:bg-primary/10"
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
              </Tooltip>
            )}
          </div>

          {categoriesExpanded && (
            <div className="mt-0.5 space-y-0.5 pl-4">
              {isLoading ? (
                <div className="space-y-1.5 px-2 py-1">
                  <div className="h-5 animate-pulse rounded bg-muted/60" />
                  <div className="h-5 animate-pulse rounded bg-muted/60" />
                </div>
              ) : categories.length === 0 ? (
                <p className="px-2 py-1.5 text-[11px] text-muted-foreground">
                  No categories found.
                </p>
              ) : (
                categories.map((cat) => {
                  const isSelected = selectedCategoryId === cat.id;
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => onSelectCategory(cat.id)}
                      data-testid={`tree-category-${cat.id}`}
                      className={`flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-left text-xs transition-colors ${
                        isSelected
                          ? 'bg-primary/10 text-primary font-semibold'
                          : 'text-foreground hover:bg-muted/50'
                      }`}
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <Tag
                          className={`h-3.5 w-3.5 shrink-0 ${
                            isSelected ? 'text-primary' : 'text-muted-foreground'
                          }`}
                          aria-hidden="true"
                        />
                        <span className="truncate">{cat.name}</span>
                      </span>
                      {!cat.is_active && (
                        <span className="rounded bg-warning/10 px-1.5 py-0.5 font-mono text-[9px] font-semibold uppercase text-warning">
                          Inactive
                        </span>
                      )}
                    </button>
                  );
                })
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
