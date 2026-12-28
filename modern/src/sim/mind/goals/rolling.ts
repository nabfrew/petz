// A pet rolls itself up like a woodlouse and rolls away over the ground; it bounces off the edges of the screen, bumps
// into what is in its way, and can be caught and thrown like a ball.
import { fixesOf } from '@/sim/context';
import { petDraws, pick, type Brain } from '../brain';
import { ahead, directionTo, distance } from '../directions';
import { Channel } from '../../body/fudgers';
import { Reset } from '../../body/script-player';
import { normAngle, tdiv } from '../../math/petmath';
import { contains } from '../../toys/geometry';
import { Status, type PlanToken } from '../goal-tokens';
import { endStep, succeed } from '../plans';
import type { Point, Rect } from '../sprites';
import { Ball, Event, Move, Need, Plan, State } from '../words';

const dice = (b: Brain): ReturnType<typeof petDraws> => petDraws(b, 'roll');

/** A cat's own scripts, on top of the rolling: its tail and paws tucked in, and what it says to a bump. */
const CatLayer = { startles: [0x5b1, 0x412], tuckedIn: 0x583, tail: 0x414, bump: 0x5b9, cries: [0x5b0, 0x412] } as const;
/** The layers they are on. */
const VOICE = 0, BODY = 2;

/** So fast it is at least when it is thrown up; so many pixels lost to friction per frame below SLOW, and always. */
const THROWN_UP = 50, SLOW = 35;

const roundedUp = (b: Brain): void => {
  b.resetStack(Reset.AtOnce, 5);
  b.supressNextAutoTransition();
};
const drift = (b: Brain, turn: number, tilt: number): void => {
  const { fudgers } = b.vm.fudge;
  fudgers[Channel.Rotation]!.setDriftTarget(turn);
  fudgers[Channel.Tilt]!.setDriftTarget(tilt);
};
const mirrored = (direction: number): number => normAngle(128 - direction);
const isMovingUp = (direction: number): boolean => direction > 64 || direction < -64;
const isMovingDown = (direction: number): boolean => direction > -64 && direction < 64;

/** The hand takes it. */
function maybeCatch(b: Brain): void {
  const { shl } = b, hand = b.cursorSprite, pressed = (shl.leftDown && !shl.leftBefore) || (shl.rightDown && !shl.rightBefore);
  if (!pressed || b.getWhatThisSpriteIsHolding1(hand) !== null || !contains(b.spriteRect(b.sprite), b.getSpriteLocation1(hand))) return;
  b.setGrabbing(hand, 0);
  b.number = 0;
  roundedUp(b);
  b.pushUAction(Move.roll);
  b.pushCatLayeredAction(CatLayer.tuckedIn, 1, BODY);
  b.pushCatLayeredAction(CatLayer.tail, 1, VOICE);
}

/** The hand lets go of it: on it goes, as the hand moved. Above the edge of the ground it is thrown up, and comes down again. */
function maybeThrow(b: Brain, [x, y]: Point): void {
  const { shl } = b;
  if (b.getGrabbing() !== b.cursorSprite || shl.leftDown || shl.rightDown) return;
  b.setGrabbing(null, 0);
  const now: Point = [shl.handX!, shl.handY!], before: Point = [shl.handXBefore!, shl.handYBefore!];
  b.number = tdiv(distance(before, now), 2);
  b.number2 = directionTo(before, now);
  if (y < b.areaHorizonAt(x, y)) {
    b.notedToo = 1;
    b.number = Math.max(b.number, THROWN_UP);
    b.number2 = Math.trunc(30 * (Math.abs(b.number2 % 100) * 0.01)) * (b.number2 < 0 ? -1 : 1);
  }
  roundedUp(b);
  b.pushCatLayeredAction(CatLayer.tail, 1, VOICE);
  b.pushCatLayeredAction(CatLayer.tuckedIn, 1, BODY);
  b.pushUAction(Move.roll);
}

/** Keeps it within the screen and on the ground, at `to`; it turns round where it runs into an edge. `at`: its upper left corner before. */
function stayInside(b: Brain, to: Point, at: Point, [left, top, right, bottom]: Rect): { to: Point; bounces: boolean; stops: boolean } {
  const [screenLeft, , screenRight, screenBottom] = b.screen(), ground = b.areaHorizonAt(...at), way = b.number2;
  let [x, y] = to, bounces = false, hits = true;
  const turnRound = (): void => { b.number2 = mirrored(way); bounces = true; };
  if (left < screenLeft) {
    x += 2 * (screenLeft - left);
    b.number2 = -Math.abs(way);
    bounces = true;
  } else if (right > screenRight) {
    x += 2 * (screenRight - right);
    b.number2 = Math.abs(way);
    bounces = true;
  } else if (top < ground && !b.notedToo && b.getGrabbing() === null) {
    y += 2 * (ground - top);
    if (isMovingUp(way)) turnRound();
  } else if (bottom > screenBottom) {
    if (isMovingDown(way)) turnRound();
  } else hits = false;
  return { to: [x, y], bounces, stops: hits && b.number <= 0 };
}

function bump(b: Brain): void {
  const speed = b.number, chance = dice(b);
  if (speed > 0) b.number = speed - Math.abs(tdiv(THROWN_UP - speed, 3));
  b.pushCatLayeredAction(CatLayer.bump, 1, BODY);
  if (!b.vm.layeredFramesRemaining(0) && chance.percent(40)) b.pushCatLayeredAction(pick(chance, CatLayer.cries)!, 1, VOICE);
}

