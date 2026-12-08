/**
 * Quick Inspect Modal when clicking a machine in the Isometric Floor View.
 * Reuses shared Modal, Button, and AssetStatusBadge primitives.
 */

import React from 'react';
import { ArrowUpRight, Layers, MapPin, Wrench, X } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { AssetStatusBadge } from '@/features/assets/components/AssetStatusBadge';
import type { IsometricMachineNode } from '@/features/location-isometric/types/isometric.types';

export interface IsometricAssetModalProps {
  machine: IsometricMachineNode | null;
  isOpen: boolean;
  onClose: () => void;
  onOpenAssetDetails: (assetId: string) => void;
}

export const IsometricAssetModal: React.FC<IsometricAssetModalProps> = ({
  machine,
  isOpen,
  onClose,
  onOpenAssetDetails,
}) => {
  if (!machine) return null;

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      className="max-w-lg"
      data-testid="iso-asset-inspect-modal"
    >
      <div className="flex items-start justify-between gap-3 border-b border-border pb-3">
        <div className="flex items-start gap-3 min-w-0">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg border border-border bg-muted/40 p-1">
            <img
              src={machine.imageUrl}
              alt={machine.name}
              className="h-full w-full object-contain"
            />
          </div>
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-xs font-bold text-primary">
                {machine.assetCode}
              </span>
              <AssetStatusBadge status={machine.status} />
            </div>
            <h2 className="font-display text-base font-bold text-foreground truncate">
              {machine.name}
            </h2>
          </div>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Close machine inspect dialog"
          className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
        <div className="rounded-md border border-border bg-muted/30 p-2.5 space-y-1">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            <MapPin className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
            <span>Assigned Location</span>
          </div>
          <p className="font-medium text-foreground">{machine.locationName}</p>
          {machine.locationCode && (
            <p className="font-mono text-[11px] text-muted-foreground">
              {machine.locationCode}
            </p>
          )}
        </div>

        <div className="rounded-md border border-border bg-muted/30 p-2.5 space-y-1">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            <Layers className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
            <span>Classification</span>
          </div>
          <p className="font-medium text-foreground">
            {machine.categoryName ?? 'Uncategorized'}
          </p>
          <p className="font-mono text-[11px] text-muted-foreground">
            {machine.assetLevel}
            {machine.criticalityRating ? ` • ${machine.criticalityRating}` : ''}
          </p>
        </div>
      </div>

      <div className="rounded-md border border-border bg-muted/20 p-3 space-y-2">
        <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
          <Wrench className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Equipment Metadata</span>
        </div>
        <div className="grid grid-cols-3 gap-2 text-xs">
          <div>
            <span className="block text-[10px] uppercase text-muted-foreground">
              Manufacturer
            </span>
            <span className="font-medium text-foreground">
              {machine.manufacturer || '—'}
            </span>
          </div>
          <div>
            <span className="block text-[10px] uppercase text-muted-foreground">Model</span>
            <span className="font-medium text-foreground">{machine.model || '—'}</span>
          </div>
          <div>
            <span className="block text-[10px] uppercase text-muted-foreground">
              Serial No.
            </span>
            <span className="font-mono text-[11px] text-foreground">
              {machine.serialNumber || '—'}
            </span>
          </div>
        </div>
      </div>

      <div className="flex items-center justify-end gap-2 pt-1">
        <Button variant="outline" size="sm" onClick={onClose}>
          Close
        </Button>
        <Button
          variant="primary"
          size="sm"
          onClick={() => onOpenAssetDetails(machine.id)}
          rightIcon={<ArrowUpRight className="h-3.5 w-3.5" />}
          data-testid="iso-open-asset-details-btn"
        >
          Open Full Asset Details
        </Button>
      </div>
    </Modal>
  );
};
