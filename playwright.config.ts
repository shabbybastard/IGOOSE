import { defineConfig, devices } from '@playwright/test';
import { liveTarget } from './e2e/target';

const HOST = '127.0.0.1';
const PORT = 4173;

/**
 * End-to-end tests run against the built site, so they exercise the real
 * Content-Security-Policy and the simulator that ships in every build. No
 * Bluetooth hardware is involved.
 *
 * `SPHERE_URL=https://… pnpm e2e` points the tests at a site that is already
 * being served instead: nothing is built, the production-build tests run
 * against that address, and `live.spec.ts` checks what only a real host can
 * show.
 *
 * `PW_CHANNEL=chrome` uses the installed Google Chrome instead of
 * Playwright's own Chromium download.
 *
 * Chromium on Linux ships with Web Bluetooth switched off, and a page without
 * it has no "Connect a device" button to test. The browser is started with
 * the feature on, which changes nothing where it is on already.
 */
const WEB_BLUETOOTH = '--enable-features=WebBluetooth';
const channel = process.env['PW_CHANNEL'];
const live = liveTarget(process.env['SPHERE_URL']);
// Each run builds and serves its own copy. A server left on this port is an
// error, not a shortcut: it could be serving an older build.
const reuseExistingServer = false;

const desktop = { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 900 } };
const phone = { ...devices['Pixel 7'] };
const local = { baseURL: `http://${HOST}:${PORT}/` };

const localProjects = [
  {
    name: 'desktop',
    testMatch: ['release.spec.ts', 'simulator.spec.ts', 'shots.spec.ts'],
    use: { ...desktop, ...local },
  },
  {
    name: 'phone',
    testMatch: ['release.spec.ts', 'simulator.spec.ts', 'shots.spec.ts'],
    use: { ...phone, ...local },
  },
];

const localServers = [
  {
    command: `pnpm build && pnpm exec vite preview --port ${PORT} --strictPort --host ${HOST}`,
    url: local.baseURL,
    reuseExistingServer,
    timeout: 60_000,
  },
];

const LIVE_SPECS = ['release.spec.ts', 'live.spec.ts'];
const liveProjects = (baseURL: string) => [
  { name: 'desktop-live', testMatch: LIVE_SPECS, use: { ...desktop, baseURL } },
  { name: 'phone-live', testMatch: LIVE_SPECS, use: { ...phone, baseURL } },
];

export default defineConfig({
  testDir: 'e2e',
  outputDir: 'e2e/.results',
  fullyParallel: true,
  forbidOnly: process.env['CI'] !== undefined,
  retries: 0,
  reporter: [['list']],
  use: {
    trace: 'retain-on-failure',
    launchOptions: { args: [WEB_BLUETOOTH] },
    ...(channel === undefined ? {} : { channel }),
  },
  projects: live === null ? localProjects : liveProjects(live.baseURL),
  ...(live === null ? { webServer: localServers } : {}),
});
