// Seeds: packets of them, and what grows out of one that lies in the earth. It grows by itself, faster when it is
// watered; full grown it can be pulled out. A carrot can be the snowman's nose.
import { isOn } from '@/core/fixes';
import { fixesOf } from '@/sim/context';
import { tdiv } from '@/sim/math/petmath';
import type { Point, Rect } from '@/sim/mind/sprites';
import { CURSOR } from '@/sim/mind/sprites';
import { Attr, Event, Kind, Stuff } from '@/sim/mind/words';
import { partsOf, type HasParts } from '@/sim/draw/region';
import { Box, CARDBOARD, comesFromBox } from './box';
import { classOf, type ToyClass, type ToyModule } from './describe';
import { clamp, contains, middle } from './geometry';
import { everything, tellAny, toyRunClicksDropped, toyRunClicksGrabbed } from './hand';
import { endFrame, registry } from './host';
import { moveTo } from './moving';
import { Color, type Nature } from './nature';
import { Sound, diceOf } from './sounds';
import { recordOf, stateOf } from './state';
import { preloadStrip, wearStrip } from './strips';
import { Toy } from './toy';
import type { Io, Oberon, Registry, ToyRun, ToySprite } from './types';

const parts = new WeakMap<object, Record<number, Rect[]>>();
/** Parts of a scene with a meaning of their own. */
export const Place = { earth: 2, nose: 11, snowman: 12 };
export function partsOfScene(run: ToyRun, which: number): Rect[] {
  if (!parts.has(run.sc)) parts.set(run.sc, partsOf(run.sc as HasParts));
  return parts.get(run.sc)![which] ?? [];
}

/** How many stages a plant has from a shoot to full grown, 0. */
const STAGES = 5;
const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];
/** Each packet has three kinds of plants, A to C; the second letter is the stage. */
const pictures = (what: string) => (kind: number, stage: number): string => what + LETTERS[kind] + LETTERS[stage];
const moves = pictures('Used'), planted = pictures('Planted');
const grows = (kind: number, stage: number): string => (stage === 0 ? pictures('Bloom') : moves)(kind, stage);
/** Its depth in the scene: behind everything that lies about. */
const PLANTED = -10000;

interface PlantState {
  /** It is a seed still. (The vase asks for this and the next.) */
  seed: boolean;
  /** It stands in the earth. */
  live: boolean;
  rooted: boolean;
}
export const plantOf = recordOf<PlantState>({ seed: () => false, live: () => false, rooted: () => false });

export class Seed extends Toy {
  static STRIP = '';
  static nameOf(): string { return 'Seed'; }
  static async preload(io: Io, _run: ToyRun, packet: string): Promise<void> { for (const end of ['', '_AWAY']) await preloadStrip(io, packet, this.STRIP + end); }

  protected kind: number;
  private stage = STAGES;
  /** What pets have left of it, in percent. */
  private left = 1;
  /** So many stages it grows fast. */
  private hurried = 0;
  /** Frames until something happens. */
  private timer: number;

  constructor(run: ToyRun, t: ToySprite) {
    super(run, t);
    comesFromBox(t);
    const dice = diceOf(run, t, 'growing');
    Object.assign(plantOf(t), { seed: true, live: false, rooted: false });
    this.kind = dice.int(3);
    this.timer = dice.range(112, 1007);
  }
  override initResources(run: ToyRun, t: ToySprite): void {
    const { STRIP } = this.constructor as typeof Seed;
    wearStrip(run, t, STRIP, `${STRIP}_AWAY`);
  }
  override initExtra(run: ToyRun, t: ToySprite, first: boolean): void {
    super.initExtra(run, t, first);
    if (!first) this.growAgain(run, t);
  }
  /** What is there when the game starts again was planted: it is all but full grown. */
  protected growAgain(run: ToyRun, t: ToySprite): void {
    this.setLive(t);
    this.become(run, t, 1);
    this.left = tdiv(STAGES * 100 - 100, STAGES);
  }

