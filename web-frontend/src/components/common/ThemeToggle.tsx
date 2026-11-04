import { Monitor, Moon, Sun } from 'lucide-react';

import { useUIStore } from '@/store/ui.store';

interface ThemeToggleProps {
  className?: string;
}

export function ThemeToggle({ className = '' }: ThemeToggleProps) {
  const { theme, setTheme } = useUIStore();

  const cycleTheme = () => {
    if (theme === 'light') setTheme('dark');
    else if (theme === 'dark') setTheme('system');
    else setTheme('light');
  };

  const getLabel = () => {
    if (theme === 'light') return 'Light theme active. Click for Dark theme.';
    if (theme === 'dark') return 'Dark theme active. Click for System theme.';
    return 'System theme active. Click for Light theme.';
  };

  return (
    <button
      type="button"
      onClick={cycleTheme}
      aria-label={getLabel()}
      title={getLabel()}
      className={`inline-flex h-9 w-9 items-center justify-center rounded-md border border-border bg-card text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${className}`}
    >
      {theme === 'light' && <Sun className="h-4 w-4 text-warning" />}
      {theme === 'dark' && <Moon className="h-4 w-4 text-primary" />}
      {theme === 'system' && <Monitor className="h-4 w-4 text-muted-foreground" />}
    </button>
  );
}
