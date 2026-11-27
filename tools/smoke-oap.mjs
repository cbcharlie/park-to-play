#!/usr/bin/env node
/**
 * Headless test for the OAP wrapper (`oap/src/`), end to end.
 *
 * There is no head unit here, so this stands in for mgu-render: a unix socket
 * that speaks the framing in `native/mgu-render/PROTOCOL.md`, answers the
 * native HELLO with X_READY and then READY (in that order, as the daemon
 * does), sends a TICK for every frame, and reports X_STATE. The app itself is
 * imported, so its lifecycle, placement, draw loop, keepalive and reconnect
 * are what is under test — not a stand-in for them.
 */
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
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
  READY: 101,
  TICK: 102,
  X_READY: 0x4d520101,
  X_STATE: 0x4d520102
};

const AREA = { x: 0, y: 0, w: 1200, h: 600 };
const EXPECTED_SCALE = Math.min(AREA.w / 1440, AREA.h / 540);

const results = {};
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
  body.writeUInt32LE(3, at); at += 4; // modes: layer + embed
  body.writeUInt32LE(1 | 8, at); at += 4; // caps: touch + pixmaps
  for (const value of [0, 0, 0, 0]) { body.writeInt32LE(value, at); at += 4; } // embed box
  for (const value of [AREA.x, AREA.y, AREA.w, AREA.h]) { body.writeInt32LE(value, at); at += 4; }
  body.writeUInt32LE(2048, at); at += 4; // largest pixmap side
  body.writeUInt32LE(60000, at); // refresh mHz
  return message(T.X_READY, body);
}

function ready() {
  const body = Buffer.alloc(16);
  body.writeUInt32LE(4, 0); // protocol version
  body.writeUInt32LE(1440, 4); // screen w
  body.writeUInt32LE(540, 8); // screen h
  body.writeUInt32LE(1, 12); // touch routing
  return message(T.READY, body);
}

function state(front) {
  const body = Buffer.alloc(12);
  body.writeUInt32LE(1, 0); // mode: layer
  body.writeUInt32LE(front ? 1 : 0, 4); // on screen
  body.writeUInt32LE(front ? 1 : 0, 8); // in front
  return message(T.X_STATE, body);
}

/* Walk the frame's draw ops so a silently empty frame cannot pass. */
function walkOps(buffer) {
  const counts = {};
  let at = 0;
  const u32 = () => {
    const value = buffer.readUInt32LE(at);
    at += 4;
    return value;
  };
  const f32 = () => {
    const value = buffer.readFloatLE(at);
    at += 4;
    return value;
  };

  while (at + 4 <= buffer.length) {
    const op = u32();
    counts[op] = (counts[op] || 0) + 1;
    switch (op) {
      case 1: u32(); break; // CLEAR
      case 2: f32(); f32(); f32(); f32(); u32(); break; // RECT
      case 4: f32(); f32(); f32(); f32(); f32(); u32(); break; // RRECT
      case 5: for (let i = 0; i < 6; i += 1) f32(); u32(); break; // RSTROKE
      case 6: { // CARD
        for (let i = 0; i < 5; i += 1) f32();
        const stops = u32();
        for (let i = 0; i < stops; i += 1) { f32(); u32(); }
        break;
      }
      case 9: for (let i = 0; i < 5; i += 1) f32(); u32(); break; // LINE
      case 11: { // GLYPHS
        u32(); u32();
        const glyphs = u32();
        for (let i = 0; i < glyphs * 8; i += 1) f32();
        break;
      }
      case 13: f32(); f32(); f32(); f32(); break; // CLIP
      case 14: break; // NOCLIP
      case 16: f32(); break; // ALPHA
      default:
        throw new Error(`unexpected op ${op} at byte ${at - 4}`);
    }
  }
  if (at !== buffer.length) throw new Error(`frame has ${buffer.length - at} trailing bytes`);
  return counts;
}

const socketPath = path.join(os.tmpdir(), `parktoplay-render-${process.pid}.sock`);
try {
  fs.unlinkSync(socketPath);
} catch {
  /* no stale socket */
}

const received = [];
let client = null;
let hellos = 0;
let tickFrames = true;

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
      }
      if (type === T.FRAME && tickFrames) {
        const tick = Buffer.alloc(8);
        tick.writeUInt32LE(of(T.FRAME).length, 0);
        tick.writeUInt32LE(Date.now() % 100000, 4);
        socket.write(message(T.TICK, tick));
      }
    }
  });

  socket.on("error", () => {});
});

const waitFor = async (what, predicate, timeoutMs) => {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (predicate()) return true;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  failures.push(`timed out waiting for ${what}`);
  return false;
};

