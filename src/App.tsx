import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Chrome, type View } from "./components/Chrome";
import { StorePage } from "./components/StorePage";
import { LibraryPage } from "./components/LibraryPage";
import { PlayerPage } from "./components/PlayerPage";
import { SettingsPage } from "./components/SettingsPage";
import { ControllerDialog } from "./components/ControllerDialog";
import { GuideDialog } from "./components/GuideDialog";
import {
  cartridgeFromBytes,
  deleteCartridge,
  deleteSourceRecord,
  listCartridges,
  loadSourceRecord,
  putCartridge,
  saveSourceRecord,
} from "./lib/roms";
import {
  collectFromDirectory,
  entriesFromFileList,
  folderNameFromFileList,
  hasReadPermission,
  pickDirectory,
  requestReadPermission,
  USB_OFF,
  type DirectoryHandle,
  type ImportEntry,
  type UsbState,
} from "./lib/usb";
import { expandArchives } from "./lib/zip";
import { loadSettings, persistSettings, type Settings } from "./lib/settings";
import { useVehicle } from "./lib/useVehicle";
import { usePad } from "./lib/usePad";
import { emptyPad, type Cartridge, type PadState } from "./lib/types";
import { getLastCartridge, hasSeenGuide, markGuideSeen, setLastCartridge } from "./lib/recents";

