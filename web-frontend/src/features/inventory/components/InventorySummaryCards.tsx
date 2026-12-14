/**
 * Configurable live Summary Cards for Parts Inventory.
 * Displays all 13 backend counts from GET /api/v1/inventory/summary with a
 * card-visibility selector persisted locally in browser storage.
 */

import React, { useEffect, useRef, useState } from 'react';
import {
  AlertOctagon,
  AlertTriangle,
  ArrowDownCircle,
  ArrowUpCircle,
  Check,
  CheckCircle2,
  Flame,
  FolderCheck,
  FolderClosed,
  Folders,
  Package,
  PackageCheck,
  PackageX,
  RefreshCw,
  ShieldAlert,
  SlidersHorizontal,
} from 'lucide-react';
import { Alert } from '@/components/feedback/Alert';
import { Button } from '@/components/ui/Button';
import {
  DEFAULT_VISIBLE_INVENTORY_CARDS,
  INVENTORY_SUMMARY_CARD_DEFINITIONS,
  extractInventoryApiError,
} from '@/features/inventory/utils/inventory.utils';
import type {
  InventorySummary,
  InventorySummaryCardId,
} from '@/features/inventory/types/inventory.types';

export interface InventorySummaryCardsProps {
  summary: InventorySummary | undefined;
  isLoading: boolean;
  isError: boolean;
  error: unknown;
  onRetry: () => void;
  visibleCards: InventorySummaryCardId[];
  onToggleCard: (cardId: InventorySummaryCardId) => void;
  onResetCards: () => void;
  onShowAllCards: () => void;
  activeCardId: InventorySummaryCardId | null;
  onCardClick: (cardId: InventorySummaryCardId) => void;
}

const CARD_META: Record<
  InventorySummaryCardId,
  { icon: React.ComponentType<{ className?: string }>; toneClass: string }
> = {
  total_materials: {
    icon: Package,
    toneClass: 'border-primary/25 bg-primary/10 text-primary',
  },
  active_materials: {
    icon: PackageCheck,
    toneClass: 'border-success/30 bg-success/10 text-success',
  },
  inactive_materials: {
    icon: PackageX,
    toneClass: 'border-border bg-muted text-muted-foreground',
  },
  critical_materials: {
    icon: ShieldAlert,
    toneClass: 'border-warning/30 bg-warning/10 text-warning',
  },
  hazardous_materials: {
    icon: Flame,
    toneClass: 'border-destructive/30 bg-destructive/10 text-destructive',
  },
  total_categories: {
    icon: Folders,
    toneClass: 'border-info/30 bg-info/10 text-info',
  },
  active_categories: {
    icon: FolderCheck,
    toneClass: 'border-success/30 bg-success/10 text-success',
  },
  inactive_categories: {
    icon: FolderClosed,
    toneClass: 'border-border bg-muted text-muted-foreground',
  },
  out_of_stock_materials: {
    icon: AlertOctagon,
    toneClass: 'border-destructive/30 bg-destructive/10 text-destructive',
  },
  low_stock_materials: {
    icon: AlertTriangle,
    toneClass: 'border-warning/30 bg-warning/10 text-warning',
  },
  below_minimum_materials: {
    icon: ArrowDownCircle,
    toneClass: 'border-destructive/30 bg-destructive/10 text-destructive',
  },
  healthy_materials: {
    icon: CheckCircle2,
    toneClass: 'border-success/30 bg-success/10 text-success',
  },
  over_maximum_materials: {
    icon: ArrowUpCircle,
    toneClass: 'border-info/30 bg-info/10 text-info',
  },
};

