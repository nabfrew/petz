// A pet brings a thing (sp1) to somebody: gets it out of what it is in, takes it, off the player's hand too, and goes.
import { petDraws, type Brain } from '../brain';
import { Fetching, Status, type GoalToken } from '../goal-tokens';
import { again, overWithPlan, takeHoldOf } from '../plans';
import { isPet } from '../sprites';
import { ANY_WAY, Goal, Move, Plan, Trait } from '../words';

const GET_OUT = 0, TAKE = 1, BRING = 2;

export function bringSpriteToSprite(b: Brain, goal: GoalToken): void {
  const { pt, sp1: thing } = goal;
  goal.listens = 1;
  if (goal.status === Status.fresh) {
    if (b.isSpriteInStrongContainer1(thing)) { goal.status = Status.over; return; }
    goal.stage = b.isSpriteInContainer1(thing) ? GET_OUT : b.getHangingSprite() === thing ? BRING : TAKE;
    if (goal.stage === GET_OUT) pt.plan = Plan.SwatSprite;
    else if (goal.stage === TAKE) takeHoldOf(b, pt, thing);
    else pt.plan = Plan.BringSpriteToSprite;
  } else if (goal.status === Status.succeeded && goal.stage < BRING) again(b);
  else overWithPlan(goal);
}

// ---------------------------------------------------------------- told to (CH-18)

const CONSIDER = 0, GO = 1, DELIVER = 2;
/** So often it thinks about it, and so often it tries to get at the thing. */
const THOUGHTS = 3, TRIES = 8;

/**
 * "Fetch the ball": the player wants it (sp1) brought to sp2. A pet shows that it knows what is meant and thinks about it,
 * the clever ones not for long; if it still does not feel like it the third time it leaves it at that. Nothing in the
 * original ever begins this goal. Here it does not first hit at a thing that lies free, as it was to there, and does not
 * try for ever.
 * fetches: one of Fetching. Without a thing it shows that it has heard, and looks round among the toys. stage: how far it is.
 */
export function fetchOnCommand(b: Brain, goal: GoalToken): void {
  const { pt, sp1: thing } = goal, chance = petDraws(b, 'fetch'), over = (): void => { goal.status = Status.over; };
  goal.listens = 0;
  if (goal.status === Status.succeeded || goal.status === Status.failed) {
    if (goal.stage === DELIVER) { over(); return; }
    if (goal.fetches === Fetching.nothing) goal.stage++;
    again(b);
    return;
  }
  if (goal.status !== Status.fresh) return;
  // (the original lets nothing get at it until it has brought the thing; here it hears on its way what else it is told)
  if (goal.fetches === Fetching.nothing) {
    if (goal.stage === DELIVER) over();
    else if (goal.stage === GO) pt.plan = Plan.LookAroundAtToys;
    else [pt.plan, pt.move] = [Plan.ReactToSound, Move.pricksEars];
    return;
  }
  const holder = b.getSpriteHoldingSprite1(thing);
  if (thing === null || b.isSpriteInStrongContainer1(thing) || (isPet(holder) && holder !== b.sprite)) { over(); return; }
  if (goal.stage === CONSIDER) {
    if (!chance.percent(b.mapTraitToRange(Trait.intelligence, 10, 60))) {
      if (++goal.tries === THOUGHTS) { over(); return; }
      b.detachSprites(chance.range(5, 10), ANY_WAY);
      [pt.plan, pt.move] = [Plan.ReactToSound, Move.knowsToy];
      return;
    }
    if (holder !== b.sprite) b.detachSprites(chance.range(5, 10), ANY_WAY);
    goal.stage = GO;
    goal.tries = 0;
  }
  goal.listens = 1;
  if (holder === b.sprite) { goal.stage = DELIVER; pt.plan = Plan.BringSpriteToSprite; return; }
  if (++goal.tries > TRIES) { over(); return; }
  b.lookAtSprite1(thing);
  if (b.isSpriteInContainer1(thing)) pt.plan = Plan.SwatSprite; else takeHoldOf(b, pt, thing);
}

export const GOALS = { [Goal.BringSpriteToSprite]: bringSpriteToSprite, [Goal.VoiceBringSprite]: fetchOnCommand };
