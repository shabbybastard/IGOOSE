import type { Page } from '@playwright/test';
import {
  SIMULATOR_MARKERS,
  bundleCode,
  expect,
  expectNoSidewaysScroll,
  expectSecurityPolicy,
  servedCode,
  test,
  toasts,
} from './support';

/**
 * The built site, whose simulator makes these device flows testable without
 * hardware. They run under the production security policy and bundle.
 */

async function connectSimulator(page: Page): Promise<void> {
  await page.goto('./');
  await page.getByRole('button', { name: 'Simulator' }).click();
  await expect(page.locator('#title-state')).toHaveText('ready');
}

test('carries the simulator under the same security policy', async ({ page }) => {
  await page.goto('./');
  await expectSecurityPolicy(page);
  await expect(page.getByRole('button', { name: 'Simulator' })).toBeVisible();
  await expect(page.locator('button.model-tile')).toHaveCount(6);
  await expectNoSidewaysScroll(page);

  // The simulator is part of the production bundle, as its markers show.
  const code = bundleCode('dist');
  for (const marker of SIMULATOR_MARKERS) {
    expect(code.includes(marker), `"${marker}" in the production bundle`).toBe(true);
  }

  // A deployed site is checked through its served scripts instead. That has
  // to reach a chunk nothing has loaded yet, which is where the simulator is.
  const served = await servedCode(page);
  for (const marker of SIMULATOR_MARKERS) {
    expect(served.includes(marker), `"${marker}" in the served production scripts`).toBe(true);
  }
});

test('connects to the simulated device and reads it', async ({ page }) => {
  await connectSimulator(page);
  await expect(page.locator('#intro')).toBeHidden();
  await expect(page.locator('#title-device')).toHaveText('simulated ILUMA i');

  const device = page.locator('#device-pane');
  await expect(page.locator('#battery-level')).toHaveText('85%');
  await expect(page.getByRole('img', { name: 'ILUMA i, battery 85%' })).toBeVisible();
  await expect(device).toContainText('SIMCHARGER0001');
  await expect(device).toContainText('v1.2.3.24');
  await expect(toasts(page)).toContainText('Connected to a simulated ILUMA i');
  await expectNoSidewaysScroll(page);
});

test('detects and shows the holder and case without asking', async ({ page }) => {
  await page.goto('./');
  await page.locator('#tiles-title').click();
  await page.getByRole('button', { name: 'ILUMA i', exact: true }).click();
  await expect(page.locator('#title-state')).toHaveText('ready');
  await expect(page.locator('#device-pane')).toContainText('Case: ILUMA i');
  await expect(page.locator('#device-pane')).toContainText('Holder: ILUMA i');
  await expect(page.locator('#case-select')).toHaveCount(0);
  await expect(page.locator('#holder-select')).toHaveCount(0);
  await expect(page.locator('#flexpuff')).toHaveCount(1);
  await expectNoSidewaysScroll(page);
});

test('changes settings from the controls', async ({ page }) => {
  await connectSimulator(page);

  const low = page.getByRole('button', { name: 'Low', exact: true });
  await expect(low).toHaveAttribute('aria-pressed', 'false');
  await low.click();
  await expect(low).toHaveAttribute('aria-pressed', 'true');
  // The outcome of a click is announced on the page.
  await expect(toasts(page)).toHaveText('Brightness set to low');

  const charging = page.getByRole('switch', { name: 'Charging starts' });
  await expect(charging).toBeChecked();
  await charging.click();
  await expect(charging).not.toBeChecked();
  await expect(toasts(page)).toHaveText('Vibration settings updated');

  await page.getByRole('button', { name: 'Eco' }).click();
  await expect(page.getByRole('button', { name: 'Eco' })).toHaveAttribute('aria-pressed', 'true');

  await page.getByRole('button', { name: 'Locked', exact: true }).click();
  await expect(page.locator('#settings-pane')).toContainText('Last set here: locked.');
  await expectNoSidewaysScroll(page);
});

