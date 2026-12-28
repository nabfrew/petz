// The Christmas tree. Lights and ornaments (xmas.ts) hang on it: it keeps a list of them, takes them along when it is
// carried, and makes them anew when it comes out of the case or the game starts again.
import { isOn } from '@/core/fixes';
import { fixesOf } from '@/sim/context';
import type { Point } from '@/sim/mind/sprites';
import { Attr, Stuff } from '@/sim/mind/words';
import { toy, type ToyModule } from './describe';
import { half, middle, overlap } from './geometry';
import { cursorIn, getGrabbing } from './hand';
import { QUARTER } from './heading';
import { deleteChild, registry } from './host';
import { fixSessionId } from './number';
import { drawBeside } from './holding';
import { moveTo } from './moving';
import { Color } from './nature';
import { Sound, diceOf, playFoleySound, playSoundIndex } from './sounds';
import { stateOf } from './state';
import { Toy } from './toy';
import type { Io, Oberon, Registry, ToyRun, ToySprite } from './types';
import { LIGHT, ORNAMENT, TREE, codeOf, decorationOf, withCodes } from './xmas';

/** By `light`: 0 or 1. */
const BOXES = ['Xmas Ornament Box', 'Xmas Light Box'];

/** Something that hangs on it, as it is kept: which it is, its number, and how far it is to the left of the tree's middle and above it. */
interface Kept { light: number; sid: number; kind: number; speed: number; dx: number; dy: number }
interface Hung extends Kept { q: ToySprite | null }
type Info = readonly [inCase: boolean, area: string];
interface Saved { readonly hung: Kept[]; readonly info: Info }

const areaName = (run: ToyRun): string => run.name.replaceAll('_', ' ');
function sceneOf(run: ToyRun, name: string): ToyRun | null {
  if (name === areaName(run) && name !== 'Crib') return run;
  return (run.session as unknown as { find(name: string): { run: ToyRun | null } | null } | null | undefined)?.find(name)?.run ?? null;
}

// ---------------------------------------------------------------- what is kept

/** What of the tree with this number is kept. */
const keysOf = (tree: number): { size: string; info: string; list: string } => ({ size: `Tree ${tree}'s OrnamentListSizeKey`, info: `Tree ${tree}'s TreeInfoKey`, list: `Tree ${tree}'s OrnamentInfoKey` });
function read(reg: Registry, tree: number): Saved | null {
  const keys = keysOf(tree), size = reg.get<number | null>(keys.size, null);
  return size === null ? null : { hung: reg.get<Kept[]>(keys.list, []).slice(0, size), info: reg.get<Info>(keys.info, [false, '']) };
}
function write(reg: Registry, tree: number, { hung, info }: Saved): void {
  const keys = keysOf(tree);
  reg.set(keys.size, hung.length);
  reg.set(keys.info, info);
  reg.set(keys.list, hung);
}
const forget = (reg: Registry, tree: number): void => { for (const key of Object.values(keysOf(tree))) reg.delete(key); };

/**
 * In the original the trees are counted: those with something on them as the game ends, all of them as it starts. A
 * bare one can then get what hung on another (OB-176).
 */
const NEXT = 'Tree IDCurrent Key', TOTAL = 'Tree IDTotal Key';
function readNext(reg: Registry): Saved | null {
  const next = reg.get<number | null>(NEXT, null), total = reg.get<number | null>(TOTAL, null);
  if (next === null || total === null) return null;
  const saved = read(reg, next);
  if (saved === null) return null;
  reg.set(NEXT, next + 1);
  reg.set(TOTAL, next === total - 1 ? -1 : total);
  return saved;
}
function writeNext(reg: Registry, saved: Saved): void {
  const tree = Math.max(reg.get(TOTAL, -1), 0);
  write(reg, tree, saved);
  reg.set(NEXT, 0);
  reg.set(TOTAL, tree + 1);
}
/** With OB-176 fixed: what an older game has counted is given out as it was, for once. */
function takeOldest(reg: Registry): Saved | null {
  const next = reg.get<number | null>(NEXT, null), saved = readNext(reg);
  if (saved !== null) forget(reg, next!);
  if (saved === null || reg.get(TOTAL, -1) === -1) for (const key of [NEXT, TOTAL]) reg.delete(key);
  return saved;
}

// ---------------------------------------------------------------- the tree

/** Off the tree a thing falls the faster the higher up it was. */
const FALLS = { high: 50, low: 30 };

class Tree extends Toy {
  static async preload(io: Io, run: ToyRun): Promise<void> { for (const box of BOXES) await (run as unknown as { loadToy(io: Io, name: string): Promise<unknown> }).loadToy(io, box); }

  private hung: Hung[] = [];
  /** It was put into the case: nothing of what hangs on it is there now. It still is in there. */
  private bare = false;
  private inCase = false;
  /** The scene it was last taken in: there its things are made. */
  private area = '';

