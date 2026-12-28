// What is kept of the toys from one time the game is played to the next: for everything that toys can be in a list
// of them, "Host <name>'s AlpoInfo", and which of the games has filled it, "Host <name>'s OnceOnly".
import { makeHoleHere, type Hole } from '../toys/dug';
import { isOn } from '@/core/fixes';
import { fixesOf } from '@/sim/context';
import type { Rect, Sprite } from '@/sim/mind/sprites';
import { Attr } from '@/sim/mind/words';
import { middle } from '@/sim/toys/geometry';
import { stateOf } from '@/sim/toys/state';
import type { Registry, ToyRun, ToySprite } from '@/sim/toys/types';
import { behOf, ownerRun, type Home, type KeepingSession } from './homes';

/** A toy as it is kept. */
export interface ToyRecord {
  readonly toy: string;
  readonly name: string;
  readonly index: number;
  readonly sid: number;
  readonly rect: Rect;
  readonly adj: number[];
  /** Of a hole: what is buried in it (OB-301). */
  readonly inside?: ToyRecord[];
}

const ATTRIBUTES = 37;
/** What was kept by the oldest versions of the faithful version has no number: this one, out of the way of the boxes'. */
const NO_NUMBER = 500;
const HOLE = 'Hole', DIRT = 'Dirt';

const recordOf = (t: ToySprite): ToyRecord => ({
  toy: t.toy, name: t.vars.name || t.toy, index: t.cls ?? 0, sid: t.sid ?? 0, rect: [...t.rect], adj: Array.from({ length: ATTRIBUTES }, (_, i) => t.vars.adj?.[i] ?? -1),
});
const keepsHoles = (session: KeepingSession): boolean => isOn(fixesOf({ session: session as never }), 'OB-301');
const isKept = (t: Sprite | null): t is ToySprite => t !== null && !!t.toy && t.toy !== DIRT && stateOf(t).saveable && !t.vars?.delete;

/** Things in a hole are kept with it: all holes go by the same number, so that a list by that would be everybody's (OB-301). */
const holeRecord = (t: ToySprite): ToyRecord => ({ ...recordOf(t), inside: ((t.vars.hosted ?? []) as Sprite[]).filter(isKept).map(recordOf) });

export function saveToyz(session: KeepingSession, name: string, things: readonly (Sprite | null)[]): void {
  if (!session.shl.saves || !session.shl.fullGame) return;
  const withHoles = keepsHoles(session), records = things.filter(isKept).map((t) => (withHoles && t.toy === HOLE ? holeRecord(t) : recordOf(t)));
  if (records.length) {
    session.reg.set(`Host ${name}'s ListSize`, records.length);
    session.reg.set(`Host ${name}'s AlpoInfo`, records);
  } else for (const what of ['ListSize', 'AlpoInfo']) session.reg.delete(`Host ${name}'s ${what}`);
}

export function saved(reg: Registry, name: string): ToyRecord[] {
  const n = reg.get(`Host ${name}'s ListSize`, 0);
  return n > 0 ? reg.get<ToyRecord[]>(`Host ${name}'s AlpoInfo`, []).slice(0, n) : [];
}

/**
 * Forgets the toys that are not in the game: there are some when a player who had both games goes on with one of them.
 * (Those of the other game come back by themselves, see initFillOnce.) Holes are no toys of their own.
 */
export function forgetMissing(reg: Registry, names: Iterable<string>, isThere: (toy: string) => boolean): void {
  const there = (records: readonly ToyRecord[]): ToyRecord[] =>
    records.filter((r) => r.name === HOLE || isThere(r.toy)).map((r) => (r.inside ? { ...r, inside: there(r.inside) } : r));
  for (const name of names) {
    const before = saved(reg, name), after = there(before);
    reg.set(`Host ${name}'s AlpoInfo`, after);
    reg.set(`Host ${name}'s ListSize`, after.length);
  }
}

/** The files of the toys that will be made from a list, with those of what is in them. */
export function toysToLoad(reg: Registry, name: string): string[] {
  const filesOf = (record: ToyRecord): string[] =>
    (record.name === HOLE ? (record.inside ?? []).flatMap(filesOf) : [record.toy, ...toysToLoad(reg, `${record.name} ${record.sid}`)]);
  return saved(reg, name).flatMap(filesOf);
}

// OB-177: what is made while the game starts (what hangs on a Christmas tree, the mist of a spray bottle, a new
// butterfly) gets the first free numbers, and those of the toys that come later look free. These get others then, and
// lose what is kept of them by their old ones: a box what is in it, the Paint Can its colour. So the numbers of all are
// taken from the start, until each is there.
const waiting = new WeakMap<KeepingSession, Set<number>>();
/** The numbers of all toys on a list, and of those in them. */
function numbersOn(reg: Registry, records: readonly ToyRecord[]): number[] {
  return records.flatMap((record) => [record.sid || NO_NUMBER, ...numbersOn(reg, record.inside ?? saved(reg, `${record.name} ${record.sid}`))]);
}
/** Returns those that were not taken yet. */
function reserve(session: KeepingSession, numbers: readonly number[]): number[] {
  const those = [...new Set(numbers)].filter((number) => !session.moreSids.has(number)), all = waiting.get(session) ?? new Set();
  waiting.set(session, all);
  for (const number of those) { all.add(number); session.moreSids.add(number); }
  return those;
}
const LIST = /^Host (.+)'s AlpoInfo$/;
/** Before anything is made: the numbers on all lists there are. */
export function reserveAll(session: KeepingSession, names: readonly string[]): void {
  if (!isOn(fixesOf({ session: session as never }), 'OB-177')) return;
  // (what is in a box has a list too, so that no list needs to be looked into any deeper)
  reserve(session, names.flatMap((name) => saved(session.reg, LIST.exec(name)?.[1] ?? '').flatMap(({ sid, inside = [] }) => [sid, ...inside.map((t) => t.sid)])).map((number) => number || NO_NUMBER));
}
/** All that are still there are here now. */
export function releaseAll(session: KeepingSession): void { for (const number of waiting.get(session) ?? []) release(session, number); }
function release(session: KeepingSession, number: number): void { if (waiting.get(session)?.delete(number)) session.moreSids.delete(number); }