/** It kicks toys out of the way, and lets another pet know that it has run into it. */
function runInto(b: Brain): void {
  b.bumpAnyToys();
  const other = b.getOtherSuitablePet();
  if (other === null) return;
  const chest = b.getBallPoint(b.sprite, b.mapFromUBall(Ball.chest));
  if (!b.amIAChildToYou(other) && contains(b.spriteRect(other), chest)) b.pushEventTo(other, Event.runInto, null, b.sprite);
}

/** One frame of rolling: number2 is the way it goes, number how fast. */
function roll(b: Brain): void {
  maybeCatch(b);
  const rect = b.spriteRect(b.sprite), at: Point = [rect[0], rect[1]];
  maybeThrow(b, at);
  const [, top] = rect, there = ahead(b.getSpriteLocation1(b.sprite), b.number2, b.number, fixesOf(b.pet.run));
  b.alpoSetDrawPoint(...there);
  const { to, bounces, stops } = stayInside(b, there, at, rect);
  if (b.notedToo && top > b.areaHorizonAt(...at)) b.notedToo = 0;
  if (bounces) bump(b);
  b.alpoSetDrawPoint(...to);
  if (b.number > 0) b.number = stops ? 1 : b.number - (b.number < SLOW ? 4 : 1);
  if (b.framesOut % 3 === 0 && b.getGrabbing() !== b.cursorSprite && b.number > 0) runInto(b);
  // it turns over as it goes, visibly even when it is slow
  const angle = Math.PI / 128 * b.number2 + Math.PI / 2, speed = b.number > 20 && b.number < 75 ? 75 : b.number;
  drift(b, Math.trunc(speed * -Math.cos(angle) * 0.5), Math.trunc(speed * Math.sin(angle) * 0.5));
}

/** While it curls up it is only kept inside. */
function curlUp(b: Brain): void {
  const [screenLeft, , screenRight, screenBottom] = b.screen();
  let [left, top, right, bottom] = b.spriteRect(b.sprite);
  const move = (dx: number, dy: number): void => {
    b.number = 0;
    left += dx; right += dx; top += dy; bottom += dy;
  };
  if (left < screenLeft) move(screenLeft - left, 0);
  if (right > screenRight) move(screenRight - right, 0);
  const ground = b.areaHorizonAt(left, top);
  if (top < ground) move(0, ground - top);
  if (bottom > screenBottom) move(0, screenBottom - bottom);
  b.setDrawRect([left, top, right, bottom]);
}

/** variant: it is rolled up; notedToo: it is in the air. */
export function rollAlong(b: Brain, begins: boolean, ends: boolean): void {
  const { fudgers } = b.vm.fudge, chance = dice(b), rotation = fudgers[Channel.Rotation]!, tilt = fudgers[Channel.Tilt]!;
  if (begins) {
    b.number2 = b.getSpriteRotation1(b.sprite);
    b.variant = b.noted = b.notedToo = 0;
    rotation.aimOff = tilt.aimOff = 0;
    b.eyes('closed');
    b.pushCatLayeredAction(pick(chance, CatLayer.startles)!, 1, VOICE);
    b.pushUAction(b.move);
  }
  if (ends) {
    rotation.aimOff = 1;
    drift(b, 0, 0);
    tilt.setAimTarget(0);
    b.setGrabbing(null, 0);
    return;
  }
  const [played, result] = b.popScript();
  if (played) return;
  if (b.variant) roll(b); else curlUp(b);
  if (!(result & 1)) return;
  if (chance.percent(3)) { b.gm.setPlanStepStatus(Status.succeeded); return; }
  b.variant = 1;
  if (b.number <= 0) {
    b.number = 0;
    b.pushUAction(Move.rollOnTheSpot);
  } else {
    b.pushCatLayeredAction(CatLayer.tuckedIn, 1, BODY);
    b.pushUAction(Move.roll);
  }
  b.popScript();
}

/** Off it goes: the older, the faster, and faster to the side than towards us. */
function start(b: Brain, move: number, speed: number): void {
  const across = Math.abs(Math.sin(b.getSpriteRotation1(b.sprite) * (Math.PI / 128) + Math.PI / 2));
  b.number = Math.trunc(b.mapBiorhythmToRange(Need.age, 90, 100) * (speed / (across + 0.75)) * 0.01);
  b.move = move;
  b.newState(State.potatoBug);
}

/** Steps, times four: it lies down, rolls where there is room ahead of it, else only turns over. */
const Step = { lieDown: 0, roll: 4, rolled: 6, turnOver: 8, done: 12 } as const;

export function planPotatoBug(b: Brain, plan: PlanToken): void {
  const { gm } = b;
  if (plan.status === Status.fresh) plan.status = Status.running;
  switch (plan.step) {
    case Step.lieDown: b.playUAction4(Move.lieDownToRoll, 0, plan.sp1, plan.sp2, true); break;
    case Step.roll: {
      const there = ahead(b.getSpriteLocation1(b.sprite), b.getSpriteRotation1(b.sprite), Math.trunc(b.reach * 2.2), fixesOf(b.pet.run));
      if (!contains(b.screen(), there) || dice(b).percent(20)) { gm.setupGoToStep(plan, Step.turnOver); return; }
      start(b, Move.rollOff, 50);
      break;
    }
    case Step.rolled: gm.setupGoToStep(plan, Step.done); return;
    case Step.turnOver: start(b, Move.turnOver, 0); break;
    case Step.done: succeed(b); return;
  }
  endStep(b, plan, Plan.PotatoBug);
}

export const STATES = { [State.potatoBug]: rollAlong };
export const PLANS = { [Plan.PotatoBug]: planPotatoBug };
