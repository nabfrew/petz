// Toys that have other toys in them: treat boxes, seed packets, the paint can, a basket, the plush pets' stage.
//
// What is in a toy is part of no scene of its own: the toy runs it, draws it, saves it, and hands it on when it is
// taken out. The scene, the case and the dirt a dog digs up call these methods, hence their names.
import { initFillOnce, loadOne, saveToyz, saved } from '../keeping/records';
import { asHome, asKeeping, behOf, ownerRun, rehome } from '../keeping/homes';
import { setShownDirty } from './holding';
import { picturesOf, type Drawable } from '../stage/parts';
import type { SceneState } from '../stage/scene-file';
import { isPet, type Openness, type Sprite } from '@/sim/mind/sprites';
import { runClicks } from './hand';
import { endFrame } from './moving';
import { fixSessionId } from './number';
import { GrabToy } from './toy';
import type { Oberon, Registry, ToyCode, ToyRun, ToySprite } from './types';

export { endFrame };

/** What it is saved under: "Bone Treat Box 512". */
export const hostName = (t: ToySprite): string => `${t.vars.name || t.toy} ${t.sid ?? 0}`;
export const registry = (run: ToyRun): Registry | null => run.session?.reg ?? null;

/** Which of the games, Catz or Dogz, decides what something is filled with; both together: 2. */
type Fill = (product: number, refill: boolean) => void;

/** Makes a new toy something that others can be in. `fill` puts in what is there from the start: once in a game's life, or anew for the other game. */
export function initHost(run: ToyRun, t: ToySprite, openness: Openness, fill: Fill): void {
  fixSessionId(run, t);
  Object.assign(t.vars, { hosted: [], eopen: openness, slotted: false });
  const kept = registry(run);
  if (kept) initFillOnce(kept, run.shl as never, hostName(t), fill);
  else fill(run.st.product ?? 2, false);
}

/** Deletes something out of a toy, wherever it is run now. */
export function deleteChild(run: ToyRun, child: ToySprite): void {
  if (run.session && ownerRun(asKeeping(run.session), child) !== null) rehome(asKeeping(run.session), child, asHome(run));
  run.beh[child.id]?.setShouldIBeDeleted(run, child);
}

/** The code of something that is in a toy: maybe another scene's than the toy's own. */
export const codeOf = (run: ToyRun, child: Sprite): ToyCode | null => behOf(asHome(run), child);
const isThere = (child: Sprite | null): child is ToySprite => child !== null;

/** (Not a method: the hole a dog digs borrows some of those below without being a ToyHost.) */
const openness = (code: object, t: ToySprite): Openness => t.vars.eopen ?? (code.constructor as typeof ToyHost).EOPEN;

export class ToyHost extends GrabToy {
  /** How open it is unless its sprite says otherwise. */
  static EOPEN: Openness = 1;

  hosted(t: ToySprite): (ToySprite | null)[] { return (t.vars.hosted ??= []) as (ToySprite | null)[]; }
  /** Fills it when it is new. */
  realFillOnce(_run: ToyRun, _t: ToySprite, _product: number, _refill: boolean): void {}

  // ---------------------------------------------------------------- every frame

  /** What is in it comes first: the hand takes that, and not the box. */
  override click(run: ToyRun, t: ToySprite): void {
    this.hostRunClicks(run, t);
    runClicks(run, this, t);
  }
  hostRunClicks(run: ToyRun, t: ToySprite): void {
    if (openness(this, t) < 1) return;
    for (const child of [...this.hosted(t)].reverse()) {
      if (!isThere(child)) continue;
      codeOf(run, child)?.click?.(run, child);
      if (openness(this, t) === 1) break;                  // only the topmost can be reached
    }
  }

  /** For toys whose contents move by themselves while they are in it. */
  hostRunUpdate(run: ToyRun, t: ToySprite): void {
    for (const child of [...this.hosted(t)].reverse()) if (isThere(child) && this.hosted(t).includes(child)) codeOf(run, child)?.update(run, child);
  }

  runAlways(run: ToyRun, t: ToySprite): void {
    for (const child of [...this.hosted(t)].reverse()) {
      if (!isThere(child)) continue;
      const code = isPet(child) ? null : codeOf(run, child);
      if (isPet(child)) run.runAlwaysOne(child);
      else if (code?.runAlways) code.runAlways(run, child);
      else endFrame(child);
    }
    endFrame(t);
  }

  // ---------------------------------------------------------------- putting in and taking out

