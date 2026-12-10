import { createBrowserRouter, Navigate, RouterProvider } from 'react-router-dom';

import { AcceptInvitationPage } from '@/features/auth/pages/AcceptInvitationPage';
import {
  AssetCreatePage,
  AssetDetailPage,
  AssetEditPage,
  AssetImportPage,
  AssetListPage,
  AssetQrPage,
  PublicAssetScanPage,
} from '@/features/assets';
import { LoginPage } from '@/features/auth/pages/LoginPage';
import { OrganizationSetupPage } from '@/features/auth/pages/OrganizationSetupPage';
import { RegisterPage } from '@/features/auth/pages/RegisterPage';
import { SetupResumePage } from '@/features/auth/pages/SetupResumePage';
import { VerifyEmailPage } from '@/features/auth/pages/VerifyEmailPage';
import { ChecklistLibraryPage } from '@/features/checklists';
import { PmAssignmentsPage } from '@/features/preventive-maintenance';
import {
  SubmissionHistoryPage,
  WorkOrderDetailPage,
  WorkOrderExecutionPage,
  WorkOrdersPage,
} from '@/features/work-orders';
import { DashboardPage } from '@/features/dashboard/pages/DashboardPage';
import { DocumentsPage } from '@/features/documents/pages/DocumentsPage';
import { AccessDeniedPage } from '@/features/foundation/pages/AccessDeniedPage';
import { NotFoundPage } from '@/features/foundation/pages/NotFoundPage';
import { RouteErrorBoundary } from '@/features/foundation/pages/RouteErrorBoundary';
import {
  InventoryListPage,
  MaterialCreatePage,
  MaterialDetailPage,
  MaterialEditPage,
  MaterialImportPage,
} from '@/features/inventory';
import { LocationListPage } from '@/features/locations/pages/LocationListPage';
import { LocationDetailsPage } from '@/features/locations/pages/LocationDetailsPage';
import { LocationImportPage } from '@/features/locations/pages/LocationImportPage';
import { LocationIsometricPage } from '@/features/locations/pages/LocationIsometricPage';
import { LocationFloor3DPage } from '@/features/locations/pages/LocationFloor3DPage';
import { NotificationsPage } from '@/features/notifications/pages/NotificationsPage';
import { ProfilePage } from '@/features/profile/pages/ProfilePage';
import { CreateRolePage } from '@/features/roles/pages/CreateRolePage';
import { RoleDetailPage } from '@/features/roles/pages/RoleDetailPage';
import { RolesPage } from '@/features/roles/pages/RolesPage';
import { SettingsPage } from '@/features/settings/pages/SettingsPage';
import { LocationTypeSettingsPage } from '@/features/settings/pages/LocationTypeSettingsPage';
import { TeamsPage } from '@/features/teams/pages/TeamsPage';
import { UserDetailsPage } from '@/features/users/pages/UserDetailsPage';
import { UserImportPage } from '@/features/users/pages/UserImportPage';
import { UsersAndInvitationsPage } from '@/features/users/pages/UsersAndInvitationsPage';
import { VendorImportPage } from '@/features/vendors/pages/VendorImportPage';
import { VendorsPage } from '@/features/vendors/pages/VendorsPage';
import { AppShell } from '@/layouts/AppShell';
import { ProtectedRoute } from '@/routes/ProtectedRoute';

