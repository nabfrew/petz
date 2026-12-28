// The sprite searches the pet brain uses:
// the Match family, Host::GetHostList over the port's scene model (run.area = the current Area's
// Host list), and the CharacterSprite search / geometry vslots. Only the parts the ported brain
// calls are mirrored here.

export const CURSOR = 'cursor';      // g_CursorSprite 0x00643548
export const CASE = 'case';          // g_Case_ptr 0x00643E2C

export const M_ALL = 0, M_ANY = 1, M_NONE = 2;                       // EMatch (Match +0xC)
export const T_EQ = 0, T_GE = 1, T_LE = 2, T_NE = 3, T_NEAR10 = 4, T_NEAR20 = 5;   // ETest
const TYPE_PET = 0, TYPE_TOY = 6;                                     // EType (adj 0)
const CHRZ_CAT = 0, CHRZ_DOG = 1;                                     // EChrz (adj 1)
export const ADJ_N = 0x40;

export const F_SLOTS = 1, F_ALL = 2, F_OPEN = 4, F_AREAS = 8, F_CLEAR = 0x10;   // GetHostList flags
// PORT: the EOpen each toy-host DLL passes to Host::InitHost
const TOY_HOST_EOPEN = { 'Coal Bag': 1, 'Olive Treat Dish': 1, 'Circus Cannon': 3 };

const cdiv = (a, b) => Math.trunc(a / b);
const s32 = (v) => v | 0;
const isObj = (sp) => sp !== null && typeof sp === 'object';

export const isPet = (sp) => isObj(sp) && 'pet' in sp;                 // vslot 0x10 GetIsPetz
export const isMouse = (sp) => isObj(sp) && !!sp.mouse;                // vslot 0x1C (mice.js)
export const isToy = (sp) => isObj(sp) && 'toy' in sp;                 // vslot 0x20 GetIsToyz
export const isClot = (sp) => isObj(sp) && !!sp.vars && 'clot' in sp.vars;   // vslot 0x24 GetIsClot (clothes.js initClot)
// IsBasketLike (vslot 0x244): AlpoSprite 0x00520BB0. PORT: a toy may set vars.basket
export const isBasketLike = (sp) => isObj(sp) && !!((sp.vars || {}).basket);
const shouldBeDeleted = (sp) => !!((sp.vars || {}).delete);             // vslot 0x68

// AlpoSprite +0x3698 (a short). PORT: the port's ids are strings; a numeric id may be kept in s.sid
export const spriteId = (sp) => sp.sid ?? null;

// The adj values InitPetSprite 0x0054CF90 gives a pet (cached in s.vars.adj)
function petAdj(s) {
  const adj = new Array(ADJ_N).fill(-1);
  const chrz = s.pet.species === 1 ? CHRZ_CAT : CHRZ_DOG;
  adj[0] = TYPE_PET;
  adj[1] = chrz;
  adj[7] = chrz === CHRZ_CAT ? 0x10 : 0x12;
  adj[21] = 50; adj[22] = 0;               // the AlpoSprite ctor's end 0x0052055D
  s.vars.adj = adj;
  return adj;
}

// AlpoSprite::GetAdjValue 0x00520730 (vslot 0x18C). Props: the scene JSON's alpo (sceneanim initAlpo);
// a sprite without an array reads -1.
export function getAdj(sp, i) {
  if (isPet(sp)) return (sp.vars.adj || petAdj(sp))[i];
  const adj = (sp.vars || {}).adj;
  if (!adj) return -1;
  return i < adj.length ? adj[i] : -1;
}

// ------------------------------------------------------------------------------- the Match family
export class Match {                                // vtable 0x0059A790
  constructor(kind = M_ALL) { this.kind = kind; }
  test() { return true; }                           // Match::Test 0x0047C6E0
  // Match::ScreenAlpo 0x00545980
  screenAlpo(sp) {
    if (sp === null || shouldBeDeleted(sp)) return null;
    const t = this.test(sp, 0);
    if (this.kind === M_NONE) return t ? null : sp;
    return t ? sp : null;
  }
  // Match::CountMatch 0x00546700 / 0x00546750: entries whose ScreenAlpo is not NULL
  countMatch(lst) { return lst.filter((sp) => this.screenAlpo(sp) !== null).length; }
}

