import { Tooltip } from '@/components/ui/Tooltip';
import { Monitor, Moon, Sun } from 'lucide-react';

import { useUIStore, type Theme } from '@/store/ui.store';

interface ThemeToggleProps {
  className?: string;
}

const OPTIONS: Array<{ value: Theme; label: string; icon: typeof Sun }> = [
  { value: 'light', label: 'Light theme', icon: Sun },
  { value: 'system', label: 'System theme', icon: Monitor },
  { value: 'dark', label: 'Dark theme', icon: Moon },
];

/**
 * Segmented light / system / dark theme control.
 */
export function ThemeToggle({ className = '' }: ThemeToggleProps) {
  const { theme, setTheme } = useUIStore();

  return (
    <Tooltip title="Themes" placement="bottom">
      <div
        role="group"
        aria-label="Color theme"
        className={`inline-flex items-center rounded-full border border-border/70 bg-muted/70 p-1 shadow-sm ${className}`}
      >
        {OPTIONS.map(({ value, label, icon: Icon }) => {
          const isActive = theme === value;
          return (
            <button
              key={value}
              type="button"
              onClick={() => setTheme(value)}
              aria-label={label}
              aria-pressed={isActive}
              className={`inline-flex h-7 w-7 items-center justify-center rounded-full transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-1 ${
                isActive
                  ? 'bg-white text-foreground shadow-sm dark:bg-card'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <Icon className="h-3.5 w-3.5" strokeWidth={1.75} />
            </button>
          );
        })}
      </div>
    </Tooltip>
  );
}
