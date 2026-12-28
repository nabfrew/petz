// For petbrain.ts, which puts the mind together: the rest of what a pet does alone, with a toy or with another (goalsolo2.js).
import * as catNap from '../mind/goals/cat-nap';
import * as clothed from '../mind/goals/clothed';
import * as comfort from '../mind/goals/comfort-pet';
import * as defendMe from '../mind/goals/defend-me';
import * as giveGift from '../mind/goals/give-gift';
import * as hoard from '../mind/goals/hoard-sprites';
import * as inBasket from '../mind/goals/in-basket';
import * as hoop from '../mind/goals/jump-through-hoop';
import * as lureMouse from '../mind/goals/lure-mouse';
import * as metascript from '../mind/goals/metascript';
import * as neglected from '../mind/goals/neglected';
import * as ride from '../mind/goals/ride-on-sprite';
import * as sleepWalk from '../mind/goals/sleep-walk';
import * as spray from '../mind/goals/spray-sprite';
import * as toss from '../mind/goals/toss-with-pet';
import * as watchObject from '../mind/goals/watch-object';
import { putInRepertoire, type Registries } from '../mind/repertoire';

export function installGoalSolo2(brain: { prototype: object }, to: Registries): void {
  for (const [name, value] of Object.entries({ ...catNap.METHODS, ...sleepWalk.METHODS })) Object.defineProperty(brain.prototype, name, { value, writable: true, configurable: true });
  putInRepertoire(to, { GOALS: { ...metascript.GOALS, ...giveGift.GOALS } }, clothed, sleepWalk, neglected, defendMe, comfort, watchObject, spray, catNap, inBasket, ride, hoop, hoard, lureMouse, toss);
}