export class PetzMatch extends Match {              // Test 0x00454F40
  test(sp) { return isPet(sp); }
}

export class ToyzMatch extends Match {              // vtable 0x0059DB0C; Test 0x0053E1D0 GetIsToyz (vslot 0x20)
  test(sp) { return isToy(sp); }
}

export class ClotMatch extends Match {              // vtable 0x005A1DDC; Test 0x00561130 GetIsClot
  test(sp) { return isClot(sp); }
}

export class ChrzMatch extends Match {              // vtable 0x0059D534; Test 0x0052EBE0 GetIsChrz (vslot 0xC)
  test(sp) { return isPet(sp) || isMouse(sp); }
}

export class MiceMatch extends Match {              // vtable 0x0059A774; Test 0x0047C840 GetIsMice (vslot 0x1C)
  test(sp) { return isMouse(sp); }
}

export class ManyMatch extends Match {              // vtable 0x0059A87C
  getTestSize() { return 1; }
  // ManyMatch::ScreenAlpo 0x005467A0
  screenAlpo(sp) {
    const n = this.getTestSize();
    if (sp === null || shouldBeDeleted(sp)) return null;
    if (this.kind === M_ALL) {
      for (let i = 0; i < n; i++) if (!this.test(sp, i)) return null;
      return sp;
    }
    if (this.kind === M_ANY) {
      for (let i = 0; i < n; i++) if (this.test(sp, i)) return sp;
      return null;
    }
    if (this.kind === M_NONE) {
      for (let i = 0; i < n; i++) if (this.test(sp, i)) return null;
      return sp;
    }
    return null;
  }
}

export class AdjMatch extends ManyMatch {           // vtable 0x0059A85C
  constructor(kind = M_ALL, terms = []) {
    super(kind);
    this.adjs = []; this.tests = []; this.values = [];
    for (const t of terms) this.append(...t);
  }
  append(adj, test, value) { this.adjs.push(adj); this.tests.push(test); this.values.push(value); }   // 0x004C11A0
  getTestSize() { return this.adjs.length; }
  // AdjMatch::Test 0x00546AF0
  test(sp, i) {
    const a = getAdj(sp, this.adjs[i]), v = this.values[i];
    switch (this.tests[i]) {
      case T_EQ: return a === v;
      case T_GE: return a >= v;
      case T_LE: return a <= v;
      case T_NE: return a !== v;
      case T_NEAR10: return Math.abs(s32(a - v)) < 10;
      case T_NEAR20: return Math.abs(s32(a - v)) < 20;
      default: return false;
    }
  }
}

// ------------------------------------------------------------------------------- the Host tree
export class Host {
  constructor(children, eopen, slotted = false, owner = null) {
    this.children = children; this.eopen = eopen; this.slotted = slotted; this.owner = owner;
  }
}

// the root [0x00643AD0] = g_Oberon+0x10, the current Area
export const areaHost = (run) => new Host(run.area, 3, false, 'area');

// g_Case_ptr 0x00643E2C: the case wherever it is (the Adoption Center's run has none)
export const theCase = (run) => run?.case ?? run?.session?.case ?? null;

// sp's Host sub-object when it was InitHost'ed, else null;
// CASE: the case sprite's host (petcase.js Case: 10 slots, the door in 9)
export function hostOf(sp, run = null) {
  if (sp === null || sp === undefined) return null;
  if (sp === CASE) {
    const c = theCase(run);
    if (c === null) return null;
    sp = c.s;
  }
  if (!isObj(sp)) return null;
  if (isPet(sp) || isMouse(sp)) {                   // hold.js heldSlot (AttachSprite / DetachSprites)
    const v = (sp.vars ??= {});
    if (!('heldSlot' in v)) v.heldSlot = [null];
    return new Host(v.heldSlot, 3, true, sp);
  }
  const v = sp.vars || {};
  if ('hosted' in v) return new Host(v.hosted, v.eopen ?? TOY_HOST_EOPEN[sp.toy] ?? 3, v.slotted ?? false, sp);
  return null;
}

