// The player's hand itself, which is one of the sprites of the scene: whistling with a double click, waving it, and
// holding it still. (What it does with toys: src/sim/toys/hand.ts; with pets: src/sim/mind/petting.ts, pick-up.ts.)
import { draws } from '../context';
import type { Brain } from '../mind/brain';
import { brainOf, pushEventToAllPetz } from '../mind/events';
import { CURSOR, PetzMatch, areaHost, collect, type Run, type Sprite, type Thing } from '../mind/sprites';
import { Event } from '../mind/words';
import { tellGlobal } from '../session/tips';
import { playFoleySound } from '../toys/sounds';
import { stateOf } from '../toys/state';
import type { ToyRun, ToySprite } from '../toys/types';
import { CursorShape } from './cursor-shape';

/** The film of the hand (cursor-shape.ts) in which it whistles. */
const WHISTLES = 15;
/** What the hand does for a pet that is to learn something: the film, the sound, and which of the game's tips says what it was. */
interface Lesson { readonly film: number; readonly sound: number; readonly tip: number }
const WITH_A_BALL = 0, NONE = -1;
const LESSONS: Readonly<Record<number, Lesson>> = {
  [WITH_A_BALL]: { film: 19, sound: 5, tip: 10 },
  1: { film: 19, sound: 8, tip: 6 }, 2: { film: 17, sound: 9, tip: 7 }, 3: { film: 18, sound: 6, tip: 8 }, 4: { film: 20, sound: 7, tip: 9 },
};

/** Into which quarter it moved in a frame; not at all: the last. */
const Way = { upLeft: 1, upRight: 2, downLeft: 3, downRight: 4 } as const;
/** So many frames are looked at together, then all but the first five of them again. It waves if it changed its direction so often, each time after less than so many frames. */
const WATCHED = 20, NEXT = 5, CHANGES = 10, SHORT = 4;
/** After so many frames, and again after as many more, the pets hear that it does not move; in the Adoption Center after more. */
const STILL = 14 * 60, STILL_ELSEWHERE = 14 * 300;

/** What a pet answers about being stroked and taught. */
type Teachable = Brain & { amIPetting(): boolean; findBouncyBallishPropNearSprite(near: Thing): Sprite | null; getCurrentGesture(): number };
const tellPets = (run: ToyRun, event: number, about: Thing): void => pushEventToAllPetz(run as unknown as Run, event, about, CURSOR);

export class Cursor {
  readonly look: CursorShape;
  /** What every sprite has: how fast it is, where it has been (toys/state.ts). */
  readonly vars: Record<string, unknown> = {};
  /** The lesson it gives, as long as that is seen, and the ball it is about. */
  lesson: number = NONE;
  ball: Sprite | null = null;
  /** It went one way, or nowhere, in all the frames that were looked at last. */
  steady = false;

  private ways: number[] = [];
  private at: readonly [number, number] = [0, 0];
  private still = 0;

  constructor(shell: ToyRun['shl'] | null) { this.look = new CursorShape((shell ?? null) as never); }

  update(run: ToyRun): void {
    const shl = run.shl as (NonNullable<ToyRun['shl']> & { readonly leftTwice?: unknown; readonly rightDown?: unknown; readonly product?: unknown }) | undefined;
    if (shl?.leftTwice && !shl.rightDown) { if (!shl.clickedOn) this.whistle(run, !!shl.product); } else if (!run.button && !run.rhist?.[0]) this.look.pushTransitionToNeutral(0);
    if (shl) shl.clickedOn = Math.max((shl.clickedOn ?? 0) - 1, 0);
    this.watch(run);
  }

  /** A double click that was meant for nothing. (With the cats' game alone there is one whistle less.) */
  private whistle(run: ToyRun, dogs: boolean): void {
    const dice = draws(run as never, 'hand/whistle');
    run.event(null, 'cursor.playSoundIndex', dogs ? 2 + dice.int(3) : 3 + dice.int(2), 0, 100, 0, 0);
    this.look.forget();
    this.look.pushStoredAction(WHISTLES);
    tellPets(run, Event.clickNothing, null);
  }

  // ---------------------------------------------------------------- waving

