import { useEffect, useRef, useState, type DragEvent } from "react";
import { Icon } from "./Icons";
import { CartridgeArt } from "./Art";
import { isMapperSupported, MAPPER_NAMES } from "../lib/roms";
import {
  entriesFromDataTransfer,
  entriesFromFileList,
  folderNameFromFileList,
  supportsFolderPicker,
  USB_FOLDER_HINT,
  type ImportEntry,
  type UsbState,
} from "../lib/usb";
import type { Cartridge } from "../lib/types";

interface LibraryPageProps {
  cartridges: Cartridge[];
  parked: boolean;
  importing: boolean;
  usb: UsbState;
  progress?: string | null;
  onPlay: (id: string) => void;
  onRemove: (id: string) => void;
  onImportFiles: (files: FileList | File[]) => void;
  onAddEntries: (entries: ImportEntry[], folderName?: string) => void;
  onConnectUsb: () => void;
  onRescanUsb: () => void;
  onForgetUsb: () => void;
}

const formatBytes = (bytes: number) => `${(bytes / 1024 / 1024).toFixed(2)} MB`;

const formatTime = (timestamp: number) =>
  new Date(timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

const formatPlayed = (ms: number) => {
  if (!ms) return "Not played yet";
  const minutes = Math.round(ms / 60000);
  if (minutes < 1) return "Played just now";
  if (minutes < 60) return `Played ${minutes} min`;
  return `Played ${(minutes / 60).toFixed(1)} h`;
};

const USB_STATUS_LABEL: Record<UsbState["status"], string> = {
  off: "Not connected",
  permission: "Permission needed",
  ready: "Connected",
  scanning: "Scanning…",
};

export function LibraryPage({
  cartridges,
  parked,
  importing,
  usb,
  progress,
  onPlay,
  onRemove,
  onImportFiles,
  onAddEntries,
  onConnectUsb,
  onRescanUsb,
  onForgetUsb,
}: LibraryPageProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [pending, setPending] = useState<string | null>(null);

  // <input webkitdirectory> has no React prop, so set it on the element
  useEffect(() => {
    const el = folderInputRef.current;
    if (!el) return;
    el.setAttribute("webkitdirectory", "true");
    el.setAttribute("directory", "true");
  }, []);

  const onDrop = (event: DragEvent) => {
    event.preventDefault();
    setDragging(false);
    void entriesFromDataTransfer(event.dataTransfer).then((entries) => {
      const folder = entries.find((entry) => entry.source === "usb")?.path.split("/")[0];
      onAddEntries(entries, folder);
    });
  };

  const openUsbFolder = () => {
    if (supportsFolderPicker()) onConnectUsb();
    else if (folderInputRef.current) folderInputRef.current.click();
    else onConnectUsb();
  };

  const totalBytes = cartridges.reduce((sum, cart) => sum + cart.size, 0);
  const usbActive = usb.status !== "off";

  return (
    <div
      className={`page library${dragging ? " dragging" : ""}`}
      onDragOver={(event) => {
        event.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(event) => {
        if (event.currentTarget === event.target) setDragging(false);
      }}
      onDrop={onDrop}
    >
      <header className="page-head">
        <div>
          <h2>Library</h2>
          <p>
            {cartridges.length} {cartridges.length === 1 ? "cartridge" : "cartridges"} · {formatBytes(totalBytes)} cached on this head
            unit
          </p>
        </div>
        <div className="page-actions">
          <button className="btn primary" onClick={openUsbFolder} disabled={importing || usb.status === "scanning"}>
            <Icon name="drive" size={16} />
            {usbActive ? "Change folder" : "Add USB folder"}
          </button>
          <button className="btn ghost" onClick={() => fileInputRef.current?.click()} disabled={importing}>
            <Icon name="plus" size={16} />
            {importing ? "Importing…" : "Import files"}
          </button>
        </div>
      </header>

      {usbActive && (
        <div className={`source-bar ${usb.status}`}>
          <span className="source-icon">
            <Icon name="drive" size={18} />
          </span>
          <div className="source-copy">
            <strong>
              {usb.name || USB_FOLDER_HINT}
              <span className={`source-tag${usb.status === "permission" ? " warn" : ""}`}>{USB_STATUS_LABEL[usb.status]}</span>
            </strong>
            <span>
              {usb.status === "permission"
                ? "The browser needs permission again before it can read this folder."
                : usb.status === "scanning"
                  ? "Reading .nes files from the folder…"
                  : `${usb.files} cartridge${usb.files === 1 ? "" : "s"} found in the folder${
                      usb.scannedAt ? ` · scanned ${formatTime(usb.scannedAt)}` : ""
                    }`}
            </span>
          </div>
          <div className="source-actions">
            <button className="btn tiny" onClick={onRescanUsb} disabled={usb.status === "scanning"}>
              {usb.status === "permission" ? "Reconnect" : "Rescan"}
            </button>
            <button className="btn tiny" onClick={onForgetUsb} disabled={usb.status === "scanning"}>
              Forget
            </button>
          </div>
        </div>
      )}

      {progress && (
        <div className="progress-note" role="status" aria-live="polite">
          <span className="spinner" aria-hidden="true" />
          {progress} — decompressing in the background
        </div>
      )}

      <div className="lib-grid">
        {cartridges.map((cart) => (
          <article key={cart.id} className="game-card">
            <button className="game-art-btn" onClick={() => onPlay(cart.id)} aria-label={`Play ${cart.title}`}>
              <CartridgeArt cart={cart} />
              <span className="game-play">
                <Icon name="play" size={16} /> {parked ? "Play" : "Parked only"}
              </span>
            </button>
            <div className="game-body">
              <h3>{cart.title}</h3>
              <p className="game-sub">
                {cart.publisher}
                {cart.year ? ` · ${cart.year}` : ""}
              </p>
              <div className="game-meta">
                <span className="chip-xs">{MAPPER_NAMES[cart.mapper] ?? `Mapper ${cart.mapper}`}</span>
                <span className="chip-xs">{formatBytes(cart.size)}</span>
                {!isMapperSupported(cart.mapper) && (
                  <span className="chip-xs warn" title="This mapper family is not implemented by the bundled core">
                    Unsupported
                  </span>
                )}
                {cart.archive && (
                  <span className="chip-xs accent" title={cart.sourcePath}>
                    ZIP
                  </span>
                )}
                {cart.source === "usb" && !cart.archive && (
                  <span className="chip-xs accent" title={cart.sourcePath}>
                    USB
                  </span>
                )}
              </div>
              <div className="game-foot">
                <span className="game-played">{formatPlayed(cart.playMs)}</span>
                {!cart.builtin && (
                  <button
                    className={`icon-btn${pending === cart.id ? " danger" : ""}`}
                    title={pending === cart.id ? "Confirm remove" : "Remove cartridge"}
                    onClick={() => {
                      if (pending === cart.id) {
                        onRemove(cart.id);
                        setPending(null);
                      } else {
                        setPending(cart.id);
                        window.setTimeout(() => setPending((p) => (p === cart.id ? null : p)), 3000);
                      }
                    }}
                  >
                    {pending === cart.id ? <span className="confirm-text">Remove?</span> : <Icon name="trash" size={15} />}
                  </button>
                )}
              </div>
            </div>
          </article>
        ))}

        <button className="add-card" onClick={openUsbFolder}>
          <span className="add-card-icon">
            <Icon name="drive" size={22} />
          </span>
          <strong>Add a USB folder</strong>
          <span>
            Point Pocket Drive at the {USB_FOLDER_HINT} folder on the drive, or drop a folder, .nes files or .zip archives here
          </span>
        </button>
      </div>

      <div className="lib-note">
        <Icon name="info" size={15} />
        <p>
          Cartridges are cached on the head unit so they start instantly, and the drive stays the source of truth: reconnect it and
          press Rescan to pick up new files. Expected layout is <code>/{USB_FOLDER_HINT}/*.nes</code> on the drive — subfolders are
          scanned too, and <code>.zip</code> archives are unpacked in place (one archive can hold several cartridges). Removing a file
          from the drive leaves its cached copy until you remove it here. Use copies you are entitled to.
        </p>
      </div>

      {dragging && (
        <div className="drop-veil">
          <Icon name="drive" size={34} />
          <strong>Drop a folder or .nes files to import</strong>
        </div>
      )}

      <input
        ref={fileInputRef}
        type="file"
        accept=".nes,.zip,.unf,.unif,application/octet-stream,application/zip"
        multiple
        hidden
        onChange={(event) => {
          if (event.target.files?.length) onImportFiles(event.target.files);
          event.target.value = "";
        }}
      />
      <input
        ref={folderInputRef}
        type="file"
        hidden
        multiple
        onChange={(event) => {
          const files = event.target.files;
          if (files?.length) {
            onAddEntries(entriesFromFileList(files), folderNameFromFileList(files) ?? undefined);
          }
          event.target.value = "";
        }}
      />
    </div>
  );
}
