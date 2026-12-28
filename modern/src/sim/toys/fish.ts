// A goldfish in its bowl, and the food for it. The fish is a toy of its own that lies in the bowl; it swims about in
// the water, and splashes now and then.
import type { Point, Rect } from '@/sim/mind/sprites';
import { tdiv } from '@/sim/math/petmath';
import { Attr } from '@/sim/mind/words';
import { classOf, toy, type ToyModule } from './describe';
import { middle, shifted } from './geometry';
import { heldAt } from './handled';
import { setDirtyRect, setDirtyRegion } from './holding';
import { ToyHost, initHost } from './host';
import { moveTo } from './moving';
import { Color } from './nature';
import { diceOf, playSoundIndex } from './sounds';
import { stateOf } from './state';
import { filmOf, preloadStrip, showFilm } from './strips';
import { Tipped } from './tipped';
import { Toy } from './toy';
import type { FilmPlayer, Io, Oberon, ToyRun, ToySprite } from './types';

const BOWL = 52, FISH = 53, FOOD = 54, CLEAR = 11;

// ---------------------------------------------------------------- the bowl

/** Frames until a splash is heard. */
const SPLASH = 17;

export class FishBowl extends ToyHost {
  static override GRAB_CURS = 5;
  static override EOPEN = 3 as const;
  private fish: ToySprite | null = null;
  private fresh = true;
  /** Counts down to the sound of the splash; -1: none. */
  private splashIn = -1;
  /** Where it was in the last frame. */
  private last: Point = [0, 0];

  override initHostStuff(run: ToyRun, t: ToySprite): void { initHost(run, t, 3, (product, refill) => this.realFillOnce(run, t, product, refill)); }
  loadToyz(run: ToyRun, t: ToySprite): void { this.loadHosted(run, t); }
  destroy(ob: Oberon, run: ToyRun, t: ToySprite): void { this.saveHosted(ob, run, t); }

  private get goldfish(): Goldfish | null { return this.fish && this.run.beh[this.fish.id] as unknown as Goldfish; }
  /** Somebody holds food over it, or no longer. */
  feed(on: boolean): void { if (this.goldfish) this.goldfish.isFed = on; }
  /** The fish jumps. */
  splash(t: ToySprite): void {
    if (t.player!.comment !== 'RestingA') return;
    t.player!.pushGroup('FlipSplashA');
    t.player!.pushGroup('RestingA');
    this.splashIn = SPLASH;
  }

  /** The water: each group of its pictures has one more of the same length ("RestingM") that shows where that is. */
  private water(t: ToySprite): Rect {
    const film = t.player, strip = t.strip!, group = film?.comment;
    if (!group) return [0, 0, 0, 0];
    const whole = strip.bounds(film.cur), at = strip.commentIndex(`${group.slice(0, -1)}M`) + film.cur - strip.commentIndex(group);
    return shifted(strip.bounds(at), t.rect[0] - whole[0], t.rect[1] - whole[1]);
  }
  override fixRects(run: ToyRun, t: ToySprite): void {
    if (this.fish) {
      this.showFish(run, t, this.fish);
      this.goldfish!.water = this.water(t);
    }
    t.vars.moved = false;
  }
  private showFish(run: ToyRun, t: ToySprite, fish: ToySprite): void {
    setDirtyRect(run, t, fish.rect, false);
    setDirtyRegion(run, t, fish, false);
  }

  private getFish(run: ToyRun, t: ToySprite): void {
    this.fish = this.hosted(t).find((child) => child !== null) ?? null;
    if (this.fish) return;
    const fish = this.fish = run.dllNew(t.toy, 1);
    run.initToy(fish, true);
    this.hostAdd(run, t, fish);
    this.last = middle(this.water(t));
    moveTo(fish, this.last);
    this.childSetDirty(run, t, fish);
  }

