/**
 * Headless smoke test for the emulator core + the bundled demo cartridge.
 * Runs the ROM in Node with jsnes, checks that it boots to a coloured frame,
 * that it animates, and that D-pad input actually moves the player sprite.
 */
import fs from "node:fs";
import path from "node:path";
import { NES, Controller } from "jsnes";

const romPath = path.join(process.cwd(), "public", "roms", "parked-proto.nes");
const rom = fs.readFileSync(romPath, "binary");

let last = null;
const nes = new NES({
  emulateSound: false,
  onFrame: (fb) => {
    last = fb;
  },
});

nes.loadROM(rom);

const uniqueColors = (fb) => {
  const set = new Set();
  for (let i = 0; i < fb.length; i++) set.add(fb[i] & 0xffffff);
  return set;
};

const checksum = (fb) => {
  let h = 0;
  for (let i = 0; i < fb.length; i += 7) h = (h * 31 + (fb[i] & 0xffffff)) | 0;
  return h;
};

for (let i = 0; i < 120; i++) nes.frame();
const colors = uniqueColors(last);
if (colors.size < 4) throw new Error(`blank screen: only ${colors.size} colours`);
const before = checksum(last);
// sprite 0 X lives in OAM byte 3 (y, tile, attr, x)
const playerXBefore = nes.ppu.spriteMem[3];

// hold RIGHT for 45 frames
nes.buttonDown(1, Controller.BUTTON_RIGHT);
for (let i = 0; i < 45; i++) nes.frame();
nes.buttonUp(1, Controller.BUTTON_RIGHT);
const after = checksum(last);
const playerXAfter = nes.ppu.spriteMem[3];

// hold START (palette swap) and verify the frame changes too
nes.buttonDown(1, Controller.BUTTON_START);
for (let i = 0; i < 4; i++) nes.frame();
nes.buttonUp(1, Controller.BUTTON_START);
const afterStart = checksum(last);

// OAM keeps tracking the car after the palette swap (which turns it blue,
// so colour-based detection would be unreliable here)
for (let i = 0; i < 30; i++) nes.frame();
const playerXEnd = nes.ppu.spriteMem[3];

console.log(
  JSON.stringify(
    {
      frames: 199,
      uniqueColors: colors.size,
      animated: before !== after,
      startToggledPalette: after !== afterStart,
      playerXBefore,
      playerXAfter,
      playerXEnd,
    },
    null,
    2,
  ),
);

if (!(before !== after)) throw new Error("frame did not change while running");
if (!(after !== afterStart)) throw new Error("START did not change the palette");
if (!(playerXAfter - playerXBefore >= 40)) {
  throw new Error(`player did not move right (${playerXBefore} -> ${playerXAfter})`);
}
console.log("SMOKE OK");
