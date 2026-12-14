/**
 * Backend-aggregated Summary Cards for Asset Master.
 * Renders the 8 approved V1 cards + configurable Summary Cards selector popover.
 * Never fabricates numbers or derives metrics from the current pagination slice.
 */

import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Archive,
  Ban,
  Box,
  Check,
  PauseCircle,
  RefreshCw,
  SlidersHorizontal,
  Tag,
  Wrench,
} from 'lucide-react';
import { Alert } from '@/components/feedback/Alert';
import { Button } from '@/components/ui/Button';
import {
  SUMMARY_CARD_DEFINITIONS,
  extractApiErrorMessage,
} from '@/features/assets/utils/asset-view.utils';
import type {
  AssetArchiveTab,
  AssetStatus,
  AssetSummary,
  CriticalityRating,
  SummaryCardId,
} from '@/features/assets/types/asset.types';

export interface AssetSummaryCardsProps {
  summary: AssetSummary | undefined;
  isLoading: boolean;
  isError: boolean;
  error: unknown;
  onRetry: () => void;
  visibleCards: SummaryCardId[];
  onToggleCard: (cardId: SummaryCardId) => void;
  activeStatus: AssetStatus | '';
  activeCategoryFilter: string;
  activeCriticality: CriticalityRating | '';
  archiveTab: AssetArchiveTab;
  onCardClick: (cardId: SummaryCardId) => void;
  onCriticalityClick: (rating: CriticalityRating) => void;
  headerActions?: React.ReactNode;
}

