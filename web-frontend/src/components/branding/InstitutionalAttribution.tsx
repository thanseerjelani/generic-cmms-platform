/**
 * Institutional Attribution Component.
 *
 * Renders the official CMTI attribution line:
 * "Developed & Managed by [CMTI Logo]"
 * Used across the sidebar footer, authentication cards, and page footers.
 */
import { CmtiLogo } from './CmtiLogo';

interface InstitutionalAttributionProps {
  variant?: 'sidebar' | 'footer' | 'auth';
  className?: string;
}

export function InstitutionalAttribution({
  variant = 'footer',
  className = '',
}: InstitutionalAttributionProps) {
  if (variant === 'sidebar') {
    return (
      <div className={`flex items-center gap-2.5 px-1 py-1 ${className}`}>
        <span className="text-xs font-medium text-slate-400 whitespace-nowrap">
          Developed &amp; Managed by
        </span>
        <img
          src="/branding/cmti-logo-white.png"
          alt="CMTI"
          className="h-6 w-auto object-contain opacity-90"
        />
      </div>
    );
  }

  if (variant === 'auth') {
    return (
      <div
        className={`flex items-center justify-center gap-2.5 text-xs text-muted-foreground ${className}`}
      >
        <span className="font-medium text-foreground/80">Developed &amp; Managed by</span>
        <CmtiLogo variant="auto" height="h-7" />
      </div>
    );
  }

  // Default footer variant
  return (
    <div
      className={`flex items-center gap-2.5 text-xs text-muted-foreground ${className}`}
    >
      <span className="font-medium text-foreground/80">Developed &amp; Managed by</span>
      <CmtiLogo variant="auto" height="h-6" />
    </div>
  );
}
