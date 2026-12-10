/**
 * AssetHierarchyCard — Recursive Parent-Child Asset Hierarchy presentation (Scope D).
 * Renders direct parent, ancestry chain, direct children, and descendant tree
 * with readable visual hierarchy and links to accessible related asset details.
 */

import React from 'react';
import { Link } from 'react-router-dom';
import {
  ChevronRight,
  CornerDownRight,
  FolderTree,
  GitFork,
  Loader2,
  Network,
} from 'lucide-react';
import { Alert } from '@/components/feedback/Alert';
import { Button } from '@/components/ui/Button';
import { AssetLevelBadge, AssetStatusBadge } from '@/features/assets/components/AssetStatusBadge';
import { extractApiErrorMessage } from '@/features/assets/utils/asset-view.utils';
import type {
  AssetDetail,
  AssetHierarchyNode,
  AssetLevel,
  AssetStatus,
} from '@/features/assets/types/asset.types';

export interface AssetHierarchyCardProps {
  currentAsset: AssetDetail;
  ancestry: AssetHierarchyNode[];
  descendants: AssetHierarchyNode[];
  isLoading: boolean;
  isError: boolean;
  error: unknown;
  onRetry: () => void;
}

export const AssetHierarchyCard: React.FC<AssetHierarchyCardProps> = ({
  currentAsset,
  ancestry,
  descendants,
  isLoading,
  isError,
  error,
  onRetry,
}) => {
  const directChildren = currentAsset.children || [];
  const hasParent = Boolean(currentAsset.parent) || ancestry.length > 0;
  const hasChildren = directChildren.length > 0 || descendants.length > 0;

  return (
    <section
      className="space-y-5 rounded-lg border border-border bg-card p-5 shadow-card"
      data-testid="card-asset-hierarchy"
    >
      {/* Card Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
        <div className="flex items-center gap-2">
          <div className="flex h-7 w-7 items-center justify-center rounded-md border border-primary/30 bg-primary/10 text-primary">
            <Network className="h-4 w-4" aria-hidden="true" />
          </div>
          <div>
            <h2 className="font-display text-base font-bold text-foreground">Asset Hierarchy</h2>
            <p className="text-xs text-muted-foreground">
              Equipment parent-child relationships and system sub-assemblies
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 text-xs">
          <span className="text-muted-foreground">Classification:</span>
          {hasParent && hasChildren && (
            <span className="font-medium text-foreground">Intermediate Node</span>
          )}
          {!hasParent && hasChildren && (
            <span className="font-medium text-primary">Root System</span>
          )}
          {hasParent && !hasChildren && (
            <span className="font-medium text-foreground">Leaf Component</span>
          )}
          {!hasParent && !hasChildren && (
            <span className="italic text-muted-foreground">Standalone Asset</span>
          )}
        </div>
      </div>

      {isLoading ? (
        <div
          className="flex items-center justify-center gap-2 py-10 text-xs text-muted-foreground"
          data-testid="hierarchy-loading"
        >
          <Loader2 className="h-4 w-4 animate-spin" />
          <span>Loading asset hierarchy...</span>
        </div>
      ) : isError ? (
        <div data-testid="hierarchy-error">
          <Alert type="error" title="Could not load hierarchy">
            <div className="flex items-center justify-between gap-3">
              <span>{extractApiErrorMessage(error)}</span>
              <Button type="button" variant="outline" size="sm" onClick={onRetry}>
                Retry
              </Button>
            </div>
          </Alert>
        </div>
      ) : (
        <div className="space-y-6">
          {/* ── 1. Ancestry Breadcrumbs / Chain ───────────────────────────── */}
          <div className="space-y-2">
            <h3 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
              Parent Ancestry Chain
            </h3>

            {ancestry.length === 0 ? (
              <div
                className="rounded-md border border-border bg-muted/20 p-3 text-xs text-muted-foreground italic"
                data-testid="hierarchy-no-parent"
              >
                Root Asset — This asset has no parent assigned in the equipment hierarchy.
              </div>
            ) : (
              <div
                className="flex flex-wrap items-center gap-1.5 rounded-md border border-border bg-muted/30 p-3 text-xs"
                data-testid="hierarchy-ancestry-chain"
              >
                {ancestry.map((node, idx) => (
                  <React.Fragment key={node.id}>
                    {idx > 0 && (
                      <ChevronRight className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                    )}
                    <Link
                      to={`/assets/${encodeURIComponent(node.asset_code)}`}
                      className="inline-flex items-center gap-1.5 rounded border border-border bg-card px-2 py-1 text-xs font-medium text-foreground hover:border-primary/50 hover:text-primary transition-colors"
                      data-testid={`ancestry-node-${node.id}`}
                    >
                      <FolderTree className="h-3 w-3 text-muted-foreground" />
                      <span>{node.name}</span>
                      <span className="font-mono text-[11px] text-muted-foreground">
                        ({node.asset_code})
                      </span>
                    </Link>
                  </React.Fragment>
                ))}

                <ChevronRight className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                <span
                  className="inline-flex items-center gap-1.5 rounded border border-primary/40 bg-primary/10 px-2 py-1 text-xs font-bold text-primary"
                  data-testid="ancestry-current-node"
                >
                  <span>{currentAsset.name}</span>
                  <span className="font-mono text-[11px]">({currentAsset.asset_code})</span>
                  <span className="text-[10px] uppercase font-semibold text-primary">Current</span>
                </span>
              </div>
            )}
          </div>

          {/* ── 2. Direct Children & Sub-Assemblies ───────────────────────── */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                Direct Child Assets ({directChildren.length})
              </h3>
            </div>

            {directChildren.length === 0 ? (
              <div
                className="rounded-md border border-border bg-muted/20 p-3 text-xs text-muted-foreground italic"
                data-testid="hierarchy-no-children"
              >
                Leaf Asset — No child assets are attached under this asset.
              </div>
            ) : (
              <div
                className="divide-y divide-border rounded-md border border-border"
                data-testid="hierarchy-children-list"
              >
                {directChildren.map((child) => (
                  <div
                    key={child.id}
                    className="flex flex-wrap items-center justify-between gap-3 bg-card p-3 hover:bg-muted/20 transition-colors"
                    data-testid={`child-asset-row-${child.id}`}
                  >
                    <div className="flex items-center gap-2.5">
                      <CornerDownRight className="h-4 w-4 text-muted-foreground shrink-0" />
                      <div>
                        <Link
                          to={`/assets/${encodeURIComponent(child.asset_code)}`}
                          className="font-medium text-xs text-foreground hover:text-primary hover:underline"
                          data-testid={`child-link-${child.id}`}
                        >
                          {child.name}
                        </Link>
                        <div className="font-mono text-[11px] text-muted-foreground">
                          {child.asset_code}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <AssetLevelBadge level={child.asset_level as AssetLevel} />
                      <AssetStatusBadge status={child.status as AssetStatus} />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* ── 3. Full Descendants Tree (when deep hierarchy exists) ──────── */}
          {descendants.length > directChildren.length && (
            <div className="space-y-2 pt-2 border-t border-border">
              <h3 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                Full Descendant Tree ({descendants.length} Total Nodes)
              </h3>

              <div
                className="space-y-1 rounded-md border border-border bg-muted/10 p-3 text-xs"
                data-testid="hierarchy-descendants-tree"
              >
                {descendants.map((node) => (
                  <div
                    key={node.id}
                    className="flex items-center gap-2 py-1 text-foreground"
                    style={{ paddingLeft: `${Math.max(0, (node.depth || 1) - 1) * 20}px` }}
                    data-testid={`descendant-tree-node-${node.id}`}
                  >
                    <GitFork className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                    <Link
                      to={`/assets/${encodeURIComponent(node.asset_code)}`}
                      className="font-medium hover:text-primary hover:underline"
                    >
                      {node.name}
                    </Link>
                    <span className="font-mono text-[11px] text-muted-foreground">
                      ({node.asset_code})
                    </span>
                    <AssetLevelBadge level={node.asset_level as AssetLevel} />
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
};

