/**
 * USB cartridge source.
 *
 * A browser cannot read a drive path such as `/media/usb0/NES` directly, so the
 * app asks the user for the folder once (File System Access API), scans it for
 * .nes files and keeps a handle so later "rescan" passes do not ask again.
 * Production head units replace this module with the media manager's USB mount.
 */

export interface FileHandleLike {
  readonly kind: "file";
  readonly name: string;
  getFile(): Promise<File>;
}

export interface DirectoryHandle {
  readonly kind: "directory";
  readonly name: string;
  values(): AsyncIterableIterator<FileHandleLike | DirectoryHandle>;
  queryPermission?(descriptor: { mode: "read" }): Promise<PermissionState>;
  requestPermission?(descriptor: { mode: "read" }): Promise<PermissionState>;
}

export type CartridgeSource = "usb" | "file";

export interface ImportEntry {
  file: File;
  path: string;
  source: CartridgeSource;
  /** set when the file came out of a .zip */
  archive?: string;
}

export type UsbStatus = "off" | "permission" | "ready" | "scanning";

export interface UsbState {
  status: UsbStatus;
  name: string;
  files: number;
  scannedAt: number | null;
}

export const USB_OFF: UsbState = { status: "off", name: "", files: 0, scannedAt: null };

/** Folder name the production head unit expects on the drive. */
export const USB_FOLDER_HINT = "NES";

const MAX_DEPTH = 4;
const MAX_FILES = 400;
const MAX_BYTES = 8 * 1024 * 1024;
const MAX_ARCHIVE_BYTES = 64 * 1024 * 1024;

export function isRomFile(name: string): boolean {
  return /\.nes$/i.test(name) && !name.startsWith(".");
}

export function isZipFile(name: string): boolean {
  return /\.zip$/i.test(name) && !name.startsWith(".");
}

/** Anything the importer can turn into cartridges: a ROM or a ZIP of ROMs. */
export function isPlayableFile(name: string): boolean {
  return isRomFile(name) || isZipFile(name);
}

type PickerWindow = {
  showDirectoryPicker?: (options?: { mode?: "read" | "readwrite"; id?: string }) => Promise<DirectoryHandle>;
};

export function supportsFolderPicker(): boolean {
  if (typeof window === "undefined") return false;
  return typeof (window as unknown as PickerWindow).showDirectoryPicker === "function";
}

export function supportsFolderInput(): boolean {
  if (typeof document === "undefined") return false;
  const input = document.createElement("input");
  return "webkitdirectory" in input || "directory" in input;
}

/** Opens the OS folder picker. Returns null when the user cancels. */
export async function pickDirectory(): Promise<DirectoryHandle | null> {
  const picker = (window as unknown as PickerWindow).showDirectoryPicker;
  if (!picker) return null;
  try {
    return await picker.call(window, { mode: "read", id: "mgu-cartridge-source" });
  } catch (error) {
    if ((error as DOMException)?.name === "AbortError") return null;
    throw error;
  }
}

export async function hasReadPermission(handle: DirectoryHandle): Promise<boolean> {
  if (!handle.queryPermission) return true;
  try {
    return (await handle.queryPermission({ mode: "read" })) === "granted";
  } catch {
    return false;
  }
}

export async function requestReadPermission(handle: DirectoryHandle): Promise<boolean> {
  if (!handle.requestPermission) return true;
  try {
    return (await handle.requestPermission({ mode: "read" })) === "granted";
  } catch {
    return false;
  }
}

/**
 * Recursively collects .nes files. Folders named like a hidden directory are
 * skipped, depth and file count are bounded so a drive full of photos cannot
 * stall the head unit.
 */
