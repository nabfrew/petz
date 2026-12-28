// A pet shows what it feels, or is hit by something it cannot help reacting to: one movement, and then what comes of it.
import { looksOf, ruffle } from '../../draw/fur';
import type { Looks } from '../../looks/looks';
import { petDraws, type Brain } from '../brain';
import { Reset } from '../../body/script-player';
import { normAngle } from '../../math/petmath';
import { Taste } from '../genes';
import { GoalToken, Status, type PlanToken } from '../goal-tokens';
import { endStep, succeed } from '../plans';
import { ANY_WAY, Attr, Goal, Need, Plan, Show, Species, State, Trait } from '../words';
import { attributeOf, isPet } from '../sprites';

const dice = (b: Brain): ReturnType<typeof petDraws> => petDraws(b, 'emotional');

// ---------------------------------------------------------------- it is sprayed, or jumps for some other reason

/** Its hair stands on end for so many frames: quickly up, slowly down again. It lets go of what it held at a certain one. */
const BRISTLES = 9, RISES = 3, MOST = 10, LETS_GO_AT = 5;

function bristle(b: Brain, by: number): void {
  const looks: (Looks & { nAddOrig?: number | null }) | null = looksOf(b);
  if (looks === null) return;
  for (let ball = looks.numBallz + (looks.nAddOrig ?? looks.numAddBallz) - 1; ball >= 0; ball--) ruffle(looks, ball, by);
}

/** move: the movement; variant: its hair stands on end. */
export function jumpFromIt(b: Brain, begins: boolean, ends: boolean): void {
  const { gm } = b;
  if (begins) {
    gm.setGoalProcessing(false);
    b.resetStack(Reset.AtOnce, 5);
    b.supressNextAutoTransition();
    b.count = 0;
    b.setHeadTracking(1, b.about, 0, 2500, 0);
    b.pushUAction(b.move);
  }
  if (ends) {
    if (!gm.processing) gm.setGoalProcessing(true);
    b.defuzzPet();
    return;
  }
  if (b.variant) {
    const frame = b.count;
    if (frame < BRISTLES) {
      bristle(b, frame <= RISES ? Math.trunc(frame * Math.fround(MOST / 3)) : MOST - Math.trunc((frame - RISES) * Math.fround(MOST / 6)));
      b.count = frame + 1;
    } else if (frame === BRISTLES) b.defuzzPet();
  }
  if (b.count === LETS_GO_AT) b.detachSprites(100, ANY_WAY);
  const [played, result] = b.popScript();
  if (!played && (result & 1)) gm.setGoalProcessing(true);
}

const JUMP = 0, JUMPED = 4;

/** Some take even this for a pleasure (Taste.pleasure). */
const LIKES_IT = 2;

/** move: the movement; hairUp: its hair stands on end. */
export function planSprayed(b: Brain, plan: PlanToken): void {
  if (plan.status === Status.fresh) {
    plan.status = Status.running;
    b.content = b.pickSpriteAttitudeState(Taste.pleasure) === LIKES_IT ? 1 : 0;
  }
  if (plan.step === JUMP) {
    b.about = plan.sp1;
    b.move = plan.move;
    b.variant = plan.hairUp !== 0 ? 1 : 0;
    b.newState(State.sprayed);
  } else if (plan.step === JUMPED) { succeed(b); return; }
  endStep(b, plan, Plan.Sprayed);
}

export function sprayed(_b: Brain, goal: GoalToken): void {
  goal.listens = 0;
  if (goal.status === Status.fresh) {
    goal.givesWay = 1;
    goal.pt.plan = Plan.Sprayed;
    goal.pt.move = goal.move;
    goal.pt.hairUp = goal.hairUp;
  } else if (goal.status === Status.succeeded || goal.status === Status.failed) goal.status = Status.over;
}

// ---------------------------------------------------------------- it shows a feeling

