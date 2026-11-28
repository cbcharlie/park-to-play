/**
 * Park To Play — original NES demo cartridge builder.
 *
 * Produces `public/roms/parked-proto.nes`: a hand-written NROM (mapper 0) game
 * called "PARKED PROTO". It is 100% original homebrew written for this project,
 * so it can be shipped with the app without any licensing questions, and it is
 * used to prove that the emulator core, the PPU renderer, the APU and the pad
 * input path all work end to end.
 *
 * The game: a top-down lane runner. The road scrolls vertically (PPU Y scroll
 * across two nametables), traffic sprites descend, D-pad steers the car and
 * START toggles the car's livery palette.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/* ------------------------------------------------------------------ */
/* A very small two-pass 6502 assembler                                */
/* ------------------------------------------------------------------ */

const OPCODES = {
  // implied / accumulator
  SEI: [0x78, 1], CLD: [0xd8, 1], CLI: [0x58, 1], CLC: [0x18, 1], SEC: [0x38, 1],
  NOP: [0xea, 1], INX: [0xe8, 1], INY: [0xc8, 1], DEX: [0xca, 1], DEY: [0x88, 1],
  TAX: [0xaa, 1], TAY: [0xa8, 1], TXA: [0x8a, 1], TYA: [0x98, 1], TXS: [0x9a, 1],
  PHA: [0x48, 1], PLA: [0x68, 1], RTS: [0x60, 1], RTI: [0x40, 1],
  ASL_A: [0x0a, 1], LSR_A: [0x4a, 1], ROL_A: [0x2a, 1], ROR_A: [0x6a, 1],
  // immediate
  LDA_imm: [0xa9, 2], LDX_imm: [0xa2, 2], LDY_imm: [0xa0, 2],
  AND_imm: [0x29, 2], ORA_imm: [0x09, 2], EOR_imm: [0x49, 2],
  ADC_imm: [0x69, 2], SBC_imm: [0xe9, 2], CMP_imm: [0xc9, 2],
  CPX_imm: [0xe0, 2], CPY_imm: [0xc0, 2],
  // absolute
  LDA_abs: [0xad, 3], LDX_abs: [0xae, 3], LDY_abs: [0xac, 3],
  STA_abs: [0x8d, 3], STX_abs: [0x8e, 3], STY_abs: [0x8c, 3],
  JMP_abs: [0x4c, 3], JSR_abs: [0x20, 3], BIT_abs: [0x2c, 3],
  INC_abs: [0xee, 3], DEC_abs: [0xce, 3],
  ADC_abs: [0x6d, 3], SBC_abs: [0xed, 3], CMP_abs: [0xcd, 3],
  AND_abs: [0x2d, 3], ORA_abs: [0x0d, 3], EOR_abs: [0x4d, 3],
  // absolute indexed
  LDA_absx: [0xbd, 3], STA_absx: [0x9d, 3], LDA_absy: [0xb9, 3],
  ROL_abs: [0x2e, 3], LSR_abs: [0x4e, 3], INC_absx: [0xfe, 3], DEC_absx: [0xde, 3],
  // zero page
  LDA_zp: [0xa5, 2], STA_zp: [0x85, 2], LDX_zp: [0xa6, 2], LDY_zp: [0xa4, 2],
  STX_zp: [0x86, 2], STY_zp: [0x84, 2], INC_zp: [0xe6, 2], DEC_zp: [0xc6, 2],
  // (zp),Y and (zp,X)
  LDA_indy: [0xb1, 2], STA_indy: [0x91, 2], LDA_indx: [0xa1, 2], STA_indx: [0x81, 2],
  // relative
  BNE: [0xd0, 2], BEQ: [0xf0, 2], BPL: [0x10, 2], BMI: [0x30, 2],
  BCC: [0x90, 2], BCS: [0xb0, 2],
};

class Asm {
  constructor() {
    this.items = [];
    this.labels = new Map();
    this.origin = 0x8000;
  }
  org(addr) {
    this.origin = addr;
    return this;
  }
  label(name) {
    this.items.push({ kind: "label", name });
    return this;
  }
  i(mnemonic, operand) {
    const spec = OPCODES[mnemonic];
    if (!spec) throw new Error(`Unknown mnemonic ${mnemonic}`);
    this.items.push({ kind: "op", mnemonic, operand, size: spec[1], spec });
    return this;
  }
  bytes(...list) {
    for (const b of list) this.items.push({ kind: "byte", value: b });
    return this;
  }
  data(arr) {
    for (const b of arr) this.items.push({ kind: "byte", value: b });
    return this;
  }

