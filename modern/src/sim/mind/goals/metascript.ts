// A single movement, played to its end. Most of what pets do is made of these: a goal gives one with what it is about
// (`about`, `other`), and what the movement then does to those, its script says at the right moment, by a cue.
import { petDraws, type Brain } from '../brain';
import { ahead } from '../directions';
import { brainOf } from '../events';
import { fixesOf } from '@/sim/context';
import { Channel } from '../../body/fudgers';
import { Reset } from '../../body/script-player';
import { normAngle } from '../../math/petmath';
import { FIRST_ADDED } from '../gestures';
import { GoalToken, Status, type PlanToken } from '../goal-tokens';
import { endStep, overWithPlan, succeed } from '../plans';
import { AdjMatch, CURSOR, M_ALL, T_EQ, attributeOf, isPet, isShelfHere, isSprite, type Sprite, type Thing } from '../sprites';
import { Attr, Ball, Goal, Kind, Move, Need, Plan, Priority, State, Stuff, Trait, Voice } from '../words';
import { drawBeside, putInScene, setHeading, setSpeed } from '../../toys/holding';
import { makeEarthHere } from '../../toys/dug';
import { cursorOf } from '../../scene/cursor';
import { stateOf } from '../../toys/state';

/** What the scripts say. */
const Cue = {
  /** It has coughed something up. */
  coughUp: 3,
  lookAtFirst: 4, lookAtSecond: 5, push: 6,
  /** It touches the first one, which sounds; it only sounds. */
  use: 8, sound: 9,
  digDeeper: 10, fillUp: 11,
  /** Now it sleeps; the others come over and over while it does. */
  asleep: 13, breatheIn: 14, breatheOut: 15, sigh: 16,
  scare: 18,
} as const;
/** Sounds a toy makes. */
const Foley = { used: 2, handled: 8 } as const;
/** So many hairballs are enough. */
const MOST_HAIRBALLS = 3;

const dice = (b: Brain): ReturnType<typeof petDraws> => petDraws(b, 'movement');

/** The earth that flies when it digs. */
export function removeDirt(b: Brain): void {
  const dirt = b.earth;
  if (dirt) b.pet.run.beh[dirt.id]?.setShouldIBeDeleted?.(b.pet.run, dirt);
}

function dig(b: Brain): void {
  const { run } = b.pet, hole = b.other, chance = dice(b);
  if (attributeOf(hole, Attr.kind) !== Kind.hole) return;
  b.earth ??= makeEarthHere(run, ...b.getDrawPoint());
  const dirt = b.earth;
  if (isShelfHere(b)) {
    const kase = b.gCasePtr();
    drawBeside(dirt, kase, kase !== null ? 0 : -1);
  }
  for (const [cue, spread, paw] of [[Cue.digDeeper, 15, Ball.frontPaw], [Cue.fillUp, 5, Ball.hindPaw]] as const) {
    if (!b.cued(cue)) continue;
    const deeper = cue === Cue.digDeeper, earth = run.beh[dirt.id]!;
    run.beh[(hole as Sprite).id]?.dig?.(run, hole as Sprite, deeper);
    const way = normAngle(b.getSpriteRotation1(b.sprite) + chance.range(-spread, spread)), [x, y] = b.getBallPoint(b.sprite, b.mapFromUBall(paw));
    if (deeper) earth.doDigsAnimation!(run, dirt, x, y, way); else earth.doFillAnimation!(run, dirt, x, y, way);
  }
}

/** It gives a pet or a toy a push with its nose. True: it is done with that, a pet has taken note. */
function push(b: Brain): boolean {
  if (isPet(b.other)) {
    const other = brainOf(b.other);
    if (other?.getIsNewborn()) {
      interrupt(other, Move.tumbleAway);
      return false;
    }
    if (!b.amIAChildToYou(b.other)) other?.gm.addGoal(new GoalToken(Goal.Nudged, Priority.now, null, b.sprite));
    b.setPlanStepStatus(Status.succeeded);
    return true;
  }
  const thing = b.about, speed = dice(b).range(5, 20), facing = b.getSpriteRotation1(b.sprite), way = normAngle(facing < 0 ? facing + 128 : 128 - facing);
  if (isSprite(thing) && thing.vars) { setSpeed(thing, speed); setHeading(thing, way); }
  if (thing === CURSOR) Object.assign(stateOf(cursorOf(b.pet.run)), { speed, heading: way });     // (this makes the hand look busy, no more)
  b.setUsed(thing);
  return false;
}

/** Another pet does something at once, whatever it was doing. */
function interrupt(other: Brain, move: number): void {
  other.resetStack(Reset.AtOnce, 5);
  other.supressNextAutoTransition();
  other.pushUAction(move);
}

