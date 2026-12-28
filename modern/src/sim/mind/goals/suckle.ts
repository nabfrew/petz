// A pet drinks from a bottle that is held out to it; a cat may take it and go on on its back. A newborn waits where it lies.
import { drawBeside } from '../../toys/holding';
import { showBall } from '../../draw/fur';
import { petDraws, type Brain } from '../brain';
import { brainOf } from '../events';
import { Channel } from '../../body/fudgers';
import { Reset } from '../../body/script-player';
import { Word } from '../../body/script-words';
import { traitOf } from '../feelings';
import { NEXT_STEP, Status, type GoalToken, type PlanToken } from '../goal-tokens';
import { succeed } from '../plans';
import { isSprite, type Sprite, type SpriteVars, type Thing } from '../sprites';
import { ANY_WAY, Ball, Goal, Move, NO_THROW, Need, Plan, Species, State, Trait } from '../words';

const dice = (b: Brain): ReturnType<typeof petDraws> => petDraws(b, 'suckle');

// ---------------------------------------------------------------- the bottle at the lips

/** Of the bottle: its teat, which is in the mouth. */
const TEAT = 3;
/** What the bottle is told: by whom, and that it is sucked at. */
const SUCKED = 3;
/** The body's bottle toys say how far they are; `hand`: how far the hand is, which tugs at them. Pixels. */
interface Bottle { toyDistFromPetMouth?(run: unknown, bottle: Sprite, pet: Sprite): number; handDistFromPetMouth(run: unknown, bottle: Sprite, pet: Sprite): number }
export function fromMouth(b: Brain, bottle: Thing, hand = false): number {
  const { run } = b.pet, beh = isSprite(bottle) ? run.beh[bottle.id] as Bottle | null | undefined : null;
  if (isSprite(bottle) && bottle.ballz && beh?.toyDistFromPetMouth) return hand ? beh.handDistFromPetMouth(run, bottle, b.sprite) : beh.toyDistFromPetMouth(run, bottle, b.sprite);
  const [x, y] = b.getSpriteLocation1(bottle), [mouthX, mouthY] = b.getBallPoint(b.sprite, b.mapFromUBall(Ball.mouth));
  return Math.trunc(Math.sqrt((x - mouthX) ** 2 + (y - mouthY) ** 2));
}

const varsOf = (bottle: Thing): (SpriteVars & Record<string, unknown>) | null => (isSprite(bottle) ? (bottle.vars ??= {}) as SpriteVars & Record<string, unknown> : null);
const suckedBy = (bottle: Thing, pet: Sprite | null): void => { const v = varsOf(bottle); if (v) { v.puller = pet ?? 0; v.carriedHow = pet ? SUCKED : 0; } };
const showTeat = (bottle: Thing, on: boolean): void => showBall(bottle, TEAT, on);
const showLips = (b: Brain, on: boolean): void => showBall(b.sprite, b.mapFromUBall(Ball.lips), on);
const EVERY = 10, FULL = 95;
/** A sip: every tenth counts as something eaten. True when it has had enough, which the lively have sooner. */
function sips(b: Brain): boolean {
  const chance = dice(b);
  if (b.count % EVERY === 0) b.petJustAteSomething(b.bottle);
  const isFull = b.getPetBiorhythm2(Need.fullness) > FULL && chance.percent(traitOf(b, Trait.energy) >= 30 ? 20 : 5);
  b.count++;
  if (isFull && b.count > EVERY) { b.setPlanStepStatus(Status.succeeded); return true; }
  return false;
}
/** With its eyes closed now and then; a newborn always. */
const closesEyes = (b: Brain): boolean => dice(b).percent(20);

/** It has followed the bottle, or the hand, so far away that it lets go. */
const TOO_FAR = 100, REACHES = 75;
/** Sounds of the bottle: it is sucked at, it comes out of the mouth. */
const BottleSound = { sucks: 0, pops: 5 } as const;

function suckStanding(b: Brain, enter: boolean, exit: boolean): void {
  const { fudgers } = b.vm.fudge, isNewborn = b.getIsNewborn(), chance = dice(b), suck = isNewborn ? Move.suckNewborn : Move.suck;
  if (enter) {
    b.bottle = b.about;
    suckedBy(b.bottle, b.sprite);
    showLips(b, false);
    showTeat(b.bottle, false);
    if (isSprite(b.bottle)) drawBeside(b.bottle, b.sprite, 2);
    b.lookAtSprite1(b.cursorSprite);
    b.count = 0;
    b.move = suck;
    b.pushUAction(b.move);
  }
  const bottle = b.bottle;
  if (exit) {
    suckedBy(bottle, null);
    if (isSprite(bottle)) drawBeside(bottle, null, -1);
    if (b.sm.next !== State.sucklingOnBack) {
      if (bottle !== null) { b.spritePlayFoleySound(bottle, BottleSound.pops, -1); showTeat(bottle, true); }
      showLips(b, true);
    }
    for (const channel of [Channel.HeadCock, Channel.RightLid, Channel.LeftLid]) fudgers[channel]!.reset();
    if (isNewborn) b.eyes('closed');
    return;
  }
  const far = fromMouth(b, bottle, true);
  if (!isNewborn && b.move !== Move.stepAfter && (far > REACHES || chance.range(0, 200) === 1)) {
    b.resetStack(Reset.Blend, 5);
    fudgers[Channel.Rotation]!.setAimRate(100);
    b.vm.pushScriptElements(Word.TargetSprite, b.spriteToken(b.cursorSprite), b.reach, b.height, 3, Word.End);
    b.move = Move.stepAfter;
    b.pushUAction(Move.stepAfter);
    b.vm.pushScriptElements(Word.TargetSprite, 0, 0, 0, 0, Word.End);
    b.spritePlayFoleySound(bottle, BottleSound.sucks, -1);
  }
  const isHeld = b.isSpriteBeingHeldByCursor1(bottle), mayTakeIt = b.adjSpecies !== Species.dog && !isNewborn;
  if (far > TOO_FAR || (!isHeld && !mayTakeIt)) { b.setPlanStepStatus(Status.failed); return; }
  if (!isHeld) {
    b.attachSprite(bottle, b.mapFromUBall(Ball.lips), 0, -1, null, 1, 0);
    b.resetStack(Reset.Blend, 5);
    b.newState(State.sucklingOnBack);
    return;
  }
  const [played, result] = b.popScript();
  if (played || !(result & 1) || sips(b)) return;
  b.eyes(closesEyes(b) || isNewborn ? 'closed' : 'normal');
  b.move = suck;
  b.pushUAction(b.move);
  b.popScript();
}

