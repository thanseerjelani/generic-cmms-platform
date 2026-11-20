/**
 * LocationTypeMatrixEditor Component.
 * Interactive parent-child transition matrix editor for Location Types.
 * Allows administrators to configure permitted hierarchical transitions.
 * Submits the complete verified matrix payload to PUT /api/v1/location-types/transitions.
 */

import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  Check,
  RotateCcw,
  Save,
} from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Alert } from '@/components/feedback/Alert';
import { useLocationTypeMatrixMutation } from '@/features/settings/hooks/useLocationTypeMatrixMutation';
import type {
  LocationType,
  TransitionPair,
} from '@/features/locations/types/location.types';

export interface LocationTypeMatrixEditorProps {
  locationTypes: LocationType[];
  isLoading?: boolean;
}

export const LocationTypeMatrixEditor: React.FC<LocationTypeMatrixEditorProps> = ({
  locationTypes,
  isLoading = false,
}) => {
  // Sort types by sort_order
  const sortedTypes = useMemo(() => {
    return [...locationTypes].sort((a, b) => a.sort_order - b.sort_order);
  }, [locationTypes]);

  // Build initial set of allowed transition keys: "${parent_id}:${child_id}"
  const initialTransitionSet = useMemo(() => {
    const set = new Set<string>();
    sortedTypes.forEach((parent) => {
      parent.allowed_child_type_ids.forEach((childId) => {
        set.add(`${parent.id}:${childId}`);
      });
    });
    return set;
  }, [sortedTypes]);

  // Current active working set of transitions
  const [currentTransitions, setCurrentTransitions] = useState<Set<string>>(
    () => new Set(initialTransitionSet),
  );

  // Sync state whenever underlying server catalogue updates
  useEffect(() => {
    setCurrentTransitions(new Set(initialTransitionSet));
  }, [initialTransitionSet]);

  const [saveSuccessMessage, setSaveSuccessMessage] = useState<string | null>(null);
  const [saveErrorMessage, setSaveErrorMessage] = useState<string | null>(null);

  const mutation = useLocationTypeMatrixMutation({
    onSuccess: () => {
      setSaveSuccessMessage('Location type transition matrix successfully updated and propagated.');
      setSaveErrorMessage(null);
      setTimeout(() => setSaveSuccessMessage(null), 4000);
    },
    onError: (err) => {
      setSaveErrorMessage(err.message || 'Failed to update transition matrix.');
      setSaveSuccessMessage(null);
    },
  });

  // Calculate if there are unsaved modifications
  const hasChanges = useMemo(() => {
    if (currentTransitions.size !== initialTransitionSet.size) return true;
    for (const key of currentTransitions) {
      if (!initialTransitionSet.has(key)) return true;
    }
    return false;
  }, [currentTransitions, initialTransitionSet]);

  // Toggle transition for a cell
  const handleToggle = useCallback((parentId: string, childId: string) => {
    const key = `${parentId}:${childId}`;
    setCurrentTransitions((prev) => {
      const next = new Set(prev);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
    setSaveSuccessMessage(null);
    setSaveErrorMessage(null);
  }, []);

  // Reset to initial server state
  const handleReset = useCallback(() => {
    setCurrentTransitions(new Set(initialTransitionSet));
    setSaveSuccessMessage(null);
    setSaveErrorMessage(null);
  }, [initialTransitionSet]);

  // Save full matrix payload to backend
  const handleSave = useCallback(async () => {
    setSaveSuccessMessage(null);
    setSaveErrorMessage(null);

    const transitions: TransitionPair[] = Array.from(currentTransitions).map((pair) => {
      const [parent_type_id, child_type_id] = pair.split(':');
      return { parent_type_id, child_type_id };
    });

    try {
      await mutation.mutateAsync({ transitions });
    } catch {
      // Handled in onError callback
    }
  }, [currentTransitions, mutation]);

  if (isLoading) {
    return (
      <div className="py-12 text-center flex flex-col items-center justify-center gap-2">
        <div className="h-6 w-6 animate-spin rounded-full border-2 border-primary border-t-transparent" />
        <p className="text-xs text-muted-foreground font-mono">Loading transition matrix...</p>
      </div>
    );
  }

  if (sortedTypes.length === 0) {
    return (
      <div className="p-8 text-center text-xs text-muted-foreground border border-dashed border-border rounded-xl">
        No location types available in the installation catalogue.
      </div>
    );
  }

  return (
    <div className="space-y-4" data-testid="location-type-matrix-editor">
      {/* ── Header Controls ─────────────────────────────────────────────────── */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-bold text-foreground">
              Parent-Child Transition Matrix
            </h3>
            {hasChanges && (
              <span className="font-mono text-[10px] uppercase font-bold px-2 py-0.5 rounded bg-warning/15 text-warning border border-warning/30">
                Unsaved Changes
              </span>
            )}
          </div>
          <p className="text-xs text-muted-foreground mt-0.5">
            Configure permitted hierarchical relationships. Rows represent parent types; columns represent allowed child types.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <Button
            type="button"
            variant="outline"
            size="sm"
            leftIcon={<RotateCcw className="h-3.5 w-3.5" />}
            onClick={handleReset}
            disabled={!hasChanges || mutation.isPending}
          >
            Reset
          </Button>

          <Button
            type="button"
            variant="primary"
            size="sm"
            leftIcon={<Save className="h-3.5 w-3.5" />}
            onClick={handleSave}
            disabled={!hasChanges || mutation.isPending}
            isLoading={mutation.isPending}
            data-testid="save-matrix-btn"
          >
            Save Transitions
          </Button>
        </div>
      </div>

      {/* Notifications */}
      {saveSuccessMessage && (
        <Alert type="success" title="Transitions Saved" data-testid="matrix-save-success">
          {saveSuccessMessage}
        </Alert>
      )}

      {saveErrorMessage && (
        <Alert type="error" title="Update Failed" data-testid="matrix-save-error">
          {saveErrorMessage}
        </Alert>
      )}

      {/* ── Interactive Matrix Table ────────────────────────────────────────── */}
      <div className="overflow-x-auto rounded-xl border border-border bg-card shadow-xs">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="bg-muted/70 text-muted-foreground border-b border-border">
              <th className="py-3 px-3 min-w-[200px] sticky left-0 bg-card z-20 border-r border-border font-medium">
                <span className="text-[10px] uppercase font-mono tracking-wider">
                  Parent Type ↓ \ Child Type →
                </span>
              </th>
              {sortedTypes.map((child) => (
                <th
                  key={child.id}
                  className="py-3 px-3 text-center min-w-[100px] border-r border-border/60 last:border-r-0 font-medium"
                >
                  <div className="font-semibold text-foreground truncate">{child.name}</div>
                  <div className="font-mono text-[10px] text-muted-foreground">{child.code}</div>
                </th>
              ))}
              <th className="py-3 px-3 text-center min-w-[100px] font-medium text-[10px] uppercase font-mono">
                Allowed Children
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {sortedTypes.map((parent) => {
              // Count allowed children for this parent row
              const allowedChildrenCount = sortedTypes.filter((child) =>
                currentTransitions.has(`${parent.id}:${child.id}`),
              ).length;

              return (
                <tr key={parent.id} className="hover:bg-muted/20 transition-colors">
                  {/* Row Header (Parent Type) */}
                  <td className="py-2.5 px-3 sticky left-0 bg-card z-10 border-r border-border">
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-medium text-foreground truncate">{parent.name}</div>
                        <div className="flex items-center gap-1.5 mt-0.5">
                          <span className="font-mono text-[10px] text-muted-foreground">
                            {parent.code}
                          </span>
                          {parent.is_root_type && (
                            <span
                              className="font-mono text-[9px] px-1 py-0.2 rounded bg-primary/10 text-primary border border-primary/20"
                              title="Can exist as an installation root without a parent"
                            >
                              ROOT
                            </span>
                          )}
                          {parent.is_site_level && (
                            <span
                              className="font-mono text-[9px] px-1 py-0.2 rounded bg-muted text-muted-foreground border border-border"
                              title="Designates a physical site boundary"
                            >
                              SITE
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  </td>

                  {/* Transition Checkbox Cells */}
                  {sortedTypes.map((child) => {
                    const isAllowed = currentTransitions.has(`${parent.id}:${child.id}`);
                    const cellTestId = `matrix-cell-${parent.code}-${child.code}`;

                    return (
                      <td
                        key={child.id}
                        className="py-2 px-3 text-center border-r border-border/60 last:border-r-0"
                      >
                        <label
                          className={`inline-flex items-center justify-center h-7 w-7 rounded cursor-pointer transition-colors ${
                            isAllowed
                              ? 'bg-primary/10 text-primary hover:bg-primary/20'
                              : 'bg-muted/40 text-transparent hover:bg-muted/80 hover:text-muted-foreground/40'
                          }`}
                          title={`${parent.name} → ${child.name}: ${isAllowed ? 'Allowed' : 'Disallowed'}`}
                        >
                          <input
                            type="checkbox"
                            checked={isAllowed}
                            onChange={() => handleToggle(parent.id, child.id)}
                            className="sr-only"
                            aria-label={`Allow ${parent.name} to have child ${child.name}`}
                            data-testid={cellTestId}
                          />
                          <Check className={`h-4 w-4 ${isAllowed ? 'opacity-100' : 'opacity-0'}`} />
                        </label>
                      </td>
                    );
                  })}

                  {/* Row Summary */}
                  <td className="py-2 px-3 text-center font-mono font-medium text-muted-foreground">
                    <span
                      className={`inline-block px-1.5 py-0.5 rounded text-[11px] ${
                        allowedChildrenCount > 0
                          ? 'bg-muted text-foreground'
                          : 'bg-destructive/10 text-destructive'
                      }`}
                    >
                      {allowedChildrenCount}
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
};
