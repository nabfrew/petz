// The toys in the carrying case: those the game comes with, and what pets do to it.
import type { Rect, Sprite } from '@/sim/mind/sprites';
import { draws, type HasSession } from '@/sim/context';
import type { ToySprite } from '@/sim/toys/types';
import { deleteToy, grabbable, type Home, type KeepingSession } from './homes';
import { caseName, initFillOnce, loadOne, saved, shelfToys, toysToLoad } from './records';
import { moveAlpoInside, moveAlpoToHere, moveAlpoToHost, type Shelved } from './shelf';

/** In every case. */
const ALWAYS = ['Paint Can', 'Music Box', 'Water Spray Bottle'];
/** And from the fourth slot on, by the game that is played: Catz, Dogz, both. */
const BY_GAME: readonly (readonly (string | null)[])[] = [
  ['Tulip Seeds', 'Wood Cat Brush', 'Catnip Plant', 'Auto-Rolling Ball', 'Jingle Ball', null],
  ['Daisy Seeds', 'Tug Toy', 'Wool Chew Doll', 'Red Boomerang', 'Bone Treat Box', null],
  ['Daisy Seeds', 'Wood Cat Brush', 'Jingle Ball', 'Tug Toy', 'Wool Chew Doll', 'Bone Treat Box'],
];
const SLOTS = 10, FIRST_ID = 1000;

/** The case, as far as its toys go (carrying-case.ts). */
export interface Case extends Shelved {
  sid?: number;
  readonly s: Sprite;
  readonly run: KeepingSession & { readonly case: Case; newSessionId(from: number): number };
  playCaseSound(run: Home, sound: number): void;
  setVelocity(x: number, y: number): void;
  readonly toyz: Rect;
}

/** The files of all toys that can be in it when the game starts. */
export async function loadShelfKits(io: unknown, session: KeepingSession): Promise<void> {
  const possible = new Set([...ALWAYS, ...BY_GAME.flat()].filter((name) => name !== null));
  for (const name of [...[...possible].sort(), ...toysToLoad(session.reg, `Case ${FIRST_ID}`)]) await session.cribRun.loadToy(io, name);
}

export function initCaseHost(c: Case): void {
  const { run: session, s } = c;
  c.sid = s.sid = session.newSessionId(FIRST_ID);
  Object.assign(s.vars!, { hosted: new Array<null>(SLOTS).fill(null), eopen: 2, slotted: true });
  initFillOnce(session.reg, session.shl, caseName(c), (product, again) => {
    if (!again) ALWAYS.forEach((name, slot) => put(c, name, slot));
    BY_GAME[product]?.forEach((name, i) => { if (name !== null) put(c, name, ALWAYS.length + i); });
    c.fixRects(true);
  });
}

function put(c: Case, name: string, slot: number): void {
  if (c.s.vars!.hosted![slot] !== null) return;
  const home = c.run.cribRun, t = home.dllNew(name, 0);
  home.initToy(t, true);
  grabbable(home, t);
  moveAlpoToHost(c, home, t, slot);
}

/** What was in it the last time. */
export function loadToyzCase(c: Case): void {
  const home = c.run.cribRun;
  for (const record of saved(c.run.reg, caseName(c))) {
    const t = loadOne(home, record);
    grabbable(home, t);
    moveAlpoInside(c, home, t, null);
  }
}

/** Clear Supply Case, a command of the Toy Closet. */
export function destroyAllToys(session: KeepingSession & { readonly case?: Case | null }): void {
  if (session.current.name !== 'Toy Closet' || !session.case) return;
  for (const t of shelfToys(session.case)) if (t !== null && !t.vars.delete) deleteToy(session, session.run, t);
}

/** A pet plays with it: it rattles and moves, and now and then a toy falls out of the open case. */
export function caseSetUsed(c: Case, run: Home): void {
  const chance = draws(run as unknown as HasSession, 'case/used');
  c.playCaseSound(run, 5 + chance.int(7));
  if (c.size === 1 && chance.int(10) === 0) {
    const toys = c.s.vars!.hosted!.filter((t): t is ToySprite => t?.toy !== undefined);
    if (toys.length) {
      const t = toys[chance.int(toys.length)]!;
      moveAlpoToHere(run.session as unknown as Case['run'], run, t);
      const x = chance.int(11) - 5, y = chance.int(11) - 5;
      run.beh[t.id]!.setVelocity(t, x, y);
    }
  }
  const x = chance.int(3) - 1, y = chance.int(3) - 1;
  c.setVelocity(x, y);
}
