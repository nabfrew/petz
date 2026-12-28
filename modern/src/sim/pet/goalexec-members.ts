// For petbrain.ts, which puts the mind together: how a pet takes hold of things, docks, hunts and swats, and what it wants to
// do with things by itself (goalexec.js).
import { tdiv } from '../math/petmath';
import type { Brain } from '../mind/brain';
import * as docking from '../mind/docking';
import * as edges from '../mind/edges';
import * as affection from '../mind/goals/affection';
import * as chase from '../mind/goals/chase-sprite';
import * as follow from '../mind/goals/follow-sprite';
import * as gifts from '../mind/goals/give-gift';
import * as territory from '../mind/goals/mark-territory';
import * as pickUp from '../mind/goals/pick-up-sprite';
import * as fetch from '../mind/goals/play-fetch';
import * as play from '../mind/goals/play-with-sprite';
import * as claws from '../mind/goals/sharpen-claws';
import * as sniff from '../mind/goals/sniff-sprite';
import * as stalk from '../mind/goals/stalk-attack';
import * as swatGoal from '../mind/goals/swat-sprite';
import * as grip from '../mind/grip';
import * as handling from '../mind/handling';
import * as hunting from '../mind/hunting';
import * as imagining from '../mind/imagining';
import { putInRepertoire, type Registries } from '../mind/repertoire';
import type { Point, Rect, Thing } from '../mind/sprites';
import * as swatting from '../mind/swatting';
import { Ball } from '../mind/words';

const METHODS = {
  /** What every pet starts with. */
  initGoalExec() {
    Object.assign(this, { mindsCase: 1, creeps: 0, tugged: 0, turnsTo: 0, controlSprite: null, hangsFrom: null, letGoOf: null, takesByEnd: 0, takesWith: this.mapFromUBall(Ball.mouth), swats: swatting.newSwats() });
    this.resetDockingVariables0();
  },
  tryToTargetAnEdge6(edge: number, reachable: unknown, ledge: { readonly rect: Rect } | null) { return edges.placeAtEdge(this, edge, reachable, ledge); },
  /** The corner that is farthest from something. */
  targetACornerToAvoidSprite(thing: Thing): Point {
    const [left, top, right, bottom] = this.screen(), [x, y] = this.getSpriteLocation1(thing), wide = tdiv(this.reach, 2), high = tdiv(this.height, 2) * 2;
    return [x < left + tdiv(right - left, 2) ? right - wide : left + wide, y < top + tdiv(bottom - top, 2) ? bottom - high : top + high];
  },
  setDrawRect(rect: Rect) {
    const { pet } = this;
    if (pet.setDrawRect) pet.setDrawRect(rect); else pet.s.rect = [...rect];
  },
  /** (The original's joystick would shake.) */
  forceFeedback() {},
} satisfies Record<string, unknown> & ThisType<Brain>;

export function installGoalExec(brain: { prototype: object }, to: Registries): void {
  for (const methods of [grip.METHODS, imagining.METHODS, docking.METHODS, hunting.METHODS, handling.METHODS, swatting.METHODS, METHODS]) {
    for (const [name, value] of Object.entries(methods)) Object.defineProperty(brain.prototype, name, { value, writable: true, configurable: true });
  }
  putInRepertoire(to, docking, hunting, handling, swatting, affection, chase, follow, gifts, territory, pickUp, fetch, play, claws, sniff, stalk, swatGoal);
}
