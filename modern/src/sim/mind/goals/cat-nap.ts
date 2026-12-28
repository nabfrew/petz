// A cat's nap: it looks round, and wants something to cuddle and something soft to lie on, or a basket; what is in the carrying case
// it gets out. If there is nothing it lies down where it is.
import { freeToSleepOn } from '../find-toys';
import { inside } from '../inside';
import { petDraws, type Brain } from '../brain';
import { NULL, Status, type GoalToken, type PlanToken } from '../goal-tokens';
import { again, endStep, succeed } from '../plans';
import { AdjMatch, CASE, M_ALL, T_EQ, T_GE, getHostList, isMouse, isShelfHere, type Condition, type Sprite } from '../sprites';
import { ANY_WAY, Age, Attr, Goal, Kind, Move, NO_THROW, Need, Plan, Type } from '../words';
import { lieDownOn, startFromSleep } from './sleep';

const dice = (b: Brain): ReturnType<typeof petDraws> => petDraws(b, 'cat nap');

// ---------------------------------------------------------------- the nap itself

const Step = { goThere: 0, goingThere: 1, lieDown: 4, lyingDown: 5, missed: 7, settle: 8, settling: 9, sleep: 12, sleeping: 13, slept: 16, startled: 20, isUp: 22, lookRound: 36, looked: 38 } as const;

/** startAt: the step to begin with, -1 for the first. looksRoundWith: the movement for it. */
export function planCatNap(b: Brain, plan: PlanToken): void {
  const { gm } = b, goTo = (step: number): void => gm.setupGoToStep(plan, step), play = (move: number): void => { plan.goto = 0; b.playUAction4(move, 0, plan.sp1, plan.sp2, true); };
  const lieDownHere = (): void => { plan.sp1 = null; goTo(Step.settle); };
  if (plan.status === Status.fresh) {
    plan.status = Status.running;
    if (plan.startAt !== -1) { goTo(plan.startAt); return; }
  }
  switch (plan.step) {
    case Step.goThere:
      b.resetLocomoteVariables0();
      b.setsOff = dice(b).percent(10) ? 1 : 0;
      b.locomoteToSprite1(plan.p1);
      break;
    case Step.goingThere:
    case Step.lyingDown: if (plan.stepTicks14 >= 8) { lieDownHere(); return; } break;
    case Step.lieDown:
      plan.goto = 0;
      lieDownOn(b, plan.sp1);
      break;
    case Step.missed: goTo(Step.goThere); return;
    case Step.settle: play(Move.settle); break;
    case Step.settling:
    case Step.sleeping:
      if (plan.sp1 !== null && b.getSpriteHoldingSprite1(plan.sp1) !== null && b.getWhatThisSpriteIsHolding1(b.sprite) !== plan.sp1) { goTo(Step.startled); return; }
      break;
    case Step.sleep: play(Move.nap); break;
    case Step.slept:
    case Step.looked: succeed(b); return;
    case Step.startled: startFromSleep(b, plan.sp1, plan.sp2); break;
    case Step.isUp: gm.planFailure(); return;
    case Step.lookRound: b.playUAction4(plan.looksRoundWith, 0, plan.sp1, plan.sp2, true); break;
  }
  if (plan.plan !== Plan.CatNap) return;
  if (plan.step % 4 === 1) {
    if (plan.sp1 !== null && b.isSpriteInContainer1(plan.sp1)) { gm.planFailure(); return; }
    if (plan.step < Step.settle && plan.ticks14 >= 20) { lieDownHere(); return; }
  }
  endStep(b, plan, Plan.CatNap);
}

// ---------------------------------------------------------------- the goal

const Part = { lookRound: 0, cuddly: 1, cuddlyInCase: 2, bed: 3, bedInCase: 4, onTheSpot: 5, doze: 6, basket: 7, basketInCase: 8 } as const;
const AFTER: Readonly<Record<number, number>> = {
  [Part.lookRound]: Part.cuddly, [Part.cuddly]: Part.bed, [Part.cuddlyInCase]: Part.cuddly, [Part.bed]: Part.doze, [Part.bedInCase]: Part.bed, [Part.onTheSpot]: Part.doze,
  [Part.basket]: Part.doze, [Part.basketInCase]: Part.cuddly,
};
const BASKET: Condition[] = [[Attr.kind, T_EQ, Kind.basket]], CUDDLY: Condition[] = [[Attr.kind, T_EQ, Kind.nap]], BOTTLE: Condition[] = [[Attr.kind, T_EQ, Kind.bottle]];
const BED: Condition[] = [[Attr.type, T_EQ, Type.toy], [Attr.soft, T_GE, 75], [Attr.size, T_GE, 75]];

