// The version and build (io 3): Vite's define puts package.json's version and the commit with
// the build date in; error text carries both.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { APP_VERSION, BUILD, errorText, versionText } from '../../src/version';

describe('version', () => {
  it('is package.json\'s version, 0.9.0 or later', () => {
    expect(APP_VERSION).toBe(JSON.parse(readFileSync('package.json', 'utf8')).version);
    expect(APP_VERSION).toMatch(/^0\.9\.\d+$/);
  });
  it('the build is a short hash and a date', () => {
    expect(BUILD).toMatch(/^([0-9a-f]{7,}|nogit) \d{4}-\d{2}-\d{2}$/);
    expect(versionText()).toBe(`v${APP_VERSION} · ${BUILD}`);
  });
  it('an error\'s text names the version and build', () => {
    const t = errorText('WebGL lost');
    expect(t).toContain('WebGL lost');
    expect(t).toContain(APP_VERSION);
    expect(t).toContain(BUILD);
  });
});
