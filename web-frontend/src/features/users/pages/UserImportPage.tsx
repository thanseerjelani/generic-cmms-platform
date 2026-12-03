/**
 * UserImportPage — Dedicated page for Bulk User Upload.
 * Mirrors AssetImportPage: routed at /users/import, two-step wizard
 * (Select & Upload → Review & Create) with an editable extracted-data preview.
 */

import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { SubPageContainer } from '@/components/layout/SubPageContainer';
import { UserImportWizard } from '@/features/users/components/UserImportWizard';
import { departmentsApi } from '@/lib/api/departments.api';
import { usersApi } from '@/lib/api/users.api';
import { toast } from '@/store/toast.store';
import type { Department, Role } from '@/types/api';

export function UserImportPage() {
  const navigate = useNavigate();
  const [departments, setDepartments] = useState<Department[]>([]);
  const [roles, setRoles] = useState<Role[]>([]);

  useEffect(() => {
    void departmentsApi
      .listDepartments()
      .then(setDepartments)
      .catch(() => setDepartments([]));
    void usersApi
      .listRoles()
      .then(setRoles)
      .catch(() => setRoles([]));
  }, []);

  return (
    <SubPageContainer
      header={{
        title: 'Bulk User Upload',
        subtitle:
          'Import multiple users from a CSV or XLSX template. Extracted rows are previewed for review before invitations are created.',
        backTo: '/users',
        backLabel: 'Back to Users',
      }}
      data-testid="user-import-page"
    >
      <div className="w-full">
        <UserImportWizard
          departments={departments}
          roles={roles}
          onImported={() => toast.success('Users imported successfully.')}
          onExit={() => navigate('/users')}
        />
      </div>
    </SubPageContainer>
  );
}

export default UserImportPage;