  constructor(run: ToyRun, t: ToySprite) {
    super(run, t);
    stateOf(t).landsOnLedges = false;
    t.dropTest = (scene, thing) => this.getDropTest(scene, t, thing);
  }
  override initExtra(run: ToyRun, t: ToySprite, first: boolean): void {
    if (first) {
      super.initExtra(run, t, first);
      const dice = diceOf(run, t, 'nature');
      this.setAdj(t, Attr.pretty, (dice.int(8) - 3) & 5);
      this.setAdj(t, Attr.bouncy, dice.range(15, 25));
    }
    this.restore(run, t, first);
  }

  private isKeptByNumber(run: ToyRun): boolean { return isOn(fixesOf(run as never), 'OB-176'); }
  private restore(run: ToyRun, t: ToySprite, first: boolean): void {
    const reg = registry(run);
    if (reg === null) return;
    const byNumber = this.isKeptByNumber(run);
    if (byNumber) fixSessionId(run, t);
    const saved = byNumber ? (first ? null : read(reg, t.sid!) ?? takeOldest(reg)) : readNext(reg);
    if (saved === null) return;
    this.hung = saved.hung.map((thing) => ({ ...thing, q: null }));
    [this.inCase, this.area] = saved.info;
    if (this.inCase) return;
    for (const thing of this.hung) {
      const q = this.make(run, t, thing);
      q.player!.reset(true);
      q.player!.pushGroup('HangingA');
      this.put(t, thing);
      q.flag = true;
    }
  }
  destroy(ob: Oberon, run: ToyRun, t: ToySprite): void {
    if (!(ob.shl.saves && ob.shl.fullGame) || !stateOf(t).saveable || !ob.shl.ending) return;
    const saved: Saved = { hung: this.hung.map(({ q: _, ...kept }) => kept), info: [this.inCase, this.area] };
    if (this.isKeptByNumber(run)) { if (saved.hung.length) write(ob.reg, t.sid!, saved); else forget(ob.reg, t.sid!); }
    else if (saved.hung.length) writeNext(ob.reg, saved);
  }
  /** Deleted while the game goes on, and all that hangs on it. */
  freed(ob: Oberon, run: ToyRun, t: ToySprite): void {
    if (this.isKeptByNumber(run)) forget(ob.reg, t.sid!);
    this.freeOwn(run);
  }
  freeOwn(run: ToyRun): void { for (const { q } of this.hung) if (q) deleteChild(run, q); }

  // ---------------------------------------------------------------- what hangs on it

  private make(run: ToyRun, _t: ToySprite, thing: Hung): ToySprite {
    const there = sceneOf(run, this.area), scene = there ?? run, q = scene.dllNew(BOXES[thing.light]!, 1), d = decorationOf(q);
    d.kind = thing.kind;
    if (thing.light) d.pace = thing.speed;
    scene.initToy(q, true);
    d.onTree = true;
    if (thing.light) d.blink = diceOf(run, q, 'nature').percent(50) ? 0 : -1;
    thing.sid = q.sid!;
    thing.q = q;
    if (there) {
      there.moveToArea(q);
      there.numberSprites();
    }
    stateOf(q).physical = false;
    this.bind(q);
    return q;
  }
  /** Nobody can take it for a toy that lies about. */
  private bind({ vars: { adj } }: ToySprite): void { adj[Attr.pretty] = 0; adj[Attr.size] = adj[Attr.airy] = 100; }
  private put(t: ToySprite, { q, dx, dy }: Hung): void {
    const [x, y] = middle(t.rect);
    moveTo(q!, [x - dx, y - dy]);
    drawBeside(q!, t, 2);
  }
  private add(t: ToySprite, q: ToySprite): void {
    const [x, y] = middle(t.rect), [itsX, itsY] = middle(q.rect), known = this.hung.find(({ sid }) => sid === q.sid), light = codeOf(q) === LIGHT;
    Object.assign(stateOf(q), { physical: false, saveable: false });
    this.bind(q);
    const place = { dx: x - itsX, dy: y - itsY };
    if (known) Object.assign(known, place);
    else this.hung.push({ light: light ? 1 : 0, sid: q.sid!, kind: decorationOf(q).kind, speed: light ? decorationOf(q).pace : 0, q, ...place });
  }
  private remove({ q, sid }: { q: ToySprite; sid?: number | null }): void {
    const at = this.hung.findIndex((thing) => thing.sid === sid);
    if (at < 0) return;
    Object.assign(stateOf(q), { physical: true, saveable: false });
    Object.assign(q.vars.adj, { [Attr.size]: 15, [Attr.airy]: -1, [Attr.pretty]: 100 });
    this.hung.splice(at, 1);
  }
  private throwOff(run: ToyRun, t: ToySprite, thing: ToySprite): void {
    const s = stateOf(thing);
    s.speed = middle(thing.rect)[1] < half(t.rect[1], t.rect[3]) ? FALLS.high : FALLS.low;
    s.heading = QUARTER;
    run.beh[thing.id]!.doDefaultPhysics!(run, thing, true);
  }
  /** What hung on it, in case that is still there, and lies where the new one is. */
  private clearDoubles(run: ToyRun, { q, sid }: Hung): void {
    const [x, y] = middle(q!.rect);
    for (const other of withCodes(run, [LIGHT, ORNAMENT])) {
      const [otherX, otherY] = middle(other.rect);
      if (otherX === x && otherY === y && other.sid !== sid && codeOf(other) === codeOf(q)) deleteChild(run, other);
    }
  }
  /** Among its branches: it is narrower towards the top. */
  private covers(t: ToySprite, [x, y]: Point): boolean {
    const [left, top, right, bottom] = t.rect, side = Math.min(x - left, right - 1 - x);
    return y < bottom - 20 && side >= 5 && y >= top + (side >= 50 ? 54 : side >= 29 ? 115 : 150);
  }

