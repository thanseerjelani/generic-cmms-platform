/**
 * Section 1 Card: Basic Information (Asset Identity + Location, Parent Asset & Description).
 */

import React from 'react';
import { Box, ChevronRight, Lock, MapPin, Pencil, X } from 'lucide-react';
import type { UseFormRegister, FieldErrors } from 'react-hook-form';
import {
  ASSET_LEVEL_OPTIONS,
  ASSET_STATUS_OPTIONS,
} from '@/features/assets/utils/asset-view.utils';
import type { AssetFormValues } from '@/features/assets/schemas/asset-form.schema';
import type {
  AssetCategory,
  AssetCategorySummary,
  AssetLocationSummary,
  AssetParentSummary,
  AssetStatus,
} from '@/features/assets/types/asset.types';
import type { OrganizationSettings } from '@/types/api';

export interface BasicInfoCardProps {
  mode: 'create' | 'edit';
  assetCode?: string;
  register: UseFormRegister<AssetFormValues>;
  errors: FieldErrors<AssetFormValues>;
  nameValue: string;
  statusValue: AssetStatus;
  originalStatus?: AssetStatus;
  categoryIdValue: string;
  categories: AssetCategory[];
  originalCategory?: AssetCategorySummary | null;
  canManageCategories: boolean;
  onOpenCategoryManager: () => void;
  selectedLocation: AssetLocationSummary | null;
  canReadLocations: boolean;
  onOpenLocationPicker: () => void;
  onClearLocation: () => void;
  organizationSettings?: OrganizationSettings;
  selectedParent: AssetParentSummary | null;
  onOpenParentPicker: () => void;
  onClearParent: () => void;
}

