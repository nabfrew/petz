// A bag of coal. Lumps of it stay in the snowman, as eyes and buttons.
import { isOn } from '@/core/fixes';
import { fixesOf } from '@/sim/context';
import { CURSOR, type Rect } from '@/sim/mind/sprites';
import { Event, Stuff } from '@/sim/mind/words';
import { Box, comesFromBox } from './box';
import { classOf, type ToyModule } from './describe';
import { middle } from './geometry';
import { ON_THE_WALL, everything, toyRunClicksDropped, toyRunClicksGrabbed } from './hand';
import { registry } from './host';
import { Color, giveNature } from './nature';
import { Place, partsOfScene } from './plant';
import { Sound, diceOf } from './sounds';
import { stateOf } from './state';
import { preloadStrip, wearStrip } from './strips';
import { Toy } from './toy';
import type { Io, Oberon, ToyRun, ToySprite } from './types';

/** Three sizes, the smallest first. */
const sizes = (what: string): readonly string[] => ['A', 'B', 'C'].map((size) => what + size);
const GRABBED = sizes('Grabbed'), DROPPED = sizes('Dropped'), RESTING = sizes('Resting');
const STILL = 1.5;
const LUMP = 46, BAG = 45, COAL = 24;

/** The lumps in the snowman when the game ended, one after the other, and which is the next to be read. */
const TOTAL = 'Coal IDTotal Key', NEXT = 'Coal IDCurrent Key';
const kept = (i: number): { physical: string; size: string } => ({ physical: `Coal ${i}'s Physical`, size: `Coal ${i}'s Size` });

const within = (r: Rect, area: Rect): boolean => area[0] <= r[0] && r[2] <= area[2] && area[1] <= r[1] && r[3] <= area[3] && r[0] <= area[2] && r[1] <= area[3] && r[2] >= area[0] && r[3] >= area[1];

class Lump extends Toy {
  static STRIP = 'COAL_X1';
  static nameOf(): string { return 'Coal'; }
  static preload(io: Io, _run: ToyRun, bag: string): Promise<void> { return preloadStrip(io, bag, Lump.STRIP); }
  private size = 0;

  constructor(run: ToyRun, t: ToySprite) {
    super(run, t);
    comesFromBox(t);
    t.vars.name = 'Coal';
  }
  override initResources(run: ToyRun, t: ToySprite): void {
    this.size = diceOf(run, t, 'nature').int(3);
    wearStrip(run, t, Lump.STRIP);
  }
  override initExtra(run: ToyRun, t: ToySprite, first: boolean): void {
    const [x, y] = middle(t.rect);
    if (x !== 0 || y !== 0) this.recall(run, t);
    if (first) giveNature(run, this, t, { kind: LUMP, color: Color.black, stuff: COAL, size: [this.size * 10, this.size * 10 + 5], weight: [5, 15], roughness: [28, 32], food: 10, bouncy: [10, 15] });
  }
  /** It is there when the game starts: it was in the snowman. */
  private recall(run: ToyRun, t: ToySprite): void {
    const reg = registry(run);
    if (reg) {
      const i = reg.get(NEXT, 0), total = reg.get(TOTAL, 0), keys = kept(i);
      stateOf(t).physical = !!reg.get(keys.physical, stateOf(t).physical);
      this.size = reg.get(keys.size, this.size);
      reg.set(NEXT, i + 1);
      reg.set(TOTAL, i === total - 1 ? -1 : total);
    }
    this.stick(t);
  }
  private stick(t: ToySprite): void {
    stateOf(t).saveable = true;
    t.z = ON_THE_WALL;
    t.flag = true;
  }

  /** OB-170: in the original a pet that takes a big one out of the bag has the smallest between its teeth. */
  override remInHostExtra(run: ToyRun, t: ToySprite, grabbed: string | null, _resting: string | null): void {
    super.remInHostExtra(run, t, grabbed ?? (isOn(fixesOf(run as never), 'OB-170') ? GRABBED[this.size]! : null), RESTING[this.size]!);
  }
  override runClicksGrabbed(run: ToyRun, t: ToySprite): void { toyRunClicksGrabbed(run, this, t, GRABBED[this.size]); }
  override runClicksDropped(run: ToyRun, t: ToySprite): void {
    const covered = everything(run).some((other) => other !== t && (other as unknown) !== CURSOR && within(t.rect, other.rect)), resting = RESTING[this.size];
    const falls = covered || stateOf(t).speed > STILL || !partsOfScene(run, Place.nose).some((part) => within(t.rect, part));
    stateOf(t).physical = falls;
    if (falls) {
      stateOf(t).saveable = false;
      t.z = 0;
      toyRunClicksDropped(run, this, t, DROPPED[this.size], resting);
      return;
    }
    this.stick(t);
    run.event(t, 'petEvent', Event.sight);
    this.foley(run, t, Sound.used, -1);
    toyRunClicksDropped(run, this, t, resting, resting);
  }

  destroy(ob: Oberon, _run: ToyRun, t: ToySprite): void {
    if (!(ob.shl.saves && ob.shl.fullGame) || !stateOf(t).saveable) return;
    const i = Math.max(ob.reg.get(TOTAL, -1), 0), keys = kept(i);
    if (ob.shl.ending && !stateOf(t).physical) {
      ob.reg.set(keys.physical, false);
      ob.reg.set(keys.size, this.size);
      ob.reg.set(NEXT, 0);
      ob.reg.set(TOTAL, i + 1);
    } else for (const key of Object.values(keys)) ob.reg.delete(key);
  }
  freed(ob: Oberon, run: ToyRun, t: ToySprite): void { this.destroy(ob, run, t); }
}

export const COAL_BAGS: Record<string, ToyModule> = {
  'Coal Bag': {
    T: classOf(Box, { fields: { ITEM_CODE: LUMP }, nature: { kind: BAG, color: Color.brown, stuff: Stuff.cloth, size: [55, 65], weight: [55, 65], roughness: [28, 32], chewy: [15, 25], bouncy: [5, 15] } }),
    CLASSES: { 1: Lump },
  },
};
