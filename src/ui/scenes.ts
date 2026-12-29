/**
 * The pictures IGOOSE shows, each a pure function of cell position and time.
 *
 * The device pictures are pixel-art sprites after the official IQOS product
 * renders (see deviceSprites.ts); the guide pictures are schematic pixel
 * drawings that explain a setting. Both are painted as square pixels by
 * ui/dots.ts. The mascot is IGOOSE's own goose.
 */
import { type DeviceComponents, type DeviceModel, componentsFor } from '../protocol/model';
import { DEVICE_SPRITES, SPRITE_COLUMNS, SPRITE_ROWS } from './deviceSprites';
import type { Scene } from './dots';

type Box = readonly [left: number, top: number, right: number, bottom: number];

const TAU = Math.PI * 2;

/** Brightness of every sprite character. A space is always empty. */
const LEVELS: Readonly<Record<string, number>> = {
  '.': 0.38,
  ':': 0.45,
  '-': 0.55,
  '=': 0.66,
  '+': 0.8,
  '*': 0.9,
  '#': 1,
};

function inBox(x: number, y: number, [left, top, right, bottom]: Box): boolean {
  return x >= left && x <= right && y >= top && y <= bottom;
}

/** Inside `box` with its corners cut back by `cut` cells. */
function inRounded(x: number, y: number, box: Box, cut = 1): boolean {
  if (!inBox(x, y, box)) return false;
  const [left, top, right, bottom] = box;
  return Math.min(x - left, right - x) + Math.min(y - top, bottom - y) >= cut;
}

function shrink([left, top, right, bottom]: Box, by = 1): Box {
  return [left + by, top + by, right - by, bottom - by];
}

/** On the one-cell rim of a rounded box. */
function onRim(x: number, y: number, box: Box, cut = 1): boolean {
  return inRounded(x, y, box, cut) && !inRounded(x, y, shrink(box), cut);
}

/** A value swinging between 0 and 1 once every `period` seconds. */
function swing(time: number, period: number, offset = 0): number {
  return 0.5 + 0.5 * Math.sin((time / period + offset) * TAU);
}

/** Where `time` is within a loop of `period` seconds, 0 to 1. */
function loop(time: number, period: number): number {
  return (((time % period) + period) % period) / period;
}

function clamp(value: number): number {
  return value < 0 ? 0 : value > 1 ? 1 : value;
}

/** Alternates between two cell offsets, for something that is buzzing. */
function jitter(time: number): number {
  return Math.floor(time * 11) % 2;
}

// ── The mascot ──────────────────────────────────────────────────────────────

export const GOOSE_COLUMNS = 24;
export const GOOSE_ROWS = 20;
/** The mascot canvas leaves room on the right for the easter egg's smoke. */
export const GOOSE_STAGE_COLUMNS = 36;

/** IGOOSE's goose, 24 by 20 cells, bobbing and blinking on its own. */
export const GOOSE_SPRITE: readonly string[] = [
  '                        ',
  '                  #     ',
  '                ## ##   ',
  '                #*.*#**=',
  '                #***#== ',
  '                #**#    ',
  '                #**#    ',
  '                #**#    ',
  '                #**#    ',
  '        ######  #**#    ',
  '  ## ###******##***#    ',
  '   ##*************#     ',
  '  #**========*****#     ',
  '   #--------******#     ',
  '    ##======****##      ',
  '      ##########        ',
  '         ##  ##         ',
  '         #=  #=         ',
  '                        ',
  '                        ',
];

export const GOOSE_EGG_SECONDS = 5.0;
const STICK_ORIGIN_TOP = 10;
const STICK_HOLD_TOP = 4;
const STICK_RAISE_AT = 0.9;
const STICK_RETURN_AT = 2.4;
const STICK_BACK_AT = 3.6;
const SMOKE_START_AT = 2.7;

function goosePixel(column: number, row: number, bob: number, blink: boolean): number {
  const y = row - bob;
  if (y < 0 || y >= GOOSE_SPRITE.length) return 0;
  const ch = GOOSE_SPRITE[y]?.[column] ?? ' ';
  if (ch === ' ') return 0;
  if (blink && y === 3 && column === 18) return 0;
  return LEVELS[ch] ?? 0;
}

export function gooseScene(): Scene {
  return (column, row, time) => {
    const bob = Math.floor(loop(time, 1.8) * 2) === 0 ? 0 : 1;
    // The eye closes for a moment now and then.
    return goosePixel(column, row, bob, loop(time, 3.4) > 0.93);
  };
}

