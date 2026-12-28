// Two dogs nip at each other: the one snaps, the other answers, and now and then they change parts. It may end in a wrestle.
import { Channel } from '../../body/fudgers';
import { Reset } from '../../body/script-player';
import { Word } from '../../body/script-words';
import { normAngle } from '../../math/petmath';
import { petDraws, pick, type Brain } from '../brain';
import { Cue, aimAt } from '../docking';
import { brainOf } from '../events';
import { Bond } from '../feelings';
import { Status, type GoalToken, type PlanToken } from '../goal-tokens';
import { endPetStep, succeed } from '../plans';
import { isPet, type Thing } from '../sprites';
import { ANY_WAY, Ball, Event, Goal, Move, NO_THROW, Plan, State } from '../words';
import { FACING_IT, ballOfPet, meetAndDo, placeBefore } from './face-to-face';
import { endWrestling } from './wrestle';

const dice = (b: Brain): ReturnType<typeof petDraws> => petDraws(b, 'nips');
const letGo = (b: Brain): void => b.detachSprites(NO_THROW, ANY_WAY);

/** What the one does, and after how many of the pieces that it is made of the other feels it. */
const Nip = { atCheek: 254, atMuzzle: 256, pounce: 258, atEar: 260, atNeck: 262, leapOn: 264, comeUp: 71 } as const;
const FELT_AFTER: Record<number, number> = { [Nip.atCheek]: 2, [Nip.atMuzzle]: 2, [Nip.pounce]: 3, [Nip.atEar]: 3, [Nip.atNeck]: 3, [Nip.comeUp]: 3 };
/** The other does what comes after it in the list of movements. */
const answerTo = (nip: number): number => nip + 1;
const ANSWERED: readonly number[] = [Nip.atCheek, Nip.atMuzzle, Nip.pounce, Nip.atEar, Nip.atNeck, Nip.leapOn];
/** Of 101: up to which number it does which. */
const NIPS: readonly (readonly [below: number, nip: number])[] = [[10, Nip.atNeck], [20, Nip.pounce], [30, Nip.atEar], [65, Nip.atCheek], [101, Nip.atMuzzle]];
/** Not twice running. */
const BIG_ONES: readonly number[] = [Nip.atNeck, Nip.pounce, Nip.atEar];

const partner = (b: Brain): Brain | null => brainOf(b.about);
const theirState = (b: Brain): number => partner(b)?.sm.cur ?? -1;
/** In earnest or for fun. */
const attitude = (b: Brain): number => (b.getSpriteRelationship(b.about).bond === Bond.enemies ? Move.hiss : dice(b).percent(50) ? Move.hiss : Move.playBow);
const arePeers = (b: Brain, them: Thing): boolean => !b.amIAnAdultToYou(them) && !b.amIAChildToYou(them);
/** Snaps at the other, if it stands right in front of it; else it comes up first. */
function nextNip(b: Brain): number {
  const them = b.about, chance = dice(b), roll = chance.int(101), theirWay = b.getSpriteRotation1(them);
  if (Math.abs(normAngle(b.getSpriteRotation1(b.sprite) - theirWay - 128)) <= 30 && !BIG_ONES.includes(b.move)) return NIPS.find(([below]) => roll < below)![1];
  b.target = placeBefore(b, them, 25);
  aimAt(b, normAngle(theirWay + chance.range(...FACING_IT)), b.mapFromUBall(Ball.nose), b.target);
  return Nip.comeUp;
}
/** What it does about the nip that the other has just given it; `stand`: none so far. */
function answer(b: Brain): number {
  const other = partner(b);
  if (!other?.notedToo) return Move.stand;
  if (other.move === Nip.comeUp) return pick(dice(b), [Move.stand, answerTo(Nip.atCheek)])!;
  return ANSWERED.includes(other.move) ? answerTo(other.move) : 0;
}

