// Carpets: rolled up they are carried; let go of they unroll, where there is room, and a click rolls them up again.
// The genie can make them float.
import { withCursor } from '@/sim/scene/cursor';
import { CURSOR, isToy, type Openness, type Rect, type Thing } from '@/sim/mind/sprites';
import { setDirty } from '../stage/dirty';
import { toy, type ToyModule } from './describe';
import { overlap } from './geometry';
import { everything, moveFrameRect, runClicks, wasClicked } from './hand';
import { hostName, registry } from './host';
import { Color } from './nature';
import { surfaceAt } from './place';
import { stateOf } from './state';
import { Toy } from './toy';
import type { Oberon, ToyRun, ToySprite } from './types';

const LIES_FLAT = -50000;
/** No ground at all (SURFACE_TABLE): a carpet does not unroll over it. */
const NO_GROUND = [13, 14];
/** What is kept of it between two games. */
const WAS = { rolled: 1, unrolled: 2 };

class Carpet extends Toy {
  static override HOLD_MAGIC = [151, 93];
  private state: 'rolled' | 'dropped' | 'unrolled' | 'rolling' | 'floats' = 'rolled';

  override initExtra(run: ToyRun, t: ToySprite, first: boolean): void {
    if (registry(run)?.get(keptAs(t), 0) === WAS.unrolled) { layFlat(t); this.state = 'unrolled'; }
    super.initExtra(run, t, first);
  }
  destroy(ob: Oberon, _run: ToyRun, t: ToySprite): void {
    if (!(ob.shl.saves && ob.shl.fullGame)) return;
    if (ob.shl.ending) ob.reg.set(keptAs(t), this.state === 'rolled' ? WAS.rolled : WAS.unrolled);
    else ob.reg.delete(keptAs(t));
  }
  freed(ob: Oberon, run: ToyRun, t: ToySprite): void { this.destroy(ob, run, t); }

  override addInHostExtra(run: ToyRun, t: ToySprite, openness: Openness): void {
    if (t.vars.add_host === 'case') { stateOf(t).grabbable = true; this.state = 'rolled'; }
    super.addInHostExtra(run, t, openness);
  }
  override remInHostExtra(run: ToyRun, t: ToySprite, grabbed: string | null, resting: string | null): void {
    super.remInHostExtra(run, t, grabbed, this.state === 'unrolled' ? 'RestingB' : resting);
  }

  override click(run: ToyRun, t: ToySprite): void {
    if (this.state !== 'unrolled') runClicks(run, this, t);
    else if (wasClicked(run, t)) { t.player!.pushGroup('Roll'); this.state = 'rolling'; }
  }
  override runClicksDropped(_run: ToyRun, t: ToySprite): void {
    t.player!.pushGroup('DroppedA');
    this.state = 'dropped';
    stateOf(t).grabbable = false;
  }

  override update(run: ToyRun, t: ToySprite): void {
    this.alpoRunUpdate(run, t);
    if (t.player!.empty()) {
      if (this.state === 'dropped') this.unroll(run, t);
      else if (this.state === 'rolling') {
        stateOf(t).grabbable = true;
        t.z = 0;
        t.flag = true;
        setDirty(t, true);
        this.state = 'rolled';
      } else if (this.state === 'floats') { t.player!.pushGroup('Float'); this.state = 'unrolled'; }
    }
    run.updateFilmstripAndRect(t);
  }

  private unroll(run: ToyRun, t: ToySprite): void {
    const strip = t.strip!, group = strip.commentIndex('Unroll'), unrolled = moveFrameRect(t, group + strip.commentCount(group) - 1);
    const [left, top, right] = unrolled;
    if ([left, right].some((x) => NO_GROUND.includes(surfaceAt(run, x, top)))) {
      t.player!.pushGroup('RestingA');
      this.state = 'rolled';
      stateOf(t).grabbable = true;
      return;
    }
    t.player!.pushGroup('Unroll');
    this.state = 'unrolled';
    pushAside(run, t, unrolled);
    layFlat(t);
  }

  /** The genie's wish. Not while anything is on it, not even the hand. */
  doFloatCarpet(run: ToyRun, t: ToySprite): boolean {
    if (this.state !== 'unrolled') return false;
    const all: Thing[] = everything(run);
    withCursor(run, all);
    const rectOf = (thing: Thing): Rect => (thing === CURSOR ? run.cursorRect! : (thing as ToySprite).rect);
    if (all.some((thing) => thing !== t && overlap(rectOf(thing), t.rect))) return false;
    this.state = 'floats';
    return true;
  }
}

const keptAs = (t: ToySprite): string => `${hostName(t)}'s rolled`;
function layFlat(t: ToySprite): void { t.z = LIES_FLAT; t.flag = true; }
/** Whatever lies where it unrolls is touched. */
function pushAside(run: ToyRun, t: ToySprite, place: Rect): void {
  const under = everything(run).filter((s) => s !== t && isToy(s) && overlap(s.rect, place)) as ToySprite[];
  for (const s of under) run.beh[s.id]?.setUsed(run, s, null);
}

const CARPET = 68;
/** (Both are blue, as the original has it.) */
const carpet = (): ToyModule => toy(Carpet, { nature: { kind: CARPET, color: Color.blue, cuddly: 50, size: 100, weight: [50, 60], roughness: [90, 94] } });
export const CARPETS: Record<string, ToyModule> = { 'Blue Carpet': carpet(), 'Green Carpet': carpet() };
