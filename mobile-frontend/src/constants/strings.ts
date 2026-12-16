/**
 * Centralized User-Facing Text Strings.
 *
 * Rules:
 * - Simple everyday words, like talking to a coworker.
 * - Strictly NO technical terms: authentication, session, token, sync, backend, endpoint, roster, module, telemetry, M10+.
 * - Clear empty and error messages with actionable steps.
 */
export const STRINGS = {
  app: {
    name: 'MaintOps',
    tagline: 'Factory Maintenance',
    greeting: (name: string) => `Hello, ${name}`,
  },

  tabs: {
    tasks: 'My Tasks',
    team: 'Team',
  },

  workOrders: {
    cardTitle: 'My Work Orders',
    emptyTitle: 'No active jobs assigned',
    emptySubtitle:
      'You have no open work orders right now. Check with your supervisor if you need work assigned.',
    viewButton: 'View Work Orders',
    comingSoon: 'Coming soon',
    comingSoonNotice:
      'Work orders will appear here once assigned by your supervisor.',
  },

  reportProblem: {
    cardTitle: 'Report a Problem',
    subtitle: 'Found a machine leak, noise, or breakdown? Tap to report it.',
    buttonText: 'Report a Problem',
    noticeTitle: 'Report a Problem',
    noticeMessage:
      'This feature is coming soon. For urgent breakdowns, please notify your team lead directly.',
  },

  quickTools: {
    title: 'Quick Tools',
    scanMachine: 'Scan Machine',
    scanSubtitle: 'Point phone at machine QR code',
    scanNotice: 'Machine QR scanner is coming soon.',
  },

  team: {
    cardTitle: 'Your Maintenance Team',
    title: 'Maintenance Teams',
    subtitle: 'Find coworkers and team leads across all shifts',
    leadPrefix: 'Lead: ',
    unassignedLead: 'Unassigned',
    membersCount: (count: number) =>
      count === 1 ? '1 coworker' : `${count} coworkers`,
    viewDirectoryButton: 'Open Team Directory',
    noTeamAssigned: 'You are not assigned to a team yet.',
    emptyDirectory: 'No maintenance teams found.',
    searchPlaceholder: 'Search teams or coworkers...',
    membersSection: 'Team Members',
    activeStatus: 'Active',
    inactiveStatus: 'Inactive',
    roleLead: 'Team Lead',
    roleSupervisor: 'Supervisor',
    roleMember: 'Technician',
  },

  feedback: {
    loadingWork: 'Loading your work...',
    loadingTeams: 'Loading maintenance teams...',
    loadingGeneral: 'Please wait...',
    tryAgain: 'Try Again',
    errorGeneral:
      'Could not load your information. Please check your connection.',
    errorTeams: 'Could not load teams. Tap below to try again.',
  },

  actions: {
    signOut: 'Sign Out',
    signOutTitle: 'Sign Out',
    signOutMessage: 'Are you sure you want to sign out?',
    cancel: 'Cancel',
    confirm: 'Sign Out',
    back: 'Back',
    close: 'Close',
  },
} as const;
