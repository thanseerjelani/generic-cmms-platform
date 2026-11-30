/**
 * AssetImportPage Component.
 * Dedicated orchestrator page for Bulk Asset Upload, matching LocationImportPage.
 * Routed to /assets/import and protected by assets.create permission.
 */

import { SubPageContainer } from '@/components/layout/SubPageContainer';
import { AssetImportWizard } from '@/features/assets/components/import/AssetImportWizard';

export function AssetImportPage() {
  return (
    <SubPageContainer
      header={{
        title: 'Bulk Asset Upload',
        subtitle:
          'Import multiple new Assets using standardized CSV or XLSX templates with dry-run validation.',
        backTo: '/assets',
        backLabel: 'Back to Assets',
      }}
      data-testid="asset-import-page"
    >
      <div className="w-full">
        <AssetImportWizard />
      </div>
    </SubPageContainer>
  );
}

export default AssetImportPage;
