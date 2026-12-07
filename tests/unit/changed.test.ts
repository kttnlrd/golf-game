// The golden scenarios a fix changed on purpose (see changed.ts for which and why), checked
// against their new values.
import { describe, expect, it } from 'vitest';
import { CHANGED, NEW_VALUES } from './changed';
import { loadRebuild } from './rebuild';
import { runScenarios } from './scenarios';

const plain = (v: unknown) => JSON.parse(JSON.stringify(v));

describe('golden scenarios changed by the fixes', () => {
  const got = plain(runScenarios(loadRebuild()));
  for (const [key, indices] of Object.entries(CHANGED))
    for (const i of indices)
      it(`${key}[${i}] has its new value`, () => {
        expect(got[key][i]).toEqual(NEW_VALUES[key][i]);
      });
});
