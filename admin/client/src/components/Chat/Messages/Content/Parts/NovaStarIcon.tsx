import { memo } from 'react';
import { cn } from '~/utils';

type NovaStarIconProps = {
  className?: string;
  size?: number;
};

const NovaStarIcon = memo(({ className, size = 16 }: NovaStarIconProps) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    viewBox="78 96 210 210"
    width={size}
    height={size}
    aria-hidden="true"
    className={cn('shrink-0', className)}
  >
    <g fill="none" stroke="currentColor" strokeMiterlimit="10" strokeWidth="5">
      <polyline points="209.53 174.53 182.63 102.9 155.72 174.53" />
      <line x1="182.63" y1="102.9" x2="182.63" y2="201.44" />
      <polyline points="155.72 227.92 182.63 299.55 209.53 227.92" />
      <line x1="182.63" y1="299.55" x2="182.63" y2="201.01" />
      <polyline points="209.32 228.13 280.95 201.22 209.32 174.32" />
      <line x1="280.95" y1="201.22" x2="182.41" y2="201.22" />
      <polyline points="155.93 174.32 84.3 201.22 155.93 228.13" />
      <line x1="84.3" y1="201.22" x2="182.84" y2="201.22" />
      <polyline points="220.53 201.38 252.15 131.7 182.47 163.32" />
      <line x1="252.15" y1="131.7" x2="182.47" y2="201.38" />
      <polyline points="144.72 201.07 113.1 270.75 182.78 239.13" />
      <line x1="113.1" y1="270.75" x2="182.78" y2="201.07" />
      <polyline points="182.47 239.13 252.15 270.75 220.53 201.07" />
      <line x1="252.15" y1="270.75" x2="182.47" y2="201.07" />
      <polyline points="182.78 163.32 113.1 131.7 144.72 201.38" />
      <line x1="113.1" y1="131.7" x2="182.78" y2="201.38" />
    </g>
    <g fill="currentColor">
      <circle cx="182.63" cy="102.9" r="7.2" />
      <circle cx="182.63" cy="163.75" r="7.2" />
      <circle cx="155.72" cy="174.53" r="7.2" />
      <circle cx="209.53" cy="174.53" r="7.2" />
      <circle cx="182.63" cy="299.55" r="7.2" />
      <circle cx="182.63" cy="238.7" r="7.2" />
      <circle cx="209.53" cy="227.92" r="7.2" />
      <circle cx="155.72" cy="227.92" r="7.2" />
      <circle cx="280.95" cy="201.22" r="7.2" />
      <circle cx="220.1" cy="201.22" r="7.2" />
      <circle cx="84.3" cy="201.22" r="7.2" />
      <circle cx="145.15" cy="201.22" r="7.2" />
      <circle cx="252.15" cy="131.7" r="7.2" />
      <circle cx="113.1" cy="270.75" r="7.2" />
      <circle cx="252.15" cy="270.75" r="7.2" />
      <circle cx="113.1" cy="131.7" r="7.2" />
    </g>
  </svg>
));

export default NovaStarIcon;
