import React from 'react';
import type {PillarKey} from '../../types/compass';

interface IconProps {
  size?: number;
  className?: string;
}

const baseProps = (size: number, className?: string) => ({
  width: size,
  height: size,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.75,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  className,
  'aria-hidden': true as const,
});

export const CareerAreaIcon: React.FC<IconProps> = ({size = 22, className}) => (
  <svg {...baseProps(size, className)}>
    <rect x="3" y="7" width="18" height="13" rx="2.5" />
    <path d="M9 7V5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2" />
    <path d="M3 12h18" />
    <path d="M12 12v2.5" />
  </svg>
);

export const MoneyAreaIcon: React.FC<IconProps> = ({size = 22, className}) => (
  <svg {...baseProps(size, className)}>
    <circle cx="12" cy="12" r="9" />
    <path d="M9 8h6" />
    <path d="M9 11.5h5.5" />
    <path d="M11 8c1.8 0 3 1.1 3 2.75S12.8 13.5 11 13.5H9l4.5 4.5" />
  </svg>
);

export const LoveAreaIcon: React.FC<IconProps> = ({size = 22, className}) => (
  <svg {...baseProps(size, className)}>
    <path d="M12 20s-7-4.4-8.5-8.7C2.4 8 4.6 5 7.7 5c1.8 0 3.3 1 4.3 2.4C13 6 14.5 5 16.3 5c3.1 0 5.3 3 4.2 6.3C19 15.6 12 20 12 20z" />
  </svg>
);

export const PeaceAreaIcon: React.FC<IconProps> = ({size = 22, className}) => (
  <svg {...baseProps(size, className)}>
    <path d="M3 16h18" />
    <path d="M6 16a6 6 0 0 1 12 0" />
    <path d="M12 5v3" />
    <path d="M6.5 8.5l2 1.8" />
    <path d="M17.5 8.5l-2 1.8" />
    <path d="M6 20h12" />
  </svg>
);

export const HealthAreaIcon: React.FC<IconProps> = ({size = 22, className}) => (
  <svg {...baseProps(size, className)}>
    <circle cx="12" cy="12" r="9" />
    <path d="M6.5 12h2.8l1.6-3.5 2.4 7 1.6-3.5h2.6" />
  </svg>
);

export const AreaIcon: React.FC<{area: PillarKey; size?: number; className?: string}> = ({
  area,
  size = 22,
  className,
}) => {
  switch (area) {
    case 'dharma':
      return <CareerAreaIcon size={size} className={className} />;
    case 'artha':
      return <MoneyAreaIcon size={size} className={className} />;
    case 'kama':
      return <LoveAreaIcon size={size} className={className} />;
    case 'moksha':
      return <PeaceAreaIcon size={size} className={className} />;
    case 'swasthya':
      return <HealthAreaIcon size={size} className={className} />;
  }
};

export const BrainDumpIcon: React.FC<IconProps> = ({size = 20, className}) => (
  <svg {...baseProps(size, className)}>
    <rect x="4" y="4" width="7" height="7" rx="1.5" />
    <rect x="13" y="4" width="7" height="7" rx="1.5" />
    <rect x="4" y="13" width="7" height="7" rx="1.5" />
    <rect x="13" y="13" width="7" height="7" rx="1.5" />
  </svg>
);

export const DecisionCheckIcon: React.FC<IconProps> = ({size = 20, className}) => (
  <svg {...baseProps(size, className)}>
    <path d="M12 3l8 3.5v5.3c0 4.6-3.2 7.8-8 9.2-4.8-1.4-8-4.6-8-9.2V6.5L12 3z" />
    <path d="M8.8 12.2l2.2 2.2 4.4-4.6" />
  </svg>
);

export const WindowsStripIcon: React.FC<IconProps> = ({size = 20, className}) => (
  <svg {...baseProps(size, className)}>
    <rect x="3" y="5" width="18" height="15" rx="2" />
    <path d="M8 3v4M16 3v4M3 10h18" />
    <circle cx="9" cy="15" r="1.4" fill="currentColor" stroke="none" />
    <circle cx="15" cy="15" r="1.4" />
  </svg>
);

export const RunwayIcon: React.FC<IconProps> = ({size = 20, className}) => (
  <svg {...baseProps(size, className)}>
    <path d="M4 17a8 8 0 0 1 16 0" />
    <path d="M12 17l3.5-5.5" />
    <circle cx="12" cy="17" r="1.3" fill="currentColor" stroke="none" />
  </svg>
);

export const JournalIcon: React.FC<IconProps> = ({size = 20, className}) => (
  <svg {...baseProps(size, className)}>
    <path d="M5 4.5A1.5 1.5 0 0 1 6.5 3H19v18H6.5A1.5 1.5 0 0 1 5 19.5v-15z" />
    <path d="M9 8h6M9 12h6M9 16h4" />
  </svg>
);

