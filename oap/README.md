# Park To Play — head-unit app (OAP)

This folder is the app an iDrive 7 head unit can actually start. It is not the
browser build: a car has no browser engine. It is a Node service in the OAP
shape MGU Store installs, and it paints its own screen through the Store's
`mgu-render` socket instead of describing RHMI widgets.

![The launcher screen](../artifacts/oap-wrapper.png)

## Layout

```
mgu-app.json                 source-package manifest (schema 1): id, version,
                             modules, tree, sdk
src/app.js                   OnlineApp lifecycle, tile entry point, draw loop
src/render.js                mgu-render/1 client + draw-op builder
src/screen.js                the launcher, expressed as draw ops
src/font.js                  5x7 glyph atlas (the protocol ships none)
src/theme.js                 palette and 1440x540 metrics
src/sdk.js                   oap-sdk (or the desktop stand-in)
src/online_app_fallback.js   the stand-in used when oap-sdk is absent
tree/                        what the Store stages under /var/opt/<id>/
  package.json               name, version, main, mguHmi, window settings
  rhmiData/application.json  app + entry point uuids, ID7 UI description
  rhmiData/uiDescriptions/ID7/  placeholder page and UI description
kit/app.json                 the same app as the idrive7-apps kit reads it
kit/main.js                  the emulator's entry point: boots src/app.js
                             and shows its screen
tools/build.mjs              manifest checks, then the source package
tools/kit.mjs                stages kit/ + src/ as apps/<id>/ in a kit checkout
tools/preview.mjs            offline rasteriser for the screenshot above
```

## Installing it on a car

1. In MGU Store: **Settings → Add source**, enter `cbcharlie/park-to-play`,
   choose **Repo tree**.
2. The Store reads [`mgu-repo.json`](../mgu-repo.json) at the repository root,
   stages `oap/` under `/var/opt/parktoplay_console/`, links the modules named in
   `mgu-app.json` into `javascript/app.js` and registers the app.

`npm run oap:build` checks the same manifests the linker reads — ids and
versions agree across `mgu-app.json`, `tree/package.json` and
`tree/rhmiData/application.json`; every module exists; every `require` is a
local file, a listed SDK name or a Node builtin — and then writes
`dist/store/parktoplay_console@<version>.src.tgz` for a USB stick or a catalog.

## How it draws

`src/render.js` speaks `mgu-render/1` over `/run/mgu-render/render.sock`:
length-prefixed messages, a native HELLO carrying the app id, then `X_MODE`,
`PLACE`, `ATLAS`, `SHOW` and a `FRAME` of draw ops for every TICK the daemon
sends. Text uses the atlas built in `src/font.js`, because op 11 needs one and
nothing supplies it.

The design is laid out for 1440×540; whatever area the renderer reports is
fitted and centred with PLACE's `scale`, `ox` and `oy`, so a smaller app area
or an embed box letterboxes instead of cropping.

`npm run oap:test` imports the app itself and drives it against a fake daemon:
the daemon answers HELLO with X_READY **then** READY (the order mgu-render
uses), sends TICKs, reports X_STATE, then drops the socket. The test fails if
the HELLO does not ask for `proto=mgu-render/1`, if anything is sent before
READY, if PLACE does not fit and centre the design, if SHOW/frames arrive
before the tile is opened, if frames draw no panels or text, if the keepalive
stops, or if a dropped socket is not rebuilt with PLACE and frames again.

## Running it in the emulator

