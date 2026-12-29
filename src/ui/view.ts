/** Binds the page to the app: draws state, forwards input. */
import type { App } from '../app/app';
import type { AppState, ConsoleLine } from '../app/state';
import type { Translate } from '../i18n/i18n';
import { type MessageRef, render } from '../i18n/message';
import type { MessageKey } from '../i18n/messages/en';
import { byId, h, redraw } from './dom';
import { bindLanguage, dropLanguageParameter } from './language';
import { STILL_TIME, type Scene, createStage } from './dots';
import { sessionLog } from './log';
import { commitMemory, createPaneUi, resetPaneUi } from './pane-parts';
import { devicePane, modelName, modelTiles, saveForm, savedDevices } from './panes';
import {
  GOOSE_EGG_SECONDS,
  GOOSE_ROWS,
  GOOSE_STAGE_COLUMNS,
  gooseEggScene,
  gooseScene,
} from './scenes';
import { settingsPane } from './settings-pane';
import { applyStaticText } from './static';

/** What to say where Bluetooth cannot be used. `null` where it can. */
const SUPPORT_NOTICE: Record<AppState['support'], MessageKey | null> = {
  ok: null,
  unsupported: 'notice.unsupported',
  insecure: 'notice.insecure',
};

/** Which parts of the state each region depends on. */
const DEVICE_KEYS = ['device', 'battery', 'status', 'diagnosis', 'finding', 'i18n'] as const;
const SETTINGS_KEYS = [
  'device',
  'brightness',
  'vibration',
  'flexpuff',
  'flexbattery',
  'autostart',
  'smartGesture',
  'locked',
  'finding',
  'i18n',
] as const;

const TOAST_MS = 3600;
/** Wide enough for the device card and the settings to sit side by side. */
const WIDE_LAYOUT = '(min-width: 960px)';

/**
 * Whether a console line is about choosing the page's language. Such a line
 * is printed beside the command queue, so it can land among the answers to a
 * command that is still running. It is not one of them.
 */
function aboutLanguage(line: ConsoleLine): boolean {
  const message = line.message;
  if (message === undefined) return false;
  if (message.key === 'result.language') return true;
  const detail = message.params?.['detail'];
  return typeof detail === 'object' && (detail as MessageRef).key === 'error.languageUnavailable';
}

function changed(state: AppState, previous: AppState | null, keys: readonly (keyof AppState)[]): boolean {
  return previous === null || keys.some((key) => state[key] !== previous[key]);
}

type TitleState = 'connecting' | 'vibrating' | 'working' | 'ready' | 'idle';

/** What the page is doing. The name is also what the stylesheet reads, so it is not translated. */
function titleState(state: AppState): TitleState {
  if (state.phase === 'connecting') return 'connecting';
  if (state.finding) return 'vibrating';
  if (state.busy > 0) return 'working';
  return state.phase === 'connected' ? 'ready' : 'idle';
}

function titleDevice(state: AppState, t: Translate): string {
  const device = state.device;
  if (device === null) return t('bar.notConnected');
  const label = device.label === undefined ? '' : ` [${device.label}]`;
  const model = modelName(t, device.model);
  return `${device.kind === 'simulated' ? t('bar.simulated', { model }) : model}${label}`;
}

/**
 * Bind the page to `app`. A page is bound once: binding adds listeners and a
 * few elements, so a second call is refused before it touches anything.
 */
