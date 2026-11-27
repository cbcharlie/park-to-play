/**
 * Packages the built app for a store: a manifest describing the app and its
 * assets (with checksums) plus a zip of the bundle.
 *
 * The format below is this project's proposal ("mgu-app/1"). A real head-unit
 * store needs an OEM-signed package, so treat the manifest as the metadata
 * contract rather than a signature.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { zipSync } from "fflate";

const root = process.cwd();
const dist = path.join(root, "dist");
const indexPath = path.join(dist, "index.html");

if (!fs.existsSync(indexPath)) {
  console.error("dist/index.html is missing — run `npm run build` first.");
  process.exit(1);
}

const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));

function walk(dir, base = "") {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const rel = path.posix.join(base, entry.name);
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full, rel));
    else out.push(rel);
  }
  return out;
}

const manifestName = "mgu-package.json";
const assets = walk(dist)
  .filter((rel) => rel !== manifestName && !rel.endsWith(".zip") && !rel.endsWith(".map"))
  .sort();

const files = assets.map((rel) => {
  const data = fs.readFileSync(path.join(dist, rel));
  return {
    path: rel,
    bytes: data.length,
    sha256: crypto.createHash("sha256").update(data).digest("hex"),
  };
});

const manifest = {
  schema: "mgu-app/1",
  id: "com.parktoplay.console",
  name: "Park To Play",
  version: pkg.version,
  summary: pkg.description,
  entry: "index.html",
  licence: pkg.license,
  display: { mode: "fullscreen", orientation: "landscape", minWidth: 960, minHeight: 480 },
  permissions: ["storage", "gamepad", "files.read", "vehicle.gear"],
  requirements: { https: true, secureContext: true, serviceWorker: true },
  builtAt: new Date().toISOString(),
  totalBytes: files.reduce((sum, file) => sum + file.bytes, 0),
  files,
};

fs.writeFileSync(path.join(dist, manifestName), `${JSON.stringify(manifest, null, 2)}\n`);

const entries = {};
for (const rel of [...assets, manifestName]) {
  entries[rel] = new Uint8Array(fs.readFileSync(path.join(dist, rel)));
}
const zipName = `park-to-play-${pkg.version}.zip`;
fs.writeFileSync(path.join(dist, zipName), Buffer.from(zipSync(entries, { level: 9 })));

console.log(
  `Packaged ${files.length} files (${(manifest.totalBytes / 1024).toFixed(0)} KB) → dist/${zipName} + dist/${manifestName}`,
);
