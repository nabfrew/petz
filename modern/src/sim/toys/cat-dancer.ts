// The cat dancer: a stick with a pom-pom on a string, which swings about above it.
import { isOn } from '@/core/fixes';
import { fixesOf } from '@/sim/context';
import type { Openness, Point } from '@/sim/mind/sprites';
import { Event, Kind, Stuff } from '@/sim/mind/words';
import { setDirtyRect, setShownDirty } from './holding';
import { classOf, type ToyModule } from './describe';
import { around, half, middle } from './geometry';
import { justLetGo, toyRunClicksDropped, toyRunClicksGrabbed } from './hand';
import { across, down, headingOf, wayTo, wrapped } from './heading';
import { ToyHost, codeOf, deleteChild, initHost } from './host';
import { moveTo, push } from './moving';
import { Color } from './nature';
import { clipToPlaypen } from './place';
import { Sound, diceOf } from './sounds';
import { recordOf, stateOf } from './state';
import { preloadStrip, wearStrip } from './strips';
import { THROWN, Toy } from './toy';
import type { Io, ToyRun, ToySprite } from './types';

const STRIP = 'PPOM_Y1';
/** Three of its sounds. */
const sounds = (first: number): { own: readonly [number, number] } => ({ own: [first, first + 2] });

class PomPom extends Toy {
  static nameOf(): string { return 'Pom-Pom'; }
  static preload(io: Io, _run: ToyRun, dancer: string): Promise<void> { return preloadStrip(io, dancer, STRIP); }
  /** It moves: its threads wave. */
  private waves = true;

  constructor(run: ToyRun, t: ToySprite) {
    super(run, t);
    t.vars.name = 'Pom-Pom';
    stateOf(t).clipable = false;
  }
  override initResources(run: ToyRun, t: ToySprite): void { wearStrip(run, t, STRIP); }
  override setUsed(): void { this.waves = true; }
  override update(run: ToyRun, t: ToySprite): void {
    this.alpoRunUpdate(run, t);
    if (t.player!.empty() && this.waves) {
      t.player!.pushGroup('UsedA');
      if (diceOf(run, t, 'sounds').int(5) === 0) this.foley(run, t, Sound.putDown, -1);
      this.waves = false;
    }
    stateOf(t).animated = false;                           // (until the next frame)
    run.updateFilmstripAndRect(t);
  }
}

/** The string is tied to the stick there; the pom-pom swings around a place above that, and so far to the sides, up and down. */
const TIED: Point = [-1, -15], ABOVE = 90, SWING: Point = [60, 10];
/** How far the string lets it go. */
const REACH: Point = [120, 40];
/** What a frame adds to the swing while the stick or the pom-pom is moved. */
const BEAT = 0.21;
/** Of its speed is left: at the end of the string, and always; how hard it is pulled back; slower than `STILL` it stands. */
const AT_THE_END = 0.75, ALWAYS = 0.9, PULL = Math.fround(1 / 3), STILL = 0.25;
const STRING = 244;
/** What a pet or mouse is told that has to let go. */
const LET_GO = 666;

/** Pets that are offered the stick take the pom-pom: the goals look it up here (goal-filters.ts). */
const dancerOf = recordOf<{ pom: ToySprite | null }>({ pom: () => null });

class Dancer extends ToyHost {
  private readonly parts: { pom: ToySprite | null };
  /** Of the pom-pom: where it is, and where it goes. */
  private at: Point = [0, 0];
  private speed = 0;
  private heading = -Math.PI / 2;
  private beat: number;
  private stickWas: Point | null = null;

  constructor(run: ToyRun, t: ToySprite) {
    super(run, t);
    t.vars.grab_curs = 5;
    this.parts = dancerOf(t);
    this.parts.pom = null;
    this.beat = diceOf(run, t, 'nature').int(20);
  }
  private get pom(): ToySprite | null { return this.parts.pom; }
  override initHostStuff(run: ToyRun, t: ToySprite): void {
    initHost(run, t, 3, (product, refill) => this.realFillOnce(run, t, product, refill));
    const pom = this.parts.pom = this.newChild(run, t, 1);
    this.hostAdd(run, t, pom);
  }
  override setShouldIBeDeleted(run: ToyRun, t: ToySprite): void {
    if (this.pom) deleteChild(run, this.pom);
    super.setShouldIBeDeleted(run, t);
  }

