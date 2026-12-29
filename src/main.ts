import './styles.css';
import { App } from './app/app';
import { bootI18n } from './i18n/i18n';
import { LOCALE_PARAMETER, LOCALE_STORAGE_KEY } from './i18n/locales';
import type { KeyValueStore } from './storage/devices';
import { createSimulator } from './transport/simulator';
import { createBluetoothGateway } from './transport/web-bluetooth';
import { createHidGateway } from './transport/web-hid';
import { mount } from './ui/view';

/** `localStorage` can throw on access when storage is blocked; fall back to memory. */
function openStorage(): KeyValueStore {
  try {
    const storage = window.localStorage;
    storage.getItem('sphere.probe');
    return storage;
  } catch {
    const memory = new Map<string, string>();
    return {
      getItem: (key) => memory.get(key) ?? null,
      setItem: (key, value) => void memory.set(key, value),
    };
  }
}

// The simulator ships in every build, including the deployed site.
const simulator = createSimulator();

const storage = openStorage();

// The address asks first (`?lang=ja`), then what was chosen here before, then
// the browser. Opening the page from a link does not save that link's language.
const i18n = await bootI18n({
  query: new URLSearchParams(window.location.search).get(LOCALE_PARAMETER),
  saved: storage.getItem(LOCALE_STORAGE_KEY),
  preferred: navigator.languages ?? [],
});

const app = new App({
  storage,
  bluetooth: createBluetoothGateway(),
  hid: createHidGateway(),
  simulator,
  version: __APP_VERSION__,
  i18n,
});

mount(app);

// Closing the tab drops the link; say so to the device rather than timing out.
window.addEventListener('pagehide', () => {
  if (app.store.get().phase === 'connected') void app.disconnect().catch(() => undefined);
});
