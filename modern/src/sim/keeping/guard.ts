// What becomes of the toys when the game ends without having been quit: the browser killed the page, or it crashed.
//
// The scenes write down their toys only at a quit, but at once that they have had their first ones; so the original
// starts with empty rooms after a crash (OB-300). The page therefore keeps, in one item beside the save, what a quit would
// write now. A quit takes it away; a start that finds one puts it into the save.
import type { Room } from '../rooms/room';
import type { Registry, ToySprite } from '../toys/types';
import type { Home, KeepingSession } from './homes';
import { REG_PREFIX } from './registry';
import { destroyToys, saveAll, saveToyz } from './records';

/** Not one of the save's own names. */
export const GUARD_KEY = 'petz4 guard';

type Session = Omit<KeepingSession, 'reg' | 'shl'> & { reg: Registry; readonly shl: KeepingSession['shl'] & { ending: unknown };
  allPets(): { readonly pet: { readonly run: unknown; readonly s: { readonly vars?: { readonly heldSlot?: readonly unknown[] } } } }[] };
/** Where the save is: localStorage, or what stands in for it. */
type Store = Pick<Storage, 'length' | 'key' | 'getItem' | 'setItem' | 'removeItem'>;
type Written = [name: string, value: unknown][];

/** The save, with what is written to it now kept apart; null: taken out. */
class Aside implements Registry {
  readonly writes = new Map<string, unknown>();
  constructor(private readonly reg: Registry) {}
  get<T>(name: string, unset: T): T { return this.writes.has(name) ? (this.writes.get(name) ?? unset) as T : this.reg.get(name, unset); }
  set(name: string, value: unknown): void { this.writes.set(name, value); }
  delete(name: string): void { this.writes.set(name, null); }
}

/** What a quit would write. A toy in a pet's mouth lies where the pet is; toys that go when their room is left are gone. The game itself stays as it is. */
export function snapshot(ob: Session): Written {
  const { reg, shl: { ending } } = ob, aside = new Aside(reg), inMouths = new Map<unknown, ToySprite[]>();
  for (const { pet } of ob.allPets()) {
    for (const t of (pet.s.vars?.heldSlot ?? []) as (ToySprite | null)[]) if (t?.toy) inMouths.set(pet.run, [...(inMouths.get(pet.run) ?? []), t]);
  }
  const going = ((ob.run as Home & { room?: Room | null }).room?.goingToys() ?? []).filter((t) => !t.vars.delete);
  ob.reg = aside;
  ob.shl.ending = 1;
  for (const t of going) t.vars.delete = true;
  try {
    saveAll(ob);
    for (const { name, run, trn } of ob.areas) {
      const toys = run === null || trn ? undefined : inMouths.get(run);
      if (!run || !toys) continue;
      saveToyz(ob, name, [...run.area, ...toys]);
      destroyToys(ob, run, toys);
    }
  } finally {
    for (const t of going) delete t.vars.delete;
    ob.reg = reg;
    ob.shl.ending = ending;
  }
  return [...aside.writes];
}

export const guard = (ob: Session, storage: Store): void => storage.setItem(GUARD_KEY, JSON.stringify({ writes: snapshot(ob) }));
export const unguard = (storage: Store): void => storage.removeItem(GUARD_KEY);

const savedNames = (storage: Store): string[] =>
  Array.from({ length: storage.length }, (_, i) => storage.key(i)).filter((k): k is string => !!k?.startsWith(REG_PREFIX));

/** A start already writes: until the first snapshot the save is kept as it was. */
export function guardStart(storage: Store): void {
  storage.setItem(GUARD_KEY, JSON.stringify({ all: Object.fromEntries(savedNames(storage).map((k) => [k, storage.getItem(k)])) }));
}

/** At a start: whether the last game ended without a quit; what it had then is now in the save. */
export function recover(storage: Store): boolean {
  const kept = storage.getItem(GUARD_KEY);
  if (kept === null) return false;
  const { all, writes = [] } = JSON.parse(kept) as { all?: Record<string, string>; writes?: Written };
  if (all) {
    for (const k of savedNames(storage)) if (!(k in all)) storage.removeItem(k);
    for (const [k, v] of Object.entries(all)) storage.setItem(k, v);
  }
  for (const [name, value] of writes) {
    if (value === null) storage.removeItem(REG_PREFIX + name); else storage.setItem(REG_PREFIX + name, JSON.stringify(value));
  }
  storage.removeItem(GUARD_KEY);
  return true;
}
