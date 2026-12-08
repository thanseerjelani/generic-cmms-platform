/**
 * LocationTypeSettingsPage Component.
 * Settings page for managing the Location Type catalogue and parent-child transition matrix.
 * Protected by permission: location_types.manage.
 */

import { ArrowLeft } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { SubPageContainer } from '@/components/layout/SubPageContainer';
import { Button } from '@/components/ui/Button';
import { useLocationTypesQuery } from '@/features/locations/hooks/useLocationTypesQuery';
import { LocationTypeMatrixEditor } from '@/features/settings/components/LocationTypeMatrixEditor';

export function LocationTypeSettingsPage() {
  const navigate = useNavigate();
  const { data: locationTypes = [], isLoading } = useLocationTypesQuery({
    params: { include_inactive: true },
  });

  return (
    <SubPageContainer>
      <div className="space-y-6 w-full py-2">
        <div className="flex items-center justify-between">
          <Button
            type="button"
            variant="outline"
            size="sm"
            leftIcon={<ArrowLeft className="h-3.5 w-3.5" />}
            onClick={() => navigate('/locations')}
            data-testid="back-to-locations-btn"
          >
            Back to Locations
          </Button>
        </div>

        {/* ── 1. Location Type Catalogue Summary ─────────────────────────────── */}
        <div className="rounded-xl border border-border bg-card p-5 shadow-xs space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-foreground">
                Location Type Catalogue
              </h3>
              <p className="text-xs text-muted-foreground mt-0.5">
                Standardized industrial taxonomy classifications defined for this installation.
              </p>
            </div>
            <span className="font-mono text-xs text-muted-foreground">
              {locationTypes.length} Types Configured
            </span>
          </div>

          <div className="overflow-x-auto rounded-lg border border-border text-xs">
            <table className="w-full text-left border-collapse">
              <thead className="bg-muted/70 text-muted-foreground text-[10px] uppercase font-mono border-b border-border">
                <tr>
                  <th className="py-2.5 px-3">Sort</th>
                  <th className="py-2.5 px-3">Type Code</th>
                  <th className="py-2.5 px-3">Name</th>
                  <th className="py-2.5 px-3">Description</th>
                  <th className="py-2.5 px-3 text-center">Root Capable</th>
                  <th className="py-2.5 px-3 text-center">Site Level</th>
                  <th className="py-2.5 px-3 text-center">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {isLoading ? (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-muted-foreground">
                      <div className="h-4 w-32 bg-muted animate-pulse rounded mx-auto" />
                    </td>
                  </tr>
                ) : locationTypes.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-6 text-center text-muted-foreground">
                      No location types found.
                    </td>
                  </tr>
                ) : (
                  locationTypes.map((type) => (
                    <tr key={type.id} className="hover:bg-muted/20 transition-colors">
                      <td className="py-2 px-3 font-mono text-muted-foreground">
                        {type.sort_order}
                      </td>
                      <td className="py-2 px-3 font-mono font-bold text-foreground">
                        {type.code}
                      </td>
                      <td className="py-2 px-3 font-medium text-foreground">
                        {type.name}
                      </td>
                      <td className="py-2 px-3 text-muted-foreground truncate max-w-xs">
                        {type.description || '—'}
                      </td>
                      <td className="py-2 px-3 text-center">
                        {type.is_root_type ? (
                          <span className="inline-flex items-center gap-1 font-mono text-[9px] uppercase px-1.5 py-0.2 rounded bg-primary/10 text-primary font-semibold">
                            YES
                          </span>
                        ) : (
                          <span className="font-mono text-[9px] text-muted-foreground">
                            NO
                          </span>
                        )}
                      </td>
                      <td className="py-2 px-3 text-center">
                        {type.is_site_level ? (
                          <span className="inline-flex items-center gap-1 font-mono text-[9px] uppercase px-1.5 py-0.2 rounded bg-muted text-muted-foreground border border-border">
                            SITE
                          </span>
                        ) : (
                          <span className="font-mono text-[9px] text-muted-foreground">
                            —
                          </span>
                        )}
                      </td>
                      <td className="py-2 px-3 text-center">
                        {type.is_active ? (
                          <span className="font-mono text-[10px] uppercase font-semibold text-success">
                            ACTIVE
                          </span>
                        ) : (
                          <span className="font-mono text-[10px] uppercase text-muted-foreground">
                            INACTIVE
                          </span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* ── 2. Transition Matrix Editor ────────────────────────────────────── */}
        <LocationTypeMatrixEditor
          locationTypes={locationTypes}
          isLoading={isLoading}
        />
      </div>
    </SubPageContainer>
  );
}

export default LocationTypeSettingsPage;
