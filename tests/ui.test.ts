// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/app/app';
import { type I18n, loadI18n } from '../src/i18n/i18n';
import { type DeviceComponents, KNOWN_MODELS } from '../src/protocol/model';
import { STORAGE_KEY } from '../src/storage/devices';
import type { BluetoothGateway, BluetoothSupport, HidGateway, LinkSupport } from '../src/transport/link';
import { SimulatedDevice, createSimulator, openSimulatedLink } from '../src/transport/simulator';
import { DEVICE_SPRITES, SPRITE_COLUMNS, SPRITE_ROWS } from '../src/ui/deviceSprites';
import { type Scene, createDotScreen, createStage, sample } from '../src/ui/dots';
import { createPaneUi, switchRow } from '../src/ui/pane-parts';
import { formatTime, sessionLog, wireText } from '../src/ui/log';
import {
  DEVICE_COLUMNS,
  DEVICE_ROWS,
  GOOSE_COLUMNS,
  GOOSE_ROWS,
  GOOSE_SPRITE,
  GUIDE_COLUMNS,
  GUIDE_ROWS,
  GOOSE_EGG_SECONDS,
  GOOSE_STAGE_COLUMNS,
  autoStartScene,
  batteryScene,
  brightnessScene,
  deviceForm,
  deviceScene,
  findScene,
  flexPuffScene,
  gooseEggScene,
  gestureScene,
  gooseScene,
  lockScene,
  vibrationScene,
} from '../src/ui/scenes';
import { mount } from '../src/ui/view';

// The page skeleton is the real one, so the tests break if the markup drifts.
const PAGE = readFileSync(resolve(process.cwd(), 'index.html'), 'utf8');
const BODY = /<body>([\s\S]*)<\/body>/.exec(PAGE)?.[1] ?? '';

interface Page {
  app: App;
  storage: Map<string, string>;
  /** Wait until every queued command has finished. */
  settle: () => Promise<void>;
  button: (name: string) => HTMLButtonElement;
  text: (id: string) => string;
  /** Run a command the way a control would, and wait for it. */
  run: (line: string) => Promise<void>;
  /** Everything the commands have printed so far. */
  printed: () => string[];
}

function fakeGateway(
  support: BluetoothSupport,
  hold?: Promise<void>,
  components?: DeviceComponents,
): BluetoothGateway {
  return {
    support: () => support,
    open: async (_request, hooks) => {
      if (hold !== undefined) await hold;
      return {
        ...openSimulatedLink(new SimulatedDevice(components === undefined ? {} : { components }), hooks, 200),
        kind: 'ble',
        id: 'ble-1',
      };
    },
  };
}

function fakeHidGateway(
  support: LinkSupport,
  options: { serialNumber?: string; hold?: Promise<void> } = {},
): HidGateway {
  return {
    support: () => support,
    open: async (hooks) => {
      if (options.hold !== undefined) await options.hold;
      return {
        ...openSimulatedLink(new SimulatedDevice(), hooks, 200),
        kind: 'usb',
        id: 'usb-1',
        info: {
          modelNumber: '42PT',
          softwareRevision: 'v141.4.1.24',
          ...(options.serialNumber === undefined ? {} : { serialNumber: options.serialNumber }),
        },
      };
    },
  };
}

/** `simulator: false` mounts the page without a simulator gateway. */
function open(
  options: {
    support?: BluetoothSupport | null;
    hidSupport?: LinkSupport | null;
    hid?: HidGateway | null;
    hold?: Promise<void>;
    components?: DeviceComponents;
    stored?: unknown;
    simulator?: boolean;
    i18n?: I18n;
  } = {},
): Page {
  document.body.innerHTML = BODY;
  const storage = new Map<string, string>();
  if (options.stored !== undefined) storage.set(STORAGE_KEY, JSON.stringify(options.stored));

  const support = options.support === undefined ? 'ok' : options.support;
  const hid =
    options.hid !== undefined
      ? options.hid
      : options.hidSupport === undefined || options.hidSupport === null
        ? null
        : fakeHidGateway(options.hidSupport);
  const app = new App({
    storage: { getItem: (key) => storage.get(key) ?? null, setItem: (key, value) => void storage.set(key, value) },
    bluetooth: support === null ? null : fakeGateway(support, options.hold, options.components),
    hid,
    version: '1.2.3',
    simulator: options.simulator === false ? null : createSimulator({ latencyMs: 0 }),
    ...(options.i18n === undefined ? {} : { i18n: options.i18n }),
  });
  mount(app);

  return {
    app,
    storage,
    settle: () => app.whenIdle(),
    button: (name) => {
      const match = [...document.querySelectorAll('button')].find(
        (candidate) => candidate.textContent?.trim() === name && candidate.closest('[hidden]') === null,
      );
      if (match === undefined) throw new Error(`no visible button "${name}"`);
      return match;
    },
    text: (id) => document.getElementById(id)?.textContent ?? '',
    run: async (line) => {
      await app.run(line);
      await app.whenIdle();
    },
    printed: () => app.store.get().console.map((line) => line.text),
  };
}

async function connectedPage(): Promise<Page> {
  const page = open();
  page.button('Simulator').click();
  await page.settle();
  return page;
}

/** A stand-in 2D context that counts the frames painted onto it. */
function fakeCanvas(): { frames: () => number; inks: () => string[] } {
  let frames = 0;
  const inks: string[] = [];
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => ({
    clearRect: () => {
      frames++;
    },
    fillRect: () => undefined,
    set fillStyle(value: string) {
      inks.push(value);
    },
  })) as never);
  return { frames: () => frames, inks: () => inks };
}

const toastText = (): string => document.getElementById('toasts')?.textContent ?? '';
const deviceArt = (): HTMLElement => document.querySelector('.device-art') as HTMLElement;

/** How many dots of a scene are clearly lit at `time`. */
function lit(scene: Scene, columns: number, rows: number, time = 1): number {
  return sample(scene, columns, rows, time).filter((level) => level > 0.5).length;
}

beforeEach(() => {
  // A narrow window that asks for reduced motion.
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduced-motion') }));
});