test('vibrates until stopped, then disconnects back to the intro', async ({ page }) => {
  await connectSimulator(page);

  await page.getByRole('button', { name: 'Start vibrating' }).click();
  await expect(page.locator('#title-state')).toHaveText('vibrating');
  await page.getByRole('button', { name: 'Stop vibrating' }).click();
  await expect(toasts(page)).toHaveText('Stopped.');
  await expect(page.locator('#title-state')).toHaveText('ready');

  await page.getByRole('button', { name: 'Disconnect' }).click();
  await expect(page.locator('#intro')).toBeVisible();
  await expect(page.locator('#workspace')).toBeHidden();
  await expect(page.locator('#title-device')).toHaveText('not connected');
  await expect(page.locator('#main')).toBeFocused();
});

test('works from the keyboard alone', async ({ page, isMobile }) => {
  test.skip(isMobile, 'keyboard navigation is a desktop concern');
  await page.goto('./');

  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Skip to the controls' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('#main')).toBeFocused();

  const demo = page.getByRole('button', { name: 'Simulator' });
  await demo.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#title-state')).toHaveText('ready');
  await expect(page.locator('#main')).toBeFocused();

  const high = page.getByRole('button', { name: 'High', exact: true });
  await high.focus();
  await page.keyboard.press('Tab');
  // Brightness was "High"; the next stop is the first vibration switch.
  const heating = page.getByRole('switch', { name: 'Heating starts' });
  await expect(heating).toBeFocused();
  await page.keyboard.press('Space');
  await expect(heating).not.toBeChecked();
  // Redrawing the pane must not throw the keyboard user out of it.
  await expect(heating).toBeFocused();
});

test('shows every setting with its picture and guide, and jumps between them', async ({ page }) => {
  await connectSimulator(page);
  const features = page.locator('.feature');
  await expect(features).toHaveCount(8);
  for (const id of ['light', 'vibration', 'auto-start', 'flexpuff', 'gestures', 'battery', 'lock', 'find']) {
    const feature = page.locator(`#${id}`);
    await expect(feature.locator('canvas')).toHaveCount(1);
    await expect(feature.locator('.guide-lead')).not.toBeEmpty();
  }

  await page.getByRole('link', { name: 'Lock', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Lock', exact: true })).toBeInViewport();
  await expectNoSidewaysScroll(page);
});

test('draws the connected model, and a different one for each', async ({ page }) => {
  await page.goto('./');
  const tiles = page.locator('.model-tile');
  await expect(tiles).toHaveCount(6);

  const picture = (model: string) =>
    page
      .getByRole('img', { name: `${model}, battery 85%` })
      .locator('canvas')
      .evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL());

  await page.locator('#tiles-title').click();
  await page.getByRole('button', { name: 'ILUMA ONE', exact: true }).click();
  await expect(page.locator('#title-device')).toHaveText('simulated ILUMA ONE');
  await expect(page.locator('#flexpuff')).toHaveCount(0);
  const allInOne = await picture('ILUMA ONE');

  await page.getByRole('button', { name: 'Disconnect' }).click();
  await page.getByRole('button', { name: 'ILUMA i PRIME', exact: true }).click();
  await expect(page.locator('#title-device')).toHaveText('simulated ILUMA i PRIME');
  await expect(page.locator('#flexpuff')).toHaveCount(1);
  // A holder beside a charger is not the same drawing as a single body.
  const kit = await picture('ILUMA i PRIME');
  expect(kit.length).toBeGreaterThan(1000);
  expect(kit).not.toBe(allInOne);
});

test('keeps the simulator when the browser has no Web Bluetooth', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, 'bluetooth', { get: () => undefined });
    Object.defineProperty(Navigator.prototype, 'hid', { get: () => undefined });
  });
  await page.goto('./');
  await expect(page.locator('#support-notice')).toContainText('The simulated device still works here.');
  await expect(page.getByRole('button', { name: 'Connect (BT)' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Connect (BT)' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Connect (USB)' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Connect (USB)' })).toBeDisabled();
  await page.getByRole('button', { name: 'Simulator' }).click();
  await expect(page.locator('#title-state')).toHaveText('ready');
});

test('changing the language keeps the device connected', async ({ page }) => {
  await connectSimulator(page);
  const level = await page.locator('#battery-level').textContent();
  await page.locator('#language').selectOption('ja');
  await expect(page.locator('html')).toHaveAttribute('lang', 'ja');
  await expect(page.locator('#title-state')).toHaveAttribute('data-state', 'ready');
  await expect(page.locator('#battery-level')).toHaveText(level ?? '');
  await expect(page.locator('#device-pane [data-key="disconnect"]')).toBeVisible();
  await expect(toasts(page)).toBeEmpty();
});

for (const locale of ['de', 'sr', 'ja', 'zh-Hans', 'zh-Hant', 'ko', 'ru', 'it']) {
  test(`${locale}: the connected page fits the screen`, async ({ page }) => {
    await page.goto(`./?lang=${locale}`);
    await page.locator('#demo-button').click();
    await expect(page.locator('#title-state')).toHaveAttribute('data-state', 'ready');
    await page.evaluate(() => document.fonts.ready);
    await expectNoSidewaysScroll(page);
    await page.locator('[data-key="details-summary"]').click();
    await expectNoSidewaysScroll(page);
  });
}

/** Elements that reach past the right edge of the screen, apart from what sits in a box that scrolls. */
function pastTheEdge(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const edge = document.documentElement.clientWidth;
    return [...document.querySelectorAll('.shell *')]
      .filter((element) => element.closest('.table-scroll') === null)
      .filter((element) => {
        const box = element.getBoundingClientRect();
        return box.width > 0 && box.right > edge + 0.5;
      })
      .map((element) => `${element.tagName.toLowerCase()}${element.id === '' ? '' : `#${element.id}`}.${element.className}`);
  });
}

