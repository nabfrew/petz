// Where a pet takes things to be, as far as it goes by what is on the screen: their places and sizes, the way they
// face, and their balls if they have any. What lies in the case, while that is folded up, is where the case is.
import { fixesOf } from '@/sim/context';
import type { Posed } from '../body/ballz-body';
import type { BodyState } from '../body/body-state';
import { normAngle, tdiv } from '../math/petmath';
import { clamp, contains, middle, overlap } from '../toys/geometry';
import { horizonAt, worldBoundary } from '../toys/place';
import type { ToyRun } from '../toys/types';
import type { Brain } from './brain';
import { ahead, directionTo } from './directions';
import { CURSOR, cursorRect, isMouse, isPet, isShelfMinimized, isSprite, isSpriteInShelf, theCase, type PetBody, type Point, type Rect, type Run, type Sprite, type Thing } from './sprites';

/** A mere place, to walk to or look at, for what wants a sprite. It is in no scene, and nobody to a pet: it has no id. */
export class PointSprite {
  rect: Rect = [0, 0, 0, 0];
  declare private readonly whose: { readonly run: Run } | undefined;
  /** token: the number the animation scripts know it by. whose: the pet, whose place it is in then counts. */
  constructor(readonly name: string, readonly token: number, whose?: { readonly run: Run }) {
    Object.defineProperty(this, 'whose', { value: whose });      // (not to be found by who looks through what a pet knows)
  }
  /** Puts it there, or as near as things can be. */
  place(x: number, y: number): void {
    const run = this.whose?.run;
    if (run?.name !== undefined) {
      const [left, top, right, bottom] = worldBoundary(run as unknown as ToyRun);
      x = clamp(x, left, right);
      y = clamp(y, top, bottom);
    }
    this.rect = [x, y, x, y];
  }
}
/** One of those, for where a sprite is meant. */
export type Spot = PointSprite & Sprite;
export const newSpot = (name: string, token: number, whose: { readonly run: Run }): Spot => new PointSprite(name, token, whose) as Spot;

/** Within how many pixels around its middle a thing in the folded case counts as being. */
const FOLDED = 10;
const isFoldedAway = (b: Brain, thing: Thing): boolean => b.isSpriteInShelf1(thing) && isShelfMinimized(b);

/** A ball's place on the screen. */
function ballOf(body: Pick<PetBody, 'xb' | 's'>, state: BodyState, ball: number): Point | null {
  const posed: Posed | undefined = body.xb?.getCartesian(state), at = posed?.balls[ball];
  if (!posed || !at) return null;
  const { rect } = body.s;
  return [at[0]! - posed.bbox[0]! + rect[0], at[1]! - posed.bbox[1]! + rect[1]];
}

/** A toy that is drawn in balls. */
interface BallToy { vm: unknown; xb: { nb: number }; ballOffset(ball: number): Point }

/** Ahead of the other pet as it faces, or beside it. */
export const beside = (b: Brain, from: Point, facing: number, aside: number, along: number): Point => {
  const fixes = fixesOf(b.pet.run), p = aside ? ahead(from, normAngle(facing + 64), aside, fixes) : from;
  return along ? ahead(p, facing, along, fixes) : p;
};

