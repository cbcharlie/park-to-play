'use strict';

/*
 * Park To Play for the head unit: an OAP app that owns the screen through
 * mgu-render instead of HMI widgets.
 *
 * The module is the app's entry point (the head unit links it to
 * `javascript/app.js`). It follows the lifecycle the Store's own app uses:
 * extend `OnlineApp`, do the work on `initialized`, answer with
 * `this.initialized()` once ready, and stop on `shutdown`.
 */

const { OnlineApp, logging } = require('./sdk.js');
const { Renderer, Ops, MODE_LAYER } = require('./render.js');
const font = require('./font.js');
const screen = require('./screen.js');
const theme = require('./theme.js');

const APP_ID = 'parktoplay_console';
const ENTRY_POINT = '2d9f4c81-6b3a-4e57-8c1d-9a0b5f7e2c64';
const FPS = 30;

const logger = logging.getSDKLogger();

class ParkToPlay extends OnlineApp {
  constructor() {
    super();
    this._atlas = font.buildAtlas();
    this._renderer = null;
    this._area = null;
    this._visible = false;
    this._parked = true;
    this._controller = 'NO CONTROLLER';
    this._fps = 0;
    this._frames = 0;
    this._fpsWindowStart = Date.now();
    /* The demo cartridge ships with the browser build; on the car the drive
     * is scanned by the updater's mount, which is not wired up yet. */
    this._cartridges = [
      { title: 'PARKED PROTO', meta: 'NROM · 40 KB · DEMO' }
    ];
    this._shutdownPromise = null;

    this.on('initialized', () => {
      this._onInitialized().catch((error) => {
        logger.error(`startup failed: ${error && error.message}`);
      });
    });
    this.on('shutdown', (reason) => this._onShutdown(reason));
    this.on('entryPointExecute', () => this._show(true));
    this.on('changeVisibility', (data) => {
      if (data && data.visible === false) this._show(false);
    });
  }

  /* ---------------------------------------------------------------- */
  /* Lifecycle (oap-sdk)                                               */
  /* ---------------------------------------------------------------- */

  _onInitialized() {
    const pkg = this._packageJson || this.packageJson;
    const version = (pkg && pkg.version) || '0.1.0';
    logger.info(`parktoplay_console v${version} starting`);

    return Promise.resolve()
      .then(() => this._registerEntryPoint())
      .catch((error) => logger.warn(`entry point: ${error && error.message}`))
      .then(() => this._connectRenderer())
      .then(() => this.initialized());
  }

  /** The app manager hands the tile to the app at start; a tap runs it. */
  _registerEntryPoint() {
    if (!this.rhmiApplication || typeof this.getEntryPoints !== 'function') {
      logger.info('no RhmiApplication for this start reason; rendering only');
      return Promise.resolve();
    }
    const entry = this.getEntryPoints()[0];
    if (!entry) {
      logger.info('no entry point handed over by the manager');
      return Promise.resolve();
    }
    return Promise.resolve(entry.init())
      .then(() => this._setEntryState())
      .then(() => entry.setAvailability && entry.setAvailability('ENABLED'))
      .then(() => logger.info(`entry point ${ENTRY_POINT} ENABLED`));
  }

  _setEntryState() {
    if (!this.rhmiApplication || typeof this.rhmiApplication.mapEntryState !== 'function') {
      return Promise.resolve();
    }
    return Promise.resolve()
      .then(() => this.rhmiApplication.mapEntryState(ENTRY_POINT, 0))
      .catch((error) => logger.warn(`mapEntryState: ${error && error.message}`));
  }

  _onShutdown(reason) {
    if (this._shutdownPromise) return this._shutdownPromise;
    logger.info(`shutting down (${reason})`);
    if (this._renderer) this._renderer.close();
    this._shutdownPromise = Promise.resolve().then(() => {
      /* Stays resident while the manager restarts it, so exit is best effort. */
      if (typeof process.exit === 'function') process.exit(0);
    });
    return this._shutdownPromise;
  }

  /* ---------------------------------------------------------------- */
  /* Rendering (mgu-render)                                            */
  /* ---------------------------------------------------------------- */

  _connectRenderer() {
    this._renderer = new Renderer({
      appId: APP_ID,
      log: (message) => logger.info(message)
    });

    this._renderer.on('ready', (info) => this._onRendererReady(info));
    this._renderer.on('tick', () => this._draw());
    this._renderer.on('closed', () => this._show(false));
    this._renderer.on('disconnect', () => {
      logger.warn('renderer went away');
      this._show(false);
    });
    this._renderer.on('unavailable', (error) => {
      /* Without a renderer the app still runs; a fuller build would fall
       * back to its RHMI widgets here. */
      logger.warn(`no renderer: ${error && error.message}`);
    });
    this._renderer.on('rendererror', (text) => logger.warn(`renderer: ${text}`));

    this._renderer.connect();
    return Promise.resolve();
  }

  _onRendererReady(info) {
    this._area = info.area;
    logger.info(
      `renderer ${info.dialect} · area ${info.area.w}x${info.area.h} · ` +
        `pixmaps ${info.caps.pixmaps ? 'yes' : 'no'}`
    );
    if (info.dialect === 'native' && info.modes.layer) {
      this._renderer.mode(MODE_LAYER);
    }
    this._renderer.place(info.area.x, info.area.y, info.area.w, info.area.h, 1, 0, 0);
    this._renderer.atlas(screen.ATLAS_ID, this._atlas.width, this._atlas.height, this._atlas.alpha);
    this._renderer.fps(FPS);
    this._show(true);
  }

  _show(on) {
    this._visible = Boolean(on);
    if (!this._renderer || !this._renderer.connected) return;
    this._renderer.show(this._visible);
    if (this._visible) this._draw();
  }

  _size() {
    const area = this._area || { w: theme.SCREEN.width, h: theme.SCREEN.height };
    return area;
  }

  _draw() {
    if (!this._renderer || !this._renderer.connected || !this._visible) return;
    const area = this._size();
    const ops = new Ops();
    screen.draw(ops, {
      width: area.w,
      height: area.h,
      atlas: this._atlas,
      parked: this._parked,
      cartridges: this._cartridges,
      controller: this._controller,
      fps: this._fps
    });
    this._renderer.frame(ops);
    this._countFrame();
  }

  _countFrame() {
    this._frames += 1;
    const elapsed = Date.now() - this._fpsWindowStart;
    if (elapsed >= 1000) {
      this._fps = (this._frames * 1000) / elapsed;
      this._frames = 0;
      this._fpsWindowStart = Date.now();
    }
  }

  /* ---------------------------------------------------------------- */
  /* State the vehicle would drive                                     */
  /* ---------------------------------------------------------------- */

  /**
   * The parked interlock. Until the gear signal is read over SOME/IP, the
   * app trusts the HMI: it is only ever shown in front while the car's HMI
   * shows it, which BMW already gates on the gear. `setParked(false)` is the
   * hook a vehicle-bus source drives once it exists.
   */
  setParked(parked) {
    this._parked = Boolean(parked);
    if (this._visible) this._draw();
    return this;
  }

  setController(name) {
    this._controller = name || 'NO CONTROLLER';
    if (this._visible) this._draw();
    return this;
  }

  setCartridges(list) {
    this._cartridges = Array.isArray(list) ? list : [];
    if (this._visible) this._draw();
    return this;
  }
}

const app = new ParkToPlay();
if (typeof app.start === 'function') {
  app.start().catch((error) => logger.error(`start: ${error && error.message}`));
}

module.exports = { ParkToPlay, APP_ID, ENTRY_POINT };
