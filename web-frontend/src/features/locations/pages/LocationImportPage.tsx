/**
 * LocationImportPage Component.
 * Dedicated orchestrator page for Bulk Location Import.
 * Routed to /locations/import and protected by locations.import permission.
 */

import { SubPageContainer } from '@/components/layout/SubPageContainer';
import { LocationImportWizard } from '@/features/locations/components/import/LocationImportWizard';

export function LocationImportPage() {
  return (
    <SubPageContainer
      header={{
        title: 'Bulk Location Import',
        subtitle:
          'Import multiple locations and organizational hierarchy nodes using standardized CSV or XLSX templates.',
        backTo: '/locations',
        backLabel: 'Back to Locations',
      }}
    >
      <div className="max-w-5xl mx-auto py-2">
        <LocationImportWizard />
      </div>
    </SubPageContainer>
  );
}

export default LocationImportPage;
