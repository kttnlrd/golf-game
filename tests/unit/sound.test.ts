// The recorded sounds: every group the game plays has its five Kenney variants, and every
// copied file belongs to a group (nothing unused is shipped).
import { describe, expect, it } from 'vitest';
import { groupFiles } from '../../src/audio/sound';
import { readdirSync } from 'node:fs';

const GROUPS = ['step', 'woodLight', 'woodMedium', 'grass', 'green', 'metal', 'tin', 'putter'] as const;

describe('recorded sounds', () => {
  it('each sound has five variants', () => {
    for (const g of GROUPS) expect(groupFiles(g), g).toHaveLength(5);
  });
  it('every file in assets/sounds is used', () => {
    const used = GROUPS.reduce((n, g) => n + groupFiles(g).length, 0);
    expect(readdirSync('assets/sounds').filter(f => f.endsWith('.ogg'))).toHaveLength(used);
  });
});
