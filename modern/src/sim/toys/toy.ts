// What every toy does: it lies there, falls, is picked up and put down, makes the sounds of what it is made of,
// and shows the animations of its strip. A kind of toy (ball.ts, bowl.ts, ...) extends this; what a toy is like
// apart from that is data (catalogue.ts).
//
// The faithful version's modules extend this class too and call its methods, hence their names.
// This module must not import what needs `Toy` to be there already, the hand (hand.ts) above all: that adds its part when it loads.
import { Attr, Event, Type } from '@/sim/mind/words';
import { CURSOR, type Openness, type Thing } from '@/sim/mind/sprites';
import { doDefaultPhysics, do2DPhysics, isFlat } from './flight';
import { headingOf, lengthOf } from './heading';
import { giveNature, type Nature } from './nature';
import { Sound, playSurfaceContactSound, playToySound, type OwnSounds } from './sounds';
import { readyToMove, stateOf, type Vars } from './state';
import { SceneSurroundings } from './surroundings';
import type { ToyCode, ToyRun, ToySprite, ToyVars } from './types';

/** From this speed on something let go of is thrown, not put down. */
export const THROWN = 30;
/** What pets hear when a toy is taken out of the case. */
const TAKEN_OUT = 0;
/** The scene itself: its toys lie about in the open. */
const OPEN = 3;

/** The part of a toy that has to do with the hand (hand.ts). */
export interface HandCode {
  click(run: ToyRun, t: ToySprite): void;
  runUpdateGrabbed(run: ToyRun, t: ToySprite): void;
  runClicksClicked(run: ToyRun, t: ToySprite): void;
  runClicksGrabbed(run: ToyRun, t: ToySprite, group: string | null): void;
  runClicksDropped(run: ToyRun, t: ToySprite, dropped: string | null, resting: string | null): void;
  setGrabbing(run: ToyRun, t: ToySprite, holder: Thing, who?: Thing): void;
}
export interface Toy extends HandCode {
  /** What it is like and sounds like, for toys that are data (catalogue.ts); others see to that in `initExtra` and `foley`. */
  readonly nature?: Nature;
  readonly sounds?: OwnSounds;
}

export class Toy implements ToyCode {
  /** The place in the frames of its strip that the hand holds it by. */
  static HOLD_MAGIC: readonly number[] = [128, 90];
  /** The cursor's shape while the hand holds it. */
  static GRAB_CURS = 4;

  constructor(public run: ToyRun, public t: ToySprite) {}

  getGrabCurs(t: ToySprite): number { return t.vars.grab_curs ?? (this.constructor as typeof Toy).GRAB_CURS; }
  getAdj(t: ToySprite, attr: number): number { return t.vars.adj[attr]!; }
  setAdj(t: ToySprite, attr: number, value: number): void { t.vars.adj[attr] = value; }

  // Made: its strips, then its properties (`first`: it is new, not one that was saved), what is in it, where its parts are.
  initResources(_run: ToyRun, _t: ToySprite): void {}
  initExtra(run: ToyRun, t: ToySprite, first: boolean): void { if (first && this.nature) giveNature(run, this, t, this.nature); }
  initHostStuff(_run: ToyRun, _t: ToySprite): void {}
  /** Puts its parts where it is. `all`: something in it changed. */
  fixRects(_run: ToyRun, _t: ToySprite, _all: boolean): void {}

  /** Its strip is what is seen of it: it shows one, and has neither a body of balls nor is it a pet's. */
  private showsStrip(t: ToySprite): boolean { return this.getAdj(t, 4) === -1 && this.getAdj(t, Attr.body) === -1; }

  /** It was put into something: the scene, the case, a box, a pet's mouth. */
  addInHostExtra(run: ToyRun, t: ToySprite, openness: Openness): void {
    const s = stateOf(t);
    if (s.lastHolder !== null && t.vars.add_host === 'case') run.event(t, 'petEventFrom', Event.putAway, s.lastHolder);
    if (t.player && s.animated && this.showsStrip(t) && openness !== OPEN) run.updateFilmstripAndRect(t);
  }

