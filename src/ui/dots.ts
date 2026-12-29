/**
 * Pixel-matrix pictures. A scene says how bright each pixel of a grid is at
 * a moment in time; a screen paints a scene onto a canvas as square pixels;
 * the stage keeps the screens on the page moving.
 *
 * An empty cell is transparent, so pictures sit on the card or the page
 * behind them. The canvas is rendered at a small resolution and scaled up
 * with `image-rendering: pixelated` by the stylesheet.
 */

/** Brightness, 0 to 1, of the cell at `column`, `row` at `time` seconds. */
export type Scene = (column: number, row: number, time: number) => number;

/** Canvas pixels per cell. The stylesheet scales the canvas to its container. */
const CELL = 12;
const FRAME_SECONDS = 0.09;
/** The moment shown when motion is unwanted: mid-loop, so nothing is blank. */
export const STILL_TIME = 1.3;

/** Sample a whole grid, row by row, with every value held to 0..1. */
export function sample(scene: Scene, columns: number, rows: number, time: number): Float32Array {
  const levels = new Float32Array(columns * rows);
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      const level = scene(column, row, time);
      levels[row * columns + column] = level > 0 ? Math.min(1, level) : 0;
    }
  }
  return levels;
}

export interface DotScreen {
  readonly element: HTMLCanvasElement;
  readonly columns: number;
  readonly rows: number;
  /** Replace the scene and repaint at once. */
  show(scene: Scene): void;
  paint(time: number): void;
}

/** The canvas's CSS `color`, as red, green and blue. White if it cannot be read. */
function inkColour(canvas: HTMLCanvasElement): string {
  const parts = (getComputedStyle(canvas).color.match(/[\d.]+/g) ?? []).slice(0, 3);
  return parts.length === 3 ? parts.join(', ') : '255, 255, 255';
}

/**
 * A canvas `columns` cells wide and `rows` cells tall. A browser that cannot
 * give a 2D context shows an empty canvas and nothing else goes wrong.
 */
export function createDotScreen(columns: number, rows: number, initial: Scene): DotScreen {
  const element = document.createElement('canvas');
  element.className = 'dots';
  element.width = columns * CELL;
  element.height = rows * CELL;

  let context: CanvasRenderingContext2D | null = null;
  try {
    context = element.getContext('2d');
  } catch {
    context = null;
  }
  let scene = initial;
  let lastTime = STILL_TIME;

  const paint = (time: number): void => {
    lastTime = time;
    if (context === null) return;
    const ink = inkColour(element);
    const levels = sample(scene, columns, rows, time);
    context.clearRect(0, 0, element.width, element.height);
    for (let row = 0; row < rows; row++) {
      for (let column = 0; column < columns; column++) {
        const level = levels[row * columns + column] ?? 0;
        // Four hard shades, so every picture reads as pixel art, not a glow.
        const shade = Math.round(level * 4) / 4;
        if (shade <= 0) continue;
        context.fillStyle = `rgba(${ink}, ${shade.toFixed(3)})`;
        context.fillRect(column * CELL, row * CELL, CELL, CELL);
      }
    }
  };

  return {
    element,
    columns,
    rows,
    show: (next) => {
      scene = next;
      paint(lastTime);
    },
    paint,
  };
}

export interface Stage {
  /** Whether reduced motion is requested, so screens hold one still frame. */
  readonly reducedMotion: boolean;
  /**
   * The screen called `key`, created on first use. Later calls hand back the
   * same canvas showing the new scene, so a redraw of the page around it does
   * not restart its motion.
   */
  screen(key: string, columns: number, rows: number, scene: Scene): DotScreen;
  start(): void;
  stop(): void;
}

/**
 * Drives every screen from one timer. Only screens that are on the page and
 * in view are repainted. Honours reduced-motion (screens hold one still
 * frame) and pauses while the tab is hidden.
 */
export function createStage(): Stage {
  const still =
    typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const screens = new Map<string, DotScreen>();
  const offscreen = new Set<Element>();
  const watcher =
    typeof IntersectionObserver === 'function'
      ? new IntersectionObserver((entries) => {
          for (const entry of entries) {
            if (entry.isIntersecting) offscreen.delete(entry.target);
            else offscreen.add(entry.target);
          }
        })
      : null;
  let time = STILL_TIME;
  let timer: ReturnType<typeof setInterval> | null = null;

  const tick = (): void => {
    // A timer can outlive the page in tests or a torn-down document.
    if (typeof document === 'undefined' || document.hidden) return;
    time += FRAME_SECONDS;
    for (const screen of screens.values()) {
      if (screen.element.isConnected && !offscreen.has(screen.element)) screen.paint(time);
    }
  };

  return {
    reducedMotion: still,
    screen: (key, columns, rows, scene) => {
      const existing = screens.get(key);
      if (existing !== undefined && existing.columns === columns && existing.rows === rows) {
        existing.show(scene);
        return existing;
      }
      const created = createDotScreen(columns, rows, scene);
      created.paint(time);
      screens.set(key, created);
      watcher?.observe(created.element);
      return created;
    },
    start: () => {
      if (still || timer !== null) return;
      timer = setInterval(tick, FRAME_SECONDS * 1000);
    },
    stop: () => {
      if (timer === null) return;
      clearInterval(timer);
      timer = null;
    },
  };
}
