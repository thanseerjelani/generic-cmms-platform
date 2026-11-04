import React from 'react';
import { BackButton } from '@/components/navigation/BackButton';

export interface SubPageHeaderProps {
  backTo?: string;
  backLabel?: string;
  onBack?: () => void;
  backTestId?: string;
  title?: React.ReactNode;
  subtitle?: React.ReactNode;
  actions?: React.ReactNode;
  badge?: React.ReactNode;
  className?: string;
}

export interface SubPageContainerProps {
  children: React.ReactNode;
  header?: SubPageHeaderProps;
  className?: string;
  'data-testid'?: string;
}

export const SubPageContainer: React.FC<SubPageContainerProps> = ({
  children,
  header,
  className = '',
  'data-testid': testId,
}) => {
  return (
    <div
      data-testid={testId}
      className={`w-full space-y-6 animate-slide-in-right ${className}`}
      style={{
        animation: 'slide-in-right 0.9s cubic-bezier(0.16, 1, 0.3, 1) both',
        willChange: 'transform, opacity',
      }}
    >
      {header && (
        <div className={`space-y-3.5 border-b border-border/80 pb-4 ${header.className || ''}`}>
          {/* Top navigation row: back button separated from content */}
          {(header.backTo || header.onBack || header.backLabel) && (
            <div className="flex items-center justify-between">
              <BackButton
                to={header.backTo}
                onClick={header.onBack}
                label={header.backLabel || 'Back'}
                data-testid={header.backTestId}
              />
              {header.badge && <div>{header.badge}</div>}
            </div>
          )}

          {/* Heading row: Clean title without plus icon, actions aligned right */}
          {(header.title || header.actions) && (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                {typeof header.title === 'string' ? (
                  <h1 className="text-2xl font-bold tracking-tight text-foreground">
                    {header.title}
                  </h1>
                ) : (
                  header.title
                )}
                {header.subtitle && (
                  <p className="text-xs text-muted-foreground mt-1">
                    {header.subtitle}
                  </p>
                )}
              </div>
              {header.actions && (
                <div className="flex items-center gap-2 shrink-0">
                  {header.actions}
                </div>
              )}
            </div>
          )}
        </div>
      )}
      {children}
    </div>
  );
};

