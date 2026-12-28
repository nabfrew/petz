// What a pet's mind has for walking; petbrain.ts puts it in.
import type { Brain } from '../mind/brain';
import { GOALS, PLANS } from '../mind/goals/go-to-sprite';
import { METHODS as PLACES } from '../mind/places';
import type { Thing } from '../mind/sprites';
import { makeVocalSound } from '../mind/voice';
import { METHODS as WALKS, WALKING_STATES } from '../mind/walking';
import { NULL, type MaybeNobody } from '../mind/goal-tokens';

const VOICE = {
  makeVocalSound(about: MaybeNobody, isNull = false) { makeVocalSound(this, isNull ? NULL : about); },
} satisfies Record<string, unknown> & ThisType<Brain>;

/** (petbrain.js makes a brain forget a sprite that has gone by emptying its fields: then it looks at nothing, which is not the empty sprite) */
const LOOKS_AT: PropertyDescriptor & ThisType<Brain & { _looksAtOnWay?: Thing }> = {
  configurable: true,
  get() { return this._looksAtOnWay ?? null; },
  set(thing: Thing) { this._looksAtOnWay = thing; this.looksAtEmpty = thing === null; },
};

interface Registries { STATES?: object; PLANS?: object; GOAL_EXECUTES?: object }
export function installLocomote(brain: { prototype: object }, to: Registries = {}): void {
  for (const [name, value] of Object.entries({ ...PLACES, ...WALKS, ...VOICE })) Object.defineProperty(brain.prototype, name, { value, writable: true, configurable: true });
  Object.defineProperty(brain.prototype, 'looksAtOnWay', LOOKS_AT);
  Object.assign(to.STATES ?? {}, WALKING_STATES);
  Object.assign(to.PLANS ?? {}, PLANS);
  Object.assign(to.GOAL_EXECUTES ?? {}, GOALS);
}
