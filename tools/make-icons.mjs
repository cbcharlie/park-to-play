/**
 * Draws the Park To Play mark (a P inside a ring) straight into PNG files so
 * the project needs no image tooling. Output: public/icons/*.png
 */
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

const ACCENT = [47, 123, 255];
const BG_TOP = [13, 20, 29];
const BG_BOTTOM = [4, 7, 10];

/* ------------------------------------------------------------------ */
/* PNG encoding                                                        */
/* ------------------------------------------------------------------ */

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buffer) {
  let c = 0xffffffff;
  for (let i = 0; i < buffer.length; i++) c = CRC_TABLE[(c ^ buffer[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}

function encodePng(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0;
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, y * stride + stride);
  }
  return Buffer.concat([
    signature,
    chunk("IHDR", ihdr),
    chunk("IDAT", zlib.deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

/* ------------------------------------------------------------------ */
/* Drawing                                                             */
/* ------------------------------------------------------------------ */

const mix = (a, b, t) => [
  Math.round(a[0] + (b[0] - a[0]) * t),
  Math.round(a[1] + (b[1] - a[1]) * t),
  Math.round(a[2] + (b[2] - a[2]) * t),
];

function makeSampler(size, maskable) {
  const pad = maskable ? 0 : size * 0.03;
  const radius = maskable ? 0 : size * 0.22;
  const scale = maskable ? 0.78 : 1;
  const cx = size / 2;
  const cy = size / 2;
  const px = (v) => cx + (v - 0.5) * size * scale;
  const py = (v) => cy + (v - 0.5) * size * scale;

  const insideBody = (x, y) => {
    const half = size / 2 - pad;
    const qx = Math.abs(x - cx) - (half - radius);
    const qy = Math.abs(y - cy) - (half - radius);
    const d = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - radius;
    return d <= 0;
  };

  const ring = (x, y) => Math.abs(Math.hypot(x - cx, y - cy) - size * 0.29 * scale) <= size * 0.026 * scale;

  const stem = (x, y) => {
    const left = px(0.395);
    const right = px(0.452);
    return x >= left && x <= right && y >= py(0.295) && y <= py(0.705);
  };

  const bowl = (x, y) => {
    const bx = px(0.452);
    const by = py(0.405);
    const outer = size * 0.122 * scale;
    const inner = size * 0.062 * scale;
    if (x < bx) return false;
    const d = Math.hypot(x - bx, y - by);
    return d <= outer && d >= inner;
  };

  return (x, y) => {
    if (!insideBody(x, y)) return [0, 0, 0, 0];
    if (ring(x, y) || stem(x, y) || bowl(x, y)) return [...ACCENT, 255];
    const bg = mix(BG_TOP, BG_BOTTOM, y / size);
    return [...bg, 255];
  };
}

function render(size, maskable) {
  const sample = makeSampler(size, maskable);
  const out = Buffer.alloc(size * size * 4);
  const steps = 2; // 2x2 supersampling keeps the ring and glyph smooth
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (let sy = 0; sy < steps; sy++) {
        for (let sx = 0; sx < steps; sx++) {
          const [sr, sg, sb, sa] = sample(x + (sx + 0.5) / steps, y + (sy + 0.5) / steps);
          r += sr * sa;
          g += sg * sa;
          b += sb * sa;
          a += sa;
        }
      }
      const i = (y * size + x) * 4;
      const samples = steps * steps;
      out[i] = a ? Math.round(r / a) : 0;
      out[i + 1] = a ? Math.round(g / a) : 0;
      out[i + 2] = a ? Math.round(b / a) : 0;
      out[i + 3] = Math.round(a / samples);
    }
  }
  return encodePng(size, size, out);
}

const dir = path.join(process.cwd(), "public", "icons");
fs.mkdirSync(dir, { recursive: true });
const outputs = [
  ["icon-192.png", render(192, false)],
  ["icon-512.png", render(512, false)],
  ["maskable-512.png", render(512, true)],
];
for (const [name, data] of outputs) {
  fs.writeFileSync(path.join(dir, name), data);
  console.log(`${name} — ${data.length} bytes`);
}
