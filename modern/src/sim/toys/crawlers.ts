// Two animals of the beach and the desert that go where they like: the hermit crab and the tortoise. A pet or the hand
// frightens them; then they hide for a while.
import { isOn } from '@/core/fixes';
import { fixesOf } from '@/sim/context';
import { isPet, type Point } from '@/sim/mind/sprites';
import { Stuff } from '@/sim/mind/words';
import { toy, type ToyModule } from './describe';
import { clamp, contains, middle, overlap, shifted } from './geometry';
import { cursorIn, everything, toyRunClicksDropped, toyRunClicksGrabbed, wasClicked } from './hand';
import { headingOf, wrapped } from './heading';
import { glide } from './moving';
import { Color } from './nature';
import { clipToPlaypen, horizonAt, setDrawRect } from './place';
import { diceOf } from './sounds';
import { Motion, recordOf, stateOf } from './state';
import { filmOf, preloadStrip, showFilm } from './strips';
import { Toy } from './toy';
import type { FilmPlayer, Io, ToyRun, ToySprite } from './types';

/** For the pets: they can watch it, not have it. */
abstract class Crawler extends Toy {
  readonly nonGrabbableFlying = true;
  constructor(run: ToyRun, t: ToySprite) {
    super(run, t);
    stateOf(t).mayLeave = true;
  }
}

// ---------------------------------------------------------------- the tortoise

type Doing = 'hides' | 'sets off' | 'walks' | 'looks' | 'stops' | 'stands' | 'falls' | 'is held';
/** Of a half turn. */
const DEGREE = 0.005555555555555556;
/** A little downwards. */
const WAYS = { left: Math.PI * 170 * DEGREE, right: Math.PI * 10 * DEGREE };
const TO_THE_RIGHT = 'TORT_X1_RIGHT';

class Tortoise extends Crawler {
  static preload(io: Io, _run: ToyRun, name: string): Promise<void> { return preloadStrip(io, name, TO_THE_RIGHT); }

  private films: Record<'left' | 'right', FilmPlayer> | null = null;
  private side: 'left' | 'right' = 'right';
  private doing: Doing = 'stands';
  /** So many frames it stays in its shell. */
  private hidden: number;

  constructor(run: ToyRun, t: ToySprite) {
    super(run, t);
    stateOf(t).landsOnLedges = false;
    this.hidden = diceOf(run, t, 'mood').int(14) + 14;
  }
  override initResources(run: ToyRun, t: ToySprite): void {
    this.films = { left: t.player!, right: filmOf(run, t, TO_THE_RIGHT) };
    this.films.left.cur = 0;
    showFilm(t, this.films.right);
    t.player!.reset(false);
    this.side = diceOf(run, t, 'mood').percent(50) ? 'left' : 'right';
    stateOf(t).physical = false;
  }

  override update(run: ToyRun, t: ToySprite): void {
    this.alpoRunUpdate(run, t);
    const s = stateOf(t), frightened = everything(run).some((thing) => isPet(thing) && overlap(thing.rect, t.rect)) || (cursorIn(run, t.rect) && wasClicked(run, t));
    if (frightened) { if (this.doing !== 'hides') this.hide(run, t); } else if (t.player!.empty()) this.goOn(run, t);
    if (this.doing === 'walks') {
      s.speed = 1;
      s.heading = WAYS[this.side];
      glide(t, s.speed, s.heading);
    }
    run.updateFilmstripAndRect(t);
  }
  private hide(run: ToyRun, t: ToySprite): void {
    this.hidden = diceOf(run, t, 'mood').int(28) + 28;
    stateOf(t).speed = 0;
    this.doing = 'hides';
    t.player!.reset(false);
    t.player!.pushGroup('In');
  }
  private goOn(run: ToyRun, t: ToySprite): void {
    if (!overlap(t.rect, run.playpen)) {
      if (t.rect[1] > run.playpen[3]) this.setShouldIBeDeleted(run, t); else this.side = this.side === 'left' ? 'right' : 'left';
    }
    showFilm(t, this.films![this.side]);
    const film = t.player!, s = stateOf(t), chance = (percent: number): boolean => diceOf(run, t, 'mood').percent(percent);
    const now = (group: string, doing: Doing = this.doing): void => { film.pushGroup(group); this.doing = doing; };
    film.reset(false);
    switch (this.doing) {
      case 'hides': if (this.hidden >= 0 || s.holder !== null) this.hidden--; else now('Out', 'stands'); break;
      case 'sets off': now('Walk', 'walks'); break;
      case 'walks':
        // OB-54: the group for this has another name in the strip in which it goes to the right
        if (chance(20)) now(this.side === 'right' && isOn(fixesOf(run as never), 'OB-54') ? 'ToStand' : 'WalkToStand', 'stops');
        else if (chance(10)) this.hide(run, t);
        else now('Walk');
        break;
      case 'looks':
        if (chance(5)) now('Look');
        else if (chance(3)) now('ToWalk', 'sets off');
        else if (chance(3)) this.hide(run, t);
        else now('Stand');
        break;
      case 'stops': now('Stand', 'stands'); break;
      case 'stands':
        if (chance(30)) now('Look', 'looks');
        else if (chance(30)) now('ToWalk', 'sets off');
        else if (chance(10)) this.hide(run, t);
        else now('Stand');
        break;
      case 'falls': if (s.speed === 0 && s.motion === Motion.floor) { this.doing = 'hides'; s.physical = false; } break;
      case 'is held': break;
    }
  }

