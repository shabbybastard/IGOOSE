import { existsSync, readFileSync } from 'node:fs';
import type { UserConfig } from 'vite';
import { describe, expect, it } from 'vitest';
import viteConfig, { CSP } from '../vite.config';

const read = (path: string): string => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

function productionConfig(): UserConfig {
  if (typeof viteConfig !== 'function') throw new Error('vite.config.ts must export a function');
  return viteConfig({ command: 'build', mode: 'production' }) as UserConfig;
}

describe('deployment', () => {
  const workflow = read('.github/workflows/pages.yml');

  it('ships only the production build, with the simulator in it', () => {
    const built = productionConfig();
    expect(built.build?.outDir).toBe('dist');
    expect(workflow).toMatch(/^\s+run: pnpm build$/m);
    expect(workflow).toMatch(/^\s+path: dist$/m);
  });

  it('runs on a push to main and can be started by hand', () => {
    expect(workflow).toMatch(/^\s+branches:\n\s+- main$/m);
    expect(workflow).toMatch(/^\s+workflow_dispatch:$/m);
  });

  it('waits for the same checks as CI before deploying', () => {
    expect(workflow).toMatch(/^\s+uses: \.\/\.github\/workflows\/ci\.yml$/m);
    expect(workflow).toMatch(/^\s+needs: check$/m);
  });

  it('uses the GitHub Pages actions with the permissions they need', () => {
    expect(workflow).toMatch(/^\s+pages: write$/m);
    expect(workflow).toMatch(/^\s+id-token: write$/m);
    expect(workflow).toMatch(/^\s+name: github-pages$/m);
    expect(workflow).toMatch(/uses: actions\/configure-pages@[0-9a-f]{40} /);
    expect(workflow).toMatch(/uses: actions\/upload-pages-artifact@[0-9a-f]{40} /);
    expect(workflow).toMatch(/uses: actions\/deploy-pages@[0-9a-f]{40} /);
  });

  it('pins every action in the workflow to a commit', () => {
    const uses = [...workflow.matchAll(/^\s+uses:\s+(\S+)/gm)].map((match) => match[1] ?? '');
    expect(uses.length).toBeGreaterThan(0);
    for (const action of uses) {
      if (action.startsWith('./')) continue;
      expect(action, action).toMatch(/^[^@]+@[0-9a-f]{40}$/);
    }
  });

  it('has no leftovers from the previous host deployment', () => {
    expect(existsSync(new URL('../wrangler.jsonc', import.meta.url))).toBe(false);
    expect(existsSync(new URL('../public/_headers', import.meta.url))).toBe(false);
  });

  it('tells GitHub Pages not to run Jekyll', () => {
    expect(existsSync(new URL('../public/.nojekyll', import.meta.url))).toBe(true);
  });
});

describe('site addresses', () => {
  it('uses a relative base, so a project page under /IGOOSE/ finds its assets', () => {
    expect(productionConfig().base).toBe('./');
  });

  it('serves the page and its files from the GitHub Pages project address', () => {
    const page = read('index.html');
    const meta = new Map<string, string>();
    for (const [tag] of page.matchAll(/<meta\b[^>]*>/g)) {
      const attribute = (name: string): string | undefined => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1];
      const key = attribute('property') ?? attribute('name');
      const content = attribute('content');
      if (key !== undefined && content !== undefined) meta.set(key, content);
    }
    const origin = 'https://shabbybastard.github.io/IGOOSE/';
    expect(meta.get('og:url')).toBe(origin);
    expect(meta.get('og:image')).toBe(`${origin}social-preview.png`);
  });
});

describe('the build environment', () => {
  it('pins the package manager to an exact version', () => {
    const { packageManager } = JSON.parse(read('package.json')) as { packageManager?: string };
    expect(packageManager).toMatch(/^pnpm@\d+\.\d+\.\d+$/);
  });

  it('pins the Node.js major version', () => {
    expect(read('.node-version').trim()).toMatch(/^\d+$/);
  });
});

describe('the security policy in the page', () => {
  const directives = (policy: string): Map<string, string> =>
    new Map(
      policy
        .split(';')
        .map((part) => part.trim())
        .filter(Boolean)
        .map((part) => {
          const [name = '', ...values] = part.split(/\s+/);
          return [name, values.join(' ')];
        }),
    );

  it('is self-contained and forbids network requests', () => {
    const policy = directives(CSP);
    expect(policy.get('default-src')).toBe("'none'");
    expect(policy.get('script-src')).toBe("'self'");
    expect(policy.get('style-src')).toBe("'self'");
    expect(policy.get('font-src')).toBe("'self'");
    expect(policy.get('img-src')).toBe("'self' data:");
    expect(policy.get('connect-src')).toBe("'none'");
    expect(policy.get('base-uri')).toBe("'none'");
    expect(policy.get('form-action')).toBe("'none'");
    expect(policy.get('require-trusted-types-for')).toBe("'script'");
  });

  it('leaves out frame-ancestors, which a meta tag cannot enforce', () => {
    expect(directives(CSP).has('frame-ancestors')).toBe(false);
  });
});

describe('link previews', () => {
  // A site that shows a link to this one reads these from the page's <head>.
  // It fetches them from outside, so every address must be a full one.
  const PICTURE = 'public/social-preview.png';
  const page = read('index.html');

  /** `content` of every <meta> in the page, by its `property` or `name`. */
  const meta = new Map<string, string>();
  for (const [tag] of page.matchAll(/<meta\b[^>]*>/g)) {
    const attribute = (name: string): string | undefined => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1];
    const key = attribute('property') ?? attribute('name');
    const content = attribute('content');
    if (key !== undefined && content !== undefined) meta.set(key, content);
  }

  it('show a picture that ships with the site, at the size the page states', () => {
    const png = readFileSync(new URL(`../${PICTURE}`, import.meta.url));
    expect(png.subarray(0, 8).toString('latin1')).toBe('\x89PNG\r\n\x1a\n');
    expect(meta.get('og:image:type')).toBe('image/png');
    expect(meta.get('og:image:width')).toBe(String(png.readUInt32BE(16)));
    expect(meta.get('og:image:height')).toBe(String(png.readUInt32BE(20)));
    // Wide enough for a large card, and well under the 5 MB some sites stop at.
    expect(png.readUInt32BE(16)).toBeGreaterThanOrEqual(1200);
    expect(png.length).toBeLessThan(1_000_000);
    expect(meta.get('og:image:alt') ?? '').not.toBe('');
  });

  it('ask for the large card', () => {
    expect(meta.get('twitter:card')).toBe('summary_large_image');
  });

  it('say what the page says about itself', () => {
    expect(meta.get('og:type')).toBe('website');
    expect(meta.get('og:title')).toBe(/<title>([^<]*)<\/title>/.exec(page)?.[1]);
    expect(meta.get('og:description')).toBe(meta.get('description'));
    expect(meta.get('description') ?? '').not.toBe('');
  });
});
