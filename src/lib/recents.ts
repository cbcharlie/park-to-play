/**
 * Remembers the cartridge that was played last, so the store can offer a
 * one-press "Continue" instead of making the driver walk back through the
 * library every time.
 */
const KEY = "mgu-store:last-cartridge";

export function getLastCartridge(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

export function setLastCartridge(id: string | null): void {
  try {
    if (id) localStorage.setItem(KEY, id);
    else localStorage.removeItem(KEY);
  } catch {
    /* storage may be unavailable; the session still works */
  }
}

const GUIDE_KEY = "mgu-store:guide-seen";

export function hasSeenGuide(): boolean {
  try {
    return localStorage.getItem(GUIDE_KEY) === "1";
  } catch {
    return true;
  }
}

export function markGuideSeen(): void {
  try {
    localStorage.setItem(GUIDE_KEY, "1");
  } catch {
    /* ignored */
  }
}