describe('intro', () => {
  it('shows the intro, the version and an idle bar, and no console', () => {
    const page = open({ hidSupport: 'ok' });
    expect(document.getElementById('intro')?.hidden).toBe(false);
    expect(document.getElementById('workspace')?.hidden).toBe(true);
    expect(page.text('version')).toBe('1.2.3');
    expect(page.text('title-device')).toBe('not connected');
    expect(page.text('title-state')).toBe('idle');
    expect(document.querySelector('#mascot canvas')).not.toBeNull();
    expect(document.getElementById('support-notice')?.hidden).toBe(true);
    expect(document.querySelector('input')).toBeNull();
  });

  it('explains a browser without Web Bluetooth and keeps the simulator', async () => {
    const page = open({ support: null });
    expect(page.text('support-notice')).toMatch(/no Web Bluetooth/);
    const connectBt = document.getElementById('connect-button') as HTMLButtonElement;
    const connectUsb = document.getElementById('connect-usb-button') as HTMLButtonElement;
    const connectAll = document.getElementById('connect-all-button') as HTMLButtonElement;
    expect(connectBt.hidden).toBe(false);
    expect(connectBt.disabled).toBe(true);
    expect(connectUsb.hidden).toBe(false);
    expect(connectUsb.disabled).toBe(true);
    expect(connectAll.disabled).toBe(true);
    expect(document.getElementById('connect-all-row')?.hidden).toBe(false);
    page.button('Simulator').click();
    await page.settle();
    expect(page.text('title-state')).toBe('ready');
  });

  it('keeps supported transport buttons active when the other transport is missing', () => {
    const page = open({ support: 'ok' });
    const connectBt = document.getElementById('connect-button') as HTMLButtonElement;
    const connectUsb = document.getElementById('connect-usb-button') as HTMLButtonElement;
    expect(connectBt.hidden).toBe(false);
    expect(connectBt.disabled).toBe(false);
    expect(connectUsb.hidden).toBe(false);
    expect(connectUsb.disabled).toBe(true);
    expect(page.text('support-notice')).toMatch(/This browser has no WebHID/);
    expect(page.text('support-notice')).not.toMatch(/Web Bluetooth/);
  });

  it('keeps USB active when only Web Bluetooth is missing', () => {
    const page = open({ support: null, hidSupport: 'ok' });
    const connectBt = document.getElementById('connect-button') as HTMLButtonElement;
    const connectUsb = document.getElementById('connect-usb-button') as HTMLButtonElement;
    expect(connectBt.disabled).toBe(true);
    expect(connectUsb.disabled).toBe(false);
    expect(page.text('support-notice')).toMatch(/no Web Bluetooth/);
    expect(page.text('support-notice')).not.toMatch(/WebHID/);
  });

  it('explains an insecure page for both transports', () => {
    const page = open({ support: 'insecure', hidSupport: 'insecure', simulator: false });
    expect(page.text('support-notice')).toMatch(/Bluetooth only works on a secure page/);
    expect(page.text('support-notice')).toMatch(/USB needs a secure page/);
    expect((document.getElementById('connect-button') as HTMLButtonElement).disabled).toBe(true);
    expect((document.getElementById('connect-usb-button') as HTMLButtonElement).disabled).toBe(true);
  });

  it('disables saved connection buttons but keeps Forget active without Web Bluetooth', async () => {
    const saved = { id: 'ble-1', name: 'IQOS ILUMA i', model: 'iluma-i' };
    const page = open({ support: null, simulator: false, stored: { last: saved, devices: { minera: saved } } });
    const list = document.getElementById('saved-devices');
    const connect = list?.querySelector<HTMLButtonElement>('[data-key^="connect-"]');
    const reconnect = list?.querySelector<HTMLButtonElement>('[data-key="reconnect"]');
    const forget = list?.querySelector<HTMLButtonElement>('[data-key^="forget-"]');
    expect(connect?.disabled).toBe(true);
    expect(reconnect?.disabled).toBe(true);
    expect(forget?.disabled).toBe(false);

    page.button('Forget').click();
    await page.settle();
    expect(JSON.parse(page.storage.get(STORAGE_KEY) ?? '{}').devices).toEqual({});
  });

  it('explains an insecure page', () => {
    const page = open({ support: 'insecure' });
    expect(page.text('support-notice')).toMatch(/HTTPS or from localhost/);
  });

  it('starts the goose easter egg after three clicks and returns to rest', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    const canvas = fakeCanvas();
    open();
    const mascot = document.getElementById('mascot') as HTMLElement;
    expect(mascot.tagName).toBe('BUTTON');
    expect(mascot.getAttribute('aria-label')).toBe('IGOOSE goose');
    const before = canvas.frames();
    mascot.click();
    mascot.click();
    expect(mascot.dataset['egg']).toBeUndefined();
    mascot.click();
    expect(mascot.dataset['egg']).toBe('puffing');
    await vi.advanceTimersByTimeAsync(400);
    expect(canvas.frames()).toBeGreaterThan(before + 1);
    await vi.advanceTimersByTimeAsync(GOOSE_EGG_SECONDS * 1000 + 200);
    expect(mascot.dataset['egg']).toBeUndefined();
    // Clicks far apart do not add up.
    mascot.click();
    mascot.click();
    await vi.advanceTimersByTimeAsync(1600);
    mascot.click();
    expect(mascot.dataset['egg']).toBeUndefined();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('ends the goose easter egg even when motion is reduced', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduced-motion') }));
    fakeCanvas();
    open();
    const mascot = document.getElementById('mascot') as HTMLElement;
    mascot.click();
    mascot.click();
    mascot.click();
    expect(mascot.dataset['egg']).toBe('puffing');
    await vi.advanceTimersByTimeAsync(2100);
    expect(mascot.dataset['egg']).toBeUndefined();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('returns focus to the connect button after cancelling a connection attempt', async () => {
    const hold = new Promise<void>(() => undefined);
    const page = open({ hold });
    const connect = page.button('Connect (BT)');
    connect.focus();
    connect.click();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(page.app.store.get().phase).toBe('connecting');
    await page.app.run('exit');
    expect(page.app.store.get().phase).toBe('idle');
    expect(document.activeElement).toBe(connect);
  });

  it('returns focus to the USB button after cancelling a USB connection attempt', async () => {
    const hold = new Promise<void>(() => undefined);
    const page = open({ hid: fakeHidGateway('ok', { hold }) });
    const connect = page.button('Connect (USB)');
    connect.focus();
    connect.click();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(page.app.store.get().phase).toBe('connecting');
    await page.app.run('exit');
    expect(page.app.store.get().phase).toBe('idle');
    expect(document.activeElement).toBe(connect);
  });

  it('shows an unknown model in the page language in the art and connection toast', async () => {
    const page = open({ i18n: await loadI18n('ru') });
    const app = page.app;
    const device = new SimulatedDevice({ name: 'IQOS3_AABBCC' });
    vi.spyOn(app, 'demo').mockImplementation(async () => {
      const attach = (app as unknown as { attach: (link: unknown, generation: number) => Promise<void> }).attach;
      const generation = ++(app as unknown as { generation: number }).generation;
      const hooks = (app as unknown as { hooks: (generation: number) => object }).hooks(generation);
      await attach.call(app, openSimulatedLink(device, hooks, 200), generation);
    });
    (document.getElementById('demo-button') as HTMLButtonElement).click();
    await page.settle();
    expect(deviceArt().getAttribute('aria-label')).toContain('неизвестная модель');
    expect(toastText()).toContain('неизвестная модель');
    expect(toastText()).not.toContain('unknown model');
  });

  it('marks an unknown switch value as a mixed checkbox, which ARIA allows', () => {
    const ui = createPaneUi(createStage(), false, () => undefined);
    const row = switchRow(ui, (key) => key, 'test', 'Title', undefined, () => undefined);
    const control = row.querySelector('button');
    expect(control?.getAttribute('role')).toBe('checkbox');
    expect(control?.getAttribute('aria-checked')).toBe('mixed');
  });

  it('has no way into the simulator when no gateway is wired in', () => {
    open({ simulator: false });
    const buttons = [...document.querySelectorAll('button')].map((button) => button.textContent?.trim());
    expect(buttons).toContain('Connect (BT)');
    expect(buttons).not.toContain('Simulator');
    expect(document.getElementById('demo-button')).toBeNull();
    expect(document.body.textContent).not.toMatch(/simulat/i);
  });

  it('shows the supported models as pictures, not buttons, without the simulator', () => {
    open({ simulator: false });
    const tiles = [...document.querySelectorAll<HTMLElement>('.model-tile')];
    expect(tiles.map((tile) => tile.textContent)).toEqual([
      'ILUMA i',
      'ILUMA i ONE',
      'ILUMA i PRIME',
      'ILUMA',
      'ILUMA ONE',
      'ILUMA PRIME',
    ]);
    expect(tiles.every((tile) => tile.querySelector('canvas') !== null)).toBe(true);
    expect(tiles.some((tile) => tile instanceof HTMLButtonElement)).toBe(false);
    expect(tiles.some((tile) => tile.hasAttribute('title'))).toBe(false);
    expect(document.querySelector('#model-tiles button')).toBeNull();
  });

  it('explains a missing or insecure Web Bluetooth without mentioning the simulator', () => {
    const page = open({ support: null, hidSupport: 'ok', simulator: false });
    expect(page.text('support-notice')).toBe(
      'This browser has no Web Bluetooth, so it cannot reach a device. Use Chrome, Edge or Opera on desktop or Android. On an iPhone or iPad, use Bluefy.',
    );
    const insecure = open({ support: 'insecure', hidSupport: 'ok', simulator: false });
    expect(insecure.text('support-notice')).toBe(
      'Bluetooth only works on a secure page. Open IGOOSE over HTTPS or from localhost.',
    );
  });

  it('offers the simulator beside Connect, with a line about it over the models', () => {
    const page = open({ hidSupport: 'ok' });
    expect(page.button('Simulator').id).toBe('demo-button');
    expect(page.button('Simulator').parentElement).toBe(
      page.button('Connect (BT)').parentElement,
    );
    expect(document.querySelector('.card-lead')?.textContent).toBe(
      'No device at hand? Pick a model to try it simulated.',
    );
    expect(page.text('support-notice')).toBe('');
    const unsupported = open({ support: null });
    expect(unsupported.text('support-notice')).toMatch(/The simulated device still works here\.$/);
  });

  it('offers every supported model as a simulated device, each with its own picture', async () => {
    const page = open();
    const tiles = [...document.querySelectorAll<HTMLButtonElement>('.model-tile')];
    expect(tiles.map((tile) => tile.textContent)).toEqual([
      'ILUMA i',
      'ILUMA i ONE',
      'ILUMA i PRIME',
      'ILUMA',
      'ILUMA ONE',
      'ILUMA PRIME',
    ]);
    expect(tiles.every((tile) => tile.querySelector('canvas') !== null)).toBe(true);
    expect(tiles[5]?.title).toBe('Try a simulated ILUMA PRIME');

    page.button('ILUMA PRIME').click();
    await page.settle();
    expect(page.text('title-device')).toBe('simulated ILUMA PRIME');
    expect(deviceArt().getAttribute('aria-label')).toBe('ILUMA PRIME, battery 85%');
  });

  it('lists saved devices and forgets one', async () => {
    const saved = { id: 'ble-1', name: 'IQOS ILUMA i', model: 'iluma-i' };
    const page = open({ stored: { last: saved, devices: { minera: saved } } });
    const list = page.text('saved-devices');
    expect(list).toMatch(/minera/);
    expect(list).toMatch(/IQOS ILUMA i \(ILUMA i\)/);
    expect(list).toMatch(/Last connected: IQOS ILUMA i/);

    page.button('Forget').click();
    await page.settle();
    expect(page.text('saved-devices')).not.toMatch(/minera/);
    expect(JSON.parse(page.storage.get(STORAGE_KEY) ?? '{}').devices).toEqual({});
    expect(toastText()).toBe('Removed device label: minera');
  });

  it('connects through the chooser, a saved label, and the last device', async () => {
    const saved = { id: 'ble-1', name: 'IQOS ILUMA i', model: 'iluma-i' };
    const page = open({ stored: { last: saved, devices: { minera: saved } } });

    page.button('Connect').click();
    await page.settle();
    expect(page.text('title-device')).toBe('ILUMA i [minera]');
    page.button('Disconnect').click();
    await page.settle();

    page.button('Reconnect').click();
    await page.settle();
    expect(page.text('title-device')).toBe('ILUMA i');
    page.button('Disconnect').click();
    await page.settle();

    page.button('Connect (BT)').click();
    await page.settle();
    expect(page.text('title-state')).toBe('ready');
    page.button('Disconnect').click();
    await page.settle();

    page.button('List every nearby device').click();
    await page.settle();
    expect(document.getElementById('workspace')?.hidden).toBe(false);
  });

  it('disables connection controls and saved devices while connecting', async () => {
    let release!: () => void;
    const hold = new Promise<void>((resolve) => {
      release = resolve;
    });
    const saved = { id: 'ble-1', name: 'IQOS ILUMA i', model: 'iluma-i' };
    const page = open({ hold, stored: { last: saved, devices: { minera: saved } } });
    const bt = document.getElementById('connect-button') as HTMLButtonElement;
    const usb = document.getElementById('connect-usb-button') as HTMLButtonElement;
    const all = document.getElementById('connect-all-button') as HTMLButtonElement;
    const savedButton = (selector: string): HTMLButtonElement =>
      document.querySelector<HTMLButtonElement>(selector) as HTMLButtonElement;
    expect(savedButton('#saved-devices [data-key^="connect-"]').disabled).toBe(false);
    expect(savedButton('#saved-devices [data-key="reconnect"]').disabled).toBe(false);

    bt.click();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(page.text('connect-button')).toBe('Connecting');
    expect(page.text('connect-usb-button')).toBe('Connect (USB)');
    expect(bt.disabled).toBe(true);
    expect(usb.disabled).toBe(true);
    expect(all.disabled).toBe(true);
    expect(savedButton('#saved-devices [data-key^="connect-"]').disabled).toBe(true);
    expect(savedButton('#saved-devices [data-key="reconnect"]').disabled).toBe(true);
    expect(savedButton('#saved-devices [data-key^="forget-"]').disabled).toBe(false);

    release();
    await page.settle();
    expect(page.text('connect-button')).toBe('Connect (BT)');
  });

  it('labels the USB button while connecting and shows its serial only on the page', async () => {
    let release!: () => void;
    const hold = new Promise<void>((resolve) => {
      release = resolve;
    });
    const hid = fakeHidGateway('ok', { hold, serialNumber: 'ABC12345678901' });
    const page = open({ hid });
    const bt = document.getElementById('connect-button') as HTMLButtonElement;
    const usb = document.getElementById('connect-usb-button') as HTMLButtonElement;

    usb.click();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(page.text('connect-usb-button')).toBe('Connecting');
    expect(page.text('connect-button')).toBe('Connect (BT)');
    expect(usb.disabled).toBe(true);
    release();
    await page.settle();

    expect(page.app.store.get().device?.info.serialNumber).toBe('ABC12345678901');
    expect(page.text('device-pane')).toMatch(/serial numberABC12345678901/);
    expect([...page.storage.values()].join('\n')).not.toContain('ABC12345678901');
    expect(bt.textContent).toBe('Connect (BT)');
    expect(usb.textContent).toBe('Connect (USB)');
  });
});

describe('workspace', () => {
  it('swaps the intro for the device and its settings, and back', async () => {
    const page = await connectedPage();
    expect(document.getElementById('intro')?.hidden).toBe(true);
    expect(document.getElementById('workspace')?.hidden).toBe(false);
    expect(page.text('title-device')).toBe('simulated ILUMA i');
    expect(page.text('title-state')).toBe('ready');
    expect(document.activeElement).toBe(document.getElementById('main'));

    const device = page.text('device-pane');
    expect(page.text('battery-level')).toBe('85%');
    expect(deviceArt().getAttribute('aria-label')).toBe('ILUMA i, battery 85%');
    expect(deviceArt().querySelector('canvas')).not.toBeNull();
    expect(device).toMatch(/IQOS ILUMA iCase: ILUMA iHolder: ILUMA iSimulated/);
    expect(device).toMatch(/model numberP1V41M/);
    expect(device).toMatch(/product numberSIMCHARGER0001/);
    expect(device).toMatch(/holder firmwarev1\.2\.3\.24/);
    expect(device).toMatch(/serial numberN\/A/);
    expect(device).not.toMatch(/total puffs/);

    page.button('Disconnect').click();
    await page.settle();
    expect(document.getElementById('intro')?.hidden).toBe(false);
    expect(page.text('device-pane')).toBe('');
  });

  it('gives each setting a picture, a guide and then its controls', async () => {
    await connectedPage();
    const features = [...document.querySelectorAll<HTMLElement>('.feature')];
    expect(features.map((feature) => feature.id)).toEqual([
      'light',
      'vibration',
      'auto-start',
      'flexpuff',
      'gestures',
      'battery',
      'lock',
      'find',
    ]);
    for (const feature of features) {
      const parts = [...feature.children].map((child) => child.className);
      expect(parts).toEqual(['feature-art', 'feature-text', 'rows']);
      expect(feature.querySelector('.feature-art canvas')).not.toBeNull();
      expect(feature.querySelector('.guide-lead')?.textContent?.length).toBeGreaterThan(20);
      expect(feature.querySelector('.rows button')).not.toBeNull();
      const title = feature.querySelector('.feature-title');
      expect(feature.getAttribute('aria-labelledby')).toBe(title?.id);
    }

    // The jump links name the same settings, in the same order.
    const links = [...document.querySelectorAll<HTMLAnchorElement>('.jump a')];
    expect(links.map((link) => link.getAttribute('href'))).toEqual(features.map((feature) => `#${feature.id}`));
    expect(links[5]?.textContent).toBe('FlexBattery');
  });

  it('keeps each picture across redraws instead of rebuilding it', async () => {
    const page = await connectedPage();
    const before = document.querySelector('#light canvas');
    const device = deviceArt().querySelector('canvas');
    page.button('Low').click();
    await page.settle();
    page.button('Refresh').click();
    await page.settle();
    expect(document.querySelector('#light canvas')).toBe(before);
    expect(deviceArt().querySelector('canvas')).toBe(device);
  });

  it('applies settings from the controls and records the command', async () => {
    const page = await connectedPage();
    expect(page.button('High').getAttribute('aria-pressed')).toBe('true');

    page.button('Low').click();
    await page.settle();
    expect(page.button('Low').getAttribute('aria-pressed')).toBe('true');
    expect(page.button('High').getAttribute('aria-pressed')).toBe('false');
    expect(page.printed()).toContain('iqos> brightness low');
    expect(page.printed()).toContain('Brightness set to low');

    expect(page.button('Heating starts').getAttribute('role')).toBe('switch');
    expect(page.button('Heating starts').getAttribute('aria-checked')).toBe('true');
    page.button('Heating starts').click();
    page.button('Eco').click();
    page.button('Pause mode').click();
    await page.settle();
    expect(page.button('Heating starts').getAttribute('aria-checked')).toBe('false');
    expect(page.button('Eco').getAttribute('aria-pressed')).toBe('true');
    expect(page.button('Pause mode').getAttribute('aria-checked')).toBe('false');

    page.button('FlexPuff').click();
    page.button('Auto start').click();
    await page.settle();
    expect(page.printed()).toContain('FlexPuff disabled');
    expect(page.printed()).toContain('Autostart disabled');
    expect(page.button('FlexPuff').getAttribute('aria-checked')).toBe('false');
    expect(page.button('Auto start').getAttribute('aria-checked')).toBe('false');
  });

  it('replays a change as motion, once', async () => {
    const page = await connectedPage();
    expect(document.querySelector('.turned')).toBeNull();

    page.button('Heating starts').click();
    await page.settle();
    expect(page.button('Heating starts').classList.contains('turned')).toBe(true);

    // The next change belongs to another control; this one is at rest again.
    page.button('Low').click();
    await page.settle();
    expect(page.button('Heating starts').classList.contains('turned')).toBe(false);
    expect(page.button('Low').classList.contains('turned')).toBe(true);
    expect(page.button('High').classList.contains('turned')).toBe(false);
  });

  it('marks a pressed control as waiting until the device has answered', async () => {
    const page = await connectedPage();
    const low = page.button('Low');
    low.click();
    expect(low.classList.contains('is-waiting')).toBe(true);
    expect(document.getElementById('bar')?.dataset['busy']).toBe('true');
    await page.settle();
    expect(document.querySelector('.is-waiting')).toBeNull();
    expect(document.getElementById('bar')?.dataset['busy']).toBe('false');
  });

  it('remembers write-only settings for the session', async () => {
    const page = await connectedPage();
    expect(page.text('settings-pane')).toMatch(/The device does not report this setting\./);
    // Neither choice is marked until one has been made here.
    for (const name of ['On', 'Off', 'Locked', 'Unlocked']) {
      expect(page.button(name).getAttribute('aria-pressed')).toBe('false');
    }
    page.button('Off').click();
    page.button('Locked').click();
    await page.settle();
    const settings = page.text('settings-pane');
    expect(settings).toMatch(/Last set here: off\./);
    expect(settings).toMatch(/Last set here: locked\./);
    expect(page.button('Off').getAttribute('aria-pressed')).toBe('true');
    expect(page.button('Locked').getAttribute('aria-pressed')).toBe('true');

    page.button('On').click();
    page.button('Unlocked').click();
    await page.settle();
    expect(page.text('settings-pane')).toMatch(/Last set here: on\./);
    expect(page.text('settings-pane')).toMatch(/Last set here: unlocked\./);
  });

  it('starts and stops Find My IQOS from one button', async () => {
    const page = await connectedPage();
    page.button('Start vibrating').click();
    await page.settle();
    expect(page.text('title-state')).toBe('vibrating');
    expect(document.getElementById('workspace')?.dataset['finding']).toBe('true');
    expect(page.text('settings-pane')).toMatch(/The device is vibrating\./);

    page.button('Stop vibrating').click();
    await page.settle();
    expect(page.printed()).toContain('Stopped.');
    expect(page.text('title-state')).toBe('ready');
    expect(page.button('Start vibrating')).toBeDefined();
  });

  it('adds diagnosis rows and marks changed readings', async () => {
    const page = await connectedPage();
    const details = (): HTMLDetailsElement | null => document.querySelector('.device-details');
    // The test window is narrow, where the details start folded.
    expect(details()?.open).toBe(false);
    page.button('Read diagnosis').click();
    await page.settle();
    expect(details()?.open).toBe(true);
    expect(page.text('device-pane')).toMatch(/total puffs1234 \*/);
    expect(page.text('device-pane')).toMatch(/Decoded the way the iqos CLI does/);
    expect(document.querySelector('#device-pane .changed')).toBeNull();

    const link = page.app.session().link;
    vi.spyOn(link, 'readBatteryLevel').mockResolvedValue(40);
    page.button('Refresh').click();
    await page.settle();
    expect(document.querySelector('#device-pane .changed')?.textContent).toBe('40%');
    expect(deviceArt().getAttribute('aria-label')).toBe('ILUMA i, battery 40%');

    // A redraw without a new command keeps the mark but does not replay it.
    page.app.patch((state) => ({ ...state, i18n: { ...state.i18n } }));
    expect(document.querySelector('#device-pane .changed.settled')).not.toBeNull();

    // The mark lasts until the next command, then the reading is old news.
    page.button('Refresh').click();
    await page.settle();
    expect(document.querySelector('#device-pane .changed')).toBeNull();
  });

  it('ignores a delayed toggle from a details element replaced by a redraw', async () => {
    const page = await connectedPage();
    const first = document.querySelector('.device-details') as HTMLDetailsElement;
    first.open = false;
    first.dispatchEvent(new Event('toggle'));
    expect(first.open).toBe(false);

    page.button('Refresh').click();
    await page.settle();
    const second = document.querySelector('.device-details') as HTMLDetailsElement;
    expect(second).not.toBe(first);
    expect(second.open).toBe(false);

    first.open = true;
    first.dispatchEvent(new Event('toggle'));
    page.app.patch((state) => ({ ...state, i18n: { ...state.i18n } }));
    const third = document.querySelector('.device-details') as HTMLDetailsElement;
    expect(third.open).toBe(false);
  });

  it('keeps the details list as the user left it', async () => {
    // A wide window, still asking for reduced motion: a page that animates
    // would leave its timer running after this file's document is gone.
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query.includes('min-width') || query.includes('reduced-motion'),
    }));
    const page = await connectedPage();
    const details = (): HTMLDetailsElement => document.querySelector('.device-details') as HTMLDetailsElement;
    // On a wide window there is room, so the list starts unfolded.
    expect(details().open).toBe(true);

    details().open = false;
    details().dispatchEvent(new Event('toggle'));
    page.button('Refresh').click();
    await page.settle();
    expect(details().open).toBe(false);
  });

  it('shows a failed read where the value would be', async () => {
    const page = await connectedPage();
    vi.spyOn(page.app.session().link, 'readBatteryLevel').mockRejectedValue(new Error('GATT read failed'));
    page.button('Refresh').click();
    await page.settle();
    const failed = document.querySelector('#device-pane .battery .bad');
    expect(failed?.textContent).toBe('read failed');
    expect(failed?.getAttribute('title')).toBe('GATT read failed');
    expect(deviceArt().getAttribute('aria-label')).toBe('ILUMA i, battery not read');
  });

  it('shows the detected case and holder separately and hides what the holder lacks', async () => {
    let page = open({ components: { holder: 'iluma', charger: 'iluma-i' } });
    page.button('Connect (BT)').click();
    await page.settle();
    expect(page.text('device-pane')).toContain('Case: ILUMA i');
    expect(page.text('device-pane')).toContain('Holder: ILUMA');
    expect(document.getElementById('case-select')).toBeNull();
    expect(document.getElementById('holder-select')).toBeNull();
    expect(document.getElementById('flexpuff')).toBeNull();
    expect(document.getElementById('battery')).toBeNull();
    expect(document.getElementById('auto-start')).toBeNull();
    expect(document.getElementById('light')).not.toBeNull();
    expect(document.getElementById('gestures')).not.toBeNull();
    expect(page.text('settings-pane')).toMatch(/Mixed holder and case/);
    expect(page.text('settings-pane')).toContain('Not on the ILUMA holder: FlexPuff, FlexBattery, auto start.');

    page = open({ components: { holder: 'iluma-i', charger: 'iluma' } });
    page.button('Connect (BT)').click();
    await page.settle();
    expect(page.text('device-pane')).toContain('Case: ILUMA');
    expect(page.text('device-pane')).toContain('Holder: ILUMA i');
    expect(document.getElementById('flexpuff')).not.toBeNull();
    expect(document.getElementById('battery')).not.toBeNull();
    expect(document.getElementById('auto-start')).not.toBeNull();
  });

  it('hides what the model lacks and says so', async () => {
    const page = open();
    page.button('ILUMA ONE').click();
    await page.settle();
    const settings = page.text('settings-pane');
    expect(document.getElementById('flexpuff')).toBeNull();
    expect(document.getElementById('battery')).toBeNull();
    expect(document.getElementById('light')).not.toBeNull();
    expect(settings).toMatch(/Not on ILUMA ONE: FlexPuff, FlexBattery, auto start, smart gesture\./);
    expect(settings).not.toMatch(/Charging starts/);
    expect(settings).toMatch(/Heating starts/);
    expect(page.text('device-pane')).not.toMatch(/holder/);
  });

  it('saves a real device under a label from the form', async () => {
    const page = open();
    page.button('Connect (BT)').click();
    await page.settle();

    const input = document.getElementById('save-label') as HTMLInputElement;
    const form = input.closest('form');
    form?.dispatchEvent(new Event('submit', { cancelable: true }));
    await page.settle();
    expect(page.printed().some((line) => line.startsWith('iqos> device save'))).toBe(false);

    // A label with a space is refused, not quietly cut down to its first word.
    input.value = 'my phone';
    form?.dispatchEvent(new Event('submit', { cancelable: true }));
    await page.settle();
    expect(page.printed()).toContain('The label must not contain spaces');

    input.value = '  minera ';
    form?.dispatchEvent(new Event('submit', { cancelable: true }));
    await page.settle();
    expect(page.printed()).toContain('Saved device label: minera');
    expect(JSON.parse(page.storage.get(STORAGE_KEY) ?? '{}').devices.minera).toMatchObject({ id: 'ble-1' });
  });

  it('keeps what is being typed in the save form while readings arrive', async () => {
    const page = open();
    page.button('Connect (BT)').click();
    await page.settle();

    const input = document.getElementById('save-label') as HTMLInputElement;
    input.value = 'half-typed';
    page.button('Refresh').click();
    await page.settle();
    expect(document.getElementById('save-label')).toBe(input);
    expect(input.value).toBe('half-typed');
  });

  it('has no save form for the simulated device', async () => {
    await connectedPage();
    expect(document.getElementById('save-label')).toBeNull();
  });

  it('refuses to bind the same page twice, and leaves it as it was', () => {
    const page = open();
    expect(() => mount(page.app)).toThrow(/already mounted/);
    expect(document.querySelectorAll('#demo-button')).toHaveLength(1);
    expect(document.querySelectorAll('.card-lead')).toHaveLength(1);
    expect(document.querySelectorAll('.model-tile')).toHaveLength(6);
    expect(document.querySelectorAll('#mascot canvas')).toHaveLength(1);
  });

  it('binds a fresh page after an earlier one', () => {
    open();
    expect(() => open()).not.toThrow();
  });

  it('fails loudly when the page skeleton is not what the code expects', () => {
    document.body.innerHTML = BODY.replace('id="toasts"', 'id="elsewhere"');
    const app = new App({
      storage: { getItem: () => null, setItem: () => undefined },
      bluetooth: null,
      version: '0',
    });
    expect(() => mount(app)).toThrow(/#toasts/);
  });

  it('offers a model picker when the name is not recognised', async () => {
    const page = open();
    const app = page.app;
    const device = new SimulatedDevice({ name: 'IQOS3_AABBCC' });
    // Reach in through the simulator path with an unrecognisable name.
    vi.spyOn(app, 'demo').mockImplementation(async () => {
      const attach = (app as unknown as { attach: (link: unknown, generation: number) => Promise<void> }).attach;
      const generation = ++(app as unknown as { generation: number }).generation;
      const hooks = (app as unknown as { hooks: (generation: number) => object }).hooks(generation);
      await attach.call(app, openSimulatedLink(device, hooks, 200), generation);
    });
    await page.run('demo');

    expect(page.text('device-pane')).toMatch(/does not say which model this is/);
    expect(page.text('settings-pane')).toMatch(/Settings appear once the model is known\./);
    // Find My IQOS needs no model, so it is there from the start.
    expect([...document.querySelectorAll('.feature')].map((feature) => feature.id)).toEqual(['find']);
    page.button('ILUMA PRIME').click();
    await page.settle();
    expect(page.text('title-device')).toBe('simulated ILUMA PRIME');
    expect(document.querySelector('#device-pane .options')).toBeNull();
    expect(page.text('settings-pane')).not.toMatch(/Settings appear once/);
    expect(page.button('High')).toBeDefined();
  });
});

