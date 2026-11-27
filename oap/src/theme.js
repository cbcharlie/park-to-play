'use strict';

/*
 * The palette and metrics of the head-unit screen. The browser app and this
 * wrapper are meant to look like the same product, so these values mirror
 * `src/styles.css` where it makes sense.
 */

const colour = {
  bg: 0x080c11ff,
  panel: 0x111822ff,
  panelSoft: 0x16202bff,
  line: 0x243243ff,
  text: 0xe8eef6ff,
  textDim: 0x93a4b8ff,
  accent: 0x3d8bfdff,
  accentSoft: 0x1d3a5eff,
  park: 0x2fbf71ff,
  parkSoft: 0x143024ff,
  warn: 0xf2a33aff,
  black: 0x000000ff,
  white: 0xffffffff
};

/* The iDrive 7 centre screen, and the padding the design uses at that size. */
const SCREEN = { width: 1440, height: 540 };
const PAD = 24;
const TOP_BAR = 56;
const FOOTER = 44;

module.exports = { colour, SCREEN, PAD, TOP_BAR, FOOTER };
