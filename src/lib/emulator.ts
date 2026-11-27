import { NES, Controller, type ButtonKey } from "jsnes";
import { emptyPad, type PadState } from "./types";

export const NES_FPS = 60.0988;
const FRAME_MS = 1000 / NES_FPS;
const SCREEN_W = 256;
const SCREEN_H = 240;
const PIXELS = SCREEN_W * SCREEN_H;

const BUTTONS: Array<[keyof PadState, ButtonKey]> = [
  ["a", Controller.BUTTON_A],
  ["b", Controller.BUTTON_B],
  ["select", Controller.BUTTON_SELECT],
  ["start", Controller.BUTTON_START],
  ["up", Controller.BUTTON_UP],
  ["down", Controller.BUTTON_DOWN],
  ["left", Controller.BUTTON_LEFT],
  ["right", Controller.BUTTON_RIGHT],
];

/* ------------------------------------------------------------------ */
/* Audio                                                              */
/* ------------------------------------------------------------------ */

const RING_FRAMES = 32768;
const RING_MASK = RING_FRAMES - 1;

class AudioOut {
  private ac: AudioContext | null = null;
  private node: ScriptProcessorNode | null = null;
  private source: AudioBufferSourceNode | null = null;
  private ring = new Float32Array(RING_FRAMES * 2);
  private writeIdx = 0;
  private readIdx = 0;
  private available = 0;
  private volume = 0.7;
  private muted = false;
  private active = true;
  private lastL = 0;
  private lastR = 0;

  async resume(): Promise<void> {
    if (!this.ac) {
      const Ctor =
        typeof window !== "undefined"
          ? window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
          : undefined;
      if (!Ctor) return;
      try {
        this.ac = new Ctor();
      } catch {
        return;
      }
      const ctx = this.ac;
      this.node = ctx.createScriptProcessor(2048, 1, 2);
      this.node.onaudioprocess = (event) => this.fill(event.outputBuffer);
      // a silent source keeps the processor pulling in every browser
      this.source = ctx.createBufferSource();
      this.source.buffer = ctx.createBuffer(1, 1, ctx.sampleRate);
      this.source.loop = true;
      this.source.connect(this.node);
      this.node.connect(ctx.destination);
      this.source.start();
    }
    if (this.ac.state === "suspended") {
      try {
        await this.ac.resume();
      } catch {
        /* ignored: audio will pick up on the next gesture */
      }
    }
  }

  push(left: number, right: number): void {
    if (this.available >= RING_FRAMES) {
      this.readIdx = (this.readIdx + 1) & RING_MASK;
      this.available--;
    }
    this.ring[this.writeIdx * 2] = left;
    this.ring[this.writeIdx * 2 + 1] = right;
    this.writeIdx = (this.writeIdx + 1) & RING_MASK;
    this.available++;
  }

  private fill(output: AudioBuffer): void {
    const l = output.getChannelData(0);
    const r = output.getChannelData(1);
    const n = l.length;
    const gain = this.muted || !this.active ? 0 : this.volume;

    if (!this.active) {
      l.fill(0);
      r.fill(0);
      this.available = 0;
      this.lastL = 0;
      this.lastR = 0;
      return;
    }

    const frames = Math.min(this.available, n);
    for (let i = 0; i < frames; i++) {
      const left = this.ring[this.readIdx * 2];
      const right = this.ring[this.readIdx * 2 + 1];
      l[i] = left * gain;
      r[i] = right * gain;
      this.lastL = left;
      this.lastR = right;
      this.readIdx = (this.readIdx + 1) & RING_MASK;
    }
    this.available -= frames;
    // underrun: fade the last sample out instead of clicking
    for (let i = frames; i < n; i++) {
      const fade = 1 - (i - frames) / Math.max(1, n - frames);
      l[i] = this.lastL * gain * fade;
      r[i] = this.lastR * gain * fade;
    }
    if (frames < n) {
      this.lastL *= 0.9;
      this.lastR *= 0.9;
    }
  }

  setVolume(v: number): void {
    this.volume = Math.max(0, Math.min(1, v));
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
  }

  setActive(active: boolean): void {
    this.active = active;
    if (!active) {
      this.available = 0;
      this.readIdx = this.writeIdx;
    }
  }

  destroy(): void {
    try {
      this.source?.stop();
    } catch {
      /* already stopped */
    }
    this.source?.disconnect();
    if (this.node) {
      this.node.onaudioprocess = null;
      this.node.disconnect();
    }
    this.ac?.close().catch(() => undefined);
    this.ac = null;
    this.node = null;
    this.source = null;
  }
}

/* ------------------------------------------------------------------ */
/* Emulator host                                                      */
/* ------------------------------------------------------------------ */

export interface NesHostOptions {
  getInput: () => PadState;
  onFps?: (fps: number) => void;
  onCrash?: (message: string) => void;
  getVolume: () => number;
  getMuted: () => boolean;
}