describe('toasts', () => {
  it('says what a control did', async () => {
    const page = await connectedPage();
    expect(toastText()).toMatch(/^Connected to a simulated ILUMA i/);

    page.button('Low').click();
    await page.settle();
    expect(toastText()).toBe('Brightness set to low');
    expect(document.querySelector('.toast')?.classList.contains('error')).toBe(false);
  });

  it('reports a failure in its own colour, without the prefix', async () => {
    const page = await connectedPage();
    vi.spyOn(page.app.session().iqos, 'lock').mockRejectedValue(new Error('the device said no'));
    page.button('Locked').click();
    await page.settle();
    expect(toastText()).toBe('the device said no');
    expect(document.querySelector('.toast')?.classList.contains('error')).toBe(true);
  });

  it('stays quiet about output too long for one line', async () => {
    const page = await connectedPage();
    document.getElementById('toasts')?.replaceChildren();
    page.button('Read diagnosis').click();
    await page.settle();
    expect(toastText()).toBe('');
  });

  it('shows both a failed and a succeeding control clicked together', async () => {
    const page = await connectedPage();
    document.getElementById('toasts')?.replaceChildren();
    vi.spyOn(page.app.session().iqos, 'lock').mockRejectedValue(new Error('the device said no'));
    page.button('Locked').click();
    page.button('Low').click();
    await page.settle();
    const items = [...document.querySelectorAll('#toasts .toast')].map((item) => item.textContent);
    expect(items).toEqual(['the device said no', 'Brightness set to low']);
  });

  it('shows a read-back note instead of staying silent', async () => {
    const page = await connectedPage();
    document.getElementById('toasts')?.replaceChildren();
    vi.spyOn(page.app.session().iqos, 'readBrightness').mockRejectedValue(new Error('GATT failed'));
    page.button('Low').click();
    await page.settle();
    const items = [...document.querySelectorAll('#toasts .toast')].map((item) => item.textContent);
    expect(items).toEqual(['Brightness set to low', 'Written, but reading it back failed: GATT failed']);
  });

  it('shows an answer for every control clicked while the first is still queued', async () => {
    const page = await connectedPage();
    document.getElementById('toasts')?.replaceChildren();
    page.button('Low').click();
    page.button('High').click();
    await page.settle();
    const items = [...document.querySelectorAll('#toasts .toast')].map((item) => item.textContent);
    expect(items).toEqual(['Brightness set to low', 'Brightness set to high']);
  });

  it('clears a toast after a few seconds', async () => {
    const page = await connectedPage();
    vi.useFakeTimers();
    page.button('Low').click();
    await vi.advanceTimersByTimeAsync(100);
    expect(toastText()).toBe('Brightness set to low');
    await vi.advanceTimersByTimeAsync(4000);
    expect(toastText()).toBe('');
    vi.useRealTimers();
  });
});

