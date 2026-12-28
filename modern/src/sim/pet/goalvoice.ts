// For petbrain.ts, which puts the mind together: what a pet does with what is said to it (goalvoice.js).
import type { Brain } from '../mind/brain';
import { cockHead, installCommands, randomTrick } from '../mind/commands';
import * as bring from '../mind/goals/bring-to';
import * as react from '../mind/goals/react-to-sound';
import { putInRepertoire, type Registries } from '../mind/repertoire';
import { tricksRow } from './breedinit';

const METHODS = {
  getRandomNewTrickForThisGesture(gesture: number) { return tricksRow(randomTrick(this, gesture)); },
  lookAtUserEarCock() { cockHead(this); },
} satisfies Record<string, unknown> & ThisType<Brain>;

export function installGoalVoice(brain: { prototype: object }, to: Registries): void {
  installCommands(brain);
  for (const [name, value] of Object.entries(METHODS)) Object.defineProperty(brain.prototype, name, { value, writable: true, configurable: true });
  putInRepertoire(to, bring, react);
}