  private watch(run: ToyRun): void {
    if (this.lesson !== NONE && this.look.isCursorStackEmpty()) { this.lesson = NONE; this.ball = null; }
    if (this.ways.length === WATCHED) {
      if (this.isWaved()) { this.wave(run); this.ways = []; } else this.ways = this.ways.slice(NEXT);
    }
    const [x, y] = run.cursorPoint(), [x0, y0] = this.at, { shl } = run;
    if (x !== x0 || y !== y0) this.still = 0;
    else if (++this.still % ((shl as { place?: unknown } | undefined)?.place && shl!.fullGame ? STILL : STILL_ELSEWHERE) === 0) tellPets(run, Event.waggle, null);
    this.ways.push(x < x0 ? (y < y0 ? Way.upLeft : Way.downLeft) : y < y0 ? Way.upRight : Way.downRight);
    this.at = [x, y];
    run.vars.cursorWiggles = this.still;
  }

  private isWaved(): boolean {
    let same = 0, changes = 0;
    this.steady = true;
    for (let i = 1; i < WATCHED; i++) {
      if (this.ways[i] === this.ways[i - 1]) { same++; continue; }
      if (same < SHORT) changes++;
      same = 0;
      this.steady = false;
    }
    return changes >= CHANGES;
  }

  /** With a treat in it that is a lesson for the first pet; otherwise all pets see it. Not while one of them is stroked. */
  private wave(run: ToyRun): void {
    const pets = collect(areaHost(run as never), new PetzMatch(), 0, run as never), held = run.vars.sUserGrab ?? null;
    if (pets.some((s) => (brainOf(s) as Teachable | null)?.amIPetting())) return;
    const first = pets.length ? brainOf(pets[0]) as Teachable | null : null;
    if (this.lesson === NONE && first?.isThisATrainableTreat(held)) { this.teach(run, first, held); return; }
    const mouse = (held as { mouseObj?: { fear: number } } | null)?.mouseObj;
    if (mouse) mouse.fear = 100;
    tellPets(run, Event.held, held ?? CURSOR);
  }

  private teach(run: ToyRun, b: Teachable, treat: Sprite | null): void {
    this.ball = b.findBouncyBallishPropNearSprite(treat) ?? null;
    this.lesson = this.ball ? WITH_A_BALL : b.getCurrentGesture();
    const lesson = LESSONS[this.lesson];
    if (!lesson) return;
    this.look.pushStoredAction(lesson.film);
    run.event(null, 'cursor.sound', lesson.sound);
    tellGlobal(run, lesson.tip);
  }
}

// ---------------------------------------------------------------- the one of the game

type Whose = { readonly session?: object | null; readonly shl?: unknown };

/** There is one for all scenes. */
export function cursorOf(run: Whose): Cursor {
  const owner = (run.session ?? run) as { cursorSpriteState?: Cursor | null };
  return owner.cursorSpriteState ??= new Cursor(run.shl as ToyRun['shl']);
}
/** What it looks like. */
export const lookOfCursor = (run: Whose): CursorShape => cursorOf(run).look;
export const speedOfCursor = (run: Whose): number => stateOf(cursorOf(run)).speed;

/** After a closet has shown the hourglass while it filled its shelves. */
export function endOfWaiting(run: Whose): void {
  const shl = run.shl as { showsHourglass?: unknown } | undefined;
  if (!shl?.showsHourglass) return;
  shl.showsHourglass = 0;
  lookOfCursor(run).jumpCutToCursor(0);
}

/** A sound that belongs to nothing in the scene (toys/sounds.ts). */
export function soundOfCursor(run: object, kind: number): void {
  playFoleySound(run as ToyRun, { id: CURSOR, vars: { adj: new Array<number>(8).fill(0) } } as unknown as ToySprite, kind, -1);
}

/** Puts it into a list of what is in the scene, where it is. */
export function withCursor(run: ToyRun, list: Thing[]): void {
  const behind = run.area.slice((run as ToyRun & { cursorSlot(): number }).cursorSlot()), i = list.findIndex((s) => behind.includes(s as Sprite));
  list.splice(i < 0 ? list.length : i, 0, CURSOR);
}

export function cursorForgets(run: Whose, gone: Sprite): void {
  const cursor = cursorOf(run);
  if (cursor.ball === gone) cursor.ball = null;
}
