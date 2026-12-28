// The travel scenes' host characters: a pet (the breed's scripts and brain, the area DLL's LNZ with
// its costume) made by DownloadArea::CreateHostCharacter 0x00529AC0 from the area's SpawnHost.
import { ownEvent, parseEvents } from './banner.js';
import './petbrain.js';                // (first: it asks for installHost below)
import { GoalToken, cDiv, cRem, rand2, percentChance } from './goalmanager.js';
import { planTail, rewardAndSucceed } from './goalexec.js';
import { horizonAt } from './toybeh/_foley.js';
import { PetSprite } from './petsprite.js';
import { PetDrawer, makeColorTables, lnzBreedKey } from './pet.js';
import { NewPet, identHash, timeNow } from './petinit.js';
import { clothesHooks } from './clotheshooks.js';
import { BREED_INIT } from './breedinit.js';
import { loadScpFor } from './scriptvm.js';
import { brainTables } from './petbrain.js';
import * as SS from './spritesearch.js';
import { postPhoto } from './shell.js';
import * as hold from './hold.js';

export const EMPTY = null;          // g_EmptySprite
export const CURSOR = 'cursor';     // g_CursorSprite

export const GOAL_HOST_PASS_THROUGH = 0x2B;
export const PLAN_DROP_ZONE = 0x17;
export const PLAN_GO_TO_OPEN_AREA = 0x21;
const PLAN_GO_TO_SPRITE = 0x23;
const PLAN_METASCRIPT = 0x36;

// breed class id (RCDATA 1003 of each breed DLL) -> the breed's LNZ (its scripts, sounds, tables)
export const BREEDS = {
  0x3E8: 'Catz/B+W_Shorthair/LNZ/BW.lnz', 0x3E9: 'Catz/Calico/LNZ/CA.lnz',
  0x3EA: 'Catz/Orange_Shorthair/LNZ/OS.lnz', 0x3EB: 'Catz/Persian/LNZ/PE.lnz',
  0x3EC: 'Catz/Siamese/LNZ/SI.lnz', 0x3ED: 'Catz/Maine_Coon/LNZ/MC.lnz',
  0x3EE: 'Catz/Tabby/LNZ/TA.lnz', 0x3EF: 'Catz/Chinchilla_Persian/LNZ/RD.lnz',
  0x3F0: 'Catz/Alley_Cat/LNZ/AC.lnz', 0x3F1: 'Catz/Russian_Blue/LNZ/RB.lnz',
  0x3F2: 'Dogz/Bulldog/LNZ/BD.lnz', 0x3F3: 'Dogz/Chihuahua/LNZ/CH.lnz',
  0x3F4: 'Dogz/Great_Dane/LNZ/GD.lnz', 0x3F5: 'Dogz/Mutt/LNZ/MT.lnz',
  0x3F6: 'Dogz/Scottie/LNZ/SC.lnz', 0x3F7: 'Dogz/Dalmatian/LNZ/DA.lnz',
  0x3F8: 'Dogz/Poodle/LNZ/PO.lnz', 0x3F9: 'Dogz/Sheepdog/LNZ/SD.lnz',
  0x3FA: 'Dogz/Dachshund/LNZ/DH.lnz', 0x3FB: 'Dogz/Labrador/LNZ/LB.lnz',
};

const crand = (rng, n) => (rng.rand() >> 2) % n;

// 'mt-arabhost.lnz' -> 'MT-ARABHOST.lnz' (the area DLL's LNZ resource)
export function lnzResource(lnz) {
  const stem = lnz.toLowerCase().endsWith('.lnz') ? lnz.slice(0, -4) : lnz;
  return `${stem.toUpperCase()}.lnz`;
}

