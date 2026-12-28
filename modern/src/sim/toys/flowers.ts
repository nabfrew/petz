// A tub of flowers. Pets eat them and they grow again; in the open they call butterflies, which fly about, sit down
// on things, pets and the hand, and leave after a while.
import { speedOfCursor, withCursor } from '@/sim/scene/cursor';
import { isOn } from '@/core/fixes';
import { fixesOf } from '@/sim/context';
import { tdiv } from '@/sim/math/petmath';
import type { HandledPet } from '@/sim/mind/brain';
import { GoalToken } from '@/sim/mind/goal-tokens';
import { AdjMatch, CURSOR, F_CLEAR, M_ALL, PetzMatch, T_EQ, ToyzMatch, getAdj, getSpeed, isPet, isToy, type Point, type Sprite } from '@/sim/mind/sprites';
import { Attr, Kind, Stuff } from '@/sim/mind/words';
import { Bowl, GRABBED, bowlOf } from './bowl';
import { intoPlant } from './catnip';
import { classOf, type ToyModule } from './describe';
import { middle, overlap } from './geometry';
import { everything, hostEopen3 } from './hand';
import { headingOf, wrapped } from './heading';
import { holdPoint, holderPet } from './hold-point';
import { endFrame } from './host';
import { glide } from './moving';
import { Color, giveNature } from './nature';
import { OPEN_SKY } from './place';
import { Sound, diceOf, playFoleySound } from './sounds';
import { stateOf } from './state';
import { preloadStrip, wearStrip } from './strips';
import { Toy } from './toy';
import type { Io, ToyRun, ToySprite } from './types';

type Target = Sprite | typeof CURSOR;
const FLOWERS = 'Flowers', BUTTERFLY = 3;
/** Two kinds of butterfly. */
const STRIPS = ['BFLY_O1', 'BFLY_Y1'], COLORS = [Color.orange, Color.yellow];
const FLYING = ['FlyA', 'FlyB'], SITTING = ['RestingA', 'RestingB'];
/** In front of everything. */
const HIGH_UP = 20_000;
/** It sits down when it is as near as this (in pixels, squared). */
const NEAR = 225;
/** Faster and faster to where it wants to sit down. */
const EAGER = 0.1, MOST_EAGER = 4;

/** What makes a butterfly's way look like one: it changes a little all the time, and so does the wind they all fly in. */
interface Drift { speed: number; heading: number }
const slower = (speed: number): number => Math.max(Math.min(speed, 3), 0.5);
interface Wind extends Drift { blown: number }
function windOf(run: ToyRun): Wind {
  const shared = run.statics as Record<string, Wind>;
  return shared[FLOWERS] ??= { speed: 0, heading: 0, blown: 0 };
}

/** Scenes let one of these fly too. */
class Butterfly extends Toy {
  /** For the pets: they can watch it, not have it. */
  readonly nonGrabbableFlying = true;
  static nameOf(): string { return 'Butterfly'; }
  static async preload(io: Io, _run: ToyRun, tub: string): Promise<void> { for (const strip of STRIPS) await preloadStrip(io, tub, strip); }

  private readonly drift: Drift = { speed: 0, heading: 0 };
  private readonly look: number;
  /** Frames until it leaves; until it looks for something else to do. */
  private stays: number;
  private patience: number;
  /** What it is after, and where that was held in the last frame. */
  private target: Target | null = null;
  private targetWas: Point = [0, 0];
  private eagerness = 0;
  private sits = false;
  private pose = 0;

  constructor(run: ToyRun, t: ToySprite) {
    super(run, t);
    Object.assign(stateOf(t), { clipable: false, grabbable: false, physical: false });
    stateOf(t).saveable = false;         // (nothing of it is saved)
    const dice = diceOf(run, t, 'nature');
    this.look = dice.int(STRIPS.length);
    this.stays = dice.int(840) + 1680;
    this.patience = dice.int(210) + 210;
  }
  override initResources(run: ToyRun, t: ToySprite): void {
    wearStrip(run, t, STRIPS[this.look]!);
    this.flap(run, t);
  }
  override initExtra(run: ToyRun, t: ToySprite, first: boolean): void {
    t.z = HIGH_UP;
    t.flag = true;
    if (first) giveNature(run, this, t, { kind: BUTTERFLY, color: COLORS[this.look]!, stuff: Stuff.cloth, size: [10, 20], weight: [10, 20], roughness: 0, pretty: 100, flies: 10 });
    for (const pet of everything(run, 0, new PetzMatch())) {
      const brain = (pet as unknown as { pet: { brain?: (HandledPet & { learnAboutSprite(thing: Sprite): void }) | null } }).pet.brain;
      if (!brain) continue;
      // OB-580: the pets are to learn of the butterfly. In the original each of them learns of itself, and what is
      // meant as joy about the butterfly is joy about nothing.
      const news = isOn(fixesOf(run as never), 'OB-580') ? t : pet;
      brain.learnAboutSprite(news);
      brain.reinforceAssociation(new GoalToken(-1, 0, news as never), true, false);
    }
  }
  setTarget(_t: ToySprite, target: Target): void { this.target = target; }
  /** (So that no other sits down on it.) */
  getSpeed(): number { return 1; }
  override setUsed(): void {}
  override foley(run: ToyRun, t: ToySprite, kind: number, stuff: number): void {
    if (kind !== Sound.pickedUp && kind !== Sound.putDown && kind !== Sound.hits) playFoleySound(run, t, kind, stuff);
  }
  override setShouldIBeDeleted(run: ToyRun, t: ToySprite): void {
    this.target = null;
    super.setShouldIBeDeleted(run, t);
  }

