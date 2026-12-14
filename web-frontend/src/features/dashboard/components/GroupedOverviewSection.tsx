import { useState } from 'react';

import { cn } from '@/lib/utils';
import type { OverviewStatCardProps } from './OverviewStatCard';
import { OverviewStatCard } from './OverviewStatCard';

export interface OverviewCardGroup {
  id: string;
  label: string;
  shortLabel: string;
  cards: Array<OverviewStatCardProps & { id: string; visible: boolean }>;
}

interface GroupedOverviewSectionProps {
  title: string;
  subtitle?: string;
  groups: OverviewCardGroup[];
}

export function GroupedOverviewSection({
  title,
  subtitle,
  groups,
}: GroupedOverviewSectionProps) {
  const [selectedGroupId, setSelectedGroupId] = useState<string>('ALL');

  const visibleGroups = groups
    .map((group) => ({
      ...group,
      visibleCards: group.cards.filter((card) => card.visible),
    }))
    .filter((group) => group.visibleCards.length > 0);

  if (visibleGroups.length === 0) return null;

  const displayedGroups =
    selectedGroupId === 'ALL'
      ? visibleGroups
      : visibleGroups.filter((g) => g.id === selectedGroupId);

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="font-display text-base font-bold tracking-tight text-foreground">
            {title}
          </h2>
          {subtitle && <p className="text-xs text-muted-foreground">{subtitle}</p>}
        </div>

        {visibleGroups.length > 1 && (
          <div
            className="inline-flex flex-wrap rounded-lg border border-border bg-muted/40 p-1"
            role="tablist"
            aria-label="Overview metric groups"
          >
            <button
              type="button"
              role="tab"
              aria-selected={selectedGroupId === 'ALL'}
              onClick={() => setSelectedGroupId('ALL')}
              className={cn(
                'rounded-md px-2.5 py-1 text-xs font-medium transition-colors',
                selectedGroupId === 'ALL'
                  ? 'bg-primary text-primary-foreground shadow-sm'
                  : 'text-muted-foreground hover:text-foreground'
              )}
            >
              All Groups
            </button>
            {visibleGroups.map((group) => (
              <button
                key={group.id}
                type="button"
                role="tab"
                aria-selected={selectedGroupId === group.id}
                onClick={() => setSelectedGroupId(group.id)}
                className={cn(
                  'rounded-md px-2.5 py-1 text-xs font-medium transition-colors',
                  selectedGroupId === group.id
                    ? 'bg-primary text-primary-foreground shadow-sm'
                    : 'text-muted-foreground hover:text-foreground'
                )}
              >
                {group.shortLabel}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="space-y-5">
        {displayedGroups.map((group) => (
          <div key={group.id} className="space-y-2.5">
            <div className="flex items-center justify-between border-b border-border/50 pb-1.5">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                {group.label}
              </h3>
              <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                {group.visibleCards.length} metrics
              </span>
            </div>

            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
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
