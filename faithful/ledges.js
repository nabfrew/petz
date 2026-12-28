// An Area's Ledge list (Area +0x650, count +0x654) and the Ledge objects.  run.ledges = [[id, rect], ...] is
// what the toy physics reads, run.vars.ledgeObjs the same ledges as Ledge objects in the same order
// (each sharing its entry's rect array, so Ledge::SetBounds in place is seen by both); the stools
// (toybeh/_sprite_stol.js) add and remove theirs at run time.

export const DYN_ID0 = 1000;          // PORT: the ids of the ledges added at run time

const sameRect = (a, b) => a[0] === b[0] && a[1] === b[1] && a[2] === b[2] && a[3] === b[3];
const argsOr00 = (a) => (a == null || (Array.isArray(a) && a.length === 0) ? [0, 0] : a);

// Ledge (vtable 0x0059E19C, 0x30 bytes; ctor 0x00542FC0 (rect, bool, bool)): rect +0xC, +0x1C the
// interested sprites, +0x28 / +0x29 the ctor's bools (+0x29: the pets' GetLedgeList(.., .., false)
// keeps only these), +0x2C the pets standing on it.  `idx` = the ledge's id (toyphys' +0x367C).
export class Ledge {
  constructor(rect, f28, f29, idx = null) {
    this.rect = [...rect];
    this.f28 = f28 ? 1 : 0;
    this.f29 = f29 ? 1 : 0;
    this.f2C = 0;
    this.interested = [];
    this.idx = idx;
  }

  // Ledge::SetBounds 0x00543130: a different rect is copied (in place), then each interested
  // sprite's FixLedgeMove (vslot 0x1EC) runs: AlpoSprite::FixLedgeMove 0x00520870 (`ret 4`) for
  // pets and toys alike: nothing follows the ledge.
  setBounds(rect) {
    if (!sameRect(rect, this.rect)) for (let k = 0; k < 4; k++) this.rect[k] = rect[k];
  }

  // The inlined `if (!contains) push_back` of JumpToSpriteLedge2 0x0048EDE0
  addInterested(sp) {
    if (!this.interested.some((s) => s === sp)) this.interested.push(sp);
  }
}

function upgrade(L, f28) {
  if (!('f28' in L)) L.f28 = f28 ? 1 : 0;
  if (!('f2C' in L)) L.f2C = 0;
  if (!('interested' in L)) L.interested = [];
  return L;
}

// The current Area's Ledge list (+0x650): built once per run from run.ledges into
// run.vars.ledgeObjs (each Ledge sharing its entry's rect array); add_ledge appends the others.
export function runLedges(run) {
  const src = run.sc.ledges ?? [];
  let lst = run.vars.ledgeObjs ?? null;
  if (lst === null) {
    lst = [];
    for (const [i, r] of run.ledges) {
      const a = i < src.length ? argsOr00(src[i].args) : [0, 0];
      const L = new Ledge(r, a[0], a[1], i);
      L.rect = r;                                    // the same array: SetBounds seen by both
      lst.push(L);
    }
    run.vars.ledgeObjs = lst;
  } else {
    for (const L of lst) {
      const i = L.idx ?? null;
      const a = i !== null && i < src.length ? argsOr00(src[i].args) : [0, 0];
      upgrade(L, a[0]);
    }
  }
  return lst;
}

// A toyphys ledge id (+0x367C) -> the Ledge, or null
export function ledgeById(run, lid) {
  if (lid === null || lid === undefined) return null;
  for (const L of runLedges(run)) if ((L.idx ?? null) === lid) return L;
  return null;
}

// `new Ledge(rect, f28, f29)` (OperatorNew(0x30) + 0x00542FC0) with a fresh id
export function newLedge(run, rect, f28, f29) {
  const n = run.vars.ledgeNextId ?? DYN_ID0;
  run.vars.ledgeNextId = n + 1;
  return new Ledge(rect, f28, f29, n);
}

// Area::AddLedge 0x00527530 on the run's area: appended (and to run.ledges, the same rect array)
export function addLedge(run, L) {
  runLedges(run).push(L);
  run.ledges.push([L.idx, L.rect]);
}

// [ORIG-BUG OB-64] Area::RemoveLedge 0x00527610 on the run's area: the entry taken out, the later ones moved down
export function removeLedge(run, L) {
  const lst = runLedges(run);
  const k = lst.findIndex((q) => q === L);
  if (k >= 0) lst.splice(k, 1);
  const j = run.ledges.findIndex((e) => e[1] === L.rect);
  if (j >= 0) run.ledges.splice(j, 1);
}

// the pets' XTSmartPtr<Ledge> members (goalledge.js)
export const SMART_FIELDS = ['f496C', 'f4BCC'];

// The Ledge's scalar deleting dtor (vslot 2): XSmartObject's dtor empties the XTSmartPtrs to it
// (the pets' +0x4960 / +0x4BC0); +0x367C (a plain pointer) dangles: its last rect is kept for
// toyphys (run.vars.deadLedges).
export function deleteLedge(run, L) {
  (run.vars.deadLedges ??= {})[L.idx] = [...L.rect];
  for (const s of [...run.area, ...run.crib]) {
    const b = s && s.pet ? s.pet.brain ?? null : null;
    if (!b) continue;
    for (const k of SMART_FIELDS) if ((b[k] ?? null) === L) b[k] = null;
  }
}
