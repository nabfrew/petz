// For petbrain.ts, which puts the mind together: what a pet does about events (goalevent.js).
import * as emotional from '../mind/goals/emotional';
import * as insanity from '../mind/goals/insanity';
import * as investigate from '../mind/goals/investigate';
import * as door from '../mind/goals/leave-by-door';
import * as rolling from '../mind/goals/rolling';
import * as scared from '../mind/goals/being-scared';
import { installReactions } from '../mind/reactions';
import { putInRepertoire, type Registries } from '../mind/repertoire';

export function installGoalEvent(brain: { prototype: object }, to: Registries): void {
  installReactions(brain);
  putInRepertoire(to, emotional, insanity, investigate, door, rolling, scared);
}
