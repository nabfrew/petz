// A naughty pet: it shows off some bad manners, or throws the toys about, those in the carrying case first.
import { isOn } from '@/core/fixes';
import { fixesOf } from '@/sim/context';
import { petDraws, pick, type Brain } from '../brain';
import { tdiv } from '../../math/petmath';
import { Status, type GoalToken, type PlanToken } from '../goal-tokens';
import { endStep, succeed } from '../plans';
import { CASE, theCase, type Thing } from '../sprites';
import { canHideToys } from './hide-toys';
import { ANY_WAY, Goal, Move, NO_THROW, Plan } from '../words';

/** CH-16: of a hundred times that it is naughty with enough toys about, it hides them so often. */
const HIDES_TOYS = 10;

const dice = (b: Brain): ReturnType<typeof petDraws> => petDraws(b, 'naughty');

// ---------------------------------------------------------------- bad manners

/** The way it has to be turned for some of them, from and to; the others are done as it stands. */
const TURNED: Partial<Record<number, readonly [from: number, to: number]>> = { [Move.badManners3]: [30, 50], [Move.badManners4]: [-32, 32] };
const Manners = { turn: 0, play: 4, done: 8 } as const;
const MANNERS = [Move.badManners1, Move.badManners2, Move.badManners3, Move.badManners4];

/** move: which. way: how it turns first. */
export function planNaughtyMetascript(b: Brain, plan: PlanToken): void {
  const { gm } = b;
  if (plan.status === Status.fresh) {
    plan.status = Status.running;
    const turned = TURNED[plan.move];
    if (!turned) {
      if ((MANNERS as number[]).includes(plan.move)) gm.setupGoToStep(plan, Manners.play); else gm.planFailure();
      return;
    }
    b.detachSprites(NO_THROW, ANY_WAY);
    const now = b.getSpriteRotation1(b.sprite), [from, to] = turned, way = now < from ? from : now > to ? to : now;
    plan.way = way;
    if (way === now) { gm.setupGoToStep(plan, Manners.play); return; }
  }
  if (plan.step === Manners.turn) { b.lookAtUser(); b.bounceToRotation1(plan.way); }
  else if (plan.step === Manners.play) b.playUAction4(plan.move, 0, plan.sp1, plan.sp2, true);
  else if (plan.step === Manners.done) { succeed(b); return; }
  endStep(b, plan, Plan.NaughtyMetascript);
}

// ---------------------------------------------------------------- a mess

/** Which toys it is about (toys). */
const Toys = { inCase: 0, all: 1 } as const;
/** Steps, times four, with some of their phases: one round for a toy in the case, one for a toy that lies about. */
const Step = {
  choose: 0, toShelf: 4, walkingToShelf: 5, dockAtShelf: 8, missedShelf: 11, swatOut: 12, swattingOut: 13, swattedOut: 14, toToy: 16, walkingToToy: 17, atToy: 18, dockAtToy: 20, missedToy: 23,
  swat: 24, swatting: 25, swatted: 26, missedSwat: 27, next: 68, done: 72,
} as const;
/** After so many misses in a row it lets the toy be, and after twice as many the whole mess. */
const TRIES = 3;
/** A walk to a toy that takes longer, in fourteens of frames, goes round and round the case. */
const LONG_WALK = 20;

const toysInCase = (b: Brain): Thing[] => b.getAllToys(theCase(b.pet.run) !== null ? CASE : null, false, true, b.toys);
/** The toy whose turn it is, null once it is gone. */
function toyNow(b: Brain, turn: number): Thing {
  const toy = b.toys[turn] ?? null;
  return toy !== null && typeof toy === 'object' && toy.vars?.delete ? null : toy;
}

