// A pet eats: a morsel, which it takes into its mouth, or from a bowl, a mug or a plant, where it stays until it is full or nothing is left.
import { isOn } from '@/core/fixes';
import { fixesOf } from '@/sim/context';
import { Reset } from '../../body/script-player';
import { vetRecord } from '../../pet/petinit';
import { petDraws, type Brain } from '../brain';
import { Cue, NO_TURN } from '../docking';
import { foodCode, isEmpty } from '../food';
import { Status, type GoalToken, type PlanToken } from '../goal-tokens';
import { again, endStep, succeed } from '../plans';
import { CURSOR, attributeOf, isRooted, type Thing } from '../sprites';
import { ANY_WAY, Attr, Ball, Goal, Kind, Move, NO_THROW, Need, Plan, Species, State, Stuff, Trait } from '../words';

const dice = (b: Brain): ReturnType<typeof petDraws> => petDraws(b, 'eats');
/** The vet's book keeps an entry for an hour. */
const FOR = 60;

// ---------------------------------------------------------------- a morsel

/** happened: it has swallowed it. */
function eatWhatItHas(b: Brain, enter: boolean, exit: boolean): void {
  if (enter) {
    b.happened = 0;
    b.pushUAction(Move.playOddly);
  }
  if (exit) { b.stopAnySocialDiversion(); return; }
  const [played, result] = b.popScript(), mouth = b.mapFromUBall(Ball.mouth);
  if (played) return;
  if (b.cued(Cue.bites) && b.holdsBy !== mouth) b.attachSprite(b.about, mouth, 0, -1, null, 1, 0);
  if (!b.happened && b.getHangingSprite() === null) { b.setPlanStepStatus(Status.failed); return; }
  if (b.cued(Cue.inPlace)) {
    b.happened = 1;
    b.ingestSprite(b.getHangingSprite());
    b.mayLook = 1;
    b.setPlanStepStatus(Status.succeeded);
  } else if (result & 1) b.setPlanStepStatus(Status.failed);
}

const Morsel = { take: 0, eat: 4, eaten: 8 } as const;

export function planEatCapturedSprite(b: Brain, plan: PlanToken): void {
  if (plan.status === Status.fresh) {
    plan.status = Status.running;
    if (b.holdsBy === b.mapFromUBall(Ball.mouth)) { b.gm.setupGoToStep(plan, Morsel.eat); return; }
  }
  switch (plan.step) {
    case Morsel.take:
      b.resetPickUpVariables0();
      b.pickUpSprite4(plan.sp1, Move.takeFromPaw, null, 1);
      break;
    case Morsel.eat:
      vetRecord(b, 'TREA', b.getPetBiorhythm2(Need.fatness), FOR);
      b.resetStack(Reset.AfterAction, 5);
      b.newState(State.eatCapturedSprite);
      break;
    case Morsel.eaten: succeed(b); return;
  }
  endStep(b, plan, Plan.EatCapturedSprite);
}

// ---------------------------------------------------------------- at a bowl

const isDrink = (b: Brain, food: Thing): boolean => !!foodCode(b, food)?.doDrink;
/** So far may the bowl be shifted, in pixels, before it loses it. */
const SHIFTED = 3;

function lookIntoBowl(b: Brain): void {
  if (!b.cued(Cue.looksAtIt)) return;
  b.lookForward();
  b.eyeTrackSprite1(b.about, true);
}
/** One mouthful, or one lap at the water. */
function bite(b: Brain): void {
  const food = b.about, code = foodCode(b, food), { run } = b.pet;
  if (attributeOf(food, Attr.kind) === Kind.bowl && code?.getMedicated?.(run, food)) {
    code.setMedicated!(run, food, false);
    vetRecord(b, 'MSCK', b.getPetBiorhythm2(Need.sickness), FOR);
    b.setPetBiorhythm3(Need.sickness, 0);
  }
  if (b.move !== Move.drink) {
    if (dice(b).percent(75) || attributeOf(food, Attr.stuff) === Stuff.catnip) b.petJustAteSomething(food);
    code?.eat?.(run, food);
    if (isEmpty(b, food)) b.resetStack(Reset.AfterAction, 5);
    return;
  }
  if (code?.doDrink) {
    code.doDrink(run, food, b.pet);
    if (!code.isMoreToDrink!(run, food)) b.resetStack(Reset.AfterAction, 5);
  }
  b.content = 0;
}
/** The movement has come to its end once more. */
function hasEnough(b: Brain): boolean {
  if (b.move === Move.drink) return b.count > 3 && dice(b).percent(10);
  return b.getPetBiorhythm2(Need.fullness) === 100 ? dice(b).percent(b.mapTraitToRange(Trait.energy, 0, 100)) : isEmpty(b, b.about);
}

