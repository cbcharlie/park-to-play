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
tools/build.mjs              manifest checks, then the source package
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

`npm run oap:test` runs the client against a fake socket that answers HELLO,
sends a TICK back and decodes the frame: it fails if the HELLO does not ask for
`proto=mgu-render/1`, if PLACE or ATLAS are malformed, or if the frame draws no
panels or no text.

## What is not done

- **No hardware verification.** There is no head unit, no `oap-sdk` (it is not
  on npm) and no `mgu-render` daemon in this project's environment. The client
  was tested against the fake socket in `tools/smoke-oap.mjs`, not against a
  car.
- **The HMI description is a placeholder.** BMW does not publish the widget
  schema, so `tree/rhmiData/uiDescriptions/ID7/application.xml` and
  `uiDescription.json` exist only so the ID7 UI description resolves. The app
  paints itself, but the tile may not appear until those files are generated
  from a real head unit.
- **The screen is not interactive.** No input events are read; Continue, Add a
  cartridge and the cartridge rows are drawn, not wired.
- **No emulator yet.** The NES core is in the browser build. Porting it means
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