  // ---------------------------------------------------------------- what happens to the stick, happens to the pom-pom

  override runClicksGrabbed(run: ToyRun, t: ToySprite, group: string | null): void {
    toyRunClicksGrabbed(run, this, t, group);
    run.event(this.pom, 'petEventFrom', Event.pickedUp, stateOf(t).holder);
  }
  override runClicksDropped(run: ToyRun, t: ToySprite, dropped: string | null, resting: string | null): void {
    toyRunClicksDropped(run, this, t, dropped, resting);
    run.event(this.pom, 'petEventFrom', stateOf(t).speed < THROWN ? Event.letGo : Event.thrown, stateOf(t).lastHolder);
  }
  override addInHostExtra(run: ToyRun, t: ToySprite, openness: Openness): void {
    Toy.prototype.addInHostExtra.call(this, run, t, openness);
    const { lastHolder } = stateOf(t);
    if (lastHolder !== null && t.vars.add_host === 'case') run.event(this.pom, 'petEventFrom', Event.putAway, lastHolder);
    if ('eopen' in t.vars) t.vars.eopen = openness === 3 ? 3 : 0;
  }
  override remInHostExtra(run: ToyRun, t: ToySprite, grabbed: string | null, resting: string | null): void {
    Toy.prototype.remInHostExtra.call(this, run, t, grabbed, resting);
    const { rem_host: from, rem_eopen: openness } = t.vars, { holder } = stateOf(t);
    if (from === 'case' && holder !== null) run.event(this.pom, 'petEventFrom', TAKEN_OUT, holder);
    if (this.pom && (from === 'case' || from === 'closet' || (openness ?? 3) !== 3)) {
      const [x, y] = middle(t.rect);
      this.at = [x, y - ABOVE];
      this.movePom(run, t, this.pom);
    }
    if ('eopen' in t.vars) t.vars.eopen = 3;
  }

  // ---------------------------------------------------------------- swinging

  override update(run: ToyRun, t: ToySprite): void {
    if (t.vars.eopen === 3) this.hostRunUpdate(run, t);
    this.alpoRunUpdate(run, t);
    if (this.pom) this.swing(run, t, this.pom);
    run.updateFilmstripAndRect(t);
  }
  private put(run: ToyRun, t: ToySprite, at: Point): void { moveTo(t, at); clipToPlaypen(run, t); }
  private movePom(run: ToyRun, t: ToySprite, pom: ToySprite): void {
    this.put(run, pom, [Math.trunc(this.at[0]), Math.trunc(this.at[1])]);
    if (pom.vars.host_toy === t) this.childSetDirty(run, t, pom);
  }