describe('session log', () => {
  it('copies what the controls sent and what came back', async () => {
    const page = await connectedPage();
    page.button('Low').click();
    await page.settle();

    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    const copy = page.button('Copy session log');
    copy.click();
    await Promise.resolve();
    await Promise.resolve();
    expect(writeText).toHaveBeenCalledOnce();
    const text = String(writeText.mock.calls[0]?.[0]);
    expect(text).toMatch(/^IGOOSE 1\.2\.3 session log\n/);
    expect(text).toMatch(/iqos> brightness low\nBrightness set to low/);
    expect(text).toMatch(/\d\d:\d\d:\d\d\.\d{3} TX 00 C0 /);
    expect(text).toMatch(/ RX 00 /);
    expect(copy.textContent).toBe('Copied');

    writeText.mockRejectedValue(new Error('denied'));
    copy.click();
    await Promise.resolve();
    await Promise.resolve();
    expect(copy.textContent).toBe('Copy failed');
    vi.unstubAllGlobals();
  });

  it('restores the button label after a moment', async () => {
    const page = await connectedPage();
    vi.useFakeTimers();
    vi.stubGlobal('navigator', { clipboard: { writeText: vi.fn().mockResolvedValue(undefined) } });
    const copy = page.button('Copy session log');
    copy.click();
    await vi.advanceTimersByTimeAsync(10);
    expect(copy.textContent).toBe('Copied');
    await vi.advanceTimersByTimeAsync(2000);
    expect(copy.textContent).toBe('Copy session log');
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('says Copy failed when the Clipboard API is unavailable', async () => {
    const page = await connectedPage();
    vi.stubGlobal('navigator', {});
    vi.useFakeTimers();
    const copy = page.button('Copy session log');
    copy.click();
    expect(copy.textContent).toBe('Copy failed');
    await vi.advanceTimersByTimeAsync(2000);
    expect(copy.textContent).toBe('Copy session log');
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('formats times, flagged frames and an empty session as text', () => {
    const at = new Date(2026, 0, 2, 3, 4, 5, 6).getTime();
    expect(formatTime(at)).toBe('03:04:05.006');
    expect(
      wireText([
        { id: 1, at, direction: 'tx', hex: '00 C0' },
        { id: 2, at, direction: 'stray', hex: '00 08', note: 'no request is waiting for this frame' },
      ]),
    ).toBe('03:04:05.006 TX 00 C0\n03:04:05.006 ?? 00 08  ; no request is waiting for this frame');
    expect(sessionLog({ console: [], wire: [] }, '9.9.9')).toBe(
      'IGOOSE 9.9.9 session log\n\n== Commands ==\n(none)\n\n== Frames ==\n(none)\n',
    );
  });
});

describe('dot screens', () => {
  it('samples a scene row by row and holds every level to 0..1', () => {
    const levels = sample((column, row) => column - row, 3, 2, 0);
    expect([...levels]).toEqual([0, 1, 1, 0, 0, 1]);
  });

  it('paints every lit pixel in the canvas colour and leaves empty cells alone', () => {
    const canvas = fakeCanvas();
    vi.spyOn(window, 'getComputedStyle').mockReturnValue({ color: 'rgb(10, 20, 30)' } as CSSStyleDeclaration);
    const screen = createDotScreen(2, 1, (column) => column);
    expect(screen.element.width).toBe(screen.element.height * 2);
    screen.paint(0);
    expect(canvas.inks()).toEqual(['rgba(10, 20, 30, 1.000)']);

    // A new scene repaints at once; an empty scene puts no ink down.
    vi.restoreAllMocks();
    const fallback = fakeCanvas();
    const plain = createDotScreen(1, 1, () => 1);
    plain.show(() => 0);
    expect(fallback.frames()).toBe(1);
    expect(fallback.inks()).toEqual([]);
    vi.restoreAllMocks();
  });

  it('moves the pictures on the page unless reduced motion is requested', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    const moving = fakeCanvas();
    open();
    const first = moving.frames();
    expect(first).toBeGreaterThan(0);
    await vi.advanceTimersByTimeAsync(500);
    // The mascot and the six model tiles are all on the page.
    expect(moving.frames()).toBeGreaterThan(first + 20);
    vi.restoreAllMocks();

    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduced-motion') }));
    const still = fakeCanvas();
    open();
    const frames = still.frames();
    await vi.advanceTimersByTimeAsync(500);
    expect(still.frames()).toBe(frames);
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('repaints only what is on the page and in view, and can be stopped', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    let report: (entries: { target: Element; isIntersecting: boolean }[]) => void = () => undefined;
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(callback: typeof report) {
          report = callback;
        }
        observe(): void {}
      },
    );
    const canvas = fakeCanvas();
    const stage = createStage();
    const screen = stage.screen('one', 2, 2, () => 1);
    // Asking again by name hands back the same screen with the new scene.
    expect(stage.screen('one', 2, 2, () => 0)).toBe(screen);
    expect(stage.screen('one', 3, 2, () => 0)).not.toBe(screen);
    const fresh = stage.screen('one', 3, 2, () => 0);
    stage.start();
    stage.start();

    const painted = canvas.frames();
    await vi.advanceTimersByTimeAsync(300);
    expect(canvas.frames()).toBe(painted); // not in the document yet

    document.body.replaceChildren(fresh.element);
    await vi.advanceTimersByTimeAsync(300);
    const visible = canvas.frames();
    expect(visible).toBeGreaterThan(painted);

    report([{ target: fresh.element, isIntersecting: false }]);
    await vi.advanceTimersByTimeAsync(300);
    expect(canvas.frames()).toBe(visible);

    report([{ target: fresh.element, isIntersecting: true }]);
    await vi.advanceTimersByTimeAsync(300);
    const again = canvas.frames();
    expect(again).toBeGreaterThan(visible);

    stage.stop();
    stage.stop();
    await vi.advanceTimersByTimeAsync(300);
    expect(canvas.frames()).toBe(again);
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('shows nothing, and breaks nothing, without a 2D context', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => {
      throw new Error('no canvas here');
    });
    const page = open();
    page.button('Simulator').click();
    await page.settle();
    expect(page.text('title-state')).toBe('ready');
    vi.restoreAllMocks();
  });
});

describe('pictures', () => {
  const guide = (scene: Scene, time = 1): number => lit(scene, GUIDE_COLUMNS, GUIDE_ROWS, time);
  const device = (scene: Scene, time = 1): Float32Array => sample(scene, DEVICE_COLUMNS, DEVICE_ROWS, time);

  it('keeps every sprite rectangular and within its brightness alphabet', () => {
    const allowed = new Set([' ', '.', ':', '-', '=', '+', '*', '#']);
    for (const [model, rows] of Object.entries(DEVICE_SPRITES)) {
      expect(rows, model).toHaveLength(SPRITE_ROWS);
      for (const [index, row] of rows.entries()) {
        expect(row.length, `${model}:${index}`).toBe(SPRITE_COLUMNS);
        for (const character of row) expect(allowed.has(character), `${model}:${index}:${character}`).toBe(true);
      }
    }
    expect(GOOSE_SPRITE).toHaveLength(GOOSE_ROWS);
    for (const [index, row] of GOOSE_SPRITE.entries()) {
      expect(row.length, `goose:${index}`).toBe(GOOSE_COLUMNS);
      for (const character of row) expect(allowed.has(character), `goose:${index}:${character}`).toBe(true);
    }
  });

  it('stops bobbing, takes out an IQOS and exhales smoke on the easter egg', () => {
    const at = (scene: Scene, column: number, row: number, time = 0): number =>
      sample(scene, GOOSE_COLUMNS, GOOSE_ROWS, time)[row * GOOSE_COLUMNS + column] ?? 0;
    const egg = gooseEggScene(0.2);
    // Static while puffing: the stage time does not move the goose.
    expect(sample(egg, GOOSE_COLUMNS, GOOSE_ROWS, 0)).toEqual(
      sample(egg, GOOSE_COLUMNS, GOOSE_ROWS, 0.9),
    );
    // The stick appears beside the resting goose and is held lower than the old beak-height pose.
    expect(at(gooseScene(), 22, 12)).toBe(0);
    expect(at(egg, 22, 12)).toBeGreaterThan(0);
    const held = gooseEggScene(1.2);
    expect(at(held, 22, 2)).toBe(0);
    expect(at(held, 22, 6)).toBeGreaterThan(0);
    const smoke = gooseEggScene(3.4);
    const resting = gooseScene();
    const stage = (scene: Scene, column: number, row: number): number =>
      sample(scene, GOOSE_STAGE_COLUMNS, GOOSE_ROWS, 0)[row * GOOSE_STAGE_COLUMNS + column] ?? 0;
    let puffs = 0;
    for (let row = 0; row < 5; row++) {
      for (let column = 24; column < GOOSE_STAGE_COLUMNS; column++) {
        expect(stage(resting, column, row)).toBe(0);
        if (stage(smoke, column, row) > 0) puffs++;
      }
    }
    expect(puffs).toBeGreaterThan(0);
    // The still frame used under reduced motion is non-empty and differs from rest.
    const still = sample(gooseEggScene(2.6), GOOSE_STAGE_COLUMNS, GOOSE_ROWS, 0);
    expect(still.filter((level) => level > 0).length).toBeGreaterThan(0);
    expect(still).not.toEqual(sample(resting, GOOSE_STAGE_COLUMNS, GOOSE_ROWS, 0));
    // It is not exhaled while the stick is still held or being raised.
    const early = gooseEggScene(1.2);
    for (let row = 0; row < 5; row++) {
      for (let column = 24; column < GOOSE_STAGE_COLUMNS; column++) {
        expect(stage(early, column, row)).toBe(0);
      }
    }
    // It is put back where it came from before the animation ends.
    const before = at(gooseEggScene(0), 22, 12);
    expect(before).toBeGreaterThan(0);
    expect(at(gooseEggScene(GOOSE_EGG_SECONDS - 0.05), 22, 12)).toBe(0);
  });

  it('draws the mascot goose, and it bobs', () => {
    const scene = gooseScene();
    const frame = sample(scene, GOOSE_COLUMNS, GOOSE_ROWS, 0);
    expect(frame[0]).toBe(0);
    expect(frame[frame.length - 1]).toBe(0);
    expect(frame.filter((level) => level > 0.5).length).toBeGreaterThan(100);
    expect(sample(scene, GOOSE_COLUMNS, GOOSE_ROWS, 1.8)).toEqual(frame);
    expect(sample(scene, GOOSE_COLUMNS, GOOSE_ROWS, 0.9)).not.toEqual(frame);
  });

  it('draws each supported model differently', () => {
    const view = { level: 60, finding: false };
    const pictures = KNOWN_MODELS.map((model) => device(deviceScene(model, view)).join());
    expect(new Set(pictures).size).toBe(KNOWN_MODELS.length);

    expect(deviceForm('iluma-i-one')).toEqual({ allInOne: true, wrap: false, screen: true, known: true });
    expect(deviceForm('iluma-prime')).toEqual({ allInOne: false, wrap: true, screen: false, known: true });
    expect(deviceForm('iluma')).toEqual({ allInOne: false, wrap: false, screen: false, known: true });
    expect(deviceForm('unknown').known).toBe(false);

    // An unrecognised device is an outline only, and a faint one.
    const unknown = device(deviceScene('unknown', view));
    expect(Math.max(...unknown)).toBeLessThan(0.5);
    expect(unknown.some((level) => level > 0)).toBe(true);
  });

  it('keeps the boxes still and animates the indicators on the sticks', () => {
    // The battery level no longer changes the picture: no gauge is drawn on the devices.
    for (const model of ['iluma-i', 'iluma-one'] as const) {
      expect(device(deviceScene(model, { level: 10, finding: false }), 0.5)).toEqual(
        device(deviceScene(model, { level: 100, finding: false }), 0.5),
      );
    }

    // Screens count down on ILUMA i models and on ILUMA i ONE.
    for (const model of ['iluma-i', 'iluma-i-one'] as const) {
      const scene = deviceScene(model, { level: 50, finding: false });
      expect(device(scene, 0)).not.toEqual(device(scene, 1.2));
    }

    // Single LEDs pulse on the earlier holders and on ILUMA ONE.
    for (const model of ['iluma', 'iluma-one'] as const) {
      const scene = deviceScene(model, { level: 50, finding: false });
      expect(device(scene, 0)).not.toEqual(device(scene, 0.55));
    }
  });

  it('shakes the device while it is being found', () => {
    for (const model of ['iluma-i', 'iluma-one'] as const) {
      const calm = deviceScene(model, { level: 50, finding: false });
      const found = deviceScene(model, { level: 50, finding: true });
      const top = (scene: Scene, time: number): string => [...device(scene, time).slice(0, DEVICE_COLUMNS * 6)].join();
      expect(top(calm, 0)).toBe(top(calm, 0.1));
      expect(top(found, 0)).not.toBe(top(found, 0.1));
    }
  });

  it('makes each guide picture follow its setting', () => {
    expect(guide(brightnessScene('high'))).toBeGreaterThan(guide(brightnessScene('low')));
    const unsure = brightnessScene(undefined);
    expect(guide(unsure, 0.5)).not.toBe(guide(unsure, 2.3));

    const wavesAt = (enabled: number): number =>
      Math.max(...[0.2, 0.5, 0.8, 1.1, 1.4].map((time) => guide(vibrationScene(enabled, 5, false), time)));
    expect(wavesAt(5)).toBeGreaterThan(wavesAt(1));
    expect(wavesAt(1)).toBeGreaterThan(wavesAt(0));
    expect(guide(vibrationScene(0, 5, true))).toBeGreaterThan(guide(vibrationScene(0, 5, false)));
    expect(guide(vibrationScene(3, 0, false))).toBe(guide(vibrationScene(0, 5, false)));

    // Once the stick is in, auto start heats the holder; without it, nothing glows.
    expect(guide(autoStartScene(true, false), 3)).toBeGreaterThan(guide(autoStartScene(false, false), 3));
    expect(guide(autoStartScene(undefined, true), 3)).toBeGreaterThan(guide(autoStartScene(true, false), 3));
    expect(guide(autoStartScene(true, false), 0.4)).not.toBe(guide(autoStartScene(true, false), 3));
    const waiting = sample(autoStartScene(false, false), GUIDE_COLUMNS, GUIDE_ROWS, 3.4);
    expect(waiting[8 * GUIDE_COLUMNS + 23]).toBeGreaterThan(0);

    // At the end of the count, FlexPuff has lit four more puffs.
    expect(guide(flexPuffScene(true), 6.3) - guide(flexPuffScene(false), 6.3)).toBe(8);
    expect(guide(flexPuffScene(undefined), 0.1)).toBeLessThan(guide(flexPuffScene(undefined), 3));

    const gestures = (on: boolean | null): number =>
      Math.max(...[0.5, 0.85, 1.2].map((time) => guide(gestureScene(on, false), time)));
    expect(gestures(true)).toBeGreaterThan(gestures(false));
    expect(gestures(null)).toBe(gestures(true));
    expect(guide(gestureScene(true, true), 2.5)).toBeGreaterThan(guide(gestureScene(true, false), 2.5));

    const performance = guide(batteryScene('performance', false));
    const paused = guide(batteryScene('performance', true));
    const eco = guide(batteryScene('eco', true));
    expect(performance).toBeGreaterThan(paused);
    expect(paused).toBeGreaterThan(eco);
    const unread = batteryScene(undefined, undefined);
    expect(guide(unread, 0.2)).not.toBe(guide(unread, 3));

    expect(guide(lockScene(true))).toBeGreaterThan(guide(lockScene(false)));
    const either = lockScene(null);
    expect(sample(either, GUIDE_COLUMNS, GUIDE_ROWS, 0.4)).not.toEqual(
      sample(either, GUIDE_COLUMNS, GUIDE_ROWS, 2.2),
    );

    const rings = (finding: boolean): number =>
      Math.max(...[0.3, 0.6, 0.9, 1.2].map((time) => guide(findScene(finding), time)));
    expect(rings(true)).toBeGreaterThan(rings(false));
  });

  it('redraws the picture when its setting changes on the page', async () => {
    const canvas = fakeCanvas();
    const page = await connectedPage();
    const before = canvas.frames();
    page.button('Start vibrating').click();
    await page.settle();
    // The find picture and the device both change, without the stage running.
    expect(canvas.frames()).toBeGreaterThan(before + 1);
    vi.restoreAllMocks();
  });
});