// Host::GetHostList 0x0053D220 (and its wrappers): -> the number of entries appended
export function getHostList(host, out, match, flags, run = null) {
  if (!(host instanceof Host)) {
    host = hostOf(host, run);
    if (host === null) return 0;
  }
  if (flags & F_CLEAR) { flags ^= F_CLEAR; out.length = 0; }
  const start = out.length;
  const kids = host.children;
  if (!kids || !kids.length) return 0;
  const sub = (child) => {
    const h = hostOf(child, run);
    if (h !== null) getHostList(h, out, match, flags, run);
  };
  const all = () => {
    for (let i = 0; i < kids.length; i++) {             // count re-read each pass
      const c = kids[i];
      if (c !== null) {
        if (match.screenAlpo(c) !== null) out.push(c);
        sub(kids[i]);
      }
    }
    return out.length - start;
  };
  if (flags & F_ALL) return all();
  if (flags & F_OPEN) {
    if (host.eopen === 1) {
      let i = kids.length - 1;
      while (i < kids.length && kids[i] === null) i += 1;    // PORT: stops at the end
      if (i >= kids.length) return out.length - start;
      const c = kids[i];
      if (match.screenAlpo(c) !== null) out.push(c);
      sub(c);
      return out.length - start;
    }
    if (host.eopen < 2) return 0;
    return all();
  }
  if (flags & F_AREAS) {
    if (host.eopen !== 3) return 0;
    return all();
  }
  if (host.slotted && (flags & F_SLOTS)) {
    for (const c of [...kids]) out.push(match.screenAlpo(c));
    return out.length - start;
  }
  for (const c of [...kids]) if (match.screenAlpo(c) !== null) out.push(c);
  return out.length - start;
}

// ------------------------------------------------------------------------------- the pet's vslots
const runOf = (b) => b.pet.run;

function resolveHost(b, host) {
  if (host === null || host === undefined) return null;
  if (host === CASE) return hostOf(CASE, runOf(b));
  return host instanceof Host ? host : hostOf(host, runOf(b));
}

// GetAllToys / MyGet1AlpoByAdj with host NULL: every pet directly in the area, then its Host list
function petsHeld(b, out, match) {
  const run = runOf(b);
  const pets = [];
  getHostList(areaHost(run), pets, new PetzMatch(M_ALL), 0, run);
  for (const p of pets) getHostList(hostOf(p, run), out, match, 0, run);
}

function allToysMatch(extra) {
  const m = new AdjMatch(M_ALL, [[0, T_EQ, TYPE_TOY], [2, T_NE, 0x10], [2, T_NE, 0x1C]]);
  if (extra) { m.append(2, T_NE, 0x21); m.append(8, T_LE, 0x63); }
  return m;
}

// CharacterSprite::GetAllToys 0x0052F780 (vslot 0x388) -> out
export function getAllToys(b, recurse = false, host = null, out = null, extra = false, append = false) {
  if (out === null) out = [];
  const run = runOf(b);
  const m = allToysMatch(extra);
  const tmp = [];
  const flags = recurse ? F_ALL : 0;
  if (host === null) {
    getHostList(areaHost(run), tmp, m, flags, run);
    petsHeld(b, tmp, m);
  } else {
    const h = resolveHost(b, host);
    if (h !== null) getHostList(h, tmp, m, flags, run);
  }
  if (!append) out.length = 0;
  for (const sp of tmp) if (sp !== null) out.push(sp);
  return out;
}