export const DayRankerIcon: React.FC<IconProps> = ({size = 20, className}) => (
  <svg {...baseProps(size, className)}>
    <path d="M4 18h16" />
    <rect x="5" y="11" width="3.5" height="7" rx="1" />
    <rect x="10.25" y="6" width="3.5" height="12" rx="1" />
    <rect x="15.5" y="13" width="3.5" height="5" rx="1" />
  </svg>
);

export const OfferCompareIcon: React.FC<IconProps> = ({size = 20, className}) => (
  <svg {...baseProps(size, className)}>
    <path d="M12 4v16" />
    <path d="M5 8h14" />
    <path d="M5 8l-2 5h4l-2-5zM19 8l-2 5h4l-2-5z" />
    <path d="M8 20h8" />
  </svg>
);

export const PipelineIcon: React.FC<IconProps> = ({size = 20, className}) => (
  <svg {...baseProps(size, className)}>
    <rect x="3" y="5" width="4.5" height="14" rx="1.2" />
    <rect x="9.75" y="5" width="4.5" height="10" rx="1.2" />
    <rect x="16.5" y="5" width="4.5" height="6" rx="1.2" />
  </svg>
);

export const AskBubbleIcon: React.FC<IconProps> = ({size = 20, className}) => (
  <svg {...baseProps(size, className)}>
    <path d="M20 11.5a7.5 7.5 0 0 1-11.2 6.5L4 19.5l1.4-4.3A7.5 7.5 0 1 1 20 11.5z" />
    <path d="M9 11.5h6M9 8.5h4" />
  </svg>
);

export const MomentClockIcon: React.FC<IconProps> = ({size = 20, className}) => (
  <svg {...baseProps(size, className)}>
    <circle cx="12" cy="12" r="8.5" />
    <path d="M12 7.5V12l3 2" />
  </svg>
);

export const MicIcon: React.FC<IconProps> = ({size = 18, className}) => (
  <svg {...baseProps(size, className)}>
    <rect x="9" y="3" width="6" height="11" rx="3" />
    <path d="M5.5 11.5a6.5 6.5 0 0 0 13 0" />
    <path d="M12 18v3" />
  </svg>
);

export const CheckCircleIcon: React.FC<IconProps> = ({size = 18, className}) => (
  <svg {...baseProps(size, className)}>
    <circle cx="12" cy="12" r="9" />
    <path d="M8.5 12.2l2.3 2.3 4.7-4.8" />
  </svg>
);

export const BellAlertIcon: React.FC<IconProps> = ({size = 18, className}) => (
  <svg {...baseProps(size, className)}>
    <path d="M6 9a6 6 0 1 1 12 0c0 4.5 1.8 6 1.8 6H4.2S6 13.5 6 9z" />
    <path d="M10 19a2 2 0 0 0 4 0" />
  </svg>
);

export const ReportScrollIcon: React.FC<IconProps> = ({size = 20, className}) => (
  <svg {...baseProps(size, className)}>
    <path d="M7 3h10a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z" />
    <path d="M9 8h6M9 12h6M9 16h3.5" />
  </svg>
);

export const GuidePersonIcon: React.FC<IconProps> = ({size = 20, className}) => (
  <svg {...baseProps(size, className)}>
    <circle cx="12" cy="8" r="3.5" />
    <path d="M5 19.5c.8-3.4 3.5-5.5 7-5.5s6.2 2.1 7 5.5" />
  </svg>
);

export const DoChipIcon: React.FC<IconProps> = ({size = 18, className}) => (
  <svg {...baseProps(size, className)}>
    <path d="M5 12.5l4.2 4.2L19 7" />
  </svg>
);

export const AvoidChipIcon: React.FC<IconProps> = ({size = 18, className}) => (
  <svg {...baseProps(size, className)}>
    <circle cx="12" cy="12" r="8.5" />
    <path d="M8.5 15.5l7-7" />
  </svg>
);

export const ColourChipIcon: React.FC<IconProps> = ({size = 18, className}) => (
  <svg {...baseProps(size, className)}>
    <path d="M12 3.5c4.5 5.2 6.5 8.1 6.5 11a6.5 6.5 0 1 1-13 0c0-2.9 2-5.8 6.5-11z" />
  </svg>
);

export const NumberChipIcon: React.FC<IconProps> = ({size = 18, className}) => (
  <svg {...baseProps(size, className)}>
    <path d="M9 4L7 20M17 4l-2 16M4 9h16M3 15h16" />
  </svg>
);

export const ComingSoonIcon: React.FC<IconProps> = ({size = 20, className}) => (
  <svg {...baseProps(size, className)}>
    <circle cx="12" cy="12" r="8.5" strokeDasharray="3 3" />
    <path d="M12 8.5v7M8.5 12h7" />
  </svg>
);