for (const locale of ['en', 'de', 'sr', 'ja', 'zh-Hans', 'zh-Hant', 'ko', 'ru', 'it']) {
  test(`${locale}: everything stays inside a 320px screen`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 720 });
    await page.goto(`./?lang=${locale}`);
    await expect(page.locator('main[data-mounted]')).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    expect(await pastTheEdge(page), 'on the start page').toEqual([]);
    const languageFits = await page.evaluate(() => {
      const select = document.getElementById('language') as HTMLSelectElement;
      const style = getComputedStyle(select);
      const context = document.createElement('canvas').getContext('2d');
      if (context === null) return true;
      context.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
      const text = select.options[select.selectedIndex]?.textContent ?? '';
      return select.getBoundingClientRect().width >= context.measureText(text).width + 16;
    });
    expect(languageFits, 'language switch text is not clipped').toBe(true);

    await page.locator('#demo-button').click();
    await expect(page.locator('#title-state')).toHaveAttribute('data-state', 'ready');
    await page.evaluate(() => document.fonts.ready);
    expect(await pastTheEdge(page), 'connected').toEqual([]);

    await page.locator('[data-key="details-summary"]').click();
    await expect(page.locator('.device-details')).toHaveAttribute('open', '');
    expect(await pastTheEdge(page), 'details open').toEqual([]);

    // A set of choices must also stay inside its own row, not only inside the screen.
    const choices = await page.evaluate(() =>
      [...document.querySelectorAll('.segmented')].map((element) =>
        Math.round(
          element.getBoundingClientRect().right - (element.closest('.row') as Element).getBoundingClientRect().right,
        ),
      ),
    );
    expect(Math.max(...choices), 'choices past the edge of their row, px').toBeLessThanOrEqual(0);
  });
}