export class NesHost {
  private nes: NES;
  private ctx: CanvasRenderingContext2D;
  private image: ImageData;
  private pixels: Uint32Array;
  private raf = 0;
  private acc = 0;
  private last = 0;
  private paused = true;
  private enabled = true;
  private applied: PadState = emptyPad();
  private dirty = false;
  private fpsCount = 0;
  private fpsAt = 0;
  private opts: NesHostOptions;
  private audio = new AudioOut();
  private crashed = false;

  constructor(canvas: HTMLCanvasElement, opts: NesHostOptions) {
    this.opts = opts;
    const ctx = canvas.getContext("2d", { alpha: false });
    if (!ctx) throw new Error("Canvas 2D context unavailable");
    this.ctx = ctx;
    this.image = this.ctx.createImageData(SCREEN_W, SCREEN_H);
    this.pixels = new Uint32Array(this.image.data.buffer);
    this.pixels.fill(0xff000000);
    this.ctx.putImageData(this.image, 0, 0);
    this.audio.setVolume(opts.getVolume());
    this.audio.setMuted(opts.getMuted());

    this.nes = new NES({
      sampleRate: 44100,
      emulateSound: true,
      onFrame: (buffer) => this.blit(buffer),
      onAudioSample: (left, right) => this.audio.push(left, right),
    });
  }

  get isCrashed(): boolean {
    return this.crashed;
  }

  load(rom: ArrayBuffer | Uint8Array): void {
    this.nes.loadROM(rom instanceof Uint8Array ? rom : new Uint8Array(rom));
    this.applied = emptyPad();
    this.acc = 0;
    this.crashed = false;
    this.dirty = true;
  }

  start(): void {
    if (this.raf) return;
    this.last = performance.now();
    this.fpsAt = this.last;
    this.raf = requestAnimationFrame(this.tick);
  }

  pause(): void {
    this.paused = true;
    this.audio.setActive(false);
  }

  async resume(): Promise<void> {
    this.paused = false;
    this.last = performance.now();
    this.acc = 0;
    this.audio.setActive(true);
    await this.audio.resume();
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) {
      this.clearInput();
      this.pause();
    }
  }

  get isPaused(): boolean {
    return this.paused;
  }

  setVolume(v: number): void {
    this.audio.setVolume(v);
  }

  setMuted(m: boolean): void {
    this.audio.setMuted(m);
    if (!m) void this.audio.resume();
  }

  reset(): void {
    this.clearInput();
    this.nes.reset();
    this.crashed = false;
  }

  saveState(): string {
    return JSON.stringify(this.nes.toJSON());
  }

  loadState(json: string): void {
    this.nes.fromJSON(JSON.parse(json));
    this.dirty = true;
  }

  private clearInput(): void {
    for (const [key, button] of BUTTONS) {
      if (this.applied[key]) {
        this.nes.buttonUp(1, button);
        this.applied[key] = false;
      }
    }
  }

  private step(): void {
    const input = this.opts.getInput();
    for (const [key, button] of BUTTONS) {
      const next = input[key];
      if (next !== this.applied[key]) {
        if (next) this.nes.buttonDown(1, button);
        else this.nes.buttonUp(1, button);
        this.applied[key] = next;
      }
    }
    try {
      this.nes.frame();
    } catch (error) {
      this.crashed = true;
      this.paused = true;
      this.audio.setActive(false);
      this.opts.onCrash?.(error instanceof Error ? error.message : "Emulation stopped unexpectedly");
    }
  }

  private blit(buffer: Uint32Array): void {
    const out = this.pixels;
    for (let i = 0; i < PIXELS; i++) {
      // jsnes already packs pixels as little-endian RGBA words (0x00BBGGRR):
      // the low byte is red, exactly the byte order ImageData expects, so we
      // only need to supply the opaque alpha channel.
      out[i] = 0xff000000 | buffer[i];
    }
    this.dirty = true;
  }

  private present(): void {
    if (!this.dirty) return;
    this.ctx.putImageData(this.image, 0, 0);
    this.dirty = false;
  }

  private tick = (now: number) => {
    this.raf = requestAnimationFrame(this.tick);
    const dt = Math.min(now - this.last, 250);
    this.last = now;

    if (!this.enabled || this.paused) {
      this.acc = 0;
      this.present();
      return;
    }

    this.acc += dt;
    let steps = 0;
    while (this.acc >= FRAME_MS && steps < 5) {
      this.step();
      this.acc -= FRAME_MS;
      steps++;
      if (this.paused) break;
    }
    this.present();

    this.fpsCount++;
    if (now - this.fpsAt >= 1000) {
      this.opts.onFps?.((this.fpsCount * 1000) / (now - this.fpsAt));
      this.fpsCount = 0;
      this.fpsAt = now;
    }
  };

  destroy(): void {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.audio.destroy();
  }
}