  override alpoRunUpdate(run: ToyRun, t: ToySprite): void {
    this.hostRunUpdate(run, t);
    super.alpoRunUpdate(run, t);
  }
  override update(run: ToyRun, t: ToySprite): void {
    super.update(run, t);
    if (this.splashIn >= 0 && --this.splashIn < 0) playSoundIndex(run, t, diceOf(run, t, 'sounds').int(5) + 4);
    const [x, y] = middle(t.rect), dx = x - this.last[0], dy = y - this.last[1];
    if (this.fresh) {
      this.fresh = false;
      this.getFish(run, t);
    } else if (dx || dy) {
      for (const child of this.hosted(t)) {
        if (!child) continue;
        const [childX, childY] = middle(child.rect);
        moveTo(child, [childX + dx, childY + dy]);
        this.childSetDirty(run, t, child);
        this.showFish(run, t, child);
      }
    }
    this.last = [x, y];
  }
  drawItems(run: ToyRun, t: ToySprite): unknown[] {
    return [[t.strip, t.frame, t.rect[0], t.rect[1]], ...this.hosted(t).flatMap((child) => (child ? this.drawStacked(run, child) : []))];
  }
}

// ---------------------------------------------------------------- the fish

type Side = 'left' | 'right';
const STRIPS: Readonly<Record<Side, string>> = { left: 'FSHL_G1', right: 'FSHR_G1' };
/** Groups of pictures, and what else it does: from now on it is seen from its other side; it jumps out of the water. */
type Doing = string | typeof TURNS | typeof JUMPS;
const TURNS = 0, JUMPS = 1;
type Mood = 'straight' | 'bent' | 'eating';
/** weights: how often it does this out of a thousand times, left alone, fed, or carried about in its bowl. */
interface Choice { readonly weights: readonly [alone: number, fed: number, carried: number]; readonly does: readonly Doing[]; readonly then: Mood }
const SWIMS: Readonly<Record<Mood, readonly Choice[]>> = {
  straight: [
    { weights: [300, 100, 125], does: ['IdleAA'], then: 'straight' }, { weights: [300, 100, 125], does: ['IdleAB'], then: 'straight' }, { weights: [100, 100, 500], does: ['Circle'], then: 'straight' },
    { weights: [100, 100, 125], does: [TURNS, 'SwitchDir'], then: 'straight' }, { weights: [10, 5, 0], does: [JUMPS, 'Flip'], then: 'straight' },
    { weights: [180, 50, 125], does: ['TurnAtoB'], then: 'bent' }, { weights: [10, 545, 0], does: ['EatStart', 'Eat'], then: 'eating' }],
  bent: [{ weights: [333, 100, 100], does: ['IdleBA'], then: 'bent' }, { weights: [333, 100, 100], does: ['IdleBB'], then: 'bent' }, { weights: [334, 800, 800], does: ['TurnBtoA'], then: 'straight' }],
  eating: [{ weights: [900, 100, 900], does: ['EatEnd'], then: 'straight' }, { weights: [50, 900, 20], does: ['Eat'], then: 'eating' }, { weights: [50, 100, 20], does: ['EatAndTurn', TURNS], then: 'eating' }],
};

class Goldfish extends Toy {
  static nameOf(): string { return 'Goldfish'; }
  static async preload(io: Io, _run: ToyRun, bowl: string): Promise<void> { for (const strip of Object.values(STRIPS)) await preloadStrip(io, bowl, strip); }

  isFed = false;
  water: Rect = [0, 0, 0, 0];
  private side: Side = 'left';
  private films: Record<Side, FilmPlayer> | null = null;
  private mood: Mood = 'straight';
  private toDo: readonly Doing[] = [];
  /** The way it is on, how much of it it has done, in how many frames it does it, and how many of those are over. */
  private way: Point = [0, 0];
  private gone: Point = [0, 0];
  private takes = 1;
  private frames = 0;

  constructor(run: ToyRun, t: ToySprite) {
    super(run, t);
    Object.assign(stateOf(t), { grabbable: false, physical: false, caseable: false });
  }
  override initResources(run: ToyRun, t: ToySprite): void {
    this.films = { left: filmOf(run, t, STRIPS.left), right: filmOf(run, t, STRIPS.right) };
    this.show(t, 'left');
  }
  private show(t: ToySprite, side: Side): void {
    this.side = side;
    showFilm(t, this.films![side]);
  }
  private bowl(t: ToySprite): { t: ToySprite; code: FishBowl } | null {
    const bowl = t.vars.host_toy;
    return bowl ? { t: bowl, code: this.run.beh[bowl.id] as unknown as FishBowl } : null;
  }

