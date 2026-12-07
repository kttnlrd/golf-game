// npm run perf: the timing measurements in tests/perf/ (not part of npm test: times vary
// by machine). Each prints a table; nothing is asserted on time.
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: { include: ['tests/perf/**/*.perf.ts'], testTimeout: 600_000 },
});