/** move: whether it eats or drinks. count: how often. place: where the bowl was. */
function eatFromBowl(b: Brain, enter: boolean, exit: boolean): void {
  const food = b.about;
  if (enter) {
    b.move = isDrink(b, food) || attributeOf(food, Attr.stuff) === Stuff.water ? Move.drink : Move.eat;
    b.pushUAction(b.move);
    b.count = 0;
    // drawn in its place among the parts of the head, when that is turned to us
    if (Math.abs(b.getSpriteRotation1(b.sprite)) <= 64 && attributeOf(food, Attr.stuff) !== Stuff.catnip) b.attachSprite(food, b.mapFromUBall(Ball.mouth), 0, -1, null, 0, 1);
    b.place = [...b.getSpriteLocation1(food)];
  }
  if (exit) {
    if (b.getPetBiorhythm2(Need.catnip) > 10) b.gotCatnip = 1;
    b.detachSprites(NO_THROW, ANY_WAY);
    return;
  }
  const [played, result] = b.popScript();
  if (played) return;
  lookIntoBowl(b);
  if (b.cued(Cue.eats)) bite(b);
  const [x, y] = b.getSpriteLocation1(food), [wasX, wasY] = b.place;
  if (Math.abs(wasX - x) >= SHIFTED || Math.abs(wasY - y) >= SHIFTED) { b.setPlanStepStatus(Status.failed); return; }
  b.place = [x, y];
  if (b.getBallPoint(b.sprite, b.mapFromUBall(Ball.mouth))[1] >= b.getSpriteDrawRect1(food)[3]) { b.setPlanStepStatus(Status.failed); return; }
  if (!(result & 1)) return;
  b.count += 1;
  if (hasEnough(b)) { b.setPlanStepStatus(Status.succeeded); return; }
  b.pushUAction(b.move);
  if (!b.popScript()[0]) lookIntoBowl(b);
}

const Bowl = {
  goThere: 0, lineUp: 4, liningUp: 5, notInLine: 7, eat: 8, eaten: 10, comment: 12, commented: 14,
  follow: 36, following: 37, ask: 40, asking: 41, asked: 42, done: 72,
} as const;

/** Its nose over the bowl, and turned to us as much as it eats well. */
function lineUpAt(b: Brain, food: Thing): void {
  const facing = b.getSpriteRotation1(b.sprite), isCatnip = attributeOf(food, Attr.stuff) === Stuff.catnip;
  b.resetDockingVariables0();
  b.dockMove = Move.stepUpTo;
  b.ownBall = b.mapFromUBall(Ball.nose);
  b.lookForward();
  b.eyeTrackSprite1(food);
  if (!isCatnip) b.dockFacing = facing > 64 && facing < 128 ? 50 : facing > -128 && facing < -64 ? -50 : facing;
  b.drawnWith = food;
  b.drawnHow = food === null ? -1 : isCatnip ? 3 : 1;
  [b.dockAside, b.dockBelow] = foodCode(b, food)?.getEatOffset?.(b.dockFacing === NO_TURN ? facing : b.dockFacing) ?? [0, 0];
  b.bounceDockToSprite2(food, -1);
}

/** outOfLine: 1 once it could not get into line. When another pet or the hand has the bowl, it goes after it and asks. */
export function planEatDrinkFromBowl(b: Brain, plan: PlanToken): void {
  const { gm } = b, { sp1: food } = plan, goTo = (step: number): void => gm.setupGoToStep(plan, step);
  if (plan.status === Status.fresh) {
    plan.status = Status.running;
    plan.outOfLine = 0;
  }
  switch (plan.step) {
    case Bowl.goThere:
      if (b.amIAttachedToSprite1(food)) b.detachSprites(NO_THROW, ANY_WAY);
      b.resetLocomoteVariables0();
      Object.assign(b, { headFollows: 1, offBy: 64, setsOff: dice(b).percent(10) ? 1 : 0, atLeastAStep: plan.outOfLine });
      b.locomoteToSprite1(plan.p1);
      break;
    case Bowl.lineUp:
      b.detachSprites(NO_THROW, ANY_WAY);
      plan.goto = 0;
      lineUpAt(b, food);
      break;
    case Bowl.liningUp: if (plan.ticks14 > 30) { gm.planFailure(); return; } break;
    case Bowl.notInLine:
      plan.outOfLine = 1;
      goTo(Bowl.goThere);
      return;
    case Bowl.eat:
      plan.goto = 0;
      b.about = food;
      b.resetStack(Reset.AfterAction, 5);
      b.newState(State.eatDrinkFromBowl);
      vetRecord(b, 'BFED', b.getPetBiorhythm2(Need.fatness), FOR);
      break;
    case Bowl.eaten: if (dice(b).percent(b.mapTraitToRange(Trait.energy, 25, 90))) { goTo(Bowl.done); return; } break;
    case Bowl.comment:
      plan.goto = Bowl.done;
      b.playUAction4(b.getPetBiorhythm2(Need.fullness) <= 95 ? Move.enjoyedIt : Move.burp, 1, food, CURSOR, true);
      break;
    case Bowl.commented: goTo(Bowl.done); return;
    case Bowl.follow:
      b.resetLocomoteVariables0();
      b.offBy = 32;
      b.locomoteToSprite1(plan.p1);
      break;
    case Bowl.ask:
      plan.goto = Bowl.follow;
      b.playUAction4(Move.asksForIt, 0, food, b.getSpriteHoldingSprite1(food), true);
      break;
    case Bowl.asking:
    case Bowl.following:
      if (plan.step === Bowl.asking && !b.isLocomotionTargetReached(food)) { goTo(Bowl.follow); return; }
      if (b.getSpriteHoldingSprite1(food) === null) {
        b.resetStack(Reset.AfterAction, 5);
        goTo(Bowl.goThere);
        return;
      }
      break;
    case Bowl.asked: if (plan.stepTicks14 > 10) gm.planFailure(); else goTo(Bowl.ask); return;
    case Bowl.done: succeed(b); return;
  }
  if (plan.plan !== Plan.EatDrinkFromBowl) return;
  if (plan.step % 4 === 1) {
    if (b.isSpriteInContainer1(food) && !isRooted(food) && plan.step !== Bowl.comment + 1) { gm.planFailure(); return; }
    const holder = b.getSpriteHoldingSprite1(food);
    if (holder !== null && holder !== b.sprite && plan.step < Bowl.comment) { goTo(Bowl.follow); return; }
  }
  endStep(b, plan, Plan.EatDrinkFromBowl);
}