/** The IQOS stick the goose pulls out, raises to its beak and puts back. */
function gooseStick(column: number, row: number, elapsed: number): number {
  if (column !== 22 && column !== 23) return 0;
  if (elapsed >= STICK_BACK_AT) return 0;
  let top: number;
  if (elapsed < STICK_RAISE_AT) {
    const lift = elapsed / STICK_RAISE_AT;
    top = Math.round(STICK_ORIGIN_TOP - lift * (STICK_ORIGIN_TOP - STICK_HOLD_TOP));
  } else if (elapsed < STICK_RETURN_AT) {
    top = STICK_HOLD_TOP;
  } else {
    const back = (elapsed - STICK_RETURN_AT) / (STICK_BACK_AT - STICK_RETURN_AT);
    top = Math.round(STICK_HOLD_TOP + back * (STICK_ORIGIN_TOP - STICK_HOLD_TOP));
  }
  const relative = row - top;
  if (relative < 0 || relative > 5) return 0;
  const flicker = Math.floor(elapsed * 12) % 2 === 0 ? '#' : '*';
  const pattern = [flicker + '*', '##', '**', '**', '==', '..'];
  const ch = pattern[relative]?.[column === 22 ? 0 : 1] ?? ' ';
  return LEVELS[ch] ?? 0;
}

/** Exhaled smoke drifting to the right of the goose while the stick lowers. */
function gooseSmoke(column: number, row: number, elapsed: number): number {
  const since = elapsed - SMOKE_START_AT;
  if (since < 0 || elapsed >= GOOSE_EGG_SECONDS) return 0;
  let level = 0;
  for (let index = 0; index < 8; index++) {
    const age = since - index * 0.12;
    const life = 1.4;
    if (age < 0 || age > life) continue;
    const progress = age / life;
    const x = 24 + progress * (8 + index * 0.25);
    const y = Math.max(0, 2 - progress * 1.6 + Math.sin(progress * Math.PI) * (0.7 + index * 0.12));
    const dx = column - Math.round(x);
    const dy = row - Math.round(y);
    if (dx * dx + dy * dy <= (progress < 0.7 ? 3 : 2)) {
      level = Math.max(level, (1 - progress) * 0.8 + 0.2);
    }
  }
  return level;
}

/**
 * The goose's easter egg at `elapsed` seconds after its third click: it
 * stops bobbing, pulls out an IQOS stick, takes a drag and exhales smoke.
 */
export function gooseEggScene(elapsed: number): Scene {
  return (column, row) => {
    const base = goosePixel(column, row, 0, false);
    return Math.max(base, gooseStick(column, row, elapsed), gooseSmoke(column, row, elapsed));
  };
}

// ── The device ──────────────────────────────────────────────────────────────

export const DEVICE_COLUMNS = SPRITE_COLUMNS;
export const DEVICE_ROWS = SPRITE_ROWS;

/** What distinguishes one model's picture from another's. */
export interface DeviceForm {
  /** A single body, rather than a holder that lives in a pocket charger. */
  readonly allInOne: boolean;
  /** A wrap around the charger. */
  readonly wrap: boolean;
  /** A screen where the earlier models have a single light. */
  readonly screen: boolean;
  readonly known: boolean;
}

export function deviceForm(model: DeviceModel, components?: DeviceComponents | null): DeviceForm {
  const parts = components === undefined ? componentsFor(model) : components;
  if (parts !== null) {
    return {
      allInOne: false,
      wrap: parts.charger === 'iluma-prime' || parts.charger === 'iluma-i-prime',
      screen: parts.holder === 'iluma-i',
      known: true,
    };
  }
  return {
    allInOne: model === 'iluma-one' || model === 'iluma-i-one',
    wrap: model === 'iluma-prime' || model === 'iluma-i-prime',
    screen: model === 'iluma-i' || model === 'iluma-i-one' || model === 'iluma-i-prime',
    known: model !== 'unknown',
  };
}

export interface DeviceView {
  /** Battery level, 0 to 100, or `null` while unknown. Kept for callers; the
   * picture itself no longer draws a battery gauge (the real hardware has none). */
  readonly level: number | null;
  /** Find My IQOS is vibrating the device. */
  readonly finding: boolean;
}

/** The screens and small button LEDs inside the 26 x 34 sprites. */
const KIT_SCREEN: Box = [20, 8, 23, 13];
const KIT_LED: readonly [number, number] = [22, 9];
const ONE_SCREEN: Box = [11, 4, 14, 7];
const ONE_LED: readonly [number, number] = [13, 7];

/** A screen counting down: its cells go out from the top, then it refills. */
function countdown(y: number, time: number, top: number, rows: number): number {
  const gone = Math.floor(loop(time, 4.8) * (rows + 1));
  return y - top < gone ? 0.16 : 1;
}

function spriteLevel(model: DeviceModel, column: number, row: number): number {
  const ch = DEVICE_SPRITES[model][row]?.[column] ?? ' ';
  return LEVELS[ch] ?? 0;
}

