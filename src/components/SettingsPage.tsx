import { Icon } from "./Icons";
import type { Settings } from "../lib/settings";
import type { GamepadInfo } from "../lib/usePad";
import type { VehicleState } from "../lib/useVehicle";
import { USB_FOLDER_HINT, type UsbState } from "../lib/usb";

interface SettingsPageProps {
  settings: Settings;
  onChange: (settings: Settings) => void;
  gamepad: GamepadInfo;
  vehicle: VehicleState;
  usb: UsbState;
  cartridgeCount: number;
  cartridgeBytes: number;
  onPair: () => void;
  onHelp: () => void;
  onNavigateLibrary: () => void;
}

export function SettingsPage({
  settings,
  onChange,
  gamepad,
  vehicle,
  usb,
  cartridgeCount,
  cartridgeBytes,
  onPair,
  onHelp,
  onNavigateLibrary,
}: SettingsPageProps) {
  const update = (patch: Partial<Settings>) => onChange({ ...settings, ...patch });

  return (
    <div className="page settings">
      <header className="page-head">
        <div>
          <h2>Settings</h2>
          <p>Park To Play · Pocket Drive 2.4.1 · MGU 7.0</p>
        </div>
      </header>

      <section className="panel">
        <div className="panel-head">
          <h3>Driving safety</h3>
          <span className="pill ok">
            <Icon name="lock" size={13} /> Enforced
          </span>
        </div>
        <div className="setting-row">
          <div className="setting-copy">
            <h4>Parked-only gameplay</h4>
            <p>
              Frames are only produced when the gear selector reads P and the wheel-speed signal reads zero. This setting cannot be
              turned off: it is a vehicle requirement, not a preference.
            </p>
          </div>
          <span className="toggle locked">
            <span className="knob" />
          </span>
        </div>
        <div className="setting-row tight">
          <div className="setting-copy">
            <h4>Current interlock state</h4>
            <p>
              Gear {vehicle.gear} · {vehicle.motion ? "motion detected" : "no motion"}
              {vehicle.sensor === "unavailable" ? " · motion sensor unavailable on this device" : ""}
            </p>
          </div>
          <span className={`pill${vehicle.parked ? " ok" : " warn"}`}>{vehicle.parked ? "Unlocked" : "Locked"}</span>
        </div>
      </section>

      <section className="panel">
        <div className="panel-head">
          <h3>Controller</h3>
          <button className="btn tiny" onClick={onPair}>
            <Icon name="bluetooth" size={14} /> Pair
          </button>
        </div>
        <div className="setting-row">
          <div className="setting-copy">
            <h4>{gamepad.connected ? gamepad.id : "No controller connected"}</h4>
            <p>
              {gamepad.connected
                ? `Mapping: ${gamepad.mapping || "non-standard"} · Player 1`
                : "Pair a Bluetooth pad from the vehicle's device list, then press any button so the browser exposes it."}
            </p>
          </div>
          <span className={`pill${gamepad.connected ? " ok" : ""}`}>{gamepad.connected ? "Connected" : "Idle"}</span>
        </div>
        <div className="mapping-grid">
          {[
            ["D-Pad / Left stick", "Steer"],
            ["A (bottom)", "NES A"],
            ["B (right)", "NES B"],
            ["Start", "Start"],
            ["Back / Select", "Select"],
            ["Enter", "Start (keyboard)"],
            ["Z / X", "B / A (keyboard)"],
            ["Arrows or WASD", "Steer (keyboard)"],
          ].map(([key, action]) => (
            <div className="mapping-row" key={key}>
              <span className="mapping-key">{key}</span>
              <span className="mapping-action">{action}</span>
            </div>
          ))}
        </div>
      </section>

      <section className="panel">
        <div className="panel-head">
          <h3>Display</h3>
        </div>
        <div className="setting-row">
          <div className="setting-copy">
            <h4>CRT scanlines</h4>
            <p>Adds a subtle scanline overlay to the 256×240 output.</p>
          </div>
          <button
            className={`toggle${settings.scanlines ? " on" : ""}`}
            role="switch"
            aria-checked={settings.scanlines}
            onClick={() => update({ scanlines: !settings.scanlines })}
          >
            <span className="knob" />
          </button>
        </div>
        <div className="setting-row">
          <div className="setting-copy">
            <h4>Integer scaling</h4>
            <p>Nearest-neighbour scaling keeps pixels square at any screen size.</p>
          </div>
          <span className="pill ok">Always on</span>
        </div>
      </section>

      <section className="panel">
        <div className="panel-head">
          <h3>Audio</h3>
          <span className="pill">{settings.muted ? "Muted" : `${Math.round(settings.volume * 100)}%`}</span>
        </div>
        <div className="setting-row">
          <div className="setting-copy">
            <h4>Console volume</h4>
            <p>Uses the vehicle's media channel; the chime is muted automatically when gameplay locks.</p>
          </div>
          <div className="volume-control">
            <button className="icon-btn" onClick={() => update({ muted: !settings.muted })} title="Mute">
              <Icon name="volume" size={17} />
            </button>
            <input
              type="range"
              min={0}
              max={100}
              value={Math.round(settings.volume * 100)}
              onChange={(event) => update({ volume: Number(event.target.value) / 100, muted: false })}
            />
          </div>
        </div>
      </section>

      <section className="panel">
        <div className="panel-head">
          <h3>Cartridge storage</h3>
          <button className="btn tiny" onClick={onNavigateLibrary}>
            <Icon name="library" size={14} /> Library
          </button>
        </div>
        <div className="setting-row">
          <div className="setting-copy">
            <h4>USB drive folder</h4>
            <p>
              {usb.status === "off"
                ? `Not connected. Add the ${USB_FOLDER_HINT} folder from the drive in the library.`
                : usb.status === "permission"
                  ? `${usb.name} — read access needs to be granted again.`
                  : `${usb.name} — ${usb.files} cartridge${usb.files === 1 ? "" : "s"} found (.nes and .zip)${
                      usb.scannedAt ? `, last scan ${new Date(usb.scannedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}` : ""
                    }.`}
            </p>
          </div>
          <span className={`pill${usb.status === "ready" ? " ok" : usb.status === "permission" ? " warn" : ""}`}>
            {usb.status === "off" ? "Not connected" : usb.status === "permission" ? "Permission needed" : usb.status === "scanning" ? "Scanning" : "Connected"}
          </span>
        </div>
        <div className="setting-row">
          <div className="setting-copy">
            <h4>Head-unit cache</h4>
            <p>
              Imported cartridges are stored in the local database so they launch without the drive attached. Removing a file from the
              drive does not delete its cached copy.
            </p>
          </div>
          <span className="pill">
            {cartridgeCount} · {(cartridgeBytes / 1024 / 1024).toFixed(2)} MB
          </span>
        </div>
        <p className="storage-note">
          On a production MGU the media manager mounts the drive and Pocket Drive reads <code>/media/usb0/{USB_FOLDER_HINT}</code>{" "}
          directly. The folder picker in this prototype is the browser stand-in for that path.
        </p>
      </section>

      <section className="panel">
        <div className="panel-head">
          <h3>About the emulator</h3>
        </div>
        <div className="about-grid">
          <div>
            <span className="about-label">Core</span>
            <span className="about-value">jsnes 2.1.0 · cycle-stepped 6502 + PPU + APU</span>
          </div>
          <div>
            <span className="about-label">Mappers</span>
            <span className="about-value">0, 1, 2, 3, 4, 5, 7, 9, 11, 34, 38, 66, 71, 79, 94, 118, 119, 140, 180, 240, 241</span>
          </div>
          <div>
            <span className="about-label">Video</span>
            <span className="about-value">256×240 NTSC, 60.0988 Hz, integer scaled</span>
          </div>
          <div>
            <span className="about-label">Input</span>
            <span className="about-value">Gamepad API (Bluetooth), keyboard, on-screen pad</span>
          </div>
        </div>
        <div className="about-actions">
          <button className="btn ghost" onClick={onNavigateLibrary}>
            <Icon name="library" size={15} /> Manage cartridges
          </button>
          <button className="btn ghost" onClick={onHelp}>
            <Icon name="info" size={15} /> Quick guide <span className="kbd-hint">?</span>
          </button>
        </div>
      </section>

      <p className="legal">
        Park To Play interface prototype. Not affiliated with BMW AG. This build is a browser application: a production iDrive 7 head
        unit needs an OEM-signed integration, which is outside the scope of a prototype.
      </p>
    </div>
  );
}
