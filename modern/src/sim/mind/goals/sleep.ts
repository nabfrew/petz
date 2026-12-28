// A pet sleeps: on something soft, or where it is; a dependent child goes to its mother first. A dog may get up and walk in its sleep.
import { tdiv } from '../../math/petmath';
import { Channel } from '../../body/fudgers';
import { Reset } from '../../body/script-player';
import { petDraws, type Brain } from '../brain';
import { GoalToken, Status, nullIfNone, type PlanToken } from '../goal-tokens';
import { again, endStep, succeed } from '../plans';
import { PointSprite } from '../places';
import { isMouse, isPet, isSprite, type Thing } from '../sprites';
import { ANY_WAY, Ball, Goal, Move, NO_THROW, Need, Plan, Species, Trait } from '../words';

const dice = (b: Brain): ReturnType<typeof petDraws> => petDraws(b, 'sleeps');
const isTaken = (b: Brain, bed: Thing): boolean => b.getSpriteHoldingSprite1(bed) !== null;

/** It gets onto a bed with its hind paws in the middle; drawn over it. */
export function lieDownOn(b: Brain, bed: Thing): void {
  b.drawnWith = bed;
  b.drawnHow = bed !== null ? 3 : -1;
  b.resetDockingVariables0();
  b.vm.fudge.fudgers[Channel.FirstAddedBalls]!.setFudgerNow(100);
  b.ownBall = b.mapFromUBall(Ball.hindPaw);
  b.dockFacing = b.getSpriteRotation1(b.sprite);
  b.bounceDockToSprite2(bed, -1);
}
/** The bed is taken from under it. */
export function startFromSleep(b: Brain, bed: Thing, second: Thing): void {
  b.drawnWith = null;
  b.drawnHow = -1;
  b.resetStack(Reset.AtOnce, 5);
  b.supressNextAutoTransition();
  b.playUAction4(Move.startle, 0, bed, second, true);
}

const Step = {
  wait: 0, waited: 2, goThere: 4, lieDown: 8, missed: 11, settle: 12, settling: 13, settled: 14, sleep: 16, sleeping: 17, slept: 20, startled: 24, isUp: 26,
} as const;

/** move: how it sleeps. onlySettles: 1 for one that does no more, 0 for one that may as well fall asleep without. onBed: 1 when it is on the bed already. */
export function planSleepOnSprite(b: Brain, plan: PlanToken): void {
  const { gm } = b, { sp1: bed } = plan, goTo = (step: number): void => gm.setupGoToStep(plan, step);
  if (plan.status === Status.fresh) {
    plan.status = Status.running;
    if (isTaken(b, bed)) { goTo(Step.goThere); return; }
    if (plan.onBed === 1) { goTo(Step.settle); return; }
  }
  switch (plan.step) {
    case Step.wait:
      b.waitAndWatchSprite3(bed, Move.stand, 0);
      b.eyes('tired');
      break;
    case Step.waited:
      if (!isTaken(b, bed)) break;
      if (plan.stepTicks14 > 10) gm.planFailure(); else goTo(Step.wait);
      return;
    case Step.goThere:
      b.resetLocomoteVariables0();
      b.setsOff = dice(b).percent(10) ? 1 : 0;
      b.locomoteToSprite1(plan.p1);
      break;
    case Step.lieDown:
      plan.goto = 0;
      lieDownOn(b, bed);
      break;
    case Step.missed: goTo(Step.goThere); return;
    case Step.settle: {
      const isAtOnce = dice(b).percent(50) && plan.onlySettles === 0;
      if (isAtOnce || isPet(bed)) { goTo(Step.sleep); return; }
      plan.goto = 0;
      b.playUAction4(Move.settle, 0, bed, plan.sp2, true);
      break;
    }
    case Step.settling:
    case Step.sleeping: if (isTaken(b, bed)) { goTo(Step.startled); return; } break;
    case Step.settled: if (plan.onlySettles === 1) { goTo(Step.slept); return; } break;
    case Step.sleep:
      plan.goto = 0;
      b.playUAction4(plan.move, 0, bed, plan.sp2, true);
      break;
    case Step.slept: succeed(b); return;
    case Step.startled: startFromSleep(b, bed, plan.sp2); break;
    case Step.isUp: goTo(Step.wait); return;
  }
  if (plan.plan !== Plan.SleepOnSprite) return;
  if (plan.step % 4 === 1) {
    if (b.isSpriteInContainer1(bed)) { gm.planFailure(); return; }
    if (isTaken(b, bed) && plan.step >= Step.goThere && plan.step < Step.settle) { goTo(Step.wait); return; }
  }
  endStep(b, plan, Plan.SleepOnSprite);
}

