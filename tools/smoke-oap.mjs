#!/usr/bin/env node
/**
 * Headless test for the OAP wrapper (`oap/src/`).
 *
 * There is no head unit here, so this stands in for mgu-render: a unix socket
 * that speaks the framing in `native/mgu-render/PROTOCOL.md`, answers the
 * native HELLO with X_READY, and sends a TICK for each frame. The client's
 * messages are decoded and checked, and the frame's draw ops are walked to
 * prove the screen really draws (clear, panels, glyph runs).
 */
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { Renderer, Ops, MODE_LAYER } = require("../oap/src/render.js");
const screen = require("../oap/src/screen.js");
const font = require("../oap/src/font.js");

const T = {
  HELLO: 1,
  PLACE: 2,
  SHOW: 3,
  ATLAS: 4,
  FRAME: 7,
  X_MODE: 0x4d520001,
  READY: 101,
  TICK: 102,
  X_READY: 0x4d520101
};

const results = {};
const failures = [];
const check = (name, condition, detail) => {
  if (!condition) failures.push(`${name}${detail ? `: ${detail}` : ""}`);
  return condition;
};

function message(type, payload) {
  const header = Buffer.alloc(8);
  header.writeUInt32LE(type >>> 0, 0);
  header.writeUInt32LE(payload.length, 4);
  return Buffer.concat([header, payload]);
}

function xReady() {
  const body = Buffer.alloc(52);
  let at = 0;
  body.writeUInt32LE(1, at); at += 4; // version
  body.writeUInt32LE(3, at); at += 4; // modes: layer + embed
  body.writeUInt32LE(1 | 8, at); at += 4; // caps: touch + pixmaps
  for (const value of [0, 0, 0, 0]) { body.writeInt32LE(value, at); at += 4; } // embed box
  for (const value of [0, 0, 1440, 540]) { body.writeInt32LE(value, at); at += 4; } // app area
  body.writeUInt32LE(2048, at); at += 4; // largest pixmap side
  body.writeUInt32LE(60000, at); // refresh mHz
  return message(T.X_READY, body);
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
      case 18: for (let i = 0; i < 5; i += 1) f32(); u32(); break; // IMAGE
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
const waiting = new Map();
const nextOf = (type) =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      waiting.delete(type);
      reject(new Error(`timed out waiting for type ${type}`));
    }, 4000);
    waiting.set(type, (payload) => {
      clearTimeout(timer);
      waiting.delete(type);
      resolve(payload);
    });
  });
const settle = (type, payload) => {
  const waiter = waiting.get(type);
  if (waiter) waiter(payload);
};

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

      if (type === T.HELLO) socket.write(xReady());
      if (type === T.FRAME) {
        const tick = Buffer.alloc(8);
        tick.writeUInt32LE(received.filter((m) => m.type === T.FRAME).length, 0);
        tick.writeUInt32LE(16, 4);
        socket.write(message(T.TICK, tick));
      }
      settle(type, payload);
    }
  });

  socket.on("error", () => {});
});

const run = async () => {
  await new Promise((resolve) => server.listen(socketPath, resolve));

  const renderer = new Renderer({ appId: "parktoplay_console", sockets: [socketPath], log: () => {} });
  const ready = new Promise((resolve, reject) => {
    renderer.once("ready", resolve);
    renderer.once("unavailable", reject);
    setTimeout(() => reject(new Error("no READY within 4s")), 4000);
  });
  renderer.connect();
  const info = await ready;

  results.dialect = info.dialect;
  results.area = `${info.area.w}x${info.area.h}`;
  check("dialect is native", info.dialect === "native", info.dialect);
  check("app area is 1440x540", info.area.w === 1440 && info.area.h === 540, JSON.stringify(info.area));
  check("pixmaps advertised", info.caps.pixmaps === true);

  const hello = received.find((m) => m.type === T.HELLO);
  const helloText = hello ? hello.payload.toString("utf8").replace(/\0/g, "|") : "";
  results.hello = helloText;
  check("HELLO names the app", helloText.startsWith("parktoplay_console|"), helloText);
  check("HELLO asks for mgu-render/1", helloText.includes("proto=mgu-render/1"), helloText);

  /* A full screen, drawn the way the app draws it. */
  const atlas = font.buildAtlas();
  const ops = new Ops();
  screen.draw(ops, {
    width: info.area.w,
    height: info.area.h,
    atlas,
    parked: true,
    controller: "KEYBOARD",
    fps: 60,
    cartridges: [
      { title: "PARKED PROTO", meta: "NROM · 40 KB · DEMO" },
      { title: "CONTRA", meta: "MMC3 · 256 KB · USB" }
    ]
  });

  renderer.mode(MODE_LAYER);
  renderer.place(info.area.x, info.area.y, info.area.w, info.area.h, 1, 0, 0);
  renderer.atlas(screen.ATLAS_ID, atlas.width, atlas.height, atlas.alpha);
  renderer.show(true);
  const frameSeen = nextOf(T.FRAME);
  /* TICK travels daemon -> app, so it is the client's event, not a message
   * the fake renderer receives. */
  const tickSeen = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("no TICK within 4s")), 4000);
    renderer.once("tick", (tickInfo) => {
      clearTimeout(timer);
      resolve(tickInfo);
    });
  });
  renderer.frame(ops);
  await Promise.all([frameSeen, tickSeen]);
  renderer.close();

  const mode = received.find((m) => m.type === T.X_MODE);
  check("X_MODE sent", Boolean(mode), "missing");
  check("X_MODE asks for layer", mode && mode.payload.readUInt32LE(0) === MODE_LAYER);

  const place = received.find((m) => m.type === T.PLACE);
  check("PLACE is 28 bytes", place && place.payload.length === 28, place ? String(place.payload.length) : "missing");
  check(
    "PLACE covers the app area",
    place && place.payload.readInt32LE(8) === 1440 && place.payload.readInt32LE(12) === 540
  );

  const atlasMessage = received.find((m) => m.type === T.ATLAS);
  const atlasBytes = atlas.width * atlas.height;
  results.atlas = `${atlas.width}x${atlas.height}`;
  check(
    "ATLAS carries the alpha bitmap",
    atlasMessage && atlasMessage.payload.length === 12 + atlasBytes,
    atlasMessage ? `${atlasMessage.payload.length - 12} of ${atlasBytes} bytes` : "missing"
  );

  const show = received.find((m) => m.type === T.SHOW);
  check("SHOW turns the app on", show && show.payload.readUInt32LE(0) === 1);

  const frame = received.find((m) => m.type === T.FRAME);
  check("FRAME sent", Boolean(frame), "missing");
  if (frame) {
    const counts = walkOps(frame.payload);
    results.ops = Object.entries(counts).map(([op, n]) => `${op}:${n}`).join(" ");
    check("frame clears the screen", counts[1] === 1, JSON.stringify(counts));
    check("frame draws panels", (counts[4] || 0) + (counts[6] || 0) >= 4, JSON.stringify(counts));
    check("frame draws text", (counts[11] || 0) >= 4, JSON.stringify(counts));
  }

  check("atlas glyphs cover the alphabet", atlas.glyphs.A && atlas.glyphs.Z && atlas.glyphs["9"]);
  results.textWidth = `${font.measure("POCKET DRIVE", 6)} px at scale 6`;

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

run().catch((error) => {
  console.error(`OAP SMOKE FAILED: ${error.message}`);
  process.exit(1);
});
