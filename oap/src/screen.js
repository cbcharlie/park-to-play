'use strict';

/*
 * The wrapper's screen: a Park To Play launcher on the head-unit display,
 * drawn with mgu-render draw ops (no HMI widgets, so the same code works
 * with any renderer that speaks the protocol).
 *
 * `draw(ops, state)` writes one frame. `state` carries the screen size, the
 * font atlas, the cartridges and the parked flag; nothing here touches the
 * network, the clock or the SDK, so it can be tested on its own.
 */

const font = require('./font.js');
const theme = require('./theme.js');

const ATLAS_ID = 1;

/** Lays `text` out as glyph quads, left to right, at `scale`. */
function drawText(ops, atlas, text, x, y, scale, colour) {
  const value = font.normalise(text);
  const cells = [];
  let cursor = x;
  for (let i = 0; i < value.length; i += 1) {
    const glyph = atlas.glyphs[value[i]];
    if (glyph && value[i] !== ' ') {
      cells.push({
        x: cursor,
        y,
        w: font.GLYPH_W * scale,
        h: font.GLYPH_H * scale,
        u0: glyph.u0,
        v0: glyph.v0,
        u1: glyph.u1,
        v1: glyph.v1
      });
    }
    cursor += font.CELL_W * scale;
  }
  if (cells.length) ops.glyphs(ATLAS_ID, colour, cells);
  return cursor;
}

function drawTextCentred(ops, atlas, text, centreX, y, scale, colour) {
  const width = font.measure(text, scale);
  return drawText(ops, atlas, text, centreX - (width / 2), y, scale, colour);
}

function drawLabel(ops, atlas, text, x, y, colour) {
  return drawText(ops, atlas, text, x, y, 1, colour);
}

/** A pill: rounded background with centred text, sized to the text. */
function drawPill(ops, atlas, text, rightX, y, scale, background, foreground) {
  const pad = 10 * scale;
  const textWidth = font.measure(text, scale);
  const height = (font.GLYPH_H * scale) + (8 * scale);
  const width = textWidth + (pad * 2);
  const x = rightX - width;
  ops.rrect(x, y, width, height, height / 2, background);
  drawText(ops, atlas, text, x + pad, y + (4 * scale), scale, foreground);
  return { x, width, height };
}

function drawCartridgeRow(ops, atlas, cartridge, x, y, width, height, available) {
  const c = theme.colour;
  ops.card(x, y, width, height, 14, [
    { at: 0, colour: c.panelSoft },
    { at: 1, colour: c.panel }
  ]);
  ops.rrect(x + 14, y + 14, 44, height - 28, 10, c.accentSoft);
  drawTextCentred(
    ops,
    atlas,
    cartridge.title.slice(0, 1),
    x + 36,
    y + (height / 2) - (font.GLYPH_H * 2),
    4,
    c.accent
  );
  drawText(ops, atlas, cartridge.title, x + 74, y + 18, 2, c.text);
  drawLabel(ops, atlas, cartridge.meta, x + 74, y + 40, c.textDim);
  drawPill(
    ops,
    atlas,
    available ? 'READY' : 'LOCKED',
    x + width - 16,
    y + 18,
    1,
    available ? c.parkSoft : c.accentSoft,
    available ? c.park : c.textDim
  );
}

/**
 * One frame.
 *
 * state: { width, height, atlas, parked, cartridges: [{ title, meta }],
 *          controller: string, fps: number, now: number }
 */
