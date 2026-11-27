import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { emptyPad, PAD_LABELS, type PadState } from "./types";

export interface GamepadInfo {
  connected: boolean;
  id: string;
  mapping: string;
}

const KEY_MAP: Record<string, keyof PadState> = {
  ArrowUp: "up",
  ArrowDown: "down",
  ArrowLeft: "left",
  ArrowRight: "right",
  KeyW: "up",
  KeyS: "down",
  KeyA: "left",
  KeyD: "right",
  KeyX: "a",
  KeyK: "a",
  KeyZ: "b",
  KeyJ: "b",
  Enter: "start",
  ShiftRight: "select",
  Backspace: "select",
};

export interface PadOptions {
  active: boolean;
  target: RefObject<PadState>;
}

export interface PadApi {
  gamepad: GamepadInfo;
  lastPressed: string | null;
  touch: PadState;
  setTouch: (button: keyof PadState, down: boolean) => void;
}

const same = (a: PadState, b: PadState): boolean =>
  a.a === b.a &&
  a.b === b.b &&
  a.select === b.select &&
  a.start === b.start &&
  a.up === b.up &&
  a.down === b.down &&
  a.left === b.left &&
  a.right === b.right;

export function usePad({ active, target }: PadOptions): PadApi {
  const [gamepad, setGamepad] = useState<GamepadInfo>({ connected: false, id: "", mapping: "" });
  const [lastPressed, setLastPressed] = useState<string | null>(null);
  const [touch, setTouchState] = useState<PadState>(emptyPad);

  const keys = useRef<PadState>(emptyPad());
  const pad = useRef<PadState>(emptyPad());
  const touchRef = useRef<PadState>(emptyPad());
  const merged = useRef<PadState>(emptyPad());
  const lastPadId = useRef<string>("");

  const setTouch = useCallback((button: keyof PadState, down: boolean) => {
    if (touchRef.current[button] === down) return;
    touchRef.current = { ...touchRef.current, [button]: down };
    setTouchState(touchRef.current);
  }, []);

  useEffect(() => {
    if (!active) {
      keys.current = emptyPad();
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      const button = KEY_MAP[event.code];
      if (!button) return;
      const el = event.target as HTMLElement | null;
      if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA")) return;
      event.preventDefault();
      if (!keys.current[button]) {
        keys.current = { ...keys.current, [button]: true };
        setLastPressed(PAD_LABELS[button]);
      }
    };
    const onKeyUp = (event: KeyboardEvent) => {
      const button = KEY_MAP[event.code];
      if (!button) return;
      event.preventDefault();
      keys.current = { ...keys.current, [button]: false };
    };
    const onBlur = () => {
      keys.current = emptyPad();
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
    };
  }, [active]);

  useEffect(() => {
    if (!active) return;
    const onConnected = (event: GamepadEvent) => {
      setGamepad({ connected: true, id: event.gamepad.id, mapping: event.gamepad.mapping });
    };
    const onDisconnected = () => {
      pad.current = emptyPad();
      setGamepad({ connected: false, id: "", mapping: "" });
      lastPadId.current = "";
    };
    window.addEventListener("gamepadconnected", onConnected);
    window.addEventListener("gamepaddisconnected", onDisconnected);
    return () => {
      window.removeEventListener("gamepadconnected", onConnected);
      window.removeEventListener("gamepaddisconnected", onDisconnected);
    };
  }, [active]);

  useEffect(() => {
    if (!active) {
      target.current = emptyPad();
      merged.current = emptyPad();
      return;
    }
    let raf = 0;
    let alive = true;

    const poll = () => {
      const pads = typeof navigator.getGamepads === "function" ? navigator.getGamepads() : [];
      let found: Gamepad | null = null;
      for (const candidate of pads) {
        if (candidate && candidate.connected) {
          found = candidate;
          break;
        }
      }

      const next = emptyPad();
      if (found) {
        if (found.id !== lastPadId.current) {
          lastPadId.current = found.id;
          setGamepad({ connected: true, id: found.id, mapping: found.mapping });
        }
        const b = found.buttons;
        const axisX = found.axes[0] ?? 0;
        const axisY = found.axes[1] ?? 0;
        const pressed = (i: number) => Boolean(b[i]?.pressed || (b[i]?.value ?? 0) > 0.5);
        next.a = pressed(0);
        next.b = pressed(1);
        next.select = pressed(8);
        next.start = pressed(9);
        next.up = pressed(12) || axisY < -0.45;
        next.down = pressed(13) || axisY > 0.45;
        next.left = pressed(14) || axisX < -0.45;
        next.right = pressed(15) || axisX > 0.45;
      } else if (lastPadId.current) {
        lastPadId.current = "";
        setGamepad({ connected: false, id: "", mapping: "" });
      }

      if (!same(next, pad.current)) {
        for (const key of Object.keys(next) as Array<keyof PadState>) {
          if (next[key] && !pad.current[key]) setLastPressed(PAD_LABELS[key]);
        }
        pad.current = next;
      }

      const combined = emptyPad();
      for (const key of Object.keys(combined) as Array<keyof PadState>) {
        combined[key] = keys.current[key] || pad.current[key] || touchRef.current[key];
      }
      if (!same(combined, merged.current)) {
        merged.current = combined;
        target.current = combined;
      }

      if (alive) raf = requestAnimationFrame(poll);
    };
    raf = requestAnimationFrame(poll);
    return () => {
      alive = false;
      cancelAnimationFrame(raf);
      target.current = emptyPad();
    };
  }, [active, target]);

  // clear the "last pressed" badge so it does not linger forever
  useEffect(() => {
    if (!lastPressed) return;
    const timer = window.setTimeout(() => setLastPressed(null), 1800);
    return () => window.clearTimeout(timer);
  }, [lastPressed]);

  return { gamepad, lastPressed, touch, setTouch };
}
