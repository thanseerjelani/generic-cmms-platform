import { useState, type ReactElement } from 'react';
import { Tooltip } from 'antd';
import { NavLink } from 'react-router-dom';
import { ChevronDown, ChevronRight, Clock } from 'lucide-react';

import type { NavigationGroup } from '@/config/navigation';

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

export function SidebarNavigation({
  groups,
  sidebarOpen,
  onItemClick,
}: SidebarNavigationProps) {
  const [plannedOpen, setPlannedOpen] = useState(false);

  return (
    <div className="flex-1 overflow-y-auto py-3 space-y-2">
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
                    {plannedOpen ? (
                      <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
                    ) : (
                      <ChevronRight className="h-3.5 w-3.5 text-slate-400" />
                    )}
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
          <div key={group} className="px-2 space-y-1">
            {sidebarOpen && group !== 'DASHBOARD' && (
              <div className="px-3 pb-1 pt-3.5 text-xs font-mono font-bold tracking-[0.14em] text-slate-300 uppercase">
                {group}
              </div>
            )}
            {!sidebarOpen && group !== 'DASHBOARD' && <div className="h-3" />}

            {items.map((item) => {
              const Icon = item.icon;

              const link = (
                <NavLink
                  to={item.path || '/'}
                  end={item.exact ?? (item.path === '/' || item.path === '/settings')}
                  onClick={onItemClick}
                  aria-label={item.title}
                  className={({ isActive }) =>
                    `group flex items-center gap-3 rounded-xl transition-all duration-150 ${
                      !sidebarOpen ? 'justify-center px-2 py-2.5' : 'px-3 py-2.5'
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
                          className={`h-4.5 w-4.5 shrink-0 transition-transform group-hover:scale-110 ${
                            isActive ? 'text-white' : 'text-slate-400 group-hover:text-white'
                          }`}
                        />
                      </div>
                      {sidebarOpen && (
                        <span className="truncate text-sm font-medium tracking-tight">
                          {item.title}
                        </span>
                      )}
                    </>
                  )}
                </NavLink>
              );

              return (
                <div key={item.id}>{withCollapsedTooltip(sidebarOpen, item.title, link)}</div>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}