function suckOnBack(b: Brain, enter: boolean, exit: boolean): void {
  const bottle = b.bottle;
  if (enter) {
    b.count = 0;
    suckedBy(bottle, b.sprite);
    b.lookForward();
    showLips(b, false);
    showTeat(bottle, false);
    b.spritePlayFoleySound(bottle, BottleSound.sucks, -1);
    b.pushUAction(Move.suckOnBack);
  }
  if (exit) {
    b.detachSprites(NO_THROW, ANY_WAY);
    showLips(b, true);
    if (bottle === null) return;
    suckedBy(bottle, null);
    b.spritePlayFoleySound(bottle, BottleSound.pops, -1);
    showTeat(bottle, true);
    return;
  }
  if (b.isSpriteBeingHeldByCursor1(bottle)) { b.resetStack(Reset.Blend, 5); b.setPlanStepStatus(Status.failed); return; }
  const [played, result] = b.popScript();
  if (played || !(result & 1) || sips(b)) return;
  b.eyes(closesEyes(b) ? 'closed' : 'normal');
  b.pushUAction(Move.suckOnBack);
  b.popScript();
}

// ---------------------------------------------------------------- the plan

/** Steps, times four, with some of their phases. */
const Step = { goThere: 0, watch: 4, watching: 5, watched: 6, suck: 8, sucked: 10, wipe: 12, done: 16, waitThere: 20, waitingThere: 21, waitedThere: 22 } as const;
/** The bottle is in the mouth. */
const AT_LIPS = 20;

const isSucking = (pet: Brain | null): boolean => pet?.sm.cur === State.sucklingStand || pet?.sm.cur === State.sucklingOnBack;
/** It is held to its mouth, and no other pet is at it. */
const canSuck = (b: Brain, bottle: Thing): boolean => fromMouth(b, bottle) < AT_LIPS && !isSucking(brainOf(b.getOtherSuitablePet()));

export function planSuckleSprite(b: Brain, plan: PlanToken): void {
  const { gm } = b, bottle = plan.sp1;
  if (plan.status === Status.fresh) {
    if (b.getIsNewborn()) { gm.setupGoToStep(plan, Step.waitThere); return; }
    plan.status = Status.running;
  }
  const isHeld = (): boolean => b.isSpriteBeingHeldByCursor1(bottle);
  switch (plan.step) {
    case Step.goThere:
      b.detachSprites(NO_THROW, ANY_WAY);
      b.resetLocomoteVariables0();
      b.facesFrom = -64;
      b.offBy = b.facesTo = 64;
      b.setsOff = dice(b).percent(50) ? 1 : 0;
      b.locomoteToSprite1(plan.p1);
      break;
    case Step.watch: b.waitAndWatchSprite3(bottle, Move.stand, 0); break;
    case Step.watching:
    case Step.waitingThere:
      if (!isHeld()) { gm.planFailure(); return; }
      if (plan.step === Step.watching && !b.isLocomotionTargetReached(bottle)) { gm.setupGoToStep(plan, Step.goThere); return; }
      if (canSuck(b, bottle)) { gm.setupGoToStep(plan, Step.suck); return; }
      break;
    case Step.watched: gm.setupGoToStep(plan, Step.watch); return;
    case Step.suck:
      plan.goto = 0;
      b.about = bottle;
      b.resetStack(Reset.AfterAction, 5);
      b.newState(State.sucklingStand);
      break;
    case Step.sucked: if (b.getPetBiorhythm2(Need.fullness) < FULL || b.getIsNewborn()) { gm.setupGoToStep(plan, Step.done); return; } break;
    case Step.wipe: b.playUAction4(Move.wash, 0, bottle, plan.sp2, true); break;
    case Step.done: succeed(b); return;
    case Step.waitThere: b.waitAndWatchSprite3(bottle, Move.lookUpNewborn, 0); break;
    case Step.waitedThere: gm.setupGoToStep(plan, Step.waitThere); return;
  }
  if (plan.plan !== Plan.SuckleSprite) return;
  const phase = plan.step % 4;
  if (phase === 1) { if (b.isSpriteInContainer1(bottle)) gm.planFailure(); }
  else if (phase === 2) { plan.status = NEXT_STEP; gm.updatePlan(plan); } else if (phase === 3) gm.planFailure();
}

export function suckleSprite(_b: Brain, goal: GoalToken): void {
  goal.listens = 0;
  if (goal.status === Status.fresh) goal.pt.plan = Plan.SuckleSprite;
  else if (goal.status === Status.succeeded || goal.status === Status.failed) goal.status = Status.over;
}

export const STATES = { [State.sucklingStand]: suckStanding, [State.sucklingOnBack]: suckOnBack };
export const PLANS = { [Plan.SuckleSprite]: planSuckleSprite };
export const GOALS = { [Goal.SuckleSprite]: suckleSprite };
