/**
 * ZIP cartridge archives.
 *
 * A folder of ROMs is often a folder of .zip files, so archives are expanded
 * before import: every .nes inside becomes a normal library entry, tagged with
 * the archive it came from. Only ZIP (stored/deflate) is handled — 7z and RAR
 * need an external decoder and are rejected with a clear message.
 *
 * In the browser the inflation runs in a worker so a 64 MB pack cannot freeze
 * the head unit; Node (tests) falls back to the synchronous path.
 */
import { unzipSync } from "fflate";
// explicit .ts so the scanner can also be exercised by Node's test runner
import { isZipFile, type ImportEntry } from "./usb.ts";
import { makeCartridgeFilter, ZIP_LIMITS, type ZipWorkerReply, type ZipWorkerRequest } from "./zipFilter.ts";

export interface ExpandProgress {
  archive: string;
  /** 1-based position of the archive being opened */
  index: number;
  total: number;
}

export interface ExpandOptions {
  onProgress?: (progress: ExpandProgress) => void;
}

export interface ExpandResult {
  entries: ImportEntry[];
  /** archives that were opened */
  archives: number;
  /** archives that could not be read (corrupt, encrypted, too large) */
  failed: number;
}

const baseName = (path: string) => path.split("/").filter(Boolean).pop() ?? path;

type Inflated = Array<{ name: string; data: Uint8Array<ArrayBuffer> }>;

async function inflateInWorker(bytes: Uint8Array): Promise<Inflated | null> {
  if (typeof Worker === "undefined") return null;
  const worker = new Worker(new URL("./zip.worker.ts", import.meta.url), { type: "module" });
  try {
    const request: ZipWorkerRequest = { bytes: bytes.buffer as ArrayBuffer, limits: ZIP_LIMITS };
    const reply = await new Promise<ZipWorkerReply>((resolve, reject) => {
      worker.onmessage = (event: MessageEvent<ZipWorkerReply>) => resolve(event.data);
      worker.onerror = () => reject(new Error("archive worker failed"));
      worker.postMessage(request, [request.bytes]);
    });
    if (!reply.ok) return null;
    return reply.files.map((file) => ({ name: file.name, data: new Uint8Array(file.data) }));
  } catch {
    return null;
  } finally {
    worker.terminate();
  }
}

async function inflate(bytes: Uint8Array): Promise<Inflated | null> {
  const fromWorker = await inflateInWorker(bytes);
  if (fromWorker) return fromWorker;
  try {
    const files = unzipSync(bytes, { filter: makeCartridgeFilter() });
    return Object.entries(files).map(([name, data]) => ({ name, data: new Uint8Array(data) }));
  } catch {
    return null;
  }
}

/** Expands every .zip in the list and passes other entries through untouched. */
export async function expandArchives(input: ImportEntry[], options: ExpandOptions = {}): Promise<ExpandResult> {
  const entries: ImportEntry[] = [];
  const archiveTotal = input.filter((entry) => isZipFile(entry.file.name)).length;
  let archiveIndex = 0;
  let archives = 0;
  let failed = 0;

  for (const entry of input) {
    if (!isZipFile(entry.file.name)) {
      entries.push(entry);
      continue;
    }

    archives++;
    archiveIndex++;
    options.onProgress?.({ archive: entry.file.name, index: archiveIndex, total: archiveTotal });

    try {
      const bytes = new Uint8Array(await entry.file.arrayBuffer());
      const files = await inflate(bytes);
      if (!files) {
        failed++;
        continue;
      }

      let added = 0;
      for (const file of files) {
        if (!file.data || file.data.length === 0 || file.data.length > ZIP_LIMITS.maxEntryBytes) continue;
        entries.push({
          file: new File([file.data], baseName(file.name), { type: "application/octet-stream" }),
          path: `${entry.path} > ${file.name}`,
          source: entry.source,
          archive: entry.file.name,
        });
        added++;
      }
      if (added === 0) failed++;
    } catch {
      failed++;
    }
  }

  return { entries: entries.sort((a, b) => a.path.localeCompare(b.path)), archives, failed };
}

/** True when the archive extension is one we can open at all. */
export function isSupportedArchive(name: string): boolean {
  return isZipFile(name);
}