  /** The toy looks different now, and so may what it is in itself. */
  alpoExtraDirty(run: ToyRun, t: ToySprite): void {
    if (t.vars.in_case) run.session?.case?.fixRects(true);
    const outer = t.vars.host_toy;
    if (outer) codeOf(run, outer)?.fixRects(run, outer, true);
    setShownDirty(run, t, true);
  }
  addAlpoExtra(run: ToyRun, t: ToySprite, _child: ToySprite): void { this.alpoExtraDirty(run, t); }
  remAlpoExtra(run: ToyRun, t: ToySprite, _child: ToySprite): void { this.alpoExtraDirty(run, t); }
  childSetDirty(run: ToyRun, _t: ToySprite, child: ToySprite, all = true): void { setShownDirty(run, child, all); }

  hostAdd(run: ToyRun, t: ToySprite, child: ToySprite): void {
    if (run.crib.includes(child)) {
      run.crib.splice(run.crib.indexOf(child), 1);
      run.remInHost(child);
    } else if (run.inArea(child)) {
      run.xstage?.fixStage(child);
      run.areaRemove(child);
      run.remInHost(child);
    }
    this.hosted(t).push(child);
    child.vars.host_toy = t;
    this.addAlpoExtra(run, t, child);
    codeOf(run, child)?.addInHostExtra?.(run, child, openness(this, t));
    run.renumber();
  }

  /** `to`: the scene it goes to, where that is not the toy's own. */
  hostRemove(run: ToyRun, t: ToySprite, child: ToySprite, to: ToyRun | null = null): void {
    const inside = this.hosted(t), at = inside.indexOf(child);
    if (at >= 0) inside.splice(at, 1);
    delete child.vars.host_toy;
    this.remAlpoExtra(run, t, child);
    if (to !== null && to !== run) { rehome(asKeeping(run.session!), child, asHome(to)); run = to; }
    const code = codeOf(run, child);
    if (!code?.remInHostExtra) return;
    child.vars.rem_eopen = openness(this, t);
    code.remInHostExtra(run, child, null, null);
    delete child.vars.rem_eopen;
  }

  /** Makes one of the things that come with this toy (`index`: which of its classes). It is in nothing yet. */
  newChild(run: ToyRun, t: ToySprite, index = 1): ToySprite {
    // a box that came from another scene brings what is needed for that along
    const kit = run.toyKit.get(t.toy) ?? run.session?.cribRun?.toyKit.get(t.toy);
    if (kit !== undefined) run.toyKit.set(t.toy, kit);
    const child = run.dllNew(t.toy, index);
    run.initToy(child, true);
    return child;
  }

  // ---------------------------------------------------------------- drawing, saving, deleting

  /** The pictures of something in it, cut off at that thing's own rectangle. */
  drawStacked(run: ToyRun, child: ToySprite & { petDraw?: unknown }): unknown[] {
    return child.petDraw ? [['pet', child]] : (picturesOf(child as unknown as Drawable, run.st as SceneState) as unknown[][]).map((picture) => [...picture.slice(0, 4), true]);
  }

  loadHosted(run: ToyRun, t: ToySprite): void {
    const kept = registry(run);
    if (kept) for (const record of saved(kept, hostName(t))) this.hostAdd(run, t, loadOne(asHome(run), record));
  }

  /** The game ends. */
  saveHosted(ob: Oberon, run: ToyRun, t: ToySprite): void {
    const inside = this.hosted(t).filter(isThere);
    saveToyz(asKeeping(ob), hostName(t), inside);
    for (const child of inside) codeOf(run, child)?.destroy?.(ob, run, child);
  }

  /** It is deleted while the game goes on, and what is in it with it. */
  freed(ob: Oberon, run: ToyRun, t: ToySprite): void {
    const name = hostName(t);
    if (ob.shl.saves && ob.shl.fullGame) for (const what of ['ListSize', 'AlpoInfo']) ob.reg.delete(`Host ${name}'s ${what}`);
    ob.reg.delete(`Host ${name}'s OnceOnly`);
    ToyHost.prototype.freeOwn.call(this, run, t);
  }
  freeOwn(run: ToyRun, t: ToySprite): void {
    for (const child of this.hosted(t).filter((c) => isThere(c) && !!c.toy) as ToySprite[]) {
      this.hosted(t).splice(this.hosted(t).indexOf(child), 1);
      delete child.vars.host_toy;
      const code = codeOf(run, child);
      code?.remInHostExtra(run, child, null, null);
      code?.setShouldIBeDeleted(run, child);
    }
  }
}
