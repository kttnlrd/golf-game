// The keyboard hints by context (course item 8): a Casual putt has no accuracy tap.
import { describe, expect, it } from 'vitest';
import { keyHints, titleHints } from '../../src/ui/hints';

describe('key hints', () => {
  it('a full shot: power, release, accuracy; no putt view', () => {
    const h = keyHints('address', false, false);
    expect(h).toContain('tap Space for accuracy');
    expect(h).not.toContain('putt view');
  });
  it('a Casual putt is one press: no accuracy tap', () => {
    const h = keyHints('address', true, true);
    expect(h).toContain('release to putt');
    expect(h).not.toMatch(/accuracy|tap/i);
    expect(h).toContain('V putt view');
  });
  it('a Real putt keeps the accuracy tap', () => {
    expect(keyHints('address', true, false)).toContain('tap Space for accuracy');
  });
  it('the flyover and the walk say how to skip; in flight there is nothing to press', () => {
    expect(keyHints('flyover', false, false)).toMatch(/skip the flyover/);
    expect(keyHints('walk', false, false)).toMatch(/Enter to skip the walk/);
    expect(keyHints('other', false, false)).toBe('');
  });
  it('the title line follows the difficulty', () => {
    expect(titleHints(true)).toContain('putts: hold and release');
    expect(titleHints(false)).not.toContain('hold and release');
  });
});
