// How pets play with plush animals: they go to one, shake or carry it, and in the end drop it again. (Its side of it: plush.ts.)
import type { Brain } from '@/sim/mind/brain';
import { drawnTo, traitOf } from '@/sim/mind/feelings';
import { registerGoal, registerPlan, registerState, type Filter } from '@/sim/mind/goal-registry';
import { Status, type GoalToken, type PlanToken } from '@/sim/mind/goal-tokens';
import type { Run, Thing } from '@/sim/mind/sprites';
import { Event, Priority, Trait } from '@/sim/mind/words';
import { endStep, succeed } from '../mind/plans';
import { EVERYTHING, NEARLY_ALWAYS, PORT, TOY_GOAL, goesOn, isDog, isOver, playWith, playing, sinceLast, toyDice, wouldPlayWith, codeOfToy, type PlayingPet } from './pet-goals';
import { doSomethingElse, wakesFor } from './play-moods';
import type { ToyRun } from './types';

/** What is different for each of the animals. */
export interface PlushPlay {
  /** Its kind (Attr.kind), and what the goal and the plan are called. */
  readonly kind: number;
  readonly goal: readonly [number: number, name: string];
  readonly plan: string;
  /** What a pet does with it that is less independent: an action of its scripts. */
  readonly gently: number;
  /** A state of the body for dropping it; without one it is dropped as everything is. */
  readonly drops?: readonly [number: number, name: string];
}

/** The player shows it, or it moves: then it is pressing. */
export const STIRRING: readonly number[] = [Event.offered, Event.thrown, Event.shaken, Event.dropIn, Event.held, Event.sight];
const SECOND = 60;
/** Among these the pet's liking decides. */
const WEIGHT = 1000;

const wantsIt = ({ kind, goal: [, name] }: PlushPlay): Filter => (b, occasion, event, toy, who) => {
  if (!wouldPlayWith(b, occasion, toy, kind, (t) => !b.isSpriteInStrongContainer1(t))) return null;
  const likes = drawnTo(b, toy), byHand = who === b.cursorSprite;
  if (who !== null && who !== undefined && !byHand) return null;
  if (!byHand || event === Event.noticed) {
    const since = sinceLast(b, name);
    if (since !== null && since < SECOND && toyDice(b, 'wish').percent(95)) return null;
  }
  return [Math.trunc(likes / 3) + WEIGHT, STIRRING.includes(event) ? (byHand ? Priority.urgent : Priority.normal) : Priority.whim, toy, who ?? null, -1, -1, -1];
};

const begin = ({ kind }: PlushPlay) => (b: Brain, g: GoalToken): void => {
  if (isOver(g)) return;
  if (toyDice(b, 'moods').percent(50) && wakesFor(b) && g.priority === Priority.urgent) {
    g.givesWay = 1;
    doSomethingElse(b, g.sp1, false);
    g.status = Status.over;
  } else playWith(b, g, kind);
};

const Step = { drop: 0, go: 4, arrived: 6, takeUp: 8, play: 12, done: 16 } as const;
const DROPS = 0x4e, DROPS_BESIDE_BABY = 0x4f;
/** It takes it up. In the scripts that come with the toy: it shakes it. */
const TAKES_UP = { dog: 0x461, cat: 0x47d }, SHAKES = 100001;
const NEUTRAL = 50;

const play = ({ gently, drops }: PlushPlay) => (mind: Brain, pt: PlanToken): void => {
  const b = playing(mind), { plan, sp1: toy } = pt, { gm } = b, dice = toyDice(b, 'play');
  if (pt.status === 0) {
    pt.status = 1;
    if (b.getSpriteHoldingSprite1(toy) !== b.sprite) { gm.setupGoToStep(pt, Step.go); return; }
  }
  const act = (action: number, second: Thing): void => { if (isDog(b)) b.playDogAction4Full(action, 0, toy, second); else b.playCatAction4(action, 0, toy, second); };
  switch (pt.step) {
    case Step.drop:
      if (!drops) { b.dropSprite2(DROPS, null); break; }
      b.resetStack(0, 5);
      b.move = DROPS;
      b.other = null;
      b.newState(codeOfToy(b, toy)!.state);
      break;
    case Step.go:
      b.resetLocomoteVariables0();
      b.nearEnough = b.reach; b.looksAround = 0; b.offBy = 40;
      b.locomoteToSprite1(pt.p1);
      if (b.attitudeTowardsSprite(toy) <= NEUTRAL) b.vm.fudge.eyelids('mean');
      break;
    case Step.arrived: if (dice.percent(NEARLY_ALWAYS)) { gm.setupGoToStep(pt, Step.play); return; } break;
    case Step.takeUp: act(isDog(b) ? TAKES_UP.dog : TAKES_UP.cat, pt.sp2); break;
    case Step.play: act(traitOf(b, Trait.independence) >= 50 && dice.percent(NEARLY_ALWAYS) ? SHAKES : gently, toy); break;
    case Step.done: succeed(b); return;
  }
  if (plan !== pt.plan) return;
  if (goesOn(pt)) {
    const holder = b.getSpriteHoldingSprite1(toy);
    if (holder && holder !== b.sprite) {                    // somebody else has got it
      b.resetStack(0, 5);
      succeed(b);
      return;
    }
  }
  endStep(b, pt, plan);
};

const LETS_GO = 3, WORKED = 3;
function dropIt(b: PlayingPet, enters: boolean, leaves: boolean): void {
  if (enters) {
    if (b.babyId !== -1 && (b.carries || null) === b.findPetByDependentId(b.babyId)) b.move = DROPS_BESIDE_BABY;
    b.pushUAction(b.move);
  }
  if (leaves) return;
  const [played, result] = b.popScript();
  if (played) return;
  if (b.cued(LETS_GO)) b.detachSprites(-1, EVERYTHING);
  if (result & 1) b.setPlanStepStatus(WORKED);
}

export function registerPlushPlay(run: ToyRun, how: PlushPlay): { plan: number; state: number } {
  const world = run as unknown as Run, plan = registerPlan(world, PORT, how.plan, play(how));
  const state = how.drops ? registerState(world, how.drops[0], PORT, how.drops[1], dropIt) : -1;
  registerGoal(world, PORT, ...how.goal, TOY_GOAL, begin(how), wantsIt(how));
  return { plan, state };
}