// Everything a host needs loaded before the DLL code makes it synchronously: per entry of the scene
// module's HOSTS (dog and cat), the PetDrawer of the area LNZ (seed +0x3E14 = 0), every BDT group of
// its library, the breed's SCP and brain tables, and the banner events.  run.hostKits: lnz -> kit.
export async function loadHostKits(io, run, hosts) {
  const pio = {
    ...io,
    manifest: io.manifest ?? await io.fetchJson('manifest.json'),
    palette: io.palette ?? await io.fetchJson('palette.json'),
    exeTables: io.exeTables ?? await io.fetchJson('exe_tables.json'),
  };
  const colors = makeColorTables(pio.palette);
  const bdts = new Map();
  run.hostKits = new Map();
  for (const [breed, lnz, bevent] of hosts) {
    if (!pio.manifest[BREEDS[breed].split('/').slice(0, -1).join('/')]) continue;   // PORT: of the game that is not installed
    const path = `Area/${run.name}/LNZ/${lnzResource(lnz)}`;
    const breedLnz = BREEDS[breed];
    const pd = await PetDrawer.create(pio, path, { seed: 0, randSeed: 1, colors,
      textureDirs: [breedLnz.split('/').slice(0, -2).join('/')], breed: lnzBreedKey(breedLnz) });
    await clothesHooks.preloadLnzKits(pio, pd.L);       // its costume (makeHostPet is synchronous)
    // every BDT of the pet's ballz libraries (bdts: path -> buffer, shared by the hosts)
    const groups = new Map();
    await Promise.all(pd.bdtPaths().map(async ([g, p]) => {
      if (!bdts.has(p)) bdts.set(p, await pio.fetchBuf(p));
      groups.set(g, bdts.get(p));
    }));
    const scp = await loadScpFor(pio, breedLnz, pd.xb.species, hostOwnScp(breedLnz.split('/').slice(0, 2).join('/')));
    const tables = await brainTables(pio, breedLnz);
    const txt = new TextDecoder('latin1').decode(await pio.fetchBuf(`Area/${run.name}/TXT/${bevent.replace(/\.txt$/i, '').toUpperCase()}.txt`));
    run.hostKits.set(lnz, { pd, getBdt: (g) => groups.get(g), scp, tables, breedLnz, events: parseEvents(txt) });
  }
}

// GetNewSessionID(3000) 0x00526690
function newSessionId(run) {
  if (run.session) return run.session.newSessionId(3000);         // the adopted pets' LoadInfo ids too
  const used = [...run.area, ...run.crib].filter((p) => 'pet' in p).map((p) => SS.spriteId(p));
  let i = 3000, changed = true;
  while (changed) {
    changed = false;
    for (const u of used) if (u === i) { i += 1; changed = true; }
  }
  return i;
}

// DownloadArea::CreateHostCharacter 0x00529AC0; dog / cat = [breed, lnz, bevent, key, flag].
// -> the host's Brain or null
export function createHostCharacter(run, dog, cat) {
  if (run.session?.shl?.f384) return null;            // "No Hosts in Scene"
  const lst = [];
  SS.getHostList(SS.areaHost(run), lst, new SS.PetzMatch(SS.M_ALL), 0, run);
  if (lst.length > 2) return null;
  if (crand(run.rng, 100) < 0x55) return null;
  if (crand(run.rng, 100) < 0x55) return null;
  const product = run.st.product ?? 2;
  const useDog = product === 1 || (product === 2 && crand(run.rng, 100) < 0x32);
  const [, lnz, , key, flag] = useDog ? dog : cat;
  const sid = newSessionId(run);
  const b = makeHostPet(run, lnz, flag);
  b.pet.s.sid = sid;
  b.hostInfoKey = key;
  b.f3E14 = 0;
  b.f3E18 = 1;
  b.bio[8].setVal(100);
  const events = run.hostKits.get(lnz).events;
  b.bevents = events;                                // +0x3650 (count +0x3654)
  b.gm.setGoalProcessing(false);
  b.f3E10 = 0;
  b.f39AC = (b.f39AC ?? 0) | 0x200;
  b.pet.s.vars.f39AC_200 = true;                      // (the Paint Can brush in the screen saver reads it there)
  b.f32A0 = 0;
  b.f4913 = 1;
  b.ev('fudger.setAimOff', 0xE18, 1);                 // +0xE4C
  b.setFudgerNow(0xE18, 0);
  b.ev('fudger.setAimOff', 0xED0, 1);                 // +0xF04
  b.setFudgerNow(0xED0, 0);
  b.bio[8].setVal(100);
  b.moveAlpoToHere();
  switchToNewEnvironment(b);
  if (!b.gm.processing) b.gm.processing = true;        // the byte itself
  const i = crand(run.rng, events.length);
  run.event(b.pet.s, 'banner', events[i].text);       // s_BEvent; PostMessage(0x85D, ...)
  ownEvent(run, events, i);
  return b;
}