  private slowly(run: ToyRun, t: ToySprite): number { return diceOf(run, t, 'growing').range(896, 1007); }
  private untilNext(run: ToyRun, t: ToySprite): number { return this.hurried ? diceOf(run, t, 'growing').range(224, 279) : this.slowly(run, t); }
  private become(run: ToyRun, t: ToySprite, stage: number): void {
    this.stage = stage;
    this.hurried = 0;
    this.timer = this.slowly(run, t);
    t.player!.pushGroup(grows(this.kind, stage));
  }
  private setLive(t: ToySprite): void {
    Object.assign(t.vars, { sboxable: false, tboxable: false, grab_curs: 5 });
    Object.assign(stateOf(t), { holeable: true, saveable: true, clipable: false, baskable: true, caseable: true, presentable: true, grabbable: false });
    Object.assign(plantOf(t), { seed: false, live: true, rooted: true });
  }
  /** Pulled out. (The vase calls it.) */
  setDead(_run: ToyRun, t: ToySprite): void {
    Object.assign(stateOf(t), { clipable: true, saveable: false });
    Object.assign(plantOf(t), { live: false, rooted: false });
  }

  runAlways(run: ToyRun, t: ToySprite): void {
    endFrame(t);
    const plant = plantOf(t), held = stateOf(t).holder !== null;
    if (plant.seed && run.inArea(t) && !held) {
      this.timer = Math.max(this.timer - 1, 0);
      if (this.timer === 0 && partsOfScene(run, Place.earth).some((earth) => contains(earth, middle(t.rect)))) {
        this.setLive(t);
        this.become(run, t, STAGES);
        this.left = 0;
      }
    }
    if (plant.live) {
      this.timer = Math.max(this.timer - 1, 0);
      if (this.stage !== 0 && this.timer === 0) this.grow(run, t);
      stateOf(t).grabbable = this.stage === 0;
    }
    if (!held) t.z = plant.live ? PLANTED : 0;
  }
  private grow(run: ToyRun, t: ToySprite): void {
    this.stage--;
    this.left = tdiv((STAGES - this.stage) * 100, STAGES);
    this.timer = this.untilNext(run, t);
    this.hurried = Math.max(this.hurried - 1, 0);
    t.player!.pushGroup(grows(this.kind, this.stage));
  }

  override runClicksGrabbed(run: ToyRun, t: ToySprite, _group: string | null): void {
    if (!plantOf(t).seed) this.setDead(run, t);
    toyRunClicksGrabbed(run, this, t, plantOf(t).seed ? 'GrabbedA' : 'GrabbedB');
  }
  override runClicksDropped(run: ToyRun, t: ToySprite, _dropped: string | null, _resting: string | null): void {
    if (plantOf(t).seed) this.timer = this.slowly(run, t);
    toyRunClicksDropped(run, this, t, ...(plantOf(t).seed ? ['DroppedA', 'RestingA'] as const : ['DroppedB', 'RestingB'] as const));
  }
  /** OB-55: the first kind has no pictures by the names that the original has for its first two stages. */
  protected atRest(run: ToyRun, stage = this.stage): string {
    return this.kind === 0 && stage >= 4 && !isOn(fixesOf(run), 'OB-55') ? planted(3, stage) : planted(this.kind, stage);
  }
  protected looksPlaced(run: ToyRun, t: ToySprite): string { return plantOf(t).seed ? 'RestingA' : plantOf(t).live ? this.atRest(run) : 'RestingB'; }
  override remInHostExtra(run: ToyRun, t: ToySprite, _grabbed: string | null, _resting: string | null): void {
    super.remInHostExtra(run, t, plantOf(t).seed ? 'GrabbedA' : 'GrabbedB', this.looksPlaced(run, t));
  }
  override setUsed(run: ToyRun, t: ToySprite): void {
    if (plantOf(t).live && t.player!.empty()) {
      t.player!.pushGroup(moves(this.kind, this.stage));
      t.player!.pushGroup(this.atRest(run));
    } else this.foley(run, t, Sound.putDown, -1);
  }

  /** Watered: so many stages it grows faster. */
  setRush(run: ToyRun, t: ToySprite, times: number): number {
    if (plantOf(t).live && t.player!.empty()) t.player!.pushGroup(moves(this.kind, this.stage));
    this.hurried = Math.min(this.stage, times);
    this.timer = Math.min(this.timer, this.untilNext(run, t));
    return this.hurried;
  }

  // ---------------------------------------------------------------- a pet at it (the goal Eat)

