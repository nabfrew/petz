// A pet hits at something with its paw: at the hand, at a toy, at the case or what is in it. How it does that depends on
// how high up the thing is.
import { fixesOf } from '@/sim/context';
import type { Home } from '../keeping/homes';
import { spurtFromShelf } from '../keeping/shelf';
import { Reset } from '../body/script-player';
import { normAngle, tdiv } from '../math/petmath';
import { contains, overlap } from '../toys/geometry';
import type { ToySprite } from '../toys/types';
import { petDraws, type Brain } from './brain';
import { ahead, distance } from './directions';
import { Cue, start } from './docking';
import { isAtHome } from './grip';
import { Status } from './goal-tokens';
import { CURSOR, attributeOf, isRooted, type Point, type Thing } from './sprites';
import { HEAD_SPEED } from './walking';
import { Act, Attr, Ball, CatAct, Goal, Kind, Need, Species, State, Type, Voice } from './words';

/** What a pet remembers from one swat to the next. */
export interface Swats {
  /** It uses the other paw. */
  otherPaw: boolean;
  /** It has missed once since the thing came to this height, from 1, below it, to 8, high above. */
  missed: boolean;
  height: number;
  /** How a cat sits for it: 1 low, 2 up on its hind legs. */
  style: 1 | 2;
}
export const newSwats = (): Swats => ({ otherPaw: false, missed: false, height: 0, style: 1 });

const dice = (b: Brain): ReturnType<typeof petDraws> => petDraws(b, 'swatting');
const isCat = (b: Brain): boolean => b.getAdjValue(Attr.species) === Species.cat;
const watchIt = (b: Brain): void => b.setHeadTracking(1, b.about, 0, HEAD_SPEED, 0);
/** So near a thing must be to the paw, in pixels. */
const HIT = 50;
/** The ball of its body that heights are measured from. */
const MEASURED_FROM = 4;
type Paws = readonly [paw: number, other: number];

/** The movements of a cat by the height of the thing; those with two rows go by how it sits. */
const CAT: Record<number, readonly Paws[]> = {
  1: [[0x5b, 0x5c]], 2: [[0x4b, 0x4f], [0x54, 0x59]], 3: [[0x4a, 0x4e], [0x52, 0x57]], 4: [[0x62, 0x62]], 5: [[0x65, 0x65]], 6: [[0x53, 0x58]], 7: [[0xf3, 0xf4]], 8: [[0x5e, 0x5f]],
};
const LEAPING_CAT = 0x225;
const DOG = { low: [0x137, 0x138], high: [0x239, 0x23c] } satisfies Record<string, Paws>;
/** While it waits for its chance. */
const CAT_WAITS: { low: Paws; up: readonly Paws[]; high: number } = { low: [0x125, 0x128], up: [[0x124, 0x255], [0x127, 0x256]], high: 0x3f };
const DOG_WAITS: Paws = [0x368, 0x369];

// ---------------------------------------------------------------- where the thing is

/** The way the pet is turned, as far as that matters for things in the air or on the ground, or for those in the case behind it. */
const Facing = { left: 0, towardsUs: 1, right: 2, away: 3 } as const;
function facingOf(b: Brain, thing: Thing): number {
  const r = b.getSpriteRotation1(b.sprite), aside = Math.abs(r);
  if (b.isSpriteInShelf1(thing)) {
    if (r >= 64) return r > 96 ? Facing.towardsUs : Facing.right;
    return r <= -96 ? Facing.towardsUs : r > -64 ? Facing.away : Facing.left;
  }
  if (r >= -96 && r <= -32) return Facing.right;
  return aside <= 32 ? Facing.towardsUs : r > 32 && r <= 96 ? Facing.left : Facing.away;
}
function orientation(b: Brain, ball: number, thing: Thing): [from: Point, to: Point, facing: number, by: Point] {
  const from = b.getBallPoint(b.sprite, ball), to = b.getSpriteLocation1(thing);
  return [from, to, facingOf(b, thing), [to[0] - from[0], to[1] - from[1]]];
}

/** How high above a ball of its body a thing is, 1 to 8, in parts of its own length. */
function heightOf(b: Brain, thing: Thing, ball: number): number {
  const [, , facing, [aside, down]] = orientation(b, ball, thing), above = (part: number): boolean => -down > Math.trunc(b.reach * part);
  if (above(0.8)) return 8;
  if (above(0.45)) return 7;
  if (above(0.3)) return 6;
  if (above(0.2)) return facing !== Facing.towardsUs ? 3 : aside > 0 ? 4 : aside < -40 ? 5 : 3;
  return above(-0.2) ? 2 : 1;
}

