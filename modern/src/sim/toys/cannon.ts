// The cannon of the circus and what it is loaded with: a ball of confetti, which bursts when it is fired, or shaken.
import { tellOfToy } from '../session/tips';
import { asHome } from '../keeping/homes';
import { loadOne, saved } from '../keeping/records';
import { lookOfCursor } from '@/sim/scene/cursor';
import { postPhoto } from '../scene/notices';
import type { Point, Rect } from '@/sim/mind/sprites';
import { Stuff } from '@/sim/mind/words';
import { toy, type ToyModule } from './describe';
import { contains, middle } from './geometry';
import { clickMeant, cursorIn, moveFrameRect, setGrabbing, takeClick, wasClicked } from './hand';
import { across, headingOf, lengthOf } from './heading';
import { ToyHost, codeOf, hostName, initHost, registry } from './host';
import { moveTo } from './moving';
import { Color } from './nature';
import { Sound, diceOf, playSoundIndex } from './sounds';
import { stateOf } from './state';
import { preloadStrip, wearStrip } from './strips';
import { Toy } from './toy';
import type { Io, Oberon, ToyRun, ToySprite } from './types';

// ---------------------------------------------------------------- the ball

const BURSTING = 'CONF_X1_EXPLODE';
/** The hand turns back when the way it goes and the one it went before point apart by more than this (a cosine). */
const TURNS_BACK = -0.707;
/** Pixels per frame at which shaking counts, and at which it is wild. */
const SHAKES = 3, SHAKES_WILDLY = 7;
/** It counts for so many frames. */
const LASTS = 6;
const heading = (dx: number, dy: number): number => (dx === 0 && dy === 0 ? 0 : headingOf(dx, dy));

class ConfettiBall extends Toy {
  static override GRAB_CURS = 5;
  static override HOLD_MAGIC = [154, 90];
  static preload(io: Io, _run: ToyRun, name: string): Promise<void> { return preloadStrip(io, name, BURSTING); }

  /** How it is being shaken: 0 not at all, 1 gently, 2 wildly; since when; and how often it has rattled from that. */
  private vigour = 0;
  private since = 0;
  private rattled = 0;
  private flying = false;
  private bursting = false;

  loaded(run: ToyRun, t: ToySprite): void { playSoundIndex(run, t, diceOf(run, t, 'sounds').int(2)); }
  fired(): void { this.flying = true; }

  override update(run: ToyRun, t: ToySprite): void {
    this.alpoRunUpdate(run, t);
    if (this.flying) this.burst(run, t);
    this.feelHand(run, t);
    if (t.player!.empty()) {
      if (this.bursting) this.setShouldIBeDeleted(run, t);
      else if (stateOf(t).holder !== null && this.vigour && this.since < LASTS) this.rattle(run, t);
      else this.rattled = 0;
    }
    run.updateFilmstripAndRect(t);
  }
  private burst(run: ToyRun, t: ToySprite): void {
    this.flying = false;
    this.bursting = true;
    stateOf(t).grabbable = false;
    wearStrip(run, t, BURSTING);
    playSoundIndex(run, t, diceOf(run, t, 'sounds').int(2) + 2);
    t.player!.pushGroup('ExplodeA');
  }
  /** Shaking is going to and fro. */
  private feelHand(run: ToyRun, t: ToySprite): void {
    this.since++;
    if (stateOf(t).holder === null) return;
    const [[x0, y0], [x1, y1], [x2, y2]] = run.chist as [Point, Point, Point], dx = x0 - x1, dy = y0 - y1;
    if (!(across(heading(dx, dy) - heading(x1 - x2, y1 - y2), 1) < TURNS_BACK)) return;
    const speed = lengthOf(dx, dy);
    this.vigour = speed < SHAKES ? 0 : speed < SHAKES_WILDLY ? 1 : 2;
    this.since = 0;
  }
  private rattle(run: ToyRun, t: ToySprite): void {
    if (this.rattled >= (this.vigour === 2 ? 1 : 3)) {
      setGrabbing(run, t, null);
      lookOfCursor(run).pushTransitionToNeutral(0);
      this.burst(run, t);
      return;
    }
    this.rattled++;
    t.player!.pushGroup(this.vigour === 1 ? 'ShakeA' : `Shake${'BCD'[diceOf(run, t, 'moves').int(3)]}`);
  }
  override setUsed(run: ToyRun, t: ToySprite): void {
    if (t.player!.empty()) t.player!.pushGroup('GrabbedA');
    this.foley(run, t, Sound.putDown, -1);
  }
}

// ---------------------------------------------------------------- the cannon

type Stage = 'empty' | 'loaded' | 'burning' | 'smoking';
/** Frames that it smokes. */
const SMOKES = 28;
/** What it says about itself when it is clicked on elsewhere than on its fuse. */
const HINT = { empty: 0, loaded: 1 };

class Cannon extends ToyHost {
  static override EOPEN = 3 as const;
  private stage: Stage = 'empty';
  private smoke = 0;

