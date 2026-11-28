#!/usr/bin/env node
/**
 * Headless test for the two things the head unit gained: sound and browsing.
 *
 * Sound is tested without a speaker: `PARKTOPLAY_AUDIO=pcm:<file>` writes the
 * sink's PCM into a file, which is the same path a FIFO bridge would read.
 *
 *   - the sink opens, takes exactly one stereo 16-bit sample per push, and
 *     the bytes on disk are the samples (a sine comes out a sine);
 *   - the bundled demo cartridge drives the APU, so a real cartridge run
 *     produces a non-silent stream through the same sink;
 *   - `PARKTOPLAY_AUDIO=off` is silent and says so, and pushing to it is safe.
 *
 * Browsing is tested on the model the screen and the controller share:
 * filtering, paging, selection and the on-screen keyboard.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const Audio = require("../oap/src/audio.js");
const Library = require("../oap/src/library.js");
const Console = require("../oap/src/nes.js");

const failures = [];
const check = (name, condition, detail) => {
  if (!condition) failures.push(`${name}${detail ? `: ${detail}` : ""}`);
  return condition;
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const waitForFile = async (file, bytes, timeoutMs) => {
  const started = Date.now();
  while (Date.now() - started < (timeoutMs || 3000)) {
    try {
      if (fs.statSync(file).size >= bytes) return true;
    } catch {
      /* not yet */
    }
    await sleep(20);
  }
  return false;
};

const peakOf = (buffer) => {
  let peak = 0;
  for (let at = 0; at + 1 < buffer.length; at += 2) {
    const value = Math.abs(buffer.readInt16LE(at));
    if (value > peak) peak = value;
  }
  return peak;
};

const results = {};

/* ------------------------------------------------------------------ */
/* The library and its keyboard                                       */
/* ------------------------------------------------------------------ */

const titles = [
  "PARKED PROTO",
  "SUPER MARIO BROS",
  "MARIO BROS 3",
  "CONTRA",
  "METROID",
  "ZELDA",
  "MEGA MAN 2",
  "CASTLEVANIA",
  "BATTLE CITY",
  "BALLOON FIGHT",
  "EXCITEBIKE",
  "ICE CLIMBER"
];
const items = titles.map((title, index) => ({
  title: title,
  file: `/media/usb0/NES/${title}.nes`,
  meta: `${40 + index} KB · NROM`
}));

const library = new Library({ items: items, rows: 5 });
results.library = { total: library.count, first: library.current().title };
check("the library lists every cartridge", library.count === titles.length, String(library.count));
check("the first row is picked", library.current().title === "PARKED PROTO", library.current().title);

library.move(2);
check("a tilt down moves the pick", library.current().title === "MARIO BROS 3", library.current().title);
library.move(-1);
check("a tilt up moves it back", library.current().title === "SUPER MARIO BROS");

library.setQuery("mario");
check("search is case-insensitive and matches the title", library.count === 2, JSON.stringify(library.results.map((r) => r.title)));
check("the filter picks the first match", library.current().title === "SUPER MARIO BROS", library.current().title);

library.setQuery("super   bros");
check("every word has to match", library.count === 1, String(library.count));

library.setQuery("usb0");
check("the file path is searched too", library.count === titles.length, String(library.count));

library.setQuery("nothing here");
check("no match is an empty result", library.count === 0 && library.current() === null);
check("an empty result draws no rows", library.visible().length === 0);

library.clearQuery();
library.select(11);
check("the pick pages the list", library.visible()[0].index === 7 && library.visible()[4].item.title === "ICE CLIMBER", JSON.stringify(library.visible().map((r) => r.index)));
library.select(0);
check("selecting the first row scrolls back", library.visible()[0].index === 0);

library.openKeyboard();
check("the search keyboard opens on A", library.focus().key === "A", library.focus().key);
library.pressKey();
check("a press types the focused letter", library.query === "A", library.query);
library.clearQuery();
library.moveFocus(5, 1);
check("the focus moves to M", library.focus().key === "M", library.focus().key);
library.pressKey();
check("a letter is appended to the filter", library.query === "M", library.query);
library.moveFocus(-5, -1);
check("the focus moves back to A", library.focus().key === "A", library.focus().key);
library.pressKey();
check("the filter follows the typing", library.query === "MA" && library.count === 3, `${library.query}: ${JSON.stringify(library.results.map((r) => r.title))}`);

