// npm run build        -> dist/: the folder build, for shipping (itch.io, a website)
// npm run build:single -> dist-single/index.html: one file with everything
//                         inlined, which every check opens from disk
// Vitest reads the test block; Playwright has its own config.
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { runnerImport } from 'vite';
import { defineConfig, type Plugin } from 'vitest/config';
import { viteSingleFile } from 'vite-plugin-singlefile';
import { execSync } from 'node:child_process';

// The version (package.json) and build (short commit hash and date) the game shows: src/version.ts.
const version: string = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')).version;
function commit(): string {
  try {
    return execSync('git rev-parse --short HEAD', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return 'nogit';
  }
}
const build = `${commit()} ${new Date().toISOString().slice(0, 10)}`;

/** Checks every hole file (data/holes/*.json) against the format's schema and course rules
 * before a build: a broken hole fails the build. The dev server only warns, so the editor can
 * still open the hole to fix it. The validator is loaded through Vite's module runner, not
 * bundled into this config. */
function validateHoles(): Plugin {
  let serve = false;
  return {
    name: 'validate-holes',
    configResolved(c) {
      serve = c.command === 'serve';
    },
    async buildStart() {
      const { module: v } = await runnerImport<typeof import('./src/game/holes/validate')>(resolve(import.meta.dirname, 'src/game/holes/validate.ts'));
      const dir = resolve(import.meta.dirname, 'data/holes'),
        lines: string[] = [];
      for (const f of readdirSync(dir).filter(n => n.endsWith('.json'))) {
        const file = resolve(dir, f);
        this.addWatchFile(file);
        try {
          const issues = v.validateHole(v.parseHole(JSON.parse(readFileSync(file, 'utf8')), `data/holes/${f}`));
          if (issues.length) lines.push(v.describeIssues(`data/holes/${f}`, issues));
        } catch (e) {
          lines.push(String((e as Error).message));
        }
      }
      if (!lines.length) return;
      const text = `hole validation failed:\n${lines.join('\n')}`;
      if (serve) this.warn(text);
      else this.error(text);
    },
  };
}

export default defineConfig(({ mode }) => ({
  // Relative paths, so the build works from any folder, itch.io included.
  base: './',
  define: {
    __APP_VERSION__: JSON.stringify(version),
    __BUILD__: JSON.stringify(build),
  },
  // Assets are imported in the code (new URL('../assets/x.png', import.meta.url)),
  // so Vite hashes them and the single file inlines them. A public folder would
  // not be inlined, so there is none.
  publicDir: false,
  plugins: [validateHoles(), ...(mode === 'single' ? [viteSingleFile()] : [])],
  // The game's page only: other pages in the project (one-shots in prototypes/)
  // are not scanned for packages.
  optimizeDeps: { entries: ['index.html'] },
  build: {
    outDir: mode === 'single' ? 'dist-single' : 'dist',
    emptyOutDir: true,
  },
  test: {
    include: ['tests/unit/**/*.test.ts'],
  },
}));
