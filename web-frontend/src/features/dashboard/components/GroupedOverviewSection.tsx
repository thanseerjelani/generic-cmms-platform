import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, RotateCcw, SlidersHorizontal } from 'lucide-react';

import { Button } from '@/components/ui/Button';
import { cn } from '@/lib/utils';
import type { OverviewStatCardProps } from './OverviewStatCard';
import { OverviewStatCard } from './OverviewStatCard';

export interface OverviewCardItem extends OverviewStatCardProps {
  id: string;
  visible: boolean;
  defaultVisible?: boolean;
  description?: string;
}

export interface OverviewCardGroup {
  id: string;
  label: string;
  shortLabel: string;
  cards: OverviewCardItem[];
}

interface GroupedOverviewSectionProps {
  title: string;
  subtitle?: string;
  groups: OverviewCardGroup[];
  storageKey?: string;
}

type StoredGroupSelections = Record<string, string[]>;

function readStoredSelections(storageKey?: string): StoredGroupSelections {
  if (!storageKey || typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(`cmms.dashboard.overview.${storageKey}`);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return parsed as StoredGroupSelections;
  } catch {
    return {};
  }
}

function writeStoredSelections(storageKey: string | undefined, value: StoredGroupSelections): void {
  if (!storageKey || typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(`cmms.dashboard.overview.${storageKey}`, JSON.stringify(value));
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

function getDefaultSelectedIds(cards: OverviewCardItem[]): string[] {
  const defaults = cards
    .filter((card) => card.visible && (card.defaultVisible ?? true))
    .map((card) => card.id);
  if (defaults.length > 0) return defaults;
  return cards.filter((card) => card.visible).map((card) => card.id);
}

interface GroupMetricSelectorProps {
  groupId: string;
  groupLabel: string;
  availableCards: OverviewCardItem[];
  selectedIds: string[];
  hasCustomSelection: boolean;
  onToggleCard: (groupId: string, cardId: string) => void;
  onResetGroup: (groupId: string) => void;
}

function GroupMetricSelector({
  groupId,
  groupLabel,
  availableCards,
  selectedIds,
  hasCustomSelection,
  onToggleCard,
  onResetGroup,
}: GroupMetricSelectorProps) {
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

  return (
    <div ref={selectorRef} className="relative">
      <Button
        variant="outline"
        size="sm"
        onClick={() => setSelectorOpen((prev) => !prev)}
        leftIcon={<SlidersHorizontal className="h-3.5 w-3.5" />}
        aria-expanded={selectorOpen}
        aria-haspopup="dialog"
        data-testid={`overview-metrics-selector-btn-${groupId}`}
        aria-label={`Customize ${groupLabel}`}
        className="h-7 shrink-0 px-2.5 text-[11px] font-medium"
      >
        Customize
      </Button>

      {selectorOpen && (
        <div
          role="dialog"
          aria-label={`Select KPI cards for ${groupLabel}`}
          data-testid={`overview-metrics-selector-popover-${groupId}`}
          className="absolute right-0 top-full z-30 mt-2 w-[min(18rem,calc(100vw-2rem))] animate-fade-in-fast rounded-lg border border-border bg-popover p-2 text-popover-foreground shadow-card-elevated"
        >
          <div className="mb-1 flex items-center justify-between border-b border-border px-2 py-1.5">
            <span className="text-xs font-semibold text-foreground">
              Select KPI cards ({selectedIds.length}/{availableCards.length})
            </span>
            {hasCustomSelection && (
              <button
                type="button"
                onClick={() => onResetGroup(groupId)}
                className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-primary transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <RotateCcw className="h-3 w-3" />
                Reset
              </button>
            )}
          </div>

          <div className="max-h-[min(18rem,60vh)] space-y-0.5 overflow-y-auto">
            {availableCards.map((card) => {
              const checked = selectedIds.includes(card.id);
              return (
                <button
                  key={card.id}
                  type="button"
                  role="menuitemcheckbox"
                  aria-checked={checked}
                  onClick={() => onToggleCard(groupId, card.id)}
                  data-testid={`toggle-overview-card-${groupId}-${card.id}`}
                  className="flex w-full items-start gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors hover:bg-muted"
                >
                  <span
                    className={cn(
                      'mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border',
                      checked
                        ? 'border-primary bg-primary text-primary-foreground'
                        : 'border-input bg-background'
                    )}
                  >
                    {checked && <Check className="h-3 w-3" />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium text-foreground">{card.title}</span>
                    {card.description && (
                      <span className="block text-[10px] leading-snug text-muted-foreground">
                        {card.description}
                      </span>
                    )}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

export function GroupedOverviewSection({
  title,
  subtitle,
  groups,
  storageKey,
}: GroupedOverviewSectionProps) {
  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(null);
  const [customSelections, setCustomSelections] = useState<StoredGroupSelections>(() =>
    readStoredSelections(storageKey)
  );

  const resolvedGroups = useMemo(() => {
    return groups
      .map((group) => {
        const availableCards = group.cards.filter((card) => card.visible);
        if (availableCards.length === 0) return null;

        const defaultIds = getDefaultSelectedIds(availableCards);
        const storedIds = customSelections[group.id];
        const validStoredIds = Array.isArray(storedIds)
          ? storedIds.filter((id) => availableCards.some((card) => card.id === id))
          : [];

        const selectedIds = validStoredIds.length > 0 ? validStoredIds : defaultIds;
        const selectedSet = new Set(selectedIds);
        const visibleCards = availableCards.filter((card) => selectedSet.has(card.id));

        return {
          ...group,
          availableCards,
          selectedIds,
          visibleCards,
          hasCustomSelection: Boolean(customSelections[group.id]),
        };
      })
      .filter((group): group is NonNullable<typeof group> => group !== null);
  }, [groups, customSelections]);

  const handleToggleCard = useCallback(
    (groupId: string, cardId: string) => {
      const targetGroup = resolvedGroups.find((g) => g.id === groupId);
      if (!targetGroup) return;

      setCustomSelections((prev) => {
        const currentIds = targetGroup.selectedIds;
        let nextIds: string[];

        if (currentIds.includes(cardId)) {
          if (currentIds.length <= 1) return prev; // Keep at least 1 card visible per group
          nextIds = currentIds.filter((id) => id !== cardId);
        } else {
          const nextSet = new Set([...currentIds, cardId]);
          nextIds = targetGroup.availableCards
            .filter((card) => nextSet.has(card.id))
            .map((card) => card.id);
        }

        const updated: StoredGroupSelections = { ...prev, [groupId]: nextIds };
        writeStoredSelections(storageKey, updated);
        return updated;
      });
    },
    [resolvedGroups, storageKey]
  );

  const handleResetGroup = useCallback(
    (groupId: string) => {
      setCustomSelections((prev) => {
        const updated = { ...prev };
        delete updated[groupId];
        writeStoredSelections(storageKey, updated);
        return updated;
      });
    },
    [storageKey]
  );

  if (resolvedGroups.length === 0) return null;

  const activeGroupId =
    selectedGroupId !== null &&
    (selectedGroupId === 'ALL' || resolvedGroups.some((g) => g.id === selectedGroupId))
      ? selectedGroupId
      : (resolvedGroups[0]?.id ?? 'ALL');

  const displayedGroups =
    activeGroupId === 'ALL'
      ? resolvedGroups
      : resolvedGroups.filter((g) => g.id === activeGroupId);

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="font-display text-base font-bold tracking-tight text-foreground">
            {title}
          </h2>
          {subtitle && <p className="text-xs text-muted-foreground">{subtitle}</p>}
        </div>

        {resolvedGroups.length > 1 && (
          <div
            className="flex w-full items-center gap-1 overflow-x-auto rounded-lg border border-border bg-muted/40 p-1 sm:w-auto sm:inline-flex"
            role="tablist"
            aria-label="Overview metric groups"
          >
            {resolvedGroups.map((group) => (
              <button
                key={group.id}
                type="button"
                role="tab"
                aria-selected={activeGroupId === group.id}
                onClick={() => setSelectedGroupId(group.id)}
                className={cn(
                  'min-h-[36px] shrink-0 whitespace-nowrap rounded-md px-2.5 py-1 text-xs font-medium transition-colors sm:min-h-0',
                  activeGroupId === group.id
                    ? 'bg-primary text-primary-foreground shadow-sm'
                    : 'text-muted-foreground hover:text-foreground'
                )}
              >
                {group.shortLabel}
              </button>
            ))}
            <button
              type="button"
              role="tab"
              aria-selected={activeGroupId === 'ALL'}
              onClick={() => setSelectedGroupId('ALL')}
              className={cn(
                'min-h-[36px] shrink-0 whitespace-nowrap rounded-md px-2.5 py-1 text-xs font-medium transition-colors sm:min-h-0',
                activeGroupId === 'ALL'
                  ? 'bg-primary text-primary-foreground shadow-sm'
                  : 'text-muted-foreground hover:text-foreground'
              )}
            >
              All Groups
            </button>
          </div>
        )}
      </div>

      <div className="space-y-5">
        {displayedGroups.map((group) => (
          <div key={group.id} className="space-y-2.5">
            <div className="flex items-center justify-between gap-2 border-b border-border/50 pb-1.5">
              <h3 className="min-w-0 truncate text-[11px] font-semibold uppercase tracking-wider text-muted-foreground sm:text-xs">
                <span className="sm:hidden">{group.shortLabel}</span>
                <span className="hidden sm:inline">{group.label}</span>
              </h3>

              <GroupMetricSelector
                groupId={group.id}
                groupLabel={group.label}
                availableCards={group.availableCards}
                selectedIds={group.selectedIds}
                hasCustomSelection={group.hasCustomSelection}
                onToggleCard={handleToggleCard}
                onResetGroup={handleResetGroup}
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 sm:gap-3.5 lg:grid-cols-4 xl:grid-cols-5 lg:gap-4">
              {group.visibleCards.map((card) => (
                <OverviewStatCard
                  key={card.id}
                  title={card.title}
                  value={card.value}
                  categoryLabel={card.categoryLabel}
                  icon={card.icon}
                  to={card.to}
                  tone={card.tone}
                  isLoading={card.isLoading}
                />
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
