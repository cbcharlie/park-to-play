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
- **Installable and packageable** — a web app manifest with an offline shell, plus `npm run package` for an MGU Store release package (`parktoplay_console_web@<version>.tgz`), its `mgu-store.json` metadata and icon.
- **Head-unit app** — [`oap/`](oap/) is a real OAP service that installs through the Store's repo-tree layout, paints the console itself through `mgu-render` ([screenshot](artifacts/oap-wrapper.png)) and **plays a cartridge on the car**: the NES core is ported there, with the iDrive controller driving it and every frame uploaded as a pixmap.
- **A library you drive from the controller** — on the car the launcher is a real browser: tilt or turn the knob to scroll the cartridges, hold the controller to open an on-screen keyboard, and search filters the list as it is typed ([screenshot](artifacts/oap-search.png)). A press starts the picked cartridge.
- **Sound on the car** — the APU's samples are streamed as 44.1 kHz stereo PCM to the unit's audio output: `aplay`, GStreamer or PulseAudio when one is installed, a raw PCM FIFO for a native bridge, or nothing. The screen says `SOUND` or `NO SOUND` rather than pretending, and the bundled demo cartridge has an engine note so a fresh install has something to hear.
- **Safety and storage settings** — interlock state, controller mapping, volume, scanlines, cartridge storage locations.

## Quick start

Requires **Node 22.18+** — the app itself only needs 20.19, but the test tools import TypeScript directly and rely on Node's built-in type stripping. Node 24 is used here.

```bash
npm install
npm run dev      # http://localhost:3000 (bound to 0.0.0.0)
npm run build    # type-check + production build into dist/
npm test         # emulator, USB scanner and ZIP importer smoke tests
npm run package  # build + dist/store/ (MGU Store package, metadata, icon)
npm run oap:build    # head-unit app: validate + dist/store/*.tgz and catalog.json
npm run oap:test     # head-unit app: fake renderer, draw-op and protocol test
npm run oap:preview  # head-unit app: rasterise its screen to artifacts/oap-wrapper.png
npm run icons    # regenerate the PNG app icons from the P mark
```

CI runs `npm ci`, the build, the tests and the packaging step on every push — see [`.github/workflows/ci.yml`](.github/workflows/ci.yml). A pushed `v*` tag publishes the package as a preview release through [`.github/workflows/release.yml`](.github/workflows/release.yml).

## Hosting the build

`npm run build` emits a static, single-page `dist/` — no server code, no API, no environment variables. Any HTTPS host works:

```bash
npm ci
npm run build
npx serve dist        # or nginx, S3 + CloudFront, GitHub Pages, Cloudflare Pages
```

All state (cartridges, save states, settings) lives in the browser, so there is nothing to provision. Two browser requirements: a **secure context** (HTTPS or localhost) for the folder picker, gamepad and motion APIs, and **Chromium** for `showDirectoryPicker` — other browsers fall back to the folder input or drag and drop.

The build is also **installable as an app**: [`public/manifest.webmanifest`](public/manifest.webmanifest) declares a standalone, landscape window, and [`public/sw.js`](public/sw.js) (registered only in production) caches the shell so the console still opens with a weak connection. In Chrome or Edge, use the install button in the address bar.

This is still a hosted web application. Running it on a production iDrive 7 head unit needs a native OAP build against BMW's `oap-sdk` — see [Packaging for the MGU Store](#packaging-for-the-mgu-store) and [Scope and honesty](#scope-and-honesty).

## Packaging for the MGU Store

`npm run package` builds the browser app and writes its download into `dist/store/`:

- **`parktoplay_console_web-<version>.tgz`** — the browser build, a flat tar+gzip with `package.json` at the archive root, `"mguHmi": ["ID7"]`, and the files that manifest names. The archive is deterministic — sorted members, owner 0:0, mode 0644, a fixed mtime and a gzip header with no name, no time and the Unix OS byte — so the same source always produces the same bytes and the same SHA-256. `LICENSE`, `NOTICE` and `licenses/` travel inside it, as Apache-2.0 section 4 requires. It is deliberately **not** named `<id>@<version>.tgz`: that is MGU Store's name for an installable OAP package, and this is not one.
- **`mgu-store.json`** — the optional release asset that gives the app its title, description and icon.
- **`parktoplay_console_web.png`** — that icon, under the Store's 128 KiB limit.

The car install is a different artifact. `npm run oap:build` writes `dist/store/parktoplay_console@<version>.tgz` — the source package, with `mgu-app.json` at its root and the licence texts in the staged tree — and `dist/store/catalog.json`, the Store catalog that points at it. Pushing a `v*` tag publishes both through [`.github/workflows/release.yml`](.github/workflows/release.yml): a `catalog` release with `catalog.json` and the source package, and the version release with the browser download. Nothing is uploaded by hand and every asset comes from the tagged commit.

To install on the car, add this repository as a source and pick **Releases** (the Store reads the `catalog` release and lists `parktoplay_console`), or the tag/branch (**Tags** or **main**) for the Store's repo-tree layout. The head unit builds the app from source against its own donor `oap-sdk`; nothing BMW ships is in this repository.