const pawAt = (b: Brain): Point => b.getBallPoint(b.sprite, b.mapFromUBall(b.swats.otherPaw ? Ball.otherFrontFoot : Ball.frontFoot));

/** How far its paw is from the thing, 0 right on it. Through the case it cannot reach. */
function missesBy(b: Brain): number {
  const paw = pawAt(b);
  if (b.isShelfHere() && b.getIsBehindCase() && contains(b.spriteRect(b.gCasePtr()), paw)) return 1000;
  return contains(b.getSpriteDrawRect1(b.about), paw) ? 0 : distance(paw, b.getSpriteLocation1(b.about));
}

/** What is in something is hit when that is. */
function hasHit(b: Brain): boolean {
  if (!b.isSpriteInContainer1(b.about)) return missesBy(b) <= HIT;
  const box = b.hostAlpoOf(b.about);
  return box !== null && contains(b.spriteRect(box), pawAt(b));
}

// ---------------------------------------------------------------- it hits

/** How it swats at that height; null: it has tired itself out in vain, and stops. */
function catSwat(b: Brain, height: number): Paws | null {
  const chance = dice(b), age = b.getPetBiorhythm2(Need.age), { swats } = b;
  if (height === 6) swats.style = 2;
  if (height === 7 && chance.percent(tdiv(age, 4))) return [LEAPING_CAT, LEAPING_CAT];
  if (height === 8 && swats.height === 8 && chance.percent(10 + tdiv(50 * (100 - age), 100))) return null;
  const ways = CAT[height]!;
  return ways[swats.style - 1] ?? ways[0]!;
}

function swatAgain(b: Brain): void {
  const thing = b.about, chance = dice(b), { swats } = b, cat = isCat(b), height = heightOf(b, thing, b.mapFromUBall(MEASURED_FROM));
  const paws = cat ? catSwat(b, height) : height <= 2 ? DOG.low : DOG.high;
  if (paws === null) {
    b.pushCatAction(CatAct.comeDown);
    if (chance.percent(75)) b.setPlanStepStatus(Status.failed); else b.newState(State.swatting);
    return;
  }
  if (chance.percent(75)) b.mapAndPlayPetSound(Voice.purr);
  const move = paws[swats.otherPaw ? 1 : 0];
  if (cat) b.pushCatAction(move); else b.pushDogAction(move);
  b.petGetsTiredAndHungry(1, 1);
  if (height !== swats.height) Object.assign(swats, { height, missed: false });
  b.count += height === 8 ? 2 : 1;
  if (chance.percent(30)) swats.otherPaw = !chance.percent(50);
  else if (chance.percent(20)) swats.style = chance.percent(50) ? 1 : 2;
  if ((b.count > hasEnoughAfter(b) && chance.percent(50)) || isAtHome(thing)) b.newState(State.mayEndSwatting); else b.popScript();
}
/** So many times. */
const hasEnoughAfter = (b: Brain): number => tdiv(b.getPetBiorhythm2(Need.energy), 20);

/** Swats, until it hits, misses twice or has had enough. */
export function swat(b: Brain, enter: boolean, exit: boolean): void {
  const chance = dice(b), { swats } = b;
  if (enter) {
    b.happened = b.count = 0;
    const isHands = b.isSpriteBeingHeldByCursor1(b.about) || b.about === CURSOR;
    if (chance.percent(50) && isHands) b.lookAtUser(); else watchIt(b);
    Object.assign(swats, newSwats(), { otherPaw: !chance.percent(50) });
  }
  if (exit) return;
  const [played, result] = b.popScript();
  if (played) return;
  if (b.cued(Cue.pawLands)) {
    watchIt(b);
    if (hasHit(b)) { hit(b); return; }
    if (swats.missed) { b.newState(State.mayEndSwatting); return; }
    swats.otherPaw = !swats.otherPaw;
    swats.missed = true;
    if (chance.percent(25)) b.pushUAction(Act.attention); else if (chance.percent(25)) b.pushUAction(Act.attentionToo);
  }
  if (result & 1) swatAgain(b);
}

/** Its body is well before the case. */
function isBeforeCase(b: Brain): boolean {
  const mine = b.spriteRect(b.sprite), its = b.spriteRect(b.gCasePtr());
  return overlap(mine, its) && its[3] - mine[3] > 10;
}