/** It is drawn before the other when it stands with its back to us. */
function drawBefore(b: Brain): void {
  if (Math.abs(b.getSpriteRotation1(b.sprite)) <= 64) return;
  const other = partner(b);
  if (other) Object.assign(other, { drawnWith: null, drawnHow: -1 });
  Object.assign(b, { drawnWith: b.about, drawnHow: b.about !== null ? 2 : -1, toSort: 1 });
}
function face(b: Brain): void {
  b.mayLook = 0;
  b.lookForward();
  b.eyeTrackSprite1(b.about);
  drawBefore(b);
  b.happened = 1;
}
/** After two rounds, and more so after four, it may have had enough. */
function hasEnough(b: Brain): boolean {
  const rounds = b.count, chance = dice(b);
  return (chance.percent(5) && rounds >= 2 && rounds <= 4) || (chance.percent(10) && rounds > 4);
}
function atOnce(b: Brain): void {
  b.resetStack(Reset.AtOnce, 5);
  b.supressNextAutoTransition();
}

/** `has`: the plan has worked. */
function endNipping(b: Brain, has: boolean): void {
  if (!b.nips) return;
  b.nips = false;
  if (isPet(b.getHangingSprite())) letGo(b);
  if (has) { b.resetStack(Reset.AfterAction, 5); b.setPlanStepStatus(Status.succeeded); }
}
function stop(b: Brain, goesOn: readonly number[]): void {
  b.drawnWith = null;
  b.drawnHow = -1;
  if (!goesOn.includes(b.sm.next)) endNipping(b, false);
}

/** number: pieces of the movement so far. notedToo: the other has something to answer. count: rounds so far. */
function nips(b: Brain, enter: boolean, exit: boolean): void {
  if (enter) {
    face(b);
    b.move = nextNip(b);
    b.pushUAction(attitude(b));
    b.pushUAction(b.move);
    b.notedToo = b.number = b.count = 0;
  }
  if (exit) { stop(b, [State.nippee, State.nipToWrestle]); return; }
  const state = theirState(b);
  if (!enter && state === State.nipper) {
    atOnce(b);
    b.newState(State.nippee);
    return;
  }
  if (!enter && state !== State.nippee) { endNipping(b, true); return; }
  const [played, result] = b.popScript();
  if (played) return;
  if (++b.number === FELT_AFTER[b.move]) b.notedToo = 1;
  if (!(result & 1)) return;
  if (hasEnough(b)) { endNipping(b, true); return; }
  b.move = nextNip(b);
  if (dice(b).percent(25) && arePeers(b, b.about) && b.count > 1 && state !== State.nipToWrestle) {
    b.noted = 1;
    b.newState(State.nipToWrestle);
    return;
  }
  b.pushUAction(b.move);
  if (b.popScript()[0]) return;
  b.number = 0;
  b.count += 1;
}

function isNipped(b: Brain, enter: boolean, exit: boolean): void {
  if (enter) {
    face(b);
    b.move = answer(b);
    if (b.move !== 0) {
      b.pushUAction(b.move);
      b.pushUAction(attitude(b));
    }
    b.count = 0;
  }
  if (exit) { stop(b, [State.nipper, State.nipToWrestle]); return; }
  const state = theirState(b), other = partner(b);
  if (b.move === Move.stand && other?.notedToo) {
    atOnce(b);
    if (state === State.nipToWrestle) {
      b.noted = 0;
      b.newState(State.nipToWrestle);
      return;
    }
    b.move = answer(b);
    b.pushUAction(b.move);
    b.pushUAction(attitude(b));
    other.notedToo = 0;
  }
  if (state !== State.nipper && state !== State.nipToWrestle) { endNipping(b, true); return; }
  const [played, result] = b.popScript();
  if (played || !(result & 1)) return;
  if (hasEnough(b)) { endNipping(b, true); return; }
  b.move = answer(b);
  if (dice(b).percent(25) && arePeers(b, b.about) && b.move !== 0 && state !== State.nipToWrestle) {
    if (other) letGo(other);
    b.newState(State.nipper);
    return;
  }
  if (b.move !== 0) {
    b.pushUAction(b.move);
    if (b.popScript()[0]) return;
  }
  b.count += 1;
}

