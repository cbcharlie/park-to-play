import type { Cartridge, SaveStateRecord } from "./types";

const DB_NAME = "mgu-store";
const DB_VERSION = 2;
const CART_STORE = "cartridges";
const STATE_STORE = "save-states";
const SOURCE_STORE = "sources";

/* ------------------------------------------------------------------ */
/* IndexedDB with an in-memory fallback (private mode, old browsers)   */
/* ------------------------------------------------------------------ */

type Row = { id: string } & Record<string, unknown>;

const memory: Record<string, Map<string, Row>> = {
  [CART_STORE]: new Map(),
  [STATE_STORE]: new Map(),
  [SOURCE_STORE]: new Map(),
};

let dbPromise: Promise<IDBDatabase | null> | null = null;

function openDb(): Promise<IDBDatabase | null> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve) => {
    if (typeof indexedDB === "undefined") {
      resolve(null);
      return;
    }
    let req: IDBOpenDBRequest;
    try {
      req = indexedDB.open(DB_NAME, DB_VERSION);
    } catch {
      resolve(null);
      return;
    }
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(CART_STORE)) {
        db.createObjectStore(CART_STORE, { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains(STATE_STORE)) {
        db.createObjectStore(STATE_STORE, { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains(SOURCE_STORE)) {
        db.createObjectStore(SOURCE_STORE, { keyPath: "id" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => resolve(null);
    req.onblocked = () => resolve(null);
  });
  return dbPromise;
}

async function dbAll<T>(store: string): Promise<T[]> {
  const db = await openDb();
  if (!db) return [...(memory[store]?.values() ?? [])] as T[];
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(store, "readonly");
      const req = tx.objectStore(store).getAll();
      req.onsuccess = () => resolve(req.result as T[]);
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

async function dbPut(store: string, value: Row): Promise<void> {
  const db = await openDb();
  if (!db) {
    memory[store]?.set(value.id, value);
    return;
  }
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(store, "readwrite");
      tx.objectStore(store).put(value);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
}

async function dbDelete(store: string, key: string): Promise<void> {
  const db = await openDb();
  if (!db) {
    memory[store]?.delete(key);
    return;
  }
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(store, "readwrite");
      tx.objectStore(store).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

/* ------------------------------------------------------------------ */
/* iNES parsing                                                        */
/* ------------------------------------------------------------------ */

export const MAPPER_NAMES: Record<number, string> = {
  0: "NROM",
  1: "MMC1",
  2: "UxROM",
  3: "CNROM",
  4: "MMC3",
  5: "MMC5",
  7: "AxROM",
  9: "MMC2",
  11: "Color Dreams",
  34: "BNROM / NINA-001",
  38: "UNIF / PCI556",
  66: "GNROM",
  71: "Camerica",
  79: "NINA-03/06",
  94: "UN1ROM",
  118: "TxSROM",
  119: "TQROM",
  140: "Jaleco JF-11/14",
  180: "UNROM-512",
  240: "Mapper 240",
  241: "Mapper 241",
};

/** Mapper families implemented by the bundled jsnes core. */
export const SUPPORTED_MAPPERS = new Set([0, 1, 2, 3, 4, 5, 7, 9, 11, 34, 38, 66, 71, 79, 94, 118, 119, 140, 180, 240, 241]);

export function isMapperSupported(mapper: number): boolean {
  return SUPPORTED_MAPPERS.has(mapper);
}

export interface RomHeader {
  valid: boolean;
  mapper: number;
  mapperName: string;
  prgKb: number;
  chrKb: number;
  battery: boolean;
  nes2: boolean;
}

export function readRomHeader(bytes: Uint8Array): RomHeader {
  const valid =
    bytes.length > 16 &&
    bytes[0] === 0x4e &&
    bytes[1] === 0x45 &&
    bytes[2] === 0x53 &&
    bytes[3] === 0x1a;
  if (!valid) {
    return { valid: false, mapper: -1, mapperName: "Unknown", prgKb: 0, chrKb: 0, battery: false, nes2: false };
  }
  const flags6 = bytes[6];
  const flags7 = bytes[7];
  const mapper = (flags7 & 0xf0) | (flags6 >> 4);
  const nes2 = (flags7 & 0x0c) === 0x08;
  let prgKb = (bytes[4] * 16) || 0;
  let chrKb = (bytes[5] * 8) || 0;
  if (nes2) {
    const prgMsb = bytes[9] & 0x0f;
    const chrMsb = bytes[9] >> 4;
    prgKb = ((prgMsb << 8) | bytes[4]) * 16;
    chrKb = ((chrMsb << 8) | bytes[5]) * 8;
  }
  return {
    valid: true,
    mapper,
    mapperName: MAPPER_NAMES[mapper] ?? `Mapper ${mapper}`,
    prgKb,
    chrKb,
    battery: (flags6 & 0x02) !== 0,
    nes2,
  };
}

function fnv1a(bytes: Uint8Array): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < bytes.length; i++) {
    h ^= bytes[i];
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}

export function titleFromFileName(name: string): string {
  const base = name.replace(/\.(nes|unf|unif)$/i, "");
  return (
    base
      .replace(/[._]+/g, " ")
      .replace(/\s*[([].*?[)\]]\s*/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .replace(/\b\w/g, (c) => c.toUpperCase()) || "Untitled cartridge"
  );
}

export interface CartridgeOrigin {
  builtin?: boolean;
  source?: Cartridge["source"];
  sourcePath?: string;
  archive?: string;
}

export function cartridgeFromBytes(bytes: Uint8Array, fileName: string, origin: CartridgeOrigin = {}): Cartridge {
  const header = readRomHeader(bytes);
  if (!header.valid) {
    throw new Error("That file is not an iNES cartridge (.nes).");
  }
  const builtin = origin.builtin ?? false;
  const copy = new Uint8Array(bytes);
  const buffer = copy.buffer as ArrayBuffer;
  const hash = fnv1a(bytes.subarray(0, Math.min(bytes.length, 65536)));
  const hue = parseInt(hash.slice(0, 4), 16) % 360;
  return {
    id: builtin ? "builtin-parked-proto" : `${hash}-${bytes.length}`,
    title: builtin ? "Parked Proto" : titleFromFileName(fileName),
    publisher: builtin ? "MGU Labs" : "Local cartridge",
    year: builtin ? 2026 : null,
    bytes: buffer,
    size: bytes.length,
    mapper: header.mapper,
    prgKb: header.prgKb,
    chrKb: header.chrKb,
    builtin,
    source: origin.source ?? (builtin ? "builtin" : "file"),
    sourcePath: origin.sourcePath ?? (builtin ? undefined : fileName),
    archive: origin.archive,
    addedAt: Date.now(),
    lastPlayed: null,
    playMs: 0,
    hue,
  };
}

/* ------------------------------------------------------------------ */
/* Library API                                                         */
/* ------------------------------------------------------------------ */

export async function listCartridges(): Promise<Cartridge[]> {
  const rows = await dbAll<Cartridge>(CART_STORE);
  return rows.sort((a, b) => Number(b.builtin) - Number(a.builtin) || b.addedAt - a.addedAt);
}

export async function putCartridge(cart: Cartridge): Promise<void> {
  await dbPut(CART_STORE, cart as unknown as Row);
}

export async function deleteCartridge(id: string): Promise<void> {
  await dbDelete(CART_STORE, id);
}

export async function saveStateRecord(record: SaveStateRecord): Promise<void> {
  await dbPut(STATE_STORE, record as unknown as Row);
}

export async function getSaveState(gameId: string, slot: number): Promise<SaveStateRecord | undefined> {
  const rows = await dbAll<SaveStateRecord>(STATE_STORE);
  return rows.find((r) => r.gameId === gameId && r.slot === slot);
}

export async function listSaveStates(gameId: string): Promise<SaveStateRecord[]> {
  const rows = await dbAll<SaveStateRecord>(STATE_STORE);
  return rows.filter((r) => r.gameId === gameId).sort((a, b) => a.slot - b.slot);
}

export async function clearSaveStates(gameId: string): Promise<void> {
  const rows = await listSaveStates(gameId);
  await Promise.all(rows.map((r) => dbDelete(STATE_STORE, r.id)));
}

/* ------------------------------------------------------------------ */
/* Remembered cartridge source (a folder handle)                       */
/* ------------------------------------------------------------------ */

export interface SourceRecord {
  id: string;
  handle: unknown;
  name: string;
  count: number;
  scannedAt: number;
}

export async function saveSourceRecord(record: SourceRecord): Promise<void> {
  await dbPut(SOURCE_STORE, record as unknown as Row);
}

export async function loadSourceRecord(): Promise<SourceRecord | undefined> {
  const rows = await dbAll<SourceRecord>(SOURCE_STORE);
  return rows.find((row) => row.id === "usb");
}

export async function deleteSourceRecord(): Promise<void> {
  await dbDelete(SOURCE_STORE, "usb");
}
