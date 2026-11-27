'use strict';

/*
 * Where the cartridges are on the car.
 *
 * The browser build gets its library from a USB folder picker; a head unit
 * has no picker and no DOM, so this looks in the places a drive can be: the
 * app's own `roms/` folder (the demo cartridge ships there), the folder a
 * service can point at with `PARKTOPLAY_ROMS`, then the usual mount points.
 * One level deep, `.nes` files only, and each file's header is checked before
 * it is offered — a wrong file must not stop the app from starting.
 *
 * No ZIP: inflating one needs a library, and fflate is in the browser bundle,
 * not in this app (oap/README.md). A zipped cartridge has to be unpacked
 * first.
 */

const fs = require('fs');
const path = require('path');

const MAX_BYTES = 8 * 1024 * 1024;
const HEADER = [0x4e, 0x45, 0x53, 0x1a];

/** The package root: `javascript/` on the car, `oap/src/` here. */
function root() {
  return path.resolve(__dirname, '..');
}

function isCartridge(file) {
  try {
    const stat = fs.statSync(file);
    if (!stat.isFile() || stat.size < 16 || stat.size > MAX_BYTES) return false;
    const fd = fs.openSync(file, 'r');
    const head = Buffer.alloc(4);
    fs.readSync(fd, head, 0, 4, 0);
    fs.closeSync(fd);
    return head[0] === HEADER[0] && head[1] === HEADER[1] && head[2] === HEADER[2] && head[3] === HEADER[3];
  } catch (error) {
    return false;
  }
}

function title(file) {
  return path
    .basename(file)
    .replace(/\.nes$/i, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .toUpperCase()
    .slice(0, 26);
}

/** The folders a cartridge can be in, most specific first. */
function folders() {
  const list = [];
  if (process.env.PARKTOPLAY_ROMS) list.push(process.env.PARKTOPLAY_ROMS);
  list.push(path.join(root(), 'roms'));
  /* The updater's media manager mounts a stick under /media; a service can
   * also point PARKTOPLAY_ROMS at wherever it ended up. */
  ['/media/usb0/NES', '/media/usb0/nes', '/media/usb0', '/media/usb1/NES', '/mnt/usb/NES', '/run/media/usb0/NES'].forEach(
    (dir) => list.push(dir)
  );
  return list;
}

/**
 * Every cartridge worth offering, `{ title, file, size }`, sorted by title.
 * A folder that cannot be read is skipped silently: on a car most of them
 * do not exist.
 */
function scan(log) {
  const logWarn = log || function () {};
  const found = [];
  const seen = {};
  const dirs = folders();
  for (let d = 0; d < dirs.length; d += 1) {
    const dir = dirs[d];
    let names;
    try {
      names = fs.readdirSync(dir);
    } catch (error) {
      continue;
    }
    names.sort();
    for (let i = 0; i < names.length; i += 1) {
      const name = names[i];
      if (!/\.nes$/i.test(name)) continue;
      const file = path.join(dir, name);
      if (!isCartridge(file)) {
        logWarn(`skipped ${file}: not an iNES cartridge`);
        continue;
      }
      if (seen[file]) continue;
      seen[file] = true;
      found.push({ title: title(file), file: file, size: fs.statSync(file).size });
    }
  }
  found.sort((a, b) => (a.title < b.title ? -1 : a.title > b.title ? 1 : 0));
  return found;
}

/** The cartridge's bytes. */
function read(file) {
  const stat = fs.statSync(file);
  if (stat.size > MAX_BYTES) throw new Error(`${path.basename(file)} is over 8 MB`);
  return fs.readFileSync(file);
}

module.exports = { scan, read, isCartridge, folders, MAX_BYTES };
