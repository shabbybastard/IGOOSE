import { expect, live, scriptUrls, test } from './support';

/**
 * A deployed site, for example on GitHub Pages: `SPHERE_URL=https://… pnpm e2e`.
 * These are the checks a local preview cannot make, because they are about
 * the host: that it serves the app at its address, adds nothing of its own,
 * and keeps the page on HTTPS.
 */

test('the host adds nothing to the page', async ({ page, baseURL }) => {
  const requests: string[] = [];
  page.on('request', (request) => requests.push(request.url()));
  await page.goto('./');
  await expect(page.getByRole('button', { name: 'Connect (BT)' })).toBeVisible();

  // A host can rewrite HTML on its way out (analytics beacons, script
  // loaders, bot checks). Some of those are served from the site's own
  // origin, where the security policy would let them run.
  await expect(page.locator('script:not([src])')).toHaveCount(0);
  const scripts = await scriptUrls(page);
  expect(scripts.length).toBeGreaterThan(0);
  const assets = new URL('assets/', baseURL ?? '').href;
  for (const url of scripts) expect(url.startsWith(assets), url).toBe(true);
  for (const url of requests) expect(url, url).not.toContain('/cdn-cgi/');
});

test('is a secure context, which Web Bluetooth needs', async ({ page }) => {
  await page.goto('./');
  expect(await page.evaluate(() => window.isSecureContext)).toBe(true);
});

test('sends plain HTTP on to HTTPS', async ({ request, baseURL }) => {
  test.skip(live?.loopback !== false, 'a server on this machine speaks plain HTTP on purpose');

  const secure = new URL(baseURL ?? '');
  const response = await request.get(`http://${secure.host}${secure.pathname}`, { maxRedirects: 0 });
  expect([301, 302, 307, 308]).toContain(response.status());
  expect(new URL(response.headers()['location'] ?? '', `http://${secure.host}`).href).toBe(secure.href);
});
