// A hole as the text of its JSON file: two-space indents, with every small object (a point,
// an ellipse, the bounds) on one line, so a file reads like the hole and diffs stay small.
// No browser in here.
import type { Hole } from '../types';

/** The order fields are written in (anything else follows in its own order). */
const ORDER = ['number', 'par', 'notes', 'seed', 'tee', 'teeBox', 'pin', 'green', 'greenSlope', 'fairway', 'bunkers', 'water', 'bounds', 'elevation', 'rocks', 'forest', 'style', 'greenModifier', 'params', 'entities'];

/** Rounds to four places (a tenth of a millimetre; slopes such as 0.0175 keep their digits):
 * dragged points in the editor carry long fractions. */
const round = (v: number): number => Math.round(v * 1e4) / 1e4;

function tidy(v: unknown): unknown {
  if (typeof v === 'number') return round(v);
  if (Array.isArray(v)) return v.map(tidy);
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined).map(([k, x]) => [k, tidy(x)]));
  return v;
}

/** The JSON text of a hole (ends with a newline). */
export function formatHoleJson(hole: Hole): string {
  const src = hole as unknown as Record<string, unknown>,
    keys = [...ORDER.filter(k => k in src), ...Object.keys(src).filter(k => !ORDER.includes(k))],
    ordered = Object.fromEntries(keys.filter(k => src[k] !== undefined).map(k => [k, tidy(src[k])]));
  // objects and arrays holding only plain values go on one line
  return (
    JSON.stringify(ordered, null, 2).replace(/([{[])\n\s*([^{}[\]]*?)\n\s*([}\]])/g, (_m, open: string, body: string, close: string) => {
      const inner = body.split(/,\n\s*/).join(', ');
      return open === '{' ? `{ ${inner} }` : `[${inner}]`;
    }) + '\n'
  );
}
