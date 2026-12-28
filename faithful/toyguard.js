// PORT: no original.  The hosts' lists of toys are in the registry only after a quit (Host::~Host's SaveToyz),
// their "OnceOnly" keys at once: a session that dies (a tab closed without `pagehide`, a crash) leaves empty rooms
// and an empty shelf, in the original too [ORIG-BUG OB-300].  A browser kills a page far more often than Windows
// killed the game, so the page (index.html) keeps under GUARD_KEY, a single item written in one go, what the
// destructors would write now; the engine never sees it.  A quit removes it; the next start applies one it finds.
// The snapshot draws nothing and changes nothing in the session (CS.saveAll only writes to the registry).
import * as CS from './caseshelf.js';
import { REG_PREFIX } from './shell.js';

export const GUARD_KEY = 'petz4 guard';              // outside REG_PREFIX: no registry value

// the registry, its writes kept aside: name -> value, null = deleted
class Overlay {
  constructor(reg) { this.reg = reg; this.writes = new Map(); }

  get(name, dflt) {
    if (this.writes.has(name)) return this.writes.get(name) ?? dflt;
    return this.reg.get(name, dflt);
  }

  set(name, value) { this.writes.set(name, value); }

  delete(name) { this.writes.set(name, null); }
}

// what the hosts' destructors would write if the program ended here: [[name, value or null]].  A toy a pet
// carries counts as lying in the pet's area, where the last ExitArea's ResetPet would drop it; the toys that
// ExitArea's KillTempAlpo would delete count as deleted (saveToyz passes them over)
export function snapshot(ob) {
  const reg = ob.reg, down = ob.shl.f2D, over = new Overlay(reg);
  const held = new Map();
  for (const b of ob.allPets()) {
    for (const t of b.pet.s.vars?.heldSlot ?? []) if (t?.toy) held.set(b.pet.run, [...(held.get(b.pet.run) ?? []), t]);
  }
  const run = ob.current.run, gone = (run?.mod?.visitToys?.(run) ?? []).filter((t) => !t.vars.delete);
  ob.reg = over;
  ob.shl.f2D = 1;
  for (const t of gone) t.vars.delete = true;
  try {
    CS.saveAll(ob);
    for (const a of ob.areas) {
      const toys = a.run !== null && !a.trn ? held.get(a.run) : undefined;
      if (toys) {
        CS.saveToyz(ob, a.name, [...a.run.area, ...toys]);
        CS.destroyToys(ob, a.run, toys);
      }
    }
  } finally {
    for (const t of gone) delete t.vars.delete;
    ob.reg = reg;
    ob.shl.f2D = down;
  }
  return [...over.writes];
}

export function guard(ob, storage) {
  storage.setItem(GUARD_KEY, JSON.stringify({ writes: snapshot(ob) }));
}

// before a start: Oberon.create writes the OnceOnly keys while it loads, so until the first snapshot the guard is
// the registry as it was
export function guardStart(storage) {
  const all = {};
  for (const k of registryKeys(storage)) all[k] = storage.getItem(k);
  storage.setItem(GUARD_KEY, JSON.stringify({ all }));
}

export function unguard(storage) { storage.removeItem(GUARD_KEY); }

// at a start: the last session died -> its toys as of the last snapshot -> true
export function recover(storage) {
  const s = storage.getItem(GUARD_KEY);
  if (s === null) return false;
  const g = JSON.parse(s);
  if (g.all) {
    for (const k of registryKeys(storage)) if (!(k in g.all)) storage.removeItem(k);
    for (const [k, v] of Object.entries(g.all)) storage.setItem(k, v);
  } else {
    for (const [name, v] of g.writes) {
      if (v === null) storage.removeItem(REG_PREFIX + name);
      else storage.setItem(REG_PREFIX + name, JSON.stringify(v));
    }
  }
  storage.removeItem(GUARD_KEY);
  return true;
}

function registryKeys(storage) {
  return Array.from({ length: storage.length }, (_, i) => storage.key(i)).filter((k) => k.startsWith(REG_PREFIX));
}
