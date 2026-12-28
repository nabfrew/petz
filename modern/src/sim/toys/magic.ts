// The toys of Arabia that do something to what is around them: the lamp with its genie, and the flute that charms
// pets and the snake in the basket.
import { lookOfCursor } from '@/sim/scene/cursor';
import { brainOf } from '@/sim/mind/events';
import { F_CLEAR, PetzMatch, ToyzMatch } from '@/sim/mind/sprites';
import { Event, Stuff } from '@/sim/mind/words';
import { toy, type ToyModule } from './describe';
import { middle, overlap } from './geometry';
import { buttonDown, cursorIn, everything, getGrabable, getGrabbing, moveFrameRect, playCursorAnimation, toyRunClicksGrabbed, wasClicked } from './hand';
import { headingOf, lengthOf } from './heading';
import { Color, type Nature } from './nature';
import { diceOf, playSoundIndex } from './sounds';
import { stateOf } from './state';
import { Toy } from './toy';
import type { ToyRun, ToySprite } from './types';

/** So near, in pixels, something must be. */
const NEAR = 200;
const from = (a: { rect: ToySprite['rect'] }, b: { rect: ToySprite['rect'] }): [dx: number, dy: number] => { const [x, y] = middle(a.rect), [x2, y2] = middle(b.rect); return [x2 - x, y2 - y]; };
const isNear = (a: { rect: ToySprite['rect'] }, b: { rect: ToySprite['rect'] }): boolean => lengthOf(...from(a, b)) < NEAR;

// ---------------------------------------------------------------- the lamp

/** A gesture of the hand (hand.ts). */
const RUBS = 11;
/** What the genie does; for the rest of the numbers up to `of`, nothing. */
const Wish = { toysJump: 2, carpetsFly: 3, bang: 4, of: 5 } as const;

/** By its handle it is picked up; rubbed elsewhere it may do something. */
class GenieLamp extends Toy {
  static override GRAB_CURS = 5;
  /** Frames until something happens; -1: nothing will. */
  private wish = -1;
  private isRubbed = false;

  override click(run: ToyRun, t: ToySprite): void {
    if (wasClicked(run, t)) {
      if (!cursorIn(run, moveFrameRect(t, t.strip!.commentIndex('HandleLoc')))) {
        this.isRubbed = true;
        playCursorAnimation(run, t, RUBS);
        this.wish = diceOf(run, t, 'wishes').int(10) + 5;
        return;
      }
      delete run.vars.sUserStop;                             // (the click is still to be had)
    } else if (this.isRubbed) this.rub(run, t);
    super.click(run, t);
  }
  private rub(run: ToyRun, t: ToySprite): void {
    const cursor = lookOfCursor(run), done = cursor.isCursorStackEmpty();
    if (!cursorIn(run, t.rect) || !buttonDown(run)) {
      cursor.jumpCutToCursor(0);
      this.wish = -1;
    } else if (this.wish < 0) this.isRubbed = !done;
    else if (done) playCursorAnimation(run, t, RUBS);
  }

  override update(run: ToyRun, t: ToySprite): void {
    this.alpoRunUpdate(run, t);
    if (this.wish >= 0 && --this.wish === 0) {
      this.wish = -1;
      this.fulfil(run, t, diceOf(run, t, 'wishes').int(Wish.of));
    }
    run.updateFilmstripAndRect(t);
  }
  private fulfil(run: ToyRun, t: ToySprite, wish: number): void {
    if (wish < Wish.toysJump) return;
    playSoundIndex(run, t, 0);
    if (wish === Wish.toysJump) this.pushToys(run, t);
    else if (wish === Wish.carpetsFly) for (const thing of everything(run)) (run.beh[thing.id] as { doFloatCarpet?(run: ToyRun, t: unknown): void } | undefined)?.doFloatCarpet?.(run, thing);
    else run.event(t, 'petEvent', Event.loudNoise);
  }
  /** All toys near it, itself too, get a push away from it and do what they do when somebody plays with them. */
  private pushToys(run: ToyRun, t: ToySprite): void {
    for (const thing of everything(run, F_CLEAR, new ToyzMatch()) as ToySprite[]) {
      if (!isNear(t, thing) || !run.inArea(thing) || !getGrabable(thing)) continue;
      const [dx, dy] = from(t, thing), s = stateOf(thing);
      s.heading = dx === 0 && dy === 0 ? 0 : headingOf(dx, dy);
      s.speed = 5;
      run.beh[thing.id]!.setUsed(run, thing, t);
    }
  }
}

