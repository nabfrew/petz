// For petbrain.ts, which puts the mind together: digging, bad manners and shame (goalmisc.js).
import type { Brain } from '../mind/brain';
import { soundOf } from '../mind/foley';
import * as digging from '../mind/goals/digging';
import * as hideToys from '../mind/goals/hide-toys';
import * as manners from '../mind/goals/manners';
import * as naughty from '../mind/goals/naughty';
import { putInRepertoire, type Registries } from '../mind/repertoire';
import type { Thing } from '../mind/sprites';

const METHODS = {
  spritePlayFoleySound(of: Thing, kind: number, stuff: number) { soundOf(this, of, kind, stuff); },
  getHoleToBuryInto() { return digging.holeToBuryIn(this); },
  getHoleToDigUp() { return digging.holeToDigUp(this); },
} satisfies Record<string, unknown> & ThisType<Brain>;

export function installGoalMisc(brain: { prototype: object }, to: Registries): void {
  for (const [name, value] of Object.entries(METHODS)) Object.defineProperty(brain.prototype, name, { value, writable: true, configurable: true });
  putInRepertoire(to, digging, manners, naughty, hideToys);
}