  private static readonly BITE = 10;
  getEatenSize(): number { return this.left; }
  getFullyEatenSize(): number { return Seed.BITE; }
  getRooted(_run: ToyRun, t: ToySprite): boolean { return plantOf(t).live; }
  /** A bite. True: that was the last. */
  eat(run: ToyRun, t: ToySprite): boolean {
    this.left = Math.max(this.left - Seed.BITE, 0);
    this.stage = this.left ? STAGES - tdiv(this.left, tdiv(100, STAGES)) - 1 : STAGES;
    this.timer = this.untilNext(run, t);
    if (t.player!.empty()) t.player!.pushGroup(moves(this.kind, this.stage));
    return this.left === 0;
  }
  getEatOffset(angle: number): Point { return [0 - tdiv(clamp(angle, -50, 50), 4), -5]; }
}

// ---------------------------------------------------------------- the carrot

/** The ways it can stick in the snowman. */
const STUCK = LETTERS.map((way) => `UsedB${way}`);
const NOSE_Z = -50000;
const STILL = 1.5;
/** It is something else for the pets as a nose, and again when it is taken off. */
const AS_NOSE: Nature = { kind: Kind.nose, pretty: 1, food: 1, treat: 1, size: 100 }, AS_CARROT: Nature = { kind: Kind.seed, pretty: 100, food: 50, treat: 50, size: 20 };
const NOSE_AGAIN: Nature = { pretty: 1, food: 1, treat: 1, size: 100 };

/** Where the noses were when the game ended, one after the other. */
const NOSES = 'Carrot IDTotal Key';
const kept = (name: string, i: number): Record<'physical' | 'way' | 'at', string> => ({ physical: `${name} ${i}'s Physical`, way: `${name} ${i}'s Orientation`, at: `${name} ${i}'s Location` });

export class Carrot extends Seed {
  /** How it sticks in the snowman. */
  private way = -1;

  private nameOf(t: ToySprite): string { return t.vars.name || 'Carrot'; }

  override initExtra(run: ToyRun, t: ToySprite, first: boolean): void {
    this.recall(run, t);
    if (first) super.initExtra(run, t, true);
    this.kind = 0;
    if (this.way === -1) this.way = diceOf(run, t, 'nose').int(6);
    if (stateOf(t).physical && !first) this.growAgain(run, t);
  }
  /** Was there a nose where it is now? Then that is what it is. */
  private recall(run: ToyRun, t: ToySprite): void {
    const reg = registry(run), at = middle(t.rect), name = this.nameOf(t);
    if (!reg || (at[0] === 0 && at[1] === 0)) return;
    const count = reg.get(NOSES, 0);
    for (let i = 0; i < count; i++) {
      const keys = kept(name, i), [x, y] = reg.get(keys.at, [0, 0]);
      if (x !== at[0] || y !== at[1]) continue;
      Object.assign(t.vars, { sboxable: false, tboxable: false, grab_curs: 5 });
      Object.assign(stateOf(t), { baskable: false, caseable: false, holeable: false, presentable: false, saveable: true, grabbable: true, clipable: true });
      Object.assign(plantOf(t), { seed: false, live: false, rooted: false });
      stateOf(t).physical = !!reg.get(keys.physical, false);
      this.way = reg.get(keys.way, this.way);
      // OB-66: in the original the first way comes back as the fifth
      t.player!.pushGroup(STUCK[this.way || (isOn(fixesOf(run), 'OB-66') ? 0 : 4)]!);
      giveFixed(this, t, NOSE_AGAIN);
      moveTo(t, at);
      t.z = NOSE_Z;
      t.flag = true;
      if (isOn(fixesOf(run), 'OB-67')) forget(reg, name, i, count);
      return;
    }
  }

