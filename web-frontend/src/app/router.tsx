import { createBrowserRouter, RouterProvider } from 'react-router-dom';

import { AcceptInvitationPage } from '@/features/auth/pages/AcceptInvitationPage';
import { LoginPage } from '@/features/auth/pages/LoginPage';
import { OrganizationSetupPage } from '@/features/auth/pages/OrganizationSetupPage';
import { RegisterPage } from '@/features/auth/pages/RegisterPage';
import { SetupResumePage } from '@/features/auth/pages/SetupResumePage';
import { VerifyEmailPage } from '@/features/auth/pages/VerifyEmailPage';
import { DashboardPage } from '@/features/dashboard/pages/DashboardPage';
import { DepartmentsPage } from '@/features/departments/pages/DepartmentsPage';
import { AccessDeniedPage } from '@/features/foundation/pages/AccessDeniedPage';
import { NotFoundPage } from '@/features/foundation/pages/NotFoundPage';
import { RouteErrorBoundary } from '@/features/foundation/pages/RouteErrorBoundary';
import { LocationListPage } from '@/features/locations/pages/LocationListPage';
import { CreateLocationPage } from '@/features/locations/pages/CreateLocationPage';
import { LocationDetailsPage } from '@/features/locations/pages/LocationDetailsPage';
import { LocationImportPage } from '@/features/locations/pages/LocationImportPage';
import { NotificationsPage } from '@/features/notifications/pages/NotificationsPage';
import { ProfilePage } from '@/features/profile/pages/ProfilePage';
import { CreateRolePage } from '@/features/roles/pages/CreateRolePage';
import { RoleDetailPage } from '@/features/roles/pages/RoleDetailPage';
import { RolesPage } from '@/features/roles/pages/RolesPage';
import { SettingsPage } from '@/features/settings/pages/SettingsPage';
import { LocationTypeSettingsPage } from '@/features/settings/pages/LocationTypeSettingsPage';
import { ShiftsPage } from '@/features/shifts/pages/ShiftsPage';
import { TeamsPage } from '@/features/teams/pages/TeamsPage';
import { InvitationsPage } from '@/features/users/pages/InvitationsPage';
import { UserDetailsPage } from '@/features/users/pages/UserDetailsPage';
import { UsersPage } from '@/features/users/pages/UsersPage';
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
            path: '/notifications',
            element: <NotificationsPage />,
          },
          {
            path: '/locations/create',
            element: <ProtectedRoute requiredPermission="locations.create" />,
            children: [{ index: true, element: <CreateLocationPage /> }],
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
            path: '/departments',
            element: <ProtectedRoute requiredPermission="departments.read" />,
            children: [{ index: true, element: <DepartmentsPage /> }],
          },
          {
            path: '/shifts',
            element: <ProtectedRoute requiredPermission="shifts.read" />,
            children: [{ index: true, element: <ShiftsPage /> }],
          },
          {
            path: '/teams',
            element: <ProtectedRoute requiredPermission="teams.read" />,
            children: [{ index: true, element: <TeamsPage /> }],
          },
          {
            path: '/users',
            element: <ProtectedRoute requiredPermission="users.read" />,
            children: [{ index: true, element: <UsersPage /> }],
          },
          {
            path: '/users/:userIdentifier',
            element: <ProtectedRoute requiredPermission="users.read" />,
            children: [{ index: true, element: <UserDetailsPage /> }],
          },
          {
            path: '/invitations',
            element: <ProtectedRoute requiredPermission="users.read" />,
            children: [{ index: true, element: <InvitationsPage /> }],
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