const TO_MOTHER = 0, DROWSE = 1, SLEEP = 2, DOZE = 3;

/** veryTired: 1, or 0 for as usual. skipsDrowsing: 1 to sleep without drowsing first. stage: how far it is. */
export function sleep(b: Brain, goal: GoalToken): void {
  goal.listens = 0;
  const isTired = goal.veryTired === 1;
  if (goal.status === Status.fresh) {
    const { pt } = goal;
    goal.givesWay = 1;
    if (isMouse(b.getWhatThisSpriteIsHolding1(b.sprite))) b.detachSprites(NO_THROW, ANY_WAY);
    const hasBed = b.isSpriteDirectlyInArea(goal.sp1) && goal.stage < DOZE;
    if (hasBed) {
      pt.plan = Plan.SleepOnSprite;
      goal.stage = SLEEP;
    } else {
      Object.assign(pt, { plan: Plan.Metascript, busy: 0, makesRoom: 0 });
      if (goal.skipsDrowsing === 1 && goal.stage === DROWSE) goal.stage = SLEEP;
      if (b.babyId === -1 && !b.getIsDependent() && goal.stage < DROWSE) goal.stage = DROWSE;
    }
    if (goal.stage === TO_MOTHER) {
      pt.sp1 = goal.p1;
      pt.sp2 = nullIfNone(b.findPetByDependentId(b.babyId !== -1 ? b.babyId : b.motherId));
      Object.assign(pt, { plan: Plan.GoToSprite, arrival: 1, howNear: tdiv(b.reach, 2), order3: 1 });
    } else if (goal.stage === DROWSE) pt.move = Move.drowse;
    else if (goal.stage === SLEEP) {
      pt.onBed = goal.onBed;
      if (hasBed) pt.move = isTired ? Move.sleepDeeply : Move.sleep; else pt.move = isTired ? Move.sleepDeeplyOnFloor : Move.sleepOnFloor;
    } else if (goal.stage === DOZE) pt.move = Move.dozeOff;
  } else if (goal.status === Status.succeeded) {
    const chance = dice(b), isDog = b.adjSpecies === Species.dog;
    if (goal.stage === DOZE) { goal.status = Status.over; return; }
    if (goal.stage === TO_MOTHER) goal.stage = DROWSE;
    else if (goal.stage === DROWSE) { if (chance.percent(isDog ? 60 : 90)) goal.stage = SLEEP; }
    else {
      if (b.getTraitValue2(b.sprite, Trait.playfulness) >= 70 && chance.percent(30) && isDog) {
        b.gm.addGoal(new GoalToken(Goal.SleepWalk, goal.priority, null, null));
        return;
      }
      const energy = b.getPetBiorhythm2(Need.energy), isStillTired = energy < (isTired ? b.mapTraitToRange(Trait.energy, 90, 50) : b.mapTraitToRange(Trait.energy, 75, 40));
      if ((isStillTired && chance.percent(50)) || energy > 90) goal.stage = DOZE;
    }
    again(b);
  } else if (goal.status === Status.failed) goal.status = Status.over;
}

export const METHODS = {
  /** It lies about in the scene: in nothing, and nobody has it. */
  isSpriteDirectlyInArea(thing: Thing) { return isSprite(thing) && !((thing as unknown) instanceof PointSprite) && this.getControlSprite() !== thing && this.hostAlpoOf(thing) === null; },
} satisfies Record<string, unknown> & ThisType<Brain>;

export const STATES = {};
export const PLANS = { [Plan.SleepOnSprite]: planSleepOnSprite };
export const GOALS = { [Goal.Sleep]: sleep };