  /** It was taken out of something. It looks held, or as it does at rest. */
  remInHostExtra(run: ToyRun, t: ToySprite, grabbed: string | null, resting: string | null): void {
    const s = stateOf(t), holder = s.holder;
    if (holder !== null && t.vars.rem_host === 'case') run.event(t, 'petEventFrom', TAKEN_OUT, holder);
    if (!t.player || !s.animated || !this.showsStrip(t)) return;
    t.player.reset(false);
    if (holder === CURSOR || (holder !== null && s.carrier !== null)) {
      t.player.pushGroup(grabbed ?? 'GrabbedA');
      if (holder === CURSOR) this.runUpdateGrabbed(run, t);
    } else t.player.pushGroup(resting ?? 'RestingA');
  }

  // ---------------------------------------------------------------- every frame

  update(run: ToyRun, t: ToySprite): void {
    this.alpoRunUpdate(run, t);
    run.updateFilmstripAndRect(t);
  }

  /** Goes with the hand, or by its own weight. What a pet carries is moved by the pet. */
  alpoRunUpdate(run: ToyRun, t: ToySprite): void {
    if (stateOf(t).holder === CURSOR) this.runUpdateGrabbed(run, t);
    if (stateOf(t).holder === null && this.getPhysical(run, t) && run.inArea(t)) this.doPhysics(run, t);
  }

  getPhysical(_run: ToyRun, t: ToySprite): boolean { return stateOf(t).physical; }
  doPhysics(run: ToyRun, t: ToySprite): void {
    if (isFlat(run)) do2DPhysics(t, new SceneSurroundings(run, this));
    else this.doDefaultPhysics(run, t, false);
  }
  doDefaultPhysics(run: ToyRun, t: ToySprite, letGo: boolean): void { doDefaultPhysics(t, new SceneSurroundings(run, this), letGo); }

  // ---------------------------------------------------------------- what others do to it

  foley(run: ToyRun, t: ToySprite, kind: number, stuff: number): void { playToySound(run, t, this.sounds ?? {}, kind, stuff); }
  surfaceContactSound(run: ToyRun, t: ToySprite): void { playSurfaceContactSound(run, t); }

  setVelocity(t: ToySprite, x: number, y: number): void {
    const s = stateOf(t);
    s.speed = lengthOf(x, y);
    s.heading = x === 0 && y === 0 ? 0 : headingOf(x, y);
    s.restX = 0;
    s.restY = 0;
  }

  /** Somebody plays with it: it moves, if it has pictures for that, else it slips out of the hand. */
  setUsed(run: ToyRun, t: ToySprite, who: Thing = null): void {
    const film = t.player;
    if (film && (t.strip?.commentIndex('UsedA') ?? -1) >= 0) {
      if (film.empty()) { film.pushGroup('UsedA'); film.pushGroup('RestingA'); }
      this.foley(run, t, Sound.putDown, -1);
      return;
    }
    this.setGrabbing(run, t, null, who);
    if (stateOf(t).speed >= THROWN) this.foley(run, t, Sound.putDown, -1);
  }

  /** Out of the game at the end of the frame. */
  setShouldIBeDeleted(run: ToyRun, t: ToySprite): void {
    t.vars.delete = true;
    run.event(t, 'delete');
    run.moveToCrib(t);
  }
}

/** The same as Toy. The faithful version's case and closets tell by it which toys can be handled: all of ours. */
export class GrabToy extends Toy {}

/** What a toy has before its own code sets anything. */
export function newToyVars(): ToyVars {
  const sprite: { vars: Vars } = { vars: {} };
  readyToMove(sprite);
  const vars = sprite.vars as unknown as ToyVars & { physical: boolean };
  vars.adj[Attr.type] = Type.toy;
  vars.physical = true;
  vars.moved = true;
  return vars;
}