// False: the script file InitBreedSprite names is not there, so the host has only the species' scripts (LoadScripts
// 0x004584C0 goes on without the child).  The Siamese's asks for "\\PtzFiles\\cat\\si\\sb.scp" (0x100011A9; its InitPet
// 0x1000112A has si.scp); the other nine name their own.  [ORIG-BUG OB-493]
function hostOwnScp(key) {
  const { initBreedSprite: h, initPet: p } = BREED_INIT[key];
  return h.scp[1].toLowerCase() === p.scp[1].toLowerCase();
}

// The breed DLL's InitBreedSprite (vslot 0x440): female % = flag ? 100 : 0
export function hostFemalePct(key, flag) {
  const e = BREED_INIT[key].initBreedSprite;
  if (e === null) throw new Error(`${key}: no InitBreedSprite (the exe's is empty)`);
  const f = e.female;
  return Array.isArray(f) ? (flag ? f[2] : f[3]) : f;
}

// DLLNew + InitBreedSprite: petsprite.js's pet with a Brain, initialised as a new pet by
// petinit.js
function makeHostPet(run, lnz, flag) {
  const kit = run.hostKits.get(lnz);
  const n = run.hostCount ?? 0;
  run.hostCount = n + 1;
  const key = kit.breedLnz.split('/').slice(0, 2).join('/');
  const np = new NewPet(key, hostFemalePct(key, flag), { host: true, lnzSeed: 0, fur: 'lnz', raw: false });
  // XGUID_Create(li + 0x320) 0x00529D50: UuidCreate, no draw (PORT: a hash)
  np.li = { guid: identHash(`host:${run.name}:${timeNow(run)}:${n}`) };
  const ob = run.session, info = ob ? ob.downloads.petz.find((d) => d.module === key) : null;
  if (ob) np.cls = info.id;
  const pet = new PetSprite(run, kit.pd, kit.getBdt, kit.scp, [], [0, 0], `host:${n}`, kit.tables,
    { breed: kit.breedLnz, host: true, newpet: np, start: false });
  run.beh[pet.s.id] = pet;
  run.props[pet.s.id] = pet.s;
  const b = pet.brain;
  np.finish(b);
  pet.vm.sprite = pet;
  b.start();                                           // InitPetSprite's tail, with its PetzInfo there: the door reads +0x1C
  b.host = null;
  if (ob) {
    b.f39AC = info.flags;                              // the LoadInfo's (+0x314)
    b.noSave = true;                                   // (0x200, set by the caller: ~PetSprite 0x0054C91D)
    (pet.s.dlinks ??= []).push(() => ob.petFreed(b));
  }
  return b;
}

// PetSprite::GetHaulToPoint 0x0051D380 (vslot 0x944)
function getHaulToPoint(b) {
  const [L, T, R, B] = b.pet.run.playpen;
  const x = cRem(b.rng.rand() >> 2, R - L - 100) + L + 50;
  const y = cRem(b.rng.rand() >> 2, B - T - 100) + T + 50;
  return [x, y];
}

// PetSprite::SwitchToNewEnvironment 0x0051B700 (vslot 0x918)
export function switchToNewEnvironment(b) {
  if (b.f3E10) { b.enterBackyard(); return; }
  b.resetPet();
  b.f4908 = getHaulToPoint(b);
  const run = b.pet.run;
  const [L, T, , B] = run.playpen;
  const y = rand2(b, horizonAt(run, L, T), B);
  b.setDrawPoint(L - 500, y);
  b.f492C = 0xE;
}

