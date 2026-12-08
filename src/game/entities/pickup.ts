// A pickup lying in the rough (design/roguelite-scope.md 4.7; the walk branch's entity): coins,
// a special ball, a repair kit, a club part or a lost ball (params.kind; params.item a ball's
// id). The golfer walking within reach (config arcade.walk.pickups.radius) takes it: it says so
// (a `pickup` event: the session gives the run its reward, the views a sound and a toast) and
// is gone. A club coming through does not collect it. Pure.
import { CONFIG } from '../../config';
import type { EntityBehaviour } from './types';

const P = CONFIG[`arcade.walk`].pickups;

export interface PickupState {
  taken: boolean;
}

export const pickup: EntityBehaviour<PickupState> = {
  create: () => ({ taken: false }),
  update() {},
  onGolferContact(s, g, ctx, e) {
    if (s.taken || g.club) return;
    if (Math.hypot(g.x - e.x, g.z - e.z) >= P.radius) return;
    s.taken = true;
    const kind = typeof e.params?.kind === `string` ? e.params.kind : `coins`,
      item = typeof e.params?.item === `string` ? e.params.item : undefined;
    ctx.emit({ type: `pickup`, id: e.id, kind, item, x: e.x, z: e.z });
  },
  snapshot: (s, e) => ({ taken: s.taken, kind: typeof e.params?.kind === `string` ? e.params.kind : `coins` }),
};