/** The connected device, model by model, with its battery level inside it. */
export function deviceScene(model: DeviceModel, view: DeviceView, components?: DeviceComponents | null): Scene {
  const form = deviceForm(model, components);
  if (!form.known) {
    // An unrecognised device is a faint outline with a question mark.
    return (column, row, time) => {
      const x = column - (view.finding ? jitter(time) : 0);
      return x >= 0 && x < DEVICE_COLUMNS ? spriteLevel('unknown', x, row) : 0;
    };
  }

  const screen = form.screen ? (form.allInOne ? ONE_SCREEN : KIT_SCREEN) : null;
  const led = form.screen ? null : (form.allInOne ? ONE_LED : KIT_LED);

  return (column, row, time) => {
    const x = column - (view.finding ? jitter(time) : 0);
    if (x < 0 || x >= DEVICE_COLUMNS) return 0;
    if (screen !== null && inBox(x, row, screen)) {
      return countdown(row, time, screen[1], screen[3] - screen[1] + 1);
    }
    if (led !== null && x === led[0] && row === led[1]) return 0.45 + 0.55 * swing(time, 2.2);
    return spriteLevel(model, x, row);
  };
}

// ── The settings ────────────────────────────────────────────────────────────

export const GUIDE_COLUMNS = 40;
export const GUIDE_ROWS = 12;

/** Status lights, dim or bright. `undefined` while the level is not known. */
export function brightnessScene(level: 'low' | 'high' | undefined): Scene {
  const centres = [11, 17, 23, 29];
  return (column, row, time) => {
    const high = level === undefined ? swing(time, 3.6) > 0.5 : level === 'high';
    if (row >= 9 && row <= 10 && onRim(column, row, [7, 9, 33, 12])) return 0.3;
    let best = 0;
    for (const centre of centres) {
      const distance = Math.hypot(column - centre, row - 4.5);
      if (distance < 1.2) best = Math.max(best, high ? 1 : 0.42);
      else if (high && distance < 3.4) {
        best = Math.max(best, 0.34 * (1 - distance / 3.4) * (0.65 + 0.35 * swing(time, 2.4)));
      }
    }
    return best;
  };
}

/** A holder with waves coming off it: more signals switched on, more waves. */
export function vibrationScene(enabled: number, total: number, allInOne: boolean): Scene {
  const waves = enabled <= 0 || total <= 0 ? 0 : Math.ceil((enabled / total) * 3);
  const half = allInOne ? 1.5 : 0.5;
  return (column, row, time) => {
    const x = column - (waves > 0 ? jitter(time) : 0);
    const body: Box = [14, 5.5 - half, 25, 5.5 + half];
    if (inRounded(x, row, body)) return 0.9;
    const outward = column < 14 ? 14 - column : column > 25 ? column - 25 : 0;
    if (outward === 0) return 0;
    const distance = Math.hypot(outward, row - 5.5);
    for (let wave = 1; wave <= waves; wave++) {
      const radius = 2 + wave * 2.4;
      if (Math.abs(distance - radius) < 0.6 && Math.abs(row - 5.5) <= radius * 0.72) {
        // Keep the rings visible, pulsing between dim and bright.
        return (0.4 + 0.6 * Math.max(0, Math.sin(time * 5 - wave * 1.1))) * (1 - wave * 0.2);
      }
    }
    return 0;
  };
}

/** A stick going in. With auto start, the holder heats; without, it waits for its button. */
export function autoStartScene(on: boolean | undefined, allInOne: boolean): Scene {
  const holder: Box = allInOne ? [17, 6, 22, 13] : [18, 6, 21, 13];
  return (column, row, time) => {
    const phase = loop(time, 3.8);
    const stickTop = phase < 0.35 ? Math.round(-7 + (phase / 0.35) * 7) : 0;
    const glow = on === false ? 0 : clamp((phase - 0.42) / 0.28);
    if (inBox(column, row, holder)) return 0.3 + 0.7 * glow;
    if ((column === 19 || column === 20) && row >= stickTop && row <= stickTop + 6 && row < 6) return 0.6;
    if (on === false) {
      // Nothing happens until the button is pressed.
      const button = holder[2] + 2;
      return phase > 0.4 && column === button && (row === 8 || row === 9) ? swing(time, 0.8) : 0;
    }
    // Warmth rising on both sides.
    const beside = column === holder[0] - 2 || column === holder[0] - 3 || column === holder[2] + 2 || column === holder[2] + 3;
    if (!beside || row < 6) return 0;
    return (row + Math.floor(time * 6)) % 3 === 0 ? 0.55 * glow : 0;
  };
}