function draw(ops, state) {
  const c = theme.colour;
  const width = state.width || theme.SCREEN.width;
  const height = state.height || theme.SCREEN.height;
  const atlas = state.atlas;
  const parked = state.parked !== false;
  const cartridges = state.cartridges || [];
  const pad = theme.PAD;

  ops.clear(c.bg);

  /* Top bar: identity on the left, the vehicle state on the right. */
  ops.rect(0, 0, width, theme.TOP_BAR, c.panel);
  ops.rect(0, theme.TOP_BAR - 1, width, 1, c.line);
  ops.rrect(pad, 16, 24, 24, 8, c.accent);
  drawText(ops, atlas, 'P', pad + 6, 20, 2, c.white);
  drawText(ops, atlas, 'PARK TO PLAY', pad + 40, 20, 2, c.text);
  drawLabel(ops, atlas, 'MGU STORE · IDRIVE 7', pad + 40, 40, c.textDim);

  drawPill(ops, atlas, state.controller || 'NO CONTROLLER', width - pad - 150, 15, 1, c.panelSoft, c.textDim);
  drawPill(ops, atlas, parked ? 'PARKED' : 'IN GEAR', width - pad, 15, 1, parked ? c.parkSoft : c.accentSoft, parked ? c.park : c.warn);

  /* Hero: the console app. */
  const heroX = pad;
  const heroY = theme.TOP_BAR + 20;
  const heroW = Math.round((width - (pad * 3)) * 0.56);
  const heroH = height - theme.TOP_BAR - theme.FOOTER - 60;

  ops.card(heroX, heroY, heroW, heroH, 20, [
    { at: 0, colour: c.panelSoft },
    { at: 1, colour: c.panel }
  ]);
  drawLabel(ops, atlas, 'FEATURED · GAMES', heroX + 28, heroY + 24, c.accent);
  drawText(ops, atlas, 'POCKET DRIVE', heroX + 26, heroY + 48, 6, c.text);
  drawText(ops, atlas, 'THE NES, IN YOUR CENTRE CONSOLE.', heroX + 28, heroY + 106, 2, c.textDim);
  drawText(ops, atlas, 'USB CARTRIDGES · ZIP ARCHIVES · BLUETOOTH PADS', heroX + 28, heroY + 132, 1, c.textDim);
  drawText(ops, atlas, 'FOUR SAVE SLOTS · AUTOSAVE · PARKED-ONLY PLAY', heroX + 28, heroY + 148, 1, c.textDim);

  /* Primary action. */
  const buttonY = heroY + heroH - 86;
  const continueLabel = cartridges.length ? `CONTINUE · ${cartridges[0].title}` : 'OPEN THE LIBRARY';
  const buttonW = font.measure(continueLabel, 2) + 64;
  ops.rrect(heroX + 28, buttonY, buttonW, 52, 14, parked ? c.accent : c.panelSoft);
  drawText(ops, atlas, continueLabel, heroX + 44, buttonY + 17, 2, parked ? c.white : c.textDim);

  const secondaryLabel = 'ADD A CARTRIDGE';
  const secondaryX = heroX + 28 + buttonW + 16;
  ops.rstroke(secondaryX, buttonY, font.measure(secondaryLabel, 2) + 56, 52, 14, 1.5, c.line);
  drawText(ops, atlas, secondaryLabel, secondaryX + 28, buttonY + 17, 2, c.text);

  drawLabel(
    ops,
    atlas,
    parked ? 'PARKED · PUSH THE CONTROLLER TO PLAY' : 'SHIFT TO P TO PLAY',
    heroX + 28,
    buttonY + 66,
    parked ? c.park : c.warn
  );

  /* Right column: what is on the drive. */
  const listX = heroX + heroW + pad;
  const listW = width - listX - pad;
  drawText(ops, atlas, 'ON THIS DRIVE', listX, heroY + 4, 2, c.text);
  drawLabel(ops, atlas, `${cartridges.length} CARTRIDGE${cartridges.length === 1 ? '' : 'S'}`, listX, heroY + 26, c.textDim);

  const rows = cartridges.slice(0, 3);
  const rowH = 74;
  if (!rows.length) {
    ops.card(listX, heroY + 44, listW, rowH, 14, [
      { at: 0, colour: c.panelSoft },
      { at: 1, colour: c.panel }
    ]);
    drawText(ops, atlas, 'NO CARTRIDGES YET', listX + 24, heroY + 62, 2, c.textDim);
    drawLabel(ops, atlas, 'PLUG IN THE USB DRIVE, THEN RESCAN', listX + 24, heroY + 88, c.textDim);
  } else {
    rows.forEach((cartridge, index) => {
      drawCartridgeRow(ops, atlas, cartridge, listX, heroY + 44 + (index * (rowH + 12)), listW, rowH, parked);
    });
  }

  /* Footer: the vehicle bus, as the browser build shows it. */
  const footerY = height - theme.FOOTER;
  ops.rect(0, footerY, width, theme.FOOTER, c.panel);
  ops.rect(0, footerY, width, 1, c.line);
  drawLabel(ops, atlas, 'VEHICLE BUS · SIMULATED', pad, footerY + 16, c.textDim);
  drawPill(ops, atlas, 'P', pad + 176, footerY + 8, 1, c.parkSoft, c.park);
  drawLabel(ops, atlas, parked ? 'PARK - GAMEPLAY ENABLED' : 'INTERLOCK ENGAGED', pad + 220, footerY + 16, parked ? c.park : c.warn);
  drawPill(
    ops,
    atlas,
    `${Math.round(state.fps || 0)} FPS`,
    width - pad,
    footerY + 8,
    1,
    c.panelSoft,
    c.textDim
  );

  return ops;
}

