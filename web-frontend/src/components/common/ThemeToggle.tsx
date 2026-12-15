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

  const currentOption = OPTIONS.find((opt) => opt.value === theme) ?? OPTIONS[0];
  const CurrentIcon = currentOption.icon;

  const handleCycleTheme = () => {
    const idx = OPTIONS.findIndex((opt) => opt.value === theme);
    const next = OPTIONS[(idx + 1) % OPTIONS.length];
    setTheme(next.value);
  };

  return (
    <>
      <button
        type="button"
        onClick={handleCycleTheme}
        aria-label="Switch theme mode"
        title={currentOption.label}
        className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-foreground/80 hover:bg-muted/70 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 transition-colors sm:hidden"
      >
        <CurrentIcon className="h-5 w-5" strokeWidth={1.75} />
      </button>

      <Tooltip title="Themes" placement="bottom">
        <div
          role="group"
          aria-label="Color theme"
          className={`hidden sm:inline-flex items-center rounded-full border border-border/70 bg-muted/70 p-1 shadow-sm ${className}`}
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
    </>
  );
}