// CharacterSprite::MyGet1AlpoByAdj 0x0052F450 (vslot 0x384): one rand() when something matches
export function myGet1AlpoByAdj(b, recurse, host, ...terms) {
  const flat = terms.flat();
  const m = new AdjMatch(M_ALL);
  for (let i = 0; i < flat.length && flat[i] !== -1; i += 3) m.append(flat[i], flat[i + 1], flat[i + 2]);
  const run = runOf(b);
  const lst = [];
  const flags = recurse ? F_ALL : 0;
  if (host === null) {
    getHostList(areaHost(run), lst, m, flags, run);
    petsHeld(b, lst, m);
  } else {
    const h = resolveHost(b, host);
    if (h !== null) getHostList(h, lst, m, flags, run);
  }
  if (!lst.length) return null;
  return lst[(b.rng.rand() >> 2) % lst.length];
}

// CharacterSprite::GetOtherPetSprites 0x00531C50 (vslot 0x424) -> [any, out]
export function getOtherPetSprites(b, out = null, kind = -1) {
  if (out === null) out = [];
  const run = runOf(b);
  const m = kind === -1 ? new PetzMatch(M_ALL) : new AdjMatch(M_ALL, [[1, T_EQ, kind]]);
  const lst = [];
  getHostList(areaHost(run), lst, m, F_ALL, run);
  const me = b.pet.s;
  for (const sp of lst) if (sp !== me) out.push(sp);
  return [out.length !== 0, out];
}

// -- the case / shelf: run.case is a petcase.js Case when the run has one
// CharacterSprite::IsShelfHere0 0x0052ED60 (vslot 0x354): g_Case_ptr set and
// dynamic_cast<Area>(case->+0x3B68 host) == [0x00643AD0], the case is in the current area
export function isShelfHere(b) {
  const c = runOf(b).case ?? null;
  return c !== null && c.inArea();
}
// IsShelfMinimized0 0x0052ED30 (vslot 0x350): IsShelfHere0 and g_Case+0x3C68 (Case Size) == 0
export function isShelfMinimized(b) {
  if (!isShelfHere(b)) return false;
  return runOf(b).case.size === 0;
}

// IsSpriteInShelf1 0x0052ECA0 (vslot 0x34C): a mouse: its state == 1; else IsShelfHere0 and
// dynamic_cast<AlpoSprite>(sp->+0x3B68) == g_Case_ptr (a mouse: mice.js)
export function isSpriteInShelf(b, sp) {
  if (sp !== null && isMouse(sp)) return (sp.vars || {}).mouseState === 1;
  if (!isShelfHere(b) || !isObj(sp)) return false;
  return runOf(b).case.s.vars.hosted.some((q) => q === sp);
}

// g_CursorSprite's draw rect (+0x140): sceneanim.js SceneRun.cursorRect, put on the cursor
// (g_ShlGlobals+0x2F8 / +0x2FC) every frame by PetModule::DoDrawFrame 0x0056F3C0 (a 0-size rect)
export function cursorRect(b) {
  const r = runOf(b).cursorRect;
  return r ? [...r] : [0, 0, 0, 0];
}

// g_CursorSprite's draw point (XSprite::GetDrawPoint 0x0045D180: its rect's centre): this frame's cursor
export function cursorPoint(b) {
  const r = cursorRect(b);
  return [cdiv(r[0] + r[2], 2), cdiv(r[1] + r[3], 2)];
}

// XSprite::GetDrawPoint 0x0045D180
export const drawPoint = (sp) => [cdiv(sp.rect[0] + sp.rect[2], 2), cdiv(sp.rect[1] + sp.rect[3], 2)];

// The minimized-shelf stand-in: g_ShlGlobals+0x274 and +0x30 set -> g_Case_ptr's draw point, else
// g_Adpt_ptr 0x00643D94's, which nothing reaches: the case is never in the Adoption Center (+0x274 == 0)
const shelfIconPoint = (b) => drawPoint(runOf(b).case.s);

// CharacterSprite::GetSpriteLocation1 0x0052E630 (vslot 0x31C)
export function getSpriteLocation(b, sp) {
  if (sp === null) return [0, 0];                      // g_EmptySprite: its rect is empty (nothing asks about NULL)
  if (isSpriteInShelf(b, sp) && isShelfMinimized(b)) return shelfIconPoint(b);
  if (sp === CURSOR) return cursorPoint(b);
  return drawPoint(sp);
}