/** turn: which toy it is at; misses: in a row; letBe: how many toys in the case it lets be. */
export function planNaughtyMakeAMess(b: Brain, plan: PlanToken): void {
  const { gm } = b, givesUp = isOn(fixesOf(b.pet.run), 'OB-270');
  const goTo = (step: number): void => gm.setupGoToStep(plan, step);
  /**
   * With the case between it and the toy it stands where it wants to be, and still cannot get at the toy: in the original
   * it walks there and tries again for ever, or never gets there at all, but walks round the case (OB-270).
   */
  const missed = (back: number, isHopeless = false): void => {
    if (!givesUp) { goTo(back); return; }
    const before = plan.misses, misses = plan.misses = isHopeless ? before + TRIES - before % TRIES : before + 1;
    if (misses >= 2 * TRIES) gm.planFailure();
    else if (misses % TRIES) goTo(back);
    else { if (plan.toys === Toys.inCase) plan.letBe = plan.letBe + 1; goTo(Step.next); }
  };
  const isTooFar = (): boolean => b.getDistanceToSprite1(plan.sp1) > b.reach;

  if (plan.status === Status.fresh) {
    plan.status = Status.running;
    if (b.shl?.screenSaver) { gm.planFailure(); return; }
    if (givesUp) plan.misses = plan.letBe = 0;
    const inCase = toysInCase(b).length, all = b.getAllToys(null, false, false, b.toys).length;
    plan.toys = (inCase < 5 && all - inCase > 10) || b.shl.place === 0 ? Toys.all : Toys.inCase;
    if (plan.toys === Toys.all) { plan.toyCount = all; plan.turn = 0; }
  }
  switch (plan.step) {
    case Step.choose:
      if (!b.isShelfHere()) { gm.planFailure(); return; }
      if (plan.toys === Toys.all) {
        const toy = toyNow(b, plan.turn);
        if (toy !== plan.sp1) plan.sp1 = toy;
        if (toy === null) gm.planFailure(); else goTo(Step.toToy);
        return;
      }
      {
        const count = plan.toyCount = toysInCase(b).length, turn = givesUp ? plan.letBe : 0;
        if (turn >= count) { goTo(Step.done); return; }
        plan.turn = turn;
        plan.sp1 = b.toys[turn]!;
      }
      goTo(Step.toShelf);
      return;
    case Step.toShelf:
      b.resetLocomoteVariables0();
      b.nearEnough = tdiv(b.reach, 2);
      b.locomoteToSprite1(plan.p1);
      break;
    case Step.walkingToShelf:
    case Step.walkingToToy:
      if (givesUp && plan.stepTicks14 > LONG_WALK) { missed(Step.choose, true); return; }
      break;
    case Step.dockAtShelf:
    case Step.dockAtToy:
      plan.goto = plan.step === Step.dockAtShelf ? Step.toShelf : Step.toToy;
      b.resetDockingVariables0();
      b.bounceDockToSprite2(plan.sp1, -1);
      break;
    case Step.missedShelf: missed(Step.toShelf); return;
    case Step.missedToy: missed(Step.toToy); return;
    case Step.swatOut:
    case Step.swat:
      if (givesUp) plan.misses = 0;
      b.swatSprite1(plan.sp1);
      break;
    case Step.swattingOut: if (isTooFar()) { goTo(Step.toShelf); return; } break;
    case Step.swattedOut: if (b.isSpriteInShelf1(plan.sp1)) { goTo(Step.toShelf); return; } break;
    case Step.toToy:
      b.resetLocomoteVariables0();
      b.atLeastAStep = 1;
      b.nearEnough = tdiv(b.reach, 2);
      b.setsOff = dice(b).percent(20) ? 1 : 0;
      b.locomoteToSprite1(plan.p1);
      break;
    case Step.atToy: if (b.getSpriteSpeed1(plan.sp1) > 0) { goTo(Step.next); return; } break;
    case Step.swatting: if (isTooFar()) { goTo(Step.toToy); return; } break;
    case Step.swatted: goTo(Step.next); return;
    case Step.missedSwat: goTo(Step.toToy); return;
    case Step.next: {
      const turn = plan.turn + 1;
      plan.turn = turn;
      goTo(turn >= plan.toyCount ? Step.done : Step.choose);
      return;
    }
    case Step.done: succeed(b); return;
  }
  if (plan.plan !== Plan.NaughtyMakeAMess) return;
  if (plan.step % 4 === 1 && plan.step >= Step.toShelf && plan.step < Step.next) {
    const holder = b.getSpriteHoldingSprite1(plan.sp1);
    if ((holder !== null && holder !== b.sprite) || b.isSpriteInStrongContainer1(plan.sp1)) { goTo(Step.next); return; }
  }
  endStep(b, plan, Plan.NaughtyMakeAMess);
}

export function naughty(b: Brain, goal: GoalToken): void {
  goal.listens = 1;
  if (goal.status === Status.fresh) {
    const chance = dice(b);
    goal.givesWay = 1;
    if (isOn(fixesOf(b.pet.run), 'CH-16') && canHideToys(b) && petDraws(b, 'hides toys').percent(HIDES_TOYS)) { goal.pt.plan = Plan.NaughtyHideAllToys; return; }
    if (chance.percent(80)) { goal.pt.plan = Plan.NaughtyMetascript; goal.pt.move = pick(chance, MANNERS)!; } else goal.pt.plan = Plan.NaughtyMakeAMess;
  } else if (goal.status === Status.succeeded || goal.status === Status.failed) goal.status = Status.over;
}

export const PLANS = { [Plan.NaughtyMetascript]: planNaughtyMetascript, [Plan.NaughtyMakeAMess]: planNaughtyMakeAMess };
export const GOALS = { [Goal.Naughty]: naughty };
