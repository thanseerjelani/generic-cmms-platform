import { useNavigate } from 'react-router-dom';

import { SubPageContainer } from '@/components/layout/SubPageContainer';
import { VendorImportWizard } from '@/features/vendors/components/VendorImportWizard';
import { toast } from '@/store/toast.store';

export function VendorImportPage() {
  const navigate = useNavigate();

  return (
    <SubPageContainer
      header={{
        title: 'Bulk Vendor Upload',
        subtitle:
          'Import multiple vendors from a CSV or XLSX template. Review and edit extracted rows before creating vendors.',
        backTo: '/vendors',
        backLabel: 'Back to Vendors',
      }}
      data-testid="vendor-import-page"
    >
      <div className="w-full">
        <VendorImportWizard
          onImported={() => toast.success('Vendors imported successfully.')}
          onExit={() => navigate('/vendors')}
        />
      </div>
    </SubPageContainer>
  );
}

export default VendorImportPage;