// The area's smart pointer to its host (+0x90C): emptied when the pet is freed (SceneRun.fixShouldIBeDeleted)
export function dismissOnDelete(run, b, field = 'h918') {
  (b.pet.s.dlinks ??= []).push(() => { if (run.vars[field] === b) run.vars[field] = null; });
}

// The area DLLs' DismissHost (vslot 0x138), from their RealExitArea
export function dismissHost(run, came = 'h924', save = false) {
  const b = run.vars.h918;
  if (b == null) return;
  if (save) b.areaSetHostCharacterInfo();
  else b.detachSprites(5, 0x29A);
  b.setShouldIBeDeleted();
  postPhoto(run);
  run.vars.h918 = null;
  run.vars[came] = false;
}

// SpawnHost's tail: DeleteAllGoalsBeyondIndex(-1, 0), AddGoal(HostPassThrough 0x2B, 0x63, sp1, sp2)
export function addHostGoal(b, sp1 = EMPTY, sp2 = EMPTY) {
  b.gm.deleteAllGoalsBeyondIndex(-1, false);
  b.gm.addGoal(new GoalToken(GOAL_HOST_PASS_THROUGH, 0x63, sp1, sp2, -1, -1, -1));
}

// SpawnHost's gift: DLLNew + InitToy(1, NULL), MoveAlpoToHere, the host's AttachSprite(toy,
// MapFromUBall(3), 0, -1, 0, 1, 0) (the toy rides at its mouth: hold.js), the toy's SetUsed(host)
export function giveGift(run, b, name) {
  const t = run.makeToy(name);
  hold.moveAlpoToHere(run, t, -1);
  b.attachSprite(t, b.mapFromUBall(3), 0, -1, null, 1, 0);
  hold.setUsed(run, t, b.pet.s);
  return t;
}

// -- the brain side
class HostMixin {
  // PetSprite::AmIHostChar 0x0054C410 (vslot 0x92C): +0x3E18
  amIHostChar() {
    const v = this.f3E18 ?? (this.pet?.hostChar ?? 0);
    return !!v;
  }

  // PetSprite::GetAnyOffEdgePoint 0x0051E640 (vslot 0x980)
  getAnyOffEdgePoint(sp) {
    const o = sp === null || sp === undefined || sp === this.sprite ? this : sp.pet.brain;
    const y = o.getSpriteLocation1(o.sprite)[1];
    const [L, , R] = this.pet.run.playpen;
    if (percentChance(this, 0x32)) return [L - 2 * o.f3E08, y];
    return [R + 2 * o.f3E08, y];
  }

  // +0x4AF0 vslot 0x38
  targetSpriteVslot38(x, y) { this.f4AF0.place(x, y); }

  // g_CurrentArea vslot 0xBC SetHostCharacterInfo(pet): the travel DLLs save the PetzInfo *pointer*
  // under the info key, which nothing reads. PORT: 0  [ORIG-BUG OB-281]
  areaSetHostCharacterInfo() {
    const key = this.hostInfoKey ?? null, ob = this.pet.run.session ?? null;
    this.ev('area.setHostCharacterInfo', key);
    if (ob !== null && key !== null) ob.reg.set(key, 0);
  }
}

const OVERRIDES = ['amIHostChar', 'getAnyOffEdgePoint', 'targetSpriteVslot38', 'areaSetHostCharacterInfo'];

