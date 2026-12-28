// A pet picks a thing up, puts it down, throws it; and a dog gets at what lies under the edge of a ledge.
import { fixesOf } from '@/sim/context';
import { overlap } from '../toys/geometry';
import type { ToyRun, ToySprite } from '../toys/types';
import { petDraws, pick, type Brain } from './brain';
import { ahead } from './directions';
import { Cue, start } from './docking';
import { NEAR, grab, takeWith } from './grip';
import { Status } from './goal-tokens';
import { Reset } from '../body/script-player';
import { CURSOR, attributeOf, isMouse, isPet, isSprite, type Thing } from './sprites';
import { HEAD_SPEED } from './walking';
import { ANY_WAY, Attr, Ball, DogAct, Move, NO_THROW, Plan, Species, State } from './words';

const dice = (b: Brain): ReturnType<typeof petDraws> => petDraws(b, 'handling');
/** The baby it looks after, if it has one. */
const itsBaby = (b: Brain): Thing => (b.babyId !== -1 ? b.findPetByDependentId(b.babyId) : null);

/** Picks up about; or eats it up at once, when variant is set. */
export function pickUp(b: Brain, enter: boolean, exit: boolean): void {
  const thing = b.about, ball = b.takesWith;
  if (enter) {
    b.lookForward();
    if (b.babyId !== -1 && thing === itsBaby(b) && b.gm.activeGoalToken().pt.plan !== Plan.GroomCapturedSprite) b.move = Move.takeBabyByNeck;
    b.pushUAction(b.move);
  }
  if (exit) return;
  const [played, result] = b.popScript();
  if (played) return;
  if (b.cued(Cue.bites)) {
    if (b.getIsDependent() && attributeOf(thing, Attr.size) >= 30) {        // that is too big for a baby
      b.setUsed(thing);
      b.setPlanStepStatus(Status.failed);
      return;
    }
    if (b.other !== null) {
      b.moveSpriteToHere(thing as never);
      b.setSpriteDrawPoint(thing, ...b.getBallPoint(b.sprite, ball));
    }
    if (b.isSafeToAttachSprite(thing, ball, NEAR)) {
      if (b.variant && isMouse(thing)) b.variant = 0;
      if (b.variant && !isPet(thing)) { b.hasEaten = 1; b.ingestSprite(thing); } else takeWith(b, thing, ball, b.takesByEnd);
    }
  }
  if (result & 1) b.setPlanStepStatus(b.getHangingSprite() === thing || (b.carries || null) === thing || b.variant ? Status.succeeded : Status.failed);
}

/** Puts down what it has, or drops it into other, a hole. */
export function putDown(b: Brain, enter: boolean, exit: boolean): void {
  if (enter) {
    if (b.babyId !== -1 && (b.carries || null) === itsBaby(b)) b.move = Move.putBabyDown;
    b.pushUAction(b.move);
  }
  if (exit) return;
  const [played, result] = b.popScript();
  if (played) return;
  if (b.cued(Cue.lets)) {
    const held = b.getControlSprite(), into = b.other, { run } = b.pet;
    if (b.carries) {
      b.setPetIAmCarrying(null);
      b.playSoundIndex((b.getAdjValue(Attr.species) === Species.cat ? 306 : 357) + dice(b).int(7), 0, 90, 0, 0);
    }
    b.detachSprites(NO_THROW, ANY_WAY);
    const hole = isSprite(into) ? run.beh[into.id] as { moveAlpoInside?(run: ToyRun, hole: ToySprite, thing: ToySprite, by: null): void } | null : null;
    if (held !== null) hole?.moveAlpoInside?.(run as unknown as ToyRun, into as ToySprite, held as ToySprite, null);
  }
  if (result & 1) b.setPlanStepStatus(Status.succeeded);
}