  override runClicksGrabbed(run: ToyRun, t: ToySprite, group: string | null): void {
    super.runClicksGrabbed(run, t, group);
    tellAny(run, t);
  }
  override runClicksDropped(run: ToyRun, t: ToySprite, dropped: string | null, resting: string | null): void {
    const s = stateOf(t);
    if (plantOf(t).seed) { toyRunClicksDropped(run, this, t, dropped, resting); return; }
    const at = middle(t.rect);
    const covered = everything(run).some((other) => other !== t && (other as unknown) !== CURSOR && contains(other.rect, at));
    if (covered || s.speed > STILL || !partsOfScene(run, Place.nose).some((r) => contains(r, at))) {
      Object.assign(s, { physical: true, saveable: false, caseable: true });
      t.z = 0;
      giveFixed(this, t, AS_CARROT);
      // OB-68: in the original it goes on looking held
      toyRunClicksDropped(run, this, t, isOn(fixesOf(run), 'OB-68') ? 'DroppedB' : 'GrabbedB', 'RestingB');
      return;
    }
    Object.assign(s, { physical: false, saveable: true, caseable: false });
    giveFixed(this, t, AS_NOSE);
    t.z = NOSE_Z;
    t.flag = true;
    run.event(t, 'petEvent', Event.sight);
    this.foley(run, t, Sound.used, -1);
    // on the one side of the snowman it points the one way, on the other the other
    const side = partsOfScene(run, Place.snowman).findIndex((r) => contains(r, at)), from = side < 0 || side > 5 ? null : side < 3 ? 3 : 0;
    if (from !== null && !(this.way >= from && this.way < from + 3)) this.way = diceOf(run, t, 'nose').int(3) + from;
    toyRunClicksDropped(run, this, t, STUCK[this.way], STUCK[this.way]);
  }
  protected override looksPlaced(run: ToyRun, t: ToySprite): string {
    const { seed, live } = plantOf(t);
    return seed || live || stateOf(t).physical ? super.looksPlaced(run, t) : STUCK[this.way]!;
  }

  destroy(ob: Oberon, _run: ToyRun, t: ToySprite): void {
    const { saveable, physical } = stateOf(t), { reg } = ob, name = this.nameOf(t);
    if (!(ob.shl.saves && ob.shl.fullGame) || !saveable || !ob.shl.ending || physical || plantOf(t).seed) return;
    const i = Math.max(reg.get(NOSES, 0), 0), keys = kept(name, i);
    reg.set(keys.physical, physical);
    reg.set(keys.way, this.way);
    reg.set(keys.at, middle(t.rect));
    reg.set('Carrot IDCurrent Key', 0);
    reg.set(NOSES, i + 1);
  }
}
const giveFixed = (code: Toy, t: ToySprite, nature: Nature): void => {
  for (const [name, amount] of Object.entries(nature) as [keyof typeof Attr, number][]) code.setAdj(t, Attr[name], amount);
};

/** OB-67: a nose that is back is written down again when the game ends; in the original the old ones stay for ever, and the oldest counts. */
function forget(reg: Registry, name: string, i: number, count: number): void {
  const here = kept(name, i), last = kept(name, count - 1);
  for (const what of ['physical', 'way', 'at'] as const) {
    if (i !== count - 1) reg.set(here[what], reg.get<unknown>(last[what], null));
    reg.delete(last[what]);
  }
  reg.set(NOSES, count - 1);
}

// ---------------------------------------------------------------- the packets

class Packet extends Box {
  static override ITEM_CODE = Kind.seed;
  static override ABLE = 'sboxable' as const;
  static override CASE = 15;
  static override FLOOR = 20;
}
const T = classOf(Packet, { nature: { kind: Kind.seedPacket, color: Color.brown, stuff: Stuff.seeds, size: [55, 65], weight: [55, 65], roughness: [28, 32], treat: [10, 20], chewy: [15, 25],
  bouncy: [5, 15] }, sounds: CARDBOARD });
/** `loved`: the others grow without that. */
const seeds = (STRIP: string, { loved = false, size = [10, 20] as Nature['size'], Class = Seed as ToyClass } = {}): ToyModule => ({ T, CLASSES: { 1: classOf(Class, { fields: { STRIP },
  nature: { kind: Kind.seed, color: Color.green, stuff: Stuff.seeds, size: size!, weight: [10, 20], roughness: [28, 38], treat: [25, 35], food: 1, ...(loved && { love: 5 }), bouncy: [15, 25], pretty: 100 } }) } });

export const SEEDS: Record<string, ToyModule> = {
  'Daisy Seeds': seeds('SEED_D1'), 'Rose Seeds': seeds('SEED_R1'), 'Tulip Seeds': seeds('SEED_T1'),
  'Violet Seeds': seeds('SEED_V1', { loved: true }), 'Carnation Seeds': seeds('SEED_C2', { loved: true }),
  'Carrot Seeds': seeds('SEED_C1', { size: 20, Class: Carrot }),
};