/** A hairball, or from a messy pet now and then a fishbone, unless enough lie about. It is what the plan goes on with. */
function coughUp(b: Brain): void {
  const { run } = b.pet, chance = dice(b), mess = b.getTraitValue2(b.sprite, Trait.messiness);
  const lying = b.areaCollectHosts(new AdjMatch(M_ALL, [[Attr.stuff, T_EQ, Stuff.hair]]), 0).length, isBone = mess === 100 && chance.percent(50);
  let what: Thing = b.cursorSprite;
  if (lying < MOST_HAIRBALLS) {
    what = run.dllNew!(isBone ? 'Fish Bone' : 'Hair Ball');
    run.initToy!(what, true);
    putInScene(run as never, what as Sprite);
    b.setSpriteDrawPoint(what, ...b.getBallPoint(b.sprite, b.mapFromUBall(Ball.mouth)));
    b.setSpriteVelocity(what, ...ahead([0, 0], b.getSpriteRotation1(b.sprite), 10, fixesOf(run)));
  }
  b.gm.activeGoalToken().pt.sp1 = what;
  b.hairballs = mess > 0 && chance.percent(50) ? 1 : 0;
}

function sleepOn(b: Brain): void {
  const chance = dice(b);
  if (b.cued(Cue.breatheIn) && chance.percent(50)) {
    b.bio[Need.energy]!.increment(b.mapTraitToRange(Trait.energy, 1, 3));
    if (chance.percent(20)) b.mapAndPlayPetSound(Voice.snore);
  }
  if (b.cued(Cue.breatheOut) && chance.percent(10)) b.mapAndPlayPetSound(Voice.snort);
  if (b.cued(Cue.sigh)) b.mapAndPlayPetSound(Voice.sigh);
}

export function play(b: Brain, begins: boolean, ends: boolean): void {
  if (begins) {
    b.happened = 0;
    b.mayLook = b.variant;
    b.noted = 0;
    if (b.move !== 0) b.pushUAction(b.move);
  }
  if (ends) {
    removeDirt(b);
    b.earth = null;
    b.stopAnySocialDiversion();
    b.vm.fudge.fudgers[Channel.Rotation]!.setDriftTarget(0);
    return;
  }
  b.comeBackOnScreen();
  const [played, result] = b.popScript();
  if (played) return;
  const first = b.about, second = b.other;
  if (b.cued(Cue.lookAtSecond)) b.lookAt(second);
  if (b.cued(Cue.lookAtFirst) && b.getHangingSprite() !== first) b.lookAt(first);
  if (b.cued(Cue.push) && b.notedToo && push(b)) return;
  if (b.cued(Cue.use)) {
    b.spritePlayFoleySound(first, Foley.used, -1);
    if (attributeOf(first, Attr.stuff) !== Stuff.wood) b.setUsed(first);
  }
  if (b.cued(Cue.sound)) b.spritePlayFoleySound(first, Foley.handled, -1);
  if (b.cued(Cue.scare)) {
    const other = brainOf(second);
    if (other?.sm.cur === State.metascript) interrupt(other, Move.startle);
  }
  if (b.cued(Cue.digDeeper) || b.cued(Cue.fillUp)) dig(b);
  if (b.cued(Cue.asleep) && !b.newborn) b.noted = 1;
  if (b.move === Move.hairball && b.cued(Cue.coughUp)) coughUp(b);
  if (b.noted) sleepOn(b);
  if (result & 1) b.setPlanStepStatus(Status.succeeded);
}

/** Steps of the plan, times four: with makesRoom it first moves away from the other. */
const PLAY = 0, DONE = 4, MAKE_ROOM = 8, HAS_ROOM = 10;

/** move: the Move, or a script that was added to the body's. busy: with it. */
export function planMetascript(b: Brain, plan: PlanToken): void {
  const { gm } = b, { move, busy } = plan;
  if (plan.status === Status.fresh) {
    plan.status = Status.running;
    if (plan.makesRoom === 1) { gm.setupGoToStep(plan, MAKE_ROOM); return; }
  }
  if (plan.step === PLAY) {
    if (move < FIRST_ADDED) b.playUAction4(move, busy, plan.sp1, plan.sp2, true);
    else if (b.adjSpecies === 1) b.playDogAction4(move, busy);
    else b.playCatAction4(move, busy, plan.sp1, plan.sp2);
  } else if (plan.step === DONE) { succeed(b); return; }
  else if (plan.step === MAKE_ROOM) b.gimmeSpace0();
  else if (plan.step === HAS_ROOM) { gm.setupGoToStep(plan, PLAY); return; }
  endStep(b, plan, Plan.Metascript);
}

export const STATES = { [State.metascript]: play };
/** move, busy, makesRoom: as the plan has them. */
export function metascript(_b: Brain, goal: GoalToken): void {
  const { pt } = goal;
  goal.listens = 1;
  if (goal.status === Status.fresh) Object.assign(pt, { plan: Plan.Metascript, move: goal.move, busy: goal.busy, makesRoom: goal.makesRoom });
  else overWithPlan(goal);
}

export const GOALS = { [Goal.Metascript]: metascript };
export const PLANS = { [Plan.Metascript]: planMetascript };