  assemble() {
    // pass 1: addresses
    let pc = this.origin;
    for (const item of this.items) {
      if (item.kind === "label") {
        if (this.labels.has(item.name)) throw new Error(`Duplicate label ${item.name}`);
        this.labels.set(item.name, pc);
      } else if (item.kind === "op") {
        pc += item.size;
      } else {
        pc += 1;
      }
    }
    const end = pc;

    // pass 2: emit
    const out = [];
    pc = this.origin;
    for (const item of this.items) {
      if (item.kind === "label") continue;
      if (item.kind === "byte") {
        if (item.value < 0 || item.value > 0xff) throw new Error("Byte out of range");
        out.push(item.value);
        pc += 1;
        continue;
      }
      const [opcode, size] = item.spec;
      out.push(opcode);
      if (size === 1) {
        pc += 1;
        continue;
      }
      if (size === 2) {
        const value = this.resolve(item.operand, item);
        if (item.mnemonic.startsWith("B")) {
          const delta = value - (pc + 2);
          if (delta < -128 || delta > 127) throw new Error(`Branch out of range at ${pc.toString(16)}`);
          out.push(delta & 0xff);
        } else {
          if (value < 0 || value > 0xff) throw new Error(`Immediate out of range: ${value}`);
          out.push(value);
        }
        pc += 2;
        continue;
      }
      const value = this.resolve(item.operand, item);
      out.push(value & 0xff, (value >> 8) & 0xff);
      pc += 3;
    }
    return { bytes: out, end };
  }

  resolve(operand, item) {
    if (typeof operand === "number") return operand;
    if (typeof operand === "string") {
      if (operand.startsWith("$")) return parseInt(operand.slice(1), 16);
      const addr = this.labels.get(operand);
      if (addr === undefined) throw new Error(`Undefined label ${operand}`);
      return addr;
    }
    throw new Error(`Bad operand for ${item.mnemonic}`);
  }
}

/* ------------------------------------------------------------------ */
/* CHR tiles                                                          */
/* ------------------------------------------------------------------ */

function parseArt(rows) {
  const map = {
    ".": 0,
    "0": 0,
    "1": 1,
    "2": 2,
    "3": 3,
    r: 1,
    o: 2,
    w: 3,
  };
  return rows.map((row) => [...row].map((ch) => map[ch] ?? 0));
}

function tileFromArt(rows) {
  const px = parseArt(rows);
  const bytes = [];
  for (let plane = 0; plane < 2; plane++) {
    for (let y = 0; y < 8; y++) {
      let byte = 0;
      for (let x = 0; x < 8; x++) {
        const bit = (px[y][x] >> plane) & 1;
        byte = (byte << 1) | bit;
      }
      bytes.push(byte);
    }
  }
  return bytes;
}

function solidTile(color) {
  return tileFromArt(Array.from({ length: 8 }, () => String(color).repeat(8)));
}

const ART = {
  asphalt: solidTile(1),
  dash: tileFromArt([
    "........",
    "........",
    "...33...",
    "...33...",
    "...33...",
    "...33...",
    "...33...",
    "........",
  ]),
  barrier: tileFromArt([
    "22.22.22",
    "2.22.22.",
    ".22.22.2",
    "22.22.22",
    "2.22.22.",
    ".22.22.2",
    "22.22.22",
    "2.22.22.",
  ]),
  carTL: tileFromArt([
    "....2222",
    "...21111",
    "..211111",
    "..213333",
    "..213333",
    "..211111",
    ".2111111",
    ".2111111",
  ]),
  carTR: tileFromArt([
    "2222....",
    "11112...",
    "111112..",
    "333312..",
    "333312..",
    "111112..",
    "1111112.",
    "1111112.",
  ]),
  carBL: tileFromArt([
    ".2111111",
    ".2111111",
    "..213333",
    "..213333",
    "..211111",
    "...21111",
    "....2222",
    "........",
  ]),
  carBR: tileFromArt([
    "1111112.",
    "1111112.",
    "333312..",
    "333312..",
    "111112..",
    "11112...",
    "2222....",
    "........",
  ]),
  traffic: tileFromArt([
    "..2222..",
    ".211112.",
    ".213312.",
    ".211112.",
    ".211112.",
    ".213312.",
    ".211112.",
    "..2222..",
  ]),
};

