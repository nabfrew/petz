// What a pet has learnt about tricks. For each kind of treat and each gesture of the hand it knows three, each with a weight from 0
// to 100: the heavier, the more often it is what the pet tries. A treat for it makes one heavier, a gesture for another trick or none
// at all lighter; one that weighs nothing is forgotten, and another comes in its place.
import { tellGlobal } from '../session/tips';
import { petDraws, pick, type Brain } from './brain';
import { hostOf, isShelfHere, isSpriteInStrongContainer, findByAttributes, getAllToys, attributeOf, CASE, T_EQ, T_GE, type Condition, type Sprite, type Thing } from './sprites';
import { Attr, Type } from './words';

/** As it is saved: the plan, the movement, one it does instead once it knows the trick well (-1 none), the way it goes, the weight. */
export type KnownTrick = [plan: number, movement: number, mastered: number, turn: number, weight: number];
const WEIGHT = 4, OF_EACH = 3, GESTURES = 5, NEW = 10, KNOWN_WELL = 75, KINDS_OF_TREAT = 8;
/** How much one time counts. */
const RATE = { praised: 30, wrong: 20 } as const;
const PRAISED = 14;

/** What the hand says by where it is: 1 behind the pet, 2 before it, 3 and 4 to the sides. (0: at a toy.) */
export function gestureOf(b: Brain): number {
  const way = b.getAngleBetweenSprites2(b.cursorSprite, b.sprite);
  return Math.abs(way) > 96 ? 1 : way < -32 ? 4 : way >= 32 ? 3 : 2;
}

/** The trick it comes up with; what it was asked by stays in mind until it is told whether that was right. `toy`: the one shown. */
export function chooseTrick(b: Brain, treat: Thing, gesture: number, toy: Thing): { plan: number; movement: number; turnOrToy: number } {
  const chance = petDraws(b, 'tricks'), kind = attributeOf(treat, Attr.stuff), tier = kind >= 0 && kind < KINDS_OF_TREAT ? kind : 0;
  const first = (tier * GESTURES + gesture) * OF_EACH, known = b.petzinfo.tricks!.slice(first, first + OF_EACH);
  let left = chance.range(0, known.reduce((sum, trick) => sum + trick[WEIGHT], 0)), which = 0;
  while (left > known[which]![WEIGHT]) left -= known[which++]![WEIGHT];
  const [plan, movement, mastered, turn, weight] = known[which]!;
  Object.assign(b, { treatShown: tier, gestureShown: gesture, trick: which });
  return { plan, movement: mastered !== -1 && weight >= KNOWN_WELL && chance.percent(75) ? mastered : movement, turnOrToy: toy !== null ? b.spriteToken(toy) : turn };
}

/** It was right, or wrong, what it did last. */
export function learn(b: Brain, isRight: boolean): void {
  const { tricks } = b.petzinfo, which = (b.treatShown * GESTURES + b.gestureShown) * OF_EACH + b.trick, trick = tricks?.[which];
  if (!tricks || !trick) return;                                 // (it had been asked for nothing: the original writes somewhere else)
  const weight = isRight ? Math.min(trick[WEIGHT] + RATE.praised, 100) : Math.max(trick[WEIGHT] - RATE.wrong, 0);
  if (isRight) tellGlobal(b.pet.run, PRAISED);
  if (weight >= 1) { trick[WEIGHT] = weight; return; }
  const [plan, movement, mastered, turn] = b.getRandomNewTrickForThisGesture(b.gestureShown) as KnownTrick;
  tricks[which] = [plan, movement, mastered, turn, NEW];
}

// ---------------------------------------------------------------- toys for tricks

const THROWABLE: Condition = [Attr.throwable, T_EQ, 100], BOUNCY: Condition = [Attr.bouncy, T_EQ, 100], TOY: Condition = [Attr.type, T_EQ, Type.toy];
const oneOf = (b: Brain, conditions: readonly Condition[], where: Thing = null): Sprite | null => pick(petDraws(b, 'tricks'), findByAttributes(b, conditions, false, where));

/** Something to get up on or to balance: a ball if there is one; out of the case too. */
export function ballishToy(b: Brain): Sprite | null {
  const about = oneOf(b, [THROWABLE, BOUNCY]) ?? oneOf(b, [BOUNCY]) ?? oneOf(b, [TOY]);
  if (about !== null || !isShelfHere(b)) return about;
  const ball = oneOf(b, [THROWABLE, BOUNCY], CASE);
  if (ball !== null && !isSpriteInStrongContainer(b, ball)) return ball;
  const toy = oneOf(b, [TOY], CASE);
  return toy === null || isSpriteInStrongContainer(b, toy) ? null : toy;
}

export function toyToFetch(b: Brain): Sprite | null {
  const favorite = b.getFavoriteToy();
  // (only one that other things can be in: so the original has it)
  if (favorite !== null && hostOf(favorite, b.pet.run) !== null) return favorite;
  const about = oneOf(b, [THROWABLE, BOUNCY]) ?? oneOf(b, [[Attr.chewy, T_GE, 1]]) ?? oneOf(b, [TOY]);
  if (about !== null) return about;
  if (favorite !== null || !isShelfHere(b)) return favorite;
  const toy = oneOf(b, [TOY], CASE);
  return isSpriteInStrongContainer(b, toy) ? null : toy;
}

/** How near the treat must be held to a toy for the pet to understand that it is about that one. */
const NEAR = 20;
export function toyNextTo(b: Brain, treat: Thing): Sprite | null {
  const [left, top, right, bottom] = b.getSpriteDrawRect1(treat);
  return getAllToys(b, false, null, [], true, false).find((toy) => {
    if (toy === treat || attributeOf(toy, Attr.type) !== Type.toy || b.isSpriteBeingHeldByCursor1(toy)) return false;
    const [l, t, r, m] = b.getSpriteDrawRect1(toy);
    return left - NEAR < r && top - NEAR < m && right + NEAR > l && bottom + NEAR > t;
  }) ?? null;
}

export const METHODS = {
  getCurrentGesture() { return gestureOf(this); },
  learnTrick(isRight: number) { learn(this, !!isRight); },
  findBouncyBallishPropNearSprite(treat: Thing) { return toyNextTo(this, treat); },
} satisfies Record<string, unknown> & ThisType<Brain>;
