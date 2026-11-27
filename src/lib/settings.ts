export interface Settings {
  volume: number;
  muted: boolean;
  scanlines: boolean;
}

const KEY = "mgu-store:settings";

export const DEFAULT_SETTINGS: Settings = {
  volume: 0.7,
  muted: false,
  scanlines: true,
};

export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<Settings>;
    return {
      volume: typeof parsed.volume === "number" ? parsed.volume : DEFAULT_SETTINGS.volume,
      muted: typeof parsed.muted === "boolean" ? parsed.muted : DEFAULT_SETTINGS.muted,
      scanlines: typeof parsed.scanlines === "boolean" ? parsed.scanlines : DEFAULT_SETTINGS.scanlines,
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function persistSettings(settings: Settings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(settings));
  } catch {
    /* storage may be unavailable; settings stay in memory */
  }
}