export const AssetSummaryCards: React.FC<AssetSummaryCardsProps> = ({
  summary,
  isLoading,
  isError,
  error,
  onRetry,
  visibleCards,
  onToggleCard,
  activeStatus,
  activeCategoryFilter,
  activeCriticality,
  archiveTab,
  onCardClick,
  onCriticalityClick,
  headerActions,
}) => {
  const [selectorOpen, setSelectorOpen] = useState(false);
  const selectorRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!selectorOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSelectorOpen(false);
      }
    };
    const handleMouseDown = (e: MouseEvent) => {
      if (selectorRef.current && !selectorRef.current.contains(e.target as Node)) {
        setSelectorOpen(false);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    document.addEventListener('mousedown', handleMouseDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handleMouseDown);
    };
  }, [selectorOpen]);

  const isVisible = (id: SummaryCardId) => visibleCards.includes(id);

  const isCardActive = (id: SummaryCardId): boolean => {
    switch (id) {
      case 'total':
        return (
          archiveTab === 'current' && activeStatus === '' && activeCategoryFilter !== 'UNASSIGNED'
        );
      case 'active':
        return archiveTab === 'current' && activeStatus === 'ACTIVE';
      case 'inactive':
        return archiveTab === 'current' && activeStatus === 'INACTIVE';
      case 'under_maintenance':
        return archiveTab === 'current' && activeStatus === 'UNDER_MAINTENANCE';
      case 'decommissioned':
        return archiveTab === 'current' && activeStatus === 'DECOMMISSIONED';
      case 'archived':
        return archiveTab === 'archived';
      case 'unassigned_category':
        return archiveTab === 'current' && activeCategoryFilter === 'UNASSIGNED';
      default:
        return false;
    }
  };

  const renderMetricCard = (
    id: SummaryCardId,
    label: string,
    value: number,
    icon: React.ReactNode,
    iconBgClass: string
  ) => {
    if (!isVisible(id)) return null;
    const active = isCardActive(id);

    return (
      <button
        key={id}
        type="button"
        onClick={() => onCardClick(id)}
        data-testid={`summary-card-${id}`}
        aria-pressed={active}
        className={`group flex items-center gap-3.5 rounded-lg border bg-card p-3.5 text-left shadow-card transition-all hover:shadow-card-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
          active
            ? 'border-primary/60 bg-primary/5 ring-1 ring-primary/40'
            : 'border-border hover:border-border/80'
        }`}
      >
        <div
          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border ${iconBgClass}`}
        >
          {icon}
        </div>
        <div className="min-w-0 flex-1">
          <div
            className="font-mono text-xl font-bold tabular-nums tracking-tight text-foreground"
            data-testid={`summary-count-${id}`}
          >
            {value.toLocaleString()}
          </div>
          <div className="truncate text-xs font-medium text-muted-foreground">{label}</div>
        </div>
      </button>
    );
  };

  return (
    <section aria-label="Asset Summary Metrics" className="space-y-3">
      <div className="flex flex-wrap items-center justify-end gap-2">
        <div ref={selectorRef} className="relative">
          <Button
            variant="outline"
            size="sm"
            onClick={() => setSelectorOpen((prev) => !prev)}
            leftIcon={<SlidersHorizontal className="h-3.5 w-3.5" />}
            aria-expanded={selectorOpen}
            aria-haspopup="dialog"
            data-testid="summary-cards-selector-btn"
          >
            Summary Cards ({visibleCards.length} visible)
          </Button>

          {selectorOpen && (
            <div
              role="dialog"
              aria-label="Select cards to display"
              data-testid="summary-cards-selector-popover"
              className="absolute right-0 top-full z-30 mt-2 w-72 origin-top-right animate-dropdown-in rounded-lg border border-border bg-popover p-2 text-popover-foreground shadow-card-elevated"
            >
              <div className="mb-1 border-b border-border px-2 py-1.5 text-xs font-semibold text-foreground">
                Select cards to display
              </div>
              <div className="max-h-72 space-y-0.5 overflow-y-auto">
                {SUMMARY_CARD_DEFINITIONS.map((def) => {
                  const checked = isVisible(def.id);
                  return (
                    <button
                      key={def.id}
                      type="button"
                      role="menuitemcheckbox"
                      aria-checked={checked}
                      onClick={() => onToggleCard(def.id)}
                      data-testid={`toggle-summary-card-${def.id}`}
                      className="flex w-full items-start gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors hover:bg-muted"
                    >
                      <span
                        className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                          checked
                            ? 'border-primary bg-primary text-primary-foreground'
                            : 'border-input bg-background'
                        }`}
                      >
                        {checked && <Check className="h-3 w-3" />}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block font-medium text-foreground">{def.label}</span>
                        <span className="block text-[10px] leading-snug text-muted-foreground">
                          {def.description}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
        {headerActions}
      </div>

      {isError && (
        <Alert type="error" title="Failed to load asset summary" data-testid="summary-error-alert">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <span>{extractApiErrorMessage(error, 'Unable to load summary metrics.')}</span>
            <Button
              variant="outline"
              size="sm"
              onClick={onRetry}
              leftIcon={<RefreshCw className="h-3 w-3" />}
              data-testid="summary-retry-btn"
            >
              Retry
            </Button>
          </div>
        </Alert>
      )}

      {isLoading && !summary && !isError && (
        <div
          className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4"
          data-testid="summary-loading-skeleton"
        >
          {Array.from({ length: Math.min(visibleCards.length || 4, 8) }).map((_, idx) => (
            <div
              key={idx}
              className="flex h-[70px] items-center gap-3 rounded-lg border border-border bg-card p-3.5"
            >
              <div className="h-10 w-10 shrink-0 animate-pulse rounded-lg bg-muted" />
              <div className="flex-1 space-y-2">
                <div className="h-4 w-16 animate-pulse rounded bg-muted" />
                <div className="h-3 w-24 animate-pulse rounded bg-muted" />
              </div>
            </div>
          ))}
        </div>
      )}

      {summary && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {renderMetricCard(
            'total',
            'Total Assets',
            summary.total_assets,
            <Box className="h-5 w-5 text-primary" aria-hidden="true" />,
            'bg-primary/10 border-primary/20'
          )}

          {renderMetricCard(
            'active',
            'Active',
            summary.active_assets,
            <Activity className="h-5 w-5 text-success" aria-hidden="true" />,
            'bg-success/10 border-success/20'
          )}

          {renderMetricCard(
            'inactive',
            'Inactive',
            summary.inactive_assets,
            <PauseCircle className="h-5 w-5 text-muted-foreground" aria-hidden="true" />,
            'bg-muted border-border'
          )}

          {renderMetricCard(
            'under_maintenance',
            'Under Maintenance',
            summary.under_maintenance_assets,
            <Wrench className="h-5 w-5 text-warning" aria-hidden="true" />,
            'bg-warning/10 border-warning/20'
          )}

          {renderMetricCard(
            'decommissioned',
            'Decommissioned',
            summary.decommissioned_assets,
            <Ban className="h-5 w-5 text-destructive" aria-hidden="true" />,
            'bg-destructive/10 border-destructive/20'
          )}

          {renderMetricCard(
            'archived',
            'Archived',
            summary.archived_assets,
            <Archive className="h-5 w-5 text-muted-foreground" aria-hidden="true" />,
            'bg-muted border-border'
          )}

          {renderMetricCard(
            'unassigned_category',
            'Unassigned Category',
            summary.unassigned_category_assets,
            <Tag className="h-5 w-5 text-info" aria-hidden="true" />,
            'bg-info/10 border-info/20'
          )}

          {isVisible('criticality') && (
            <div
              data-testid="summary-card-criticality"
              className="flex flex-col justify-between gap-2 rounded-lg border border-border bg-card p-3.5 shadow-card"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                  <AlertTriangle className="h-3.5 w-3.5 text-warning" aria-hidden="true" />
                  Criticality Distribution
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    {
                      key: 'CRITICAL' as CriticalityRating,
                      label: 'Crit',
                      classes: 'text-destructive bg-destructive/10 border-destructive/30',
                    },
                    {
                      key: 'HIGH' as CriticalityRating,
                      label: 'High',
                      classes: 'text-warning bg-warning/10 border-warning/30',
                    },
                    {
                      key: 'MEDIUM' as CriticalityRating,
                      label: 'Med',
                      classes: 'text-info bg-info/10 border-info/30',
                    },
                    {
                      key: 'LOW' as CriticalityRating,
                      label: 'Low',
                      classes: 'text-muted-foreground bg-muted/70 border-border',
                    },
                  ] as const
                ).map((item) => {
                  const count = summary.criticality_distribution?.[item.key] ?? 0;
                  const isCritActive = activeCriticality === item.key;
                  return (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => onCriticalityClick(item.key)}
                      aria-pressed={isCritActive}
                      title={`Filter by ${item.key} criticality`}
                      data-testid={`criticality-chip-${item.key}`}
                      className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[11px] font-medium transition-all ${
                        item.classes
                      } ${isCritActive ? 'ring-1 ring-primary' : 'hover:opacity-85'}`}
                    >
                      <span>{item.label}:</span>
                      <span className="font-mono font-semibold tabular-nums">{count}</span>
                    </button>
                  );
                })}

                <span
                  className="inline-flex items-center gap-1 rounded border border-border/70 bg-muted/40 px-1.5 py-0.5 text-[11px] text-muted-foreground"
                  title="Assets with no criticality rating assigned"
                  data-testid="criticality-chip-UNASSIGNED"
                >
                  <span>None:</span>
                  <span className="font-mono font-semibold tabular-nums">
                    {summary.criticality_distribution?.UNASSIGNED ?? 0}
                  </span>
                </span>
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
};