/** What comes of a hit: the hand or the case is knocked aside, or a toy flies off. */
function hit(b: Brain): void {
  const thing = b.about, chance = dice(b), fixes = fixesOf(b.pet.run), inCase = b.isSpriteInShelf1(thing);
  b.happened = 1;
  const wholeCase = inCase && (b.isShelfMinimized() || (b.isShelfHere() && isBeforeCase(b)));
  const inside = !inCase && b.isSpriteInContainer1(thing) && !isRooted(thing), box = inside ? b.hostAlpoOf(thing) : null;
  const aside = chance.int(50), facing = b.getSpriteRotation1(b.sprite), way = normAngle(b.swats.otherPaw ? facing - aside : facing + aside);
  const fling = (far: number): Point => ahead([0, 0], inCase ? -way : way, far, fixes);
  const knockCase = (far: number): void => { b.caseSetVelocity(...fling(far)); b.casePlaySound(chance.int(7) + 5); };
  if (thing === CURSOR && b.getCursorWiggles() < 5880) b.setCursorPosition(...ahead(b.getSpriteLocation1(thing), way, 50, fixes));
  else if (wholeCase) knockCase(25);
  else if (goesOnToThing() && attributeOf(thing, Attr.type) === Type.toy) {
    knockToy(b, thing as ToySprite, inCase, inCase || inside ? fling(10) : fling(100 - tdiv(attributeOf(thing, Attr.size), 2)), inCase || inside);
    if (inCase) { b.setPlanStepStatus(Status.succeeded); return; }
  }
  if (chance.percent(75)) b.setPlanStepStatus(Status.succeeded); else b.newState(State.swatting);

  /** What it is in gets the hit first; the thing itself comes out half the time, and always when that is what it is after. */
  function goesOnToThing(): boolean {
    if (inCase ? thing === b.gCasePtr() : !inside) return true;
    if (inCase) knockCase(10);
    else { b.setSpriteVelocity(box, ...fling(10)); b.setUsed(box); }
    return ([Goal.TrainTricks, Goal.HoardSprites, Goal.Naughty] as number[]).includes(b.gm.activeGoalToken().goal) || chance.percent(50);
  }
}

function knockToy(b: Brain, toy: ToySprite, inCase: boolean, by: Point, isOut: boolean): void {
  if (isOut) b.moveSpriteToHere(toy);
  if (inCase) spurtFromShelf(b.pet.run as unknown as Home, toy, 30, dice(b).int(256) - 128);
  else if (!isRooted(toy)) b.setSpriteVelocity(toy, ...by);
  b.setUsed(toy);
  if (attributeOf(toy, Attr.kind) === Kind.treatBox) b.spritePlayFoleySound(toy, 1, -1);
}

// ---------------------------------------------------------------- it waits whether it is worth going on

/** The thing is out of reach: it sits there for a while, and goes on when it comes near again. */
export function waitToSwat(b: Brain, enter: boolean, exit: boolean): void {
  if (enter) {
    b.count = 0;
    b.happened = missesBy(b) < HIT ? 1 : 0;
  }
  if (exit) return;
  const [played, result] = b.popScript(), chance = dice(b), isGone = isAtHome(b.about);
  if (played) return;
  const goOn = (): void => { watchIt(b); b.newState(State.swatting); };
  if (missesBy(b) < HIT && (!b.happened || chance.percent(20)) && !isGone) {
    b.resetStack(Reset.Blend, 5);
    goOn();
    return;
  }
  if (!(result & 1)) return;
  b.count += 1;
  if (b.count > hasEnoughAfter(b)) {
    if (missesBy(b) <= HIT && !isGone) goOn(); else b.setPlanStepStatus(Status.failed);
    return;
  }
  if (b.count > 1 && chance.percent(25)) b.lookAtRandomPoint();
  sitAndWait(b);
  b.popScript();
}

function sitAndWait(b: Brain): void {
  const { height, style, otherPaw } = b.swats, side = otherPaw ? 1 : 0, chance = dice(b);
  if (height === 0) return;
  if (!isCat(b)) b.pushDogAction(DOG_WAITS[side]);
  else if (height === 1) b.pushCatAction(CatAct.lieInWait);
  else if (height >= 7) b.pushCatAction(CAT_WAITS.high);
  else if (style === 1) b.pushCatAction(CAT_WAITS.low[side]);
  else {
    const ways = CAT_WAITS.up.map((w) => w[chance.percent(50) ? 1 : 0]);
    b.pushCatAction(ways[side]!);
  }
}

export const STATES = { [State.swatting]: swat, [State.mayEndSwatting]: waitToSwat };

export const METHODS = {
  swatSprite1(thing: Thing) { start(this, State.swatting, thing); },
  getOrientationInfo(ball: number, thing: Thing) { return orientation(this, ball, thing); },
  getTargetHeight(thing: Thing, ball: number) { return heightOf(this, thing, ball); },
  getSwatMissDistance() { return missesBy(this); },
} satisfies Record<string, unknown> & ThisType<Brain>;