// ---------------------------------------------------------------- the goal

const GET_IT_OUT = 0, TAKE_IT = 1, SWALLOW = 2, AT_THE_BOWL = 3, SNUB = 4;
/** For so long after a snub, in seconds, it is not even polite about what it does not like. */
const OFFENDED = 30;
const isBowl = (food: Thing): boolean => attributeOf(food, Attr.kind) === Kind.bowl || (attributeOf(food, Attr.kind) === Kind.seed && isRooted(food));

/** stage: which part of it. tries: how often it has tried. */
export function eat(b: Brain, goal: GoalToken): void {
  const { pt, sp1: food } = goal;
  goal.listens = 1;
  if (goal.status === Status.fresh) {
    goal.tries += 1;
    if (goal.tries > 3) {
      goal.givesWay = 1;
      Object.assign(pt, { plan: Plan.Metascript, move: Move.givesUpFood, busy: 1, makesRoom: 0 });
      return;
    }
    const isFree = isRooted(food);
    if (food === null || (b.isSpriteInStrongContainer1(food) && !isFree)) { goal.status = Status.over; return; }
    if (b.isSpriteInContainer1(food) && !isFree) goal.stage = GET_IT_OUT;
    else if (!b.meetFoodFinickinessRequirement(food)) goal.stage = SNUB;
    else goal.stage = isBowl(food) ? AT_THE_BOWL : b.getHangingSprite() === food ? SWALLOW : TAKE_IT;
    switch (goal.stage) {
      case GET_IT_OUT: pt.plan = Plan.SwatSprite; break;
      case TAKE_IT:
        b.resetStack(Reset.Blend, 5);
        pt.plan = b.canISnagHang() && b.isSpriteBeingHeldByCursor1(food) ? Plan.SnagHangFromSprite : b.adjSpecies === Species.cat ? Plan.StalkAttackSprite : Plan.PickUpSprite;
        [pt.byEnd, pt.keeps] = [0, 1];
        break;
      case SWALLOW: pt.plan = Plan.EatCapturedSprite; break;
      case AT_THE_BOWL: pt.plan = Plan.EatDrinkFromBowl; break;
      case SNUB:
        goal.givesWay = 1;
        // CH-13: it remembers its last snub, and bats away what comes too soon after it
        if (!isOn(fixesOf(b.pet.run), 'CH-13')) pt.plan = Plan.SnubSprite;
        else pt.plan = b.timeNow() - b.snubbedAt < OFFENDED ? Plan.SwatSprite : Plan.SnubSpriteFinicky;
        break;
    }
  } else if (goal.status === Status.succeeded) {
    if (pt.plan === Plan.PickUpSprite || goal.stage >= SWALLOW || (goal.tries > 3 && dice(b).percent(50))) goal.status = Status.over;
    else {
      goal.tries = 0;
      again(b);
    }
  } else if (goal.status === Status.failed) {
    if (b.isSpriteBeingHeldByCursor1(food) && b.gm.getCurrentGoalOf(Goal.TrainTricks, food, null, 0) !== null) goal.status = Status.over; else again(b);
  }
}

export const STATES = { [State.eatCapturedSprite]: eatWhatItHas, [State.eatDrinkFromBowl]: eatFromBowl };
export const PLANS = { [Plan.EatCapturedSprite]: planEatCapturedSprite, [Plan.EatDrinkFromBowl]: planEatDrinkFromBowl };
export const GOALS = { [Goal.Eat]: eat };
