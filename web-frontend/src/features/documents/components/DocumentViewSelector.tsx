/**
 * Three-mode Display View Selector (Table, Grid, Category) for Documents,
 * matching Asset Master's view selector pattern.
 */

import React from 'react';
import { LayoutGrid, List, Tag } from 'lucide-react';

export type DocumentViewMode = 'table' | 'grid' | 'category';

const VIEW_MODES: ReadonlyArray<{
  id: DocumentViewMode;
  label: string;
  Icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'table', label: 'Table', Icon: List },
  { id: 'grid', label: 'Grid', Icon: LayoutGrid },
  { id: 'category', label: 'Category', Icon: Tag },
];

export interface DocumentViewSelectorProps {
  value: DocumentViewMode;
  onChange: (mode: DocumentViewMode) => void;
}

export const DocumentViewSelector: React.FC<DocumentViewSelectorProps> = ({
  value,
  onChange,
}) => {
  return (
    <div
      role="tablist"
      aria-label="Document display modes"
      className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-border bg-muted/60 p-1"
      data-testid="document-view-selector"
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
            data-testid={`doc-view-mode-${id}`}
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