export const InventorySummaryCards: React.FC<InventorySummaryCardsProps> = ({
  summary,
  isLoading,
  isError,
  error,
  onRetry,
  visibleCards,
  onToggleCard,
  onResetCards,
  onShowAllCards,
  activeCardId,
  onCardClick,
}) => {
  const [selectorOpen, setSelectorOpen] = useState(false);
  const selectorRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!selectorOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSelectorOpen(false);
    };
    const onClickOutside = (e: MouseEvent) => {
      if (selectorRef.current && !selectorRef.current.contains(e.target as Node)) {
        setSelectorOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onClickOutside);
    return () => {
      window.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onClickOutside);
    };
  }, [selectorOpen]);

  const orderedVisibleDefs = INVENTORY_SUMMARY_CARD_DEFINITIONS.filter((def) =>
    visibleCards.includes(def.id)
  );

  return (
    <section aria-label="Parts Inventory Summary Metrics" className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-medium text-muted-foreground">
          Live organization inventory summary
        </p>
        <div ref={selectorRef} className="relative">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setSelectorOpen((prev) => !prev)}
            leftIcon={<SlidersHorizontal className="h-3.5 w-3.5" />}
            aria-expanded={selectorOpen}
            aria-haspopup="dialog"
            data-testid="inventory-summary-selector-btn"
          >
            Summary Cards ({visibleCards.length}/{INVENTORY_SUMMARY_CARD_DEFINITIONS.length})
          </Button>

          {selectorOpen && (
            <div
              role="dialog"
              aria-label="Configure visible summary cards"
              data-testid="inventory-summary-selector-popover"
              className="absolute right-0 top-full z-30 mt-2 w-72 origin-top-right animate-dropdown-in rounded-lg border border-border bg-card p-2.5 text-card-foreground shadow-card-elevated"
            >
              <div className="mb-1.5 flex items-center justify-between border-b border-border px-1.5 pb-2">
                <span className="text-xs font-semibold text-foreground">Visible Summary Cards</span>
                <div className="flex items-center gap-2 text-[11px]">
                  <button
                    type="button"
                    onClick={onShowAllCards}
                    className="font-medium text-primary hover:underline"
                    data-testid="summary-show-all-btn"
                  >
                    Show all
                  </button>
                  <span className="text-muted-foreground">·</span>
                  <button
                    type="button"
                    onClick={onResetCards}
                    className="font-medium text-muted-foreground hover:text-foreground hover:underline"
                    data-testid="summary-reset-btn"
                  >
                    Reset ({DEFAULT_VISIBLE_INVENTORY_CARDS.length})
                  </button>
                </div>
              </div>
              <div className="max-h-72 space-y-0.5 overflow-y-auto pr-0.5">
                {INVENTORY_SUMMARY_CARD_DEFINITIONS.map((def) => {
                  const checked = visibleCards.includes(def.id);
                  const isLastVisible = checked && visibleCards.length <= 1;
                  return (
                    <button
                      key={def.id}
                      type="button"
                      disabled={isLastVisible}
                      onClick={() => onToggleCard(def.id)}
                      data-testid={`toggle-summary-card-${def.id}`}
                      className="flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left text-xs transition-colors hover:bg-muted/70 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <span className="text-foreground">{def.label}</span>
                      <span
                        className={`flex h-4 w-4 items-center justify-center rounded border ${
                          checked
                            ? 'border-primary bg-primary text-primary-foreground'
                            : 'border-border bg-background'
                        }`}
                      >
                        {checked && <Check className="h-3 w-3" aria-hidden="true" />}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>

      {isError && (
        <Alert type="error" title="Unable to load inventory summary">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>{extractInventoryApiError(error)}</span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onRetry}
              leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
            >
              Retry
            </Button>
          </div>
        </Alert>
      )}

      {isLoading && !summary ? (
        <div
          className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4"
          data-testid="inventory-summary-loading"
        >
          {orderedVisibleDefs.map((def) => (
            <div
              key={def.id}
              className="h-[74px] animate-pulse rounded-lg border border-border bg-card p-3.5 shadow-card"
            />
          ))}
        </div>
      ) : (
        summary && (
          <div
            className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4"
            data-testid="inventory-summary-grid"
          >
            {orderedVisibleDefs.map((def) => {
              const meta = CARD_META[def.id];
              const Icon = meta.icon;
              const value = summary[def.id];
              const isActive = activeCardId === def.id;

              return (
                <button
                  key={def.id}
                  type="button"
                  onClick={() => onCardClick(def.id)}
                  aria-pressed={isActive}
                  data-testid={`inventory-summary-card-${def.id}`}
                  className={`flex items-center gap-3.5 rounded-lg border bg-card p-3.5 text-left shadow-card transition-all hover:shadow-card-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                    isActive
                      ? 'border-primary/60 bg-primary/5 ring-1 ring-primary/40'
                      : 'border-border hover:border-border/80'
                  }`}
                >
                  <div
                    className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border ${meta.toneClass}`}
                  >
                    <Icon className="h-4.5 w-4.5" aria-hidden="true" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div
                      className="font-mono text-xl font-bold tabular-nums tracking-tight text-foreground"
                      data-testid={`inventory-summary-count-${def.id}`}
                    >
                      {value.toLocaleString()}
                    </div>
                    <div className="truncate text-xs font-medium text-muted-foreground">
                      {def.label}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        )
      )}
    </section>
  );
};