/** Tosses what it has up behind itself, to one side; a mouse farther. */
export function toss(b: Brain, enter: boolean, exit: boolean): void {
  if (enter) b.pushUAction(b.move);
  if (exit) return;
  const [played, result] = b.popScript(), chance = dice(b);
  if (played) return;
  if (b.cued(Cue.lets)) {
    const held = b.getHangingSprite();
    b.detachSprites(NO_THROW, ANY_WAY);
    if (held !== null) {
      const way = chance.range(96, 128) * pick(chance, [1, -1])!;
      b.setSpriteVelocity(held, ...ahead([0, 0], way, isMouse(held) ? 80 : 50, fixesOf(b.pet.run)));
    }
  }
  if (result & 1) b.setPlanStepStatus(Status.succeeded);
}

/** Lies down at the edge of a ledge and reaches for what is under it. */
export function reachDown(b: Brain, enter: boolean, exit: boolean): void {
  const thing = b.about, mouth = b.mapFromUBall(Ball.mouth), chance = dice(b);
  if (enter) {
    b.happened = 0;
    b.lookForward();
    b.pushDogAction(DogAct.leanDown);
  }
  if (exit) return;
  const [played, result] = b.popScript();
  if (played) return;
  if (b.cued(Cue.bites) && b.isSafeToAttachSprite(thing, mouth, 70)) grab(b, thing, mouth);
  if (!(result & 1)) return;
  if (!b.happened) {
    b.happened = 1;
    const [x, y] = b.getBallPoint(b.sprite, mouth), reaches = overlap([x - 10, y - 30, x + 10, y + 70], b.getSpriteDrawRect1(thing));
    if (reaches) b.lookForward();
    b.variant = reaches ? 1 : 0;
    b.pushDogAction(reaches ? DogAct.snapDown : DogAct.pawDown);
    b.popScript();
  } else if (b.variant) b.setPlanStepStatus(b.getHangingSprite() === thing ? Status.succeeded : Status.failed);
  else if (chance.percent(80)) {
    b.pushDogAction(chance.percent(80) ? DogAct.pawDown : DogAct.lookDown);
    b.popScript();
  } else b.setPlanStepStatus(Status.failed);
}

export const STATES = { [State.pickUp]: pickUp, [State.dropSprite]: putDown, [State.throwSprite]: toss, [State.leanOnLedge]: reachDown };

/** Plays a movement about a thing. */
function begin(b: Brain, state: number, move: number): void {
  b.move = move;
  b.resetStack(Reset.AfterAction, 5);
  b.newState(state);
}

export const METHODS = {
  resetPickUpVariables0() {
    this.takesByEnd = 0;
    this.takesWith = this.mapFromUBall(Ball.mouth);
  },
  pickUpSprite4(thing: Thing, move: number, place: Thing | 0, eats: unknown) {
    this.other = place as Thing;
    this.move = move;
    this.variant = eats ? 1 : 0;
    start(this, State.pickUp, thing);
  },
  throwSprite1(move: number) { begin(this, State.throwSprite, move); },
  dropSprite2(move: number, into: Thing) {
    this.other = into;
    begin(this, State.dropSprite, move);
  },
  leanOnLedge2(_ledge: unknown, thing: Thing) { start(this, State.leanOnLedge, thing); },

  waitAndWatchSprite3(thing: Thing, move: number, busy: number) {
    if (thing === CURSOR && dice(this).percent(90)) this.lookAtUser(); else this.setHeadTracking(1, thing, 0, HEAD_SPEED, 0);
    this.move = move;
    this.other = thing;
    this.variant = busy ? 1 : 0;
    start(this, State.metascript, thing);
  },
  /** One of a dog's own movements, about one or two sprites. */
  playDogAction4Full(action: number, busy: unknown, first: Thing, second: Thing) {
    this.variant = busy ? 1 : 0;
    this.resetStack(Reset.AfterAction, 5);
    this.move = 0;
    this.about = first;
    this.other = second;
    this.pushDogAction(action);
    this.newState(State.metascript);
  },
  isThisADogLieDownNeutral(pose: number) { return [8, 0x59, 0x5a, 0x19].includes(pose); },
} satisfies Record<string, unknown> & ThisType<Brain>;
