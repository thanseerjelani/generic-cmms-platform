/**
 * Centralized User-Facing Text Strings.
 *
 * Rules:
 * - Simple everyday words, like talking to a coworker.
 * - Strictly NO technical terms: authentication, session, token, sync, backend, endpoint, roster, module, telemetry, M10+.
 * - Clear empty and error messages with actionable steps.
 */
export const STRINGS = {
  tabs: {
    tasks: 'Tasks',
    inventory: 'Tools',
    schedule: 'Schedule',
    documents: 'Docs',
    team: 'Team',
  },

  team: {
    title: 'Maintenance Teams',
    membersCount: (count: number) =>
      count === 1 ? '1 coworker' : `${count} coworkers`,
    emptyDirectory: 'No maintenance teams found.',
    searchPlaceholder: 'Search teams or coworkers...',
  },

  feedback: {
    loadingWork: 'Loading your work...',
    loadingTeams: 'Loading maintenance teams...',
    loadingGeneral: 'Please wait...',
    tryAgain: 'Try Again',
    errorTeams: 'Could not load teams. Tap below to try again.',
  },

  actions: {
    signOut: 'Sign Out',
    signOutTitle: 'Sign Out',
    signOutMessage: 'Are you sure you want to sign out?',
    cancel: 'Cancel',
    confirm: 'Sign Out',
    close: 'Close',
  },
} as const;
