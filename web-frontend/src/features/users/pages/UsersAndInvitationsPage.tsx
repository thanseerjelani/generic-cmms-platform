import { useMemo, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Mail, Users } from 'lucide-react';

import { PagePillTabs } from '@/components/ui/PillNav';
import { useAuthStore } from '@/store/auth.store';

import { InvitationsPage } from './InvitationsPage';
import { UsersPage } from './UsersPage';

type TabId = 'users' | 'invitations';

export function UsersAndInvitationsPage() {
  const { hasPermission } = useAuthStore();
  const canReadUsers = hasPermission('users.read');
  const canInvite = hasPermission('users.invite');
  const [searchParams, setSearchParams] = useSearchParams();

  const tabItems = useMemo(() => {
    const items: { id: TabId; label: string; icon: ReactNode }[] = [];
    if (canReadUsers) {
      items.push({
        id: 'users',
        label: 'Users',
        icon: <Users className="h-4 w-4" />,
      });
    }
    if (canInvite || canReadUsers) {
      items.push({
        id: 'invitations',
        label: 'Invitations',
        icon: <Mail className="h-4 w-4" />,
      });
    }
    return items;
  }, [canInvite, canReadUsers]);

  const requestedTab = searchParams.get('tab') === 'invitations' ? 'invitations' : 'users';
  const activeTab: TabId =
    tabItems.some((t) => t.id === requestedTab)
      ? requestedTab
      : (tabItems[0]?.id ?? 'users');

  const setActiveTab = (id: string) => {
    const next = new URLSearchParams(searchParams);
    if (id === 'invitations') {
      next.set('tab', 'invitations');
    } else {
      next.delete('tab');
    }
    setSearchParams(next, { replace: true });
  };

  return (
    <div className="space-y-4">
      <PagePillTabs
        ariaLabel="Users and invitations sections"
        activeId={activeTab}
        onChange={setActiveTab}
        items={tabItems}
      />

      {activeTab === 'users' && canReadUsers && <UsersPage />}
      {activeTab === 'invitations' && (canInvite || canReadUsers) && <InvitationsPage />}
    </div>
  );
}
