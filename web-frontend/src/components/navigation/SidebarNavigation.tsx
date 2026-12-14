import { useEffect, useMemo, useState, type ReactElement } from 'react';
import { Tooltip } from '@/components/ui/Tooltip';
import { NavLink, useLocation } from 'react-router-dom';
import { ChevronRight, Clock } from 'lucide-react';

import type { NavigationGroup, NavigationItem } from '@/config/navigation';

interface SidebarNavigationProps {
  groups: NavigationGroup[];
  sidebarOpen: boolean;
  onItemClick?: () => void;
}

function withCollapsedTooltip(
  sidebarOpen: boolean,
  content: string,
  child: ReactElement,
): ReactElement {
  if (sidebarOpen) return child;

  return (
    <Tooltip title={content} placement="right" mouseEnterDelay={0.15}>
      <span className="block w-full">{child}</span>
    </Tooltip>
  );
}

function pathMatches(pathname: string, item: NavigationItem): boolean {
  if (!item.path) return false;
  const exact = item.exact ?? (item.path === '/' || item.path === '/settings');
  if (exact) return pathname === item.path;
  return pathname === item.path || pathname.startsWith(`${item.path}/`);
}

function hasActiveChild(pathname: string, item: NavigationItem): boolean {
  if (pathMatches(pathname, item)) return true;
  return (item.children ?? []).some((child) => hasActiveChild(pathname, child));
}

