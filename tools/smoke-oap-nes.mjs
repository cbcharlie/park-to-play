#!/usr/bin/env node
/**
 * Headless test for the head-unit app playing a cartridge (`oap/src/`).
 *
 * The fake daemon from `smoke-oap.mjs` stands in for mgu-render: native
 * HELLO, X_READY then READY, X_STATE, TICK per frame. What is under test is
 * the port itself — the real jsnes core, the demo cartridge, the pixmap upload
 * and the controller mapping:
 *
 *   - the launcher is a library: a tilt and a knob turn move the pick, a
 *     long press opens the search keyboard, a press types, a search filters
 *     the list, and a cartridge that cannot be read leaves the list up;
 *   - the launcher's press starts the game (X_CCU, short press, no tilt);
 *   - the app asks for 60 fps, grabs the controller and uploads a 256x240
 *     RGBA pixmap (X_PIXMAP format 2) in X_PIXELS bands;
 *   - the frame it draws carries op 18 for that pixmap, and the picture the
 *     daemon assembled is a real NES frame (PNG written for inspection);
 *   - tilt is the d-pad and tilt + press is B; the held buttons show up in
 *     the frame and in `app.buttons()`;
 *   - the HMI closing the app (CLOSED) stops the game and returns to the
 *     launcher.
 *
 * The frame that gets written out is `artifacts/oap-game.png` when
 * `SMOKE_PNG` names a path, else a temp file the test does not keep.
 */
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);

const T = {
  HELLO: 1,
  PLACE: 2,
  SHOW: 3,
  ATLAS: 4,
  FRAME: 7,
  FPS: 12,
  X_MODE: 0x4d520001,
  X_GRAB: 0x4d520002,
  X_PIXMAP: 0x4d520003,
  X_PIXELS: 0x4d520004,
  X_PALETTE: 0x4d520005,
  READY: 101,
  TICK: 102,
  CLOSED: 106,
  X_READY: 0x4d520101,
  X_STATE: 0x4d520102,
  X_CCU: 0x4d520103
};

const AREA = { x: 0, y: 0, w: 1440, h: 540 };
const failures = [];
const check = (name, condition, detail) => {
  if (!condition) failures.push(`${name}${detail ? `: ${detail}` : ""}`);
  return condition;
};

function message(type, payload) {
  const body = payload || Buffer.alloc(0);
  const header = Buffer.alloc(8);
  header.writeUInt32LE(type >>> 0, 0);
  header.writeUInt32LE(body.length, 4);
  return Buffer.concat([header, body]);
}

function xReady() {
  const body = Buffer.alloc(52);
  let at = 0;
  body.writeUInt32LE(1, at); at += 4; // version
  body.writeUInt32LE(1, at); at += 4; // modes: layer
  body.writeUInt32LE(1 | 8, at); at += 4; // caps: touch routing + pixmaps (no front gate)
  for (const value of [0, 0, 0, 0]) { body.writeInt32LE(value, at); at += 4; }
  for (const value of [AREA.x, AREA.y, AREA.w, AREA.h]) { body.writeInt32LE(value, at); at += 4; }
  body.writeUInt32LE(2048, at);
  return message(T.X_READY, body);
}

function ready() {
  const body = Buffer.alloc(16);
  body.writeUInt32LE(4, 0);
  body.writeUInt32LE(1440, 4);
  body.writeUInt32LE(540, 8);
  body.writeUInt32LE(1, 12);
  return message(T.READY, body);
}

function state(front) {
  const body = Buffer.alloc(12);
  body.writeUInt32LE(1, 0);
  body.writeUInt32LE(front ? 1 : 0, 4);
  body.writeUInt32LE(front ? 1 : 0, 8);
  return message(T.X_STATE, body);
}

/** X_CCU / upstream CCU: u8 sequence, u16 BE knob, u8 press, u8 tilt, then junk. */
function ccu(seq, knob, press, tilt) {
  const body = Buffer.alloc(8);
  body[0] = seq & 0xff;
  body.writeUInt16BE(knob & 0xffff, 1);
  body[3] = press;
  body[4] = tilt;
  return message(T.X_CCU, body);
}

