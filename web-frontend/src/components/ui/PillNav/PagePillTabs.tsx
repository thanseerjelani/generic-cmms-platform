import { useEffect, useMemo, useState, type MouseEvent, type ReactNode } from 'react';

import { useUIStore } from '@/store/ui.store';
import PillNav from './PillNav';
import type { PillNavItem, PillNavLinkComponentProps } from './PillNav';

import './PagePillTabs.css';

/** MaintOps primary blue (#2563EB) */
const PROJECT_HIGHLIGHT = '#2563EB';

export interface PagePillTabItem {
  id: string;
  label: string;
  icon?: ReactNode;
  ariaLabel?: string;
}

export interface PagePillTabsProps {
  items: PagePillTabItem[];
  activeId: string;
  onChange: (id: string) => void;
  ariaLabel?: string;
  className?: string;
}

function TabButton({
  href: _href,
  className,
  children,
  onClick,
  ...rest
}: PillNavLinkComponentProps) {
  return (
    <button type="button" className={className} onClick={onClick} {...rest}>
      {children}
    </button>
  );
}

function useResolvedPillTheme(): 'light' | 'dark' {
  const theme = useUIStore((s) => s.theme);
  const [systemDark, setSystemDark] = useState(() => {
    if (typeof window === 'undefined') return false;
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  });

  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => setSystemDark(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  if (theme === 'dark') return 'dark';
  if (theme === 'light') return 'light';
  return systemDark ? 'dark' : 'light';
}

/**
 * Full-width page tabs with PillNav glide animation.
 * Slots and ink overlay stay equal-width so the highlight stays aligned.
 */
export function PagePillTabs({
  items,
  activeId,
  onChange,
  ariaLabel = 'Page sections',
  className = '',
}: PagePillTabsProps) {
  const pillTheme = useResolvedPillTheme();

  const navItems: PillNavItem[] = useMemo(
    () =>
      items.map((item) => ({
        label: item.label,
        href: item.id,
        icon: item.icon,
        ariaLabel: item.ariaLabel,
      })),
    [items],
  );

  const handleItemClick = (item: PillNavItem, _index: number, event: MouseEvent<HTMLElement>) => {
    event.preventDefault();
    if (item.href) onChange(item.href);
  };

  return (
    <div className={`page-pill-tabs ${className}`.trim()}>
      <PillNav
        key={`${items.map((i) => i.id).join('|')}-${pillTheme}`}
        items={navItems}
        activeHref={activeId}
        onItemClick={handleItemClick}
        linkComponent={TabButton}
        theme={pillTheme}
        layout="joined"
        itemStyle="plain"
        hoverEffect="glide"
        indicator="pill"
        surface="solid"
        size="sm"
        collapse="never"
        intro={false}
        highlightColor={PROJECT_HIGHLIGHT}
        highlightTextColor="#ffffff"
        ariaLabel={ariaLabel}
      />
    </div>
  );
}