  private swing(run: ToyRun, t: ToySprite, pom: ToySprite): void {
    const held = stateOf(pom).holder !== null, stick = middle(t.rect);
    // OB-173: moving the stick is meant to set it swinging as well; the original compares the stick's place with itself
    const moved = isOn(fixesOf(run as never), 'OB-173') && this.stickWas !== null && (stick[0] !== this.stickWas[0] || stick[1] !== this.stickWas[1]);
    this.stickWas = stick;
    if (held || moved) this.beat = wrapped(this.beat + BEAT);
    let x = stick[0], y = stick[1] - ABOVE;
    const goal: Point = [across(this.beat, SWING[0]) + x, down(this.beat, SWING[1]) + y];
    if (held) {
      this.at = middle(pom.rect);
      this.speed = this.heading = 0;
    }
    if (justLetGo(pom)) ({ speed: this.speed, heading: this.heading } = stateOf(pom));
    this.at = [this.at[0] + across(this.heading, this.speed), this.at[1] + down(this.heading, this.speed)];

    // no farther than the string lets it: who pulls the pom-pom, pulls the stick along, out of the mouth of a pet too
    const dx = this.at[0] - x, dy = this.at[1] - y, way = wayTo(dx, dy), end = way.stretched(...REACH), [stepX, stepY] = way.step;
    const reach = Math.sqrt(end[1] * end[1] + end[0] * end[0]), distance = Math.sqrt(dy * dy + dx * dx);
    if (distance > reach) {
      if (held) {
        push(t, distance - reach, way.heading);
        x += stepX * (distance - reach);
        y += stepY * (distance - reach);
        this.put(run, t, [Math.trunc(x), Math.trunc(y) + ABOVE]);
        if (t.vars.hostPet) setShownDirty(run, t, true);
        this.tearAway(t);
      }
      this.speed *= AT_THE_END;
      this.at = [x + stepX * reach, y + stepY * reach];
    }

    const toX = goal[0] - this.at[0], toY = goal[1] - this.at[1], back = toX === 0 && toY === 0 ? 0 : headingOf(toX, toY);
    const pull = Math.sqrt(Math.fround(toY * toY + toX * toX)) * PULL;
    const speedX = across(back, pull) + across(this.heading, this.speed), speedY = down(back, pull) + down(this.heading, this.speed);
    this.speed = Math.sqrt(speedY * speedY + speedX * speedX) * ALWAYS;
    // (rounded so by the faithful version)
    const roundX = Math.fround(speedX), roundY = Math.fround(speedY);
    this.heading = roundX === 0 && roundY === 0 ? 0 : headingOf(roundX, roundY);
    if (this.speed < STILL) this.speed = 0;
    else {
      this.movePom(run, t, pom);
      codeOf(run, pom)!.setUsed(run, pom, null);
      setShownDirty(run, t, true);
    }
    setDirtyRect(run, t.vars.hostPet ?? t, around(t.rect, pom.rect), false);
  }
  private tearAway(t: ToySprite): void {
    const carrier = stateOf(t).carrier as unknown as { mouseObj?: Holder; pet?: { brain?: Holder | null } } | null;
    if (carrier?.mouseObj) carrier.mouseObj.detachSprites();
    else carrier?.pet?.brain?.detachSprites(-1, LET_GO);
  }

  drawItems(run: ToyRun, t: ToySprite): unknown[] {
    const pictures: unknown[] = [[t.strip, t.frame, t.rect[0], t.rect[1]]];
    if (!this.pom) return pictures;
    const [left, top, right, bottom] = t.rect, tied: Point = [half(left, right) + TIED[0], half(top, bottom) + TIED[1]], pom: Point = [Math.trunc(this.at[0]), Math.trunc(this.at[1])];
    if (tied[1] === pom[1]) tied[1]++;
    // (the lower end first)
    return [...pictures, tied[1] >= pom[1] ? ['curve', tied, pom, STRING] : ['curve', pom, tied, STRING], ...this.drawStacked(run, this.pom)];
  }
}
interface Holder { detachSprites(which?: number, why?: number): void }
const TAKEN_OUT = 0;

export const CAT_DANCERS: Record<string, ToyModule> = {
  'Yellow Cat Dancer': {
    T: classOf(Dancer, {
      nature: { kind: Kind.teaser, color: Color.yellow, stuff: Stuff.plastic, size: [55, 65], weight: [45, 55], roughness: [27, 31], chewy: [35, 45], bouncy: [15, 25], rolls: [90, 100] },
      sounds: { putDown: { ...sounds(3), onGround: true } },
    }),
    CLASSES: { 1: classOf(PomPom, {
      nature: { kind: Kind.quirk, airy: 100, color: Color.blue, stuff: Stuff.cloth, size: [5, 15], weight: [5, 15], roughness: [29, 33], chewy: [35, 45], soft: [55, 65], bouncy: [75, 85], rolls: [90, 100] },
      sounds: { putDown: sounds(0) },
    }) },
  },
};