export default function App() {
  const [view, setView] = useState<View>("store");
  const [cartridges, setCartridges] = useState<Cartridge[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [importing, setImporting] = useState(false);
  const [settings, setSettings] = useState<Settings>(() => loadSettings());
  const [pairOpen, setPairOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [usb, setUsb] = useState<UsbState>(USB_OFF);
  const [progress, setProgress] = useState<string | null>(null);
  const [guideOpen, setGuideOpen] = useState(false);
  const [guideFirstRun, setGuideFirstRun] = useState(false);
  const [lastId, setLastId] = useState<string | null>(() => getLastCartridge());

  const vehicle = useVehicle();
  const inputRef = useRef<PadState>(emptyPad());
  const pad = usePad({ active: view === "player", target: inputRef });
  const toastTimer = useRef<number | null>(null);
  const libraryRef = useRef<Cartridge[]>([]);
  const usbHandleRef = useRef<DirectoryHandle | null>(null);
  libraryRef.current = cartridges;

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 3200);
  }, []);

  /* ---------------------------------------------------------------- */
  /* Import                                                            */
  /* ---------------------------------------------------------------- */

  /** Archives are unpacked in a worker; report which one is open. */
  const expand = useCallback(
    (entries: ImportEntry[]) =>
      expandArchives(entries, {
        onProgress: ({ archive, index, total }) =>
          setProgress(total > 1 ? `Opening ${archive} · ${index} of ${total}` : `Opening ${archive}`),
      }),
    [],
  );

  const ingest = useCallback(async (entries: ImportEntry[]) => {
    let added = 0;
    let duplicates = 0;
    let failed = 0;
    const fresh: Cartridge[] = [];
    const seen = new Set(libraryRef.current.map((cart) => cart.id));

    for (const entry of entries) {
      try {
        const bytes = new Uint8Array(await entry.file.arrayBuffer());
        const cart = cartridgeFromBytes(bytes, entry.file.name, {
          source: entry.source,
          sourcePath: entry.path,
          archive: entry.archive,
        });
        if (seen.has(cart.id)) {
          duplicates++;
          continue;
        }
        seen.add(cart.id);
        await putCartridge(cart);
        fresh.push(cart);
        added++;
      } catch {
        failed++;
      }
    }

    if (fresh.length) setCartridges((prev) => [...prev, ...fresh]);
    return { added, duplicates, failed };
  }, []);

  const syncFolder = useCallback(
    async (handle: DirectoryHandle, name: string, silent: boolean) => {
      setUsb((prev) => ({ ...prev, status: "scanning", name }));
      try {
        const raw = await collectFromDirectory(handle);
        const { entries, archives, failed } = await expand(raw);
        const result = await ingest(entries);
        setProgress(null);
        const scannedAt = Date.now();
        setUsb({ status: "ready", name, files: entries.length, scannedAt });
        await saveSourceRecord({ id: "usb", handle, name, count: entries.length, scannedAt });

        if (!silent) {
          const archiveNote = archives ? ` · ${archives} archive${archives === 1 ? "" : "s"}` : "";
          if (result.added) {
            showToast(`Added ${result.added} cartridge${result.added === 1 ? "" : "s"} from ${name}${archiveNote}`);
          } else if (entries.length === 0) {
            showToast(failed ? `${name}: archives could not be read` : `No .nes files or .zip archives found in ${name}`);
          } else {
            showToast(`${name} is already up to date${archiveNote}`);
          }
        }
      } catch {
        setProgress(null);
        setUsb((prev) => ({ ...prev, status: "permission" }));
        if (!silent) showToast("That folder could not be read");
      }
    },
    [expand, ingest, showToast],
  );

  const connectUsb = useCallback(async () => {
    try {
      const handle = await pickDirectory();
      if (!handle) return;
      usbHandleRef.current = handle;
      await syncFolder(handle, handle.name, false);
    } catch {
      showToast("The folder picker is unavailable here");
    }
  }, [showToast, syncFolder]);

  const rescanUsb = useCallback(async () => {
    const handle = usbHandleRef.current;
    if (!handle) {
      await connectUsb();
      return;
    }
    const granted = await requestReadPermission(handle);
    if (!granted) {
      showToast("Permission to read the folder was declined");
      return;
    }
    await syncFolder(handle, usb.name || handle.name, false);
  }, [connectUsb, showToast, syncFolder, usb.name]);

  const forgetUsb = useCallback(async () => {
    usbHandleRef.current = null;
    await deleteSourceRecord();
    setUsb(USB_OFF);
    showToast("USB folder disconnected — cached cartridges stay in the library");
  }, [showToast]);

  const addEntries = useCallback(
    async (entries: ImportEntry[], folderName?: string) => {
      if (!entries.length) {
        showToast("No .nes files or .zip archives were found");
        return;
      }
      setImporting(true);
      const { entries: expanded, archives, failed } = await expand(entries);
      if (!expanded.length) {
        setProgress(null);
        setImporting(false);
        showToast(failed ? "Those archives could not be read" : "No .nes files were found inside");
        return;
      }
      const result = await ingest(expanded);
      setProgress(null);
      setImporting(false);
      if (folderName) setUsb({ status: "ready", name: folderName, files: expanded.length, scannedAt: Date.now() });
      const archiveNote = archives ? ` (${archives} archive${archives === 1 ? "" : "s"})` : "";
      if (result.added) showToast(`Added ${result.added} cartridge${result.added === 1 ? "" : "s"}${archiveNote}`);
      else if (result.duplicates) showToast("Those cartridges are already in the library");
      else if (result.failed) showToast("Those files are not readable iNES cartridges");
    },
    [expand, ingest, showToast],
  );

  const importFiles = useCallback(
    async (files: FileList | File[]) => {
      const entries = entriesFromFileList(files);
      const folder = folderNameFromFileList(files);
      if (!entries.length) {
        showToast("Choose .nes files or .zip archives");
        return;
      }
      await addEntries(entries, folder ?? undefined);
    },
    [addEntries, showToast],
  );

  /* ---------------------------------------------------------------- */
  /* Boot                                                              */
  /* ---------------------------------------------------------------- */

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const existing = await listCartridges();
      let list = existing;
      if (!list.some((cart) => cart.builtin)) {
        try {
          const response = await fetch("/roms/parked-proto.nes");
          if (response.ok) {
            const bytes = new Uint8Array(await response.arrayBuffer());
            const demo = cartridgeFromBytes(bytes, "parked-proto.nes", { builtin: true });
            await putCartridge(demo);
            list = [demo, ...existing];
          }
        } catch {
          /* the library still works without the demo cartridge */
        }
      }
      if (cancelled) return;
      setCartridges(list);
      setLoading(false);
      if (!hasSeenGuide()) {
        setGuideFirstRun(true);
        setGuideOpen(true);
      }

      const saved = await loadSourceRecord();
      if (!saved || !saved.handle || cancelled) return;
      const handle = saved.handle as DirectoryHandle;
      usbHandleRef.current = handle;
      const granted = await hasReadPermission(handle);
      if (cancelled) return;
      setUsb({
        status: granted ? "ready" : "permission",
        name: saved.name,
        files: saved.count ?? 0,
        scannedAt: saved.scannedAt ?? null,
      });
      if (granted) await syncFolder(handle, saved.name, true);
    })();
    return () => {
      cancelled = true;
    };
  }, [syncFolder]);

  useEffect(() => {
    persistSettings(settings);
  }, [settings]);

  const changeSettings = useCallback((next: Settings) => setSettings(next), []);

  const removeCartridge = useCallback(
    async (id: string) => {
      const cart = libraryRef.current.find((entry) => entry.id === id);
      if (!cart || cart.builtin) return;
      await deleteCartridge(id);
      setCartridges((prev) => prev.filter((entry) => entry.id !== id));
      if (lastId === id) {
        setLastCartridge(null);
        setLastId(null);
      }
      if (activeId === id) {
        setActiveId(null);
        setView("library");
      }
      showToast(`${cart.title} removed`);
    },
    [activeId, lastId, showToast],
  );

  const play = useCallback(
    (id: string) => {
      const cart = libraryRef.current.find((entry) => entry.id === id);
      if (!cart) return;
      setLastCartridge(id);
      setLastId(id);
      setActiveId(id);
      setView("player");
      if (!vehicle.parked) showToast("Gameplay is locked until the car is parked");
    },
    [showToast, vehicle.parked],
  );

  const handlePlayed = useCallback((id: string, ms: number) => {
    const cart = libraryRef.current.find((entry) => entry.id === id);
    if (!cart) return;
    const updated: Cartridge = { ...cart, lastPlayed: Date.now(), playMs: cart.playMs + ms };
    setCartridges((prev) => prev.map((entry) => (entry.id === id ? updated : entry)));
    void putCartridge(updated);
  }, []);

  const activeCart = cartridges.find((cart) => cart.id === activeId) ?? null;
  // "continue" prefers the remembered cartridge, then the most recently played one
  const lastCart =
    (lastId ? cartridges.find((cart) => cart.id === lastId) ?? null : null) ??
    cartridges.filter((cart) => cart.lastPlayed).sort((a, b) => (b.lastPlayed ?? 0) - (a.lastPlayed ?? 0))[0] ??
    null;

  const closeGuide = useCallback(() => {
    markGuideSeen();
    setGuideOpen(false);
    setGuideFirstRun(false);
  }, []);

  const openGuide = useCallback(() => {
    setGuideFirstRun(false);
    setGuideOpen(true);
  }, []);

  // a freshly paired or disconnected pad is worth announcing
  const padWasConnected = useRef(false);
  useEffect(() => {
    const connected = pad.gamepad.connected;
    if (connected && !padWasConnected.current) {
      showToast(`Controller ready — ${pad.gamepad.id.split("(")[0].trim()}`);
    } else if (!connected && padWasConnected.current) {
      showToast("Controller disconnected — keyboard and touch active");
    }
    padWasConnected.current = connected;
  }, [pad.gamepad.connected, pad.gamepad.id, showToast]);

  // "?" or F1 opens the guide from anywhere in the shell
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "?" && event.key !== "F1") return;
      const el = event.target as HTMLElement | null;
      if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA")) return;
      event.preventDefault();
      setGuideFirstRun(false);
      setGuideOpen(true);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const navigate = (next: View) => {
    if (next === "player" && !activeCart) {
      setView("library");
      return;
    }
    setView(next);
  };

  const openLibrary = () => setView("library");
  const libraryBytes = cartridges.reduce((sum, cart) => sum + cart.size, 0);

  let screen: ReactNode;
  if (view === "player" && activeCart) {
    screen = (
      <PlayerPage
        cart={activeCart}
        vehicle={vehicle}
        settings={settings}
        gamepad={pad.gamepad}
        lastPressed={pad.lastPressed}
        inputRef={inputRef}
        touch={pad.touch}
        setTouch={pad.setTouch}
        onExit={() => setView("library")}
        onChangeSettings={changeSettings}
        onToast={showToast}
        onPlayed={handlePlayed}
      />
    );
  } else if (view === "library" || view === "player") {
    screen = (
      <LibraryPage
        cartridges={cartridges}
        parked={vehicle.parked}
        importing={importing}
        usb={usb}
        progress={progress}
        onPlay={play}
        onRemove={(id) => void removeCartridge(id)}
        onImportFiles={(files) => void importFiles(files)}
        onAddEntries={(entries, folder) => void addEntries(entries, folder)}
        onConnectUsb={() => void connectUsb()}
        onRescanUsb={() => void rescanUsb()}
        onForgetUsb={() => void forgetUsb()}
      />
    );
  } else if (view === "settings") {
    screen = (
      <SettingsPage
        settings={settings}
        onChange={changeSettings}
        gamepad={pad.gamepad}
        vehicle={vehicle}
        usb={usb}
        cartridgeCount={cartridges.length}
        cartridgeBytes={libraryBytes}
        onPair={() => setPairOpen(true)}
        onHelp={openGuide}
        onNavigateLibrary={openLibrary}
      />
    );
  } else {
    screen = (
      <StorePage
        cartridges={cartridges}
        parked={vehicle.parked}
        last={lastCart}
        onContinue={() => lastCart && play(lastCart.id)}
        onOpenLibrary={openLibrary}
        onAddCartridge={openLibrary}
        onPlay={play}
      />
    );
  }

  return (
    <>
      <Chrome
        view={view === "player" && !activeCart ? "library" : view}
        onNavigate={navigate}
        vehicle={vehicle}
        gamepad={pad.gamepad}
        activeTitle={activeCart?.title ?? null}
        onPair={() => setPairOpen(true)}
        onHelp={openGuide}
      >
        {loading ? (
          <div className="boot">
            <span className="boot-mark" />
            <p>Loading Park To Play…</p>
          </div>
        ) : (
          screen
        )}
      </Chrome>

      <ControllerDialog open={pairOpen} gamepad={pad.gamepad} onClose={() => setPairOpen(false)} />
      <GuideDialog
        open={guideOpen}
        firstRun={guideFirstRun}
        onClose={closeGuide}
        onOpenLibrary={() => {
          closeGuide();
          openLibrary();
        }}
      />

      <div className={`toast${toast ? " show" : ""}`} role="status" aria-live="polite">
        {toast}
      </div>
    </>
  );
}