export function mount(app: App): void {
  const main = byId('main');
  if (main.dataset['mounted'] !== undefined) throw new Error('this page is already mounted');
  const bar = byId('bar');
  const intro = byId('intro');
  const workspace = byId('workspace');
  const titleDeviceElement = byId('title-device');
  const titleStateElement = byId('title-state');
  const supportNotice = byId('support-notice');
  const connectButton = byId('connect-button', HTMLButtonElement);
  const connectUsbButton = byId('connect-usb-button', HTMLButtonElement);
  const connectAllButton = byId('connect-all-button', HTMLButtonElement);
  const savedContainer = byId('saved-devices');
  const deviceContainer = byId('device-pane');
  const saveContainer = byId('save-pane');
  const settingsContainer = byId('settings-pane');
  const toasts = byId('toasts');
  const languageSelect = byId('language', HTMLSelectElement);

  byId('version').textContent = app.version;

  // Every picture on the page is a pixel screen on one stage.
  const stage = createStage();
  const mascot = byId('mascot');
  const GOOSE_CLICK_WINDOW_MS = 1500;
  const GOOSE_STILL_ELAPSED = 2.6;
  const GOOSE_STILL_MS = 2000;
  let gooseClicks = 0;
  let gooseClickTimer: ReturnType<typeof setTimeout> | null = null;
  let gooseEggTimer: ReturnType<typeof setTimeout> | null = null;
  let gooseEggAt: number | null = null;
  let gooseTime = STILL_TIME;
  const restingGoose = gooseScene();
  const mascotScene: Scene = (column, row, time) => {
    gooseTime = time;
    if (gooseEggAt === null) return restingGoose(column, row, time);
    const elapsed = time - gooseEggAt;
    if (elapsed >= GOOSE_EGG_SECONDS) return restingGoose(column, row, time);
    return gooseEggScene(elapsed)(column, row, time);
  };
  const mascotScreen = stage.screen('mascot', GOOSE_STAGE_COLUMNS, GOOSE_ROWS, mascotScene);
  mascot.replaceChildren(mascotScreen.element);
  const endGooseEgg = (): void => {
    if (gooseEggTimer !== null) {
      clearTimeout(gooseEggTimer);
      gooseEggTimer = null;
    }
    gooseEggAt = null;
    delete mascot.dataset['egg'];
    mascotScreen.show(mascotScene);
  };
  const resetGooseClicks = (): void => {
    if (gooseClickTimer !== null) {
      clearTimeout(gooseClickTimer);
      gooseClickTimer = null;
    }
    gooseClicks = 0;
  };
  /// The dataset hook is for tests and styling; the stage paints the frames.
  const startGooseEgg = (): void => {
    resetGooseClicks();
    gooseEggAt = gooseTime - (stage.reducedMotion ? GOOSE_STILL_ELAPSED : 0);
    mascot.dataset['egg'] = 'puffing';
    mascotScreen.paint(gooseTime);
    // The scene clock stops under reduced motion, so the egg ends on wall time.
    gooseEggTimer = setTimeout(endGooseEgg, stage.reducedMotion ? GOOSE_STILL_MS : GOOSE_EGG_SECONDS * 1000);
  };
  mascot.addEventListener('click', () => {
    if (gooseEggAt !== null) return;
    gooseClicks++;
    if (gooseClickTimer !== null) {
      clearTimeout(gooseClickTimer);
      gooseClickTimer = null;
    }
    if (gooseClicks < 3) {
      gooseClickTimer = setTimeout(resetGooseClicks, GOOSE_CLICK_WINDOW_MS);
      return;
    }
    startGooseEgg();
  });
  stage.start();

  const wide = typeof matchMedia === 'function' && matchMedia(WIDE_LAYOUT).matches;
  const ui = createPaneUi(stage, wide, (button) => {
    // The language is read when each word is shown: it may change in between.
    const say = (key: MessageKey): void => {
      button.textContent = app.store.get().i18n.t(key);
    };
    const restore = (): void => {
      setTimeout(() => say('device.copyLog'), 1800);
    };
    const failed = (): void => {
      say('device.copyFailed');
      restore();
    };
    const clipboard = typeof navigator === 'undefined' ? undefined : navigator.clipboard;
    if (clipboard === undefined || typeof clipboard.writeText !== 'function') {
      failed();
      return;
    }
    try {
      void clipboard.writeText(sessionLog(app.store.get(), app.version)).then(() => {
        say('device.copied');
        restore();
      }, failed);
    } catch {
      failed();
    }
  });

  // ── Toasts ────────────────────────────────────────────────────────────────
  // Every control runs a command, and commands answer in text. The outcome of
  // a click surfaces here: any error, or a result that fits on one line.

  /** Id of the newest console line when a control was pressed, or `null`. */
  let reportFrom: number | null = null;

  const showToasts = (items: readonly { readonly text: string; readonly tone: 'out' | 'error' }[]): void => {
    if (items.length === 0) return;
    const elements = items.map(({ text, tone }) => h('p', { class: `toast ${tone}` }, text));
    toasts.replaceChildren(...elements);
    setTimeout(() => {
      for (const item of elements) if (item.parentNode === toasts) item.remove();
    }, TOAST_MS);
  };

  /** A line that carries a message is said in the page's language; any other is shown as printed. */
  const said = (line: ConsoleLine): string =>
    line.message === undefined
      ? line.text.replace(/^Error: /, '')
      : render(app.store.get().i18n.t, line.message);

  const report = (lines: readonly ConsoleLine[]): void => {
    const from = reportFrom;
    reportFrom = null;
    if (from === null) return;
    const fresh = lines.filter((line) => line.id > from);
    // Input echoes split queued commands. A command that answered on one line
    // gets its toast; a list or a diagnosis stays quiet.
    const segments: ConsoleLine[][] = [];
    let current: ConsoleLine[] = [];
    for (const line of fresh) {
      if (line.tone === 'input') {
        if (current.length > 0) segments.push(current);
        current = [];
        continue;
      }
      if (line.text === '' || aboutLanguage(line)) continue;
      current.push(line);
    }
    if (current.length > 0) segments.push(current);

    const picked = new Map<number, ConsoleLine>();
    for (const line of fresh) {
      if (line.tone === 'error' && line.text !== '' && !aboutLanguage(line)) picked.set(line.id, line);
    }
    for (const segment of segments) {
      if (segment.length === 1) {
        picked.set(segment[0]!.id, segment[0]!);
      } else if (segment.length === 2 && segment.some((line) => line.tone !== 'out')) {
        for (const line of segment) picked.set(line.id, line);
      }
    }
    showToasts(
      [...picked.values()]
        .sort((a, b) => a.id - b.id)
        .map((line) => ({ text: said(line), tone: line.tone === 'error' ? ('error' as const) : ('out' as const) })),
    );
  };

  /** The button most recently clicked inside the page's main region. */
  let pressed: HTMLButtonElement | null = null;
  main.addEventListener(
    'click',
    (event) => {
      pressed = event.target instanceof Element ? event.target.closest('button') : null;
    },
    true,
  );

  /** Run a line on behalf of a control: mark the control busy, then report. */
  const run = (line: string): void => {
    const before = app.store.get().busy;
    const newest = app.store.get().console.at(-1)?.id ?? 0;
    void app.run(line);
    // Lines that hang up never queue, so there is nothing to wait for.
    if (app.store.get().busy === before) return;
    if (reportFrom === null) reportFrom = newest;
    pressed?.classList.add('is-waiting');
    pressed = null;
  };

  // ── Controls that are always on the page ──────────────────────────────────

  // Choosing a language does not queue, so nothing waits on it and a choice
  // that works needs no toast: the page itself is the answer. One that fails
  // leaves the page as it was, and that has to be said.
  bindLanguage(languageSelect, async (locale, latest) => {
    const newest = app.store.get().console.at(-1)?.id ?? 0;
    await app.run(`lang ${locale}`);
    // Overtaken by a later choice: the app dropped this one without a word,
    // and the select and any failure are the later one's to settle.
    if (!latest()) return;
    const state = app.store.get();
    languageSelect.value = state.i18n.locale;
    const failure = state.console.find((line) => line.id > newest && line.tone === 'error' && aboutLanguage(line));
    if (failure !== undefined) showToasts([{ text: said(failure), tone: 'error' }]);
  });

  connectButton.addEventListener('click', () => run('connect'));
  connectUsbButton.addEventListener('click', () => run('connect usb'));
  connectAllButton.addEventListener('click', () => run('connect --all'));

  // The simulator's controls exist only in builds that carry the simulator.
  // They carry the same attribute as the words in index.html, so they are
  // filled, and filled again when the language changes, along with those.
  const tiles = byId('model-tiles');
  let demoButton: HTMLButtonElement | null = null;
  if (app.canSimulate) {
    demoButton = h('button', {
      class: 'button',
      attrs: { type: 'button', id: 'demo-button', 'data-i18n': 'page.demo' },
      on: { click: () => run('demo') },
    });
    connectButton.after(demoButton);
    tiles.before(h('p', { class: 'card-lead', attrs: { 'data-i18n': 'page.demoLead' } }));
  }

  // ── Drawing ───────────────────────────────────────────────────────────────

  const draw = (state: AppState, previous: AppState | null): void => {
    const connected = state.phase === 'connected';
    const { t } = state.i18n;

    // First, because it also resets the few elements that the blocks below
    // then write over with the state of the moment.
    if (changed(state, previous, ['i18n'])) {
      document.documentElement.lang = state.i18n.locale;
      languageSelect.value = state.i18n.locale;
      // Only after a choice made here: the address that opened the page keeps its `?lang=`.
      if (previous !== null) dropLanguageParameter();
      applyStaticText(document, t);
      redraw(tiles, modelTiles(stage, app.canSimulate ? run : null, t));
    }

    if (changed(state, previous, ['phase', 'i18n', 'connectingTransport'])) {
      intro.hidden = connected;
      workspace.hidden = !connected;
      if (!connected && changed(state, previous, ['phase'])) resetPaneUi(ui);
    }

    // A command is starting: readings that differ from now on are news.
    if (previous !== null && previous.busy === 0 && state.busy > 0) commitMemory(ui.memory);

    if (changed(state, previous, ['support', 'hidSupport', 'i18n', 'phase', 'connectingTransport'])) {
      const notices: string[] = [];
      const bluetoothNotice = SUPPORT_NOTICE[state.support];
      if (bluetoothNotice !== null) notices.push(t(bluetoothNotice));
      if (state.hidSupport === 'unsupported') notices.push(t('error.noWebHid'));
      else if (state.hidSupport === 'insecure') notices.push(t('error.insecureUsb'));
      supportNotice.textContent =
        notices.length === 0
          ? ''
          : `${notices.join(' ')}${app.canSimulate ? t('notice.simulatorStillWorks') : ''}`;
      supportNotice.hidden = notices.length === 0;

      const connecting = state.phase === 'connecting';
      connectButton.textContent = t(state.connectingTransport === 'ble' ? 'page.connecting' : 'page.connect');
      connectUsbButton.textContent = t(
        state.connectingTransport === 'usb' ? 'page.connecting' : 'page.connectUsb',
      );
      connectButton.disabled = connecting || state.support !== 'ok';
      connectAllButton.disabled = connecting || state.support !== 'ok';
      connectUsbButton.disabled = connecting || state.hidSupport !== 'ok';
      if (demoButton !== null) demoButton.disabled = connecting;
    }

    if (previous !== null && previous.phase !== state.phase) {
      const movedView = connected || previous.phase === 'connected';
      if (movedView) {
        // Moving between the intro and the workspace removes whatever had
        // focus, so start at the top of the view that just appeared.
        main.focus({ preventScroll: true });
        if (typeof window.scrollTo === 'function') window.scrollTo(0, 0);
      } else if (previous.phase === 'connecting' && state.phase === 'idle') {
        // The button pressed to connect was disabled during the attempt, so
        // give focus back to it instead of leaving it on <body>.
        const target = previous.connectingTransport === 'usb' ? connectUsbButton : connectButton;
        (target.disabled ? main : target).focus({ preventScroll: true });
      }
    }

    if (changed(state, previous, ['phase', 'device', 'busy', 'finding', 'i18n'])) {
      titleDeviceElement.textContent = titleDevice(state, t);
      titleStateElement.textContent = t(`bar.state.${titleState(state)}`);
      titleStateElement.dataset['state'] = titleState(state);
      bar.dataset['busy'] = String(state.busy > 0 || state.phase === 'connecting');
      workspace.dataset['finding'] = String(state.finding);
    }

    if (changed(state, previous, ['book', 'phase', 'i18n', 'support', 'connectingTransport'])) {
      redraw(savedContainer, connected ? [] : savedDevices(state, run));
    }
    // The save form lives outside the device pane so that a reading arriving
    // mid-keystroke does not rebuild the field the user is typing in.
    if (changed(state, previous, ['device', 'i18n'])) {
      const device = state.device;
      // A change of language redraws the form too; what was being typed into it stays.
      const labelField = (): HTMLInputElement | null => document.querySelector<HTMLInputElement>('#save-label');
      const typed = previous?.device === device ? labelField()?.value : undefined;
      redraw(saveContainer, device?.kind === 'ble' ? [saveForm(device, run, t)] : []);
      const field = labelField();
      if (field !== null && typed !== undefined) field.value = typed;
    }
    if (changed(state, previous, DEVICE_KEYS)) {
      redraw(deviceContainer, devicePane(state, run, ui));
    }
    if (changed(state, previous, SETTINGS_KEYS)) {
      redraw(settingsContainer, settingsPane(state, run, ui));
    }
    // The queue has drained: release the controls and say how it went.
    if (previous !== null && previous.busy > 0 && state.busy === 0) {
      for (const waiting of main.querySelectorAll('.is-waiting')) waiting.classList.remove('is-waiting');
      report(state.console);
    }
  };

  app.store.subscribe(draw);
  draw(app.store.get(), null);
  main.dataset['mounted'] = '';
  // The page is in the visitor's language now: uncover it (see `data-boot` in the stylesheet).
  document.documentElement.removeAttribute('data-boot');
}
