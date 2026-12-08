// The hole entities: the registry and runtime (registry.ts), the shapes (types.ts) and the
// hazards this branch registers. Pickups and enemy spawns register from their own branches.
import { barrel } from './barrel';
import { carRoad } from './carRoad';
import { gustZone } from './gustZone';
import { pickup } from './pickup';
import { registerEntity } from './registry';
import { sprinkler } from './sprinkler';
import { trampoline } from './trampoline';

registerEntity('barrel', barrel);
registerEntity('trampoline', trampoline);
registerEntity('sprinkler', sprinkler);
registerEntity('car_road', carRoad);
registerEntity('gust_zone', gustZone);
// the walk branch's: the pickups in the rough
registerEntity('pickup', pickup);

export { EntityWorld, entityBehaviour, registerEntity } from './registry';
export type { BallBody, EntityBehaviour, EntityCtx, EntityEvent, EntityType, GolferBody, HoleEntity, LiveEntity, WearCause } from './types';
export { ENTITY_TYPES } from './types';