/** Makes a toy as it was. It is in nothing yet. */
export function loadOne(run: Home, record: ToyRecord): ToySprite {
  const t = run.dllNew(record.toy, record.index), its = run as unknown as ToyRun;
  t.sid = record.sid || NO_NUMBER;
  if (run.session) release(run.session as unknown as KeepingSession, t.sid);
  t.rect = [...record.rect];
  t.vars.moved = t.xsDirty = t.xsWhole = true;
  stateOf(t).grabRect = [0, 0, 0, 0];
  run.beh[t.id]?.clipOverride?.(its, t);
  t.vars.adj = [...record.adj];
  run.initToy(t, false);
  (run.beh[t.id] as { loadToyz?(run: ToyRun, t: ToySprite): void } | null | undefined)?.loadToyz?.(its, t);
  return t;
}

/** A hole is dug anew; as deep as it was, and with what was in it (OB-301). In the original it is flat and empty. */
function loadHole(run: Home, record: ToyRecord): void {
  const hole = makeHoleHere(run, ...middle(record.rect)), inside = record.inside ?? [];
  if (hole === null || !keepsHoles(run.session as unknown as KeepingSession)) return;
  (run.beh[hole.id] as unknown as Hole).setDepth(hole, Math.max(0, record.adj[Attr.size] ?? 0));
  for (const thing of inside) hole.moveInside?.(run as unknown as ToyRun, loadOne(run, thing), null);
}

/** What lay about in a scene. */
export function loadToyzArea(run: Home, name: string): void {
  const session = run.session as unknown as KeepingSession, records = saved(session.reg, name);
  const early = isOn(fixesOf({ session: session as never }), 'OB-177') ? reserve(session, numbersOn(session.reg, records)) : [];
  for (const record of records) {
    if (record.name === HOLE) loadHole(run, record); else run.moveToArea(loadOne(run, record));
  }
  for (const number of early) release(session, number);
}

/** Fills something the first time it is there, and once more for the other game when the player has changed over. `product`: 0 Catz, 1 Dogz, 2 both. */
export function initFillOnce(reg: Registry, shl: { readonly product: number }, name: string, fill: (product: number, again: boolean) => void): void {
  const key = `Host ${name}'s OnceOnly`, before = reg.get(key, -1), product = shl.product;
  if (before === -1) fill(product, false);
  else if (before === 0 && product !== 0) fill(1, true);
  else if (before === 1 && product !== 1) fill(0, true);
  reg.set(key, product);
}

/** Nothing is ever put into a mouse's hole; but it has its line. */
export const initLairHost = (session: KeepingSession, lair: Sprite): void => initFillOnce(session.reg, session.shl, `Lair ${lair.sid}`, () => {});

// ---------------------------------------------------------------- the game ends

type Ending = { destroy?(session: KeepingSession, run: Home, t: ToySprite): void; saveShelf?(session: KeepingSession): void; saveProp?(session: KeepingSession, s: Sprite): void };

/** Some toys have more to keep, a box what is in it, the Paint Can its colour. `run` null: each in its own scene. */
export function destroyToys(session: KeepingSession, run: Home | null, toys: readonly ToySprite[]): void {
  for (const t of toys) {
    const home = run ?? ownerRun(session, t);
    if (!home) continue;
    (home.beh[t.id] as Ending | null | undefined)?.destroy?.(session, home, t);
    if (t.toy === HOLE && keepsHoles(session)) {
      for (const thing of (t.vars.hosted ?? []) as Sprite[]) if (isKept(thing)) (behOf(home, thing) as Ending | null)?.destroy?.(session, home, thing);
    }
  }
}

/** The case, with the name its list goes by and the toys on it. */
type Case = { readonly s: Sprite; save(reg: Registry): void; readonly nslots: number };
export const caseName = (c: { readonly s: Sprite }): string => `Case ${c.s.sid}`;
export const shelfToys = (c: { readonly s: Sprite; readonly nslots: number }): (ToySprite | null)[] =>
  c.s.vars!.hosted!.slice(0, c.nslots).map((t) => (t?.toy ? t as ToySprite : null));

/** Writes down everything as it is now. Nothing in the game changes: it is also done while it goes on, in case the page is closed (guard.ts). */
export function saveAll(session: KeepingSession): void {
  const theCase = (session as unknown as { case: Case }).case;
  const end = (run: Home | null, things: readonly (Sprite | null)[]): void => {
    for (const s of [...things]) {
      if (s === null) continue;
      if (s === theCase.s) {
        theCase.save(session.reg);
        saveToyz(session, caseName(theCase), shelfToys(theCase));
        destroyToys(session, null, shelfToys(theCase).filter((t) => t !== null));
      } else if (s.toy) destroyToys(session, run, [s as ToySprite]);
      else if (run !== null) {
        const code = run.beh[s.id] as Ending | null | undefined;
        code?.saveShelf?.(session);
        code?.saveProp?.(session, s);
      }
    }
  };
  saveToyz(session, 'Crib', session.crib);                 // (nobody reads it again)
  end(null, session.crib);
  for (const { name, run, trn } of session.areas) {
    if (run === null) continue;
    if (!trn) saveToyz(session, name, run.area);
    end(run, run.area);
  }
}
