/**
 * Folder scanner test — runs the real `collectFromDirectory` against a fake
 * directory tree so traversal, filtering and path building are verified
 * without a browser or a physical USB drive.
 *
 * Node 24 strips TypeScript types, so the app module is imported directly.
 */
import fs from "node:fs";
import path from "node:path";
import { collectFromDirectory, entriesFromFileList, isRomFile } from "../src/lib/usb.ts";

const rom = fs.readFileSync(path.join(process.cwd(), "public", "roms", "parked-proto.nes"));
const textFile = new TextEncoder().encode("not a cartridge");

const fileEntry = (name, bytes) => ({
  kind: "file",
  name,
  getFile: async () => new File([bytes], name),
});

const dirEntry = (name, children) => ({
  kind: "directory",
  name,
  values: async function* () {
    for (const child of children) yield child;
  },
});

const tree = dirEntry("NES", [
  fileEntry("Contra (USA).nes", rom),
  fileEntry("readme.txt", textFile),
  fileEntry(".hidden.nes", rom),
  fileEntry("empty.nes", new Uint8Array()),
  dirEntry("Homebrew", [fileEntry("parked-proto.nes", rom), dirEntry("Deep", [fileEntry("Nested (Japan).nes", rom)])]),
]);

const entries = await collectFromDirectory(tree);
const paths = entries.map((entry) => `${entry.source}:${entry.path}`);

const failures = [];
if (entries.length !== 3) failures.push(`expected 3 cartridges, found ${entries.length}: ${paths.join(", ")}`);
for (const expected of ["Contra (USA).nes", "Homebrew/parked-proto.nes", "Homebrew/Deep/Nested (Japan).nes"]) {
  if (!paths.includes(`usb:${expected}`)) failures.push(`missing ${expected}`);
}
if (paths.some((p) => p.includes("readme") || p.includes(".hidden") || p.includes("empty"))) {
  failures.push("non-ROM, hidden or empty files leaked into the result");
}
if (paths.join("|") !== [...paths].sort().join("|")) {
  // paths must be deterministic so rescans are stable
  failures.push("entries are not sorted by path");
}
if (!isRomFile("Zelda.NES") || isRomFile("zelda.zip")) failures.push("extension filter is wrong");

// file-list fallback used when the folder picker is unavailable
const loose = entriesFromFileList([new File([rom], "loose.nes"), new File([rom], "skip.txt")]);
if (loose.length !== 1 || loose[0].source !== "file") failures.push("file-list import path is wrong");

console.log(
  JSON.stringify(
    {
      found: entries.length,
      paths,
      totalBytes: entries.reduce((sum, entry) => sum + entry.file.size, 0),
      fallback: loose.map((entry) => `${entry.source}:${entry.path}`),
    },
    null,
    2,
  ),
);

if (failures.length) {
  console.error("USB SMOKE FAILED:\n" + failures.map((f) => ` - ${f}`).join("\n"));
  process.exit(1);
}
console.log("USB SMOKE OK");
