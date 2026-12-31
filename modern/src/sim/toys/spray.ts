// Spray bottles. Letting go of one sprays: its mist, a sprite of its own, comes out of it for a moment and does
// something to all pets, mice and plants that it reaches.
import { asHome, asKeeping, ownerRun, rehome } from '../keeping/homes';
import { isOn } from '@/core/fixes';
import { fixesOf } from '../context';
import { brainOf } from '@/sim/mind/events';
import { CURSOR, Match, getAdj, getIsBehind, isMouse, isPet, isToy, type Point, type Sprite, type Thing } from '@/sim/mind/sprites';
import { Attr, Event, Kind, Stuff } from '@/sim/mind/words';
import { Bowl } from './bowl';
import { classOf, type ToyClass, type ToyModule } from './describe';
import { middle, overlap } from './geometry';
import { everything, toyRunClicksDropped } from './hand';
import { ToyHost, codeOf, deleteChild, initHost } from './host';
import { moveTo } from './moving';
import { Color, type Amount, type Nature } from './nature';
import { setDrawRect } from './place';
import { Seed } from './plant';
import { Sound, diceOf, type OwnSound } from './sounds';
import { stateOf } from './state';
import { preloadStrip, wearStrip } from './strips';
import { THROWN, Toy } from './toy';
import type { Io, ToyRun, ToySprite } from './types';

/** Out of where it is into the scene, in front of everything there. */
export function bringHere(run: ToyRun, t: ToySprite): void {
  if (run.session && ownerRun(asKeeping(run.session), t) !== null) rehome(asKeeping(run.session), t, asHome(run));
  if (run.crib.includes(t)) {
    run.crib.splice(run.crib.indexOf(t), 1);
    run.remInHost(t);
  } else if (run.inArea(t)) {
    run.xstage?.fixStage(t);
    run.areaRemove(t);
    run.remInHost(t);
  }
  run.area.push(t);
  run.addInHost(t);
  run.renumber();
}

/** Of a pet behind the case hardly anything can be seen. */
export function hiddenByCase(run: ToyRun, pet: Sprite): boolean {
  const theCase = run.case?.s;
  if (!theCase || !getIsBehind(run as never, pet, theCase)) return false;
  const a = pet.rect, c = theCase.rect, covers = overlap(a, c);
  const wide = covers ? Math.min(a[2], c[2]) - Math.max(a[0], c[0]) : 0, high = covers ? Math.min(a[3], c[3]) - Math.max(a[1], c[1]) : 0;
  const seen = 50;
  return a[2] - a[0] - wide < seen && a[3] - a[1] - high < seen;
}

/** The bottle. */
class Spray extends ToyHost {
  static override GRAB_CURS = 5;
  static DONT_BRING_TO_SCREEN_SAVER = true;
  static override EOPEN = 0 as const;
  private mist: ToySprite | null = null;

  constructor(run: ToyRun, t: ToySprite) {
    super(run, t);
    Object.assign(t.vars, { hosted: [], eopen: 0 });
  }
  override initHostStuff(run: ToyRun, t: ToySprite): void {
    initHost(run, t, 0, (product, refill) => this.realFillOnce(run, t, product, refill));
    this.mist = this.newChild(run, t);
    (run.beh[this.mist.id] as unknown as Mist).bottle = t;
  }
  override runClicksDropped(run: ToyRun, t: ToySprite, dropped: string | null, resting: string | null): void {
    toyRunClicksDropped(run, this, t, dropped, resting);
    if (!this.mist) return;
    if (!(stateOf(t).speed < THROWN)) this.foley(run, t, Sound.putDown, -1);
    const { lastHolder } = stateOf(t), at = middle(t.rect), mist = this.mist;
    bringHere(run, mist);
    // (without OB-641 it may have been thrown away: then nothing comes out)
    (run.beh[mist.id] as unknown as Mist | undefined)?.comeOut(run, mist, at, lastHolder);
  }
  override setShouldIBeDeleted(run: ToyRun, t: ToySprite): void {
    if (this.mist) {
      const code = codeOf(run, this.mist) as Mist | null;
      if (code) code.bottle = null;
      deleteChild(run, this.mist);
    }
    super.setShouldIBeDeleted(run, t);
  }
}

/** What mists are that only smell. They make nothing grow, but catnip is loved more for it. */
const SCENT = 23;
const FLEA_KILLER = 26;
const LOVED_MORE = 20;
/** The mist is not quite as wide as it looks. */
const EDGE = 30;
/** It works while it shows this picture. */
const FULL = 2;
const GROWS_FASTER = 3;

