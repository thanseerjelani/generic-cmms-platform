/**
 * Backend-aggregated 5-card KPI summary strip for the Documents module
 * with a configurable "Summary Cards (X visible)" visibility selector.
 */

import React, { useEffect, useRef, useState } from 'react';
import {
  Building2,
  Check,
  FileText,
  RefreshCw,
  SlidersHorizontal,
  Truck,
  Users,
} from 'lucide-react';

import { Alert } from '@/components/feedback/Alert';
import { Button } from '@/components/ui/Button';
import type {
  DocumentScope,
  DocumentSummary,
  DocumentSummaryCardId,
} from '@/features/documents/types/document.types';
import {
  SUMMARY_CARD_DEFINITIONS,
  extractApiErrorMessage,
} from '@/features/documents/utils/document.utils';

export interface DocumentSummaryCardsProps {
  summary: DocumentSummary | undefined;
  isLoading: boolean;
  isError: boolean;
  error: unknown;
  onRetry: () => void;
  visibleCards: DocumentSummaryCardId[];
  onToggleCard: (cardId: DocumentSummaryCardId) => void;
  activeScope: DocumentScope | undefined;
  onScopeSelect: (scope: DocumentScope | undefined) => void;
  headerActions?: React.ReactNode;
}

export const DocumentSummaryCards: React.FC<DocumentSummaryCardsProps> = ({
  summary,
  isLoading,
  isError,
  error,
  onRetry,
  visibleCards,
  onToggleCard,
  activeScope,
  onScopeSelect,
  headerActions,
}) => {
  const [selectorOpen, setSelectorOpen] = useState(false);
  const selectorRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!selectorOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSelectorOpen(false);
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

  const isVisible = (id: DocumentSummaryCardId) => visibleCards.includes(id);

  const cards: {
    id: DocumentSummaryCardId;
    title: string;
    subtitle: string;
    value: string;
    icon: React.ReactNode;
    iconBoxClass: string;
    clickable: boolean;
    active: boolean;
    onClick?: () => void;
  }[] = [
    {
      id: 'total',
      title: 'Total Documents',
      subtitle: 'All documents in system',
      value: (summary?.total_documents ?? 0).toLocaleString(),
      icon: <FileText className="h-4 w-4 text-primary" aria-hidden="true" />,
      iconBoxClass: 'bg-primary/15 border-primary/25',
      clickable: true,
      active: activeScope === undefined,
      onClick: () => onScopeSelect(undefined),
    },
    {
      id: 'asset_specific',
      title: 'Asset Specific',
      subtitle: 'Linked to assets',
      value: (summary?.asset_specific_count ?? 0).toLocaleString(),
      icon: <Building2 className="h-4 w-4 text-destructive" aria-hidden="true" />,
      iconBoxClass: 'bg-destructive/15 border-destructive/25',
      clickable: true,
      active: activeScope === 'asset',
      onClick: () => onScopeSelect(activeScope === 'asset' ? undefined : 'asset'),
    },
    {
      id: 'team_specific',
      title: 'Team Specific',
      subtitle: 'Assigned to team members',
      value: (summary?.team_specific_count ?? 0).toLocaleString(),
      icon: <Users className="h-4 w-4 text-warning" aria-hidden="true" />,
      iconBoxClass: 'bg-warning/15 border-warning/25',
      clickable: true,
      active: activeScope === 'team',
      onClick: () => onScopeSelect(activeScope === 'team' ? undefined : 'team'),
    },
    {
      id: 'vendor_specific',
      title: 'Vendor Specific',
      subtitle: 'Linked to vendors',
      value: (summary?.vendor_specific_count ?? 0).toLocaleString(),
      icon: <Truck className="h-4 w-4 text-info" aria-hidden="true" />,
      iconBoxClass: 'bg-info/15 border-info/25',
      clickable: true,
      active: activeScope === 'vendor',
      onClick: () => onScopeSelect(activeScope === 'vendor' ? undefined : 'vendor'),
    },
  ];

  const displayedCards = cards.filter((card) => isVisible(card.id));

  return (
    <section aria-label="Document Summary Metrics" className="space-y-3">
      <div className="flex flex-wrap items-center justify-end gap-2">
        <div ref={selectorRef} className="relative">
          <Button
            variant="outline"
            size="sm"
            onClick={() => setSelectorOpen((prev) => !prev)}
            leftIcon={<SlidersHorizontal className="h-3.5 w-3.5" />}
            aria-expanded={selectorOpen}
            aria-haspopup="dialog"
            data-testid="doc-summary-cards-selector-btn"
          >
            Summary Cards ({visibleCards.length} visible)
          </Button>

          {selectorOpen && (
            <div
              role="dialog"
              aria-label="Select summary cards to display"
              data-testid="doc-summary-cards-selector-popover"
              className="absolute right-0 top-full z-30 mt-2 w-64 origin-top-right animate-dropdown-in rounded-lg border border-border bg-popover p-2 text-popover-foreground shadow-card-elevated"
            >
              <div className="mb-1 border-b border-border px-2 py-1.5 text-xs font-semibold text-foreground">
                Select cards to display
              </div>
              <div className="space-y-0.5">
                {SUMMARY_CARD_DEFINITIONS.map((def) => {
                  const checked = isVisible(def.id);
                  return (
                    <button
                      key={def.id}
                      type="button"
                      role="menuitemcheckbox"
                      aria-checked={checked}
                      onClick={() => onToggleCard(def.id)}
                      data-testid={`toggle-doc-summary-card-${def.id}`}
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
        <Alert type="error" title="Failed to load document summary" data-testid="doc-summary-error">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <span>{extractApiErrorMessage(error, 'Unable to load summary metrics.')}</span>
            <Button
              variant="outline"
              size="sm"
              onClick={onRetry}
              leftIcon={<RefreshCw className="h-3 w-3" />}
            >
              Retry
            </Button>
          </div>
        </Alert>
      )}

      {isLoading && !summary && !isError && (
        <div
          className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4"
          data-testid="doc-summary-skeleton"
        >
          {Array.from({ length: visibleCards.length || 4 }).map((_, idx) => (
            <div
              key={idx}
              className="rounded-lg border border-border bg-card p-4 shadow-card space-y-3"
            >
              <div className="flex items-center justify-between">
                <div className="h-3.5 w-24 animate-pulse rounded bg-muted" />
                <div className="h-8 w-8 animate-pulse rounded-lg bg-muted" />
              </div>
              <div className="h-6 w-14 animate-pulse rounded bg-muted" />
              <div className="h-3 w-28 animate-pulse rounded bg-muted" />
            </div>
          ))}
        </div>
      )}

      {summary && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {displayedCards.map((card) => {
            const baseClass = `flex flex-col justify-between rounded-lg border bg-card p-4 text-left shadow-card transition-all ${
              card.clickable
                ? 'hover:shadow-card-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer'
                : ''
            } ${
              card.active && activeScope !== undefined
                ? 'border-primary/60 bg-primary/5 ring-1 ring-primary/30'
                : 'border-border'
            }`;

            const content = (
              <>
                <div className="flex items-start justify-between gap-2">
                  <span className="text-xs font-medium text-muted-foreground">{card.title}</span>
                  <span
                    className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border ${card.iconBoxClass}`}
                  >
                    {card.icon}
                  </span>
                </div>
                <div className="mt-2 space-y-0.5">
                  <div
                    className="font-mono text-2xl font-bold tabular-nums tracking-tight text-foreground"
                    data-testid={`doc-summary-value-${card.id}`}
                  >
                    {card.value}
                  </div>
                  <div className="text-[11px] text-muted-foreground">{card.subtitle}</div>
                </div>
              </>
            );

            if (card.clickable) {
              return (
                <button
                  key={card.id}
                  type="button"
                  onClick={card.onClick}
                  aria-pressed={card.active && activeScope !== undefined}
                  data-testid={`doc-summary-card-${card.id}`}
                  className={baseClass}
                >
                  {content}
                </button>
              );
            }

            return (
              <div key={card.id} data-testid={`doc-summary-card-${card.id}`} className={baseClass}>
                {content}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
};
