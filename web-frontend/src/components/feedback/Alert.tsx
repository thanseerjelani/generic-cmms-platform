import React from 'react';
import { AlertCircle, AlertTriangle, CheckCircle2, Info } from 'lucide-react';

export interface AlertProps {
  type?: 'info' | 'success' | 'warning' | 'error';
  title?: string;
  children: React.ReactNode;
  className?: string;
  'data-testid'?: string;
}

export function Alert({
  type = 'info',
  title,
  children,
  className = '',
  'data-testid': testId,
}: AlertProps) {
  const configs = {
    info: {
      border: 'border-border bg-muted/50 text-foreground',
      icon: <Info className="h-4 w-4 text-primary shrink-0" />,
    },
    success: {
      border: 'border-success/30 bg-success/10 text-foreground',
      icon: <CheckCircle2 className="h-4 w-4 text-success shrink-0" />,
    },
    warning: {
      border: 'border-warning/30 bg-warning/10 text-foreground',
      icon: <AlertTriangle className="h-4 w-4 text-warning shrink-0" />,
    },
    error: {
      border: 'border-destructive/30 bg-destructive/10 text-destructive',
      icon: <AlertCircle className="h-4 w-4 text-destructive shrink-0" />,
    },
  };

  const { border, icon } = configs[type];

  return (
    <div
      role={type === 'error' ? 'alert' : 'status'}
      data-testid={testId}
      className={`flex items-start gap-3 rounded-md border p-3.5 text-xs ${border} ${className}`}
    >
      <div className="mt-0.5">{icon}</div>
      <div className="space-y-0.5 flex-1">
        {title && <div className="font-semibold">{title}</div>}
        <div className="text-muted-foreground leading-relaxed">{children}</div>
      </div>
    </div>
  );
}