  override runClicksGrabbed(run: ToyRun, t: ToySprite, group: string | null): void {
    stateOf(t).physical = true;
    toyRunClicksGrabbed(run, this, t, group);
    this.doing = 'is held';
  }
  override runClicksDropped(run: ToyRun, t: ToySprite, dropped: string | null, resting: string | null): void {
    this.doing = 'falls';
    toyRunClicksDropped(run, this, t, dropped, resting);
  }
}

// ---------------------------------------------------------------- the crab

/** It walks slower than each of these with WalkA, WalkB; faster with WalkC. */
const STROLL = 1.5, WALK = 3;
/** It is out of its shell and can be frightened. (Pets take it for a shell that lies there otherwise: `getRooted`, sprites.ts.) */
const crabOf = recordOf<{ out: boolean }>({ out: () => false });

class Crab extends Crawler {
  /** It goes in or comes out just now; it slows down, or walks faster. */
  private changing = false;
  private slows = true;
  /** Frames until it comes out, or goes in. */
  private until: number;
  private speed = 0;
  private heading = 0;

  constructor(run: ToyRun, t: ToySprite) {
    super(run, t);
    this.until = this.aWhile(run, t);
    stateOf(t).grabbable = true;
  }
  private aWhile(run: ToyRun, t: ToySprite): number { return diceOf(run, t, 'mood').int(1400) + 210; }
  private change(run: ToyRun, t: ToySprite, out: boolean, frames: number): void {
    this.speed = 0;
    crabOf(t).out = out;
    this.changing = this.slows = true;
    this.until = frames;
    this.heading = diceOf(run, t, 'mood').int(2) === 0 ? Math.PI : 0;
  }
  private hide(run: ToyRun, t: ToySprite): void {
    this.change(run, t, false, this.aWhile(run, t));
    t.player!.reset(false);
    t.player!.pushGroup('HideA');
  }
  override setUsed(run: ToyRun, t: ToySprite, who: Parameters<Toy['setUsed']>[2] = null): void { if (crabOf(t).out) this.hide(run, t); else super.setUsed(run, t, who); }

  override update(run: ToyRun, t: ToySprite): void {
    this.alpoRunUpdate(run, t);
    if (crabOf(t).out) this.live(run, t); else this.rest(run, t);
    run.updateFilmstripAndRect(t);
  }
  private rest(run: ToyRun, t: ToySprite): void {
    const s = stateOf(t);
    if (s.holder) this.until = this.aWhile(run, t);
    else if (this.until === 0) {
      this.change(run, t, true, diceOf(run, t, 'mood').int(140) + 700);
      t.player!.pushGroup('CrabA');
      s.grabbable = false;
    } else {
      this.until--;
      if (!this.changing || !t.player!.empty()) return;
      this.changing = false;
      s.grabbable = true;
    }
  }
  private live(run: ToyRun, t: ToySprite): void {
    const near = run.area.some((thing) => thing?.pet && overlap(thing.rect, t.rect));
    // (from a pet it goes on for this one frame)
    if (near) this.hide(run, t);
    else if (contains(t.rect, run.chist[0] as Point)) { this.hide(run, t); return; }
    if (this.until === 0) { this.hide(run, t); return; }
    this.until--;
    this.changing &&= !t.player!.empty();
    if (!this.changing) this.crawl(run, t);
  }
  private crawl(run: ToyRun, t: ToySprite): void {
    const dice = diceOf(run, t, 'mood'), film = t.player!;
    if (this.slows) {
      this.speed = clamp(this.speed - 0.2, 0, 4);
      this.heading = (dice.int(5) - 2) * 0.1 + this.heading;
      if (film.empty() && dice.percent(5)) film.pushGroup('WalkA');
      if (dice.percent(5)) this.slows = false;
    } else {
      this.speed = clamp((dice.int(5) - 2) * 0.1 + this.speed, 0.5, 6);
      this.heading = (dice.int(3) - 1) * 0.1 + this.heading;
      if (film.empty()) film.pushGroup(this.speed < STROLL ? 'WalkA' : this.speed < WALK ? 'WalkB' : 'WalkC');
      if (dice.percent(2)) this.slows = true;
    }
    if (!overlap(t.rect, run.playpen)) {                     // back to the middle of the scene
      const [x, y] = middle(t.rect), [toX, toY] = middle(run.playpen);
      this.heading = toX === x && toY === y ? 0 : headingOf(toX - x, toY - y);
    }
    this.heading = wrapped(this.heading);
    glide(t, this.speed, this.heading);
    stateOf(t).grabRect = [0, 0, 0, 0];
    clipToPlaypen(run, t);
    const below = horizonAt(run, middle(t.rect)[0]) - t.rect[1];
    if (below > 0) setDrawRect(run, t, shifted(t.rect, 0, below));
  }
}

const TORTOISE = 69, SHELL = 15;
export const CRAWLERS: Record<string, ToyModule> = {
  'Desert Tortoise': toy(Tortoise, { nature: { kind: TORTOISE, color: Color.brown, stuff: Stuff.wood, size: 100, weight: [35, 45], roughness: [30, 34], chewy: [20, 30] } }),
  'Hermit Crab': toy(Crab, { nature: { kind: 10, color: Color.white, stuff: SHELL, size: [15, 25], weight: [15, 25], roughness: [28, 32], bouncy: [15, 25], alive: 75 } }),
};