// CharacterSprite::GetDistanceToSprite1 0x0052E550 (vslot 0x318), rounded half up
export function getDistanceToSprite(b, sp) {
  const a = getSpriteLocation(b, sp), c = getSpriteLocation(b, b.pet.s);
  const dx = a[0] - c[0], dy = a[1] - c[1];
  const q = s32(dx * dx + dy * dy);
  if (q < 0) return 0;
  const d = Math.sqrt(q);
  if (d > 0) {
    const i = Math.trunc(d);
    return d - i < 0.5 ? i : i + 1;
  }
  return 0;
}

// CharacterSprite::GetSpriteDrawRect1 0x0052E920 (vslot 0x32C): NULL -> g_CursorSprite's rect
export function getSpriteDrawRect(b, sp) {
  if (sp === null) return [0, 0, 0, 0];                // g_EmptySprite
  if (sp === CURSOR) return cursorRect(b);
  if (isSpriteInShelf(b, sp) && isShelfMinimized(b)) {
    const [x, y] = shelfIconPoint(b);
    return [x - 10, y - 10, x + 10, y + 10];
  }
  return [...sp.rect];
}

// CharacterSprite::AmIOverlappingWithSprite1 0x0052F240 (vslot 0x374)
export function amIOverlappingWithSprite(b, sp) {
  const me = b.pet.s.rect, r = getSpriteDrawRect(b, sp);
  return r[0] < me[2] && r[1] < me[3] && r[2] > me[0] && r[3] > me[1];
}

export const controlSprite = (sp) => (sp.vars || {}).held ?? null;    // GetControlSprite +0x32FC (goalexec's _hold)

// GetSpriteHoldingThis 0x005267C0
function getSpriteHoldingThis(b, sp) {
  if (sp === CURSOR) return CURSOR;
  if (sp !== null && sp === (b.userGrabSprite ?? null)) return CURSOR;
  const run = runOf(b);
  const pets = [];
  getHostList(areaHost(run), pets, new PetzMatch(M_ALL), 0, run);
  for (const p of pets) if (controlSprite(p) === sp) return p;
  return null;
}

// GetSpriteHoldingSprite1 0x0052F180 (vslot 0x340): NULL -> NULL, else GetSpriteHoldingThis
export const getSpriteHoldingSprite = (b, sp) => (sp == null ? null : getSpriteHoldingThis(b, sp));

// CharacterSprite::GetWhatThisSpriteIsHolding1 0x0052F1A0 (vslot 0x344)
export function getWhatThisSpriteIsHolding(b, sp) {
  if (sp === CURSOR) return b.userGrabSprite ?? null;
  if (isObj(sp) && (isPet(sp) || isMouse(sp))) return controlSprite(sp);
  return null;
}

// AlpoSprite::GetIsBehind(q, true) 0x00521C00 (vslot 0x1BC): q after p in the area's host list
export function getIsBehind(run, p, q) {
  const lst = [];
  getHostList(areaHost(run), lst, new Match(), F_ALL, run);
  const i = lst.indexOf(p);
  return i >= 0 && lst.indexOf(q, i + 1) > i;
}

// the sprite whose Host list holds sp (searched, hosts inside hosts too: the port keeps no back pointer)
export function hostSpriteOf(b, sp) {
  const run = runOf(b);
  const todo = [...run.area, ...(run.crib || [])];
  const c = theCase(run);
  if (c?.s && !todo.includes(c.s)) todo.push(c.s);     // the case away: its shelf holds what it holds
  for (let i = 0; i < todo.length; i++) {
    const h = hostOf(todo[i], run);
    if (h === null) continue;
    if (h.children.some((c) => c === sp)) return todo[i];
    todo.push(...h.children.filter((c) => c !== null));
  }
  return null;
}