/** One leaps on the other and they go on as wrestlers. noted: it is the one that leaps; notedToo: it has landed; dockWas: where the other stood. */
function startWrestle(b: Brain, enter: boolean, exit: boolean): void {
  const them = b.about, state = theirState(b);
  if (enter) {
    b.wrestling = 1;
    b.nips = false;
    b.shakes = 0;
    if (b.noted) {
      b.notedToo = 0;
      b.dockWas = [...b.getSpriteLocation1(them)];
      b.vm.pushScriptElements(Word.AlignBallSetup, b.mapFromUBall(Ball.frontPaw), ...ballOfPet(b, them, Ball.belly), Word.End);
      b.pushUAction(Nip.leapOn);
    } else b.pushUAction(answerTo(Nip.leapOn));
  }
  if (exit) {
    b.vm.fudge.fudgers[Channel.Rotation]!.reset();
    if (b.sm.next !== State.wrestler && b.sm.next !== State.wrestlee) endWrestling(b, false);
    return;
  }
  const [played, result] = b.popScript();
  if (played) return;
  if (!b.noted && state === State.wrestler) {
    atOnce(b);
    b.newState(State.wrestlee);
    return;
  }
  if (b.noted) {
    if (!b.notedToo && b.getSpriteLocation1(them).some((v, i) => Math.abs(v - b.dockWas[i]!) > 30)) { endWrestling(b, true); return; }
    if (b.cued(Cue.bites)) {
      b.notedToo = 1;
      const other = brainOf(them);
      other?.vm.fudge.fudgers[Channel.Rotation]!.setFudgerNow(normAngle(b.getSpriteRotation1(b.sprite) - 128));
      b.attachSprite(them, b.mapFromUBall(Ball.frontPaw), 0, other?.mapFromUBall(Ball.belly) ?? -1, null, 1, 0);
    }
  }
  if (!(result & 1)) return;
  b.happened = 1;
  b.newState(b.noted ? State.wrestler : State.wrestlee);
}

const Step = { nip: 0, nipped: 4, beNipped: 40, wasNipped: 44 } as const;

function nipAt(b: Brain, them: Thing, state: number): void {
  b.about = them;
  b.happened = 0;
  b.resetStack(Reset.AfterAction, 5);
  b.newState(state);
}
/** part: 1 for the one that begins. The step is repeated until one of them has ended it. */
export function planNipAtPet(b: Brain, plan: PlanToken): void {
  const { gm } = b;
  if (plan.status === Status.fresh) {
    plan.status = Status.running;
    b.nips = true;
    if (plan.part === 0) { gm.setupGoToStep(plan, Step.beNipped); return; }
  }
  switch (plan.step) {
    case Step.nip:
    case Step.beNipped:
      if (!b.nips) { gm.setupGoToStep(plan, plan.step + 4); return; }
      plan.goto = plan.step;
      nipAt(b, plan.sp2, plan.step === Step.nip ? State.nipper : State.nippee);
      break;
    case Step.nipped:
    case Step.wasNipped: succeed(b); return;
  }
  endPetStep(b, plan, Plan.NipAtPet);
}

export function nipAtPet(b: Brain, goal: GoalToken): void {
  goal.listens = 1;
  meetAndDo(b, goal, 20, Event.nipsAt, Plan.NipAtPet);
}

export const STATES = { [State.nipper]: nips, [State.nippee]: isNipped, [State.nipToWrestle]: startWrestle };
export const PLANS = { [Plan.NipAtPet]: planNipAtPet };
export const GOALS = { [Goal.NipAtPet]: nipAtPet };
