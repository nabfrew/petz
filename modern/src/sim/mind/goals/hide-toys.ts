// CH-16: a naughty pet carries the toys behind the carrying case, one after the other. The original has the plan (0x39) and no
// goal that asks for it; so it was never tried, and what keeps it from going on for ever is ours.
import { Reset } from '../../body/script-player';
import { tdiv } from '../../math/petmath';
import { goesBehind, isHidden } from '../../toys/behind-case';
import { petDraws, type Brain } from '../brain';
import { Status, type PlanToken } from '../goal-tokens';
import { endStep, succeed } from '../plans';
import { contains } from '../../toys/geometry';
import { isRooted, isSprite, type Sprite, type Thing } from '../sprites';
import { ANY_WAY, Move, NO_THROW, Plan } from '../words';

/** Steps, times four. */
const Step = {
  choose: 0, toShelf: 4, dockAtShelf: 8, swatOut: 12, toToy: 16, pounce: 20, take: 24, away: 28, behind: 32, drop: 36, out: 40, next: 68, done: 72,
} as const;
const GOES_ON = 1, WORKED = 2, FAILED = 3;
/** After so many misses it lets a toy be. */
const TRIES = 3;
/** A walk that takes longer, in fourteens of frames, leads nowhere. */
const LONG_WALK = 20;
/** Fewer toys are not worth it. */
const ENOUGH = 3;

const dice = (b: Brain): ReturnType<typeof petDraws> => petDraws(b, 'hides toys');

/** On the floor: not on the mantelpiece, on the wall or in the air. */
const isOnFloor = (b: Brain, t: Sprite): boolean => !b.isPointAboveHorizon1(Math.trunc((t.rect[0] + t.rect[2]) / 2), t.rect[3]);
/** What lies about and can be carried off, and is not hidden yet. */
const lyingAbout = (b: Brain): Sprite[] =>
  b.getAllToys(null, false, true).filter((t) => !isRooted(t) && isOnFloor(b, t) && !isHidden(b.pet.run as never, t) && b.getSpriteHoldingSprite1(t) === null);

/** There are toys to hide, and an open case to hide them behind. */
export const canHideToys = (b: Brain): boolean => !b.shl?.screenSaver && b.isShelfHere() && !b.isShelfMinimized() && !b.getIsNewborn() && lyingAbout(b).length >= ENOUGH;

/** To the corner farthest from the case. */
function goAway(b: Brain): void {
  b.resetLocomoteVariables0();
  b.locomoteToPoint2(...b.targetACornerToAvoidSprite(b.caseSprite()));
}

