interface IconProps {
  size?: number;
  className?: string;
}

const base = (size: number) => ({
  width: size,
  height: size,
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.8,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
  "aria-hidden": true,
});

export function ClockIcon({ size = 20, className }: IconProps) {
  return (
    <svg {...base(size)} className={className}>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.5V12l3 2" />
    </svg>
  );
}

export function CoffeeIcon({ size = 20, className }: IconProps) {
  return (
    <svg {...base(size)} className={className}>
      <path d="M4 9h12v5.5A4.5 4.5 0 0 1 11.5 19h-3A4.5 4.5 0 0 1 4 14.5V9Z" />
      <path d="M16 10.5h1.6a2.4 2.4 0 0 1 0 4.8H16" />
      <path d="M7 3.8c0 1-.9 1.1-.9 2.2M11 3.8c0 1-.9 1.1-.9 2.2" />
    </svg>
  );
}

export function EnergyIcon({ size = 20, className }: IconProps) {
  return <svg {...base(size)} className={className}><path d="m13 2-8 12h6l-1 8 9-12h-6l0-8Z" /></svg>;
}

export function MenuIcon({ size = 20, className }: IconProps) {
  return <svg {...base(size)} className={className}><path d="M5 7h14M5 12h14M5 17h14" /></svg>;
}

export function CoinIcon({ size = 20, className }: IconProps) {
  return (
    <svg {...base(size)} className={className}>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 6.8v10.4M14.8 9.2c-.6-.9-1.6-1.4-2.8-1.4-1.5 0-2.5.8-2.5 2 0 2.9 5.2 1.3 5.2 4.1 0 1.3-1.1 2.1-2.7 2.1-1.3 0-2.4-.5-3-1.5" />
    </svg>
  );
}

export function ClipboardIcon({ size = 20, className }: IconProps) {
  return (
    <svg {...base(size)} className={className}>
      <rect x="5" y="4.5" width="14" height="16" rx="2" />
      <path d="M9 4.5V3.8A1.3 1.3 0 0 1 10.3 2.5h3.4A1.3 1.3 0 0 1 15 3.8v.7" />
      <path d="M9 9h6M9 12.5h6M9 16h4" />
    </svg>
  );
}

export function UsersIcon({ size = 20, className }: IconProps) {
  return (
    <svg {...base(size)} className={className}>
      <circle cx="9" cy="8" r="3.2" />
      <path d="M3.4 19c.4-3.1 2.6-5.1 5.6-5.1s5.2 2 5.6 5.1" />
      <path d="M15.5 5.5a3 3 0 0 1 0 5.6M17 14c2.1.6 3.3 2.3 3.6 4.4" />
    </svg>
  );
}

export function LinkIcon({ size = 20, className }: IconProps) {
  return (
    <svg {...base(size)} className={className}>
      <path d="M10 13.5a4 4 0 0 0 5.7 0l2.6-2.6a4 4 0 1 0-5.7-5.7l-1 1" />
      <path d="M14 10.5a4 4 0 0 0-5.7 0L5.7 13a4 4 0 1 0 5.7 5.7l1-1" />
    </svg>
  );
}

export function CloseIcon({ size = 20, className }: IconProps) {
  return (
    <svg {...base(size)} className={className}>
      <path d="m6 6 12 12M18 6 6 18" />
    </svg>
  );
}

export function ArrowLeftIcon({ size = 20, className }: IconProps) {
  return (
    <svg {...base(size)} className={className}>
      <path d="M19 12H5M11 18l-6-6 6-6" />
    </svg>
  );
}

export function LogoutIcon({ size = 20, className }: IconProps) {
  return (
    <svg {...base(size)} className={className}>
      <path d="M14 8V5.8A1.8 1.8 0 0 0 12.2 4H6.8A1.8 1.8 0 0 0 5 5.8v12.4A1.8 1.8 0 0 0 6.8 20h5.4a1.8 1.8 0 0 0 1.8-1.8V16" />
      <path d="M10 12h10M17 9l3 3-3 3" />
    </svg>
  );
}

export function SparklesIcon({ size = 20, className }: IconProps) {
  return (
    <svg {...base(size)} className={className}>
      <path d="M12 3.2 13.7 8l4.8 1.7-4.8 1.7L12 16.2l-1.7-4.8L5.5 9.7 10.3 8 12 3.2Z" />
      <path d="M18.5 15.5l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8.8-2.2Z" />
    </svg>
  );
}

export function CheckIcon({ size = 20, className }: IconProps) {
  return (
    <svg {...base(size)} className={className}>
      <path d="m4.5 12.5 4.5 4.5L19.5 6.5" />
    </svg>
  );
}

export function CopyIcon({ size = 20, className }: IconProps) {
  return (
    <svg {...base(size)} className={className}>
      <rect x="8" y="8" width="12" height="12" rx="2" />
      <path d="M16 8V5.8A1.8 1.8 0 0 0 14.2 4H5.8A1.8 1.8 0 0 0 4 5.8v8.4A1.8 1.8 0 0 0 5.8 16H8" />
    </svg>
  );
}

export function MailIcon({ size = 20, className }: IconProps) {
  return (
    <svg {...base(size)} className={className}>
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <path d="m4 7 8 6 8-6" />
    </svg>
  );
}

export function DoorIcon({ size = 20, className }: IconProps) {
  return (
    <svg {...base(size)} className={className}>
      <path d="M5 21V4.8A1.8 1.8 0 0 1 6.8 3h9.4A1.8 1.8 0 0 1 18 4.8V21" />
      <path d="M3 21h18M14 12h.01" />
    </svg>
  );
}

export function SoundIcon({ size = 20, className }: IconProps) {
  return (
    <svg {...base(size)} className={className}>
      <path d="M4.5 9.5h3l4-3.5v12l-4-3.5h-3z" />
      <path d="M15 9a4.2 4.2 0 0 1 0 6M17.5 6.5a7.5 7.5 0 0 1 0 11" />
    </svg>
  );
}

export function MutedIcon({ size = 20, className }: IconProps) {
  return (
    <svg {...base(size)} className={className}>
      <path d="M4.5 9.5h3l4-3.5v12l-4-3.5h-3z" />
      <path d="m16 9 5 5M21 9l-5 5" />
    </svg>
  );
}

export const PROMPT_ICONS: Record<string, string> = {
  coffee: "☕",
  water: "💧",
  chair: "🪑",
  reception: "☎️",
  talk: "💬",
  dot: "🏆",
  jello: "🍮",
  elevator: "🛗",
  swag: "🎁",
  phone: "☎️",
  computer: "🖥️",
  whiteboard: "📝",
  snack: "🍫",
  lunch: "🍱",
};