const run = async () => {
  await new Promise((resolve) => server.listen(socketPath, resolve));

  /* The app reads the socket path when render.js loads, so set it first. */
  process.env.MGU_RENDER_SOCKET = socketPath;
  const { app, ROOT_STATE } = require("../oap/src/app.js");

  if (!(await waitFor("HELLO", () => hellos > 0, 4000))) return;
  const hello = of(T.HELLO)[0].payload.toString("utf8").replace(/\0/g, "|");
  results.hello = hello;
  check("HELLO names the app", hello.startsWith("parktoplay_console|"), hello);
  check("HELLO asks for mgu-render/1", hello.includes("proto=mgu-render/1"), hello);

  /* X_MODE and PLACE only after READY: one handshake, one set of messages. */
  if (!(await waitFor("X_MODE and PLACE", () => of(T.X_MODE).length && of(T.PLACE).length && of(T.ATLAS).length, 4000))) return;
  check("X_MODE is sent once, for the layer mode", of(T.X_MODE).length === 1 && of(T.X_MODE)[0].payload.readUInt32LE(0) === 1);

  const place = of(T.PLACE)[0].payload;
  results.place = {
    w: place.readInt32LE(8),
    h: place.readInt32LE(12),
    scale: Number(place.readFloatLE(16).toFixed(4)),
    ox: place.readFloatLE(20),
    oy: place.readFloatLE(24)
  };
  check("PLACE is 28 bytes", place.length === 28, String(place.length));
  check("PLACE covers the app area", place.readInt32LE(8) === AREA.w && place.readInt32LE(12) === AREA.h);
  check("PLACE fits 1440x540 into the area", Math.abs(place.readFloatLE(16) - EXPECTED_SCALE) < 0.001, String(place.readFloatLE(16)));
  check("PLACE centres the design vertically", Math.abs(place.readFloatLE(24) - 75) < 0.5, String(place.readFloatLE(24)));

  const atlas = of(T.ATLAS)[0].payload;
  results.atlas = `${atlas.readUInt32LE(4)}x${atlas.readUInt32LE(8)}`;
  check("ATLAS carries the alpha bitmap", atlas.length === 12 + atlas.readUInt32LE(4) * atlas.readUInt32LE(8));
  check("FPS caps the draw loop at 30", of(T.FPS)[0] && of(T.FPS)[0].payload.readUInt32LE(0) === 30);

  /* Hidden until the tile's state runs (a tap). */
  check("SHOW 0 before the tile is opened", of(T.SHOW).length === 1 && of(T.SHOW)[0].payload.readUInt32LE(0) === 0);
  check("no frame before the tile is opened", of(T.FRAME).length === 0);

  app.emit("entryPointExecute", ROOT_STATE);

  if (!(await waitFor("two frames", () => of(T.FRAME).length >= 2, 4000))) return;
  check("SHOW 1 after the tile is opened", of(T.SHOW).some((m) => m.payload.readUInt32LE(0) === 1));
  const counts = walkOps(of(T.FRAME)[0].payload);
  results.ops = Object.entries(counts).map(([op, n]) => `${op}:${n}`).join(" ");
  check("frame clears the screen", counts[1] === 1, JSON.stringify(counts));
  check("frame draws panels", (counts[4] || 0) + (counts[6] || 0) >= 4, JSON.stringify(counts));
  check("frame draws text", (counts[11] || 0) >= 4, JSON.stringify(counts));

  /* An app shown and silent for 3 s is hidden: the keepalive must fire. */
  tickFrames = false;
  const grabsBefore = of(T.X_GRAB).length;
  if (await waitFor("a keepalive", () => of(T.X_GRAB).length > grabsBefore, 4000)) {
    results.keepalive = "X_GRAB after 1.5 s without a tick";
    check("keepalive is not a controller grab", of(T.X_GRAB).slice(-1)[0].payload.readUInt32LE(0) === 0);
  }

  /* The renderer restarts: the app reconnects and re-sends everything. */
  const modeBefore = of(T.X_MODE).length;
  const framesBefore = of(T.FRAME).length;
  client.destroy();
  tickFrames = true;
  if (await waitFor("a reconnect", () => hellos > 1 && of(T.X_MODE).length > modeBefore, 6000)) {
    results.reconnect = "rebuilt after the socket dropped";
    check("the reconnect sends a new HELLO", of(T.HELLO).length === 2);
    check("the reconnect re-sends PLACE", of(T.PLACE).length === 2);
    check(
      "the reconnect resumes frames",
      await waitFor("frames after reconnect", () => of(T.FRAME).length > framesBefore, 4000),
      "no new frame"
    );
  }

  app._renderer.close();
  server.close();
  fs.rmSync(socketPath, { force: true });

  if (failures.length) {
    console.error("OAP SMOKE FAILED");
    for (const failure of failures) console.error(`  - ${failure}`);
    console.error(JSON.stringify(results, null, 2));
    process.exit(1);
  }
  console.log(JSON.stringify(results, null, 2));
  console.log("OAP SMOKE OK");
};

run()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(`OAP SMOKE FAILED: ${error && error.stack ? error.stack : error}`);
    process.exit(1);
  });
