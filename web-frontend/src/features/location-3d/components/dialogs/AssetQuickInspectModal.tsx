/**
 * Quick Asset Inspection Modal opened when clicking a 3D machine/asset on the floor.
 * Reuses shared Modal, Button, and Asset badges with Adaptive Telemetry tokens.
 */

import React from 'react';
import { ArrowUpRight, Box, MapPin, Tag, Wrench, X } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import {
  AssetCriticalityBadge,
  AssetLevelBadge,
  AssetStatusBadge,
} from '@/features/assets/components/AssetStatusBadge';
import type { AssetNode3D } from '@/features/location-3d/types/location-3d.types';

export interface AssetQuickInspectModalProps {
  asset: AssetNode3D | null;
  isOpen: boolean;
  onClose: () => void;
  onOpenAssetDetails: (assetId: string) => void;
}

export const AssetQuickInspectModal: React.FC<AssetQuickInspectModalProps> = ({
  asset,
  isOpen,
  onClose,
  onOpenAssetDetails,
}) => {
  if (!asset) return null;

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      className="max-w-lg"
      data-testid="asset-quick-inspect-modal"
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-3 border-b border-border pb-3">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 rounded border border-border bg-muted px-2 py-0.5 font-mono text-[11px] font-semibold text-foreground">
              <Box className="h-3 w-3 text-primary" aria-hidden="true" />
              {asset.assetCode}
            </span>
            <AssetStatusBadge status={asset.status} />
            <AssetCriticalityBadge criticality={asset.criticalityRating} />
          </div>
          <h2 className="font-display text-lg font-bold tracking-tight text-foreground truncate">
            {asset.name}
          </h2>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Close asset inspection dialog"
          className="rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Metadata Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
        <div className="rounded-lg border border-border bg-muted/40 p-3 space-y-1">
          <span className="flex items-center gap-1 text-[11px] font-medium text-muted-foreground">
            <MapPin className="h-3 w-3" aria-hidden="true" />
            Assigned Location
          </span>
          <p className="font-medium text-foreground">{asset.locationName}</p>
          {asset.locationCode && (
            <p className="font-mono text-[11px] text-muted-foreground">{asset.locationCode}</p>
          )}
        </div>

        <div className="rounded-lg border border-border bg-muted/40 p-3 space-y-1">
          <span className="flex items-center gap-1 text-[11px] font-medium text-muted-foreground">
            <Tag className="h-3 w-3" aria-hidden="true" />
            Classification
          </span>
          <p className="font-medium text-foreground">
            {asset.categoryName ?? 'Uncategorized'}
          </p>
          <div className="pt-0.5">
            <AssetLevelBadge level={asset.assetLevel} />
          </div>
        </div>

        <div className="rounded-lg border border-border bg-muted/40 p-3 space-y-1 sm:col-span-2">
          <span className="flex items-center gap-1 text-[11px] font-medium text-muted-foreground">
            <Wrench className="h-3 w-3" aria-hidden="true" />
            Equipment Details
          </span>
          <div className="grid grid-cols-3 gap-2 pt-1">
            <div>
              <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
                Manufacturer
              </p>
              <p className="font-medium text-foreground truncate">
                {asset.manufacturer || '—'}
              </p>
            </div>
            <div>
              <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
                Model
              </p>
              <p className="font-medium text-foreground truncate">{asset.model || '—'}</p>
            </div>
            <div>
              <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
                Serial No.
              </p>
              <p className="font-mono text-foreground truncate">
                {asset.serialNumber || '—'}
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Footer Actions */}
      <div className="flex items-center justify-end gap-2 border-t border-border pt-3">
        <Button variant="outline" size="sm" onClick={onClose}>
          Close
        </Button>
        <Button
          variant="primary"
          size="sm"
          onClick={() => onOpenAssetDetails(asset.id)}
          rightIcon={<ArrowUpRight className="h-3.5 w-3.5" />}
          data-testid="open-full-asset-details-btn"
        >
          Open Full Asset Details
        </Button>
      </div>
    </Modal>
  );
};