export function catNap(b: Brain, goal: GoalToken): void {
  const { pt } = goal;
  goal.listens = 0;
  if (goal.status === Status.succeeded && goal.stage !== Part.doze) {
    goal.stage = AFTER[goal.stage]!;
    again(b);
    return;
  }
   if (goal.status === Status.succeeded || goal.status === Status.failed) goal.status = Status.over;
  if (goal.status !== Status.fresh) return;

  const chance = dice(b), { run } = b.pet;
  // (what it has come upon stays in the list: it may take that after all when there is nothing else)
  const found: Sprite[] = [];
  const pickOne = (): Sprite | null => freeToSleepOn(b, found);
  const inScene = (what: Condition[]): Sprite | null => { found.push(...b.areaCollectHosts(new AdjMatch(M_ALL, what), 0)); return pickOne(); };
  const inCase = (what: Condition[]): Sprite | null => { getHostList(CASE, found, new AdjMatch(M_ALL, what), 0, run); return pickOne(); };
  const isFree = (basket: Sprite): boolean => b.getOtherPetInBasket(basket) === null;
  const about = (thing: Sprite, plan: number): void => { pt.sp1 = goal.sp1 = thing; pt.plan = plan; };
  let thing: Sprite | null = null;
  goal.givesWay = 1;
  pt.plan = -1;
  if (isMouse(b.getWhatThisSpriteIsHolding1(b.sprite))) b.detachSprites(NO_THROW, ANY_WAY);
  if (goal.stage === Part.cuddly) {
    if (b.getPetBiorhythm2(Need.age) <= Age.adult) {
      thing = inScene(BASKET);
      if (thing !== null && chance.percent(90) && b.babyId === -1) { if (isFree(thing)) goal.stage = Part.basket; }
      else if (isShelfHere(b)) {
        thing = inCase(BASKET);
        if (thing !== null && chance.percent(45) && isFree(thing)) goal.stage = Part.basketInCase;
      }
    }
    if (goal.stage === Part.cuddly) {
      thing = inScene(CUDDLY);
      if (thing === null || chance.percent(10)) thing = inScene(BOTTLE);
      if (thing === null) goal.stage = Part.cuddlyInCase; else if (b.getSpriteHoldingSprite1(thing) === null) about(thing, Plan.PickUpSprite);
    }
  }
  if (goal.stage === Part.cuddlyInCase) {
    thing = isShelfHere(b) ? inCase(CUDDLY) : pickOne();
    if (thing === null || chance.percent(10)) thing = inCase(BOTTLE);
    if (thing === null) goal.stage = Part.bed; else about(thing, Plan.SwatSprite);
  }
  if (goal.stage === Part.bed) {
    thing ??= inScene(BED);
    if (thing === null) goal.stage = Part.bedInCase; else about(thing, Plan.CatNap);
  }
  if (goal.stage === Part.bedInCase) {
    thing = isShelfHere(b) ? inCase(BED) : pickOne();
    if (thing === null) goal.stage = Part.onTheSpot; else about(thing, Plan.SwatSprite);
  }
  pt.order2 = pt.order3 = 0;
  switch (goal.stage) {
    case Part.lookRound:
      b.detachSprites(NO_THROW, ANY_WAY);
      goal.sp1 = NULL;
      Object.assign(pt, { plan: Plan.CatNap, startAt: Step.lookRound, looksRoundWith: Move.yawnBeforeNap });
      break;
    case Part.cuddly:
    case Part.cuddlyInCase:
    case Part.bed: pt.byEnd = 0; break;
    case Part.onTheSpot:
      Object.assign(pt, { plan: Plan.CatNap, startAt: Step.settle, order3: 1 });
      pt.sp1 = goal.p1;
      break;
    case Part.doze: Object.assign(pt, { plan: Plan.Metascript, move: Move.dozeOff }); break;
    case Part.basket:
      about(thing!, Plan.InBasket);
      Object.assign(pt, { comesOut: 0, isIn: 0 });
      break;
    case Part.basketInCase: about(thing!, Plan.SwatSprite); break;
  }
}

export const METHODS = {
  /** Another pet lies in it. */
  getOtherPetInBasket(basket: Sprite) { const other = this.getOtherSuitablePet(); return other !== null && inside(this, other, basket) ? other : null; },
} satisfies Record<string, unknown> & ThisType<Brain>;

export const STATES = {};
export const PLANS = { [Plan.CatNap]: planCatNap };
export const GOALS = { [Goal.CatNap]: catNap };
