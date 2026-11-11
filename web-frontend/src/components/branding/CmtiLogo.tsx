/**
 * CMTI Institutional Logo Component.
 *
 * Renders the official CMTI (Central Manufacturing Technology Institute)
 * logo mark using the supplied original artwork.
 *
 * Variants:
 * - `blue`: Blue logo on light backgrounds (default)
 * - `white`: White logo on dark backgrounds
 * - `auto`: Automatically selects blue for light theme, white for dark theme
 */
interface CmtiLogoProps {
  variant?: 'blue' | 'white' | 'auto';
  height?: string;
  className?: string;
}

export function CmtiLogo({
  variant = 'auto',
  height = 'h-7',
  className = '',
}: CmtiLogoProps) {
  if (variant === 'auto') {
    return (
      <>
        <img
          src="/branding/cmti-logo-blue.png"
          alt="CMTI - Central Manufacturing Technology Institute"
          className={`${height} w-auto object-contain dark:hidden ${className}`}
        />
        <img
          src="/branding/cmti-logo-white.png"
          alt="CMTI - Central Manufacturing Technology Institute"
          className={`${height} w-auto object-contain hidden dark:block ${className}`}
        />
      </>
    );
  }

  const src =
    variant === 'white'
      ? '/branding/cmti-logo-white.png'
      : '/branding/cmti-logo-blue.png';

  return (
    <img
      src={src}
      alt="CMTI - Central Manufacturing Technology Institute"
      className={`${height} w-auto object-contain ${className}`}
    />
  );
}

