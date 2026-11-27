'use strict';

/*
 * The iDrive controller, and the touchscreen, as an NES pad.
 *
 * The controller is the only input on the car: a knob, a press and a four-way
 * tilt (X_CCU, upstream's FrontCCU `RotaryEncoderStateFront`). One press
 * cannot be a ten-button pad, so the mapping trades on what NES games actually
 * ask for:
 *
 *   tilt                 the d-pad, held while the controller is pushed
 *   press                A on its own
 *   tilt + press         B (the direction stays held, so run-and-jump works)
 *   long press           START
 *   knob, either way     START one way, SELECT the other
 *   tap on the screen    A (native TOUCH, where the renderer routes touch)
 *
 * Anything held is released after two seconds without controller data: the
 * gate can go away under a held direction (the app hidden, the HMI taking the
 * controller back) and a stuck direction is worse than a dropped one.
 */

const PULSE_MS = 140;
const LONG_PULSE_MS = 400;
const STALE_MS = 2000;

/* FrontRotaryEncoderDeflection: short and long deflections both push. */
const DEFLECTION = {
  1: 'UP',
  2: 'UP',
  4: 'RIGHT',
  5: 'RIGHT',
  7: 'DOWN',
  8: 'DOWN',
  10: 'LEFT',
  11: 'LEFT'
};

class Pad {
  /** options: { nes, log, now, onPress(button) } */
  constructor(options) {
    const opts = options || {};
    this.nes = opts.nes || null;
    this.log = opts.log || function () {};
    this.now = opts.now || Date.now;
    /* Called on a press (A or B) and on a tap: the app starts a game with it. */
    this.onPress = opts.onPress || null;
    this.seq = -1;
    this.knob = null;
    this.direction = null;
    this.down = {};
    this.pulses = {};
    this.lastAt = 0;
    this.stale = null;
  }

  /** One X_CCU/CCU event: u8 sequence, u16 BE knob, u8 press, u8 tilt, ... */
  handleCcu(payload) {
    if (!payload || payload.length < 5) return;
    const seq = payload[0];
    /* the car repeats an unchanged state; a repeat is not a new press */
    if (seq === this.seq) return;
    this.seq = seq;
    this.lastAt = this.now();
    this._watch();

    const knob = payload.readUInt16BE(1);
    const press = payload[3];
    const tilt = payload[4];

    if (this.knob !== null && knob !== this.knob) {
      const steps = (knob - this.knob) & 0xffff;
      this.pulse(steps > 0x7fff ? 'SELECT' : 'START');
    }
    this.knob = knob;

    const direction = DEFLECTION[tilt] || null;
    if (direction !== this.direction) {
      if (this.direction) this.hold(this.direction, false);
      this.direction = direction;
      if (direction) this.hold(direction, true);
    }

    if (press === 1) {
      /* A alone, B with a direction: a pad with two buttons and one of them
       * has to be reachable while a direction is held. */
      const button = direction ? 'B' : 'A';
      this.pulse(button);
      if (this.onPress) this.onPress(button);
    } else if (press === 2) {
      this.pulse('START', LONG_PULSE_MS);
    }
  }

  /** One native TOUCH: u32 phase (1 down, 2 move, 3 up), f32 x, y. */
  handleTouch(payload) {
    if (!payload || payload.length < 4) return;
    if (payload.readUInt32LE(0) !== 1) return;
    this.pulse('A');
    if (this.onPress) this.onPress('A');
  }

  /** Holds a button until released (the d-pad). */
  hold(name, on) {
    if (on === Boolean(this.down[name])) return;
    this.down[name] = Boolean(on);
    if (this.nes) this.nes.press(name, on);
  }

  /** Presses a button for `ms` and releases it: a press event, not a state. */
  pulse(name, ms) {
    if (this.nes) this.nes.press(name, true);
    this.down[name] = true;
    if (this.pulses[name]) clearTimeout(this.pulses[name]);
    const timer = setTimeout(() => {
      delete this.pulses[name];
      this.hold(name, false);
    }, ms || PULSE_MS);
    if (timer.unref) timer.unref();
    this.pulses[name] = timer;
  }

  _watch() {
    if (this.stale) clearTimeout(this.stale);
    this.stale = setTimeout(() => this.releaseAll(), STALE_MS);
    if (this.stale.unref) this.stale.unref();
  }

  releaseAll() {
    if (this.stale) {
      clearTimeout(this.stale);
      this.stale = null;
    }
    const pulses = Object.keys(this.pulses);
    for (let i = 0; i < pulses.length; i += 1) {
      clearTimeout(this.pulses[pulses[i]]);
      delete this.pulses[pulses[i]];
    }
    const names = Object.keys(this.down);
    for (let i = 0; i < names.length; i += 1) this.hold(names[i], false);
    this.direction = null;
    this.knob = null;
    return this;
  }

  /** The buttons held right now. */
  buttons() {
    return Object.keys(this.down).filter((name) => this.down[name]).sort();
  }
}

Pad.PULSE_MS = PULSE_MS;
Pad.DEFLECTION = DEFLECTION;

module.exports = Pad;