### What this does and does not do

MGU Store is a real community project (GPL-3.0, by Robert Nispeanu and IterioDev) that installs **OAP apps** under `/var/opt/<id>/` on an iDrive 7 or iDrive 8 head unit. Those apps are JavaScript services linked against BMW's `oap-sdk` and drawn by the Store's own renderer (`mgu-render`); there is no browser engine in the car.

The browser package is a download for a browser host, not an installable car app. `mguRuntime: "browser"` is metadata this repository writes; the Store does not implement a browser runtime, and the unit's App Package verifier rejects a package with no `oapAppSettings` before anything is installed (`App manifest is invalid: maxDiskUsage: undefined, cpuLimit: undefined, ...`). That is why the head-unit app is installed from source — the catalog or the repo tree — not from the browser asset.

If you only want the browser app, `npm run build` plus any HTTPS host is all you need — PWA install is the working path today. To get something a car can actually start, use the OAP wrapper below.

## The head-unit app (OAP wrapper)

[`oap/`](oap/) is the Park To Play app a car can start: a small CommonJS service built on the OAP lifecycle, installed by MGU Store, drawing its screen through the Store's `mgu-render` socket instead of building RHMI widgets.

![The wrapper's launcher screen](artifacts/oap-wrapper.png)

- **Repo-tree layout.** `mgu-repo.json` at the repository root points the Store at `oap/`, whose `mgu-app.json` names its modules, the staged tree (`oap/tree/`) and the SDK. Add the repository as a source and pick the tag or branch — no release asset is involved. `npm run oap:build` validates the same manifests and, if you want a file to carry on a USB stick, writes `dist/store/parktoplay_console@<version>.tgz`.
- **Drawing.** `oap/src/render.js` speaks `mgu-render/1` directly: length-prefixed messages over `/run/mgu-render/render.sock`, a native HELLO, then frame buffers of draw ops. `oap/src/screen.js` composes the launcher — top bar, hero, cartridge rows, footer — and `oap/src/font.js` carries a self-authored 5×7 glyph atlas, because the protocol draws text from atlases and ships none.
- **Lifecycle.** `oap/src/app.js` extends `OnlineApp`, registers the tile's entry point on `initialized`, connects the renderer, fits the 1440×540 design into whatever app area the daemon reports, and draws on every TICK at 30 fps — 60 while a game runs. It waits for READY before sending anything, re-sends everything after a reconnect, keeps the 3-second silence rule from hiding the app, and falls back to a stand-in when `oap-sdk` is absent (`oap/src/online_app_fallback.js`), so the code runs on a desktop for review.
- **It plays.** `oap/src/nes.js` is jsnes itself, vendored as one CommonJS file for the car's Node 8 (`npm run oap:vendor`); a frame becomes an INDEX8 pixmap (`X_PIXMAP` + `X_PALETTE`) with only the changed rows sent as `X_PIXELS`, and `oap/src/pad.js` turns the iDrive controller — tilt, press, knob, touch — into NES buttons. `oap/src/roms.js` finds `.nes` files in `PARKTOPLAY_ROMS`, the staged `roms/` folder or the USB stick, and `tree/roms/parked-proto.nes` ships, so a fresh install has something to play. `oap/src/audio.js` turns the APU's samples into 44.1 kHz stereo PCM and hands them to the unit's audio output — `aplay`, `gst-launch-1.0` or `paplay` when one is installed, `PARKTOPLAY_AUDIO=pcm:/path` for a FIFO a native bridge reads, or `off`; with no output the game is silent and the screen says `NO SOUND`.
- **The library.** `oap/src/library.js` holds the rows, the filter and the keyboard: tilt or the knob moves the pick, a long press opens the search grid, a press types the focused key (`DEL`, `CLEAR` and `DONE` are in the grid), and every word of the query has to appear in a cartridge's title or path. `oap/src/screen.js` draws the rows, the picked cartridge's size, mapper and file, and the keyboard the same events drive.
- **Parked interlock.** The screen is only ever painted in front while the car's HMI shows the app, and BMW already gates that on the gear; `setParked(false)` is the hook a vehicle-bus source drives once one exists.

**Installing it on the car.** Add `cbcharlie/park-to-play` as a source and pick **Releases** (the Store reads the `catalog` release and lists the head-unit app), or the branch or a tag — that is the Store's *repo-tree* layout. Either way the head unit links the modules against the oap-sdk of its own donor app. The browser download on the version release is not an installable app; see [Packaging for the MGU Store](#packaging-for-the-mgu-store). Step by step in [`oap/README.md`](oap/README.md#installing-it-on-a-car).

The ID7 page in `oap/tree/rhmiData/uiDescriptions/ID7/` is no longer a placeholder: it is generated from `oap/kit/app.json` (one `canvas` state, `MAIN`) with [idrive7-apps](https://github.com/cauliflowermossgrape/idrive7-apps)'s builder, which emits only widget templates BMW's own apps use on this firmware, and `ROOT_STATE` points at that state — so the tile has something to open. What the screen does now: the controller browses and searches the cartridges and plays the picked one. What is **not** verified: those page templates were validated by that project's author on iDrive units, not on this one, and no head unit, `oap-sdk` or `mgu-render` daemon was available here — so the wrapper is verified against a fake socket and the kit emulator, not against a car. Sound is written to the unit's audio output but has never been heard on one; [`oap/README.md`](oap/README.md) explains what that depends on and lists what remains.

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
oap/                      the head-unit app (OAP), installed through mgu-repo.json
  mgu-app.json            source-package manifest: id, version, modules, sdk
  src/app.js              OnlineApp lifecycle, entry point, 30 fps draw loop
  src/render.js           mgu-render/1 client and the draw-op builder
  src/screen.js           the launcher screen, in draw ops
  src/font.js             5x7 glyph atlas for the renderer's text op
  src/library.js          the cartridge list, the filter and the search keyboard
  src/audio.js            the APU's samples as PCM for the unit's audio output
  src/theme.js, src/sdk.js  palette, metrics and the SDK/fallback switch
  tree/                   what the Store stages: package.json, rhmiData/
  tools/build.mjs         manifest checks + source package
  tools/preview.mjs       offline rasteriser for artifacts/oap-wrapper.png
mgu-repo.json             repo-tree manifest the Store reads
src/
  App.tsx                 app shell, library state, USB/ZIP import pipeline
  make-icons.mjs          renders the PNG app icons with no image tooling
  pack.mjs                writes the MGU Store release package and metadata
  smoke-rom.mjs           headless emulator test
  smoke-usb.mjs           folder scanner test
  smoke-zip.mjs           ZIP importer test
  smoke-oap.mjs           OAP wrapper test against a fake renderer
  tgz.mjs                 deterministic tar+gzip writer shared by both packagers
.github/workflows/ci.yml  install, build, test and package on every push
artifacts/                screenshots used by this README
licenses/                 verbatim third-party licence texts
LICENSE, NOTICE           Apache-2.0 terms and third-party attributions
```

## The original demo cartridge

`public/roms/parked-proto.nes` is **not** a Nintendo ROM. It is an original homebrew written for this project: a top-down lane runner with vertical scrolling, sprites, a palette toggle and an engine note from the APU whose pitch follows the road. `tools/make-demo-rom.mjs` contains a small two-pass 6502 assembler, a CHR tile generator and a nametable builder, and produces the 40 KB NROM image (694 bytes of code). Regenerate it with:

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
| [scheduler](https://www.npmjs.com/package/scheduler) | 0.28.0 | **MIT** | Meta Platforms, Inc. and affiliates | React DOM's task scheduler, bundled in the browser build |
| [fflate](https://github.com/101arrowz/fflate) | 0.8.3 | **MIT** | Arjun Barrett | ZIP archive inflation |
| [Vite](https://vite.dev) | 7.3.8 | **MIT** | VoidZero Inc. and Vite contributors | Dev server and production bundling |
| [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react) | 5.2.0 | **MIT** | Vite contributors | React fast refresh / JSX transform |
| [TypeScript](https://www.typescriptlang.org) | 5.9.3 | **Apache-2.0** | Microsoft Corporation | Type checking |
| [@types/react](https://github.com/DefinitelyTyped/DefinitelyTyped), [@types/react-dom](https://github.com/DefinitelyTyped/DefinitelyTyped) | 19.3.x | **MIT** | DefinitelyTyped contributors | Type definitions |

Build-time transitive dependencies (for example `esbuild`, `rollup`, `postcss`) are pinned in `package-lock.json`; their licence texts are included in their respective package directories.

The Apache-2.0 components are used under the terms of the Apache License, Version 2.0; their licence texts and copyright notices are retained in `node_modules/jsnes/LICENSE` and `node_modules/typescript/LICENSE.txt`. No separate `NOTICE` file was distributed with those packages at install time. MIT components are used under the MIT Licence, with their copyright notices retained in the respective package directories.

Both distributed packages carry `LICENSE`, `NOTICE` and `licenses/` beside the app: `tools/pack.mjs` adds them to the browser archive, and `oap/tree/` holds the copies the Store stages on the unit (refreshed with `npm run licences:sync`; `npm run oap:build` fails if they are stale).

**Everything else is original to this project**: the UI, layout and CSS artwork, the icon set, the demo cartridge and its assembler, the folder/archive import pipeline, the emulator host (framing, canvas output, audio sink, save-slot storage), the head unit's library, search keyboard and PCM output, and the interlock logic.

### Assets

No third-party fonts, images, sound effects or ROMs are bundled. The interface uses the operating system's system font stack, and all artwork is CSS/SVG drawn in this repository.

## Scope and honesty

- The **browser build is not a head-unit app**: a car has no browser engine, so that package lists and installs in the Store without launching.
- The **head-unit app is [`oap/`](oap/)** — a real OAP service that draws real `mgu-render` frames, browses cartridges and plays their sound. It is verified against a fake renderer only: no car, no `oap-sdk` (not on npm) and no `mgu-render` daemon were available, and no audio output has been heard on a head unit — the PCM is written to whatever player or FIFO the unit has, and the screen says so when that is nothing.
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