export const BasicInfoCard: React.FC<BasicInfoCardProps> = ({
  mode,
  assetCode,
  register,
  errors,
  nameValue,
  statusValue,
  originalStatus,
  categories,
  originalCategory,
  canManageCategories,
  onOpenCategoryManager,
  selectedLocation,
  canReadLocations,
  onOpenLocationPicker,
  onClearLocation,
  organizationSettings,
  selectedParent,
  onOpenParentPicker,
  onClearParent,
}) => {
  const showArchivedOriginalCategory =
    mode === 'edit' &&
    originalCategory !== null &&
    originalCategory !== undefined &&
    !categories.some((c) => c.id === originalCategory.id);

  const statusChangedInEdit = mode === 'edit' && originalStatus && statusValue !== originalStatus;
  const trimmedNameLength = nameValue.trim().length;

  return (
    <section
      className="space-y-6 rounded-lg border border-border bg-card p-5 shadow-card"
      data-testid="card-basic-information"
    >
      {/* Card Title */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-md border border-info/30 bg-info/10 text-info">
            <Box className="h-4 w-4" aria-hidden="true" />
          </div>
          <h2 className="font-display text-base font-bold tracking-tight text-foreground">
            Basic Information
          </h2>
        </div>

        {mode === 'edit' && assetCode && (
          <div
            className="inline-flex items-center gap-1.5 rounded-md border border-border bg-muted/50 px-2.5 py-1 text-xs"
            data-testid="asset-code-readonly"
          >
            <Lock className="h-3 w-3 text-muted-foreground" aria-hidden="true" />
            <span className="text-muted-foreground">Asset Code:</span>
            <span className="font-mono font-semibold tabular-nums text-foreground">
              {assetCode}
            </span>
          </div>
        )}
      </div>

      {/* Sub-section 1: Asset Identity */}
      <div className="space-y-4">
        <div className="border-l-2 border-primary pl-3">
          <h3 className="text-sm font-semibold text-foreground">Asset Identity</h3>
          <p className="text-xs text-muted-foreground">
            Core information to identify this asset
            {mode === 'create'
              ? ' · Enter a custom Asset Code or leave blank to auto-generate'
              : ''}
          </p>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {mode === 'create' && (
            <div className="space-y-1.5 md:col-span-2">
              <label htmlFor="asset-code-input" className="text-xs font-medium text-foreground">
                Asset Code <span className="text-muted-foreground font-normal">(optional)</span>
              </label>
              <input
                id="asset-code-input"
                type="text"
                maxLength={40}
                placeholder="Leave blank to auto-generate (e.g., ASSET-000001)"
                aria-invalid={Boolean(errors.asset_code)}
                data-testid="asset-code-input"
                {...register('asset_code')}
                className={`h-10 w-full rounded-md border bg-background px-3 font-mono text-sm text-foreground placeholder:font-sans placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                  errors.asset_code ? 'border-destructive' : 'border-input'
                }`}
              />
              {errors.asset_code && (
                <p className="text-xs text-destructive" data-testid="asset-code-error">
                  {errors.asset_code.message}
                </p>
              )}
            </div>
          )}

          {/* Asset Name */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label htmlFor="asset-name-input" className="text-xs font-medium text-foreground">
                Asset Name <span className="text-destructive">*</span>
              </label>
              <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                {trimmedNameLength}/180
              </span>
            </div>
            <input
              id="asset-name-input"
              type="text"
              maxLength={180}
              placeholder="Enter asset name"
              aria-invalid={Boolean(errors.name)}
              data-testid="asset-name-input"
              {...register('name')}
              className={`h-10 w-full rounded-md border bg-background px-3 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                errors.name ? 'border-destructive' : 'border-input'
              }`}
            />
            {errors.name && (
              <p className="text-xs text-destructive" data-testid="asset-name-error">
                {errors.name.message}
              </p>
            )}
          </div>

          {/* Asset Category + Manage Icon */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label
                htmlFor="asset-category-select"
                className="inline-flex items-center gap-1.5 text-xs font-medium text-foreground"
              >
                <span>Asset Category</span>
                {canManageCategories && (
                  <button
                    type="button"
                    onClick={onOpenCategoryManager}
                    aria-label="Manage Asset Categories"
                    title="Manage Asset Categories"
                    data-testid="manage-categories-btn"
                    className="inline-flex h-5 w-5 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-muted hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                )}
              </label>
            </div>
            <select
              id="asset-category-select"
              data-testid="asset-category-select"
              {...register('category_id')}
              className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <option value="">Unassigned</option>
              {showArchivedOriginalCategory && (
                <option value={originalCategory.id}>{originalCategory.name} (Archived)</option>
              )}
              {categories.map((cat) => (
                <option key={cat.id} value={cat.id}>
                  {cat.name}
                </option>
              ))}
            </select>
            {showArchivedOriginalCategory && (
              <p className="text-[11px] text-warning">
                Assigned category is archived and preserved. Select another category only if
                reclassifying.
              </p>
            )}
          </div>

          {/* Asset Level */}
          <div className="space-y-1.5">
            <label
              htmlFor="asset-level-select"
              className="block text-xs font-medium text-foreground"
            >
              Asset Level
            </label>
            <select
              id="asset-level-select"
              data-testid="asset-level-select"
              {...register('asset_level')}
              className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {ASSET_LEVEL_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          {/* Asset Status */}
          <div className="space-y-1.5">
            <label
              htmlFor="asset-status-select"
              className="block text-xs font-medium text-foreground"
            >
              Asset Status
            </label>
            <select
              id="asset-status-select"
              data-testid="asset-status-select"
              {...register('status')}
              className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {ASSET_STATUS_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Conditional Status Change Reason on Edit */}
        {statusChangedInEdit && (
          <div
            className="space-y-1.5 rounded-md border border-info/30 bg-info/5 p-3"
            data-testid="status-change-reason-wrapper"
          >
            <label
              htmlFor="status-change-reason-input"
              className="block text-xs font-medium text-foreground"
            >
              Status Change Reason (Recorded in Asset Status History)
            </label>
            <input
              id="status-change-reason-input"
              type="text"
              maxLength={500}
              placeholder="Optional reason for changing operational status"
              data-testid="status-change-reason-input"
              {...register('status_change_reason')}
              className="h-9 w-full rounded-md border border-input bg-background px-3 text-xs text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
          </div>
        )}
      </div>

      {/* Sub-section 2: Location, Parent Asset & Description */}
      <div className="space-y-4 border-t border-border/70 pt-5">
        <div className="border-l-2 border-primary pl-3">
          <h3 className="text-sm font-semibold text-foreground">
            Location, Parent Asset &amp; Description
          </h3>
          <p className="text-xs text-muted-foreground">
            Where this asset is located, its hierarchical parent, and technical overview
          </p>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {/* Physical Location Picker (Reused LocationPicker modal) */}
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-foreground">
              Location{' '}
              {organizationSettings?.mandatory_site_for_assets ? (
                <span className="text-destructive">*</span>
              ) : (
                '(Optional)'
              )}
              {organizationSettings?.mandatory_site_for_assets && (
                <span className="ml-1 font-normal text-warning">· Required by org policy</span>
              )}
            </label>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={!canReadLocations}
                onClick={onOpenLocationPicker}
                data-testid="select-location-btn"
                className={`flex h-10 min-w-0 flex-1 items-center justify-between gap-2 rounded-md border bg-background px-3 text-left text-sm transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-60 ${
                  errors.location_id ? 'border-destructive' : 'border-input'
                }`}
              >
                <span className="inline-flex min-w-0 items-center gap-2">
                  <MapPin className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                  {selectedLocation ? (
                    <span className="truncate text-foreground">
                      {selectedLocation.name}{' '}
                      <span className="font-mono text-xs text-muted-foreground">
                        ({selectedLocation.location_code})
                      </span>
                    </span>
                  ) : (
                    <span className="truncate text-muted-foreground">No Location Selected</span>
                  )}
                </span>
                <ChevronRight
                  className="h-4 w-4 shrink-0 text-muted-foreground"
                  aria-hidden="true"
                />
              </button>
              {selectedLocation && canReadLocations && (
                <button
                  type="button"
                  onClick={onClearLocation}
                  aria-label="Clear selected location"
                  data-testid="clear-location-btn"
                  className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-md border border-input bg-background text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
            {errors.location_id && (
              <p className="text-xs text-destructive" data-testid="asset-location-error">
                {errors.location_id.message}
              </p>
            )}
            <p className="text-[11px] text-muted-foreground">
              {!canReadLocations
                ? 'Location selection requires locations.read permission.'
                : 'Assign this asset to a leaf location only (child node with no sub-locations)'}
            </p>
          </div>

          {/* Parent Asset Picker */}
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-foreground">
              Parent Asset (Optional)
            </label>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={onOpenParentPicker}
                data-testid="select-parent-asset-btn"
                className="flex h-10 min-w-0 flex-1 items-center justify-between gap-2 rounded-md border border-input bg-background px-3 text-left text-sm transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {selectedParent ? (
                  <span className="truncate text-foreground">
                    {selectedParent.name}{' '}
                    <span className="font-mono text-xs text-muted-foreground">
                      ({selectedParent.asset_code})
                    </span>
                  </span>
                ) : (
                  <span className="truncate text-muted-foreground">Select parent asset...</span>
                )}
                <ChevronRight
                  className="h-4 w-4 shrink-0 text-muted-foreground"
                  aria-hidden="true"
                />
              </button>
              {selectedParent && (
                <button
                  type="button"
                  onClick={onClearParent}
                  aria-label="Clear selected parent asset"
                  data-testid="clear-parent-asset-btn"
                  className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-md border border-input bg-background text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
            {errors.location_id && (
              <p className="text-xs text-destructive" data-testid="asset-location-error">
                {errors.location_id.message}
              </p>
            )}
            <p className="text-[11px] text-muted-foreground">
              Select a parent asset (independent of Asset Level or physical Location)
            </p>
          </div>
        </div>

        {/* Description & Technical Specifications */}
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="space-y-1.5">
            <label
              htmlFor="asset-description-input"
              className="block text-xs font-medium text-foreground"
            >
              Description
            </label>
            <textarea
              id="asset-description-input"
              rows={3}
              placeholder="Enter asset description"
              data-testid="asset-description-input"
              {...register('description')}
              className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="asset-tech-specs-input"
              className="block text-xs font-medium text-foreground"
            >
              Technical Specifications
            </label>
            <textarea
              id="asset-tech-specs-input"
              rows={3}
              placeholder="Enter technical specifications (voltage, power rating, operating tolerances, etc.)"
              data-testid="asset-tech-specs-input"
              {...register('technical_specifications')}
              className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
          </div>
        </div>
      </div>
    </section>
  );
};
