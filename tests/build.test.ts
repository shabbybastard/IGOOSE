import type { ConfigEnv, UserConfig } from 'vite';
import { describe, expect, it } from 'vitest';
import config from '../vite.config';

/** Resolve the Vite config the way `vite <command> --mode <mode>` would. */
function resolve(command: ConfigEnv['command'], mode: string): UserConfig {
  if (typeof config !== 'function') throw new Error('vite.config.ts must export a function');
  return config({ command, mode }) as UserConfig;
}

describe('the production build', () => {
  it('writes to dist, under a relative base that works on a project page path', () => {
    const built = resolve('build', 'production');
    expect(built.base).toBe('./');
    expect(built.build?.outDir).toBe('dist');
  });

  it('writes the same site directory in every mode', () => {
    for (const mode of ['production', 'development', 'debug', 'staging', 'prod', 'test', 'Debug', '']) {
      expect(resolve('build', mode).build?.outDir, mode).toBe('dist');
    }
  });

  it('does not hide the simulator behind a build-time switch', () => {
    expect(resolve('build', 'production').define?.['__SIMULATOR__']).toBeUndefined();
  });
});
