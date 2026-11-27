/**
 * Packages the browser build in the MGU Store "Releases" layout: a flat
 * `.tgz` named `<id>@<version>.tgz` with its files at the archive root, the
 * way MGU Store's `tools/oap_pack.js` writes them, plus the `mgu-store.json`
 * release asset that gives the app a title and icon.
 *
 * The archive is deterministic (see `tools/tgz.mjs`), so the same tree always
 * produces the same bytes and the same SHA-256.
 *
 * Park To Play's browser build carries `"mguRuntime": "browser"`: the Store
 * can list and install it, but the head unit's OAP runtime cannot launch a
 * DOM application. The OAP wrapper in `oap/` is the path to a native build.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { tgz } from "./tgz.mjs";

/* The OAP wrapper owns the id `parktoplay_console` (see `oap/` and
 * `mgu-repo.json`); the browser build publishes beside it under its own id. */
const APP_ID = "parktoplay_console_web";

const root = process.cwd();
const dist = path.join(root, "dist");
const outDir = path.join(dist, "store");
const indexPath = path.join(dist, "index.html");

if (!fs.existsSync(indexPath)) {
  console.error("dist/index.html is missing — run `npm run build` first.");
  process.exit(1);
}

const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));

/** The built app, minus the release assets written below and build noise. */
const REL_EXCLUDED = /\.(zip|map)$/;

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
const packageBytes = tgz(entries);
fs.writeFileSync(path.join(outDir, packageName), packageBytes);

/* ------------------------------------------------------------------ */
/* Release metadata: title, description and icon (mgu-store.json)      */
/* ------------------------------------------------------------------ */

const iconBytes = fs.readFileSync(path.join(root, "public", "icons", "icon-512.png"));
const iconName = `${APP_ID}.png`;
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