interface WetMouse { readonly state: number; detachSprites(): void; readonly bio: { setVal(to: number): void }[]; poisoned: number }

/** A mouse that gets wet lets go of all it has and runs home. Not one that is there already. */
export function wetMouse(mouse: WetMouse | null | undefined): boolean {
  const IN_ITS_HOLE = 1;
  if (!mouse || mouse.state === IN_ITS_HOLE) return false;
  mouse.detachSprites();
  mouse.bio[1]!.setVal(100);
  return true;
}
/** What can be wet at all is a little so from then on. */
export function dampen({ vars: { adj } }: ToySprite): void { if (adj[Attr.wet] === 0) adj[Attr.wet] = 1; }
export function growFaster(run: ToyRun, plant: ToySprite): void {
  const code = run.beh[plant.id];
  if (code instanceof Bowl || code instanceof Seed) code.setRush(run, plant, GROWS_FASTER);
}

export class Mist extends Toy {
  static STRIP = '';
  static OFFSET: Point = [0, 0];
  /** A bowl of milk does not fill up by it. */
  static LEAVES_MILK = true;
  static nameOf(): string { return 'Mist'; }
  static preload(io: Io, _run: ToyRun, bottle: string): Promise<void> { return preloadStrip(io, bottle, this.STRIP); }
  private get kind(): typeof Mist { return this.constructor as typeof Mist; }

  bottle: ToySprite | null = null;
  /** Who sprays. */
  private who: Thing = null;

  constructor(run: ToyRun, t: ToySprite) {
    super(run, t);
    Object.assign(stateOf(t), { clipable: false, grabbable: false, physical: false, saveable: false });
  }
  override initResources(run: ToyRun, t: ToySprite): void { wearStrip(run, t, this.kind.STRIP); }

  comeOut(run: ToyRun, t: ToySprite, [x, y]: Point, who: Thing): void {
    const [dx, dy] = this.kind.OFFSET;
    t.player!.reset(false);
    t.player!.pushGroup('UsedA');
    setDrawRect(run, t, t.strip!.bounds(t.strip!.commentIndex('UsedA')));
    moveTo(t, [x + dx, y + dy]);
    this.who = who;
  }
  /** OB-641: tidying up throws away what cannot be kept, the mist in the air too. But its bottle sprays with it again: it is only over. */
  override setShouldIBeDeleted(run: ToyRun, t: ToySprite): void {
    if (this.bottle && isOn(fixesOf(run as never), 'OB-641')) this.isOver(run, t); else super.setShouldIBeDeleted(run, t);
  }
  private isOver(run: ToyRun, t: ToySprite): void {
    this.who = null;
    run.moveToCrib(t);
    run.renumber();
  }
  override update(run: ToyRun, t: ToySprite): void {
    this.alpoRunUpdate(run, t);
    if (t.player!.empty()) this.isOver(run, t);
    if (t.player!.cur === FULL) this.hit(run, t);
    run.updateFilmstripAndRect(t);
  }

  private hit(run: ToyRun, t: ToySprite): void {
    const [left, top, right, bottom] = t.rect, reaches = (s: Sprite): boolean => overlap([left, top, right - EDGE, bottom], s.rect);
    for (const s of everything(run, 0, new Match())) {
      if (isPet(s)) this.wetPet(run, t, s, reaches(s) && !hiddenByCase(run, s));
      else if (!reaches(s)) continue;
      else if (isMouse(s)) {
        const { mouseObj } = s as { mouseObj?: WetMouse };
        if (wetMouse(mouseObj) && this.bottle && getAdj(this.bottle, Attr.stuff) === FLEA_KILLER) mouseObj!.poisoned = 1;
      } else if (isToy(s)) this.wetToy(run, t, s as ToySprite);
    }
  }
  /** All pets see it. */
  private wetPet(run: ToyRun, t: ToySprite, s: Sprite, wet: boolean): void {
    const brain = brainOf(s) as unknown as Loving | null;
    brain?.pushEvent(wet ? Event.sprayed : Event.sight, this.bottle, this.who ?? CURSOR);
    if (brain && wet) this.petHit(run, t, brain);
  }
  /** More that it does to a pet. */
  protected petHit(_run: ToyRun, _t: ToySprite, _brain: Loving): void {}
  private wetToy(run: ToyRun, t: ToySprite, toy: ToySprite): void {
    const { adj } = toy.vars, stuff = adj[Attr.stuff];
    dampen(toy);
    const isBowl = adj[Attr.kind] === Kind.bowl && !(stuff === Stuff.milk && this.kind.LEAVES_MILK);
    if (!isBowl && adj[Attr.kind] !== Kind.seed) return;
    if (t.vars.adj[Attr.stuff] !== SCENT) growFaster(run, toy);
    else if (stuff === Stuff.catnip) adj[Attr.love] = Math.min(adj[Attr.love]! + LOVED_MORE, 100);
  }
}