export const METHODS = {
  screen() { return this.vm.env.screen() as Rect; },
  spriteRect(thing: Thing) { return thing === CURSOR ? cursorRect(this) : isSprite(thing) && thing.rect ? [...thing.rect] as Rect : [0, 0, 0, 0] as Rect; },
  drawPoint(thing: Thing) { return middle(this.spriteRect(thing)); },
  getSpriteLocation1(thing: Thing) { return this.drawPoint(isFoldedAway(this, thing) ? theCase(this.pet.run)?.s ?? null : thing); },
  getSpriteDrawRect1(thing: Thing) {
    if (!isFoldedAway(this, thing)) return this.spriteRect(thing);
    const [x, y] = this.getSpriteLocation1(thing);
    return [x - FOLDED, y - FOLDED, x + FOLDED, y + FOLDED] as Rect;
  },
  isSpriteInShelf1(thing: Thing) { return isMouse(thing) ? (thing as Sprite).state === 1 : isSpriteInShelf(this, thing); },
  isThisAPet(thing: unknown) { return isPet(thing); },

  /** null: the pet itself. */
  getSpriteRotation1(thing: Thing = null) {
    if (thing === null) return this.vm.nbs.heading;
    if (isPet(thing)) return thing.pet.vm.nbs.heading;
    if (!isMouse(thing)) return 0;
    const mouse = thing as Sprite & { rot?: number; mouseObj?: { vm: { nbs: BodyState } } };
    return mouse.mouseObj?.vm.nbs.rot ?? mouse.rot ?? 0;
  },
  /** The way from `to` to `from`. */
  getAngleBetweenSprites2(to: Thing, from: Thing) { return directionTo(this.getSpriteLocation1(from), this.getSpriteLocation1(to)); },

  areaHorizonAt(x: number, _y: number) { return horizonAt(this.pet.run as unknown as ToyRun, x); },
  isPointAboveHorizon1(x: number, y: number) { return this.areaHorizonAt(x, y) > y; },
  isSpriteAboveHorizon1(thing: Thing) { return thing !== null && this.isPointAboveHorizon1(...this.getSpriteLocation1(thing)); },
  amIOverlappingWithSprite1(thing: Thing) { return overlap(this.spriteRect(this.sprite), this.getSpriteDrawRect1(thing)); },

  /** One of the balls of a pet or a toy; its middle when it has no such ball. */
  getBallPoint(thing: Thing, ball: number) {
    if (isPet(thing)) return ballOf(thing.pet, thing.pet.vm?.nbs, ball) ?? this.drawPoint(thing);
    const toy = isSprite(thing) ? thing.ballz as BallToy | null | undefined : null;
    return toy?.vm && ball >= 0 && ball < toy.xb.nb ? toy.ballOffset(ball) : this.drawPoint(thing);
  },
  /** Where it was so many frames ago. */
  getSpriteDrawPointLog(thing: Thing, ago: number) {
    const { run } = this.pet, logged = thing === CURSOR ? (run.session ?? run).cursorSpriteState : isSprite(thing) ? thing : null;
    const was = logged?.vars?.trail?.[ago];
    return was ? middle(was) : this.drawPoint(thing);
  },
  /** A place beside a pet that faces that way; `facing`: the walk there is to end facing the pet, more or less. */
  projectPointGivenRotation(from: Point, rotation: number, aside: number, along: number, facing: unknown) {
    const p = beside(this, from, rotation, aside, along);
    if (facing) {
      // (right on top of it there is no such way, which the original takes for one just off 0)
      const way = p[0] === from[0] && p[1] === from[1] ? -1 : directionTo(p, from);
      this.facesFrom = normAngle(way - 32);
      this.facesTo = normAngle(way + 32);
    }
    return p;
  },
  /** 1: well inside the screen; 2: near its edge; 3: outside. */
  getSpriteScreenArea(thing: Thing) {
    const [x, y] = this.getSpriteLocation1(thing), [left, top, right, bottom] = this.screen(), w = tdiv(this.reach, 2), h = tdiv(this.height, 2);
    const within = (dx: number, dy: number): boolean => left + dx <= x && x <= right - dx && top + dy <= y && y <= bottom - dy;
    return within(w, h) ? 1 : within(0, 0) ? 2 : 3;
  },
  /** The number that the animation scripts know a sprite by. */
  spriteToken(thing: Thing) {
    if (!thing) return 0;
    const own = isSprite(thing) ? (thing as Partial<PointSprite>).token ?? thing.sid : null;
    return this.vm.env.sessionId(thing as never, Number.isInteger(own) ? own! : null);
  },
} satisfies Record<string, unknown> & ThisType<Brain>;

/** Is the middle of something there on the screen, or is that place? */
export const isOnScreen = (b: Brain, p: Point): boolean => contains(b.screen(), p);