function chrBank() {
  const tiles = new Array(512).fill(null).map(() => new Array(16).fill(0));
  tiles[0] = new Array(16).fill(0);
  tiles[1] = ART.asphalt;
  tiles[2] = ART.dash;
  tiles[3] = ART.barrier;
  tiles[8] = ART.carTL;
  tiles[9] = ART.carTR;
  tiles[10] = ART.carBL;
  tiles[11] = ART.carBR;
  tiles[12] = ART.traffic;
  return tiles.flat();
}

/* ------------------------------------------------------------------ */
/* Nametable                                                          */
/* ------------------------------------------------------------------ */

function nametable() {
  const nt = new Uint8Array(1024); // 960 tiles + 64 attribute bytes
  for (let row = 0; row < 30; row++) {
    for (let col = 0; col < 32; col++) {
      let tile = 1; // asphalt
      if (col < 2 || col > 29) tile = 3; // barriers
      else if (col === 15 && row % 2 === 1) tile = 2; // centre dashes, 16px period
      nt[row * 32 + col] = tile;
    }
  }
  // attributes all zero -> background palette 0
  return Array.from(nt);
}

/* ------------------------------------------------------------------ */
/* Program                                                            */
/* ------------------------------------------------------------------ */

function buildRom(ntAddr) {
  const a = new Asm().org(0x8000);

  const VAR = {
    scrollLo: 0x10,
    scrollHi: 0x11,
    carX: 0x12,
    speed: 0x13,
    pad: 0x14,
    scrollY: 0x15,
    ppuCtrl: 0x16,
    trafficY: 0x17,
    prevStart: 0x18,
    srcLo: 0x00,
    srcHi: 0x01,
    pages: 0x04,
  };

  const PALETTE = [
    0x0f, 0x02, 0x10, 0x30, // background: black / asphalt / barrier / dash
    0x0f, 0x16, 0x27, 0x30,
    0x0f, 0x19, 0x2a, 0x30,
    0x0f, 0x0f, 0x0f, 0x0f,
    0x0f, 0x16, 0x27, 0x30, // sprite 0: red car
    0x0f, 0x19, 0x2a, 0x30, // sprite 1: green traffic
    0x0f, 0x0f, 0x0f, 0x0f,
    0x0f, 0x0f, 0x0f, 0x0f,
  ];

  a.label("reset");
  a.i("SEI").i("CLD");
  a.i("LDX_imm", 0xff).i("TXS");
  a.i("LDA_imm", 0x00).i("STA_abs", 0x2000).i("STA_abs", 0x2001);

  // wait for two vblanks
  a.label("vbl1").i("BIT_abs", 0x2002).i("BPL", "vbl1");
  a.label("vbl2").i("BIT_abs", 0x2002).i("BPL", "vbl2");

  // clear RAM $0000-$07FF
  a.i("LDA_imm", 0x00).i("LDX_imm", 0x00);
  a.label("clr");
  for (let page = 0; page < 8; page++) a.i("STA_absx", page * 0x100);
  a.i("INX").i("BNE", "clr");

  // --- palette
  a.i("LDA_imm", 0x3f).i("STA_abs", 0x2006);
  a.i("LDA_imm", 0x00).i("STA_abs", 0x2006);
  a.i("LDX_imm", 0x00);
  a.label("pal");
  a.i("LDA_absx", "palette").i("STA_abs", 0x2007);
  a.i("INX").i("CPX_imm", PALETTE.length).i("BNE", "pal");

  // --- nametable x2
  a.i("LDA_imm", 0x20).i("STA_abs", 0x2006);
  a.i("LDA_imm", 0x00).i("STA_abs", 0x2006);
  a.i("LDA_imm", ntAddr & 0xff).i("STA_zp", VAR.srcLo);
  a.i("LDA_imm", (ntAddr >> 8) & 0xff).i("STA_zp", VAR.srcHi);
  a.i("JSR_abs", "copy1024");
  a.i("LDA_imm", 0x28).i("STA_abs", 0x2006);
  a.i("LDA_imm", 0x00).i("STA_abs", 0x2006);
  a.i("LDA_imm", ntAddr & 0xff).i("STA_zp", VAR.srcLo);
  a.i("LDA_imm", (ntAddr >> 8) & 0xff).i("STA_zp", VAR.srcHi);
  a.i("JSR_abs", "copy1024");

  // --- variables
  a.i("LDA_imm", 0x78).i("STA_abs", VAR.carX); // 120
  a.i("LDA_imm", 0x02).i("STA_abs", VAR.speed);
  a.i("LDA_imm", 0x00).i("STA_abs", VAR.trafficY);
  a.i("LDA_imm", 0x00).i("STA_abs", VAR.prevStart);
  a.i("LDA_imm", 0x00).i("STA_abs", VAR.scrollLo);
  a.i("LDA_imm", 0x00).i("STA_abs", VAR.scrollHi);

  // --- APU: pulse 1 is the engine. $4015 enables the channel, $4000 sets
  // 50% duty at a constant volume (halt set), $4001 turns the sweep off, and
  // $4002/$4003 set the period. The NMI slides $4002 with the road, so the
  // drone rises and falls as the car drives: the demo has something to hear.
  a.i("LDA_imm", 0x01).i("STA_abs", 0x4015);
  a.i("LDA_imm", 0xbf).i("STA_abs", 0x4000);
  a.i("LDA_imm", 0x08).i("STA_abs", 0x4001);
  a.i("LDA_imm", 0x00).i("STA_abs", 0x4002);
  a.i("LDA_imm", 0x02).i("STA_abs", 0x4003);

  // hide OAM y for unused sprites
  a.i("LDX_imm", 0x00).i("LDA_imm", 0xf8);
  a.label("hideoam");
  a.i("STA_absx", 0x0200).i("STA_absx", 0x0210).i("STA_absx", 0x0220).i("STA_absx", 0x0230);
  a.i("INX").i("CPX_imm", 0x10).i("BNE", "hideoam");

  a.i("LDA_imm", 0x80).i("STA_abs", 0x2000);
  a.i("LDA_imm", 0x00).i("STA_abs", 0x2005).i("STA_abs", 0x2005);
  a.i("LDA_imm", 0x1e).i("STA_abs", 0x2001);

  a.label("forever");
  a.i("JMP_abs", "forever");

  // --- copy 1024 bytes from (src) to $2007
  a.label("copy1024");
  a.i("LDA_imm", 0x04).i("STA_abs", VAR.pages);
  a.label("cp_page");
  a.i("LDY_imm", 0x00);
  a.label("cp_inner");
  a.i("LDA_indy", VAR.srcLo).i("STA_abs", 0x2007);
  a.i("INY").i("BNE", "cp_inner");
  a.i("INC_abs", VAR.srcHi);
  a.i("DEC_abs", VAR.pages);
  a.i("BNE", "cp_page");
  a.i("RTS");

  // --- NMI
  a.label("nmi");
  a.i("PHA").i("TXA").i("PHA").i("TYA").i("PHA");

  // read controller 1 (A,B,Select,Start,Up,Down,Left,Right -> bit7..bit0)
  a.i("LDA_imm", 0x01).i("STA_abs", 0x4016);
  a.i("LDA_imm", 0x00).i("STA_abs", 0x4016);
  a.i("LDA_imm", 0x00).i("STA_abs", VAR.pad);
  a.i("LDX_imm", 0x08);
  a.label("padloop");
  a.i("LDA_abs", 0x4016).i("LSR_A").i("ROL_abs", VAR.pad);
  a.i("DEX").i("BNE", "padloop");

  // START toggles livery
  a.i("LDA_abs", VAR.pad).i("AND_imm", 0x10).i("BEQ", "no_start");
  a.i("LDA_abs", VAR.prevStart).i("BNE", "no_start");
  a.i("LDA_imm", 0x3f).i("STA_abs", 0x2006);
  a.i("LDA_imm", 0x11).i("STA_abs", 0x2006);
  a.i("LDA_abs", "livery_flag").i("EOR_imm", 0x01).i("STA_abs", "livery_flag");
  a.i("BNE", "livery_blue");
  a.i("LDA_imm", 0x1a).i("STA_abs", 0x2007);
  a.i("LDA_imm", 0x2a).i("STA_abs", 0x2007);
  a.i("JMP_abs", "no_start");
  a.label("livery_blue");
  a.i("LDA_imm", 0x16).i("STA_abs", 0x2007);
  a.i("LDA_imm", 0x27).i("STA_abs", 0x2007);
  a.label("no_start");
  a.i("LDA_abs", VAR.pad).i("AND_imm", 0x10).i("STA_abs", VAR.prevStart);

  // steering: bit1 = left, bit0 = right
  a.i("LDA_abs", VAR.pad).i("AND_imm", 0x02).i("BEQ", "no_left");
  a.i("LDA_abs", VAR.carX).i("CMP_imm", 0x12).i("BCC", "no_left");
  a.i("SBC_imm", 0x02).i("STA_abs", VAR.carX);
  a.label("no_left");
  a.i("LDA_abs", VAR.pad).i("AND_imm", 0x01).i("BEQ", "no_right");
  a.i("LDA_abs", VAR.carX).i("CMP_imm", 0xde).i("BCS", "no_right");
  a.i("CLC").i("ADC_imm", 0x02).i("STA_abs", VAR.carX);
  a.label("no_right");

  // scroll += speed, wrap at 480
  a.i("LDA_abs", VAR.scrollLo).i("CLC").i("ADC_abs", VAR.speed).i("STA_abs", VAR.scrollLo);
  a.i("LDA_abs", VAR.scrollHi).i("ADC_imm", 0x00).i("STA_abs", VAR.scrollHi);
  a.i("LDA_abs", VAR.scrollHi).i("CMP_imm", 0x01).i("BNE", "scroll_check_hi");
  a.i("LDA_abs", VAR.scrollLo).i("CMP_imm", 0xe0).i("BCC", "scroll_ok");
  a.label("scroll_check_hi");
  a.i("LDA_abs", VAR.scrollHi).i("CMP_imm", 0x01).i("BCC", "scroll_ok");
  a.i("LDA_abs", VAR.scrollLo).i("SEC").i("SBC_imm", 0xe0).i("STA_abs", VAR.scrollLo);
  a.i("LDA_abs", VAR.scrollHi).i("SBC_imm", 0x01).i("STA_abs", VAR.scrollHi);
  a.label("scroll_ok");

  // engine note: the low byte of the pulse period follows the road
  a.i("LDA_abs", VAR.scrollLo).i("STA_abs", 0x4002);

  // derive scroll y + nametable select
  a.i("LDA_abs", VAR.scrollHi).i("BEQ", "val_lt256");
  a.i("LDA_abs", VAR.scrollLo).i("CLC").i("ADC_imm", 0x10).i("STA_abs", VAR.scrollY);
  a.i("LDA_imm", 0x82).i("STA_abs", VAR.ppuCtrl);
  a.i("JMP_abs", "scroll_done");
  a.label("val_lt256");
  a.i("LDA_abs", VAR.scrollLo).i("CMP_imm", 0xf0).i("BCS", "val_big");
  a.i("STA_abs", VAR.scrollY);
  a.i("LDA_imm", 0x80).i("STA_abs", VAR.ppuCtrl);
  a.i("JMP_abs", "scroll_done");
  a.label("val_big");
  a.i("SBC_imm", 0xf0).i("STA_abs", VAR.scrollY);
  a.i("LDA_imm", 0x82).i("STA_abs", VAR.ppuCtrl);
  a.label("scroll_done");

  // car sprites (4 x 8x8 = 16x16), y = 176 / 184
  const carY = 176;
  a.i("LDA_imm", carY - 1).i("STA_abs", 0x0200).i("STA_abs", 0x0204);
  a.i("LDA_imm", carY + 7).i("STA_abs", 0x0208).i("STA_abs", 0x020c);
  a.i("LDA_imm", 0x08).i("STA_abs", 0x0201);
  a.i("LDA_imm", 0x09).i("STA_abs", 0x0205);
  a.i("LDA_imm", 0x0a).i("STA_abs", 0x0209);
  a.i("LDA_imm", 0x0b).i("STA_abs", 0x020d);
  a.i("LDA_imm", 0x00).i("STA_abs", 0x0202).i("STA_abs", 0x0206);
  a.i("STA_abs", 0x020a).i("STA_abs", 0x020e);
  a.i("LDA_abs", VAR.carX).i("STA_abs", 0x0203).i("STA_abs", 0x020b);
  a.i("CLC").i("ADC_imm", 0x08).i("STA_abs", 0x0207).i("STA_abs", 0x020f);

  // traffic
  a.i("LDA_abs", VAR.trafficY).i("CLC").i("ADC_imm", 0x02).i("STA_abs", VAR.trafficY);
  a.i("CMP_imm", 0xac).i("BCC", "traffic_ok");
  a.i("LDA_imm", 0x00).i("STA_abs", VAR.trafficY);
  a.label("traffic_ok");
  a.i("LDA_abs", VAR.trafficY).i("STA_abs", 0x0210);
  a.i("LDA_imm", 0x0c).i("STA_abs", 0x0211);
  a.i("LDA_imm", 0x01).i("STA_abs", 0x0212);
  a.i("LDA_imm", 0x3c).i("STA_abs", 0x0213);
  a.i("LDA_abs", VAR.trafficY).i("CLC").i("ADC_imm", 0x70).i("CMP_imm", 0xf0).i("BCC", "t2_ok");
  a.i("SBC_imm", 0xac);
  a.label("t2_ok");
  a.i("STA_abs", 0x0214);
  a.i("LDA_imm", 0x0c).i("STA_abs", 0x0215);
  a.i("LDA_imm", 0x01).i("STA_abs", 0x0216);
  a.i("LDA_imm", 0xa4).i("STA_abs", 0x0217);

  // push OAM + scroll
  a.i("LDA_imm", 0x00).i("STA_abs", 0x2003);
  a.i("LDA_imm", 0x02).i("STA_abs", 0x4014);
  a.i("LDA_abs", VAR.ppuCtrl).i("STA_abs", 0x2000);
  a.i("LDA_imm", 0x1e).i("STA_abs", 0x2001);
  a.i("LDA_imm", 0x00).i("STA_abs", 0x2005);
  a.i("LDA_abs", VAR.scrollY).i("STA_abs", 0x2005);

  a.i("PLA").i("TAY").i("PLA").i("TAX").i("PLA").i("RTI");

  // livery flag (1 = blue)
  a.label("livery_flag");
  a.bytes(0x01);

  // tables
  a.label("palette");
  a.data(PALETTE);

  const { bytes: code } = a.assemble();
  const labels = a.labels;

  // nametable data lives immediately after the code
  const nt = nametable();
  const ntOffset = code.length;

  // 32 KiB PRG
  const prg = new Uint8Array(0x8000);
  prg.fill(0xff);
  prg.set(code, 0);
  prg.set(nt, ntOffset);

  // vectors
  const vectors = new Uint8Array(6);
  const nmiAddr = labels.get("nmi");
  const resetAddr = labels.get("reset");
  vectors[0] = nmiAddr & 0xff;
  vectors[1] = nmiAddr >> 8;
  vectors[2] = resetAddr & 0xff;
  vectors[3] = resetAddr >> 8;
  vectors[4] = nmiAddr & 0xff;
  vectors[5] = nmiAddr >> 8;
  prg.set(vectors, 0x7ffa);

  // iNES header
  const header = new Uint8Array(16);
  header.set([0x4e, 0x45, 0x53, 0x1a], 0); // "NES\x1a"
  header[4] = 2; // 32 KiB PRG
  header[5] = 1; // 8 KiB CHR
  header[6] = 0x00; // horizontal mirroring (vertical scrolling), mapper low nibble
  header[7] = 0x00; // NES 2.0 flag clear, mapper high nibble
  header[8] = 0; // PRG RAM pages
  header[9] = 0;

  const chr = Uint8Array.from(chrBank());
  const rom = new Uint8Array(16 + 0x8000 + 0x2000);
  rom.set(header, 0);
  rom.set(prg, 16);
  rom.set(chr, 16 + 0x8000);
  return { rom, codeSize: code.length, ntOffset, labels };
}

const out = path.join(__dirname, "..", "public", "roms");
fs.mkdirSync(out, { recursive: true });
// pass 1 probes the code size so the nametable address (which the boot code
// loads as two immediates) can be resolved before the real assembly
const probe = buildRom(0);
const { rom, codeSize, ntOffset } = buildRom(0x8000 + probe.codeSize);
if (ntOffset !== probe.codeSize) throw new Error("unstable code size between passes");
fs.writeFileSync(path.join(out, "parked-proto.nes"), rom);
console.log(
  `parked-proto.nes written: ${rom.length} bytes (code ${codeSize} B, nametable @ +0x${ntOffset.toString(16)})`,
);
