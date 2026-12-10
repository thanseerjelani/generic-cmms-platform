import React from 'react';
import { Tooltip as AntTooltip, type TooltipProps as AntTooltipProps } from 'antd';

export type TooltipProps = AntTooltipProps & {
  /** When true, renders children directly without a tooltip popup. */
  disabled?: boolean;
};

/**
 * Reusable Tooltip component wrapping Ant Design's Tooltip with consistent
 * defaults across all modules and icon controls.
 */
export const Tooltip: React.FC<TooltipProps> = ({
  children,
  disabled = false,
  mouseEnterDelay = 0.15,
  placement = 'top',
  title,
  ...rest
}) => {
  if (disabled || title === undefined || title === null || title === '') {
    return <>{children}</>;
  }

  return (
    <AntTooltip
      title={title}
      placement={placement}
      mouseEnterDelay={mouseEnterDelay}
      {...rest}
    >
      {children}
    </AntTooltip>
  );
};
