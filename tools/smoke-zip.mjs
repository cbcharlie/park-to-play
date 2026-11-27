/**
 * ZIP import test — builds archives with fflate, then runs the real
 * `expandArchives` used by the USB/folder importer.
 */
import fs from "node:fs";
import path from "node:path";
import { zipSync, strToU8 } from "fflate";
import { expandArchives } from "../src/lib/zip.ts";

const rom = fs.readFileSync(path.join(process.cwd(), "public", "roms", "parked-proto.nes"));
const failures = [];

const entry = (bytes, name, entryPath = `NES/${name}`) => ({
  file: new File([bytes], name),
  path: entryPath,
  source: "usb",
});

// 1. a pack with two ROMs, a text file, a nested folder and macOS junk
const pack = zipSync({
  "Contra (USA).nes": rom,
  "homebrew/Parked Proto.nes": rom,
  "readme.txt": strToU8("not a cartridge"),
  "__MACOSX/._Contra (USA).nes": rom,
});
const result = await expandArchives([entry(pack, "pack.zip"), entry(rom, "loose.nes", "NES/loose.nes")]);
const names = result.entries.map((e) => e.file.name);
const paths = result.entries.map((e) => e.path);

if (result.entries.length !== 3) failures.push(`expected 3 entries (2 zipped + 1 loose), got ${result.entries.length}: ${names}`);
if (result.archives !== 1) failures.push(`expected 1 archive, got ${result.archives}`);
if (result.failed !== 0) failures.push(`expected 0 failures, got ${result.failed}`);
for (const name of ["Contra (USA).nes", "Parked Proto.nes", "loose.nes"]) {
  if (!names.includes(name)) failures.push(`missing ${name}`);
}
if (names.some((n) => n.endsWith(".txt"))) failures.push("text file leaked through");
if (paths.some((p) => p.includes("__MACOSX"))) failures.push("macOS metadata leaked through");
if (!paths.some((p) => p === "NES/pack.zip > homebrew/Parked Proto.nes")) {
  failures.push(`nested zip path not preserved: ${paths.join(" | ")}`);
}
const zipped = result.entries.find((e) => e.file.name === "Contra (USA).nes");
if (zipped?.archive !== "pack.zip") failures.push("archive name not tagged on the entry");
if (zipped && zipped.file.size !== rom.length) failures.push("extracted size does not match the ROM");

// 2. corrupt and non-archive input must not throw
const bad = await expandArchives([entry(new Uint8Array([1, 2, 3, 4]), "broken.zip")]);
if (bad.entries.length !== 0 || bad.failed !== 1) failures.push("corrupt archive was not rejected cleanly");

// 3. an archive with no ROMs is reported, not imported
const emptyPack = zipSync({ "notes.txt": strToU8("nothing here") });
const empty = await expandArchives([entry(emptyPack, "docs.zip")]);
if (empty.entries.length !== 0 || empty.archives !== 1 || empty.failed !== 1) failures.push("ROM-less archive mishandled");

console.log(
  JSON.stringify(
    {
      packEntries: result.entries.length,
      paths,
      archives: result.archives,
      corruptRejected: bad.failed === 1,
      romlessRejected: empty.failed === 1,
    },
    null,
    2,
  ),
);

if (failures.length) {
  console.error("ZIP SMOKE FAILED:\n" + failures.map((f) => ` - ${f}`).join("\n"));
  process.exit(1);
}
console.log("ZIP SMOKE OK");
