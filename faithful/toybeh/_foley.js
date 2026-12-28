// AlpoSprite::PlayFoleySound and the other exe sound / surface helpers the toy DLL code calls.
// Logging: toy-bank sound = run.sound(t, idx, loop, vol, a, b); global bank (s_Sound) =
// run.event(t, 'sound_global', idx); XSoundStopAll = run.event(t, 'sound_stop_all').
import { getDrawPoint } from '../scenebeh/_engine.js';
import { hostedSetDirty } from '../hold.js';

const cdiv = (a, b) => Math.trunc(a / b);

// AlpoSprite::PlaySoundIndex (vslot 0x2A8) 0x00522E60: the toy's own bank, no rand().
export function playSoundIndex(run, t, idx, loop = false, vol = 100, a = 0, b = 0) { run.sound(t, idx, loop, vol, a, b); }

const globalSound = (run, t, idx) => run.event(t, 'sound_global', idx);   // 0x00523426

// DownloadArea ctor 0x00528800: ESurface -> surface-adjective table +0x8CC.
export const SURFACE_TABLE = [0, 1, 2, 0, 0, 0, 5, 0, 0, 0, 0, 1, 3, 0, 0, 0];

function clampPoint(run, x, y) {   // DownloadArea::GetSurfaceAt 0x00528980's clamp
  const [L, T, R, B] = run.surface.pp;
  x = Math.min(Math.max(x, L), R);
  y = Math.min(Math.max(y, T), B);
  if (x === R) x -= 1;
  if (y === B) y -= 1;
  return [x, y];
}

// area vslot 0x64 GetSurfaceAt (Area: 0)
export function surfaceAt(run, x, y) {
  if (!run.surface) return 0;
  [x, y] = clampPoint(run, x, y);
  const srf = run.surface.srf, c = srf.cellSize;
  return srf.map[cdiv(y, c) * srf.cols + cdiv(x, c)];
}

// area vslot 0x68 GetSurfaceAdjAt: DownloadArea 0x005291A0 (Area 0x00526F10: 3)
export function surfaceAdjAt(run, x, y) {
  if (!run.surface) return 3;
  const k = SURFACE_TABLE[surfaceAt(run, x, y)];
  if (k === 3) return 0;
  if (k === 1 || k === 2 || k === 4) return 1;
  return k === 5 ? 2 : 3;
}

// area vslot 0x6C GetHorizonAt: DownloadArea 0x00528A30 (Area 0x00526F20: 0)
export function horizonAt(run, x, y) {
  if (!run.surface) return 0;
  const [L, , R] = run.surface.pp;
  x = Math.min(Math.max(x, L), R);
  if (x === R) x -= 1;
  return run.surface.srf.horizon[cdiv(x, run.surface.srf.cellSize)];
}

// area vslot 0x74 GetSmoothHorizonAt: DownloadArea 0x00528B50 / SurfaceMap::ComputeSmoothHorizon
// 0x00567740 (unsigned mean of the column horizons); Area 0x00526F40: 0
export function smoothHorizonAt(run) {
  if (!run.surface) return 0;
  const srf = run.surface.srf, n = srf.cols;
  if (n === 0) return 0;
  let tot = 0;
  for (let i = 0; i < n; i++) tot = (tot + srf.horizon[i]) >>> 0;
  return Math.floor(tot / n) | 0;
}

// area vslot 0xA4 GetWorldBoundary: Area 0x00527C50 = playpen +- 200, then the Area DLL's override
// (left, top, right added).
const WORLD_GROW = { Beach: [0, -1000, 0], South_Seas_Island: [0, -1000, 0], Arabia: [0, -1000, 0],
  Snow_Scene: [0, -1000, 0], Gypsy_Circus: [0, -1000, 0], Adoption_Center: [0, -1000, 0],
  Back_Yard: [0, -1000, 0], Wild_West: [-200, -1000, 200] };
export function worldBoundary(run) {
  const [L, T, R, B] = run.playpen;
  if (run.session && run.session.current === null) return [...run.session.startRect];   // the areas made at a session's start (0x005225A7)
  const [dl, dt, dr] = run.user ? run.user.grow : WORLD_GROW[run.name] ?? [0, 0, 0];   // (Area_Editor's, or an area of the exe)
  return [L - 200 + dl, T - 200 + dt, R + 200 + dr, B + 200];
}