  constructor(run: ToyRun, t: ToySprite) {
    super(run, t);
    stateOf(t).physical = stateOf(t).grabbable = false;
    t.dropTest = (scene, thing) => this.getDropTest(scene, t, thing);
    t.moveInside = (scene, thing) => { this.load(scene, t, thing); };
  }
  override initResources(_run: ToyRun, t: ToySprite): void {
    t.player!.cur = -1;
    t.player!.pushGroup('RestingA');
    t.frame = t.player!.cur;
  }
  override initHostStuff(run: ToyRun, t: ToySprite): void { initHost(run, t, 3, () => {}); }
  loadToyz(run: ToyRun, t: ToySprite): void {
    const kept = registry(run);
    if (kept) for (const record of saved(kept, hostName(t))) this.load(run, t, loadOne(asHome(run), record));
  }
  destroy(ob: Oberon, run: ToyRun, t: ToySprite): void { this.saveHosted(ob, run, t); }

  /** Where a part of it is: some of the pictures in its strip are there only for that. */
  private part(t: ToySprite, name: string): Rect { return moveFrameRect(t, t.strip!.commentIndex(name)); }

  /** Only a ball of confetti, into its mouth, when it is empty (hand.ts, `Offer`). */
  private getDropTest(run: ToyRun, t: ToySprite, thing: ToySprite): number {
    return this.stage === 'empty' && codeOf(run, thing) instanceof ConfettiBall && contains(this.part(t, 'LoadLoc'), middle(thing.rect)) ? 2 : 0;
  }
  private load(run: ToyRun, t: ToySprite, ball: ToySprite): void {
    (codeOf(run, ball) as unknown as ConfettiBall).loaded(run, ball);
    this.stage = 'loaded';
    this.hostAdd(run, t, ball);
  }
  /** Loaded, nothing can be reached in it. (The case's picture of the scene is taken again.) */
  override addAlpoExtra(run: ToyRun, t: ToySprite): void { this.open(run, t, 0); }
  override remAlpoExtra(run: ToyRun, t: ToySprite): void { this.open(run, t, 3); }
  private open(run: ToyRun, t: ToySprite, how: 0 | 3): void {
    if (t.vars.eopen !== how) postPhoto(run);
    t.vars.eopen = how;
  }

  override click(run: ToyRun, t: ToySprite): void {
    if (!wasClicked(run, t)) return;
    if (this.stage !== 'loaded') { tellOfToy(run, t, HINT.empty); return; }
    if (!cursorIn(run, this.part(t, 'FuseLoc'))) { tellOfToy(run, t, HINT.loaded); return; }
    takeClick(run, t);
    clickMeant(run);
    t.player!.pushGroup('Fire');
    this.stage = 'burning';
  }

  override update(run: ToyRun, t: ToySprite): void {
    this.alpoRunUpdate(run, t);
    const film = t.player!, done = film.empty();
    if (this.stage === 'smoking' && --this.smoke <= 0) { this.stage = 'empty'; film.pushGroup('RestingA'); }
    else if (this.stage === 'burning' && done) {
      this.fire(run, t);
      film.pushGroup('Launch');
      this.stage = 'smoking';
      this.smoke = SMOKES;
    }
    run.updateFilmstripAndRect(t);
  }
  private fire(run: ToyRun, t: ToySprite): void {
    const [ball] = this.hosted(t) as [ToySprite], s = stateOf(ball), dice = diceOf(run, t, 'shots');
    this.hostRemove(run, t, ball);
    run.area.push(ball);
    run.addInHost(ball);
    run.renumber();
    s.speed = (dice.int(101) * 0.03 + 3) * 30;
    s.heading = (dice.int(16) + 200) * Math.PI * (1 / 180);  // up to the left
    moveTo(ball, middle(this.part(t, 'LaunchLoc')));
    const code = codeOf(run, ball) as unknown as ConfettiBall;
    code.doDefaultPhysics(run, ball, true);
    playSoundIndex(run, t, dice.int(4));
    code.fired();
  }

  drawItems(_run: ToyRun, t: ToySprite): unknown[] {
    const strip = t.strip!, whole = [strip, t.frame, t.rect[0], t.rect[1]], spark = strip.commentIndex('Spark'), at = t.frame - strip.commentIndex('Fire');
    if (this.stage !== 'burning' || at >= strip.commentCount(spark)) return [whole];
    const now = strip.bounds(t.frame), its = strip.bounds(at + spark);
    return [whole, [strip, at + spark, its[0] + t.rect[0] - now[0], its[1] + t.rect[1] - now[1]]];
  }
}

const CONFETTI = 61, CANNON = 62, COLOURFUL = 11, METAL = 13;
export const CANNONS: Record<string, ToyModule> = {
  'Confetti Ball': toy(ConfettiBall, { nature: { kind: CONFETTI, color: COLOURFUL, stuff: Stuff.plastic, size: [20, 30], weight: [40, 50], roughness: [28, 32], pretty: [30, 50], throwable: [50, 89] } }),
  'Circus Cannon': toy(Cannon, { nature: { kind: CANNON, color: Color.black, stuff: METAL, size: 100, weight: [80, 90], roughness: [80, 84] } }),
};
