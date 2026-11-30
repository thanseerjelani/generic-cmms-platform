/**
 * Asset Master Page Header combining title, subtitle, and top action toolbar.
 */

import React from 'react';
import { Boxes } from 'lucide-react';
import {
  AssetMasterToolbar,
  type AssetMasterToolbarProps,
} from '@/features/assets/components/AssetMasterToolbar';

export type AssetMasterHeaderProps = AssetMasterToolbarProps;

export const AssetMasterHeader: React.FC<AssetMasterHeaderProps> = (toolbarProps) => {
  return (
    <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
      <div>
        <div className="flex items-center gap-2">
          <h1 className="font-display text-xl font-bold tracking-tight text-foreground sm:text-2xl">
            Asset Master
          </h1>
          <span className="inline-flex items-center gap-1 rounded-md border border-border bg-muted px-2 py-0.5 font-mono text-[11px] text-muted-foreground">
            <Boxes className="h-3 w-3" aria-hidden="true" />
            Register
          </span>
        </div>
        <p className="mt-0.5 text-xs text-muted-foreground">
          Manage and monitor your enterprise assets across physical locations and categories.
        </p>
      </div>

      <AssetMasterToolbar {...toolbarProps} />
    </div>
  );
};