// the toy's behaviour object, for the virtuals its DLL overrides (null: nobody runs it here)
function toyBeh(run, sp) {
  if (!isToy(sp)) return null;
  if (run.props && run.props[sp.id] && run.props[sp.id] !== sp) {             // a shelf toy of another run: ids are per run
    if (run.session) for (const r of [run.session.cribRun, ...run.session.runs()]) if (r.toys.includes(sp)) return r.beh[sp.id] ?? null;
    return null;
  }
  return (run.beh ?? {})[sp.id] ?? null;
}

// GetNonGrabbableFlyingSprite (vslot 0x268): false but for the butterfly, the hermit crab and the desert tortoise
export const flying = (run, sp) => !!(toyBeh(run, sp) || {}).nonGrabbableFlying;

// AlpoSprite::GetSpeed 0x00520CC0 (vslot 0x280): the double +0x3BD8. Three toys' DLLs answer a constant: the butterfly and
// Surprise's bubble 1.0, the red toy car 10.0 (their class's getSpeed)
export function getSpeed(run, sp) {
  if (sp === CURSOR) return (run?.session || run)?.cursorSpriteState?.vars.s3BD8 ?? 0.0;   // cursorsprite.js getSpeed; not made yet: 0
  if (!isObj(sp)) return 0.0;
  const b = toyBeh(run, sp);
  return b && b.getSpeed ? b.getSpeed(run, sp) : Number((sp.vars || {}).s3BD8 ?? 0.0);
}

// CharacterSprite::IsSpriteInStrongContainer1 0x0052EF40 (vslot 0x360): where nobody can get at it. NULL, or held by a
// pet: false. A mouse: its state is 1. Else true when it can neither be grabbed (+0x3667) nor is a flying sprite; in the
// minimized shelf; rooted; an ornament (adj 2 == 10) that does not hang on the tree (+0x3C74); in a host that is not an
// Area and whose EOpen is 0, or in any such host when this pet's own adj 2 is 0x10, a hole (never: 0x0052F088 asks
// `this`, not the host) [ORIG-BUG OB-390]. No draws.
export function isSpriteInStrongContainer(b, sp) {
  if (sp == null) return false;
  if (isPet(getSpriteHoldingThis(b, sp))) return false;
  const d = isObj(sp), v = (d && sp.vars) || {};
  if (isMouse(sp)) return v.mouseState === 1;
  // GetGrabable: CursorSprite's ctor (0x00533442) and those of the props (Sprite_Prop 0x00563BB6, ...) clear +0x3667
  if (!(v.f3667 ?? (sp !== CURSOR && (!d || isPet(sp) || isToy(sp)))) && !flying(runOf(b), sp)) return true;
  const host = d ? hostSpriteOf(b, sp) : null, c = runOf(b).case ?? null;
  if (c !== null && host === c.s && isShelfMinimized(b)) return true;
  if (v.rooted || (d && getAdj(sp, 2) === 10 && !v.s3C74)) return true;
  return host !== null && (hostOf(host, runOf(b)).eopen === 0 || getAdj(b.pet.s, 2) === 0x10);
}

// CharacterSprite::IsSpriteInContainer1 0x0052EEA0 (vslot 0x35C)
export function isSpriteInContainer(b, sp) {
  if (!isObj(sp)) return false;
  const h = getSpriteHoldingThis(b, sp);
  if (isObj(h) && isPet(h)) return false;
  const owner = hostSpriteOf(b, sp);
  if (owner !== null && !isPet(owner)) return true;
  return !!((sp.vars || {}).rooted);
}

// Area +0x674 (GetLairList): the scene's Sprite_Lair sprites in creation order
export function lairList(run) {
  if (!run) return [];
  if (run.user) return run.user.lairs(run);
  const out = [];
  for (const sp of run.sc.sprites ?? []) {
    if (String(sp.class ?? '').includes('Sprite_Lair')) {
      const p = run.props[sp.id] ?? run.area.find((q) => q.id === sp.id) ?? null;
      if (p !== null) out.push(p);
    }
  }
  return out;
}
