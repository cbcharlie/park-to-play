/**
 * The deterministic tar+gzip writer shared by the browser package
 * (`tools/pack.mjs`) and the OAP package (`oap/tools/build.mjs`).
 *
 * MGU Store's own `tools/oap_pack.js` writes its packages this way: sorted
 * members at the archive root, owner 0:0, mode 0644, one fixed mtime, and a
 * gzip header with no name, no time and the Unix OS byte. The bytes then
 * depend only on the tree, so the same source always packs to the same
 * SHA-256.
 */
import zlib from "node:zlib";

export const MTIME = Math.floor(Date.UTC(2026, 9, 18) / 1000);

const GZIP_OS_BYTE = 9;
const GZIP_OS_UNIX = 3;

function header(name, size, mode, mtime) {
  const octal = (value, width) => `${value.toString(8).padStart(width - 1, "0")}\0`;
  const h = Buffer.alloc(512);
  let prefix = "";
  let base = name;
  if (Buffer.byteLength(name) > 100) {
    const cut = name.lastIndexOf("/", 155);
    prefix = name.slice(0, cut);
    base = name.slice(cut + 1);
  }
  h.write(base, 0, 100, "utf8");
  h.write(octal(mode, 8), 100);
  h.write(octal(0, 8), 108);
  h.write(octal(0, 8), 116);
  h.write(octal(size, 12), 124);
  h.write(octal(mtime, 12), 136);
  h.write("        ", 148);
  h.write("0", 156);
  h.write("ustar\0", 257);
  h.write("00", 263);
  h.write(prefix, 345, 155, "utf8");
  let sum = 0;
  for (let i = 0; i < 512; i += 1) sum += h[i];
  h.write(`${octal(sum, 7)} `, 148);
  return h;
}

/** A gzipped ustar archive of `{ name, data, mode }`, in the given order. */
export function tgz(entries, mtime = MTIME) {
  const parts = [];
  for (const entry of entries) {
    const mode = entry.mode ?? 0o644;
    parts.push(header(entry.name, entry.data.length, mode, mtime), entry.data);
    const pad = (512 - (entry.data.length % 512)) % 512;
    if (pad) parts.push(Buffer.alloc(pad));
  }
  parts.push(Buffer.alloc(1024));
  const out = zlib.gzipSync(Buffer.concat(parts), { level: 9 });
  out[GZIP_OS_BYTE] = GZIP_OS_UNIX;
  return out;
}