/*
 * The game: the NES picture in the middle of the screen, integer-scaled so a
 * 256x240 frame has square pixels and no blur, with the title and the pad's
 * held buttons around it. `state` carries `imageId`, the pixmap the app has
 * uploaded, and the buttons it is holding.
 */
function drawGame(ops, state) {
  const c = theme.colour;
  const width = state.width || theme.SCREEN.width;
  const height = state.height || theme.SCREEN.height;
  const atlas = state.atlas;
  const scale = Math.max(1, Math.floor(Math.min((width - 64) / 256, (height - theme.TOP_BAR - theme.FOOTER - 24) / 240)));
  const w = 256 * scale;
  const h = 240 * scale;
  const x = Math.round((width - w) / 2);
  const y = theme.TOP_BAR + Math.round((height - theme.TOP_BAR - theme.FOOTER - h) / 2);

  ops.clear(c.bg);
  ops.rrect(x - 10, y - 10, w + 20, h + 20, 14, c.panel);
  ops.image(x, y, w, h, 0, state.imageId || 1);

  ops.rect(0, 0, width, theme.TOP_BAR, c.panel);
  ops.rect(0, theme.TOP_BAR - 1, width, 1, c.line);
  ops.rrect(theme.PAD, 16, 24, 24, 8, c.accent);
  drawText(ops, atlas, 'P', theme.PAD + 6, 20, 2, c.white);
  drawText(ops, atlas, String(state.title || 'CARTRIDGE'), theme.PAD + 40, 20, 2, c.text);
  drawPill(ops, atlas, `${Math.round(state.fps || 0)} FPS`, width - theme.PAD, 15, 1, c.panelSoft, c.textDim);

  const footerY = height - theme.FOOTER;
  ops.rect(0, footerY, width, theme.FOOTER, c.panel);
  ops.rect(0, footerY, width, 1, c.line);
  drawLabel(ops, atlas, 'TILT: D-PAD · PUSH: A · TILT+PUSH: B · HOLD: START · KNOB: SELECT', theme.PAD, footerY + 16, c.textDim);
  drawPill(
    ops,
    atlas,
    state.buttons && state.buttons.length ? state.buttons.join(' ') : 'READY',
    width - theme.PAD,
    footerY + 8,
    1,
    c.panelSoft,
    c.textDim
  );

  return ops;
}

module.exports = { draw, drawGame, drawText, drawTextCentred, drawLabel, drawPill, ATLAS_ID };
