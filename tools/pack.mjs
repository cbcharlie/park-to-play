/**
 * Packages the built app in the MGU Store "Releases" layout: a flat `.tgz`
 * named `<id>@<version>.tgz`, its files at the archive root as
 * `tools/oap_pack.js` in the MGU Store repository writes them, plus the
 * `mgu-store.json` release asset that gives the app a title and icon.
 *
 * The archive is deterministic — sorted members, owner 0:0, mode 0644, one
 * fixed mtime and a gzip header with no name, no time and the Unix OS byte —
 * so the same tree always produces the same bytes and the same SHA-256.
 *
 * Park To Play is a browser application, so the package carries
 * `"mguRuntime": "browser"`: the Store can list and install it, but the head
 * unit's OAP runtime cannot launch a DOM application (see the README).
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

const APP_ID = "parktoplay_console";
const MTIME = Math.floor(Date.UTC(2026, 9, 18) / 1000);
const GZIP_OS_BYTE = 9;
const GZIP_OS_UNIX = 3;

const root = process.cwd();
const dist = path.join(root, "dist");
const outDir = path.join(dist, "store");
const indexPath = path.join(dist, "index.html");

if (!fs.existsSync(indexPath)) {
  console.error("dist/index.html is missing — run `npm run build` first.");
  process.exit(1);
}

const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));

/* ------------------------------------------------------------------ */
/* Deterministic tar + gzip (the writer MGU Store uses)                */
/* ------------------------------------------------------------------ */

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

function tgz(entries, mtime) {
  const parts = [];
  for (const entry of entries) {
    parts.push(header(entry.name, entry.data.length, entry.mode, mtime), entry.data);
    const pad = (512 - (entry.data.length % 512)) % 512;
    if (pad) parts.push(Buffer.alloc(pad));
  }
  parts.push(Buffer.alloc(1024));
  const out = zlib.gzipSync(Buffer.concat(parts), { level: 9 });
  out[GZIP_OS_BYTE] = GZIP_OS_UNIX;
  return out;
}

/* ------------------------------------------------------------------ */
/* Package contents                                                    */
/* ------------------------------------------------------------------ */

/** The built app, minus the release assets written below and build noise. */
function walk(dir, base = "") {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const rel = path.posix.join(base, entry.name);
    if (rel === "store") continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full, rel));
    else if (!REL_EXCLUDED.test(rel)) out.push(rel);
  }
  return out;
}

const REL_EXCLUDED = /\.(zip|map)$/;
const appFiles = walk(dist).sort();

/** Licence and notice files travel with the binary (Apache-2.0 §4). */
const noticeFiles = [
  "LICENSE",
  "NOTICE",
  ...fs
    .readdirSync(path.join(root, "licenses"))
    .sort()
    .map((name) => `licenses/${name}`),
];

const files = [...appFiles, ...noticeFiles].sort();

const manifest = {
  name: APP_ID,
  version: pkg.version,
  description: pkg.description,
  license: pkg.license,
  main: "index.html",
  files,
  mguHmi: ["ID7"],
  mguRuntime: "browser",
};

fs.mkdirSync(outDir, { recursive: true });

const manifestBytes = Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`);
const entries = [{ name: "package.json", data: manifestBytes, mode: 0o644 }];
for (const rel of files) {
  const from = rel.startsWith("licenses/") || rel === "LICENSE" || rel === "NOTICE" ? root : dist;
  entries.push({ name: rel, data: fs.readFileSync(path.join(from, rel)), mode: 0o644 });
}

const packageName = `${APP_ID}@${pkg.version}.tgz`;
const packageBytes = tgz(entries, MTIME);
fs.writeFileSync(path.join(outDir, packageName), packageBytes);

/* ------------------------------------------------------------------ */
/* Release metadata: title, description and icon (mgu-store.json)      */
/* ------------------------------------------------------------------ */

const iconSource = path.join(root, "public", "icons", "icon-512.png");
const iconName = `${APP_ID}.png`;
const iconBytes = fs.readFileSync(iconSource);
if (iconBytes.length > 128 * 1024) {
  console.error(`${iconName} is ${iconBytes.length} bytes — the Store's icon limit is 128 KiB.`);
  process.exit(1);
}
fs.writeFileSync(path.join(outDir, iconName), iconBytes);

const storeMetadata = {
  apps: {
    [APP_ID]: {
      title: "Park To Play",
      description: pkg.description,
      author: "Park To Play contributors",
      icon: iconName,
      iconSha256: crypto.createHash("sha256").update(iconBytes).digest("hex"),
    },
  },
};
fs.writeFileSync(path.join(outDir, "mgu-store.json"), `${JSON.stringify(storeMetadata, null, 2)}\n`);

const sha256 = crypto.createHash("sha256").update(packageBytes).digest("hex");
console.log(
  [
    `Packed ${files.length} files into dist/store/${packageName}`,
    `  ${(packageBytes.length / 1024).toFixed(0)} KB · sha256 ${sha256}`,
    `  id ${APP_ID} · version ${pkg.version} · mguHmi ID7 · mguRuntime browser`,
    `Release assets: ${packageName}, mgu-store.json, ${iconName}`,
  ].join("\n"),
);