// GoalHostPassThrough::Execute 0x004DE4D0
export function goalHostPassThroughExecute(b, g) {
  g.f139 = 1;
  if (g.status === 0) {
    const s = g.f3C;
    if (s === 0) g.pt.plan = PLAN_GO_TO_OPEN_AREA;
    else if (s === 1) { g.pt.plan = PLAN_DROP_ZONE; g.pt.sp1 = g.p1; g.pt.a28 = 1; }
    else if (s === 2) { g.pt.plan = PLAN_METASCRIPT; g.pt.sp1 = g.p2; g.pt.a28 = 0x18E; g.pt.a2c = 1; g.pt.a30 = 0; }
    else if (s === 3) {
      b.f4B80 = b.getAnyOffEdgePoint(b.sprite);
      b.targetSpriteVslot38(b.f4B80[0], b.f4B80[1]);
      g.pt.sp1 = b.f4AF0;
      b.f4B9A = 1;
      g.pt.plan = PLAN_GO_TO_SPRITE;
      g.pt.a28 = b.f3E08;
    }
    return;
  }
  if (g.status === 3) {
    if (g.f3C >= 3) { g.status = 5; return; }
    if (g.f3C === 0 && crand(b.rng, 100) < 0x32) g.f3C = 3;
    else g.f3C += 1;
    g.status = 0;
    b.gm.updateGoals();
    return;
  }
  if (g.status === 4) g.status = 5;
}

// PlanGoToOpenArea::Execute 0x004F91D0 (plan 0x21)
export function planGoToOpenArea(b, pt) {
  const before = pt.plan;
  if (pt.status === 0) pt.status = 1;
  const s = pt.step;
  if (s === 0) {
    b.resetLocomoteVariables0();
    b.f3D76 = 1;
    const [L, T, R, B] = b.pet.run.playpen;
    const cy = cDiv(B - T, 2) + T;
    const y = rand2(b, cy - 0x64, cy + 0x64);
    const cx = cDiv(R - L, 2) + L;
    const x = rand2(b, cx - 0x64, cx + 0x64);
    b.locomoteToPoint2(x, y);
  } else if (s === 4) {
    rewardAndSucceed(b);
    return;
  }
  planTail(b, pt, before);
}

// PlanDropZone::Execute 0x004F6370 (plan 0x17)
export function planDropZone(b, pt) {
  const before = pt.plan;
  if (pt.status === 0) {
    pt.status = 1;
    if (pt.a28 === 1) { b.gm.setupGoToStep(pt, 4); return; }
  }
  const s = pt.step;
  if (s === 0) {
    pt.goto = 8;
    b.resetLocomoteVariables0();
    b.f3D60 = cDiv(b.f3E08, 3);
    b.f3D75 = 0;
    b.locomoteToPoint2(b.f4B80[0], b.f4B80[1]);
  } else if (s === 1) {
    if (b.getSpriteHoldingSprite1(pt.sp1) !== b.sprite) { b.gm.planFailure(); return; }
    if (pt.stepTicks14 >= 10) { b.gm.setupGoToStep(pt, 4); return; }
  } else if (s === 4) {
    pt.goto = 8;
    // sp1 g_EmptySprite (no gift; merged with NULL here): never the control sprite -> failure
    if (pt.sp1 === EMPTY || !b.amIAttachedToSprite1(pt.sp1)) { b.gm.planFailure(); return; }
    b.dropSprite2(0x4E, null);
  } else if (s === 8) {
    rewardAndSucceed(b);
    return;
  }
  planTail(b, pt, before);
}

// Called by petbrain.js, which may run before this module has (the two import each other): then it waits.
var waiting;   // (var: there before this module has run)
var ready;
export function installHost(cls, registries = {}) {
  if (!ready) { waiting = [cls, registries]; return; }
  const proto = cls.prototype;
  const src = HostMixin.prototype;
  for (const k of Object.getOwnPropertyNames(src)) {
    if (k === 'constructor') continue;
    if (OVERRIDES.includes(k) || !(k in proto)) Object.defineProperty(proto, k, Object.getOwnPropertyDescriptor(src, k));
  }
  const { PLANS: pl, GOAL_EXECUTES: ge } = registries;
  if (pl) Object.assign(pl, { [PLAN_GO_TO_OPEN_AREA]: planGoToOpenArea, [PLAN_DROP_ZONE]: planDropZone });
  if (ge) Object.assign(ge, { [GOAL_HOST_PASS_THROUGH]: goalHostPassThroughExecute });
}

ready = true;
if (waiting) installHost(...waiting);
