import type { ReactNode, SVGProps } from "react";
import type { IconName } from "../data/store";

type Name =
  | IconName
  | "store"
  | "library"
  | "play"
  | "settings"
  | "car"
  | "lock"
  | "bluetooth"
  | "plus"
  | "trash"
  | "save"
  | "restore"
  | "reset"
  | "expand"
  | "volume"
  | "star"
  | "chevronLeft"
  | "motion"
  | "shield"
  | "pause"
  | "check"
  | "info"
  | "wifi";

const PATHS: Record<Name, ReactNode> = {
  cartridge: (
    <>
      <rect x="5" y="3" width="14" height="18" rx="2" />
      <path d="M8 7h8M8 10h8" />
      <path d="M9 16h6" />
    </>
  ),
  vault: (
    <>
      <rect x="3" y="4" width="18" height="16" rx="3" />
      <circle cx="12" cy="12" r="3.4" />
      <path d="M12 5.4v1.4M12 17.2v1.4M4.8 12h1.4M17.8 12h1.4" />
    </>
  ),
  gamepad: (
    <>
      <path d="M7.5 8h9a5 5 0 0 1 4.8 6.3l-.7 2.5a2.6 2.6 0 0 1-4.5 1.1L14.6 16H9.4l-1.5 1.9a2.6 2.6 0 0 1-4.5-1.1l-.7-2.5A5 5 0 0 1 7.5 8Z" />
      <path d="M7.6 11v3M6.1 12.5h3" />
      <circle cx="16" cy="11.6" r="0.9" />
      <circle cx="18" cy="13.6" r="0.9" />
    </>
  ),
  drive: (
    <>
      <rect x="3" y="5" width="18" height="14" rx="3" />
      <circle cx="12" cy="12" r="3" />
      <path d="M12 5v1.6M12 17.4V19" />
    </>
  ),
  bolt: <path d="M13.4 2 5 13.6h5.2L10 22l8.6-12h-5.4L13.4 2Z" />,
  park: (
    <>
      <rect x="3" y="3" width="18" height="18" rx="5" />
      <path d="M10 17V7h3.2a3 3 0 0 1 0 6H10" />
    </>
  ),
  climate: (
    <>
      <path d="M12 3v18M4.2 7.5l15.6 9M19.8 7.5l-15.6 9" />
      <circle cx="12" cy="12" r="2.6" />
    </>
  ),
  trip: (
    <>
      <path d="M4 19V5a2 2 0 0 1 2-2h9l5 5v11a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2Z" />
      <path d="M14 3v6h6" />
      <path d="M8 13h8M8 16.5h5" />
    </>
  ),
  radio: (
    <>
      <rect x="3" y="8" width="18" height="12" rx="3" />
      <path d="M7 8 16 3M7 15h4" />
      <circle cx="17" cy="14" r="2.2" />
    </>
  ),
  route: (
    <>
      <circle cx="6" cy="18" r="2.4" />
      <circle cx="18" cy="6" r="2.4" />
      <path d="M8.4 18H14a3.5 3.5 0 0 0 0-7h-4a3.5 3.5 0 0 1 0-7h5.6" />
    </>
  ),
  store: (
    <>
      <path d="M4 9.5V19a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9.5" />
      <path d="M3 9.5 5.2 4h13.6L21 9.5a3 3 0 0 1-6 0 3 3 0 0 1-6 0 3 3 0 0 1-6 0Z" />
    </>
  ),
  library: (
    <>
      <rect x="3.5" y="3.5" width="7" height="17" rx="1.6" />
      <rect x="13.5" y="3.5" width="7" height="17" rx="1.6" />
      <path d="M6 8h2M16 8h2" />
    </>
  ),
  play: <path d="M8 5.2v13.6L19 12 8 5.2Z" />,
  settings: (
    <>
      <path d="M4 7h9M17 7h3M4 17h3M11 17h9M4 12h13M21 12h-1" />
      <circle cx="15" cy="7" r="2" />
      <circle cx="9" cy="17" r="2" />
      <circle cx="18.6" cy="12" r="1.6" />
    </>
  ),
  car: (
    <>
      <path d="M5 16.5v2.2a1 1 0 0 0 1 1h1.6a1 1 0 0 0 1-1v-2.2M14.4 16.5v2.2a1 1 0 0 0 1 1H17a1 1 0 0 0 1-1v-2.2" />
      <path d="M3 16.5v-4a2 2 0 0 1 .5-1.3L6.2 8l1.5-3h8.6l1.5 3 2.7 3.2a2 2 0 0 1 .5 1.3v4a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1Z" />
      <path d="M3.4 12.5h17.2" />
    </>
  ),
  lock: (
    <>
      <rect x="4.5" y="10" width="15" height="10.5" rx="2.6" />
      <path d="M8 10V7.6a4 4 0 0 1 8 0V10" />
    </>
  ),
  bluetooth: <path d="M8 6.5 16 17l-4 3.5V3.5L16 7 8 17.5" />,
  plus: <path d="M12 5v14M5 12h14" />,
  trash: (
    <>
      <path d="M4 7h16M9.5 7V4.8h5V7M6.5 7l.9 12.4a1.8 1.8 0 0 0 1.8 1.6h5.6a1.8 1.8 0 0 0 1.8-1.6L17.5 7" />
      <path d="M10 11v6M14 11v6" />
    </>
  ),
  save: (
    <>
      <path d="M5 3.5h11L20.5 8v12.5h-16Z" />
      <path d="M8 3.5v6h7v-6M8 20.5V14h8v6.5" />
    </>
  ),
  restore: (
    <>
      <path d="M4 12a8 8 0 1 0 2.6-5.9" />
      <path d="M4 4v4.4h4.4" />
    </>
  ),
  reset: (
    <>
      <path d="M20 12a8 8 0 1 1-2.6-5.9" />
      <path d="M20 4v4.4h-4.4" />
    </>
  ),
  expand: <path d="M4 9V4h5M20 15v5h-5M15 4h5v5M9 20H4v-5" />,
  volume: (
    <>
      <path d="M4 9.5h3.5L13 5v14l-5.5-4.5H4Z" />
      <path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12" />
    </>
  ),
  star: <path d="m12 3.6 2.6 5.4 5.9.8-4.3 4.1 1 5.9-5.2-2.8-5.2 2.8 1-5.9L3.5 9.8l5.9-.8L12 3.6Z" />,
  chevronLeft: <path d="M14.5 5 7.5 12l7 7" />,
  motion: (
    <>
      <path d="M4 17.5a10 10 0 0 1 16 0" />
      <path d="M7.5 19.5a6 6 0 0 1 9 0" />
      <circle cx="12" cy="12" r="1.6" />
    </>
  ),
  shield: (
    <>
      <path d="M12 3 4.5 6v6.2c0 4.3 3.1 7.6 7.5 8.8 4.4-1.2 7.5-4.5 7.5-8.8V6L12 3Z" />
      <path d="m9 12 2.2 2.2L15.4 10" />
    </>
  ),
  pause: <path d="M9 5v14M15 5v14" />,
  check: <path d="m5 12.5 4.5 4.5L19 7" />,
  info: (
    <>
      <circle cx="12" cy="12" r="8.6" />
      <path d="M12 11v5.4M12 8.2v.2" />
    </>
  ),
  wifi: (
    <>
      <path d="M3.5 9.5a13 13 0 0 1 17 0M6.8 13a8.4 8.4 0 0 1 10.4 0M10 16.2a3.6 3.6 0 0 1 4 0" />
      <circle cx="12" cy="19.2" r="0.9" />
    </>
  ),
};

interface IconProps extends SVGProps<SVGSVGElement> {
  name: Name;
  size?: number;
  filled?: boolean;
}

export function Icon({ name, size = 22, filled = false, ...rest }: IconProps) {
  const solid = filled || name === "play" || name === "star" || name === "bolt";
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={solid ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth={1.6}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...rest}
    >
      {PATHS[name]}
    </svg>
  );
}