library.moveFocus(-1, 0);
check("the focus wraps along a row", library.focus().key === "G", library.focus().key);
library.moveFocus(5, 5);
check("the focus reaches DEL", library.focus().key === "DEL", library.focus().key);
library.pressKey();
check("DEL deletes the last letter", library.query === "M", library.query);
library.moveFocus(1, 0);
check("the focus reaches CLEAR", library.focus().key === "CLEAR", library.focus().key);
library.pressKey();
check("CLEAR empties the filter", library.query === "" && library.count === titles.length, library.query);
library.moveFocus(1, 0);
check("the focus reaches DONE", library.focus().key === "DONE", library.focus().key);
library.pressKey();
check("DONE closes the keyboard", library.keyboard === false);
results.library.afterKeys = { query: library.query, count: library.count };

/* ------------------------------------------------------------------ */
/* The audio sink                                                     */
/* ------------------------------------------------------------------ */

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ptp-audio-"));

const tonePcm = path.join(dir, "tone.pcm");
const audio = new Audio({ env: { PARKTOPLAY_AUDIO: `pcm:${tonePcm}` }, volume: 0.7 });
check("the sink opens", audio.start() === true, audio.status);
check("the sink reports ready", audio.status === "ready" && audio.label() === "SOUND", audio.status);
check("the sink says what it opened", audio.sink === `pcm:${tonePcm}`, String(audio.sink));

const frames = 44100;
for (let i = 0; i < frames; i += 1) {
  const sample = Math.sin((i / 20) * Math.PI);
  audio.push(sample, sample);
}
audio.stop();
const expectedBytes = frames * 4;
if (!(await waitForFile(tonePcm, expectedBytes))) failures.push(`the sink wrote ${fs.existsSync(tonePcm) ? fs.statSync(tonePcm).size : 0} of ${expectedBytes} bytes`);
const toneBytes = fs.readFileSync(tonePcm);
results.audio = { bytes: toneBytes.length, expectedBytes, stats: audio.stats };
check("one push is one stereo 16-bit frame", toneBytes.length === expectedBytes, String(toneBytes.length));
check("nothing was dropped", audio.stats.dropped === 0, String(audio.stats.dropped));
const tonePeak = peakOf(toneBytes);
check("the samples carry the tone at the set volume", tonePeak > 32767 * 0.6 && tonePeak <= 32767 * 0.71, String(tonePeak));
check("the stream is stereo (left and right match)", toneBytes.readInt16LE(400) === toneBytes.readInt16LE(402), `${toneBytes.readInt16LE(400)} / ${toneBytes.readInt16LE(402)}`);

const silent = new Audio({ env: { PARKTOPLAY_AUDIO: "off" } });
check("PARKTOPLAY_AUDIO=off is silent", silent.start() === false && silent.status === "off", silent.status);
check("the footer says so", silent.label() === "SOUND OFF", silent.label());
silent.push(1, 1);
check("pushing with no sink is safe", silent.stats.dropped === 1 && silent.stats.chunks === 0, JSON.stringify(silent.stats));

/* ------------------------------------------------------------------ */
/* A real cartridge through the same sink                             */
/* ------------------------------------------------------------------ */

const rom = fs.readFileSync(path.resolve("public/roms/parked-proto.nes"));
const cartPcm = path.join(dir, "cartridge.pcm");
const sink = new Audio({ env: { PARKTOPLAY_AUDIO: `pcm:${cartPcm}` }, volume: 0.7 });
sink.start();
const consoleApp = new Console({ audio: sink });
consoleApp.load(rom, "PARKED PROTO");
for (let i = 0; i < 60; i += 1) consoleApp.frame();
sink.stop();

const framesRun = consoleApp.frames;
if (!(await waitForFile(cartPcm, 1024))) failures.push("the cartridge produced no audio");
const cartBytes = fs.readFileSync(cartPcm);
const cartPeak = peakOf(cartBytes);
results.cartridge = {
  frames: framesRun,
  samples: sink.stats.samples,
  bytes: cartBytes.length,
  peak: cartPeak,
  dropped: sink.stats.dropped
};
check("the APU produced a sample for every frame's worth of audio", sink.stats.samples > framesRun * 700, `${sink.stats.samples} samples for ${framesRun} frames`);
check("the demo cartridge is audible", cartPeak > 32767 * 0.05, String(cartPeak));
const distinct = new Set();
for (let at = 0; at + 1 < cartBytes.length; at += 40) distinct.add(cartBytes.readInt16LE(at));
check("its stream is a waveform, not a constant", distinct.size > 3, `${distinct.size} distinct values`);
results.cartridge.distinctSamples = distinct.size;

fs.rmSync(dir, { recursive: true, force: true });

if (failures.length) {
  console.error("OAP AUDIO AND LIBRARY SMOKE FAILED");
  for (const failure of failures) console.error(`  - ${failure}`);
  console.error(JSON.stringify(results, null, 2));
  process.exit(1);
}
console.log(JSON.stringify(results, null, 2));
console.log("OAP AUDIO AND LIBRARY SMOKE OK");