const router = createBrowserRouter([
  // ── Public Auth & Setup Routes ─────────────────────────────────────────────
  {
    path: '/login',
    element: <LoginPage />,
    errorElement: <RouteErrorBoundary />,
  },
  {
    path: '/register',
    element: <RegisterPage />,
    errorElement: <RouteErrorBoundary />,
  },
  {
    path: '/setup/organization',
    element: <OrganizationSetupPage />,
    errorElement: <RouteErrorBoundary />,
  },
  {
    path: '/setup/resume',
    element: <SetupResumePage />,
    errorElement: <RouteErrorBoundary />,
  },
  {
    path: '/invitations/accept',
    element: <AcceptInvitationPage />,
    errorElement: <RouteErrorBoundary />,
  },
  {
    path: '/verify-email',
    element: <VerifyEmailPage />,
    errorElement: <RouteErrorBoundary />,
  },
  {
    path: '/a/:assetCode',
    element: <PublicAssetScanPage />,
    errorElement: <RouteErrorBoundary />,
  },

  // ── Authenticated App Shell & Protected Routes ─────────────────────────────
  {
    element: <ProtectedRoute />,
    errorElement: <RouteErrorBoundary />,
    children: [
      {
        element: <AppShell />,
        children: [
          {
            path: '/',
            element: <DashboardPage />,
          },
          {
            path: '/profile',
            element: <ProfilePage />,
          },
          {
            path: '/locations',
            element: <ProtectedRoute requiredPermission="locations.read" />,
            children: [{ index: true, element: <LocationListPage /> }],
          },
          {
            path: '/locations/3d',
            element: <ProtectedRoute requiredPermission="locations.read" />,
            children: [{ index: true, element: <LocationFloor3DPage /> }],
          },
          {
            path: '/locations/:locationId/3d',
            element: <ProtectedRoute requiredPermission="locations.read" />,
            children: [{ index: true, element: <LocationFloor3DPage /> }],
          },
          {
            path: '/locations/isometric',
            element: <ProtectedRoute requiredPermission="locations.read" />,
            children: [{ index: true, element: <LocationIsometricPage /> }],
          },
          {
            path: '/locations/:locationId/isometric',
            element: <ProtectedRoute requiredPermission="locations.read" />,
            children: [{ index: true, element: <LocationIsometricPage /> }],
          },
          {
            path: '/assets',
            element: <ProtectedRoute requiredPermission="assets.read" />,
            children: [{ index: true, element: <AssetListPage /> }],
          },
          {
            path: '/assets/qr',
            element: <ProtectedRoute requiredPermission="assets.read" />,
            children: [{ index: true, element: <AssetQrPage /> }],
          },
          {
            path: '/assets/new',
            element: <ProtectedRoute requiredPermission="assets.create" />,
            children: [{ index: true, element: <AssetCreatePage /> }],
          },
          {
            path: '/assets/import',
            element: <ProtectedRoute requiredPermission="assets.create" />,
            children: [{ index: true, element: <AssetImportPage /> }],
          },
          {
            path: '/assets/:assetId/edit',
            element: <ProtectedRoute requiredPermission="assets.update" />,
            children: [{ index: true, element: <AssetEditPage /> }],
          },
          {
            path: '/assets/:assetId',
            element: <ProtectedRoute requiredPermission="assets.read" />,
            children: [{ index: true, element: <AssetDetailPage /> }],
          },
          {
            path: '/pm/checklists',
            element: <ProtectedRoute requiredPermission="checklists.templates.view" />,
            children: [{ index: true, element: <ChecklistLibraryPage /> }],
          },
          {
            path: '/pm/assignments',
            element: <ProtectedRoute requiredPermission="pm.occurrences.view" />,
            children: [{ index: true, element: <PmAssignmentsPage /> }],
          },
          {
            path: '/pm/submissions',
            element: <ProtectedRoute requiredPermission="work_orders.read" />,
            children: [{ index: true, element: <SubmissionHistoryPage /> }],
          },
          {
            path: '/work-orders',
            element: <ProtectedRoute requiredPermission="work_orders.read" />,
            children: [
              { index: true, element: <WorkOrdersPage /> },
              { path: 'submissions', element: <Navigate to="/pm/submissions" replace /> },
              { path: ':workOrderId', element: <WorkOrderDetailPage /> },
              { path: ':workOrderId/execute', element: <WorkOrderExecutionPage /> },
            ],
          },
          {
            path: '/inventory',
            element: <ProtectedRoute requiredPermission="inventory.materials.view" />,
            children: [{ index: true, element: <InventoryListPage /> }],
          },
          {
            path: '/inventory/new',
            element: <ProtectedRoute requiredPermission="inventory.materials.create" />,
            children: [{ index: true, element: <MaterialCreatePage /> }],
          },
          {
            path: '/inventory/import',
            element: <ProtectedRoute requiredPermission="inventory.materials.create" />,
            children: [{ index: true, element: <MaterialImportPage /> }],
          },
          {
            path: '/inventory/:materialId/edit',
            element: <ProtectedRoute requiredPermission="inventory.materials.update" />,
            children: [{ index: true, element: <MaterialEditPage /> }],
          },
          {
            path: '/inventory/:materialId',
            element: <ProtectedRoute requiredPermission="inventory.materials.view" />,
            children: [{ index: true, element: <MaterialDetailPage /> }],
          },
          {
            path: '/notifications',
            element: <NotificationsPage />,
          },
          {
            path: '/locations/create',
            element: <Navigate to="/locations" replace />,
          },
          {
            path: '/locations/import',
            element: <ProtectedRoute requiredPermission="locations.import" />,
            children: [{ index: true, element: <LocationImportPage /> }],
          },
          {
            path: '/locations/:locationId',
            element: <ProtectedRoute requiredPermission="locations.read" />,
            children: [{ index: true, element: <LocationDetailsPage /> }],
          },
          {
            path: '/shifts',
            element: <Navigate to="/settings?tab=profile" replace />,
          },
          {
            path: '/teams',
            element: <ProtectedRoute requiredPermission="teams.read" />,
            children: [{ index: true, element: <TeamsPage /> }],
          },
          {
            path: '/users',
            element: <ProtectedRoute requiredPermission="users.read" />,
            children: [{ index: true, element: <UsersAndInvitationsPage /> }],
          },
          {
            path: '/users/import',
            element: <ProtectedRoute requiredPermission="users.invite" />,
            children: [{ index: true, element: <UserImportPage /> }],
          },
          {
            path: '/users/:userIdentifier',
            element: <ProtectedRoute requiredPermission="users.read" />,
            children: [{ index: true, element: <UserDetailsPage /> }],
          },
          {
            path: '/documents',
            element: <ProtectedRoute requiredPermission="documents.read" />,
            children: [{ index: true, element: <DocumentsPage /> }],
          },
          {
            path: '/vendors',
            element: <ProtectedRoute requiredPermission="vendors.read" />,
            children: [{ index: true, element: <VendorsPage /> }],
          },
          {
            path: '/vendors/import',
            element: <ProtectedRoute requiredPermission="vendors.create" />,
            children: [{ index: true, element: <VendorImportPage /> }],
          },
          {
            path: '/invitations',
            element: <Navigate to={{ pathname: '/users', search: '?tab=invitations' }} replace />,
          },
          {
            path: '/settings',
            element: <ProtectedRoute requiredPermission="organization.profile.read" />,
            children: [{ index: true, element: <SettingsPage /> }],
          },
          {
            path: '/settings/roles',
            element: <ProtectedRoute requiredPermission="rbac.roles.manage" />,
            children: [{ index: true, element: <RolesPage /> }],
          },
          {
            path: '/settings/location-types',
            element: <ProtectedRoute requiredPermission="location_types.manage" />,
            children: [{ index: true, element: <LocationTypeSettingsPage /> }],
          },
          {
            path: '/settings/roles/create',
            element: <ProtectedRoute requiredPermission="rbac.roles.manage" />,
            children: [{ index: true, element: <CreateRolePage /> }],
          },
          {
            path: '/settings/roles/:roleId',
            element: <ProtectedRoute requiredPermission="rbac.roles.manage" />,
            children: [{ index: true, element: <RoleDetailPage /> }],
          },
          {
            path: '/access-denied',
            element: <AccessDeniedPage />,
          },
        ],
      },
    ],
  },

  // ── Catch-All 404 Route ───────────────────────────────────────────────────
  {
    path: '*',
    element: <NotFoundPage />,
  },
]);

export function AppRouter() {
  return <RouterProvider router={router} />;
}