const Step = { turnAway: 0, notTurned: 3, show: 4, shown: 8 } as const;
/** So far off it need not turn. */
const NEARLY = 25;

/** After it has growled at somebody, or been ashamed, it may do something about it: the goal that follows. */
function whatFollows(b: Brain, plan: PlanToken): void {
  const { sp1 } = plan, goal = b.gm.activeGoalToken(), chance = dice(b), isCat = b.adjSpecies === Species.cat;
  if (plan.move === Show.growl) {
    if (isPet(sp1)) {
      const catsFight = isCat && attributeOf(sp1, Attr.species) === Species.cat && chance.percent(80) && b.getPetBiorhythm2Of(sp1, Need.age) > 20;
      goal.nextGoal = catsFight ? Goal.CatFight : Goal.WrestlePet;
      goal.nextOrder = 1;
    } else if (chance.percent(b.mapTraitToRange(Trait.playfulness, 80, 10)) && !isCat && sp1 !== b.cursorSprite) goal.nextGoal = Goal.BurySprite;
  } else if (plan.move === Show.shame && !isPet(sp1) && chance.percent(75)) goal.nextGoal = Goal.BringToyInShame;
}

/** move: the movement; turnsFirst: 0 for doing it as it stands; look: a mean one 1, a sad one 0. */
export function planEmotional(b: Brain, plan: PlanToken): void {
  const { gm } = b;
  if (plan.status === Status.fresh) {
    plan.status = Status.running;
    if (plan.look === 1) b.eyes('mean'); else if (plan.look === 0) b.eyes('sad');
  }
  switch (plan.step) {
    case Step.turnAway: {
      const way = plan.sp1 === null ? dice(b).range(-10, 10) : normAngle(b.getAngleBetweenSprites2(b.sprite, plan.sp1) + 128);
      if (Math.abs(way - b.getSpriteRotation1(b.sprite)) < NEARLY || plan.turnsFirst === 0) { gm.setupGoToStep(plan, Step.show); return; }
      b.bounceToRotation1(way);
      if (plan.sp1 !== null) b.lookAtSprite1(plan.sp1);
      break;
    }
    case Step.notTurned: if (plan.stepTicks14 > 10) gm.planFailure(); else gm.setupGoToStep(plan, Step.turnAway); return;
    case Step.show:
      whatFollows(b, plan);
      b.playUAction4(plan.move, 0, plan.sp1, plan.sp2, true);
      break;
    case Step.shown: succeed(b); return;
  }
  endStep(b, plan, Plan.Emotional);
}

/** sp2, or else sp1: about whom. move, turnsFirst, look: as the plan has them. In their places it then keeps the goal that is to follow (nextGoal), -1 for none, and that one's first two orders. */
export function emotional(b: Brain, goal: GoalToken): void {
  const { pt } = goal;
  goal.listens = 1;
  if (goal.status === Status.fresh) {
    goal.givesWay = 1;
    pt.plan = Plan.Emotional;
    if (goal.sp2 !== null) { pt.sp1 = goal.p2; goal.sp1 = goal.sp2; }
    [pt.move, pt.turnsFirst, pt.look] = [goal.move, goal.turnsFirst, goal.look];
    goal.nextGoal = goal.nextOrder = goal.nextOrder2 = -1;
  } else if (goal.status === Status.succeeded) {
    goal.status = Status.over;
    if (goal.nextGoal === -1 || (isPet(pt.sp1) && b.isPetInAnAlignmentGoal(goal.sp2))) return;
    b.gm.addGoal(new GoalToken(goal.nextGoal, goal.priority, goal.sp1, null, goal.nextOrder, goal.nextOrder2));
  } else if (goal.status === Status.failed) goal.status = Status.over;
}

export const STATES = { [State.sprayed]: jumpFromIt };
export const PLANS = { [Plan.Sprayed]: planSprayed, [Plan.Emotional]: planEmotional };
export const GOALS = { [Goal.Sprayed]: sprayed, [Goal.Emotional]: emotional };
