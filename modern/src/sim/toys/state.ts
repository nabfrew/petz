// What a toy knows of itself. All of it is in its sprite's `vars`, where each kind of toy keeps things of its own
// besides; much is only there once it has been set. `stateOf` shows the record with a value for everything.
import type { Rect, Sprite, Thing } from '@/sim/mind/sprites';

/** How a thing moves. */
export const Motion = {
  /** Thrown or falling: it has weight, bounces, and comes forward and goes back in the scene. */
  air: 0,
  /** On the floor: it lies there or slides. */
  floor: 1,
  /** On something with an edge to stand on: a shelf, a stool. It moves along with that. */
  ledge: 2,
  /** In the air in front of something it should not bounce on: a pet, a big toy. */
  over: 3,
} as const;
export type Motion = (typeof Motion)[keyof typeof Motion];

export interface ThingState {
  /** Pixels per frame, and where to (heading.ts). */
  speed: number;
  heading: number;
  /** What the last steps fell short of whole pixels. */
  restX: number;
  restY: number;
  motion: Motion;
  /** In the air, how far it is in front of the back of its flight, 0 or more, and whether it comes forward (1) or goes back (-1). */
  depth: number;
  depthStep: number;
  /** Where it would be if it had not come forward: what falls and bounces. The nearer it is, the lower it is drawn. */
  ground: Rect;
  /** It has not moved yet: `ground` is to be set. */
  fresh: boolean;
  /** Where it was at its last five bounces, the newest first. */
  bounces: Rect[];
  /** The ledge it is on, by its number, and where that was when last looked at. */
  ledge: number | string | null;
  ledgeRect: Rect;
  landsOnLedges: boolean;
  /** Nobody brings it back when it leaves the screen. */
  mayLeave: boolean;
  /** In this frame: it bounced; it was in the air when the frame began. */
  bounced: boolean;
  wasInAir: boolean;
  /** It hit the ground: the next frame makes the sound. */
  thud: boolean;
  /** The part of it the hand can take, where that is not all of what is drawn; empty otherwise. */
  grabRect: Rect;
  /** Its place among the sprites as they are drawn: a higher one is in front. */
  order: number;
  /** Where it has been drawn lately, the newest first. */
  trail: Rect[];

  /** Who holds it now, and who held it when this frame began. */
  holder: Thing;
  lastHolder: Thing;
  /** Who gave it up in the middle of a frame: counts as the last holder of the next. */
  releasedBy: Thing;
  /** The pet that has it between its teeth or paws. */
  carrier: Sprite | null;
  /** Its depth in the scene before the hand took it. */
  depthBefore: number;
  /** Drawn right in front of or behind this sprite (`zMode`). */
  zNeighbour: Sprite | null;
  zMode: number;

  /** The hand can take it. */
  grabbable: boolean;
  /** It falls and slides by itself; false for what hangs or is fixed. */
  physical: boolean;
  /** Kept inside the scene. */
  clipable: boolean;
  /** Shows the animations of its strip. */
  animated: boolean;
  /** It can go into the case, a basket, a hole, a present; it is there again the next time the game starts. */
  caseable: boolean;
  baskable: boolean;
  holeable: boolean;
  presentable: boolean;
  saveable: boolean;
}

const nowhere = (): Rect => [0, 0, 0, 0];

export type Vars = Record<string, unknown>;

/** What counts when nothing is there. */
export type Unset<T> = { readonly [K in keyof T]: () => T[K] };

/** Makes the function that shows a sprite's record, or a part of it, with a value for everything. */
export function recordOf<T extends object>(record: Unset<T>): (sprite: { vars?: object }) => T {
  class View { constructor(readonly vars: Vars) {} }
  for (const [name, unset] of Object.entries(record) as [string, () => unknown][]) {
    Object.defineProperty(View.prototype, name, {
      get(this: View) { return this.vars[name] ?? unset(); },
      set(this: View, value: unknown) { this.vars[name] = value; },
    });
  }
  return (sprite) => new View((sprite.vars ??= {}) as Vars) as unknown as T;
}

const UNSET: Unset<ThingState> = {
  speed: () => 0, heading: () => 0, restX: () => 0, restY: () => 0,
  depth: () => 0, depthStep: () => 0, ground: nowhere, motion: () => Motion.floor, fresh: () => true,
  bounces: () => Array.from({ length: 5 }, nowhere), ledge: () => null, ledgeRect: nowhere,
  bounced: () => false, thud: () => false, wasInAir: () => false,
  landsOnLedges: () => true, mayLeave: () => false, grabRect: nowhere,
  order: () => -1, trail: () => [],
  holder: () => null, lastHolder: () => null, releasedBy: () => null, carrier: () => null, depthBefore: () => 0,
  zNeighbour: () => null, zMode: () => -1,
  grabbable: () => true, physical: () => true, clipable: () => true, animated: () => true,
  caseable: () => true, baskable: () => true, holeable: () => true, presentable: () => true, saveable: () => true,
};

/** A sprite's state. What is written to it is in the sprite's `vars` at once; lists are to be replaced, not changed. */
export const stateOf = recordOf(UNSET);

/** What moves by the rules of flight.ts has all of these. */
const MOVING = ['speed', 'heading', 'restX', 'restY', 'depth', 'depthStep', 'ground', 'motion', 'fresh', 'bounces', 'ledge', 'ledgeRect',
  'bounced', 'thud', 'wasInAir', 'landsOnLedges', 'mayLeave', 'grabRect'] as const satisfies readonly (keyof ThingState)[];

/** A sprite's properties when nobody has set one yet: -1 for none, but everything falls (50) and rests at the edge of the ground. */
export const noAttributes = (): number[] => [...new Array<number>(21).fill(-1), 50, 0, ...new Array<number>(14).fill(-1)];

/** Gives a sprite everything it needs to move, where it has none of its own. */
export function readyToMove(sprite: { vars?: object }): ThingState {
  const vars = (sprite.vars ??= {}) as Vars;
  vars.adj ??= noAttributes();
  for (const name of MOVING) if (vars[name] === undefined) vars[name] = UNSET[name]();
  return stateOf(sprite);
}
