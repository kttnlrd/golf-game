// The error screen's pure half (robust item 5): the first error kept, later ones counted (no
// loop), benign browser notices ignored, the details text, the fault flag. The card itself is
// checked in tests/integration/robust.spec.ts with ?fault=frame.
import { describe, expect, it } from 'vitest';
import { ErrorLatch, errorMessage, formatDetails, isBenign, parseFault } from '../../src/ui/errorScreen';

describe('error screen', () => {
  it('keeps the first error and only counts the rest', () => {
    const l = new ErrorLatch();
    expect(l.take(new TypeError('x is undefined'), 'frame', { userAgent: 'UA', state: 'address', build: 'abc123', now: new Date(0) })).toBe(true);
    for (let i = 0; i < 100; i++) expect(l.take(new Error('again'), 'frame')).toBe(false);
    expect(l.first).toMatchObject({ message: 'TypeError: x is undefined', source: 'frame', state: 'address', build: 'abc123', more: 100 });
  });

  it('the details: message, where, state, build, time, user agent, stack', () => {
    const l = new ErrorLatch();
    const e = new Error('boom');
    l.take(e, 'window error', { userAgent: 'Mozilla/5.0 Test', state: 'flight', now: new Date(Date.UTC(2026, 11, 8)) });
    const text = formatDetails(l.first!);
    expect(text).toContain('Message: Error: boom');
    expect(text).toContain('Where: window error');
    expect(text).toContain('State: flight');
    expect(text).toContain('Build: (none)');
    expect(text).toContain('Time: 2026-12-08T00:00:00.000Z');
    expect(text).toContain('User agent: Mozilla/5.0 Test');
    expect(text).toContain('Stack:\nError: boom');
  });

  it('non-Error throws still give a message', () => {
    expect(errorMessage('plain').message).toBe('plain');
    expect(errorMessage({ code: 7 }).message).toBe('{"code":7}');
    const cyclic: Record<string, unknown> = {};
    cyclic.self = cyclic;
    expect(errorMessage(cyclic).message).toBe('[object Object]');
    expect(errorMessage(undefined).message).toBe('undefined');
  });

  it('ignores the ResizeObserver notice and opaque cross-origin errors', () => {
    expect(isBenign('ResizeObserver loop completed with undelivered notifications.', null)).toBe(true);
    expect(isBenign('Script error.', null)).toBe(true);
    expect(isBenign('Script error.', new Error('x'))).toBe(false);
    expect(isBenign('TypeError: x', new Error('x'))).toBe(false);
  });

  it('the fault flag', () => {
    expect(parseFault('?fault=frame')).toBe('frame');
    expect(parseFault('?hole=2&fault=promise')).toBe('promise');
    expect(parseFault('?fault=everything')).toBeNull();
    expect(parseFault('')).toBeNull();
  });
});
