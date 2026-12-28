// The tricks a pet can come up with by itself when it is asked for one with a gesture that it has learnt nothing for yet.

export interface Trick {
  /** How it is done: one of the plans for tricks. */
  plan: number;
  /** The movement, for the wall which way it slides; none: fetching. */
  movement?: number;
  /** One it does instead, more often than not, once it knows the trick well. */
  mastered?: number;
  /** Which way it goes, for those that can go both ways. */
  turn?: number;
}

/** For a gesture: a dog's tricks, those that a grown dog can have instead, and a cat's. */
export interface TricksFor { dog: Trick[]; dogPlus: Trick[]; cat: Trick[] }

const bounceOnToy = 100, fetch = 101, eitherWay = 102, perform = 103, slideOnWall = 105, balanceToy = 106;
const each = (...movements: number[]): Trick[] => movements.map((movement) => ({ plan: perform, movement }));
const turned = (turn: number, ...movements: number[]): Trick[] => movements.map((movement) => ({ plan: eitherWay, movement, turn }));
const LEFT = 64, RIGHT = -64;

/** By gesture. */
export const TRICKS: readonly TricksFor[] = [
  { dog: [{ plan: bounceOnToy, movement: 560 }, { plan: fetch }],
    dogPlus: [{ plan: bounceOnToy, movement: 561 }, { plan: balanceToy, movement: 562, mastered: 563 }],
    cat: [{ plan: fetch }] },
  { dog: each(531, 533, 534),
    dogPlus: [...each(535, 532, 536, 537, 538, 539, 540), { plan: perform, movement: 541, mastered: 542 }, { plan: perform, movement: 543, mastered: 544 },
      { plan: slideOnWall, movement: 1 }, ...each(545)],
    cat: each(564, 565, 567, 568, 569) },
  { dog: each(546, 547, 548, 549), dogPlus: each(550, 551), cat: each(573, 566, 570) },
  { dog: turned(0, 553, 555, 557), dogPlus: [...turned(LEFT, 558, 559), { plan: slideOnWall, movement: 3 }], cat: turned(LEFT, 574, 571, 572) },
  { dog: turned(0, 552, 554, 556), dogPlus: [...turned(RIGHT, 558, 559), { plan: slideOnWall, movement: 4 }], cat: turned(RIGHT, 574, 571, 572) },
];