/** turn: which toy it is at; misses: how often it has missed that one. */
export function planNaughtyHideAllToys(b: Brain, plan: PlanToken): void {
  const { gm } = b, goTo = (step: number): void => gm.setupGoToStep(plan, step), part = plan.step - plan.step % 4, phase = plan.step % 4;
  const missed = (back: number): void => {
    plan.misses = plan.misses + 1;
    goTo(plan.misses >= TRIES ? Step.next : back);
  };
  const has = (): boolean => b.controlSprite === plan.sp1;

  if (plan.status === Status.fresh) {
    plan.status = Status.running;
    if (b.shl?.screenSaver) { gm.planFailure(); return; }
    b.toHide = lyingAbout(b);
    plan.toyCount = b.toHide.length;
    plan.turn = plan.misses = 0;
    if (!b.toHide.length) { goTo(Step.done); return; }
  }
  if (plan.step < Step.next && !b.isShelfHere()) { gm.planFailure(); return; }
  // the walks: one that leads nowhere is a miss
  if (phase === GOES_ON && ([Step.toShelf, Step.toToy, Step.away, Step.behind, Step.out] as number[]).includes(part) && plan.stepTicks14 > LONG_WALK) {
    if (part === Step.away) { goBehind(b, plan.sp1); goTo(Step.behind); } else if (part === Step.behind) goTo(Step.drop); else goTo(Step.next);
    return;
  }
  switch (plan.step) {
    case Step.choose: {
      const toy = b.toHide[plan.turn] ?? null;
      plan.misses = 0;
      if (toy === null || toy.vars?.delete || !b.pet.run.area.includes(toy)) { goTo(Step.next); return; }
      plan.sp1 = toy;
      goTo(b.isSpriteInShelf1(toy) ? Step.toShelf : Step.toToy);
      return;
    }
    case Step.toShelf:
      b.resetLocomoteVariables0();
      b.nearEnough = tdiv(b.reach, 2);
      b.locomoteToSprite1(plan.sp1);
      break;
    case Step.dockAtShelf:
      plan.goto = Step.toShelf;
      b.resetDockingVariables0();
      b.bounceDockToSprite2(plan.sp1, -1);
      break;
    case Step.dockAtShelf + FAILED: missed(Step.toShelf); return;
    case Step.swatOut: b.swatSprite1(plan.sp1); break;
    case Step.swatOut + GOES_ON: if (b.getDistanceToSprite1(plan.sp1) > b.reach) { missed(Step.toShelf); return; } break;
    case Step.swatOut + WORKED: if (b.isSpriteInShelf1(plan.sp1)) missed(Step.toShelf); else goTo(Step.toToy); return;
    case Step.toToy:
      b.resetLocomoteVariables0();
      b.atLeastAStep = 1;
      b.nearEnough = tdiv(b.reach, 2);
      b.setsOff = dice(b).percent(20) ? 1 : 0;
      b.locomoteToSprite1(plan.sp1);
      break;
    case Step.toShelf + FAILED:
    case Step.toToy + FAILED: goTo(Step.next); return;
    case Step.pounce:
      plan.goto = Step.toToy;
      b.resetDockingVariables0();
      b.pounceOnSprite1(plan.sp1);
      break;
    case Step.pounce + FAILED:
    case Step.take + FAILED: missed(Step.toToy); return;
    case Step.take:
      plan.goto = Step.toToy;
      b.resetPickUpVariables0();
      b.pickUpSprite4(plan.sp1, Move.takeFromPaw, 0, 0);
      break;
    // it takes a run-up, so that it can go behind the case from the side
    case Step.away:
      if (!has()) { missed(Step.toToy); return; }
      plan.goto = Step.away;
      goAway(b);
      break;
    case Step.away + GOES_ON:
      if (!has()) { missed(Step.toToy); return; }
      if (b.amIOverlappingWithSprite1(b.caseSprite()) || !contains(b.screen(), b.getSpriteLocation1(b.sprite))) break;
      goBehind(b, plan.sp1);
      goTo(Step.behind);
      return;
    case Step.away + WORKED:
    case Step.away + FAILED: goBehind(b, plan.sp1); goTo(Step.behind); return;
    case Step.behind:
      if (!has()) { missed(Step.toToy); return; }
      plan.goto = Step.away;
      b.resetLocomoteVariables0();
      b.touching = b.byMiddles = 1;
      b.nearEnough = tdiv(b.reach, 2);         // (the original's is twice as much: then half of the toys lie beside the case)
      b.locomoteToSprite1(b.caseSprite());
      break;
    case Step.behind + GOES_ON: if (!has()) { missed(Step.toToy); return; } break;
    case Step.behind + FAILED: goTo(Step.drop); return;
    case Step.drop:
      plan.goto = Step.out;
      b.dropSprite2(Move.putDown, null);
      break;
    case Step.out:
      plan.goto = Step.out;
      goAway(b);
      break;
    case Step.out + GOES_ON:
      if (b.amIOverlappingWithSprite1(b.caseSprite()) || !contains(b.screen(), b.getSpriteLocation1(b.sprite))) break;
      goTo(Step.next);
      return;
    case Step.out + WORKED:
    case Step.out + FAILED: goTo(Step.next); return;
    case Step.next: {
      if (has()) b.detachSprites(NO_THROW, ANY_WAY);
      b.drawnWith = null;
      b.drawnHow = -1;
      b.resetStack(Reset.Blend, 5);
      const turn = plan.turn = plan.turn + 1;
      goTo(turn >= plan.toyCount ? Step.done : Step.choose);
      return;
    }
    case Step.done: succeed(b); return;
  }
  if (plan.plan !== Plan.NaughtyHideAllToys) return;
  if (plan.step % 4 === GOES_ON && plan.step < Step.drop) {
    const holder = b.getSpriteHoldingSprite1(plan.sp1);
    if ((holder !== null && holder !== b.sprite) || b.isSpriteInStrongContainer1(plan.sp1)) { goTo(Step.next); return; }
  }
  endStep(b, plan, Plan.NaughtyHideAllToys);
}

function goBehind(b: Brain, toy: Thing): void {
  const kase = b.gCasePtr();
  if (kase === null) return;
  goesBehind(b.sprite, kase);
  if (isSprite(toy)) goesBehind(toy, kase);
  b.resetStack(Reset.Blend, 5);
}

export const PLANS = { [Plan.NaughtyHideAllToys]: planNaughtyHideAllToys };