[idrive7-apps](https://github.com/cauliflowermossgrape/idrive7-apps) (MIT) has
the community's app kit and an emulator: a browser page that draws through the
car's own GPU draw engine (`kit/renderd/src/gfx.c` as WebAssembly) and stands
in for the head unit with `kit/tools/hu-stub.js`. Its renderer daemon speaks
the same `mgu-render/1` the app writes, so the wrapper runs there unmodified:

```sh
git clone --depth 1 https://github.com/cauliflowermossgrape/idrive7-apps.git
node oap/tools/kit.mjs ../idrive7-apps      # writes apps/parktoplay_console/
cd ../idrive7-apps
node kit/tools/extract_sdk.js <your unit's x_call app.js>   # emu's build wants an oap-sdk
node kit/tools/emu.js parktoplay_console    # http://localhost:8077
```

What `kit/` adds is only the shell: an `app.json` with one `canvas` screen
(no chrome, as Doom's game screen) and a `main.js` that boots `src/app.js` and
calls `setVisible(true)`, which is what a tap on the tile does on the car.
`npm run oap:kit` copies it with the modules of `src/`, flat, because the kit's
`build.py` installs `main.js` as `javascript/app.js` and packs subfolders.

Two things in `src/` exist for that emulator and are right for the car too:
`render.js` accepts the socket name the emulator passes
(`MGU_RENDERD_SOCKET`) as well as `MGU_RENDER_SOCKET`, and a renderer that
reports no foreground gate (the emulator's) is taken as in front once shown,
so nothing waits for an `X_STATE` that will never come.

The app's `renderer` setting is `software` there so the kit's own renderer
client stays off the socket: Park To Play is the only client, exactly as on
the car, where it writes to the Store's `mgu-render`.

## What is fixed for the car

Found by checking the code against `docs/PUBLISHING.md` and
`native/mgu-render/PROTOCOL.md`, and fixed here:

- **The module list was incomplete.** The linker resolves an app module as
  `./<file name>` and refuses anything it cannot resolve, so `src/sdk.js` and
  `src/online_app_fallback.js` missing from `mgu-app.json` would have failed the
  install on the car. `npm run oap:build` now checks require names against the
  module list, which is what would have caught it.
- **The handshake was early.** mgu-render answers X_READY first and READY
  second; the app now sends X_MODE, PLACE, ATLAS, FPS and SHOW only after
  READY, and sends them again after a reconnect.
- **No reconnect.** A renderer restart left the app dark. It now retries every
  3 s, starting again from the first socket path.
- **No SOME/IP manifest.** The tile is registered through
  `RemoteHmiApplication` and `EntryPointManager`; `tree/manifest.json` declares
  them and `oapAppSettings.someipManifest` points at it. `permissions.json` and
  `npm-shrinkwrap.json` travel with it, as in the Store's own app.
- **No strings or icon for the tile.** `variantGroups/Common/texts/en_GB.json`
  now carries `SID_PARKTOPLAY_TITLE` and the images folder the entry point's
  icon, so the tile has a label and a picture.
- **Entry point mapped to state `0`.** `mapEntryState` takes the tile's uuid and
  a state name; it now uses the uuid from `application.json` and the state
  `ST_ParkToPlay_Main`.
- **Letterboxing, keepalive, short messages.** The design is fitted to the
  reported area; a visible app sends GRAB once every 1.5 s without a tick, so
  the 3 s silence rule cannot hide it; malformed payloads are logged instead of
  throwing, and an uncaught exception is logged before the process dies.
- **Node 8.** The car parses these modules with Node 8.16; `npm run oap:build`
  now parses every module with `--target=node8` and fails on anything newer.

## What still blocks a first test

- **No hardware verification.** There is no head unit, no `oap-sdk` (it is not
  on npm) and no `mgu-render` daemon in this project's environment. The client
  was tested against the fake socket in `tools/smoke-oap.mjs`, not against a
  car.
- **The HMI description is a placeholder, and this is the real blocker.** BMW
  does not publish the widget schema, so
  `tree/rhmiData/uiDescriptions/ID7/application.xml` and `uiDescription.json`
  exist only so the ID7 UI description resolves — and they define no state
  called `ST_ParkToPlay_Main`, so `mapEntryState` will be refused and the tile
  will open nothing. The Store's own app ships 50 KB of generated XML and a
  120 KB UI description for the same job; they cannot be written blind. Generate
  a page from a head unit (the Store's `tools/gen_rhmi.js` does this for its own
  app) and set `ROOT_STATE` in `src/app.js` to the state it defines.
- **The screen is not interactive.** No input events are read; Continue, Add a
  cartridge and the cartridge rows are drawn, not wired.
- **No NES core in the head-unit app.** The NES core is in the browser build. Porting it means
  a frame path that fills a pixmap instead of a canvas and an audio sink for
  the OAP runtime.
- **The parked interlock is inherited, not read.** The app is only painted in
  front while the car's HMI shows it, and BMW gates that on the gear.
  `setParked(false)` is the hook a vehicle-bus source drives once one exists.

## Licence

Apache-2.0, copyright 2026 Park To Play contributors — see
[`../LICENSE`](../LICENSE) and [`../NOTICE`](../NOTICE). `mgu-render`'s
protocol and MGU Store's publishing format were read as published
documentation; no GPL code from MGU Store is included.