  // ---------------------------------------------------------------- every frame

  override update(run: ToyRun, t: ToySprite): void {
    this.alpoRunUpdate(run, t);
    const pet = holderPet(run, t);
    if (pet) {                                             // no pet can keep it
      run.event(pet, 'detachSprites', -1, 666);
      run.event(pet, 'handleSpriteDestroyed', t.id);
    }
    this.blow(run, t);
    if (this.stays) {
      this.stays--;
      if (this.target !== null) this.follow(run, t, this.target);
      else if (this.patience) { this.patience--; this.wander(run, t); } else this.choose(run, t);
    } else {
      this.target = null;
      if (this.sits) this.takeOff(run, t);
      if (overlap(run.playpen, t.rect)) this.wander(run, t); else this.setShouldIBeDeleted(run, t);
    }
    for (const toy of everything(run, F_CLEAR, new ToyzMatch())) if (getAdj(toy, Attr.kind) === Kind.mist && overlap(t.rect, toy.rect)) this.takeOff(run, t);
    if (t.player!.empty()) { if (this.sits) t.player!.pushGroup(SITTING[this.pose]!); else this.flap(run, t); }
    run.updateFilmstripAndRect(t);
  }
  private flap(run: ToyRun, t: ToySprite): void { t.player!.pushGroup(FLYING[diceOf(run, t, 'flight').int(2)]!); }
  /** Once in every frame, whoever is first. */
  private blow(run: ToyRun, t: ToySprite): void {
    const wind = windOf(run);
    if (run.tick === wind.blown) return;
    this.change(run, t, wind, 0.1);
    wind.blown = run.tick;
  }
  private change(run: ToyRun, t: ToySprite, way: Drift, by: number): void {
    const dice = diceOf(run, t, 'flight');
    const speed = way.speed + (dice.int(2) ? by : -by), heading = way.heading + (dice.int(2) ? by : -by);
    way.speed = slower(speed);
    way.heading = wrapped(heading);
  }
  private wander(run: ToyRun, t: ToySprite): void {
    this.change(run, t, this.drift, 0.2);
    glide(t, this.drift.speed, this.drift.heading);
    const wind = windOf(run);
    glide(t, wind.speed, wind.heading);
  }
  private takeOff(run: ToyRun, t: ToySprite): void {
    t.z = HIGH_UP;
    this.patience = diceOf(run, t, 'flight').int(70) + 70;
    this.eagerness = 0;
    this.sits = false;
    t.player!.reset(false);
    this.flap(run, t);
  }

  /** Flies to it and sits down on it for a while, unless it moves. */
  private follow(run: ToyRun, t: ToySprite, target: Target): void {
    const [heldX, heldY] = holdPoint(run, target), [left, top, right, bottom] = target === CURSOR ? run.cursorRect! : target.rect;
    const x = left + tdiv(right - left, 2), y = top + tdiv(bottom - top, 4), dice = diceOf(run, t, 'flight');
    const away = (): Point => { const [atX, atY] = middle(t.rect); return [x - atX, y - atY]; };
    const still = this.targetWas[0] === heldX && this.targetWas[1] === heldY;
    if (this.sits) {
      if (this.patience) this.patience--; else this.target = null;
      if (!still || this.target === null) this.takeOff(run, t);
    } else if (this.patience) {
      this.patience--;
      const [dx, dy] = away();
      if (still && dx * dx + dy * dy <= NEAR) {
        t.z = 0;
        this.patience = dice.int(140) + 140;
        this.sits = true;
        this.pose = dice.int(2);
      } else {
        this.wander(run, t);
        if (this.eagerness < MOST_EAGER) this.eagerness += EAGER;
        const [toX, toY] = away();
        glide(t, this.eagerness, toX === 0 && toY === 0 ? 0 : headingOf(toX, toY));
      }
    } else {
      this.patience = dice.int(70) + 70;
      this.target = null;
      this.eagerness = 0;
    }
    this.targetWas = [heldX, heldY];
  }
  /** Something that stands still, flowers rather than other things. */
  private choose(run: ToyRun, t: ToySprite): void {
    const all: Target[] = everything(run), dice = diceOf(run, t, 'flight'), choice: Target[] = [];
    withCursor(run, all);
    for (const thing of all) {
      if (thing === t || (thing === CURSOR ? speedOfCursor(run) : getSpeed(run as never, thing)) !== 0) continue;
      if (thing !== CURSOR && !isPet(thing) && !isToy(thing)) continue;
      const kind = thing === CURSOR ? -1 : getAdj(thing, Attr.kind), stuff = thing === CURSOR ? -1 : getAdj(thing, Attr.stuff);
      const flowers = (kind === Kind.bowl || kind === Kind.seed) && (stuff === Stuff.catnip || stuff === Stuff.wood);
      choice.push(...Array<Target>(flowers ? 3 : 1).fill(thing));
    }
    this.patience = choice.length ? dice.int(350) + 350 : dice.int(70) + 70;
    if (choice.length) this.target = choice[dice.int(choice.length)]!;
  }
}