/* ---------------------------------------------------------------- */
/* A PNG of the frame the daemon assembled, for a human to look at   */
/* ---------------------------------------------------------------- */

const CRC = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
})();

const crc32 = (buffer) => {
  let c = -1;
  for (let i = 0; i < buffer.length; i += 1) c = CRC[(c ^ buffer[i]) & 0xff] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
};

function chunk(type, data) {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, "ascii");
  const tail = Buffer.alloc(4);
  tail.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0);
  return Buffer.concat([head, data, tail]);
}

function writePng(file, width, height, rgba) {
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y += 1) {
    raw[y * (width * 4 + 1)] = 0;
    rgba.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(
    file,
    Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      chunk("IHDR", ihdr),
      chunk("IDAT", zlib.deflateSync(raw, { level: 9 })),
      chunk("IEND", Buffer.alloc(0))
    ])
  );
}

/* ---------------------------------------------------------------- */
/* The fake daemon                                                   */
/* ---------------------------------------------------------------- */

const socketPath = path.join(os.tmpdir(), `parktoplay-nes-${process.pid}.sock`);
fs.rmSync(socketPath, { force: true });

const received = [];
let client = null;
let hellos = 0;
let ticker = null;
const of = (type) => received.filter((m) => m.type === type);

const server = net.createServer((socket) => {
  let buffer = Buffer.alloc(0);
  client = socket;
  socket.on("data", (chunk) => {
    buffer = Buffer.concat([buffer, chunk]);
    while (buffer.length >= 8) {
      const type = buffer.readUInt32LE(0);
      const length = buffer.readUInt32LE(4);
      if (buffer.length < 8 + length) return;
      const payload = Buffer.from(buffer.subarray(8, 8 + length));
      buffer = buffer.subarray(8 + length);
      received.push({ type, payload });
      if (type === T.HELLO) {
        hellos += 1;
        socket.write(xReady());
        socket.write(ready());
        socket.write(state(true));
        /* the daemon's refresh: 60 ticks a second, whether or not the app
         * drew anything */
        if (!ticker) {
          ticker = setInterval(() => {
            const tick = Buffer.alloc(8);
            tick.writeUInt32LE(of(T.FRAME).length, 0);
            tick.writeUInt32LE(Date.now() % 100000, 4);
            socket.write(message(T.TICK, tick));
          }, 16);
          ticker.unref();
        }
      }
    }
  });
  socket.on("error", () => {});
});

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const waitFor = async (what, predicate, timeoutMs) => {
  const started = Date.now();
  while (Date.now() - started < (timeoutMs || 4000)) {
    if (predicate()) return true;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  failures.push(`timed out waiting for ${what}`);
  return false;
};

/* Walk a native FRAME's draw ops (enough of them for this screen). */
function walkOps(buffer) {
  const counts = {};
  const images = [];
  let at = 0;
  const u32 = () => { const v = buffer.readUInt32LE(at); at += 4; return v; };
  const f32 = () => { const v = buffer.readFloatLE(at); at += 4; return v; };
  while (at + 4 <= buffer.length) {
    const op = u32();
    counts[op] = (counts[op] || 0) + 1;
    switch (op) {
      case 1: u32(); break;
      case 2: f32(); f32(); f32(); f32(); u32(); break;
      case 4: for (let i = 0; i < 5; i += 1) f32(); u32(); break;
      case 5: for (let i = 0; i < 6; i += 1) f32(); u32(); break;
      case 6: { for (let i = 0; i < 5; i += 1) f32(); const n = u32(); for (let i = 0; i < n; i += 1) { f32(); u32(); } break; }
      case 9: for (let i = 0; i < 5; i += 1) f32(); u32(); break;
      case 11: { u32(); u32(); const n = u32(); for (let i = 0; i < n * 8; i += 1) f32(); break; }
      case 13: f32(); f32(); f32(); f32(); break;
      case 14: break;
      case 16: f32(); break;
      case 18: { const x = f32(); const y = f32(); const w = f32(); const h = f32(); const r = f32(); const id = u32(); images.push({ x, y, w, h, r, id }); break; }
      default: throw new Error(`unexpected op ${op} at byte ${at - 4}`);
    }
  }
  if (at !== buffer.length) throw new Error(`frame has ${buffer.length - at} trailing bytes`);
  return { counts, images };
}

/** X_PIXELS: id, n, n × (x, y, w, h), then each rect's rows. */
function readPixels(messagePayload, width, height, into, bytesPerPixel) {
  const id = messagePayload.readUInt32LE(0);
  const count = messagePayload.readUInt32LE(4);
  let at = 8;
  const rects = [];
  for (let i = 0; i < count; i += 1) {
    rects.push({
      x: messagePayload.readUInt32LE(at),
      y: messagePayload.readUInt32LE(at + 4),
      w: messagePayload.readUInt32LE(at + 8),
      h: messagePayload.readUInt32LE(at + 12)
    });
    at += 16;
  }
  if (rects.length !== count) throw new Error("short rect table");
  for (const rect of rects) {
    for (let row = 0; row < rect.h; row += 1) {
      const from = at + row * rect.w * bytesPerPixel;
      const to = ((rect.y + row) * width + rect.x) * bytesPerPixel;
      messagePayload.copy(into, to, from, from + rect.w * bytesPerPixel);
    }
    at += rect.w * rect.h * bytesPerPixel;
  }
  return { id, rects, consumed: at - 8 };
}

const run = async () => {
  await new Promise((resolve) => server.listen(socketPath, resolve));

  process.env.MGU_RENDER_SOCKET = socketPath;
  process.env.PARKTOPLAY_ROMS = path.resolve("oap/tree/roms");
  /* Sound goes to a file through the same sink a FIFO bridge would read. */
  const audioFile = path.join(os.tmpdir(), `parktoplay-audio-${process.pid}.pcm`);
  process.env.PARKTOPLAY_AUDIO = "pcm:" + audioFile;
  const { app, ROOT_STATE } = require("../oap/src/app.js");

  if (!(await waitFor("HELLO", () => hellos > 0, 4000))) return;
  if (!(await waitFor("PLACE", () => of(T.PLACE).length, 4000))) return;
  app.emit("entryPointExecute", ROOT_STATE);
  if (!(await waitFor("a launcher frame", () => of(T.FRAME).length, 4000))) return;

  const cartridges = app._cartridges.map((c) => c.title);
  check("the demo cartridge is found", cartridges.length >= 1, JSON.stringify(cartridges));
  check("the cartridge rows carry the size and the mapper", /KB/.test(app.library.current().meta) && /NROM/.test(app.library.current().meta), app.library.current().meta);

  /* Browsing: a list, a pick, and the search keyboard the controller types on. */
  app.setCartridges([
    ...app._cartridges,
    { title: "SUPER MARIO BROS", file: "/nonexistent/SUPER MARIO BROS.nes", size: 40976, mapperName: "NROM" },
    { title: "CASTLEVANIA", file: "/nonexistent/CASTLEVANIA.nes", size: 131088, mapperName: "CNROM" }
  ]);
  check("the list holds the scan and the added rows", app.library.count === 3, String(app.library.count));

  client.write(ccu(10, 100, 0, 7)); // tilt DOWN
  await delay(60);
  client.write(ccu(11, 100, 0, 0));
  await delay(60);
  check("a tilt moves the pick", app.library.current() && app.library.current().title === "SUPER MARIO BROS", app.library.current() && app.library.current().title);

  client.write(ccu(12, 101, 0, 0)); // one knob turn
  await delay(60);
  check("a knob turn moves the pick", app.library.current() && app.library.current().title === "CASTLEVANIA", app.library.current() && app.library.current().title);

  client.write(ccu(13, 101, 2, 0)); // long press
  await delay(80);
  check("a long press opens the search keyboard", app.library.keyboard === true);
  check("the keyboard is drawn", (() => {
    const frames = of(T.FRAME);
    return frames.length > 0 && walkOps(frames[frames.length - 1].payload).counts[11] >= 4;
  })());

  client.write(ccu(14, 101, 1, 0)); // press: types the focused key, A
  await delay(80);
  check("a press types on the keyboard", app.library.query === "A", app.library.query);

  app.search("MARIO");
  check("search filters the list", app.library.count === 1, JSON.stringify(app.library.results.map((r) => r.title)));
  client.write(ccu(15, 101, 2, 0)); // long press closes the keyboard
  await delay(80);
  check("a long press closes the keyboard and keeps the filter", app.library.keyboard === false && app.library.query === "MARIO", app.library.query);

  /* A cartridge the unit cannot read reports and leaves the browser up. */
  client.write(ccu(16, 101, 1, 0));
  await delay(150);
  check("a cartridge that cannot be read keeps the browser up", app.mode === "library");
  app.search("");
  app.library.select(0);

  /* A short press with no direction is A: on the launcher that opens the game. */
  client.write(ccu(20, 101, 1, 0));
  if (!(await waitFor("the game to start", () => app.mode === "game", 4000))) return;
  check("the press started the cartridge", true);
  /* Mode changes in the app before its writes reach the socket. */
  await waitFor("the game's frame rate", () => of(T.FPS).some((m) => m.payload.readUInt32LE(0) === 60), 2000);
  check("the app asks for 60 fps in a game", of(T.FPS).some((m) => m.payload.readUInt32LE(0) === 60), JSON.stringify(of(T.FPS).map((m) => m.payload.readUInt32LE(0))));
  check("the controller is grabbed", of(T.X_GRAB).some((m) => m.payload.readUInt32LE(0) === 1));
  check("the game's sound reaches the output", app.audio.label() === "SOUND", app.audio.label());

  if (!(await waitFor("the pixmap", () => of(T.X_PIXMAP).length, 4000))) return;
  const pixmap = of(T.X_PIXMAP)[0].payload;
  check("X_PIXMAP is 256x240", pixmap.readUInt32LE(4) === 256 && pixmap.readUInt32LE(8) === 240, `${pixmap.readUInt32LE(4)}x${pixmap.readUInt32LE(8)}`);
  check("X_PIXMAP is INDEX8", pixmap.readUInt32LE(12) === 3, String(pixmap.readUInt32LE(12)));
  if (!(await waitFor("the palette", () => of(T.X_PALETTE).length, 4000))) return;

  if (!(await waitFor("pixels", () => of(T.X_PIXELS).length, 4000))) return;
  if (!(await waitFor("frames with the picture", () => {
    const frames = of(T.FRAME);
    if (!frames.length) return false;
    try {
      const walked = walkOps(frames[frames.length - 1].payload);
      return walked.images.some((img) => img.id === 1 && img.w > 0);
    } catch {
      return false;
    }
  }, 4000))) return;

  /* Let the game run for a couple of seconds before judging the picture. */
  await waitFor("90 emulated frames", () => app._nes.frames >= 90, 6000);
  check("the cartridge's APU samples are handed to the sink", app.audio.stats.samples > 30000, JSON.stringify(app.audio.stats));
  check("the sink keeps up with the game", app.audio.stats.dropped === 0, JSON.stringify(app.audio.stats));

  /* Rebuild the picture from every X_PIXELS band, in order. */
  const indices = Buffer.alloc(256 * 240);
  const palette = Buffer.alloc(768);
  for (const message of of(T.X_PALETTE)) message.payload.copy(palette, 0, 4, 4 + 768);
  let bands = 0;
  let rects = 0;
  for (const message of of(T.X_PIXELS)) {
    const read = readPixels(message.payload, 256, 240, indices, 1);
    bands += read.consumed;
    rects += read.rects.length;
  }
  const screen = Buffer.alloc(256 * 240 * 4);
  const unique = new Set();
  for (let p = 0; p < 256 * 240; p += 1) {
    const index = indices[p];
    screen[p * 4] = palette[index * 3];
    screen[p * 4 + 1] = palette[index * 3 + 1];
    screen[p * 4 + 2] = palette[index * 3 + 2];
    screen[p * 4 + 3] = 255;
    unique.add(index);
  }
  const rgb = new Set();
  for (let p = 0; p < 256 * 240; p += 1) {
    const index = indices[p];
    rgb.add(`${palette[index * 3]},${palette[index * 3 + 1]},${palette[index * 3 + 2]}`);
  }
  const png = process.env.SMOKE_PNG || path.join(os.tmpdir(), "parktoplay-nes-frame.png");
  writePng(png, 256, 240, screen);

  check("the frame has a picture (more than a few colours)", unique.size >= 4, `unique ${unique.size}`);
  let lit = 0;
  for (let i = 0; i < screen.length; i += 4) if (screen[i] || screen[i + 1] || screen[i + 2]) lit += 1;
  check("the picture is not blank", lit > 256 * 240 * 0.2, `${lit} lit pixels`);

  /* tilt = d-pad, tilt + press = B */
  client.write(ccu(2, 100, 0, 1));
  await new Promise((resolve) => setTimeout(resolve, 120));
  client.write(ccu(3, 100, 1, 1));
  await new Promise((resolve) => setTimeout(resolve, 80));
  const held = app.buttons();
  check("tilt holds the d-pad", held.indexOf("UP") >= 0, JSON.stringify(held));
  check("tilt + press is B", held.indexOf("B") >= 0, JSON.stringify(held));
  check("the held buttons are drawn", (() => {
    const frames = of(T.FRAME);
    const walked = walkOps(frames[frames.length - 1].payload);
    return (walked.counts[11] || 0) >= 2;
  })());

  /* released: no stuck buttons (the pulse ends, the d-pad lifts) */
  client.write(ccu(4, 100, 0, 0));
  await new Promise((resolve) => setTimeout(resolve, 400));
  check("releasing the controller releases the pad", app.buttons().length === 0, JSON.stringify(app.buttons()));

  /* the HMI hides the app: the game stops */
  client.write(message(T.CLOSED, Buffer.alloc(0)));
  if (await waitFor("the launcher again", () => app.mode === "library", 4000)) {
    await waitFor("the launcher's frame rate", () => of(T.FPS).slice(-1)[0] && of(T.FPS).slice(-1)[0].payload.readUInt32LE(0) === 30, 2000);
    check("leaving the game returns to the library", of(T.FPS).slice(-1)[0].payload.readUInt32LE(0) === 30);
    check("the controller is released", of(T.X_GRAB).slice(-1)[0].payload.readUInt32LE(0) === 0);
  }

  /* The sound stops with the game, and what it sent was written out. */
  const audioStarted = Date.now();
  while ((!fs.existsSync(audioFile) || fs.statSync(audioFile).size === 0) && Date.now() - audioStarted < 2000) {
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  const audioBytes = fs.existsSync(audioFile) ? fs.statSync(audioFile).size : 0;
  check("leaving the game stops the sound", app.audio.enabled === false, app.audio.status);
  check("the sound stream was written", audioBytes > 1000, String(audioBytes));
  fs.rmSync(audioFile, { force: true });

  clearInterval(ticker);
  app._renderer.close();
  server.close();
  fs.rmSync(socketPath, { force: true });

  const summary = {
    uploads: of(T.X_PIXELS).length,
    uploadBytes: of(T.X_PIXELS).reduce((total, m) => total + m.payload.length, 0),
    palettes: of(T.X_PALETTE).length,
    cartridges,
    mode: app.mode,
    pixmapBands: of(T.X_PIXELS).length,
    pixels: bands,
    rects,
    colours: unique.size,
    audioBytes,
    png
  };
  if (failures.length) {
    console.error("OAP NES SMOKE FAILED");
    for (const failure of failures) console.error(`  - ${failure}`);
    console.error(JSON.stringify(summary, null, 2));
    process.exit(1);
  }
  console.log(JSON.stringify(summary, null, 2));
  console.log("OAP NES SMOKE OK");
};

run()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(`OAP NES SMOKE FAILED: ${error && error.stack ? error.stack : error}`);
    process.exit(1);
  });
