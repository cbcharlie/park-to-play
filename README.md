# Park To Play

An in-car arcade and app store for the BMW iDrive 7 head unit — built as a browser application.

**Park To Play** is the product, **MGU Store** is its storefront, **Pocket Drive** is the console app, and **Parked Proto** is the bundled demo cartridge.

It is a **working prototype**, not a head-unit binary: the store front, cartridge library, NES emulator, Bluetooth gamepad support, save states and the parked-only interlock are all functional, but the vehicle signals are simulated in the UI. See [Scope and honesty](#scope-and-honesty).

![Park To Play storefront](artifacts/store.png)

![Player](artifacts/player.png)

## Features

- **MGU Store storefront** — featured app hero, installed apps, vehicle apps, parked-safety card, iDrive-style chrome (status bar, nav rail, vehicle bus strip).
- **Cartridge library** — import from a USB folder, from files, or by dropping a folder; ZIP archives are expanded; duplicates are de-duplicated by ROM hash.
- **NES emulation** — [jsnes](https://github.com/bfirsh/jsnes) 2.1 core (cycle-stepped 6502 + PPU + APU) rendering 256×240 at 60.0988 Hz, integer-scaled, with optional scanlines and Web Audio output.
- **Controllers** — Gamepad API (Bluetooth pads), keyboard, and an on-screen pad for touch screens.
- **Save states** — four manual slots per cartridge, an **autosave** taken on pause/exit/backgrounding, and a **Continue** button on the storefront that reopens the last game where it stopped.
- **First-run guide** — a one-page welcome sheet covering cartridges, controllers, the interlock and autosave, reopenable any time with `?` or from Settings ([screenshot](artifacts/welcome.png)).
- **Honest failure messages** — an unsupported mapper is flagged in the library and named in the player, instead of a blank screen.
- **Parked-only gameplay** — frames are refused unless the transmission reads **P**; shifting out of Park pauses instantly, mutes audio and covers the screen.
- **Responsive shell** — two-column player on wide, short head-unit screens; on-screen pad on touch devices; visible focus rings and reduced-motion support.
- **Installable and packageable** — a web app manifest with an offline shell, plus `npm run package` for a store manifest with per-asset checksums.
- **Safety and storage settings** — interlock state, controller mapping, volume, scanlines, cartridge storage locations.

## Quick start

Requires **Node 22.18+** — the app itself only needs 20.19, but the test tools import TypeScript directly and rely on Node's built-in type stripping. Node 24 is used here.

```bash
npm install
npm run dev      # http://localhost:3000 (bound to 0.0.0.0)
npm run build    # type-check + production build into dist/
npm test         # emulator, USB scanner and ZIP importer smoke tests
npm run package  # build + dist/mgu-package.json + dist/park-to-play-<version>.zip
npm run icons    # regenerate the PNG app icons from the P mark
```

CI runs `npm ci`, the build, the tests and the packaging step on every push — see [`.github/workflows/ci.yml`](.github/workflows/ci.yml).

## Hosting the build

`npm run build` emits a static, single-page `dist/` — no server code, no API, no environment variables. Any HTTPS host works:

```bash
npm ci
npm run build
npx serve dist        # or nginx, S3 + CloudFront, GitHub Pages, Cloudflare Pages
```

All state (cartridges, save states, settings) lives in the browser, so there is nothing to provision. Two browser requirements: a **secure context** (HTTPS or localhost) for the folder picker, gamepad and motion APIs, and **Chromium** for `showDirectoryPicker` — other browsers fall back to the folder input or drag and drop.

The build is also **installable as an app**: [`public/manifest.webmanifest`](public/manifest.webmanifest) declares a standalone, landscape window, and [`public/sw.js`](public/sw.js) (registered only in production) caches the shell so the console still opens with a weak connection. In Chrome or Edge, use the install button in the address bar.

This is still a hosted web application. Installing it onto a production iDrive 7 head unit needs an OEM-signed app package and vehicle-bus access, which no third party can obtain today — see [Scope and honesty](#scope-and-honesty) and [Packaging for a store](#packaging-for-a-store).

## Packaging for a store

`npm run package` builds the app and writes two artefacts into `dist/`:

- **`mgu-package.json`** — app id (`com.parktoplay.console`), version from `package.json`, entry point, display constraints (fullscreen, landscape, 960×480 minimum), requested permissions (`storage`, `gamepad`, `files.read`, `vehicle.gear`), and a SHA-256 plus byte count for every asset.
- **`park-to-play-<version>.zip`** — the same bundle with the manifest inside, ready to upload.

**The `mgu-app/1` schema is this project's proposal, not an existing standard.** There is no public third-party MGU store and no app SDK for iDrive 7, so nothing here can be installed onto a production head unit. The manifest is the metadata contract such a store would need — identity, version, permissions, checksums — and is deliberately small enough to map onto whatever schema an internal store actually uses.

## Adding cartridges

Open **Library** and choose one of:

1. **Add USB folder** — pick the folder on the mounted USB drive (Chromium folder picker). The folder is scanned recursively for `.nes` files and `.zip` archives; the handle is remembered for later **Rescan** passes.
2. **Import files** — select `.nes` / `.zip` files.
3. **Drag and drop** — a folder, `.nes` files, or archives.

Expected layout on the drive:

```
USB drive
└── NES
    ├── Contra (USA).nes
    ├── Homebrew/
    │   └── my-game.nes
    └── packs/
        └── collection.zip     ← every .nes inside is imported
```

Limits and behaviour:

| Item | Limit / behaviour |
| --- | --- |
| Folder depth | 4 levels |
| Files per scan | 400 |
| Single ROM | 8 MB (a `.nes` file is normally well under 1 MB) |
| Archive | 64 MB compressed, 96 MB expanded |
| Archive formats | ZIP (stored/deflate) only — no 7z, RAR, or nested zips |
| Archives | `__MACOSX/`, dot-files, non-`.nes` entries and empty files are skipped; corrupt or encrypted archives are reported and skipped |
| Removal | Removing a ROM from the drive does **not** delete its cached copy; remove it in the library |

## Where cartridges live

The drive is the **source**; the head unit keeps a **cache** so games start instantly and keep working with the drive unplugged.

- Database: IndexedDB `mgu-store` (version 2 — the key predates the rename and is kept so existing libraries keep working)
  - `cartridges` — ROM bytes plus title, mapper, PRG/CHR sizes, origin path, play time
  - `save-states` — four slots per cartridge (JSON save states)
  - `sources` — the remembered USB folder handle and last scan metadata
- Settings: `localStorage` key `mgu-store:settings` (same legacy prefix)

A browser cannot enumerate a mount path, so the folder picker is the stand-in for the production path. On a real MGU the media manager mounts the drive and the app would read `/media/usb0/NES` directly.

## Controls

| Action | Gamepad | Keyboard | Touch |
| --- | --- | --- | --- |
| Steer | D-pad or left stick | Arrows / WASD | On-screen d-pad |
| NES A | A (bottom) | X or K | A |
| NES B | B (right) | Z or J | B |
| Start | Start | Enter | START |
| Select | Back / Select | Right Shift or Backspace | SELECT |
| Pause | — | Escape | Pause button |

On-screen controls appear on touch devices and narrow layouts.

## The parked-only interlock

Gameplay is gated at the engine, not the UI:

- `NesHost` only advances frames when enabled; when it is disabled it clears pad input, stops stepping and deactivates audio.
- The status is `gear === "P" && !motion`, where motion comes from `DeviceMotionEvent` where available.
- Leaving Park raises a full-screen lock over the emulator, mutes the chime, and pauses the console; resuming needs Park again plus a deliberate Resume press.

In a production vehicle these signals come from the gear selector and wheel-speed sensors over the vehicle bus (CAN/K-CAN), sampled with a watchdog. The bottom "vehicle bus" strip in this prototype is explicitly labelled **simulated**. This is a product prototype, not a safety-certified system.

## Compatibility

The emulator core supports mapper families **0, 1, 2, 3, 4, 5, 7, 9, 11, 34, 38, 66, 71, 79, 94, 118, 119, 140, 180, 240, 241** (NROM, MMC1, UxROM, CNROM, MMC3, MMC5, AxROM and others). That covers most of the licensed NES library, but **no emulator runs every ROM perfectly**, and this project does not claim to. Compatibility depends on the cartridge's mapper and on the core's accuracy; test your own collection. Cartridges outside the list are marked **Unsupported** in the library and the player explains which mapper it could not run rather than showing a blank screen.

Other constraints worth knowing:

- Folder picker support is Chromium-only; Safari/Firefox fall back to a folder input or drag and drop.
- ZIP decompression runs on the main thread during import (bounded by the caps above). Moving it to a Web Worker is the obvious next step.
- Audio uses `ScriptProcessorNode`, which is deprecated (it still works). An `AudioWorklet` sink is the planned replacement.
- No ROMs are bundled. The only cartridge shipped is an original demo (below).

## Project layout

```
src/
  App.tsx                 app shell, library state, USB/ZIP import pipeline
  components/             chrome, store, library, player, settings, dialogs
  data/store.ts           store catalogue (fictional apps)
  lib/emulator.ts         jsnes host: framing, canvas blit, audio, save states
  lib/usb.ts              folder picking, recursive scan, drag & drop
  lib/zip.ts              archive expansion, worker + main-thread fallback
  lib/zipFilter.ts        shared archive limits used by both paths
  lib/zip.worker.ts       off-thread inflation
  lib/roms.ts             iNES header parsing, IndexedDB storage, mapper table
  lib/recents.ts          last-played cartridge and guide dismissal
  lib/usePad.ts           keyboard + gamepad + touch input merging
  lib/useVehicle.ts       gear/motion state and the parked interlock
  styles.css              design system, layout and accessibility rules
public/roms/              bundled original demo cartridge
public/manifest.webmanifest, public/sw.js, public/icons/   installable app shell
tools/
  make-demo-rom.mjs       builds the demo cartridge from 6502 source
  make-icons.mjs          renders the PNG app icons with no image tooling
  pack.mjs                writes mgu-package.json and the store zip
  smoke-rom.mjs           headless emulator test
  smoke-usb.mjs           folder scanner test
  smoke-zip.mjs           ZIP importer test
.github/workflows/ci.yml  install, build, test and package on every push
artifacts/                screenshots used by this README
licenses/                 verbatim third-party licence texts
LICENSE, NOTICE           Apache-2.0 terms and third-party attributions
```

## The original demo cartridge

`public/roms/parked-proto.nes` is **not** a Nintendo ROM. It is an original homebrew written for this project: a top-down lane runner with vertical scrolling, sprites and a palette toggle. `tools/make-demo-rom.mjs` contains a small two-pass 6502 assembler, a CHR tile generator and a nametable builder, and produces the 40 KB NROM image (663 bytes of code). Regenerate it with:

```bash
npm run rom
```

It exists so the emulator can be demonstrated and tested without shipping copyrighted material.

## Credits and third-party licences

This project builds on the following open-source work. All of it is used unmodified, and each package ships its own licence text under `node_modules/<package>/`.

| Component | Version | Licence | Copyright | Used for |
| --- | --- | --- | --- | --- |
| [jsnes](https://github.com/bfirsh/jsnes) | 2.1.0 | **Apache-2.0** | Ben Firshman and contributors | NES core: 6502 CPU, PPU, APU, mappers, save states |
| [React](https://react.dev) / [React DOM](https://react.dev) | 19.3.1 | **MIT** | Meta Platforms, Inc. and affiliates | User interface |
| [fflate](https://github.com/101arrowz/fflate) | 0.8.3 | **MIT** | Arjun Barrett | ZIP archive inflation |
| [Vite](https://vite.dev) | 7.3.8 | **MIT** | VoidZero Inc. and Vite contributors | Dev server and production bundling |
| [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react) | 5.2.0 | **MIT** | Vite contributors | React fast refresh / JSX transform |
| [TypeScript](https://www.typescriptlang.org) | 5.9.3 | **Apache-2.0** | Microsoft Corporation | Type checking |
| [@types/react](https://github.com/DefinitelyTyped/DefinitelyTyped), [@types/react-dom](https://github.com/DefinitelyTyped/DefinitelyTyped) | 19.3.x | **MIT** | DefinitelyTyped contributors | Type definitions |

Build-time transitive dependencies (for example `scheduler`, `esbuild`, `rollup`, `postcss`) are pinned in `package-lock.json`; their licence texts are included in their respective package directories.

The Apache-2.0 components are used under the terms of the Apache License, Version 2.0; their licence texts and copyright notices are retained in `node_modules/jsnes/LICENSE` and `node_modules/typescript/LICENSE.txt`. No separate `NOTICE` file was distributed with those packages at install time. MIT components are used under the MIT Licence, with their copyright notices retained in the respective package directories.

**Everything else is original to this project**: the UI, layout and CSS artwork, the icon set, the demo cartridge and its assembler, the folder/archive import pipeline, the emulator host (framing, canvas output, audio sink, save-slot storage), and the interlock logic.

### Assets

No third-party fonts, images, sound effects or ROMs are bundled. The interface uses the operating system's system font stack, and all artwork is CSS/SVG drawn in this repository.

## Scope and honesty

- This is a **browser prototype of the product surface**, not an installable iDrive 7 (MGU) application. BMW does not publish a third-party app SDK for the head unit; a real integration requires OEM signing and vehicle-bus access.
- **"100% ROM compatibility" is not achievable** by any NES emulator. Check the mapper list above and test your own cartridges.
- The parked-only behaviour is demonstrated against simulated vehicle signals. A shipping implementation must read the real gear and wheel-speed signals and be validated against the vehicle's own safety requirements.
- Use ROM files you are legally entitled to. This repository contains none.

## Trademarks

BMW, iDrive, MGU and associated marks are trademarks of BMW AG. Nintendo Entertainment System, NES and related marks are trademarks of Nintendo. This project is an independent prototype, is not affiliated with, endorsed by or sponsored by BMW AG or Nintendo, and ships no Nintendo software or assets.

## Licence

**Apache License, Version 2.0** — see [LICENSE](LICENSE) and [NOTICE](NOTICE). Copyright 2026 Park To Play contributors.

That covers the source code, the demo cartridge and its generator, the CSS/SVG artwork and the icon set. Third-party components keep their own licences (jsnes is Apache-2.0; fflate, React and React DOM are MIT), reproduced in [`licenses/`](licenses) and summarised in the credits above.

Two things the licence does and does not do:

- **It requires attribution to travel.** Section 4 obliges anyone redistributing this software — source or binary, modified or not — to keep these notices and to reproduce the contents of `NOTICE`, which the licence explicitly allows to appear in an "about" or credits screen. Forking is allowed; erasing the credit is not.
- **It grants no trademark rights** (section 6). Forks may not call themselves *Park To Play*, which keeps the name attached to this project.

It is a permissive licence: closed-source and commercial forks are permitted, as long as the notices above are preserved. If you would rather force derivative works to stay open, MPL-2.0 or AGPL-3.0 would be the alternative — switching later needs the agreement of every contributor, so decide before you accept outside patches.

Trademark, ROM and vehicle-safety caveats are covered in [Trademarks](#trademarks) and [Scope and honesty](#scope-and-honesty); the licence grants no rights to BMW or Nintendo material.