  // ---------------------------------------------------------------- the hand

  /** Lights and ornaments hang on it where nothing hangs yet; all else falls off. */
  private getDropTest(run: ToyRun, t: ToySprite, thing: ToySprite): number {
    if (this.inCase) return 0;
    const hangs = [LIGHT, ORNAMENT].includes(codeOf(thing)!);
    if (!run.cursor || !this.covers(t, run.cursor)) {
      const it = hangs ? this.hung.find(({ sid }) => sid === thing.sid) : undefined;
      if (it && !this.covers(t, middle(it.q!.rect))) this.remove(it as { q: ToySprite; sid: number });
      return 0;
    }
    if (!hangs) { this.throwOff(run, t, thing); return 0; }
    const under = this.hung.filter(({ q }) => overlap(q!.rect, thing.rect)), it = under.find(({ sid }) => sid === thing.sid);
    if (under.some((other) => other.sid !== thing.sid)) {
      if (it) this.remove(it as { q: ToySprite; sid: number });
      this.throwOff(run, t, thing);
      return 0;
    }
    this.add(t, thing);
    return 1;
  }

  /** It is out of the case again. */
  private hangAll(run: ToyRun, t: ToySprite, group: string | null): void {
    for (const thing of this.hung) {
      const q = this.make(run, t, thing);
      this.clearDoubles(run, thing);
      if (group) q.player!.pushGroup(group);
      this.put(t, thing);
      q.flag = true;
    }
    this.bare = false;
  }
  override runClicksGrabbed(run: ToyRun, t: ToySprite, group: string | null): void {
    this.area = areaName(run);
    if (this.bare) { if (this.inCase) this.inCase = false; else this.hangAll(run, t, null); }   // (the first time they come in the next frame)
    super.runClicksGrabbed(run, t, group);
  }
  /** They swing. */
  override runClicksDropped(run: ToyRun, t: ToySprite, dropped: string | null, resting: string | null): void {
    for (const { q } of this.hung) {
      const film = q!.player!;
      film.reset(true);
      for (const percent of [75, 60, 50]) if (diceOf(run, t, 'swinging').percent(percent)) film.pushGroup('HangingA');
      film.pushGroup('HungA');
      film.pushGroup('HangingA');
    }
    super.runClicksDropped(run, t, dropped, resting);
  }

  override fixRects(run: ToyRun, t: ToySprite, all: boolean): void {
    if (this.inCase) return;
    if (this.bare) { all ||= this.hung.length > 0; this.hangAll(run, t, 'HangingA'); }
    if (t.vars.moved || all) {
      t.vars.moved = false;
      for (const thing of this.hung) {
        if (!thing.q) continue;
        this.put(t, thing);
        t.flag = true;
        if (getGrabbing(t) === null && thing.q.player!.empty()) thing.q.player!.pushGroup('HungA');
      }
      return;
    }
    // (by its place in the list: after one that is taken off the next is left out for this frame)
    for (let i = 0; i < this.hung.length; i++) {
      const thing = this.hung[i]!, { q } = thing;
      if (!q || cursorIn(run, q.rect)) continue;
      const [x, y] = middle(q.rect), [treeX, treeY] = middle(t.rect);
      if (!this.covers(t, [x, y])) this.remove(thing as { q: ToySprite; sid: number });
      else if (x !== treeX - thing.dx || y !== treeY - thing.dy) {
        this.put(t, thing);
        t.flag = true;
      }
    }
  }
  putStuffInShelf(run: ToyRun): void {
    if (this.bare) return;
    for (const thing of this.hung) {
      if (thing.q) deleteChild(run, thing.q);
      thing.q = null;
    }
    this.bare = this.inCase = true;
    this.area = 'null';
  }

  override foley(run: ToyRun, t: ToySprite, kind: number, stuff: number): void {
    if (kind === Sound.putDown && this.hung.length) {
      const dice = diceOf(run, t, 'sounds'), index = dice.int(6);
      playSoundIndex(run, t, index, false, 100, dice.int(2) ? 90 : -90);
    }
    playFoleySound(run, t, kind, stuff);
  }
}

export const XMAS_TREES: Record<string, ToyModule> = {
  'Xmas Tree': toy(Tree, { nature: { kind: TREE, color: Color.green, stuff: Stuff.wood, size: 100, weight: [5, 15], roughness: [30, 34] } }),
};
