// For petbrain.ts, which puts the mind together: what two pets are to each other and do together (goalsocial.js).
import { installCourtship } from '../mind/courtship';
import { installFriends } from '../mind/friends';
import * as nudged from '../mind/goals/nudged';
import * as wrestle from '../mind/goals/wrestle';
import type { Brain } from '../mind/brain';
import { lookBack } from '../mind/noticing';
import { putInRepertoire, type Registries } from '../mind/repertoire';
import type { Thing } from '../mind/sprites';

const METHODS = {
  stopAnySocialDiversion() { lookBack(this); },
  cleanUpAfterWrestling(has: unknown) { wrestle.endWrestling(this, has); },
  bounceContactDockToSprite2(them: Thing, move: number) { wrestle.bounceOnto(this, them, move); },
} satisfies Record<string, unknown> & ThisType<Brain>;

export function installGoalSocial(brain: { prototype: object }, to: Registries): void {
  installFriends(brain);
  installCourtship(brain);
  for (const [name, value] of Object.entries(METHODS)) Object.defineProperty(brain.prototype, name, { value, writable: true, configurable: true });
  putInRepertoire(to, nudged, wrestle);
}
