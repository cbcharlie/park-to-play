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
/* The HMI state the tile opens: the one state of the page in
 * `tree/rhmiData/uiDescriptions/ID7/`, generated from `oap/kit/app.json`
 * (oap/README.md, "The HMI page"). `npm run oap:build` fails if it is not
 * there. */
const ROOT_STATE = 'MAIN';
const FPS = 30;
/* An app shown that says nothing for 3 s is taken for hung and hidden. */
const KEEPALIVE_MS = 1500;

const logger = logging.getSDKLogger();

class ParkToPlay extends OnlineApp {
  constructor() {
    super();
    this._atlas = font.buildAtlas();
    this._renderer = null;
    this._area = null;
    this._visible = false;
    this._inFront = false;
    this._parked = true;
    this._controller = 'NO CONTROLLER';
    this._fps = 0;
    this._frames = 0;
    this._fpsWindowStart = Date.now();
    this._lastFrameAt = 0;
    this._keepalive = null;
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

    /* Connect first: a tap can arrive while the tile is being registered. */
    this._connectRenderer();
    return Promise.resolve()
      .then(() => this._registerEntryPoint())
      .catch((error) => logger.warn(`entry point: ${error && error.message}`))
      .then(() => this.initialized());
  }

  /** The app manager inserts the tile from application.json and hands it over
   * at start; a tap runs its state, which is what shows the screen. */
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
    const description = this._entryDescription(entry);
    const uuid = description && description.uuid;
    if (!uuid) {
      logger.warn('the entry point handed over has no uuid; not mapping a state');
      return Promise.resolve();
    }
    return Promise.resolve(entry.init())
      .then(() => this.rhmiApplication.mapEntryState(uuid, ROOT_STATE))
      .then(() => entry.setAvailability && entry.setAvailability('ENABLED'))
      .then(() => logger.info(`entry point ${APP_ID} ENABLED (opens ${ROOT_STATE})`));
  }

  /** The tile's own description: its uuid is the state key `mapEntryState` wants. */
  _entryDescription(entry) {
    const app = this.appDescription && this.appDescription.application;
    const described = (app && app.entryPoints) || [];
    const ours = described.filter((d) => d && d.name === APP_ID)[0] || described[0];
    if (ours) return ours;
    return typeof entry.getDescription === 'function' ? entry.getDescription() : null;
  }

  _onShutdown(reason) {
    if (this._shutdownPromise) return this._shutdownPromise;
    logger.info(`shutting down (${reason})`);
    clearInterval(this._keepalive);
    if (this._renderer) this._renderer.close();
    this._shutdownPromise = Promise.resolve().then(() => {
      /* The manager restarts the app next time; the Store's own app exits too. */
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
    this._renderer.on('state', (state) => this._onState(state));
    this._renderer.on('disconnect', () => logger.warn('renderer went away; reconnecting'));
    this._renderer.on('unavailable', (error) => {
      /* Without a renderer the app still runs; a fuller build would fall
       * back to its RHMI widgets here. */
      logger.warn(`no renderer: ${error && error.message}`);
    });
    this._renderer.on('rendererror', (text) => logger.warn(`renderer: ${text}`));

    this._renderer.connect();

    /* While shown, say something at least once a second even if no tick came
     * (an identical frame can hold the tick back). */
    clearInterval(this._keepalive);
    this._keepalive = setInterval(() => {
      const idle = Date.now() - this._lastFrameAt;
      if (this._renderer && this._renderer.connected && this._visible && idle > KEEPALIVE_MS) {
        this._renderer.alive();
      }
    }, KEEPALIVE_MS);
    if (this._keepalive.unref) this._keepalive.unref();

    return Promise.resolve();
  }

  /**
   * Runs after every READY, so it also re-sends everything after a reconnect:
   * the renderer keeps no state for an app whose connection dropped.
   */
  _onRendererReady(info) {
    this._area = info.area;
    /* A renderer without a foreground gate (the idrive7-apps emulator, an
     * older daemon) never sends X_STATE: shown is then in front, and waiting
     * for a state that will not come would leave the screen dark. */
    if (!info.caps.frontGate) this._inFront = true;
    const placement = theme.fit(info.area);
    logger.info(
      `renderer ${info.dialect} · area ${info.area.w}x${info.area.h} · ` +
        `scale ${placement.scale.toFixed(3)} · pixmaps ${info.caps.pixmaps ? 'yes' : 'no'}`
    );
    if (info.dialect === 'native' && info.modes.layer) {
      this._renderer.mode(MODE_LAYER);
    }
    this._renderer.place(
      placement.x, placement.y, placement.w, placement.h,
      placement.scale, placement.ox, placement.oy
    );
    this._renderer.atlas(screen.ATLAS_ID, this._atlas.width, this._atlas.height, this._atlas.alpha);
    this._renderer.fps(FPS);
    this._renderer.show(this._visible);
    if (this._visible) this._draw();
  }

  /** `front` is the HMI showing this app's screen; nothing is drawn off it. */
  _onState(state) {
    const was = this._inFront;
    this._inFront = Boolean(state.front || state.onScreen);
    if (this._inFront && !was) this._draw();
  }

  _show(on) {
    this._visible = Boolean(on);
    if (!this._renderer || !this._renderer.connected) return;
    this._renderer.show(this._visible);
    if (this._visible) this._draw();
  }

  _draw() {
    if (!this._renderer || !this._renderer.connected || !this._visible || !this._inFront) return;
    const ops = new Ops();
    /* Always the design size: PLACE scales and centres it on the real area. */
    screen.draw(ops, {
      width: theme.SCREEN.width,
      height: theme.SCREEN.height,
      atlas: this._atlas,
      parked: this._parked,
      cartridges: this._cartridges,
      controller: this._controller,
      fps: this._fps
    });
    this._renderer.frame(ops);
    this._lastFrameAt = Date.now();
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
  /**
   * Shows or hides the screen without an HMI event: the emulator's kit shell
   * (`kit/main.js`) opens the app itself, and the tests drive it this way.
   */
  setVisible(on) {
    this._show(on);
    return this;
  }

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

/* A rendering bug must not take the process down silently: log it, and let
 * the app manager restart the app if it becomes fatal. */
if (typeof process.on === 'function') {
  process.on('uncaughtException', (error) => {
    logger.error(`uncaught: ${error && error.stack ? error.stack : error}`);
  });
}

const app = new ParkToPlay();
if (typeof app.start === 'function') {
  app.start().catch((error) => logger.error(`start: ${error && error.message}`));
}

module.exports = { ParkToPlay, APP_ID, ROOT_STATE, app };
