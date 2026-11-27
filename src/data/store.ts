export type IconName =
  | "cartridge"
  | "drive"
  | "vault"
  | "gamepad"
  | "bolt"
  | "park"
  | "climate"
  | "trip"
  | "radio"
  | "route";

export interface StoreEntry {
  id: string;
  name: string;
  tagline: string;
  category: string;
  version: string;
  size: string;
  rating: number;
  reviews: string;
  icon: IconName;
  accent: string;
  installed: boolean;
  included?: boolean;
}

export const INSTALLED_APPS: StoreEntry[] = [
  {
    id: "pocket-drive",
    name: "Pocket Drive",
    tagline: "8-bit console emulation with Bluetooth controller support.",
    category: "Games",
    version: "2.4.1",
    size: "12.6 MB",
    rating: 4.9,
    reviews: "2,184",
    icon: "cartridge",
    accent: "#2f7bff",
    installed: true,
  },
  {
    id: "cartridge-vault",
    name: "Cartridge Vault",
    tagline: "Import, verify and organise your .nes collection.",
    category: "Games",
    version: "1.8.0",
    size: "3.1 MB",
    rating: 4.7,
    reviews: "906",
    icon: "vault",
    accent: "#8b6bff",
    installed: true,
  },
  {
    id: "controller-lab",
    name: "Controller Lab",
    tagline: "Pair pads, test every button, tune the dead zone.",
    category: "Games",
    version: "1.2.3",
    size: "1.4 MB",
    rating: 4.6,
    reviews: "412",
    icon: "gamepad",
    accent: "#22c39a",
    installed: true,
  },
  {
    id: "save-vault",
    name: "Save Vault",
    tagline: "Four suspend slots per cartridge, stored on the head unit.",
    category: "Games",
    version: "1.1.0",
    size: "900 KB",
    rating: 4.8,
    reviews: "333",
    icon: "drive",
    accent: "#f0a03c",
    installed: true,
  },
];

export const VEHICLE_APPS: StoreEntry[] = [
  {
    id: "charging-planner",
    name: "Charging Planner",
    tagline: "Plan DC stops around your route and arrival charge.",
    category: "Vehicle",
    version: "4.0.2",
    size: "Included",
    rating: 4.5,
    reviews: "5,102",
    icon: "bolt",
    accent: "#2f7bff",
    installed: true,
    included: true,
  },
  {
    id: "parking-assist",
    name: "Parking Assistant",
    tagline: "Reversing camera, guidance lines and distance tones.",
    category: "Vehicle",
    version: "3.6.0",
    size: "Included",
    rating: 4.4,
    reviews: "3,884",
    icon: "park",
    accent: "#22c39a",
    installed: true,
    included: true,
  },
  {
    id: "climate-timers",
    name: "Climate Timers",
    tagline: "Pre-condition the cabin before you leave.",
    category: "Vehicle",
    version: "2.9.1",
    size: "Included",
    rating: 4.3,
    reviews: "2,240",
    icon: "climate",
    accent: "#8b6bff",
    installed: true,
    included: true,
  },
  {
    id: "trip-journal",
    name: "Trip Journal",
    tagline: "Every journey, efficiency and charge, in one log.",
    category: "Vehicle",
    version: "1.5.4",
    size: "Included",
    rating: 4.2,
    reviews: "1,107",
    icon: "trip",
    accent: "#f0a03c",
    installed: true,
    included: true,
  },
];

export const UPCOMING_APPS: StoreEntry[] = [
  {
    id: "drive-radio",
    name: "Drive Radio",
    tagline: "Curated stations that follow the road you are on.",
    category: "Media",
    version: "0.9.0",
    size: "8.2 MB",
    rating: 4.1,
    reviews: "Pre-release",
    icon: "radio",
    accent: "#ff5d7a",
    installed: false,
  },
  {
    id: "route-notes",
    name: "Route Notes",
    tagline: "Pin voice notes to places along your route.",
    category: "Navigation",
    version: "0.7.2",
    size: "4.8 MB",
    rating: 4.0,
    reviews: "Pre-release",
    icon: "route",
    accent: "#22c39a",
    installed: false,
  },
];