// AlpoSprite::ClipToPlaypen (vslot 0x20C) 0x00522540.  PORT: host taken to be an Area, not the case.
// A toy class overriding vslot 0x20C (the Auto-Rolling Ball) has clipOverride: it runs instead.
export function clipToPlaypen(run, t, bounds = null) {
  const b = run.beh ? run.beh[t.id] : undefined;
  if (b && typeof b.clipOverride === 'function') { b.clipOverride(run, t); return; }
  const v = t.vars;
  // held by a pet, or hosted by a toy (a box, the Wicker Basket and the pet in it): its host is no Area
  if (v.clipable === false || (v.hostPet ?? null) !== null || (v.host_toy ?? null) !== null || v.in_case) return;   // 0x00522580: only with an Area for a host
  const [bl, bt, br, bb] = bounds ?? worldBoundary(run);      // (bounds: the case's, g_ShlGlobals+0x2AC)
  const r = [...t.rect];
  const g = v.s3BB4 || [0, 0, 0, 0];
  const grab = g.some((x) => x !== 0) ? [...g] : [...t.rect];
  const cx0 = cdiv(r[0] + r[2], 2), cy0 = cdiv(r[1] + r[3], 2);
  let moved = false, d;
  if (r[2] > br) { d = br - r[2]; r[0] += d; r[2] += d; moved = true; }
  if (r[3] > bb) { d = bb - r[3]; r[1] += d; r[3] += d; moved = true; }
  if (r[0] < bl) { d = bl - r[0]; r[0] += d; r[2] += d; moved = true; }
  if (r[1] < bt) { d = bt - r[1]; r[1] += d; r[3] += d; moved = true; }
  if (!moved) return;
  t.rect = r;
  v.moved = true;                            // 0x005226C7, then SetDirty(true) 0x005226D9
  if ((v.hostPet ?? null) === null) t.xsDirty = t.xsWhole = true;
  if (grab.some((x) => x !== 0)) {
    const dx = cdiv(r[0] + r[2], 2) - cx0, dy = cdiv(r[1] + r[3], 2) - cy0;
    v.s3BB4 = [grab[0] + dx, grab[1] + dy, grab[2] + dx, grab[3] + dy];
  }
}

// AlpoSprite::SetDrawRect (vslot 0x2C) 0x005221C0
export function setDrawRect(run, t, r, clip = true) {
  t.vars.moved = true;                       // +0x3BD0
  t.vars.s3BB4 = [0, 0, 0, 0];
  t.rect = [...r];
  hostedSetDirty(run, t, true);              // AlpoSprite::SetDirty 0x00521E90: to its host sprite
  if (clip) clipToPlaypen(run, t);           // (not while it has no host yet)
}

// AlpoSprite::PlaySurfaceContactSound (vslot 0x2B0) 0x00523500
export function playSurfaceContactSound(run, t) {
  if (!(run.session ?? run).alpoSoundInit) return;
  const [x, y] = getDrawPoint(t);
  const k = surfaceAdjAt(run, x, y);
  if (k === 0) globalSound(run, t, ((run.rand() >> 2) % 7) + 0x4F);
  else if (k > 0 && k <= 2) globalSound(run, t, ((run.rand() >> 2) % 7) + 0x48);
}

const F8 = { 0: [3, 0x2A], 1: [3, 0x1D], 2: [6, 10], 3: [8, 0x32], 4: [3, 0x1D] };
const F10 = { 0: [4, 0x23], 1: [7, 0x10], 2: [5, 0], 3: [2, 0x30], 4: [7, 0x10] };
const F11 = { 0: [3, 0x2D], 1: [3, 0x20], 2: [6, 10], 3: [4, 0x3A], 4: [3, 0x20] };
const F13 = { 0: [3, 0x27], 1: [3, 0x17], 2: [5, 5], 3: [2, 0x32], 4: [3, 0x17] };
const GROUP = { 8: F8, 10: F10, 17: F10, 19: F10, 21: F10, 11: F11, 12: F11, 23: F11, 13: F13 };
const FDEF = { 0: [2, 0x1A], 1: [2, 0x1A], 2: [2, 0x1A], 3: [2, 0x30], 4: [2, 0x1A],
  15: [null, 0x3E], 16: [null, 0x3F], 17: [4, 0x41], 18: [null, 0x40], 19: [null, 0x45], 20: [null, 0x46], 21: [null, 0x47] };

// AlpoSprite::PlayFoleySound(EFoleySound, EFlavor) (vslot 0x2AC) 0x00522EC0.
// PORT: s_SoundInit is process-global in the original; here per SceneRun, clear at start.
export function playFoleySound(run, t, kind, flavor) {
  (run.session ?? run).alpoSoundInit = true;                  // s_SoundInit 0x00643238: process-global
  if (kind === 1) playSurfaceContactSound(run, t);            // vslot 0x2B0
  if (flavor === -1) flavor = t.vars.adj[7];                  // vslot 0x18C
  const table = GROUP[flavor] || FDEF;
  const e = Object.prototype.hasOwnProperty.call(table, kind) ? table[kind] : null;
  if (!e) return;
  const [n, base] = e;
  if (table === FDEF && (kind === 17 || kind === 18)) run.event(t, 'sound_stop_all');
  globalSound(run, t, n === null ? base : ((run.rand() >> 2) % n) + base);
}