interface Loving {
  pushEvent(event: number, about: Thing, who: Thing): void;
  getOtherPetSprites(species: number): Sprite[];
  doIKnowOfSprite(s: Sprite): boolean;
  getAffinity(s: Sprite): readonly [known: boolean, ...more: unknown[]];
  setFreshPetAffinity(s: Sprite): void;
  modifyCourtshipStage(s: Sprite, step: number): void;
}
/** Pets that are sprayed with it take a new look at each other. */
class LoveMist extends Mist {
  static override LEAVES_MILK = false;
  protected override petHit(run: ToyRun, t: ToySprite, brain: Loving): void {
    const dice = diceOf(run, t, 'love');
    for (const other of brain.getOtherPetSprites(-1)) {
      if (!dice.percent(40)) continue;
      if (!brain.doIKnowOfSprite(other)) brain.setFreshPetAffinity(other);
      if (!brain.getAffinity(other)[0]) brain.setFreshPetAffinity(other);
      if (dice.percent(35)) brain.modifyCourtshipStage(other, 1);
    }
  }
}

interface SprayDescription {
  /** What it is like besides what they all are; after that comes how wet it is, then `last`. */
  readonly bottle: Nature;
  readonly last?: Nature;
  readonly wet?: Amount;
  readonly sound: OwnSound['own'];
  readonly mist: { readonly Class?: ToyClass; readonly strip: string; readonly at: Point; readonly color: number; readonly stuff?: number; readonly more: Nature; readonly last?: Nature };
}
const spray = ({ bottle, last, wet = [10, 20], sound, mist: { Class = Mist, strip, at, color, stuff = SCENT, more, last: mistLast } }: SprayDescription): ToyModule => ({
  T: classOf(Spray, { nature: { kind: Kind.perfume, ...bottle, wet, ...last }, sounds: { putDown: { own: sound, onGround: true } } }),
  CLASSES: { 1: classOf(Class, { fields: { STRIP: strip, OFFSET: at }, nature: { kind: Kind.mist, airy: 100, color, stuff, size: [75, 85], weight: [5, 15], ...more, messy: [55, 65],
    wet: [90, 100], ...mistLast } }) },
});
const LIGHT = { size: 40, weight: 40, roughness: [28, 32] } as const satisfies Nature;
const PERFUME = { color: Color.pink, ...LIGHT, clothing: 20, bouncy: 20, messy: 20 } as const satisfies Nature;

export const SPRAYS: Record<string, ToyModule> = {
  'Water Spray Bottle': spray({ bottle: { color: Color.blue, stuff: Stuff.water, size: 50, weight: 80, roughness: [28, 32], treat: 20, hurtsFeelings: 100, chewy: 40, bouncy: 20, messy: 40 }, wet: [20, 30],
    sound: 0, mist: { strip: 'MIST_W1', at: [-53, -23], color: Color.blue, stuff: Stuff.water, more: { treat: [15, 25] } } }),
  'Flea Spray Bottle': spray({ bottle: { color: Color.white, stuff: FLEA_KILLER, ...LIGHT, medicine: 100, clothing: 20, hurtsFeelings: 40, bouncy: 20, messy: 20 },
    sound: 0, mist: { strip: 'MIST_F1', at: [-25, -25], color: Color.gray, more: { clothing: [15, 25], hurtsFeelings: [35, 45] } } }),
  'Perfume Spray Bottle': spray({ bottle: PERFUME, last: { love: 50 }, sound: [0, 1], mist: { strip: 'MIST_P1', at: [-40, -20], color: Color.pink, more: { clothing: [15, 25] }, last: { love: 50 } } }),
  'Love Potion Bottle': spray({ bottle: PERFUME, last: { love: [65, 99] }, sound: [0, 1],
    mist: { Class: LoveMist, strip: 'MIST_L1', at: [-40, -20], color: Color.pink, more: { clothing: [45, 55] }, last: { love: [65, 99] } } }),
};
