import React from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';

export interface BackButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  to?: string;
  label?: string;
  className?: string;
  'data-testid'?: string;
}

export const BackButton: React.FC<BackButtonProps> = ({
  to,
  onClick,
  label = 'Back',
  className = '',
  'data-testid': testId,
  ...rest
}) => {
  const navigate = useNavigate();

  const handleClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    if (onClick) {
      onClick(e);
    } else if (to) {
      navigate(to);
    } else {
      navigate(-1);
    }
  };

  return (
    <button
      type="button"
      onClick={handleClick}
      data-testid={testId}
      className={`group inline-flex items-center gap-2 px-3 py-1.5 text-xs font-semibold text-muted-foreground hover:text-foreground bg-card hover:bg-muted/70 border border-border/80 hover:border-border rounded-lg shadow-2xs transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring select-none ${className}`}
      {...rest}
    >
      <ArrowLeft className="h-3.5 w-3.5 transition-transform duration-150 group-hover:-translate-x-0.5 text-muted-foreground group-hover:text-foreground shrink-0" />
      <span>{label}</span>
    </button>
  );
};