// ---------------------------------------------------------------- the flute and the snake

/** Frames that the snake waits until it comes out: any from the first to the last. */
const WAITS = [24, 33] as const;

/** OB-53 is no bug: the flute has the snake wait, and it does come out. */
export class SnakeBasket extends Toy {
  static override GRAB_CURS = 5;
  /** Frames until the snake comes out; -1: it does not. */
  private snakeIn = -1;

  /** The flute plays over it. */
  charm(run: ToyRun, t: ToySprite): void {
    const dice = diceOf(run, t, 'snake');
    if (t.player!.empty() && dice.int(2) === 0) this.snakeIn = dice.range(...WAITS);
  }
  override update(run: ToyRun, t: ToySprite): void {
    this.alpoRunUpdate(run, t);
    if (t.player!.empty()) {
      if (this.snakeIn < 0) stateOf(t).grabbable = true;
      else if (--this.snakeIn < 0) {
        stateOf(t).grabbable = false;                      // while it is out
        t.player!.pushGroup('PopOut');
        run.event(t, 'petEvent', Event.loudNoise);
      }
    }
    run.updateFilmstripAndRect(t);
  }
  override setUsed(run: ToyRun, t: ToySprite): void { t.player!.pushGroup(diceOf(run, t, 'moves').int(2) ? 'RustleA' : 'RustleB'); }
}

/** It plays when it is taken, and as long as it is held over a snake's basket. */
class Flute extends Toy {
  override runClicksGrabbed(run: ToyRun, t: ToySprite, group: string | null): void {
    toyRunClicksGrabbed(run, this, t, group);
    this.play(run, t, 15);
  }
  override update(run: ToyRun, t: ToySprite): void {
    this.alpoRunUpdate(run, t);
    if (t.player!.empty() && getGrabbing(t) !== null) {
      for (const thing of everything(run)) {
        const basket = run.beh[thing.id];
        if (!(basket instanceof SnakeBasket) || !overlap(thing.rect, t.rect)) continue;
        basket.charm(run, thing as ToySprite);
        this.play(run, t, 30);
      }
    }
    run.updateFilmstripAndRect(t);
  }
  /** `charm`: in so many percent of the cases the pets near it close their eyes and are as if they had had catnip. */
  private play(run: ToyRun, t: ToySprite, charm: number): void {
    const dice = diceOf(run, t, 'tunes');
    playSoundIndex(run, t, dice.int(4));
    t.player!.pushGroup('Playing');
    run.event(t, 'petEvent', Event.ignored);
    if (!dice.percent(charm)) return;
    for (const pet of everything(run, 0, new PetzMatch())) {
      const brain = isNear(t, pet) ? brainOf(pet) : null;
      if (!brain) continue;
      brain.gotCatnip = 1;
      brain.ev?.('eyes', 'closed');
    }
  }
}

const METAL = 13, FLUTE = 67;
const ORIENTAL = { size: 100, weight: [50, 60], roughness: [50, 54] } as const satisfies Nature;
export const MAGIC: Record<string, ToyModule> = {
  'Genie Lamp': toy(GenieLamp, { nature: { color: Color.yellow, stuff: METAL, ...ORIENTAL } }),
  'Snake Basket': toy(SnakeBasket, { nature: { color: Color.brown, stuff: Stuff.wood, ...ORIENTAL } }),
  Flute: toy(Flute, { nature: { kind: FLUTE, color: Color.yellow, stuff: METAL, noisy: 50, ...ORIENTAL } }),
};