export function SidebarNavigation({
  groups,
  sidebarOpen,
  onItemClick,
}: SidebarNavigationProps) {
  const location = useLocation();
  const [plannedOpen, setPlannedOpen] = useState(false);
  const [openMenus, setOpenMenus] = useState<Record<string, boolean>>({});

  const activeParentIds = useMemo(() => {
    const ids: string[] = [];
    for (const group of groups) {
      for (const item of group.items) {
        if (item.children?.length && hasActiveChild(location.pathname, item)) {
          ids.push(item.id);
        }
      }
    }
    return ids;
  }, [groups, location.pathname]);

  useEffect(() => {
    if (activeParentIds.length === 0) return;
    setOpenMenus((prev) => {
      const next = { ...prev };
      let changed = false;
      for (const id of activeParentIds) {
        if (!next[id]) {
          next[id] = true;
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [activeParentIds]);

  const toggleMenu = (id: string) => {
    setOpenMenus((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const renderNavLink = (item: NavigationItem, nested = false) => {
    const Icon = item.icon;
    const link = (
      <NavLink
        to={item.path || '/'}
        end={item.exact ?? (item.path === '/' || item.path === '/settings')}
        onClick={onItemClick}
        aria-label={item.title}
        className={({ isActive }) =>
          `group flex items-center gap-3 rounded-xl transition-all duration-150 ${
            !sidebarOpen
              ? 'justify-center px-2 py-2.5'
              : nested
                ? 'px-3 py-2'
                : 'px-3 py-2.5'
          } ${
            isActive
              ? 'bg-primary text-white font-semibold shadow-md'
              : 'text-slate-200 hover:bg-slate-800/80 hover:text-white font-medium'
          }`
        }
      >
        {({ isActive }) => (
          <>
            <div className="relative shrink-0">
              <Icon
                className={`${nested ? 'h-4 w-4' : 'h-4.5 w-4.5'} shrink-0 transition-transform group-hover:scale-110 ${
                  isActive ? 'text-white' : 'text-slate-400 group-hover:text-white'
                }`}
              />
            </div>
            {sidebarOpen && (
              <span
                className={`truncate font-medium tracking-tight ${
                  nested ? 'text-xs' : 'text-sm'
                }`}
              >
                {item.title}
              </span>
            )}
          </>
        )}
      </NavLink>
    );

    return withCollapsedTooltip(sidebarOpen, item.title, link);
  };

  const renderItem = (item: NavigationItem) => {
    const hasChildren = Boolean(item.children && item.children.length > 0);

    if (!hasChildren) {
      return <div key={item.id}>{renderNavLink(item)}</div>;
    }

    const Icon = item.icon;
    const isOpen = openMenus[item.id] ?? false;
    const childActive = hasActiveChild(location.pathname, item);

    if (!sidebarOpen) {
      // Collapsed rail: show first child / parent icon as shortcut to first child path
      const firstChild = item.children![0];
      const collapsedTarget = firstChild?.path ? firstChild : item;
      return (
        <div key={item.id}>
          {renderNavLink({
            ...collapsedTarget,
            icon: item.icon,
            title: item.title,
          })}
        </div>
      );
    }

    return (
      <div key={item.id} className="space-y-0.5">
        <button
          type="button"
          onClick={() => toggleMenu(item.id)}
          aria-expanded={isOpen}
          className={`group flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-all duration-150 ${
            childActive && !isOpen
              ? 'bg-slate-800/60 text-white font-semibold'
              : 'text-slate-200 hover:bg-slate-800/80 hover:text-white font-medium'
          }`}
        >
          <Icon
            className={`h-4.5 w-4.5 shrink-0 transition-colors ${
              childActive ? 'text-white' : 'text-slate-400 group-hover:text-white'
            }`}
          />
          <span className="flex-1 truncate text-sm font-medium tracking-tight">{item.title}</span>
          <ChevronRight
            className={`h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform duration-200 ${
              isOpen ? 'rotate-90 text-slate-200' : ''
            }`}
          />
        </button>

        <div
          aria-hidden={!isOpen}
          className={`grid transition-[grid-template-rows,opacity] duration-200 ease-out ${
            isOpen
              ? 'grid-rows-[1fr] opacity-100'
              : 'grid-rows-[0fr] opacity-0 pointer-events-none invisible'
          }`}
        >
          <div className="overflow-hidden">
            <div className="relative ml-4 space-y-0.5 border-l border-slate-700/80 pl-2 pt-0.5">
              {item.children!.map((child) => (
                <div key={child.id}>{renderNavLink(child, true)}</div>
              ))}
            </div>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="flex-1 overflow-y-auto py-3 space-y-1">
      {groups.map(({ group, items }) => {
        const isComingSoon = group === 'COMING SOON';

        if (isComingSoon) {
          return (
            <div key={group} className="pt-3 border-t border-slate-800/80 mt-3">
              {sidebarOpen ? (
                <button
                  type="button"
                  onClick={() => setPlannedOpen((prev) => !prev)}
                  className="flex w-full items-center justify-between px-3 py-1.5 text-xs font-mono font-bold tracking-[0.14em] text-slate-300 uppercase hover:text-white transition-colors"
                >
                  <span className="flex items-center gap-2">
                    <Clock className="h-3.5 w-3.5 text-slate-400" />
                    Coming Soon
                  </span>
                  <div className="flex items-center gap-1.5">
                    <span className="rounded-full bg-slate-800 border border-slate-700 px-2 py-0.5 text-xs font-mono font-bold text-slate-300">
                      {items.length}
                    </span>
                    <ChevronRight
                      className={`h-3.5 w-3.5 text-slate-400 transition-transform duration-200 ${
                        plannedOpen ? 'rotate-90 text-slate-200' : ''
                      }`}
                    />
                  </div>
                </button>
              ) : (
                <div className="h-px mx-3 bg-slate-800/80" />
              )}

              {(plannedOpen || !sidebarOpen) && (
                <div className="mt-1 px-2 space-y-0.5">
                  {items.map((item) => {
                    const Icon = item.icon;
                    const label = `${item.title}${item.badge ? ` (${item.badge})` : ''}`;
                    const plannedItem = (
                      <div
                        className={`flex items-center gap-3 rounded-lg px-2.5 py-1.5 cursor-not-allowed opacity-50 ${
                          !sidebarOpen ? 'justify-center' : ''
                        }`}
                        aria-label={label}
                      >
                        <Icon className="h-4 w-4 shrink-0 text-slate-400" />
                        {sidebarOpen && (
                          <span className="flex-1 text-xs text-slate-400 truncate font-medium">
                            {item.title}
                          </span>
                        )}
                        {sidebarOpen && (
                          <span className="shrink-0 rounded border border-slate-700 bg-slate-800/60 px-1.5 py-0.5 text-[9px] font-mono font-bold text-slate-400 tracking-wider">
                            {item.badge || 'SOON'}
                          </span>
                        )}
                      </div>
                    );

                    return (
                      <div key={item.id}>
                        {withCollapsedTooltip(sidebarOpen, label, plannedItem)}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          );
        }

        return (
          <div key={group} className="px-2 space-y-0.5">
            {items.map((item) => renderItem(item))}
          </div>
        );
      })}
    </div>
  );
}