/** On a shelf, and as they grow: how they look by how much is left of them. */
const AWAY = ['AwayB', 'AwayC', 'AwayA', 'AwayD', 'AwayE', 'AwayF'];
const GROWS = ['GrowA', 'GrowB', 'UsedC', 'UsedD', 'UsedE', 'UsedF'];
/** In full bloom, which calls butterflies: these levels. As many as this fly at most. */
const BLOOMS = 2, BUTTERFLIES = 5;

class Flowers extends Bowl {
  private untilVisit: number;
  constructor(run: ToyRun, private readonly tub: ToySprite) {
    super(run, tub);
    const dice = diceOf(run, tub, 'growing');
    Object.assign(bowlOf(tub), { capacity: 5, level: 2, left: 60, grows: true, bite: 10, timer: dice.int(896) + 224 });
    this.untilVisit = dice.int(70) + 70;
  }

  override runAlways(run: ToyRun, t: ToySprite): void {
    endFrame(t);
    if (stateOf(t).holder !== null) return;
    const b = bowlOf(t), dice = diceOf(run, t, 'growing');
    b.timer = Math.max(b.timer - 1, 0);
    if (!b.level || b.timer > 0) return;
    b.level--;
    b.left = tdiv((b.capacity - b.level) * 100, b.capacity);
    b.timer = b.hurried ? dice.int(56) + 112 : dice.int(224) + 896;
    b.hurried = Math.max(b.hurried - 1, 0);
    if (t.vars.in_case) return;
    if (hostEopen3(run, t)) t.player!.pushGroup(GROWS[b.level]!);
    t.xsDirty = t.xsWhole = true;
  }
  override update(run: ToyRun, t: ToySprite): void {
    this.alpoRunUpdate(run, t);
    const { holder, carrier } = stateOf(t), { level } = bowlOf(t);
    if (holder !== null && (holder === CURSOR || carrier !== null)) {
      if (t.player!.empty()) t.player!.pushGroup(GRABBED[level]!);
    } else if (level < BLOOMS) {
      if (this.untilVisit) this.untilVisit--;
      else {
        this.untilVisit = diceOf(run, t, 'growing').int(840) + 420;
        const matcher = new AdjMatch(M_ALL, [[Attr.kind, T_EQ, BUTTERFLY]]);
        if (isOutdoors(run) && run.area.filter((thing) => matcher.screenAlpo(thing) !== null).length < BUTTERFLIES) this.callButterfly(run, t);
      }
    }
    run.updateFilmstripAndRect(t);
  }
  /** One comes from beyond an edge of the picture. */
  private callButterfly(run: ToyRun, t: ToySprite): void {
    const guest = run.dllNew(FLOWERS, 1), dice = diceOf(run, t, 'growing'), [, , right, bottom] = run.playpen;
    run.initToy(guest, true);
    const besides = dice.int(2) === 1, edge = (far: number): number => (dice.int(2) ? far + 10 : -10);
    const x = besides ? edge(right) : dice.int(right), y = besides ? dice.int(bottom) : edge(bottom);
    (run.beh[guest.id] as unknown as Butterfly).setTarget(guest, t);
    run.placeToy(guest, x, y);
    run.numberSprites();
  }

  override foley(run: ToyRun, t: ToySprite, kind: number, stuff: number): void { playFoleySound(run, t, kind, stuff); }
  override getEatOffset(angle: number): Point { return intoPlant(angle, this.tub); }
  awayIndex(_run: ToyRun, t: ToySprite): number { return t.away!.commentIndex(AWAY[bowlOf(t).level]!); }
}
const isOutdoors = (run: ToyRun): boolean => OPEN_SKY.has(run.name) || run.name === 'Editor' || !!(run.user && !(run.user as { indoor?: unknown }).indoor);

export const FLOWER_TUBS: Record<string, ToyModule> = {
  [FLOWERS]: {
    T: classOf(Flowers, { nature: { kind: Kind.bowl, color: Color.green, stuff: Stuff.wood, size: [75, 85], weight: [55, 65], roughness: [30, 34], food: 0, pretty: 100 } }),
    CLASSES: { 1: Butterfly },
  },
};
