// A newborn crawls to its mother's belly, blind: a push at a time, now to one side and now to the other, until it lies there
// between her front and hind legs with its head to her.
import { isOn } from '@/core/fixes';
import { fixesOf } from '@/sim/context';
import { petDraws, type Brain } from '../brain';
import { directionTo } from '../directions';
import { brainOf } from '../events';
import { Channel } from '../../body/fudgers';
import { normAngle } from '../../math/petmath';
import { Status } from '../goal-tokens';
import type { Point } from '../sprites';
import { Ball, Move, State } from '../words';

const dice = (b: Brain): ReturnType<typeof petDraws> => petDraws(b, 'crawl');

/** Its place is a little below her belly. */
const BELOW = 10;
/** Near enough, in pixels; how far it pushes itself at a time. */
const NEAR = 5, PUSH = 3;
/** It turns by so much at a time, and may be so far off the way to her legs on either side. */
const TURN = 2, LOOSE = 20;
/** She lies on her other side. */
const isOnOtherSide = (b: Brain): boolean => brainOf(b.other)?.number === -5;

const isAt = ([x, y]: Point, [tx, ty]: Point): boolean => Math.abs(x - tx) <= NEAR && Math.abs(y - ty) <= NEAR;
function push(b: Brain, to: Point): void {
  const [x, y] = b.getSpriteLocation1(b.sprite);
  if (!isAt([x, y], to)) b.alpoSetDrawPoint(x - PUSH * Math.sign(x - to[0]), y - PUSH * Math.sign(y - to[1]));
}
function belly(b: Brain, ball = b.mapFromUBall(Ball.belly)): Point {
  const [x, y] = b.getBallPoint(b.walksTo, ball);
  return [x, y + BELOW];
}

/** The ways it may face: from the first to the second, the way to her front legs and that to her hind legs. */
const facing = (b: Brain): [from: number, to: number] => (isOnOtherSide(b) ? [b.number2, b.number] : [b.number, b.number2]);
function turnToHer(b: Brain): void {
  const [from, to] = facing(b), now = b.getSpriteRotation1(b.sprite);
  if (now > to) { b.gait = Move.crawlLeft; b.number3 = -TURN; } else if (now < from) { b.gait = Move.crawlRight; b.number3 = TURN; }
}
function crawl(b: Brain): void {
  if (b.gait === 0) b.gait = dice(b).percent(50) ? Move.crawlRight : Move.crawlLeft;
  b.pushUAction(b.gait);
}

/** notedToo: it lies as it should. number3: how it turns. */
function newbornCrawl(b: Brain, enter: boolean, exit: boolean): void {
  const mother = b.walksTo, chance = dice(b);
  if (enter) {
    b.gait = b.notedToo = b.number3 = b.walkFrames = 0;
    const to = belly(b), wayFrom = (ball: number): number => normAngle(directionTo(b.getBallPoint(mother, b.mapFromUBall(ball)), to) + 128), side = isOnOtherSide(b) ? -LOOSE : LOOSE;
    b.number = wayFrom(Ball.frontFoot) + side;
    b.number2 = wayFrom(Ball.hindFoot) - side;
    turnToHer(b);
    push(b, to);
    crawl(b);
  }
  if (exit) return;
  const [played, result] = b.popScript();
  if (played) return;
  if (result & 1) {
    if (b.notedToo) { b.setPlanStepStatus(Status.succeeded); return; }
    turnToHer(b);
    // the original goes by the ball that has this number in every body, which is another one (OB-32)
    push(b, isOn(fixesOf(b.pet.run), 'OB-32') ? belly(b) : belly(b, Ball.belly));
    crawl(b);
    b.bumpAnyToys();
  }
  const isBeat = b.walkFrames % 4 === 0;
  if (b.number3 !== 0) {
    b.notedToo = 0;
    if (isBeat && chance.percent(70)) {
      const [from, to] = facing(b), way = normAngle(b.getSpriteRotation1(b.sprite) + b.number3);
      b.vm.fudge.fudgers[Channel.Rotation]!.setFudgerNow(way);
      if (from < way && way < to) { b.number3 = 0; b.notedToo = 1; }
    }
  } else b.notedToo = 1;
  // (where it lies has the last word)
  const to = belly(b);
  if (isAt(b.getSpriteLocation1(b.sprite), to)) b.notedToo = 1;
  else {
    b.notedToo = 0;
    if (isBeat && chance.percent(60)) push(b, to);
  }
  b.walkFrames++;
}

export const STATES = { [State.newbornCrawl]: newbornCrawl };
