// The groundskeeper (design/roguelite-scope.md 4.6, the Badlands boss): he drives a ride-on
// mower along a route laid over the hole, lanes up and down the fairway from `from` to `to`
// of its length at `lanes` × the fairway's half width either side (the outer lanes run in the
// rough). The route is fixed from the hole when he starts (the views draw the legs ahead: the
// telegraph). Where the deck passes the hole is re-cut (mow.ts): rough becomes fairway, a
// bunker is mown shut, the fairway gets light and dark stripes that roll fast and slow. He
// mows whenever enemies move (never at address or in the swing), runs the golfer over if he
// stands in the way (a knock, no wear), and takes `hp` good hits to stop for the hole (a
// perfect one stalls the mower for the stun). Modes: mow; stun; stopped (beaten).
// Pure: no browser.
import { CONFIG } from '../../config';
import { pointAlong } from '../aim';
import type { XZ } from '../types';
import { headingTo, moveToward, setMode, tickBody } from './body';
import type { EnemyBody, EnemyHost } from './types';

const K = CONFIG['arcade.enemies'].groundskeeper;

/** Whether a club can reach him: not stopped. */
export const keeperHittable = (b: EnemyBody): boolean => !b.defeated && !b.gone;

/** The mower's route over a hole: from where he starts to the first lane, then each lane in
 * turn (alternate ways), as a flat [x0, z0, x1, z1, ...] list; points are kept `inset` metres
 * inside the bounds. After the last point he drives back to the first lane's start (point 1). */
export function mowerRoute(start: XZ, host: Pick<EnemyHost, 'line' | 'halfWidth' | 'bounds'>): number[] {
  const line = host.line as XZ[],
    lens: number[] = [0];
  for (let i = 1; i < line.length; i++) lens.push(lens[i - 1] + Math.hypot(line[i].x - line[i - 1].x, line[i].z - line[i - 1].z));
  const L = lens[lens.length - 1],
    b = host.bounds,
    clampX = (x: number) => Math.min(b.maxX - K.inset, Math.max(b.minX + K.inset, x)),
    clampZ = (z: number) => Math.min(b.maxZ - K.inset, Math.max(b.minZ + K.inset, z)),
    out = [clampX(start.x), clampZ(start.z)],
    s0 = K.from * L,
    s1 = K.to * L,
    n = Math.max(2, Math.ceil((s1 - s0) / 12));
  K.lanes.forEach((lane, i) => {
    const off = lane * host.halfWidth;
    for (let k = 0; k <= n; k++) {
      // the first lane from the green end back down (he starts behind the green), then
      // alternate ways
      const f = i % 2 === 0 ? 1 - k / n : k / n,
        s = s0 + (s1 - s0) * f,
        p = pointAlong(line, s),
        q = pointAlong(line, Math.min(L, s + 1)),
        r = pointAlong(line, Math.max(0, s - 1)),
        dx = q.x - r.x,
        dz = q.z - r.z,
        d = Math.hypot(dx, dz) || 1;
      // to the right of the line: (-dz, dx) normalised
      out.push(clampX(p.x + (-dz / d) * off), clampZ(p.z + (dx / d) * off));
    }
  });
  return out;
}

/** The mower's spawn state beyond its body: its route (and where it is on it). */
export interface KeeperRoute {
  route: number[];
}

/** One step of the groundskeeper. */
export function updateKeeper(b: EnemyBody, dt: number, host: EnemyHost, id: string, r: KeeperRoute): void {
  if (b.gone) return;
  const stunned = tickBody(b, dt);
  if (b.defeated) {
    if (b.mode !== 'stopped') setMode(b, 'stopped');
    return;
  }
  if (stunned) {
    if (b.mode !== 'stun') setMode(b, 'stun');
    return;
  }
  if (b.mode !== 'mow') {
    setMode(b, 'mow');
    // aux: the route point he is driving to
    if (b.aux < 1) b.aux = 1;
  }
  if (!host.moving) return;
  const pts = r.route.length / 2,
    tx = r.route[b.aux * 2],
    tz = r.route[b.aux * 2 + 1],
    x0 = b.x,
    z0 = b.z,
    left = moveToward(b, tx, tz, K.speed, dt);
  if (left < 0.05) b.aux = b.aux + 1 >= pts ? 1 : b.aux + 1;
  // the deck cuts as it goes: a stripe each lane (alternate light and dark)
  b.phase += Math.hypot(b.x - x0, b.z - z0);
  if (b.phase >= K.cutStep) {
    b.phase = 0;
    const lane = Math.max(0, Math.floor((b.aux - 1) / Math.max(1, (pts - 1) / K.lanes.length)));
    if (host.mow.cut(b.x, b.z, K.deck, (lane % 2) as 0 | 1)) host.event({ type: 'mow', id, x: b.x, z: b.z });
  }
  // the golfer in the way: run over (knocked aside, no wear)
  const g = host.golfer;
  if (host.aggressive && b.cool <= 0 && Math.hypot(g.x - b.x, g.z - b.z) < K.hitRadius) {
    host.knockGolfer(headingTo(b.x, b.z, g.x, g.z), K.knock);
    host.event({ type: 'runOver', id, x: g.x, z: g.z });
    b.cool = 2;
  }
}
