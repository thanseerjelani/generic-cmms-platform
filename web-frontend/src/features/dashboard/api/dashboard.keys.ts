export const dashboardKeys = {
  all: ['dashboard'] as const,

  // Assets
  assetSummary: () => [...dashboardKeys.all, 'assets', 'summary'] as const,
  assetsAttention: () => [...dashboardKeys.all, 'assets', 'attention'] as const,

  // Work Orders
  woCount: (key: string) => [...dashboardKeys.all, 'work-orders', 'count', key] as const,
  woQueue: (key: string) => [...dashboardKeys.all, 'work-orders', 'queue', key] as const,

  // Preventive Maintenance & Checklists
  pmToday: () => [...dashboardKeys.all, 'pm', 'today'] as const,
  pmUpcoming: (fromIso: string, toIso: string) =>
    [...dashboardKeys.all, 'pm', 'upcoming', fromIso, toIso] as const,
  pmActiveBatches: () => [...dashboardKeys.all, 'pm', 'batches', 'active'] as const,
  checklistsTotal: () => [...dashboardKeys.all, 'checklists', 'total'] as const,

  // Inventory
  inventorySummary: () => [...dashboardKeys.all, 'inventory', 'summary'] as const,

  // Technician Summary
  technicianSummary: (overdueCutoffIso: string) =>
    [...dashboardKeys.all, 'technician', 'summary', overdueCutoffIso] as const,

  // Organization & Governance (Admin)
  usersTotal: () => [...dashboardKeys.all, 'org', 'users-total'] as const,
  pendingInvites: () => [...dashboardKeys.all, 'org', 'pending-invites'] as const,
  teamsList: () => [...dashboardKeys.all, 'org', 'teams'] as const,
  shiftsList: () => [...dashboardKeys.all, 'org', 'shifts'] as const,
  locationsTotal: () => [...dashboardKeys.all, 'org', 'locations-total'] as const,
  locationTypes: () => [...dashboardKeys.all, 'org', 'location-types'] as const,
  rolesList: () => [...dashboardKeys.all, 'org', 'roles'] as const,
  vendorsList: () => [...dashboardKeys.all, 'org', 'vendors'] as const,
  documentsSummary: () => [...dashboardKeys.all, 'org', 'documents-summary'] as const,
};
