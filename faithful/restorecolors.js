// Petz > Restore Original Colors: PreparePopupMenuOnStage 0x0048A490, DoRestorePetColor 0x0047C3B0.
// Own module (not paint.js): pet.js imports paint.js early, and petmodule.js from there cycles.
import * as SS from './spritesearch.js';
import * as PM from './petmodule.js';
import { brainOf } from './petsensors.js';
import { restoreBallzColor } from './paint.js';
import { createHeadShot } from './headshot.js';

export const RESTORE_BASE = 26500, RESTORE_END = 27500;   // DoWMCommand 0x004740A7: 0x6784 <= id < 0x6B6C
const RESTORE_SLOTS = 10;                                  // 0x641E30 short[10], the count 0x641E44 after

function restoreIds(ob) {
  if (ob.restoreIds === undefined || ob.restoreIds === null) { ob.restoreIds = new Array(RESTORE_SLOTS).fill(0); ob.restoreCount = 0; }
  return ob.restoreIds;
}

const fmt = (f, ...a) => { let i = 0; return f.replace(/%[sd]/g, () => String(a[i++])); };

export function preparePopupMenuOnStage(ob, base, items) {
  const ids = restoreIds(ob);
  const run = ob.run;
  const out = items.map((it) => ({ ...it }));
  const n0 = out.length;
  const pets = [];
  SS.getHostList(SS.areaHost(run), pets, new SS.PetzMatch(), SS.F_ALL, run);
  const f = ob.petzString(7001).replace(/\\r/g, '\r');
  let added = 0;                                   // ids by stage index i, items by `added` [ORIG-BUG OB-60]
  pets.forEach((sp, i) => {
    const b = brainOf(sp);
    if (b !== null && b.amIHostChar()) return;
    const sid = SS.spriteId(sp);
    const j = PM.adoptedIndex(ob, sid);
    let text;
    if (j >= 0) {
      while (ids.length <= i) ids.push(0);             // PORT: past short[10] the original overwrites its count
      ids[i] = sid;
      text = fmt(f, ob.adopted[j].name, PM.getBreedText(ob, ob.adopted[j]));
    } else text = fmt(f, '', '');
    const it = { id: base + added, text, flags: 0, sub: null };
    if (added < n0) {
      const k = out.findIndex((x) => x.id === base + added);
      if (k < 0) throw new Error(`ModifyMenu ${base + added}: XApex error 0x22 (Wintrfce.cpp 0x1DD6)`);
      out[k] = it;
    } else out.push(it);
    added++;
  });
  for (let k = added; k < n0; k++) {
    const m = out.findIndex((x) => x.id === base + k);
    if (m >= 0) out.splice(m, 1);
  }
  // the mice (MiceMatch over g_CurrentArea, flags 0: out of their lair, mice.js): the
  // not-cockroaches, one item
  const mice = [];
  SS.getHostList(SS.areaHost(run), mice, new SS.MiceMatch(SS.M_ALL), 0, run);
  const n = mice.filter((s) => !s.roach).length;
  if (n > 0) out.push({ id: base + added, text: n === 1 ? 'Mouse' : 'Both Mice', flags: 0, sub: null });
  let count = pets.length;
  for (const s of mice) {
    if (s.roach) continue;
    while (ids.length <= count) ids.push(0);           // PORT: as above
    ids[count++] = SS.spriteId(s);
  }
  ob.restoreCount = count;
  return out;
}

export function doRestorePetColor(ob, idx) {
  const ids = restoreIds(ob);
  if (idx >= ob.restoreCount) return;
  const sid = ids[idx];
  const run = ob.run;
  const pets = [];
  SS.getHostList(SS.areaHost(run), pets, new SS.PetzMatch(), 0, run);
  for (const sp of pets) {
    if (sp === null || sp === undefined || SS.spriteId(sp) !== sid) continue;
    const b = brainOf(sp);
    const pd = b?.pet?.drawer ?? null;
    if (pd !== null) restoreBallzColor(pd);
    ob.events.push([ob.tick, sp.id, 'createHeadShot', [0xF3]]);   // the re-attach: PORT
    createHeadShot(sp.pet);
    return;
  }
  const mice = [];
  SS.getHostList(SS.areaHost(run), mice, new SS.MiceMatch(SS.M_ALL), 0, run);
  if (mice.some((s) => s !== null && SS.spriteId(s) === sid)) for (const s of mice) restoreBallzColor(s.mouseObj.drawer);
}
