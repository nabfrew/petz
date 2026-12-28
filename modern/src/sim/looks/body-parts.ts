// The parts of a body that its balls belong to.

export enum Area {
  None = 0, Body, RightLeg, LeftLeg, RightHand, LeftHand, RightFoot, LeftFoot, Head, RightArm, LeftArm, RightEar, LeftEar,
  Tail, Whisker, Jowl, Tongue, RightBrow, LeftBrow, Extra, ExtraHead,
}

/** The section in a description that lists a part's balls. */
export const AREA_HEADINGS: readonly (readonly [Area, string])[] = [
  [Area.Body, '[Body Balls]'], [Area.RightLeg, '[Right Leg Balls]'], [Area.LeftLeg, '[Left Leg Balls]'],
  [Area.RightHand, '[Right Hand Balls]'], [Area.LeftHand, '[Left Hand Balls]'], [Area.RightFoot, '[Right Foot Balls]'],
  [Area.LeftFoot, '[Left Foot Balls]'], [Area.Head, '[Head Balls]'], [Area.RightArm, '[Right Arm Balls]'],
  [Area.LeftArm, '[Left Arm Balls]'], [Area.RightEar, '[Right Ear Balls]'], [Area.LeftEar, '[Left Ear Balls]'],
  [Area.Tail, '[Tail Balls]'], [Area.Whisker, '[Whisker Balls]'], [Area.Jowl, '[Jowlz Balls]'],
  [Area.RightBrow, '[Right Brow Balls]'], [Area.LeftBrow, '[Left Brow Balls]'], [Area.Extra, '[Extra Balls]'],
  [Area.ExtraHead, '[Extra Head Balls]'],
];

/** The parts that turn with the head. */
export const HEAD_AREAS: ReadonlySet<number> = new Set([
  Area.Head, Area.RightEar, Area.LeftEar, Area.Whisker, Area.Jowl, Area.Tongue, Area.RightBrow, Area.LeftBrow, Area.ExtraHead,
]);

/** What `species` says in a description. */
export enum Kind { Other = 0, Cat = 1, Dog = 2 }

/** Which part each ball of a cat's and a dog's skeleton belongs to, unless its description says otherwise. */
export const AREAS_OF_KIND: Readonly<Record<number, readonly Area[]>> = {
  [Kind.Cat]: [3, 2, 1, 1, 15, 15, 1, 15, 12, 12, 11, 11, 10, 9, 8, 8, 5, 5, 5, 4, 4, 4, 5, 4, 8, 3, 2, 8, 8, 15, 15, 15, 3, 2, 7, 6,
    8, 15, 10, 9, 15, 7, 6, 13, 13, 13, 13, 13, 13, 7, 7, 7, 6, 6, 6, 16, 16, 14, 14, 14, 14, 14, 14, 10, 9, 0, 0],
  [Kind.Dog]: [3, 18, 18, 18, 12, 12, 12, 10, 8, 5, 5, 5, 7, 5, 8, 15, 3, 15, 10, 3, 7, 7, 7, 10, 2, 17, 17, 17, 11, 11, 11, 9, 8, 4,
    4, 4, 6, 4, 8, 15, 2, 15, 9, 2, 6, 6, 6, 9, 1, 1, 1, 15, 8, 15, 8, 15, 15, 13, 13, 13, 13, 13, 13, 16, 16, 0, 0],
};

/** The balls a description names, in the order of its section. */
export const KEY_BALLS = ['head', 'chest', 'neck', 'jaw', 'tongue1', 'tongue2', 'chin', 'nose', 'butt', 'belly'] as const;
export type KeyBall = (typeof KEY_BALLS)[number];

/** Where a garment goes; its place in the list plus 1 is its number. */
export const CLOTHING_SLOTS = ['Shirt', 'Pant', 'Sock_FrontL', 'Sock_FrontR', 'Sock_BackL', 'Sock_BackR', 'Tail', 'Hat', 'Hat2',
  'NoseThing', 'NoseThing2', 'Glasses', 'EarringL', 'EarringR', 'EarringL2', 'EarringR2'];
/** The number for a place that is none of these. A pet wears one garment in each place. */
export const NO_SLOT = 17;
