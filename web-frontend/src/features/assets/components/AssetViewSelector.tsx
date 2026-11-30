/**
 * Five-mode Display View Selector (List, Grid, Category, Level, Location).
 */

import React from 'react';
import { Layers, LayoutGrid, List, MapPin, Tag } from 'lucide-react';
import type { AssetViewMode } from '@/features/assets/types/asset.types';

const VIEW_MODES: ReadonlyArray<{
  id: AssetViewMode;
  label: string;
  Icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'list', label: 'List', Icon: List },
  { id: 'grid', label: 'Grid', Icon: LayoutGrid },
  { id: 'category', label: 'Category', Icon: Tag },
  { id: 'level', label: 'Level', Icon: Layers },
  { id: 'location', label: 'Location', Icon: MapPin },
];

export interface AssetViewSelectorProps {
  value: AssetViewMode;
  onChange: (mode: AssetViewMode) => void;
}

export const AssetViewSelector: React.FC<AssetViewSelectorProps> = ({ value, onChange }) => {
  return (
    <div
      role="tablist"
      aria-label="Asset display modes"
      className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-border bg-muted/60 p-1"
      data-testid="asset-view-selector"
    >
      {VIEW_MODES.map(({ id, label, Icon }) => {
        const isActive = value === id;
        return (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={isActive}
            onClick={() => onChange(id)}
            data-testid={`view-mode-${id}`}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
              isActive
                ? 'bg-primary text-primary-foreground shadow-sm'
                : 'text-muted-foreground hover:bg-background hover:text-foreground'
            }`}
          >
            <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{label}</span>
          </button>
        );
      })}
    </div>
  );
};
