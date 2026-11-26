/**
 * SelectLocationModal — pick an optional default location for a department.
 * Supports search, empty-state create CTA, and quick add.
 */

import { useCallback, useEffect, useState } from 'react';
import { Layers, MapPin, Plus, Search, X } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { locationsApi } from '@/lib/api/locations.api';
import type { LocationSummary } from '@/features/locations/types/location.types';

export interface SelectedDepartmentLocation {
  id: string;
  name: string;
  location_code: string;
  address?: string | null;
}

export interface SelectLocationModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSelect: (location: SelectedDepartmentLocation) => void;
  onAddLocation: () => void;
  selectedLocationId?: string | null;
}

export function SelectLocationModal({
  isOpen,
  onClose,
  onSelect,
  onAddLocation,
  selectedLocationId = null,
}: SelectLocationModalProps) {
  const [searchInput, setSearchInput] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [locations, setLocations] = useState<LocationSummary[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tempSelectedId, setTempSelectedId] = useState<string | null>(selectedLocationId);

  const loadLocations = useCallback(async (search: string) => {
    setIsLoading(true);
    setError(null);
    try {
      const res = await locationsApi.listLocations({
        search: search.trim() || undefined,
        status: 'ACTIVE',
        page: 1,
        page_size: 50,
      });
      setLocations(res.items);
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { message?: string } }; message?: string })?.response?.data
          ?.message ||
        (err as { message?: string })?.message ||
        'Failed to load locations.';
      setError(msg);
      setLocations([]);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    setSearchInput('');
    setAppliedSearch('');
    setTempSelectedId(selectedLocationId);
    void loadLocations('');
  }, [isOpen, selectedLocationId, loadLocations]);

  const handleSearch = () => {
    setAppliedSearch(searchInput.trim());
    void loadLocations(searchInput);
  };

  const handleConfirm = async () => {
    if (!tempSelectedId) return;
    const summary = locations.find((l) => l.id === tempSelectedId);
    if (!summary) return;

    try {
      const detail = await locationsApi.getLocationDetail(tempSelectedId);
      onSelect({
        id: detail.id,
        name: detail.name,
        location_code: detail.location_code,
        address: detail.address ?? null,
      });
    } catch {
      onSelect({
        id: summary.id,
        name: summary.name,
        location_code: summary.location_code,
        address: null,
      });
    }
    onClose();
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} className="max-w-xl" data-testid="select-location-modal">
      <div className="flex items-center justify-between border-b border-border pb-3">
        <h3 className="flex items-center gap-2 text-base font-bold text-foreground">
          <Layers className="h-4 w-4 text-primary" />
          Select Location
        </h3>
        <button
          type="button"
          onClick={onClose}
          className="rounded p-1 text-muted-foreground hover:text-foreground"
          aria-label="Close"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
          <input
            type="text"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleSearch();
              }
            }}
            placeholder="Search locations..."
            className="h-9 w-full rounded-md border border-border bg-background pl-8 pr-3 text-xs text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={handleSearch}
            leftIcon={<Search className="h-3.5 w-3.5" />}
          >
            Search
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onAddLocation}
            leftIcon={<Plus className="h-3.5 w-3.5" />}
          >
            Add
          </Button>
        </div>
      </div>

      <div className="h-[360px] overflow-y-auto rounded-md border border-border bg-card">
        {isLoading ? (
          <div className="space-y-2 p-4">
            <div className="h-4 w-3/4 animate-pulse rounded bg-muted" />
            <div className="h-4 w-2/3 animate-pulse rounded bg-muted" />
            <div className="h-4 w-1/2 animate-pulse rounded bg-muted" />
          </div>
        ) : error ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 p-8 text-center">
            <p className="text-sm text-destructive">{error}</p>
            <Button type="button" variant="outline" size="sm" onClick={() => void loadLocations(appliedSearch)}>
              Retry
            </Button>
          </div>
        ) : locations.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 p-8 text-center">
            <Layers className="h-14 w-14 text-muted-foreground/40" />
            <div className="space-y-1">
              <p className="text-sm font-semibold text-foreground">No Locations Available</p>
              <p className="text-xs text-muted-foreground">
                {appliedSearch
                  ? 'No locations matched your search.'
                  : 'No locations have been created yet.'}
              </p>
            </div>
            <Button
              type="button"
              variant="primary"
              size="sm"
              onClick={onAddLocation}
              leftIcon={<Plus className="h-3.5 w-3.5" />}
            >
              Add Location
            </Button>
          </div>
        ) : (
          <ul className="divide-y divide-border" role="listbox" aria-label="Locations">
            {locations.map((loc) => {
              const selected = tempSelectedId === loc.id;
              return (
                <li key={loc.id}>
                  <button
                    type="button"
                    role="option"
                    aria-selected={selected}
                    onClick={() => setTempSelectedId(loc.id)}
                    onDoubleClick={() => {
                      setTempSelectedId(loc.id);
                      void (async () => {
                        try {
                          const detail = await locationsApi.getLocationDetail(loc.id);
                          onSelect({
                            id: detail.id,
                            name: detail.name,
                            location_code: detail.location_code,
                            address: detail.address ?? null,
                          });
                        } catch {
                          onSelect({
                            id: loc.id,
                            name: loc.name,
                            location_code: loc.location_code,
                            address: null,
                          });
                        }
                        onClose();
                      })();
                    }}
                    className={`flex w-full items-center gap-3 px-3 py-2.5 text-left text-xs transition-colors ${
                      selected
                        ? 'bg-primary/10 text-primary'
                        : 'text-foreground hover:bg-muted/50'
                    }`}
                  >
                    <MapPin className="h-4 w-4 shrink-0 text-muted-foreground" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium">{loc.name}</p>
                      <p className="truncate font-mono text-[10px] text-muted-foreground">
                        {loc.location_code}
                        {loc.type_name ? ` · ${loc.type_name}` : ''}
                      </p>
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div className="flex items-center justify-end gap-2 border-t border-border pt-3">
        <Button type="button" variant="outline" size="sm" onClick={onClose}>
          Cancel
        </Button>
        <Button
          type="button"
          variant="primary"
          size="sm"
          disabled={!tempSelectedId}
          onClick={() => void handleConfirm()}
        >
          Select Location
        </Button>
      </div>
    </Modal>
  );
}
