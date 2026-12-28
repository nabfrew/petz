// Sprite_Stol (the Short / Tall Stool DLLs' exe class): two Ledges of its host Area that follow its
// top while it rests.
import * as LG from '../ledges.js';
import * as SS from '../spritesearch.js';
import { doDefaultPhysics } from '../toyphys.js';
import { GrabToy } from './_grab.js';
import { initAdj } from './White_Pillow.js';

export const ADJ = [[2, 40], [6, 4], [7, 12], [8, 100], [9, 40, 11], [10, 28, 5]];   // both DLLs' 0x100012B0
const ZMODE_AFTER = 3;                // +0x3B90: Host::FixZFixes mode 3 (directly after the target)

// dynamic_cast<Area *>(the host) 0x00584FA2: 'area', 'crib' or null (where t is)
export function areaOfHost(run, t) {
  if (run.inArea(t)) return 'area';
  if (run.crib.some((q) => q === t)) return 'crib';
  return null;
}

// s+0x367C: the ledge s stands on, as an id
export function ledgeOf(run, s) {
  if (!s || typeof s !== 'object') return null;
  if (s.pet) {
    const L = (s.pet.brain ?? null) ? s.pet.brain.f367C ?? null : null;
    return L !== null ? L.idx ?? null : null;
  }
  return (s.vars ?? {}).s367C ?? null;
}

// s+0x3B8C (the XTSmartPtr +0x3B80's target), as an id
export function zfixTarget(s) {
  if (s.pet) {
    const t = (s.pet.brain ?? null) ? s.pet.brain.f3B8C ?? null : null;
    return t !== null && typeof t === 'object' ? t.id : null;
  }
  return s.zfix ?? null;
}

// +0x3B80 = target, +0x3B90 = mode, +0x3B7C = 1
export function setZfix(s, target, mode) {
  if (s.pet) {
    const b = s.pet.brain ?? null;
    if (b) { b.f3B80 = b.f3B8C = target; b.f3B90 = mode; b.f3B7C = 1; }
  } else {
    const v = (s.vars ??= {});
    v.s3B8C = target;
    v.s3B90 = mode;
  }
  s.zfix = target !== null ? target.id : null;
  s.zmode = target !== null ? mode : null;
  s.flag = true;
}

// AlpoSprite::DoDefaultPhysics(true) 0x00523C50 on a pet: the one step of a toy's fall; a pet's PlayFoleySound 0x0054C2B0 is empty
export function petPhysics(run, s) {
  const b = s.pet.brain ?? null, v = s.vars;
  if (b === null) return;
  SS.getAdj(s, 0);                                     // (makes vars.adj)
  v.s367C = b.f367C?.idx ?? null;
  doDefaultPhysics(s, run.toyServices({ foley() {} }), true);
  b.f367C = LG.ledgeById(run, v.s367C);
  delete v.s367C;
}

export class SpriteStol extends GrabToy {
  static GRAB_CURS = 5;               // +0x366C: ctor 0x0058121C
  static ADJ = ADJ;

  // ctor 0x00581160
  constructor(run, t) {
    super(run, t);
    Object.assign(t.vars, { f365D: true, f365C: false, f365E: false, f3660: false, f366A: true,
      s3C70: null, s3C74: null, f3C78: false });
  }

  initExtra(run, t, first) { if (first) initAdj(this, run, t, this.constructor.ADJ); }   // 0x100012B0

  // DLL vslot 0x2F0 0x10001340: (l + 5, t, r - 5, t + 12)
  static ledgeRect(r) { return [r[0] + 5, r[1], r[2] - 5, r[1] + 12]; }

  // AddInHostExtraCode 0x00581310
  addInHostExtra(run, t, hostOpen) {
    super.addInHostExtra(run, t, hostOpen);                 // ToySprite 0x005680E0
    const where = areaOfHost(run, t);
    if (where === null) return;
    const pp = run.playpen;
    const r = [pp[2] - 1, pp[3] - 1, pp[2], pp[3]];
    for (const [k, f29] of [['s3C70', 0], ['s3C74', 1]]) {
      const L = LG.newLedge(run, r, 0, f29);
      L.host = where;
      L.run = run;
      t.vars[k] = L;
      if (where === 'area') LG.addLedge(run, L);              // Area::AddLedge 0x00527530
    }
    run.event(t, 'addLedges', where);
  }

  // RemInHostExtraCode 0x00581430  [ORIG-BUG OB-65]
  remInHostExtra(run, t, grabbed, resting) {
    super.remInHostExtra(run, t, grabbed, resting);         // ToySprite 0x00568140
    const v = t.vars;
    if ((v.s3C70 ?? null) === null) return;
    for (const k of ['s3C70', 's3C74']) {
      const L = v[k] ?? null;
      if (L !== null) {
        if (L.host === 'area') LG.removeLedge(L.run, L);      // Area::RemoveLedge 0x00527610
        LG.deleteLedge(L.run, L);                            // vslot 2
      }
      v[k] = null;
    }
    run.event(t, 'remLedges');
  }

  // RunUpdate 0x00581790  [ORIG-BUG OB-63]
  update(run, t) {
    super.update(run, t);                                   // ToySprite::RunUpdate 0x00567DE0
    const v = t.vars;
    const L1 = v.s3C70 ?? null, L2 = v.s3C74 ?? null;
    if (L1 === null || L2 === null) { run.event(t, 'nullLedge'); return; }   // PORT: the original crashes
    const p = t.player ?? null;
    if ((p ? p.comment : '') === 'RestingA') {
      const g = L2 === null || L2.f2C === 0;
      v.f3667 = g;
      v.f365D = v.caseable = g;
      this.fixZfixes(run, t);                               // 0x00581600
      const r = SpriteStol.ledgeRect([...t.rect]);          // vslot 0x28 GetDrawRect -> 0x2F0
      L1.setBounds(r);
      L2.setBounds([r[0] + 15, r[1], r[2] - 15, r[3]]);
      v.f3C78 = true;
      return;
    }
    const pp = run.playpen;
    const r = [pp[2] - 1, pp[3] - 1, pp[2], pp[3]];
    L1.setBounds(r);
    L2.setBounds(r);
    if (v.f3C78) {
      this.knockOff(run, t);                                // 0x005814D0
      v.f3C78 = false;
    }
  }

  onUs(run, t, s) {
    const v = t.vars;
    const lid = ledgeOf(run, s);
    return lid !== null && (lid === v.s3C70.idx || lid === v.s3C74.idx);
  }

  // 0x00581600: the z-fixes
  fixZfixes(run, t) {
    const lst = [];
    SS.getHostList(SS.areaHost(run), lst, new SS.Match(SS.M_ALL), SS.F_AREAS, run);
    for (const s of lst) {
      const tg = zfixTarget(s);
      if (this.onUs(run, t, s)) {
        if (tg !== null && tg !== t.id) continue;
        setZfix(s, t, ZMODE_AFTER);
      } else if (tg === t.id) setZfix(s, null, -1);
    }
  }

  // 0x005814D0: the knock-off
  knockOff(run, t) {
    const lst = [];
    SS.getHostList(SS.areaHost(run), lst, new SS.Match(SS.M_ALL), SS.F_AREAS, run);
    for (const s of lst) {
      if (!this.onUs(run, t, s)) continue;
      if (s.pet) { petPhysics(run, s); continue; }
      const b = run.beh[s.id] ?? null;
      if (b) b.doDefaultPhysics(run, s, true);              // vslot 0x2C4
    }
  }
}
