/**
 * Shared rules for reading cartridges out of a ZIP archive. Used by the main
 * thread fallback and by the worker, so both apply identical limits.
 */
export const ZIP_LIMITS = {
  maxEntryBytes: 8 * 1024 * 1024,
  maxUncompressedBytes: 96 * 1024 * 1024,
  maxEntries: 400,
};

export interface ZipEntryInfo {
  name: string;
  originalSize?: number;
}

export function isNeededEntry(name: string): boolean {
  if (!/\.nes$/i.test(name)) return false;
  if (name.startsWith("__MACOSX/") || name.split("/").some((part) => part.startsWith("."))) return false;
  return true;
}

/** A stateful filter: enforces the per-entry and total budgets of one archive. */
export function makeCartridgeFilter(limits = ZIP_LIMITS) {
  let accepted = 0;
  let budget = 0;
  return (info: ZipEntryInfo): boolean => {
    if (accepted >= limits.maxEntries) return false;
    if (!isNeededEntry(info.name)) return false;
    const size = info.originalSize ?? 0;
    if (size > limits.maxEntryBytes) return false;
    if (budget + size > limits.maxUncompressedBytes) return false;
    budget += size;
    accepted++;
    return true;
  };
}

export interface ZipWorkerRequest {
  bytes: ArrayBuffer;
  limits: typeof ZIP_LIMITS;
}

export interface ZipWorkerFile {
  name: string;
  data: ArrayBuffer;
}

export type ZipWorkerReply = { ok: true; files: ZipWorkerFile[] } | { ok: false; error: string };
