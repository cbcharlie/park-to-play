#!/usr/bin/env node
/**
 * Checks the OAP source package the way the head unit's linker will read it,
 * then packs `oap/` as a source package (`<id>@<version>.src.tgz`) for a USB
 * stick or a catalog. The repo-tree layout in `mgu-repo.json` needs no
 * package: the car builds from the folder.
 *
 * What the checks cover: the ids and versions in `mgu-app.json`,
 * `tree/package.json` and `rhmiData/application.json` agree; every module
 * named in `mgu-app.json` exists; every `require` in those modules is one of
 * `./file`, an oap-sdk name listed in `sdk`, or a Node builtin — the three
 * things the linker resolves (`docs/PUBLISHING.md`, "Source packages").
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { builtinModules } from "node:module";
import { fileURLToPath } from "node:url";
import { tgz } from "../../tools/tgz.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const oap = path.resolve(here, "..");
const root = path.resolve(oap, "..");

const problems = [];
const note = (message) => problems.push(message);

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (error) {
    note(`${path.relative(root, file)}: ${error.message}`);
    return null;
  }
}

const manifest = readJson(path.join(oap, "mgu-app.json"));
const treePkg = readJson(path.join(oap, "tree", "package.json"));
const application = readJson(path.join(oap, "tree", "rhmiData", "application.json"));

if (manifest && treePkg && application) {
  const id = manifest.id;
  if (treePkg.name !== id) note(`tree/package.json name ${treePkg.name} is not ${id}`);
  if (application.application.name !== id) {
    note(`rhmiData/application.json name ${application.application.name} is not ${id}`);
  }
  if (treePkg.version !== manifest.version) {
    note(`tree/package.json version ${treePkg.version} is not ${manifest.version}`);
  }
  if (application.application.version !== manifest.version) {
    note(`rhmiData/application.json version ${application.application.version} is not ${manifest.version}`);
  }

  if (!Array.isArray(manifest.modules) || manifest.modules.length === 0) {
    note("mgu-app.json lists no modules");
  } else if (!manifest.modules.every((rel) => fs.existsSync(path.join(oap, rel)))) {
    for (const rel of manifest.modules) {
      if (!fs.existsSync(path.join(oap, rel))) note(`missing module ${rel}`);
    }
  }

  if (!treePkg.main) note("tree/package.json has no main");

  /* Every module may require only './file', the listed sdk names, or a builtin. */
  const builtin = new Set(builtinModules.flatMap((name) => [name, `node:${name}`]));
  for (const rel of manifest.modules || []) {
    const file = path.join(oap, rel);
    if (!fs.existsSync(file)) continue;
    const source = fs.readFileSync(file, "utf8");
    const pattern = /require\(\s*['"]([^'"]+)['"]\s*\)/g;
    let match = pattern.exec(source);
    while (match) {
      const request = match[1];
      const local = request.startsWith("./") || request.startsWith("../");
      if (!local && !manifest.sdk.includes(request) && !builtin.has(request)) {
        note(`${rel} requires ${request}, which is neither a local module, an sdk module nor a builtin`);
      }
      match = pattern.exec(source);
    }
  }

  if (!treePkg.mguHmi || !treePkg.mguHmi.includes("ID7")) {
    note("tree/package.json does not declare mguHmi ID7");
  }
}

if (problems.length) {
  console.error(`oap package is not buildable:\n  ${problems.join("\n  ")}`);
  process.exit(1);
}

/* ---- pack ---- */

const files = [];
const walk = (dir, base) => {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const rel = path.posix.join(base, entry.name);
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, rel);
    else files.push(rel);
  }
};
walk(oap, "");

const entries = files.map((rel) => ({
  name: path.posix.join("oap", rel),
  data: fs.readFileSync(path.join(oap, rel)),
  mode: 0o644
}));
/* A source package is the app's folder with its mgu-app.json, packed as is. */

const outDir = path.join(root, "dist", "store");
fs.mkdirSync(outDir, { recursive: true });
const name = `${manifest.id}@${manifest.version}.src.tgz`;
const bytes = tgz(entries);
fs.writeFileSync(path.join(outDir, name), bytes);

const sha256 = crypto.createHash("sha256").update(bytes).digest("hex");
console.log(
  [
    `oap source package ok: ${manifest.id}@${manifest.version} (${manifest.modules.length} modules)`,
    `wrote dist/store/${name} — ${(bytes.length / 1024).toFixed(0)} KB, sha256 ${sha256}`,
    "the head unit builds it from mgu-repo.json; this archive is for a USB stick or a catalog"
  ].join("\n")
);