/** Fourteen puffs counted off, and up to four more when FlexPuff allows them. */
export function flexPuffScene(on: boolean | undefined): Scene {
  return (column, row, time) => {
    if (row !== 5 && row !== 6) return 0;
    const head = Math.floor(loop(time, 6.4) * 23) - 2;
    if (column >= 2 && column <= 28 && column % 2 === 0) {
      return (column - 2) / 2 <= head ? 1 : 0.26;
    }
    if (on === false || column < 32 || column > 38 || column % 2 !== 0) return 0;
    const extra = 14 + (column - 32) / 2;
    return extra <= head ? 1 : 0.14 + 0.2 * swing(time, 1.4);
  };
}

/** Lifting the holder to light it, and tapping it twice. */
export function gestureScene(on: boolean | null, allInOne: boolean): Scene {
  const active = on !== false;
  const thick = allInOne ? 2 : 1;
  return (column, row, time) => {
    // Left: the holder rises off the table and its lights come on.
    const lift = active ? Math.round(3 * swing(time, 3.4)) : 0;
    if (row === 11 && column >= 3 && column <= 17) return 0.24;
    const bottom = 9 - lift;
    if (inRounded(column, row, [5, bottom - thick, 15, bottom], 1)) return active ? 0.9 : 0.4;
    if (lift >= 2 && row === bottom - thick - 2 && (column === 8 || column === 12)) return 1;

    // Right: two taps, each sending a ring off the top of the holder.
    if (inRounded(column, row, [24, 8 - thick, 34, 8], 1)) return active ? 0.9 : 0.4;
    if (!active || row >= 8 - thick) return 0;
    const moment = loop(time, 3.2) * 3.2;
    for (const tap of [0.4, 0.9]) {
      const age = moment - tap;
      if (age <= 0 || age > 0.55) continue;
      const distance = Math.hypot(column - 29, row - (8 - thick));
      if (Math.abs(distance - age * 11) < 0.65) return 1 - age / 0.55;
    }
    return 0;
  };
}

/**
 * The holder's battery as the sessions it gives in a row: three in
 * Performance, two and a pause when pause is on, one in Eco.
 */
export function batteryScene(mode: 'performance' | 'eco' | undefined, pause: boolean | undefined): Scene {
  const slots: readonly Box[] = [
    [9, 4, 14, 7],
    [16, 4, 21, 7],
    [23, 4, 28, 7],
  ];
  return (column, row, time) => {
    if (onRim(column, row, [7, 2, 30, 9])) return 0.85;
    if (inBox(column, row, [31, 4, 32, 7])) return 0.85;
    const paused = mode === 'performance' && pause === true;
    const sessions =
      mode === 'eco' ? 1 : mode === 'performance' ? (paused ? 2 : 3) : 1 + Math.floor(loop(time, 3.6) * 3);
    for (const [index, slot] of slots.entries()) {
      if (!inBox(column, row, slot)) continue;
      if (index < sessions) return 0.68 + 0.32 * swing(time, 2.6, -index * 0.18);
      // The last cell holds the pause sign.
      if (paused && index === 2 && (column === 24 || column === 27)) return 0.4 + 0.5 * swing(time, 1.8);
      return 0;
    }
    return 0;
  };
}

/** A padlock, shut or open. While the state is unknown it does both, faintly. */
export function lockScene(locked: boolean | null): Scene {
  const strength = locked === null ? 0.5 : 1;
  return (column, row, time) => {
    const shut = locked ?? swing(time, 3.6) > 0.5;
    if (inRounded(column, row, [15, 6, 24, 11])) {
      const keyhole = (column === 19 || column === 20) && (row === 8 || row === 9);
      return keyhole ? 0 : (shut ? 0.95 : 0.55) * strength;
    }
    // The shackle: an arch with both feet in the body, or lifted with one foot out.
    const rise = shut ? 0 : 1;
    const y = row + rise;
    const arch = (y === 1 || y === 2) && inRounded(column, y, [17, 1, 22, 2]);
    const leftLeg = (column === 17 || column === 18) && y >= 3 && row <= 5;
    const rightLeg = (column === 21 || column === 22) && y >= 3 && y <= (shut ? 5 : 3);
    return arch || leftLeg || rightLeg ? 0.9 * strength : 0;
  };
}

/** Rings spreading from the device: slow while idle, urgent while it buzzes. */
export function findScene(finding: boolean): Scene {
  const span = 20;
  const rings = finding ? 3 : 1;
  return (column, row, time) => {
    const x = column - (finding ? jitter(time) : 0);
    if (inBox(x, row, [19, 5, 20, 6])) return 1;
    const distance = Math.hypot(column - 19.5, row - 5.5);
    for (let ring = 0; ring < rings; ring++) {
      const radius = (time * (finding ? 10 : 3.5) + (ring * span) / rings) % span;
      if (radius > 1.6 && Math.abs(distance - radius) < 0.7) {
        return (1 - radius / span) * (finding ? 1 : 0.5);
      }
    }
    return 0;
  };
}
