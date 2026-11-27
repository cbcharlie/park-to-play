export type Gear = "P" | "R" | "N" | "D";

export interface Cartridge {
  id: string;
  title: string;
  publisher: string;
  year: number | null;
  bytes: ArrayBuffer;
  size: number;
  mapper: number;
  prgKb: number;
  chrKb: number;
  builtin: boolean;
  source: "builtin" | "usb" | "file";
  sourcePath?: string;
  /** archive the cartridge was extracted from, if any */
  archive?: string;
  addedAt: number;
  lastPlayed: number | null;
  playMs: number;
  hue: number;
}

export interface SaveStateRecord {
  id: string;
  gameId: string;
  slot: number;
  data: string;
  createdAt: number;
}

export interface PadState {
  a: boolean;
  b: boolean;
  select: boolean;
  start: boolean;
  up: boolean;
  down: boolean;
  left: boolean;
  right: boolean;
}

export const emptyPad = (): PadState => ({
  a: false,
  b: false,
  select: false,
  start: false,
  up: false,
  down: false,
  left: false,
  right: false,
});

export const PAD_LABELS: Record<keyof PadState, string> = {
  a: "A",
  b: "B",
  select: "Select",
  start: "Start",
  up: "D-Pad Up",
  down: "D-Pad Down",
  left: "D-Pad Left",
  right: "D-Pad Right",
};
