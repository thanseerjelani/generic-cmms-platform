import { ChevronDown, Search } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';

import { cn } from '@/lib/utils';

export interface SearchableFilterOption {
  value: string;
  label: string;
  searchText?: string;
}

interface SearchableFilterSelectProps {
  ariaLabel: string;
  value: string;
  onChange: (value: string) => void;
  options: SearchableFilterOption[];
  allLabel: string;
  searchPlaceholder: string;
  className?: string;
}

export function SearchableFilterSelect({
  ariaLabel,
  value,
  onChange,
  options,
  allLabel,
  searchPlaceholder,
  className,
}: SearchableFilterSelectProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const containerRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  const selectedLabel = options.find((opt) => opt.value === value)?.label ?? allLabel;

  const filteredOptions = useMemo(() => {
    const term = query.trim().toLowerCase();
    if (!term) return options;
    return options.filter((opt) => {
      const haystack = `${opt.label} ${opt.searchText ?? ''}`.toLowerCase();
      return haystack.includes(term);
    });
  }, [options, query]);

  useEffect(() => {
    if (!open) return;
    searchRef.current?.focus();

    const handlePointerDown = (event: MouseEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) {
        setOpen(false);
        setQuery('');
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        setQuery('');
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const selectValue = (next: string) => {
    onChange(next);
    setOpen(false);
    setQuery('');
  };

  return (
    <div ref={containerRef} className={cn('relative min-w-[150px] max-w-[220px]', className)}>
      <button
        type="button"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
        className="flex h-9 w-full items-center justify-between gap-2 rounded-md border border-border bg-background px-2.5 text-left text-xs text-foreground hover:bg-muted/40 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
      >
        <span className="min-w-0 truncate">{selectedLabel}</span>
        <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
      </button>

      {open && (
        <div className="absolute left-0 z-30 mt-1 w-64 rounded-md border border-border bg-card p-2 shadow-lg">
          <div className="relative mb-2">
            <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <input
              ref={searchRef}
              type="search"
              aria-label={`${ariaLabel} search`}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={searchPlaceholder}
              className="h-8 w-full rounded-md border border-border bg-background pl-7 pr-2 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
            />
          </div>
          <ul role="listbox" aria-label={ariaLabel} className="max-h-48 overflow-y-auto">
            <li>
              <button
                type="button"
                role="option"
                aria-selected={!value}
                onClick={() => selectValue('')}
                className={cn(
                  'flex w-full rounded px-2 py-1.5 text-left text-xs hover:bg-muted',
                  !value ? 'bg-primary/10 font-medium text-primary' : 'text-foreground'
                )}
              >
                {allLabel}
              </button>
            </li>
            {filteredOptions.map((opt) => (
              <li key={opt.value}>
                <button
                  type="button"
                  role="option"
                  aria-selected={value === opt.value}
                  onClick={() => selectValue(opt.value)}
                  className={cn(
                    'flex w-full rounded px-2 py-1.5 text-left text-xs hover:bg-muted',
                    value === opt.value
                      ? 'bg-primary/10 font-medium text-primary'
                      : 'text-foreground'
                  )}
                >
                  <span className="truncate">{opt.label}</span>
                </button>
              </li>
            ))}
            {filteredOptions.length === 0 && (
              <li className="px-2 py-1.5 text-xs text-muted-foreground">No matches</li>
            )}
          </ul>
        </div>
      )}
    </div>
  );
}
