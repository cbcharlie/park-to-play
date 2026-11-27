import { useCallback, useEffect, useRef, useState, type PointerEvent, type RefObject } from "react";
import { NesHost } from "../lib/emulator";
import { getSaveState, isMapperSupported, listSaveStates, MAPPER_NAMES, saveStateRecord, SUPPORTED_MAPPERS } from "../lib/roms";
import type { Cartridge, PadState, SaveStateRecord } from "../lib/types";
import type { Settings } from "../lib/settings";
import type { GamepadInfo } from "../lib/usePad";
import type { VehicleState } from "../lib/useVehicle";
import { PadDiagram } from "./PadDiagram";
import { Icon } from "./Icons";

interface PlayerPageProps {
  cart: Cartridge;
  vehicle: VehicleState;
  settings: Settings;
  gamepad: GamepadInfo;
  lastPressed: string | null;
  inputRef: RefObject<PadState>;
  touch: PadState;
  setTouch: (button: keyof PadState, down: boolean) => void;
  onExit: () => void;
  onChangeSettings: (settings: Settings) => void;
  onToast: (message: string) => void;
  onPlayed: (cartId: string, ms: number) => void;
}

const SLOTS = [1, 2, 3, 4];
const AUTO_SLOT = 0;

const held = (button: keyof PadState, setTouch: (b: keyof PadState, down: boolean) => void) => ({
  onPointerDown: (event: PointerEvent<HTMLButtonElement>) => {
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    setTouch(button, true);
  },
  onPointerUp: () => setTouch(button, false),
  onPointerCancel: () => setTouch(button, false),
  onLostPointerCapture: () => setTouch(button, false),
});

