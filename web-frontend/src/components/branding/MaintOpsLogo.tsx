/**
 * MaintOps Product Logo Component.
 *
 * Renders the MaintOps brand mark with configurable variants:
 * - `full`: Logo icon + "MaintOps" wordmark (teal/white combo) + optional descriptor
 * - `compact`: Logo icon + "MaintOps" wordmark (no descriptor)
 * - `icon`: Logo icon only (sidebar collapsed, favicon contexts)
 *
 * The wordmark is rendered in Space Grotesk (font-display) with the signature
 * teal-white color combination matching the M-gear emblem.
 */
interface MaintOpsLogoProps {
  /** `hero` = large auth-screen lockup (icon | divider | wordmark + descriptor). */
  variant?: 'full' | 'compact' | 'icon' | 'hero';
  size?: 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
  showDescriptor?: boolean;
  onDark?: boolean;
}

const sizeConfig = {
  sm: { icon: 'h-8 w-8', text: 'text-base', descriptor: 'text-[10px]' },
  md: { icon: 'h-11 w-11', text: 'text-xl', descriptor: 'text-xs' },
  lg: { icon: 'h-14 w-14', text: 'text-2xl', descriptor: 'text-sm' },
  xl: { icon: 'h-20 w-20', text: 'text-3xl', descriptor: 'text-xs' },
};

export function MaintOpsLogo({
  variant = 'full',
  size = 'md',
  className = '',
  showDescriptor = true,
  onDark = true,
}: MaintOpsLogoProps) {
  const config = sizeConfig[size];

  if (variant === 'hero') {
    return (
      <div className={`flex items-center gap-5 xl:gap-6 ${className}`}>
        {/* Logo has ~20% transparent padding on each side; scale up and use
            negative margin to visually compensate so it appears full-size. */}
        <img
          src="/branding/maintops-logo-2.png"
          alt="MaintOps logo"
          className="h-[6.5rem] w-[6.5rem] xl:h-[7.5rem] xl:w-[7.5rem] 2xl:h-[8rem] 2xl:w-[8rem] object-contain shrink-0 -m-3"
        />
        <div aria-hidden="true" className="h-[4.5rem] xl:h-20 w-px bg-border" />
        <div className="min-w-0 select-none">
          <div className="font-display text-[2.75rem] xl:text-[3.25rem] 2xl:text-6xl font-bold tracking-tight leading-none">
            <span className="sr-only">MaintOps</span>
            <span aria-hidden="true" className="text-foreground">Maint</span>
            <span aria-hidden="true" className="text-primary">Ops</span>
          </div>
          <div className="mt-2.5 font-mono text-xs xl:text-[13px] uppercase tracking-[0.28em] text-muted-foreground">
            Industrial Operations Platform
          </div>
        </div>
      </div>
    );
  }

  if (variant === 'icon') {
    return (
      <img
        src="/branding/maintops-logo-2.png"
        alt="MaintOps"
        className={`${config.icon} object-contain shrink-0 ${className}`}
      />
    );
  }

  return (
    <div className={`flex items-center gap-3 ${className}`}>
      <img
        src="/branding/maintops-logo-2.png"
        alt="MaintOps logo"
        className={`${config.icon} object-contain shrink-0 drop-shadow-sm`}
      />
      <div className="overflow-hidden min-w-0">
        <div
          className={`font-display ${config.text} font-bold tracking-tight truncate leading-tight select-none`}
        >
          <span className="sr-only">MaintOps</span>
          <span aria-hidden="true" className="text-primary">Maint</span>
          <span aria-hidden="true" className={onDark ? 'text-white' : 'text-slate-900 dark:text-white'}>Ops</span>
        </div>
        {variant === 'full' && showDescriptor && (
          <div
            className={`${config.descriptor} font-mono tracking-[0.12em] ${onDark ? 'text-slate-300/80 dark:text-muted-foreground' : 'text-muted-foreground'
              } uppercase truncate mt-0.5`}
          >
            Industrial Operations Platform
          </div>
        )}
      </div>
    </div>
  );
}