export async function collectFromDirectory(handle: DirectoryHandle): Promise<ImportEntry[]> {
  const found: ImportEntry[] = [];

  const walk = async (dir: DirectoryHandle, prefix: string, depth: number): Promise<void> => {
    if (depth > MAX_DEPTH || found.length >= MAX_FILES) return;
    for await (const entry of dir.values()) {
      if (found.length >= MAX_FILES) return;
      if (entry.name.startsWith(".")) continue;
      if (entry.kind === "directory") {
        await walk(entry, `${prefix}${entry.name}/`, depth + 1);
        continue;
      }
      if (!isPlayableFile(entry.name)) continue;
      const file = await entry.getFile();
      const limit = isZipFile(entry.name) ? MAX_ARCHIVE_BYTES : MAX_BYTES;
      if (file.size === 0 || file.size > limit) continue;
      found.push({ file, path: `${prefix}${entry.name}`, source: "usb" });
    }
  };

  await walk(handle, "", 0);
  return found.sort((a, b) => a.path.localeCompare(b.path));
}

/* ------------------------------------------------------------------ */
/* Drag & drop: files, or whole folders dragged from the drive         */
/* ------------------------------------------------------------------ */

function readEntries(entry: FileSystemDirectoryEntry): Promise<FileSystemEntry[]> {
  const reader = entry.createReader();
  return new Promise((resolve) => {
    const all: FileSystemEntry[] = [];
    const read = () => {
      reader.readEntries(
        (batch: FileSystemEntry[]) => {
          if (!batch.length) {
            resolve(all);
            return;
          }
          all.push(...batch);
          read();
        },
        () => resolve(all),
      );
    };
    read();
  });
}

function entryToFile(entry: FileSystemFileEntry): Promise<File> {
  return new Promise((resolve, reject) => entry.file(resolve, reject));
}

async function walkEntry(entry: FileSystemEntry, prefix: string, depth: number, out: ImportEntry[]): Promise<void> {
  if (out.length >= MAX_FILES || depth > MAX_DEPTH || entry.name.startsWith(".")) return;
  if (entry.isFile) {
    if (!isPlayableFile(entry.name)) return;
    const file = await entryToFile(entry as FileSystemFileEntry);
    const limit = isZipFile(entry.name) ? MAX_ARCHIVE_BYTES : MAX_BYTES;
    if (file.size === 0 || file.size > limit) return;
    out.push({ file, path: `${prefix}${entry.name}`, source: depth > 0 ? "usb" : "file" });
    return;
  }
  if (entry.isDirectory) {
    const children = await readEntries(entry as FileSystemDirectoryEntry);
    for (const child of children) {
      await walkEntry(child, `${prefix}${entry.name}/`, depth + 1, out);
    }
  }
}

/** Handles both loose files and folders dropped onto the library page. */
export async function entriesFromDataTransfer(transfer: DataTransfer | null): Promise<ImportEntry[]> {
  if (!transfer) return [];
  const out: ImportEntry[] = [];
  const items = Array.from(transfer.items ?? []);
  const entries = items
    .map((item) => (typeof item.webkitGetAsEntry === "function" ? item.webkitGetAsEntry() : null))
    .filter((entry): entry is FileSystemEntry => Boolean(entry));

  if (entries.length) {
    for (const entry of entries) await walkEntry(entry, "", 0, out);
    return out.sort((a, b) => a.path.localeCompare(b.path));
  }

  // fallback for browsers that only expose the file list
  for (const file of Array.from(transfer.files ?? [])) {
    if (!isPlayableFile(file.name)) continue;
    out.push({ file, path: file.name, source: "file" });
  }
  return out;
}

/** Files chosen through the <input webkitdirectory> fallback. */
export function entriesFromFileList(files: FileList | File[]): ImportEntry[] {
  return Array.from(files)
    .filter((file) => isPlayableFile(file.name))
    .map((file) => {
      const relative = (file as File & { webkitRelativePath?: string }).webkitRelativePath;
      const path = relative && relative.includes("/") ? relative.slice(relative.indexOf("/") + 1) : file.name;
      return { file, path, source: relative ? "usb" : "file" } as ImportEntry;
    });
}

export function folderNameFromFileList(files: FileList | File[]): string | null {
  for (const file of Array.from(files)) {
    const relative = (file as File & { webkitRelativePath?: string }).webkitRelativePath;
    if (relative?.includes("/")) return relative.split("/")[0];
  }
  return null;
}