export function PlayerPage({
  cart,
  vehicle,
  settings,
  gamepad,
  lastPressed,
  inputRef,
  touch,
  setTouch,
  onExit,
  onChangeSettings,
  onToast,
  onPlayed,
}: PlayerPageProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const hostRef = useRef<NesHost | null>(null);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const playedCallback = useRef(onPlayed);
  playedCallback.current = onPlayed;

  const [paused, setPaused] = useState(!vehicle.parked);
  const [crash, setCrash] = useState<string | null>(null);
  const [fps, setFps] = useState(60.1);
  const [slots, setSlots] = useState<SaveStateRecord[]>([]);
  const startedAt = useRef(Date.now());

  const unsupported = !isMapperSupported(cart.mapper);
  const autoRecord = slots.find((record) => record.slot === AUTO_SLOT) ?? null;

  /** Best-effort snapshot taken on pause, exit and backgrounding. */
  const saveAuto = useCallback(async () => {
    const host = hostRef.current;
    if (!host || host.isCrashed) return;
    try {
      const record: SaveStateRecord = {
        id: `${cart.id}:${AUTO_SLOT}`,
        gameId: cart.id,
        slot: AUTO_SLOT,
        data: host.saveState(),
        createdAt: Date.now(),
      };
      await saveStateRecord(record);
      setSlots(await listSaveStates(cart.id));
    } catch {
      /* autosave is best-effort and must never interrupt play */
    }
  }, [cart.id]);

  useEffect(() => {
    if (unsupported) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const host = new NesHost(canvas, {
      getInput: () => inputRef.current,
      getVolume: () => settingsRef.current.volume,
      getMuted: () => settingsRef.current.muted,
      onFps: setFps,
      onCrash: (message) => setCrash(message),
    });
    hostRef.current = host;
    try {
      host.load(cart.bytes);
    } catch (error) {
      setCrash(error instanceof Error ? error.message : "That cartridge could not boot");
      host.destroy();
      hostRef.current = null;
      return;
    }
    host.start();

    // reopen where the cartridge was left off
    void (async () => {
      const record = await getSaveState(cart.id, AUTO_SLOT);
      if (!record) return;
      try {
        host.loadState(record.data);
        onToast("Resumed where you left off");
      } catch {
        /* a stale autosave must never block the cartridge */
      }
    })();

    const parked = vehicle.parked;
    host.setEnabled(parked);
    setPaused(!parked);
    if (parked) void host.resume();

    startedAt.current = Date.now();
    return () => {
      void saveAuto();
      playedCallback.current(cart.id, Date.now() - startedAt.current);
      host.destroy();
      hostRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cart.id]);

  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === "hidden") void saveAuto();
    };
    document.addEventListener("visibilitychange", onHide);
    return () => document.removeEventListener("visibilitychange", onHide);
  }, [saveAuto]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    host.setEnabled(vehicle.parked);
    if (!vehicle.parked) setPaused(true);
  }, [vehicle.parked]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    host.setVolume(settings.volume);
    host.setMuted(settings.muted);
  }, [settings.volume, settings.muted]);

  useEffect(() => {
    void listSaveStates(cart.id).then(setSlots);
  }, [cart.id]);

  const togglePause = useCallback(async () => {
    const host = hostRef.current;
    if (!host || !vehicle.parked) return;
    if (paused) {
      setCrash(null);
      await host.resume();
      setPaused(false);
    } else {
      host.pause();
      setPaused(true);
      void saveAuto();
    }
  }, [paused, saveAuto, vehicle.parked]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.code === "Escape") {
        event.preventDefault();
        void togglePause();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [togglePause]);

  const reset = async () => {
    const host = hostRef.current;
    if (!host || !vehicle.parked) return;
    host.reset();
    setCrash(null);
    await host.resume();
    setPaused(false);
    onToast("Console reset");
  };

  const saveSlot = async (slot: number) => {
    const host = hostRef.current;
    if (!host) return;
    if (!vehicle.parked) {
      onToast("Gameplay is locked while the car is moving");
      return;
    }
    try {
      const data = host.saveState();
      await saveStateRecord({ id: `${cart.id}:${slot}`, gameId: cart.id, slot, data, createdAt: Date.now() });
      setSlots(await listSaveStates(cart.id));
      onToast(`Saved to slot ${slot}`);
    } catch {
      onToast("Could not write the save state");
    }
  };

  const loadSlot = async (slot: number) => {
    const host = hostRef.current;
    if (!host) return;
    if (!vehicle.parked) {
      onToast("Gameplay is locked while the car is moving");
      return;
    }
    try {
      const record = await getSaveState(cart.id, slot);
      if (!record) {
        onToast(`Slot ${slot} is empty`);
        return;
      }
      host.loadState(record.data);
      setCrash(null);
      setPaused(false);
      await host.resume();
      onToast(slot === AUTO_SLOT ? "Resumed from autosave" : `Loaded slot ${slot}`);
    } catch {
      onToast("That save state could not be restored");
    }
  };

  const overlay = !vehicle.parked ? (
    <div className="stage-overlay lock">
      <span className="overlay-icon">
        <Icon name="lock" size={26} />
      </span>
      <h3>Gameplay locked</h3>
      <p>Pocket Drive only produces frames with the transmission in Park and the vehicle stationary. Shift back to P to continue.</p>
      <div className="overlay-actions">
        <button className="btn primary" onClick={() => vehicle.setGear("P")}>
          Set gear to P
        </button>
        <button className="btn ghost" onClick={onExit}>
          Back to library
        </button>
      </div>
    </div>
  ) : unsupported ? (
    <div className="stage-overlay">
      <span className="overlay-icon warn">
        <Icon name="info" size={26} />
      </span>
      <h3>Mapper {cart.mapper} isn’t supported</h3>
      <p>
        This cartridge uses {MAPPER_NAMES[cart.mapper] ?? `mapper ${cart.mapper}`}, which the bundled jsnes core does not implement.
        Supported families are {[...SUPPORTED_MAPPERS].join(", ")}. Try a different dump of the game.
      </p>
      <div className="overlay-actions">
        <button className="btn primary" onClick={onExit}>
          Back to library
        </button>
      </div>
    </div>
  ) : crash ? (
    <div className="stage-overlay">
      <span className="overlay-icon warn">
        <Icon name="reset" size={26} />
      </span>
      <h3>Emulation stopped</h3>
      <p>{crash}. Reset the console to continue — your save slots are untouched.</p>
      <div className="overlay-actions">
        <button className="btn primary" onClick={() => void reset()}>
          Reset console
        </button>
      </div>
    </div>
  ) : paused ? (
    <div className="stage-overlay">
      <span className="overlay-icon">
        <Icon name="pause" size={26} />
      </span>
      <h3>Paused</h3>
      <p>The console is held. Audio is muted and no frames are produced.</p>
      <div className="overlay-actions">
        <button className="btn primary" onClick={() => void togglePause()}>
          <Icon name="play" size={15} /> Resume
        </button>
        <button className="btn ghost" onClick={onExit}>
          Back to library
        </button>
      </div>
    </div>
  ) : null;

  return (
    <div className="page player">
      <header className="player-head">
        <button className="icon-btn back" onClick={onExit} aria-label="Back to library">
          <Icon name="chevronLeft" size={20} />
        </button>
        <div className="player-title">
          <h2>{cart.title}</h2>
          <p>
            {MAPPER_NAMES[cart.mapper] ?? `Mapper ${cart.mapper}`} · {(cart.size / 1024).toFixed(1)} KB · {cart.publisher}
          </p>
        </div>
        <div className="player-chips">
          <span className={`pill${vehicle.parked ? " ok" : " warn"}`}>
            <Icon name={vehicle.parked ? "lock" : "motion"} size={13} />
            {vehicle.parked ? "Parked" : "Locked"}
          </span>
          {!unsupported && <span className="pill">{fps.toFixed(1)} fps</span>}
          <span className="pill">
            <Icon name="bluetooth" size={13} />
            {gamepad.connected ? "Pad" : "Keys"}
          </span>
        </div>
      </header>

      <div className="player-main">
        <div className="stage-wrap">
          <div ref={stageRef} className={`stage${settings.scanlines ? " scanlines" : ""}`}>
            <canvas ref={canvasRef} width={256} height={240} className="nes-canvas" />
            <span className="stage-stamp">PARKED ONLY</span>
            {overlay}
          </div>

          <div className="stage-bar">
            <div className="stage-controls">
              <button className="btn tiny" onClick={() => void togglePause()} disabled={!vehicle.parked}>
                <Icon name={paused ? "play" : "pause"} size={14} />
                {paused ? "Resume" : "Pause"}
              </button>
              <button className="btn tiny" onClick={() => void reset()} disabled={!vehicle.parked}>
                <Icon name="reset" size={14} /> Reset
              </button>
              <button className="btn tiny" onClick={() => void stageRef.current?.requestFullscreen?.()}>
                <Icon name="expand" size={14} /> Full screen
              </button>
            </div>
            <div className="stage-hint">
              {lastPressed ? (
                <span className="hint-live">
                  <span className="dot" /> {lastPressed}
                </span>
              ) : gamepad.connected ? (
                <span>{gamepad.id.split("(")[0].trim()}</span>
              ) : (
                <span>Arrows steer · X = A · Z = B · Enter = Start</span>
              )}
            </div>
          </div>

          <div className="touchpad">
            <div className="touch-dpad">
              <button className="touch-key up" {...held("up", setTouch)} aria-label="Up">
                ▲
              </button>
              <button className="touch-key left" {...held("left", setTouch)} aria-label="Left">
                ◀
              </button>
              <button className="touch-key right" {...held("right", setTouch)} aria-label="Right">
                ▶
              </button>
              <button className="touch-key down" {...held("down", setTouch)} aria-label="Down">
                ▼
              </button>
            </div>
            <div className="touch-mid">
              <button className={`touch-pill${touch.select ? " on" : ""}`} {...held("select", setTouch)}>
                SELECT
              </button>
              <button className={`touch-pill${touch.start ? " on" : ""}`} {...held("start", setTouch)}>
                START
              </button>
            </div>
            <div className="touch-face">
              <button className={`touch-round${touch.b ? " on" : ""}`} {...held("b", setTouch)}>
                B
              </button>
              <button className={`touch-round${touch.a ? " on" : ""}`} {...held("a", setTouch)}>
                A
              </button>
            </div>
          </div>
        </div>

        <aside className="player-side">
          <section className="side-block">
            <div className="side-head">
              <h4>Console</h4>
              <span className={`pill${vehicle.parked ? " ok" : " warn"}`}>{vehicle.parked ? "Live" : "Held"}</span>
            </div>
            <div className="stat-list">
              <div>
                <span>Mapper</span>
                <strong>{MAPPER_NAMES[cart.mapper] ?? cart.mapper}</strong>
              </div>
              <div>
                <span>PRG</span>
                <strong>{cart.prgKb} KB</strong>
              </div>
              <div>
                <span>CHR</span>
                <strong>{cart.chrKb} KB</strong>
              </div>
              <div>
                <span>Clock</span>
                <strong>60.0988 Hz</strong>
              </div>
            </div>
          </section>

          <section className="side-block">
            <div className="side-head">
              <h4>Controller</h4>
              <span className={`pill${gamepad.connected ? " ok" : ""}`}>{gamepad.connected ? "Bluetooth" : "Keyboard"}</span>
            </div>
            <PadDiagram pad={touch} />
            <p className="side-note">
              {gamepad.connected
                ? gamepad.id.split("(")[0].trim()
                : "Pair a pad in Settings, or use the keys and the on-screen pad."}
            </p>
          </section>

          <section className="side-block">
            <div className="side-head">
              <h4>Save slots</h4>
              <span className="pill">{slots.filter((record) => record.slot !== AUTO_SLOT).length}/4</span>
            </div>
            <div className="slots">
              {autoRecord && (
                <div className="slot auto filled">
                  <div className="slot-copy">
                    <strong>Autosave</strong>
                    <span>{new Date(autoRecord.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</span>
                  </div>
                  <div className="slot-actions">
                    <button
                      className="icon-btn"
                      title="Resume this autosave"
                      aria-label="Resume this autosave"
                      onClick={() => void loadSlot(AUTO_SLOT)}
                      disabled={!vehicle.parked}
                    >
                      <Icon name="restore" size={15} />
                    </button>
                  </div>
                </div>
              )}
              {SLOTS.map((slot) => {
                const record = slots.find((s) => s.slot === slot);
                return (
                  <div key={slot} className={`slot${record ? " filled" : ""}`}>
                    <div className="slot-copy">
                      <strong>Slot {slot}</strong>
                      <span>{record ? new Date(record.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "Empty"}</span>
                    </div>
                    <div className="slot-actions">
                      <button
                        className="icon-btn"
                        title={`Save to slot ${slot}`}
                        aria-label={`Save to slot ${slot}`}
                        onClick={() => void saveSlot(slot)}
                        disabled={!vehicle.parked}
                      >
                        <Icon name="save" size={15} />
                      </button>
                      <button
                        className="icon-btn"
                        title={`Load slot ${slot}`}
                        aria-label={`Load slot ${slot}`}
                        onClick={() => void loadSlot(slot)}
                        disabled={!record || !vehicle.parked}
                      >
                        <Icon name="restore" size={15} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          <section className="side-block">
            <div className="side-head">
              <h4>Quick settings</h4>
            </div>
            <label className="mini-row">
              <span>Volume</span>
              <input
                type="range"
                min={0}
                max={100}
                value={Math.round(settings.volume * 100)}
                onChange={(event) => onChangeSettings({ ...settings, volume: Number(event.target.value) / 100, muted: false })}
              />
              <em>{Math.round(settings.volume * 100)}%</em>
            </label>
            <label className="mini-row switch-row">
              <span>Scanlines</span>
              <button
                className={`toggle small${settings.scanlines ? " on" : ""}`}
                role="switch"
                aria-checked={settings.scanlines}
                onClick={() => onChangeSettings({ ...settings, scanlines: !settings.scanlines })}
              >
                <span className="knob" />
              </button>
            </label>
          </section>
        </aside>
      </div>
    </div>
  );
}