  override update(run: ToyRun, t: ToySprite): void {
    this.alpoRunUpdate(run, t);
    this.swim(run, t);
    if (t.player!.empty()) this.goOn(run, t);
    run.updateFilmstripAndRect(t);
  }
  /** To some place in the water, and then to another. */
  private swim(run: ToyRun, t: ToySprite): void {
    if (++this.frames >= this.takes) {
      const [left, top, right, bottom] = this.water, dice = diceOf(run, t, 'swimming');
      if (left === right) this.takes = 1;                    // (the bowl has not said yet where that is)
      else {
        this.frames = 0;
        this.takes = dice.int(30) + 20;
        const x = dice.int(right - left) + left, y = dice.int(bottom - top) + top, [heldX, heldY] = heldAt(run, t);
        this.way = [x - heldX, y - heldY];
      }
      this.gone = [0, 0];
    }
    const part = (n: number): number => tdiv(n * (this.frames + 1), this.takes), gone: Point = [part(this.way[0]), part(this.way[1])];
    const dx = gone[0] - this.gone[0], dy = gone[1] - this.gone[1];
    if (dx || dy) {
      const [x, y] = middle(t.rect), bowl = this.bowl(t);
      moveTo(t, [x + dx, y + dy]);
      bowl?.code.childSetDirty(run, bowl.t, t);
    }
    this.gone = gone;
  }

  private choose(run: ToyRun, t: ToySprite): void {
    const bowl = this.bowl(t), how = this.isFed ? 1 : bowl && stateOf(bowl.t).holder !== null ? 2 : 0, choices = SWIMS[this.mood];
    let luck = diceOf(run, t, 'swimming').int(1000);
    const choice = choices.find(({ weights }) => (luck -= weights[how]) < 0) ?? choices.at(-1)!;
    this.mood = choice.then;
    this.toDo = choice.does;
  }
  private goOn(run: ToyRun, t: ToySprite): void {
    for (;;) {
      if (!this.toDo.length) this.choose(run, t);
      const [doing, ...later] = this.toDo;
      this.toDo = later;
      if (doing === TURNS) this.show(t, this.side === 'left' ? 'right' : 'left');
      else if (doing === JUMPS) { const bowl = this.bowl(t); bowl?.code.splash(bowl.t); }
      else { t.player!.pushGroup(doing as string); return; }
    }
  }
}

// ---------------------------------------------------------------- the food

/** Held over the bowl it strews: the fish comes and eats. */
class FishFood extends Tipped {
  static override OVER = 'FeedStart';
  static override BACK = 'FeedStop';
  protected override isWanted(toy: ToySprite): boolean { return toy.vars.adj[Attr.kind] === BOWL; }
  protected override pour(run: ToyRun, t: ToySprite): void {
    t.player!.pushGroup('Feed');
    playSoundIndex(run, t, diceOf(run, t, 'sounds').int(3) + 2);
  }
  private feed(run: ToyRun, bowl: ToySprite | null, on: boolean): void { if (bowl) (run.beh[bowl.id] as unknown as FishBowl).feed(on); }
  override update(run: ToyRun, t: ToySprite): void {
    const before = this.over;
    super.update(run, t);
    if (before === this.over) return;
    this.feed(run, before, false);
    this.feed(run, this.over, true);
  }
  override runClicksDropped(run: ToyRun, t: ToySprite): void {
    if (this.isTipped) this.feed(run, this.over, false);
    super.runClicksDropped(run, t);
  }
}

export const FISH_THINGS: Record<string, ToyModule> = {
  'Goldfish Bowl': {
    T: classOf(FishBowl, { nature: { kind: BOWL, color: CLEAR, size: [75, 85], weight: [90, 100], roughness: [26, 30], nutritious: 0, bouncy: [15, 25] },
      sounds: { pickedUp: { own: [2, 3] }, putDown: { own: [0, 1] }, hits: { own: [0, 1] } } }),
    CLASSES: { 1: classOf(Goldfish, { nature: { kind: FISH, color: Color.yellow, size: [20, 30], weight: [20, 30], roughness: [26, 30], nutritious: [40, 50], bouncy: [15, 25] } }) },
  },
  'Fish Food': toy(FishFood, { nature: { kind: FOOD, color: Color.green, size: [55, 65], weight: [55, 65], roughness: [28, 32], treat: [90, 100], chewy: [15, 25], bouncy: [5, 15] },
    sounds: { pickedUp: { own: 1 }, putDown: { own: 0 } } }),
};
