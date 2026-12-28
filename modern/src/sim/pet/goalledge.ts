// For petbrain.ts, which puts the mind together: how pets get on ledges and what they do there (goalledge.js).
import type { Brain } from '../mind/brain';
import * as beOnLedge from '../mind/goals/be-on-ledge';
import * as ledges from '../mind/ledges';
import * as onLedge from '../mind/on-ledge';
import { putInRepertoire, type Registries } from '../mind/repertoire';

export function installGoalLedge(brain: { prototype: object }, to: Registries): void {
  for (const [name, value] of Object.entries(ledges.METHODS)) Object.defineProperty(brain.prototype, name, { value, writable: true, configurable: true });
  Object.assign(brain.prototype as Partial<Brain>, ledges.FIELDS);
  putInRepertoire(to, onLedge, beOnLedge);
}
