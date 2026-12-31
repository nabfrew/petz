// The carrying case, its pet door and how a pet comes out of it: Transcribed from Petz 4.exe (VAs):
//   Sprite_Case  ctor 0x0055C150, InitCase 0x0055C6C0, FixRects 0x0055D9F0, RunUpdate 0x0055D310,
//                Draw 0x0055F200, AreaMoveCode 0x0055E4B0, PickLoadPetz 0x0055E620, LoadPetz 0x0055E9E0,
//                RunClicks 0x0055CE30, PickPetz 0x0055E650
//   Sprite_Door  ctor 0x00561A60, InitDoor 0x00561BD0, RunUpdate 0x00561F50, FixRects 0x00562230,
//                SetOpen 0x00562570, SetDone 0x005624C0, MoveAlpoInside 0x00562210, Draw 0x005626A0,
//                RunClicks 0x00561DA0
//   states       StatePreExitPetDoor 0x004A15B0 (0xE), StateWaitBehindPetDoor 0x004A22E0 (0xF),
//                StateExitPetDoor 0x004A2DC0 (0x10)
//   PetModule    CheckForPetToComeOut 0x0056EC60 and its helpers 0x0056E600..0x0056EAE0
//
// A state is `stateX(b, enter, exit)` as in petbrain.js; STATES is merged into petbrain's.
// What Brain lacks is in `CaseMixin` (installCase fills only what the Brain class does not have). Every rand() is `(rand() >> 2) % n` on the run's shared MsvcRand, in the
// original's order.
import { alpoRunAlways } from './scenebeh/_engine.js';
import { globalEvent, isPure, ownEvent, petEvents } from './banner.js';
import { loadFilmstrip } from './filmstrip.js';
import { FilmPlayer, initAlpo } from './sceneanim.js';
import { clipToPlaypen, playFoleySound } from './toybeh/_foley.js';
import { runClicks as grabRunClicks } from './toybeh/_grab.js';
import { xcursor } from './cursorsprite.js';
import { doDefaultPhysics, do2DPhysics, area2d, initVars } from './toyphys.js';
import * as SS from './spritesearch.js';
import * as hold from './hold.js';
import { BREED_INIT } from './breedinit.js';
import { ShlGlobals, postPhoto } from './shell.js';
import { pickArea } from './gotomenu.js';
import * as CS from './caseshelf.js';
import { buttonText, petName } from './textdraw.js';
import { setDirtyRect } from './xstage.js';
import { confirmAndLoad } from './petimport.js';
import { cstr } from './adoption.js';
import { percentChance, rand2, GoalToken, EMPTY_SPRITE } from './goalmanager.js';
import * as X87 from './x87.js';

const REZ = 'Petz_4_Rez';
const END = 0x40000063;                       // endPos (scriptvm END)

export const ST_PRE_EXIT_PET_DOOR = 0x0E;
export const ST_WAIT_BEHIND_PET_DOOR = 0x0F;
export const ST_EXIT_PET_DOOR = 0x10;
export const ST_DOOR_STATES = [0x0E, 0x0F, 0x10, 0x0D];   // the 0x004A1AC8 test (0xD = EnterPetDoor's)

export const SIZE_GROUPS = ['SizeAA', 'SizeBA'];          // 0x006303E4 (by Case Size +0x3C68)
export const SIZE_GROUPS_TRAVEL = ['SizeAB', 'SizeBB'];   // 0x006303EC (DownloadArea && GetIsTravelEnv)
export const BUTTONS = ['ButtA', 'ButtB', 'ButtC', 'ButtD', 'ButtE'];
export const SPOT_OFFSET = [20, 400];                     // InitCase's default "Case Spot" = frame centre + this
export const CASE_ADJ = [[6, 4], [7, 8], [8, 100], [9, 100], [10, 70], [0x16, 20]];   // SetAdjValue (vslot 0x190)
export const DOOR_ADJ0 = 2;                               // InitDoor LoadInfo(.., "Door", 2): DoorMatch adj 0

// C division (truncating; never -0)
const cdiv = (a, b) => Math.trunc(a / b) + 0;
// (rand() >> 2) % n (rand() >= 0, so C's % is a plain modulo)
export const crand = (rng, n) => (rng.rand() >> 2) % n;

// A scene sprite, not a class instance such as a Brain
const isDict = (sp) => sp !== null && typeof sp === 'object' && Object.getPrototypeOf(sp) === Object.prototype;

// A pet pointer kept as a sprite or as its brain (g_ShlGlobals+0x2C8) == the pet b (a brain, or null)
const isPet = (v, b) => v !== null && v !== undefined && b !== null && (v === b || v === b.sprite);

// WarnErr::WarningMessageWithShutoff 0x00471460, `flag` the g_DlgGlobals byte its "don't show again"
// clears (oberon.js); without a session an event
function warningWithShutoff(run, s, err, caption, prologue, flag) {
  if (run.session) run.session.warningWithShutoff(err, caption, prologue, flag);
  else run.event(s, 'warning', err, caption, prologue);
}

// A pet sprite's brain (petsprite.js PetSprite.brain); null stays null
export function brainOf(sp) {
  if (isDict(sp) && 'pet' in sp) return sp.pet.brain || sp.pet;
  return sp;
}

// The inlined XTRect centre (cdq; sub; sar 1): 0x004A7ED0
export const centre = (r) => [cdiv(r[0] + r[2], 2), cdiv(r[1] + r[3], 2)];
export const offset = (r, dx, dy) => [r[0] + dx, r[1] + dy, r[2] + dx, r[3] + dy];
const getDrawPoint = (s) => [cdiv(s.rect[0] + s.rect[2], 2), cdiv(s.rect[1] + s.rect[3], 2)];   // XSprite::GetDrawPoint 0x0045D180
const intersects = (r, q) => r[0] < q[2] && r[1] < q[3] && r[2] > q[0] && r[3] > q[1];
const sameXY = (a, b) => a[0] === b[0] && a[1] === b[1];
// takes x out of the list, in place
function removeAll(lst, x) {
  for (let i = lst.length - 1; i >= 0; i--) if (lst[i] === x) lst.splice(i, 1);
}

// A scene sprite like sceneanim's props (AlpoSprite ctor: z bias +0x3B70 = 0, re-sort byte +0x3B7C = 1)
export function makeSprite(id, strip, frame, rect, z = 0, flag = true) {
  const s = { id, strip, frame, rect: [...rect], z, flag, draw: null, zfix: null, zmode: null, stacked: false,
    vars: {}, armed: true };
  s.player = new FilmPlayer(strip);
  s.player.cur = frame;
  return s;
}

// XSoundInit's TXT bank in Petz 4 Rez.dll, as "<module>/<BANK>" (xsound.js bankFor)
export const soundBank = (name) => `${REZ}/${name}`;

// The case's two filmstrips (\Art\Sprites\Case\Case.flm / CaseDoor.flm in Petz 4 Rez.dll)
// and InitCase's four icons (0x0055C9ED..)
export async function loadCaseStrips(io) {
  const [strip, doorStrip, ...icons] = await Promise.all(['CASE', 'CASEDOOR', ...CASE_ICONS].map((n) => loadFilmstrip(io, REZ, n)));
  return { strip, doorStrip, icons, breedIcons: await loadBreedIcons(io, 'case') };
}
const CASE_ICONS = ['CASEICON_CATF', 'CASEICON_CATM', 'CASEICON_DOGF', 'CASEICON_DOGM'];

// The GetCaseIcon / GetAdptIcon (kind 'case' / 'adpt') strips [F, M] of the breed DLLs that override it (Bunny,
// Pig: their InitPet loads them into the pet, breedinit.js icons), by module, for the ones assets has
export async function loadBreedIcons(io, kind, manifest = io.manifest) {
  const out = {};
  for (const [mod, e] of Object.entries(BREED_INIT)) {
    if (!e.icons || !(manifest?.[`${mod}/FLH`] ?? []).includes(`${e.icons[kind][0]}.flh`)) continue;
    out[mod] = await Promise.all(e.icons[kind].map((n) => loadFilmstrip(io, mod, n)));
  }
  return out;
}

// PetSprite::GetCaseIcon 0x0051BAA0 (vslot 0x454) / GetAdptIcon 0x0051BB00 (0x458): GetIsCatz (vslot 0x14) ?
// female ? CatF : CatM : DogF / DogM; the Bunny's / the Pig's: female (PetzInfo+0x5BBA0) ? its F : its M strip
export function petIconStrip(strips, b) {
  const fem = b.petzinfo ? b.petzinfo.f5BBA0 : 0;
  const own = strips.breedIcons?.[b.pet.drawer?.breed];
  if (own) return own[fem ? 0 : 1];
  return strips.icons[(fem ? 0 : 1) + (b.pet.isCatz ? 0 : 2)];
}

// The case's / the adoption board's SetDirty: AlpoSprite::SetDirty(rect, true) 0x00520890 (vslot 0x48), no rect:
// SetDirty(true) 0x00521E90 (vslot 0x4C), the whole sprite
export function hostDirty(run, s, rect = null) {
  if (!s) return;                                    // (still in its making)
  if (rect === null) s.xsDirty = s.xsWhole = true;
  else hold.setDirtyRect(run, s, rect, true);
}

// ============================================================================================ door
// Sprite_Door (0x3CAC bytes): +0x3C68 state (0 shut, 1 open forwards, 2 open backwards), +0x3C6D hold,
// +0x3C6E locked (= g_ShlGlobals+0x386 every RunUpdate), +0x3C70 door rect, +0x3C80 lock rect,
// +0x3C90 lock frame, +0x3C94 / +0x3C98 first / last LockA frame. Its Host (+0x3430, InitHost(3,
// false, 0)) holds the pets behind the door: `inside` (brains).
export class Door {
  constructor(run, kase, strip) {
    // ctor 0x00561A60: +0x3665/+0x3667/+0x3668/+0x3669/+0x366A = 0 (not clipable, not physical)
    this.run = run;
    this.case = kase;
    this.state = 0;
    this.hold = 0;
    this.locked = 0;
    this.rect = [0, 0, 0, 0];
    this.lockRect = [0, 0, 0, 0];
    this.lockCur = this.lockLo = this.lockHi = 0;
    this.inside = [];
    this.strip = strip;
    this.s = null;
  }

  // InitDoor 0x00561BD0 (id, "Case"): LoadInfo(id, "Door", 2); CaseDoor.flm; JumpCut DoorA;
  // SetDrawRect(DoorA bounds); lock frames LockA .. LockA + count - 1; Sounds_Door.txt;
  // Oberon::AddAlpo; InitHost(3, false, 0); FixRects(0)
  // (Sprite_Adpt's: Adpt\AdptDoor.flm, adoption.js)
  initDoor(sid = 'case:door') {
    const st = this.strip;
    const da = st.commentIndex('DoorA');
    this.s = makeSprite(sid, st, da, st.bounds(da));
    this.s.player.jumpCut(da);
    this.s.vars.moved = true;                       // SetDrawRect (no ClipToPlaypen: +0x3665 = 0)
    const la = st.commentIndex('LockA');
    this.lockCur = this.lockLo = la;
    this.lockHi = la + st.commentCount(la) - 1;
    this.s.sounds = soundBank('SOUNDS_DOOR');
    this.s.vars.hosted = [];                        // InitHost(3, false, 0): the pets inside
    this.s.vars.eopen = 3;
    initAlpo(this.s, { name: 'Door', etype: DOOR_ADJ0 });   // InitAlpoSprite(LoadInfo "Door", EType 2) 0x00561C28
    this.fixRects(false);
  }

  // AlpoSprite::SetDrawRect 0x005221C0 (the door is not clipable)
  setDrawRect(r) {
    this.s.rect = [...r];
    this.s.vars.moved = true;
    this.s.vars.s3BB4 = [0, 0, 0, 0];
    this.setDirty(this.s.rect);
  }

  // The door's SetDirty reaches the case: AlpoSprite::SetDirty 0x00521E90 -> the host's SetDirty(the rect now, true)
  // (the door's own +0x13C, set while it had no host, is never cleared: no DrawSprites has it in its list). So a new
  // frame dirties its own rect only: what the old one alone covered stays in the picture (the lock beside the door
  // when it opens backwards, seen in the running game)
  setDirty(rect) { hostDirty(this.case.run, this.case.s ?? null, rect); }

  // Sprite_Door::FixRects 0x00562230: when moved (+0x3BD0) or forced: the door rect and the lock rect
  // follow the draw rect; the pets inside move by the change of the door rect's centre and get it as
  // clip rect (+0x32A8..+0x32B4)
  fixRects(force) {
    const v = this.s.vars;
    if (!(v.moved || force)) return;
    v.moved = false;
    const st = this.strip;
    const b = st.bounds(this.s.player.cur);
    const dx = this.s.rect[0] - b[0], dy = this.s.rect[1] - b[1];
    const [ox, oy] = centre(this.rect);
    this.rect = offset(st.bounds(st.commentIndex('DoorA')), dx, dy);
    this.lockRect = offset(st.bounds(st.commentIndex('LockA')), dx, dy);
    const [nx, ny] = centre(this.rect);
    if ((v.s3BA4 ?? []).length) for (const br of this.inside) {   // 0x00562397: no RunAlways yet, no pets moved
      const [px, py] = getDrawPoint(br.pet.s);
      br.setDrawPoint(px + nx - ox, py + ny - oy);
      br.clipRect = [...this.rect];
    }
  }

  // Sprite_Door::SetOpen 0x00562570. QUIRK: the second group is "OpenA" for state 1, which [ORIG-BUG OB-36]
  // CASEDOOR.flm does not have (PushGroup ignores it); state 2 pushes BackA
  setOpen(state, hold) {
    if (state === 0) { this.hold = 0; return; }
    this.state = state;
    this.hold = hold;
    const p = this.s.player;
    p.reset(true);
    p.pushGroup(state === 1 ? 'OpenForwA' : 'OpenBackA');
    p.pushGroup(state === 1 ? 'OpenA' : 'BackA');
    this.playSound(crand(this.run.rng, 8) + 8);              // DoorOpen01..08
    this.setDirty(this.s.rect);                              // 0x00562685: the host's SetDirty(GetDrawRect, true)
  }

  // Sprite_Door::SetDone 0x005624C0
  setDone() {
    this.state = 0;
    this.hold = 0;
    const p = this.s.player;
    p.reset(false);
    const da = this.strip.commentIndex('DoorA');
    p.jumpCut(da);
    this.setDrawRect(this.strip.bounds(da));
    this.updateFilmstripAndRect();
  }

  // AlpoSprite::PlaySoundIndex (vslot 0x2A8) (idx, 0, 100, 0, 0): no rand()
  playSound(idx) { this.run.sound(this.s, idx, 0, 100, 0, 0); }

  // Sprite_Door::MoveAlpoInside 0x00562210 -> Host::MoveAlpoInside 0x0053E1E0 ->
  // Oberon::MoveAlpoToHost(pet, door host, -1): out of its host, appended to the door's
  moveAlpoInside(b) {
    b.leaveHost();
    this.inside.push(b);
    this.s.vars.hosted.push(b.pet.s);              // the Host list as the sprite searches see it
    this.hostedChanged();
    b.host = this;
  }

  // AlpoSprite::AddAlpoExtraCode 0x00521F90 / RemAlpoExtraCode 0x00522000 on the door: the case's FixRects(1), the
  // door's SetDirty(true)
  hostedChanged() {
    this.case.fixRects(true);
    this.setDirty(this.s.rect);
  }

  // AlpoSprite::RunAlways 0x00521680: Host::RunAlways (the pets inside) then armed
  runAlways() {
    for (const b of this.inside) alpoRunAlways(b.pet.s);
    alpoRunAlways(this.s);
  }

  // Sprite_Door::RunUpdate 0x00561F50 (Host vslot 8)
  runUpdate(run) {
    // AlpoSprite::RunUpdate 0x005217F0 -> Host::RunUpdate 0x0053D1B0 (+8 = 1, EOpen 3): the pets
    // inside, last first, count read once
    const n = this.inside.length;
    for (let i = n - 1; i >= 0; i--) {
      if (i < this.inside.length) this.inside[i].pet.update(run, this.inside[i].pet.s);
    }
    this.locked = runShl(run).f386;
    const p = this.s.player;
    if (p.empty()) {
      if (this.state !== 0) {
        if (!this.hold && !this.clicked(run)) {
          p.pushGroup(this.state === 1 ? 'ShutForwA' : 'ShutBackA');
          p.pushGroup('DoorA');
          this.playSound(crand(run.rng, 8) + 8);          // DoorOpen01..08
          xcursor(run).pushTransitionToNeutral(0);
          this.state = 0;
          this.lockCur = this.lockLo;
        }
      } else {
        const old = this.lockCur;
        if (this.locked) this.lockCur = Math.min(old + 1, this.lockHi);
        else this.lockCur = Math.max(old - 1, this.lockLo);
        if (this.lockCur !== old) {
          if (this.locked && old === this.lockLo + 1) this.playSound(crand(run.rng, 3) + 0x14);        // LockOpen01..03
          else if (!this.locked && old === this.lockHi - 1) this.playSound(crand(run.rng, 3) + 0x17);  // LockShut01..03
          this.setDirty(this.lockRect);                   // 0x0056217E (and the parent's again: 0x005621E5)
        }
      }
    }
    this.updateFilmstripAndRect();
  }

  // 0x00561FB8: g_ShlGlobals+0x2DA (the button is down this frame: held, not only pressed) with the
  // cursor (+0x2F8) in the door's draw rect (vslot 0x28 GetDrawRect of [esi-0x3430], the door
  // sprite): the door stays open while the user holds the button on it
  clicked(run) { return buttonDown(run) && cursorIn(run, this.s.rect); }

  // Sprite_Door::RunClicks 0x00561DA0 (Host vslot 0), from the case's Host::RunClicks 0x0053D0E0 (slot 9
  // of the case host) or, with the case host's state 0 (Case Size 0), directly from
  // Sprite_Case::RunClicks 0x0055CE43. AlpoSprite::RunClicks 0x00521210 first: Host::RunClicks (0x0052124E) over the
  // pets inside, last first (PetSprite::RunClicks 0x0054E510: a baby its mother carries behind the door gets its
  // NewState(9), 0x0054E992); the door is not grabable
  // (+0x3667 = 0), so nothing else. Then: GetGrabbing (vslot 0x220, +0x3C40), s_UserGrab and
  // s_UserStop (+0xC) empty and the cursor in the door's draw rect (vslot 0x28). The s_UserStop claim
  // needs an Area parent: the door's parent is the case, so the door never claims it. On a press frame
  // (+0x2DA and not +0x2DB): g_ShlGlobals+0x49C = 10; nothing while the frame stack plays; a press in
  // the lock rect (+0x3C80) toggles the lock (g_ShlGlobals+0x386 = !locked, +0x3C6E = !locked);
  // anywhere else XCursor::PushTransitionToNeutral(7) and SetOpen(2, 0) (no rand() but SetOpen's)
  runClicks(run) {
    for (let i = this.inside.length - 1; i >= 0; i--) if (i < this.inside.length) this.inside[i].pet.click?.(run, this.inside[i].pet.s);
    if (userGrab(run) || userStopped(run)) return;
    if (!cursorIn(run, this.s.rect)) return;
    if (!pressFrame(run)) return;
    const shl = runShl(run);
    shl.f49C = 10;
    if (!this.s.player.empty()) return;
    if (cursorIn(run, this.lockRect)) {
      shl.f386 = this.locked ? 0 : 1;
      this.locked = this.locked ? 0 : 1;
      return;
    }
    xcursor(run).pushTransitionToNeutral(7);
    this.setOpen(2, 0);
  }

  // AlpoSprite::UpdateFilmstripAndRect 0x005220F0 (vslot 0x1FC) then FixRects(0)
  updateFilmstripAndRect() {
    const s = this.s;
    if (!s.armed) return;
    s.armed = false;
    const r = [...s.rect];
    const fresh = s.player.update(r, this.run.rng);
    s.frame = s.player.cur;
    if (fresh) {
      this.setDrawRect(r);
      this.case.fixRects(true);                      // 0x0052219F: the host's FixRects(1)
    }
    this.fixRects(false);
  }

  // Sprite_Door::Draw 0x005626A0: the pets inside (vslot 0x70), the door frame, then the lock frame at
  // +0x3C80 when shut with an empty frame stack
  drawOps() {
    // GetHostList(Match()) 0x00562708: not a pet flagged by SetShouldIBeDeleted (the mother of a grown-up baby)
    const ops = this.inside.filter((b) => !(b.pet.s.vars && b.pet.s.vars.delete)).map((b) => ['pet', b.pet.s]);
    ops.push(['frame', this.strip, this.s.frame, this.s.rect.slice(0, 2)]);
    if (this.state === 0 && this.s.player.empty()) ops.push(['frame', this.strip, this.lockCur, this.lockRect.slice(0, 2)]);
    return ops;
  }
}

// ============================================================================================ case
// Sprite_Case (0x3D8C bytes, g_Case_ptr 0x00643E2C). Its Host (+0x3430) is InitHost(2, true, 10):
// EOpen 2, so Host::RunUpdate never runs its children (the door is updated explicitly by RunUpdate).
// strips: loadCaseStrips(io)
export class Case {
  constructor(run, strips, size = 1, spot = null, travel = false) {
    this.run = run;
    this.travel = travel;      // the parent area's GetIsTravelEnv (DownloadArea vslot 0x120)
    this.strip = strips.strip;
    this.iconStrips = strips;  // +0x3D30..+0x3D3C
    this.ctor(run.rng);
    this.initCase(size, spot, travel, strips.doorStrip);
  }

  // ctor 0x0055C150: +0x3668 = +0x366A = +0x3BB0 = 0; Case Size +0x3C68 = 1; the 5 button rects /
  // states and 2 icon rects zeroed; +0x3D2C = -1; door +0x3D40 = NULL; grid +0x3D54 cols 3, +0x3D58
  // rows 3, +0x3D5C slots 9; then 9 slot points (+0x3D74) = ((rand()>>2) % 6 - 3, -6): 9 draws
  ctor(rng) {
    this.size = 1;
    this.buttons = BUTTONS.map(() => [0, 0, 0, 0]);    // +0x3C6C + 0x10 i
    this.bstate = [0, 0, 0, 0, 0];                     // +0x3CBC + 4 i (0 up, 1 held, 2 released on it)
    this.press = [0, 0, 0, 0, 0];                      // +0x3CD0 + 4 i (frame offset: 1 = drawn pressed)
    this.out = [0, 0, 0, 0, 0];                        // +0x3CE4 + i (held, cursor off the button)
    this.icons = [[0, 0, 0, 0], [0, 0, 0, 0]];         // +0x3CEC, +0x3CFC
    this.pickSlots = [null, null];                     // +0x3D0C smart pointers (+0x3D18, +0x3D28)
    this.pick = -1;                                    // +0x3D2C
    this.door = null;                                  // +0x3D40
    this.toyz = [0, 0, 0, 0];                          // +0x3D44
    this.cols = 3; this.rows = 3; this.nslots = 9;     // +0x3D54, +0x3D58, +0x3D5C
    this.slotW = 0; this.slotH = 0;                    // +0x3D60, +0x3D64
    this.slotRects = Array.from({ length: 9 }, () => [0, 0, 0, 0]);   // +0x3D68
    this.slotPoints = [];                              // +0x3D74
    for (let i = 0; i < 9; i++) this.slotPoints.push([crand(rng, 6) - 3, -6]);
    this.ledge = null;                                 // +0x3678
    this.hostState = 0;                                // +0x353C (EOpen)
    this.toys = [];                                    // shelf toys (none in the port)
  }

  sizeGroup(travel) { return (travel ? SIZE_GROUPS_TRAVEL : SIZE_GROUPS)[this.size]; }

  // InitCase(GetNewSessionID(1000)) from Oberon::InitOberon 0x00549150, at start-up.
  // size, spot: the "Case Size" / "Case Spot" GetInstData values (0x0055C76E, 0x0055C8B8), written only by
  // ~Sprite_Case (save; oberon.js reads and writes them); a fresh install has none: size 1 and the default spot. The parent is NULL here (the case is
  // created before any area), so InitCase itself always uses 0x006303E4.
  initCase(size, spot, travel, doorStrip) {
    this.size = size;
    this.adj = new Map(CASE_ADJ);
    const st = this.strip;
    const name = this.sizeGroup(false);               // parent +0x3B68 is NULL at start-up
    const idx = st.commentIndex(name);
    const b = st.bounds(idx);
    this.s = makeSprite('case', st, idx, b);
    if (idx >= 0) this.s.player.jumpCut(idx);
    if (spot === null) spot = [cdiv(b[0] + b[2], 2) + SPOT_OFFSET[0], cdiv(b[1] + b[3], 2) + SPOT_OFFSET[1]];
    this.spot = [...spot];
    const [cx, cy] = centre(b);
    this.setDrawRect(offset(b, spot[0] - cx, spot[1] - cy), false);
    const r = this.s.rect;
    this.ledge = [r[0], r[1], r[2], r[1] + 1];         // Ledge(.., false, true) SetLedge
    const t = st.bounds(st.commentIndex('ToyzA'));
    this.slotW = cdiv(t[2] - t[0], this.cols);
    this.slotH = cdiv(t[3] - t[1], this.rows);
    this.s.sounds = soundBank('SOUNDS_CASE');
    this.run.crib.push(this.s);                        // Oberon::AddAlpo: the Crib host
    this.fixRects(true);
    // InitHost(2, true, 10): 10 slots, EOpen 2, then InitFillOnce (the shelf toys in 0..8,
    // caseshelf.js); a playscene on its own (no session): PORT, an empty shelf
    this.shelf = (this.run.cribRun ?? null) !== null;
    if (this.shelf) CS.initCaseHost(this);
    else {
      this.s.vars.hosted = new Array(10).fill(null);
      this.s.vars.eopen = 2;
      this.s.vars.slotted = true;
    }
    this.door = new Door(this.run, this, doorStrip);   // new Sprite_Door(1)
    this.door.initDoor();
    // Oberon::MoveAlpoToHost(door, case host, 9): the door is the case host's child
    this.s.vars.hosted[9] = this.door.s;
    initAlpo(this.s, { name: 'Case', etype: 4, adj: CASE_ADJ });   // InitAlpoSprite(LoadInfo "Case", 4) 0x0055C6FD + SetAdjValue
    // the AlpoSprite ctor's fields: grabable (+0x3667) and physical (+0x3669) stay 1, caseable (+0x365D) 0;
    // the case's ctor clears saveable (+0x366A) and +0x3663 (no ledges)
    initVars(this.s);
    Object.assign(this.s.vars, { f3667: true, physical: true, caseable: false, saveable: false, s3663: false });
    this.ledge = [...t];                               // QUIRK: ToyzA's raw bounds, no offset [ORIG-BUG OB-37]
    this.hostState = this.size !== 0 ? 2 : 0;         // (+ PostMessage 0x85D if it changed)
    this.s.player.pushGroup(name);
    this.updateFilmstripAndRect();
    if (this.shelf) CS.loadToyzCase(this);             // Host vslot 0xC LoadToyz
  }

  // AlpoSprite::SetDrawRect 0x005221C0. ClipToPlaypen 0x00522540 (the case is clipable): only with an
  // Area parent, and for the case into the screen rect g_ShlGlobals+0x2AC
  setDrawRect(r, clip = true) {
    this.s.rect = [...r];
    this.s.vars.moved = true;
    this.s.vars.s3BB4 = [0, 0, 0, 0];
    hostDirty(this.run, this.s);
    if (clip) this.clipToPlaypen();
  }

  // ClipToPlaypen (vslot 0x20C) alone: nothing at all unless the rect is outside
  clipToPlaypen() { clipToPlaypen(this.run, this.s, this.run.playpen); }

  getDrawPoint() { return getDrawPoint(this.s); }     // XSprite::GetDrawPoint 0x0045D180 (vslot 0x34)

  // AlpoSprite::SetDrawPoint 0x00522220 (vslot 0x38): +0x3BD0 = 1, the grab rect cleared, the rect
  // centred on (x, y) (C division), SetDirty, ClipToPlaypen (an Area parent only).
  // PetSprite::HandleCaseZSort's push calls it, then FixRects(0)
  setDrawPoint(x, y) {
    const [cx, cy] = getDrawPoint(this.s);
    this.setDrawRect(offset(this.s.rect, x - cx, y - cy), this.inArea());
  }

  // AlpoSprite::SetVelocity 0x00522B70 (vslot 0x29C) (XTPoint<int>): +0x3BD8 speed = sqrt(x*x + y*y),
  // +0x3BE0 heading = atan2(y, x) ((0, 0) -> 0.0f [0x00598318]), +0x3BE8..+0x3BF4 = 0; returns
  // XTPoint<double>(x, y). The physics (update) moves the case by them.
  setVelocity(x, y) {
    const v = this.s.vars;
    v.s3BD8 = Math.sqrt(x * x + y * y);
    v.s3BE0 = x === 0 && y === 0 ? 0.0 : X87.atan2(y, x);
    v.s3BE8 = v.s3BF0 = 0.0;
    return [x, y];
  }

  // AlpoSprite::UpdateFilmstripAndRect 0x005220F0 then FixRects(0)
  updateFilmstripAndRect() {
    const s = this.s;
    if (!s.armed) return;
    s.armed = false;
    const r = [...s.rect];
    // (the Crib, its first parent, is an Area for ClipToPlaypen too: a saved spot off the screen)
    if (s.player.update(r, this.run.rng)) this.setDrawRect(r, this.inArea() || this.run.crib.includes(s));
    s.frame = s.player.cur;
    this.fixRects(false);
  }

  inArea() { return this.run.area.includes(this.s); }

  // FixRects 0x0055D9F0
  fixRects(force) {
    const v = this.s.vars, st = this.strip, r = this.s.rect;
    if (v.moved || force) {
      v.moved = false;
      const b = st.bounds(this.s.player.cur);
      const dx = r[0] - b[0], dy = r[1] - b[1];
      BUTTONS.forEach((name, i) => {
        const f = st.commentIndex(name) + this.press[i] + (i === 4 && this.size === 1 ? 2 : 0);
        this.buttons[i] = offset(st.bounds(f), dx, dy);
      });
      this.icons[0] = offset(st.bounds(st.commentIndex('IconA')), dx, dy);
      this.icons[1] = offset(st.bounds(st.commentIndex('IconB')), dx, dy);
      if (this.door !== null) {
        const d = this.door;
        d.setDrawRect(offset(d.strip.bounds(d.s.player.cur), dx, dy));
        d.fixRects(false);
      }
      this.toyz = offset(st.bounds(st.commentIndex('ToyzA')), dx, dy);
      for (let i = 0; i < this.nslots; i++) {
        const c = i % this.cols, row = cdiv(i, this.cols);
        const x0 = this.toyz[0] + c * this.slotW, y0 = this.toyz[1] + row * this.slotH;
        this.slotRects[i] = [x0, y0, x0 + this.slotW, y0 + this.slotH];
      }
      if ('hosted' in v) CS.fixShelf(this);            // host +8: each shelf toy's MoveAwayFrameTo
      if (this.ledge !== null) this.ledge = [r[0], r[1] + 25, r[2], r[1] + 50];
    }
    const w = r[2] - r[0];
    const m = cdiv(w - 80, 2);
    v.s3BB4 = [r[0] + m, r[1], r[2] - m, r[1] + 25];   // the grab rect (the handle)
  }

  // AreaMoveCode 0x0055E4B0 (Oberon::MoveCase 0x0054A650): Door SetDone; JumpCut(size group by the new
  // parent's GetIsTravelEnv); SetDrawRect(the frame's bounds centred on the old rect's centre) (now
  // clipped: Area parent); FixRects(1)
  areaMoveCode(travel = false) {
    this.door.setDone();
    this.travel = travel;                        // (CleanUpPlaypen, a click ask the parent of the day: 0x0055E312)
    const idx = this.strip.commentIndex(this.sizeGroup(travel));
    this.s.player.jumpCut(idx);
    const [cx, cy] = centre(this.s.rect);
    const b = this.strip.bounds(idx);
    const [bx, by] = centre(b);
    this.setDrawRect(offset(b, cx - bx, cy - by), true);
    this.s.frame = idx;
    this.fixRects(true);
  }

  // Sprite_Case::RunClicks 0x0055CE30 (Host vslot 0), from the area's Host::RunClicks. The door first:
  // directly when the case host's state (+0x353C) is 0, else through AlpoSprite::RunClicks ->
  // Host::RunClicks. Then the five buttons (+0x3C6C rects): a press on one holds it (+0x3CBC = 1, drawn
  // pressed: +0x3CD0 = 1); while held the drawn frame follows the cursor on / off it (+0x3CE4); the
  // release on it (+0x3CBC = 2) runs its action in the same call. Every press on a button sets
  // g_ShlGlobals+0x49C = 10. A new drawn frame: SetDirty(the button's rect, true) (vslot 0x48). Only ButtE (the size toggle) draws rand().
  // A release that the case did not see (in a TransitionArea) leaves +0x3CBC 1: the next press makes it 2 [ORIG-BUG OB-642]
  click(run) {
    if (this.hostState === 0) this.door.runClicks(run);   // 0x0055CE39: Host::RunClicks would skip it
    this.alpoRunClicks(run);
    const stop = userStopSprite(run);
    if (userGrab(run) || (stop !== null && stop !== this.s)) { this.releaseAll(); return; }   // 0x0055D29B
    if (buttonDown(run)) {
      if (!buttonPrev(run)) {                           // a press: 0x0055CEB7
        for (let i = 0; i < 5; i++) {
          if (cursorIn(run, this.buttons[i])) {
            runShl(run).f49C = 10;
            this.bstate[i]++;
            this.pressBy(i, 1);
          } else if (this.bstate[i] === 1) {
            this.bstate[i] = 0;
            if (this.out[i]) this.out[i] = 0;
            else this.pressBy(i, -1);
          }
        }
      }
    } else if (buttonPrev(run)) {                       // a release: 0x0055CF6B
      for (let i = 0; i < 5; i++) {
        if (this.bstate[i] !== 1) continue;
        this.bstate[i] = cursorIn(run, this.buttons[i]) ? 2 : 0;
        if (this.out[i]) this.out[i] = 0;
        else this.pressBy(i, -1);
      }
    }
    for (let i = 0; i < 5; i++) {                       // held: follow the cursor (0x0055CFE2)
      if (this.bstate[i] !== 1) continue;
      if (cursorIn(run, this.buttons[i])) {
        if (this.out[i]) { this.out[i] = 0; this.pressBy(i, 1); }
      } else if (!this.out[i]) { this.out[i] = 1; this.pressBy(i, -1); }
    }
    for (let i = 0; i < 5; i++) {                       // released on it: the action (0x0055D071)
      if (this.bstate[i] === 2) { this.bstate[i] = 0; this.buttonAction(run, i); }
    }
  }

  // 0x0055D29B (the user grabs something, or another sprite claimed s_UserStop): every held button lets
  // go without its action
  pressBy(i, d) {
    this.press[i] += d;
    hostDirty(this.run, this.s, this.buttons[i]);
  }

  // Who is on the shelf: Host::AddAlpo / RemAlpo's AddAlpoExtraCode 0x00521F90 / RemAlpoExtraCode 0x00522000 make the
  // case dirty as a whole (xstage.js `ownDirty`)
  hostedIds() { return this.s.vars.hosted.map((q) => (q ? q.id : '')).join('|'); }

  releaseAll() {
    for (let i = 0; i < 5; i++) {
      if (this.bstate[i] !== 1) continue;
      this.bstate[i] = 0;
      if (this.out[i]) this.out[i] = 0;
      else this.pressBy(i, -1);
    }
  }

  // AlpoSprite::RunClicks 0x00521210 for the case: Host::RunClicks 0x0053D0E0 (state >= 1: the children in
  // reverse slot order, i.e. the door in slot 9, then the shelf toys 8..0), then the rest as for a toy
  // (toybeh/_grab.js runClicks), the case being grabable (+0x3667 = 1):
  alpoRunClicks(run) {
    if (this.hostState >= 1) {
      this.door.runClicks(run);
      if (this.shelf) CS.runClicks(this, run);         // the shelf toys (caseshelf.js)
    }
    grabRunClicks(run, new CaseSlots(this), this.s);
  }

  // AlpoSprite::RunUpdateGrabbed 0x00521910 (vslot 0x1A4), +0x3BB0 = 0 (the ctor 0x0055C150): the first time
  // +0x3BC8 / +0x3BCC = GetDrawPoint, +0x3BC4 = 1; then += the cursor's step since the last frame; SetDrawPoint.
  // The sum is not clipped, only the rect is
  runUpdateGrabbed(run) {
    const v = this.s.vars;
    if (v.f3BC4) {
      const [[x0, y0], [x1, y1]] = run.chist, [x, y] = v.f3BC8;
      v.f3BC8 = [x + x0 - x1, y + y0 - y1];
    } else {
      v.f3BC8 = this.getDrawPoint();
      v.f3BC4 = 1;
    }
    this.setDrawPoint(...v.f3BC8);
  }

  // AlpoSprite::DoDefaultPhysics(param) 0x00523C50 (vslot 0x2C4) on the case (toyphys.js: its own
  // branches: thrown at 15 at most, on no sprite and no ledge, falling whenever its bottom is above the
  // lowest horizon + 20)
  doDefaultPhysics(run, s, param, flat = false) {                    // flat: Do2DPhysics (vslot 0x2C8) instead
    const svc = run.toyServices(this);
    svc.case = this.s;
    svc.setDrawRect = (p, r) => this.setDrawRect(r);
    if (flat) do2DPhysics(this.s, svc);
    else doDefaultPhysics(this.s, svc, param);
  }

  foley(run, s, kind, flavor) { playFoleySound(run, s, kind, flavor); }   // vslot 0x2AC 0x00522EC0: kind 4 when it comes down
  getAdj(s, i) { return s.vars.adj[i]; }                                   // vslot 0x18C 0x00520730

  // ~Sprite_Case 0x0055C4C0: SetInstData "Case Size" (+0x3C68) and "Case Spot" (the draw rect's centre),
  // read back by InitCase
  save(reg) {
    const r = this.s.rect;
    reg.set('Case Size', this.size);
    reg.set('Case Spot', [cdiv(r[0] + r[2], 2), cdiv(r[1] + r[3], 2)]);
  }

  // The jump table at 0x0055D2F4. ButtA / ButtB (0, 1; the pet buttons): with adopted pets
  // (PetzInfo::s_AdoptedPetCount), PickPetz(i) when the button has no pet (+0x3D18 + 0x10 i), else
  // WarnErr::WarningMessageWithShutoff(0x13, 0x1586, 0x1589, ..); with none,
  // Oberon_GoToAreaByName("Adoption Center"); then sound 0. ButtC (2): PetzApp::CommandList::Push(5):
  // the camera (HandleShlRequest_Photo 0x00475A90 -> DoPhotoDialog, oberon.js). ButtD (3):
  // Oberon::PickArea(ButtD's (right, top)) 0x0054B050: the Go To menu (shell request 9,
  // gotomenu.js), then sound 0. ButtE (4): the size toggle. Without a session ButtC / ButtD are events
  buttonAction(run, i) {
    if (i === 0 || i === 1) {
      const adopted = run.session ? run.session.adopted : run.adopted;
      const n = adopted ? adopted.length : (run.brains ? run.brains.length : 0);
      if (n) {
        if (this.pickSlots[i] !== null) warningWithShutoff(run, this.s, 0x13, 0x1586, 0x1589, 'f167');
        else this.pickPetz(run, i);
      } else run.event(null, 'goToArea', 'Adoption Center');
      this.playCaseSound(run, 0);
    } else if (i === 2) {
      if (run.session) run.session.pushRequest(5);          // the camera (HandleShlRequest_Photo)
      else run.event(this.s, 'shellRequest', 5);
    } else if (i === 3) {
      const b = this.buttons[3];
      if (run.session) pickArea(run.session, [b[2], b[1]]);   // Oberon::PickArea 0x0054B050
      else run.event(this.s, 'pickArea', b[2], b[1]);
      this.playCaseSound(run, 0);                           // 0x0055D16C
    }
    else this.toggleSize(run);
  }

  // Sprite_Case::PickPetz 0x0055E650 (vslot 0x2DC): +0x3D2C = i; the menu of the adopted pets not out
  // goes to the shell as a TrackPopupMenu request; the pick loads the pet (Sprite_Case::LoadPetz).
  // In a session: petmodule.js casePickPetz; else (PORT) an event
  pickPetz(run, i) {
    if (run.session) { run.session.casePickPetz(this, i); return; }
    this.pick = i;
    run.event(this.s, 'pickPetz', i);
  }

  // ButtE, 0x0055D177: Case Size +0x3C68 = (size == 0); the host's state +0x353C = size ? 2 : 0
  // (PostMessage 0x85D when it changed); PushGroup(the size group) and UpdateFilmstripAndRect (vslot
  // 0x1FC); then g_Case_ptr->PlaySoundIndex((size == 1 ? 1 : 3) + (rand() >> 2) % 2, 0, 100, 0, 0): one draw
  toggleSize(run) {
    this.size = this.size === 0 ? 1 : 0;
    const st = this.size ? 2 : 0;
    if (st !== this.hostState) { run.event(this.s, 'postMessage', 0x85D); postPhoto(run); }
    this.hostState = st;
    this.s.vars.eopen = st;
    this.s.player.pushGroup(this.sizeGroup(this.travel));
    this.updateFilmstripAndRect();
    const idx = (this.size === 1 ? 1 : 3) + (run.rng.rand() >> 2) % 2;
    this.playCaseSound(run, idx);
  }

  // AlpoSprite::PlaySoundIndex (vslot 0x2A8) (idx, 0, 100, 0, 0): no rand()
  playCaseSound(run, idx) { run.sound(this.s, idx, 0, 100, 0, 0); }

  // AlpoSprite::RunAlways 0x00521680: Host::RunAlways (the door, and its pets) first
  runAlways(run, s) {
    this.door.runAlways();
    if (this.shelf) CS.runAlways(this, run);
    alpoRunAlways(s);
  }

  // Sprite_Case::RunUpdate 0x0055D310: AlpoSprite::RunUpdate 0x005217F0 (Host::RunUpdate does nothing: EOpen
  // 2; held by the cursor -> RunUpdateGrabbed; not held, in an Area -> DoPhysics 0x005235E0 ->
  // DoDefaultPhysics(0): the case is physical), the door's RunUpdate (Host slot 8), then FixRects(0). The case
  // never updates its own filmstrip here
  update(run) {
    const g = this.s.vars.s3C40 ?? null;
    if (g === 'cursor') this.runUpdateGrabbed(run);
    else if (g === null && this.inArea()) this.doDefaultPhysics(run, this.s, false, area2d(run));
    this.door.runUpdate(run);
    this.fixRects(false);
  }

  // Draw 0x0055F200: the case frame, buttons 0..4, the two pet buttons' icon (frame = the press) + name (or
  // "Pick A Pet": textdraw.js buttonText), the shelf toys (size 1), then the door (vslot 0x70)
  drawOps() {
    const st = this.strip;
    const ops = [['frame', st, this.s.frame, this.s.rect.slice(0, 2)]];
    BUTTONS.forEach((name, i) => {
      const f = st.commentIndex(name) + this.press[i] + (i === 4 && this.size === 1 ? 2 : 0);
      ops.push(['frame', st, f, this.buttons[i].slice(0, 2)]);
      if (i < 2) {
        const pet = this.pickSlots[i];
        if (pet !== null) ops.push(['frame', petIconStrip(this.iconStrips, pet), this.press[i], this.icons[i].slice(0, 2)]);
        ops.push(['text', buttonText(pet === null ? null : petName(pet), this.buttons[i], this.icons[i], this.press[i])]);
      }
    });
    if (this.shelf) ops.push(...CS.drawOps(this));     // size 1: DrawAwayFrameTo per slot
    ops.push(...this.door.drawOps());
    return ops;
  }

  // PickLoadPetz 0x0055E620: the first empty pet button slot -> +0x3D2C; false when both full
  pickLoadPetz() {
    for (let i = 0; i < 2; i++) {
      if (this.pickSlots[i] === null) { this.pick = i; return true; }
    }
    return false;
  }
}

// The vslots AlpoSprite::RunClicks calls on the case (toybeh/_grab.js's `beh`)
class CaseSlots {
  constructor(c) { this.c = c; }
  runClicksClicked(run, s) {}                              // vslot 0x198 AlpoSprite 0x00521870: empty
  getGrabCurs(s) { return 4; }                             // vslot 0x180: +0x366C, the ctor's 4
  getAdj(s, i) { return this.c.getAdj(s, i); }
  setVelocity(s, x, y) { this.c.setVelocity(x, y); }
  // Sprite_Case::RunClicksGrabbed 0x0055D350: PushEventToAllPetz(2, this, +0x3C40, 0), no sound
  runClicksGrabbed(run, s, group) { run.event(s, 'petEventFrom', 2, s.vars.s3C40 ?? null); }
  // Sprite_Case::RunClicksDropped 0x0055D370: the event 3 below speed 30.0 (0x005A16A0), else 5; no sound
  runClicksDropped(run, s, dropped, resting) {
    run.event(s, 'petEventFrom', s.vars.s3BD8 < 30.0 ? 3 : 5, s.vars.f3C50 ?? null);
  }
}

// The case as a playscene has it at its start: created in Oberon::InitOberon (start-up, into the
// Crib), then Area::RealGoToArea 0x005280D0 -> GetMoveCase -> Oberon::MoveCase 0x0054A650: appended to
// the area host, then AreaMoveCode; RealGoToArea's FixZOrder(true) follows (the caller does it).
// PORT: the ctor's 9 draws come out of the run's stream here, not at start-up.
export function addCase(run, strips, size = 1, spot = null, travel = false) {
  const c = new Case(run, strips, size, spot, travel);
  removeAll(run.crib, c.s);
  run.area.push(c.s);
  c.areaMoveCode(travel);
  run.props[c.s.id] = c.s;
  run.beh[c.s.id] = c;
  c.s.caseDraw = () => c.drawOps();
  c.s.ownDirty = () => c.hostedIds();
  run.case = c;
  return c;
}

// ========================================================================= shell globals
// g_ShlGlobals: shell.js ShlGlobals (re-exported here for the old importers)
export { ShlGlobals };

export function runShl(run) {
  if (!run.shl) run.shl = new ShlGlobals();
  return run.shl;
}

// ================================================================================ the mouse
// What the RunClicks code reads (SceneRun.prepareDrawFrame samples it as PetzApp::PrepareDrawFrame
// 0x00472BC0 does): g_ShlGlobals+0x2DA / +0x2DB the left button this frame / the last, +0x2F8 / +0x2FC
// the cursor. AlpoSprite::s_UserStop (0x00643208, its sprite at +0xC) is claimed by the first grabable
// sprite under the cursor whose parent is an Area and cleared by Oberon::Run 0x0054A260 after
// DrawSprites: run.vars.sUserStop === run.tick (the scenebeh convention) plus run.vars.sUserStopSprite.
// AlpoSprite::s_UserGrab (0x006431F8, the sprite the user holds): run.vars.sUserGrab.
export const buttonDown = (run) => !!run.button;
export const buttonPrev = (run) => !!run.buttonPrev;
export const pressFrame = (run) => buttonDown(run) && !buttonPrev(run);   // +0x2DA and not +0x2DB
export const cursorIn = (run, r) => {                     // the cursor in [l, r) x [t, b)
  const c = run.cursor;
  return c != null && r[0] <= c[0] && c[0] < r[2] && r[1] <= c[1] && c[1] < r[3];
};
export const userStopped = (run) => !!run.vars && run.vars.sUserStop === run.tick;
export const userStopSprite = (run) => (userStopped(run) ? run.vars.sUserStopSprite ?? null : null);
export function setUserStop(run, s) {
  run.vars.sUserStop = run.tick;
  run.vars.sUserStopSprite = s;
}
// AlpoSprite::s_UserGrab_ptr 0x00643204 set: the sprite the user holds (pethand.js SetGrabbing:
// run.vars.sUserGrab, the held pet's scene object)
export const userGrab = (run) => (run?.vars?.sUserGrab ?? null) !== null;

// ============================================================================== brain additions
// What the door states need from the pet that petbrain.js Brain does not have (yet). Attributes
// (PetSprite offsets): f4912 (InitPetSprite param 6 = !wasOut), f4913, f491B, f491C (ctor 1), f4B7C,
// f4B99, f4B9A, f3E10, f3B70, f3B80, f3B90, clip (+0x32A0 on, +0x32A4, +0x32B8, rect +0x32A8..+0x32B4),
// host (the Host the pet is in).
export class CaseMixin {
  // PetSprite ctor 0x0054BC50 (+0x491C = 1 at 0x0054C160) and the fields' zero state
  caseInitFields() {
    this.f4912 = 1;
    this.f4913 = 0;
    this.f491B = 0;
    this.f491C = 1;
    this.f4B7C = 0;
    this.f4B99 = 0;
    this.f4B9A = 0;
    this.f3E10 = 0;
    this.f3B70 = 0;
    this.f3B80 = null;
    this.f3B90 = -1;
    this.clipOn = 0;
    this.clipTop = 0;          // +0x32A4
    this.clipBottom = 0;       // +0x32B8
    this.clipRect = [0, 0, 0, 0];
    this.host = null;
    this.deleted = false;
  }

  // -- the doors: DoorMatch (adj 0 == 2, Test 0x004A21E0) over g_Oberon+0x10
  // 0x004A8130(area, &list, DoorMatch, 2, 0): Host::GetHostList recursive (the door is a child of the
  // case's host). PORT: run.case's door when the case is in the area, then Sprite_Adpt's (run.adpt,
  // adoption.js) when it is
  collectDoors() {
    const run = this.pet.run;
    const out = [];
    for (const h of [run.case ?? null, run.adpt ?? null]) if (h !== null && run.area.includes(h.s)) out.push(h.door);
    return out;
  }

  // The states' preamble: collect, then list[(rand()>>2) % count] when count > 0
  pickDoor() {
    const doors = this.collectDoors();
    if (!doors.length) return null;
    return doors[crand(this.rng, doors.length)];
  }

  // -- hosts
  // Host::RemAlpo 0x0053E760 from whichever host holds the pet
  leaveHost() {
    const run = this.pet.run;
    if (hold.holderOf(run, this.pet.s) !== null) hold.remAlpo(run, this.pet.s);   // a pet that carries it
    if (this.host instanceof Door) {
      removeAll(this.host.inside, this);
      removeAll(this.host.s.vars.hosted, this.pet.s);
      this.host.hostedChanged();
    }
    const t = this.pet.s.vars?.host_toy ?? null;     // a toy host (the Wicker Basket): its Host::RemAlpo
    if (t !== null) {
      // the pet's SetDirty of this tick (before the move) reached the host (AlpoSprite::SetDirty 0x00521E90)
      const r = this.pet.s.rect;
      if (r[0] || r[1] || r[2] || r[3]) setDirtyRect(t, r);
      run.beh[t.id].hostRemove(run, t, this.pet.s);
    }
    removeAll(run.area, this.pet.s);
    removeAll(run.crib, this.pet.s);
    this.host = null;
  }

  // Oberon::MoveAlpoToHere 0x0054A5D0: appended to the current area
  moveAlpoToHere() {
    this.leaveHost();
    this.pet.run.area.push(this.pet.s);
    this.host = 'area';
    this.pet.run.renumber();
  }

  // Oberon::MoveAlpoToHost(pet, GetArea("Crib"), -1)
  moveAlpoToCrib() {
    this.leaveHost();
    this.pet.run.crib.push(this.pet.s);
    this.host = 'crib';
    this.pet.run.renumber();
  }

  // CharacterSprite::EnterBackyard 0x00530390 (vslot 0x3A8): g_ShlGlobals+0x2C8 moves to
  // GetOtherSuitablePet when it was this pet; the carried pet enters too; then SetShouldIBeDeleted(1)
  enterBackyard() {
    const shl = this.shl;
    if (isPet(shl.f2C8, this)) shl.f2C8 = this.getOtherSuitablePet();
    if (this.f4904 !== -1) {
      const x = this.findPetById(this.f4904);
      if (x !== null) x.enterBackyard();
    }
    this.ev('setShouldIBeDeleted', 1);
    this.setShouldIBeDeleted();
  }

  // PetSprite::ResetPet 0x0051B5F0 (vslot 0x914)
  resetPet() {
    this.resetStack(2, 5);
    this.supressNextAutoTransition();
    for (let i = 0; i < 3; i++) this.vm.resetLayeredAction(i);
    if (this.gm) this.gm.deleteAllGoalsBeyondIndex(-1, true);
    this.f3CE4 = null;
    this.stopAnySocialDiversion();
    this.detachSprites(-1, 0x29A);
    this.emotions.initEmotions(this);
    this.lookForward();
    this.f4924 = 1;
    this.f4930 = 0;
    this.eventsQ = [];
    this.f4B58 = 0;
    this.clipOn = 0;
    this.moveAlpoToHere();
  }

  // PetSprite::SetShouldIBeDeleted(1) 0x0054F750 (vslot 0x6C): GetIsFullyInitialized (vslot 0x44C)
  // -> ResetPet (vslot 0x914) and DetachSprites(-1, 0x29A) (vslot 0x3A4); then, outside the screen
  // saver, AlpoSprite::SetShouldIBeDeleted 0x00522760: an AddAlpo'd sprite (+0x3B6C: every pet) goes
  // to the Crib (Oberon::MoveAlpoToHost(GetArea("Crib"), -1)) and +0x1C8 = 1.  Out of the door's
  // host the pet is no longer updated or drawn.  In the screen saver (+0x2B) a pet that is not the saver's own
  // (+0x39AC & 0x200) only waits in the Crib.
  setShouldIBeDeleted() {
    this.resetPet();
    this.detachSprites(-1, 0x29A);
    this.moveAlpoToCrib();
    if (this.shl?.f2B && !this.noSave) return;
    (this.pet.s.vars ??= {}).delete = true;            // +0x1C8 (Oberon frees it: SceneRun)
    this.deleted = true;                               // (vslot 0x68: Match::ScreenAlpo 0x00545980 passes it over)
  }

  // -- position
  // AlpoSprite::SetDrawPoint 0x00522220: rect centred on (x, y), +0x3BD0, grab rect cleared,
  // ClipToPlaypen (only with an Area parent: not inside the door)
  setDrawPoint(x, y) {
    const s = this.pet.s;
    const [cx, cy] = getDrawPoint(s);
    const r = s.rect;
    s.rect = [r[0] + x - cx, r[1] + y - cy, r[2] + x - cx, r[3] + y - cy];
    if (!s.vars) s.vars = {};
    s.vars.moved = true;
    s.vars.s3BB4 = [0, 0, 0, 0];
    this.setDirty();
    if (this.host === 'area' && !s.vars.hostPet && !s.vars.host_toy) clipToPlaypen(this.pet.run, s);   // 0x00522580: the host an Area
  }

  // AlpoSprite::SetDirty(true) 0x00521E90 of the pet: behind a door to that, and from it to the case, as its rect when
  // its own +0x13C is set (no DrawSprites clears it there); a pet another one carries: to that one, its region too
  setDirty() {
    const s = this.pet.s;
    if ((s.vars?.hostPet ?? null) !== null) {
      s.xsWhole ??= true;
      hold.hostedSetDirty(this.pet.run, s, true);
    } else if (!(this.host instanceof Door)) s.xsDirty = s.xsWhole = true;
    else if (s.xsWhole ?? true) this.host.setDirty(s.rect);
  }

  // CharacterSprite::GetSpriteLocation1 0x0052E630: GetDrawPoint (NULL: this pet). Self-test only (the
  // Brain's is locomote.js's)
  getSpriteLocation1(sp) { return getDrawPoint(sp === null ? this.pet.s : sp); }

  setClip(rect, top, bottom) {
    this.clipOn = 1;
    this.clipTop = top;
    this.clipBottom = bottom;
    this.clipRect = [...rect];
  }

  // -- other pets: stand-ins for the self-test; in the port Brain's own versions (spritesearch.js)
  // win. Other pets are sprites (scene objects); brainOf(sp) is a sprite's brain.
  otherPets() { return (this.pet.run.brains || []).filter((b) => !b.deleted).map((b) => b.pet.s); }
  // CharacterSprite::GetOtherPetSprites 0x00531C50 (vslot 0x424): the other pets' sprites
  getOtherPetSprites() { return this.otherPets().filter((sp) => sp !== this.sprite); }
  // CharacterSprite::GetOtherSuitablePet 0x00531EA0 (vslot 0x428): a sprite or null
  getOtherSuitablePet() {
    const o = this.getOtherPetSprites(-1);
    return o.length ? o[0] : null;
  }

  // The inlined g_PetSpriteList scan on +0x3698 -> that pet's brain
  findPetById(i) {
    for (const sp of this.otherPets()) {
      const b = brainOf(sp);
      if ((b.petId ?? null) === i) return b;
    }
    return null;
  }

  // CharacterSprite::MapTraitToRange 0x00531A50 (vslot 0x414). PORT: personality not ported -> the middle
  mapTraitToRange(trait, a, c) {
    const lo = Math.min(a, c), hi = Math.max(a, c);
    return lo + Math.floor((hi - lo) / 2);
  }

  makeVocalSound(sp) { this.ev('unported', 'MakeVocalSound', sp); }   // PORT: vslot 0x818 0x0050B260
  supressNextAutoTransition() { this.vm.suppress = 1; }               // vslot 0xBC
  setFudgerNow(off, v) { this.ev('fudger.setNow', off, v); }          // PORT: Fudger::SetFudgerNow 0x00443F50
  getSpriteDrawRect1(sp) { return [...sp.rect]; }                      // vslot 0x32C; self-test only

  // The pets that are children of the current area itself, in its order (PetzMatch, GetHostList flags 0:
  // 0x0048B340 / 0x0048B060), this one too: not those held, in a basket or behind the door
  petsInArea() {
    const run = this.pet.run, out = [];
    SS.getHostList(SS.areaHost(run), out, new SS.PetzMatch(), 0, run);
    return out;
  }

  // ScriptSprite::SetControlSprite(sp, 0, 0, ball, free) 0x00459DB0 (vslot 0xFC)
  setControlSprite(sp, ball, free) { this._hold(sp, ball, 0, 0, free); }
  // Oberon::MoveAlpoToHost(x, this pet's Host, 0) 0x0054A610
  hostCarried(x) {
    x.leaveHost();
    hold.moveAlpoToHost(this.pet.run, x.sprite, this.sprite, 0);
    x.host = 'area';                             // as AttachSprite leaves it: vars.hostPet is the host
  }

  petRect() { return [...this.pet.s.rect]; }                           // vslot 0x28 GetDrawRect
}

// ======================================================================================= states
// StatePreExitPetDoor::Execute 0x004A15B0 (0xE)
export function statePreExitPetDoor(b, enter, exit) {
  const door = b.pickDoor();
  if (door === null) return;
  let bvar2 = false;
  if (enter) b.f4B78 = 0;
  if (exit) return;
  b.f4B78 += 1;
  if (b.f4B78 === 2) {
    const d = b.pickDoor();
    if (d !== null) d.moveAlpoInside(b);
  }
  if (b.newborn || b.infant) {                     // vslot 0x45C / 0x460
    b.moveAlpoToCrib();
    b.resetStack(2, 5);
    b.supressNextAutoTransition();
    return;
  }
  if (b.f4904 !== -1) {
    const x = b.findPetById(b.f4904);              // QUIRK: NULL deref when not found [ORIG-BUG OB-38]
    if (!x.f491C) {
      bvar2 = true;
      const d = b.pickDoor();
      if (d !== null) d.moveAlpoInside(b);
    } else if (!x.f491B) {
      x.f491B = 1;
      b.f491B = 0;
    }
  } else if (!b.f491C) {
    bvar2 = true;
    const d = b.pickDoor();
    if (d !== null) d.moveAlpoInside(b);
  }
  if (!b.f491B) {
    if (preExitSetup(b, door, bvar2)) return;
  }
  // tail: follow the door
  const c = centre(door.rect);
  if (!sameXY(c, b.f4B80)) {
    const [lx, ly] = b.getSpriteLocation1(b.sprite);
    b.setDrawPoint(lx + c[0] - b.f4B80[0], ly + c[1] - b.f4B80[1]);
    b.clipRect = [...door.rect];
    b.f4B80 = c;
  }
  const [popped, r] = b.popScript();
  if (popped) return;
  if (b.f4B98 && b.cued(3) && !bvar2) door.setOpen(1, 1);
  if (r & 1) {
    if (bvar2) b.pushUAction(0x89);
    else if (b.f4B98) b.newState(ST_EXIT_PET_DOOR);
    else b.newState(ST_WAIT_BEHIND_PET_DOOR);
  }
}

// 0x004A1A07..0x004A1F4D, once (+0x491B). -> true when it returns early
function preExitSetup(b, door, bvar2) {
  const shl = b.shl;
  b.f3E10 = 1;
  const others = b.getOtherPetSprites(-1).map(brainOf);
  if (others.length) {
    for (const p of others) {
      if (b.f4904 === -1) continue;
      if (p === b.findPetById(b.f4904)) continue;
      if (ST_DOOR_STATES.includes(p.sm.cur)) { b.f491C = 0; return true; }
    }
  }
  if (!bvar2 && b.f4904 !== -1) b.f491C = 1;
  b.f491B = 1;
  const locked = door.locked;
  let wait;
  if (!shl.f30) wait = b.getOtherPetSprites(-1).length > 0;
  else if (shl.f274 === 0) wait = !!(locked && b.f4912);
  else if (locked && b.f4912) wait = true;
  else if (b.f4912) {
    wait = false;
    if (b.getPetBiorhythm2(7) < b.petzinfo.f1C) {
      if (crand(b.rng, 100) < (shl.f360 >= 0x4EC ? 75 : 95)) wait = true;
    }
    if (!wait && b.getPetBiorhythm2(7) >= b.petzinfo.f1C) {
      if (crand(b.rng, 100) < 75) wait = true;
    }
  } else wait = false;
  b.f4B98 = wait ? 0 : 1;
  b.f3B70 = 50;
  b.pet.s.z = 50;
  b.setClip(door.rect, -32000, 0);
  if (b.f4904 !== -1) b.findPetById(b.f4904).setClip(door.rect, -32000, 0);
  b.setFudgerNow(0x1E0, 0x40);
  const [cx, cy] = centre(door.rect);
  b.setDrawPoint(cx + 50, cy - 20);
  b.resetStack(2, 5);
  b.supressNextAutoTransition();
  let ball, x, y;
  if (b.f4B98 && !bvar2) {
    ball = b.mapFromUBall(7);
    x = door.rect[0] + (shl.f274 === 0 ? 40 : 10); y = door.rect[3] - 10;
  } else {
    ball = b.mapFromUBall(10);
    x = cx; y = cy + 5;
  }
  // setFudgerRate(0, 2000), setFudgerTarget(0, 0), alignBallToPtSetup(ball, x, y)
  b.vm.pushScriptElements(0x40000039, 0, 2000, 0x4000003A, 0, 0, 0x40000004, ball, x, y, END);
  b.f4B80 = [cx, cy];
  b.setHeadTracking(1, b.sprite, 0, 0x9C4, 0);
  b.lookAtUser();
  b.pushUAction(bvar2 ? 0x89 : 0x189);
  return false;
}

// StateWaitBehindPetDoor::Execute 0x004A22E0 (0xF)
export function stateWaitBehindPetDoor(b, enter, exit) {
  const shl = b.shl;
  const door = b.pickDoor();
  if (door === null) return;
  if (enter) {
    b.f4B7C = 0;
    b.f4B80 = centre(door.rect);
    if (!shl.f30) b.f4B99 = 1;
    else if (shl.f274 === 0) b.f4B99 = 0;
    else b.f4B99 = b.f4912 && !door.locked ? 1 : 0;
    const g = shl.f2C8;                             // 0x004A2441
    if (isPet(g, b) || (b.f4904 !== -1 && isPet(g, b.findPetById(b.f4904)))) shl.f2C8 = null;
    if (!shl.f30) {
      b.f4B30 = b.getOtherSuitablePet();            // +0x4B24 smart pointer
      b.pushUAction(0x261);
      if (b.f4B30 !== null) brainOf(b.f4B30).pushEvent(0x2E, null, b.sprite);   // vslot 0x77C on the other pet
    } else {
      const bl = b.getPetBiorhythm2(7) >= b.petzinfo.f1C;
      b.pushUAction(bl ? 0x87 : 0x88);
      const sp = brainOf(b.getOtherSuitablePet());
      if (sp !== null) sp.pushEvent(0x2E, null, b.sprite);
      if (bl) {
        const ev = (b.rng.rand() >> 2) % 2 === 0 ? 0x10 : 0x11;   // PickFrom2(0x10, 0x11)
        b.ev('banner.BEvent', ev);
        globalEvent(b.pet.run, ev);
      }
    }
    b.f4B9A = 0;
  }
  const snd = b.pet?.snd;                          // XSound +8, the volume its scripts play with: softer behind the door
  if (exit) { if (snd) snd[0] = 0x64; return; }    // 0x004A2674
  if (snd) snd[0] = 0x56;                          // 0x004A268A
  const [popped, r] = b.popScript();
  if (popped) return;
  if (b.cued(5) && b.f4B30 !== null) b.setHeadTracking(1, b.f4B30, 1, 0x9C4, 0);
  const shut = door.state === 0;
  const locked = door.locked;
  const sp = brainOf(b.getOtherSuitablePet());
  const other = sp !== null && sp.f3E10;
  let go = null;
  if (b.f4B7C) {
    // nothing
  } else if (b.f4B99 || (locked && shut)) {
    if (other) go = 'open';
    else if (b.f4B99 && !shut) go = 'gamble';   // 0x004A27C0: the door open (a user click)
  } else if (locked) go = 'go';
  else go = 'open';
  if (go === 'open') {
    if (shut) door.setOpen(1, 1);
    go = 'go';
  } else if (go === 'gamble') {
    b.resetStack(0, 5);
    const t = b.mapTraitToRange(3, 100, 0);
    if (crand(b.rng, 100) < t) b.f4B9A = 1;
    else if (!shl.f30 && b.getOtherPetSprites(-1).length) b.f4B9A = 1;
    else go = 'go';
  }
  if (go === 'go') {
    b.resetStack(1, 5);
    b.newState(ST_EXIT_PET_DOOR);
    return;
  }
  if (b.cued(7) && shl.f274) {
    let snd;
    if (crand(b.rng, 100) < 75) snd = crand(b.rng, 4) + 0x10;   // DoorSwat01..04
    else snd = crand(b.rng, 8);                                // DoorBump01..08
    door.playSound(snd);
  }
  if (b.cued(5)) b.lookAt(b.f4B30);
  if (b.cued(4) && b.vmSprite330C() !== b.f4B20) b.setHeadTracking(1, b.f4B20, 0, 0x9C4, 0);
  if (b.f4B7C && !intersects(b.getSpriteDrawRect1(b.sprite), door.rect)) {
    b.f3B80 = null;
    b.f3B90 = -1;
    b.enterBackyard();
    return;
  }
  if (r & 1) {
    if (b.f4B7C) {
      b.vm.pushScriptElements(0x40000039, 0, 2000, 0x4000003A, 0, 0x20, END);
      b.pushUAction(0x8C);
    } else if (crand(b.rng, 100) >= 60 && !b.f4B9A) {
      if (!shl.f30) {
        b.pushUAction(0x261);
        if (b.f4B30 !== null) {
          brainOf(b.f4B30).pushEvent(0x2E, null, b.sprite);
          b.setHeadTracking(1, b.f4B30, 1, 0x9C4, 0);
        }
      } else {
        b.pushUAction(b.getPetBiorhythm2(7) < b.petzinfo.f1C ? 0x88 : 0x87);
        const o = brainOf(b.getOtherSuitablePet());
        if (o !== null) o.pushEvent(0x2E, null, b.sprite);
      }
    } else {
      b.f4B7C = 1;
      if (crand(b.rng, 100) >= 25 && !b.f4B9A && shl.f30) {
        b.pushUAction(0x8A);
      } else {
        b.pushUAction(0x8B);
        b.vm.pushScriptElements(0x40000039, 0, 2000, 0x4000003A, 0, 0x20, END);
        b.pushUAction(0x8C);
      }
    }
    b.popScript();
  }
}

// StateExitPetDoor::Execute 0x004A2DC0 (0x10)
export function stateExitPetDoor(b, enter, exit) {
  const shl = b.shl;
  const door = b.pickDoor();
  if (door === null) return;
  if (enter) {
    shl.f2C8 = b.sprite;
    b.f4913 = 1;
    const events = petEvents(b);                   // PetSprite +0x3650, the count +0x3654
    const ev = isPure(b) ? 0 : crand(b.rng, events.length);   // PetzInfo+0x5BBA4 -> +0x30
    b.ev('banner.BEvent', ev);
    ownEvent(b.pet.run, events, ev);
    if (b.f4904 !== -1) {                          // 0x004A2F0D: two mothers with their babies out
      for (const p of b.petsInArea()) {
        const o = brainOf(p);
        if (o.f4904 !== -1 && o.petId !== b.petId) {
          warningWithShutoff(b.pet.run, b.pet.s, 0x3A, 0x15A7, 0x15A8, 'f171');
          break;
        }
      }
    }
    b.f4B7C = 0;
    b.f4B78 = 0;
    if (shl.f274 === 0) {
      b.pushUAction(0x18B);
    } else {
      const r = b.petRect();                       // vslot 0x28 GetDrawRect
      if (r[3] - r[1] > 0x82 && shl.f30) {
        if (b.adjSpecies === 0 && b.getPetBiorhythm2(0) > 50 && crand(b.rng, 100) < 50) b.pushUAction(0x18A);
        else b.pushUAction(0x18D);
      } else if (b.getPetBiorhythm2(0) > 50 && crand(b.rng, 100) < 50) b.pushUAction(0x18A);
      else if (b.getPetBiorhythm2(0) > 20 && crand(b.rng, 100) < 75) b.pushUAction(0x18B);
      else b.pushUAction(0x18C);
    }
  }
  if (exit) {
    door.setOpen(0, 1);                            // releases the hold: the door shuts next tick
    b.f3B80 = null;
    b.f3B90 = -1;
    b.clipOn = 0;
    if (b.f4904 !== -1) b.findPetById(b.f4904).clipOn = 0;   // QUIRK: NULL deref when not found [ORIG-BUG OB-38]
    return;
  }
  const old = b.f4B78;
  b.f4B78 += 1;
  if (old > 5 && crand(b.rng, 100) < 10) b.makeVocalSound(null, true);
  const [popped, r] = b.popScript();
  if (popped) return;
  if (b.cued(0)) {
    b.f4B7C = 1;
    b.f4B80 = centre(door.rect);
    b.setClip(door.rect, -20, 0);
    let x = null;
    if (b.f4904 !== -1) {
      x = b.findPetById(b.f4904);
      x.setClip(door.rect, 0, -20);
    }
    b.f3E10 = 0;
    b.moveAlpoToHere();
    b.ev('postMessage', 0x85D);                    // to the dialog g_DlgGlobals+0x24, if any
    postPhoto(b.pet.run);
    if (b.f4904 !== -1) {
      x.f3E10 = 0;
      b.setControlSprite(x.sprite, b.mapFromUBall(3), x.adjSpecies === 0 ? 0x24 : 0x36);
      b.hostCarried(x);
    }
    if (b.getPetBiorhythm2(7) < b.petzinfo.f1C) b.pushEvent(0, null, b.sprite);
    // 0x004A345A: not those held, in a basket, behind the door
    for (const p of b.petsInArea()) if (p !== b.sprite) b.pushEvent(0, null, p);
  }
  const c = centre(door.rect);
  if (b.f4B7C && !sameXY(c, b.f4B80)) {
    const [lx, ly] = b.getSpriteLocation1(b.sprite);
    b.setDrawPoint(lx + c[0] - b.f4B80[0], ly + c[1] - b.f4B80[1]);
    b.clipRect = [...door.rect];
    b.f4B80 = c;
  }
  if (r & 1) b.gm.setGoalProcessing(true);       // [+0x3D54] vslot 0x2C
}

export const STATES = { [ST_PRE_EXIT_PET_DOOR]: statePreExitPetDoor,
  [ST_WAIT_BEHIND_PET_DOOR]: stateWaitBehindPetDoor, [ST_EXIT_PET_DOOR]: stateExitPetDoor };

// ============================================================================ coming out
// The end of PetSprite::InitPetSprite 0x0054CF90 outside the screen saver: +0x491B = 0, +0x4912 =
// param 6 (= !LoadPetz param 2), Oberon::MoveAlpoToHere(pet, -1), GoalManager+0x20 = 0, NewState(0xE).
// PORT: the rest of InitPetSprite (and its rand() draws) is the pet's creation
export function initPetSpriteTail(b, wasOut = false) {
  if (!b.shl?.f2B) b.f3E10 = 1;                    // 0x0054DAD7
  b.sprite.z = b.f3B70;                            // (the ctor's: seen where no door sets it, in a Trn)
  b.f491B = 0;
  b.f4912 = wasOut ? 0 : 1;
  b.pet.run.stamp?.(b.sprite);                     // 0x0054DF02 Oberon::AddAlpo: a baby born in LoadPetzInfo is before her
  b.moveAlpoToHere();
  if (b.shl?.f2B) {                                  // the screen saver, 0x0054DF2C: from far outside one of the edges
    const [L, T, R, B] = b.pet.run.playpen;
    let x, y;
    b.gm.processing = true;
    if (percentChance(b, 0x32)) {
      x = rand2(b, 0, R - L);
      y = percentChance(b, 0x5F) ? -10000 : B - T + 10000;
    } else {
      x = percentChance(b, 0x32) ? -10000 : R - L + 10000;
      y = rand2(b, 0, B - T);
    }
    b.setDrawPoint(x, y);
    b.pushUAction(1);
    b.gm.addGoal(new GoalToken(0x60, 0x63, EMPTY_SPRITE, EMPTY_SPRITE, -1, -1, -1));
    return;
  }
  if (b.gm !== null) b.gm.processing = false;
  b.newState(ST_PRE_EXIT_PET_DOOR);
}

// Sprite_Case::LoadPetz 0x0055E9E0 (vslot 0x2E0)(id, wasOut, errors, _). adopted: PetzInfo::
// s_AdoptedPetLoadInfo entries {id, species, f314, brain}; makePet(entry) stands for DLLNew + breed
// vslot 0x444 (InitPetSprite) and returns a Brain (PORT). pets: the g_PetSpriteList brains the id is
// checked against (default the case run's brains). A brain whose start was deferred (no GoalManager
// yet: oberon.js) is started here, its start running InitPetSprite's tail; else the tail runs
// here. -> the brain, or null
// errors: say why a pet cannot come (true from the menu, false from CheckForPetToComeOut 0x0056F212)
export function loadPetz(c, shl, adopted, petId, wasOut, makePet, pets = null, errors = false) {
  const run = c.run;
  const slot = c.pick;
  for (const b of pets ?? run.brains ?? []) {
    if ((b.petId ?? null) === petId) { c.pick = -1; return null; }
  }
  shl.f368 = (crand(run.rng, 30) + 15) * 14;
  shl.f364 = shl.f360;
  c.pick = -1;
  hostDirty(c.run, c.s);                             // 0x0055EA91
  for (const e of adopted) {
    if (e.id !== petId) continue;
    if ((e.species === 1 && shl.f278 === 0) || (e.species === 0 && shl.f278 === 1)) {   // 0x0055EAFE: the product not installed
      if (errors && run.session) run.session.warnErrMessage(0x39, 0x159A, 0x1589, e.species === 1 ? ['Dogz', 'Dogz II'] : ['Catz', 'Catz II']);
      return null;
    }
    if ((e.f314 ?? 0) & 0xC00) {                       // DIALOG 167, ImportConfirmDlgProc 0x00541E00
      if (!run.session) run.event(null, 'importConfirmDlg', petId);
      else {                                           // PORT: a task; the pet is made after its answer
        run.session.startTask(confirmAndLoad(run.session, e, () => loadEntry(c, e, slot, wasOut, makePet, errors)));
        return null;
      }
    }
    return loadEntry(c, e, slot, wasOut, makePet, errors);
  }
  return null;
}

// LoadPetz from DLLNew on. No such breed DLL (FindLoadInfo): NULL, and with errors (0x0055EE9A)
// WarnErr_MessageStr2(0x2D for a breed of the product, LoadInfo+0x314 bit 0, else 0x2E; the DLL's path (PORT:
// without the game's folder), the pet's name)
function loadEntry(c, e, slot, wasOut, makePet, errors = false) {
  if (e.module === '') {
    if (slot >= 0) c.pickSlots[slot] = null;           // 0x0055EC79: the slot gets DLLNew's NULL, whoever was in it
    if (errors && c.run.session) {
      const li = e.loadinfo;
      c.run.session.warnErrMessage(0x2E - (li.flags & 1), 0x159A, 0x159B, [cstr(li.path), e.name]);
    }
    return null;
  }
  const b = makePet(e);
  if (b === null || b === undefined) {
    if (slot >= 0) c.pickSlots[slot] = null;
    return null;
  }
  // the slot's XTSmartPtr gets DLLNew's pet before InitPetSprite (0x0055EC79), whose FixIconList
  // (born.js: a grown-up baby) may re-point it (+iconFixedTo)
  if (slot >= 0) c.pickSlots[slot] = b.iconFixedTo ?? b;
  if (b.gm === null || b.gm === undefined) b.start(null, wasOut);   // GoalManager, then the tail (petbrain)
  else initPetSpriteTail(b, wasOut);
  if (wasOut) (slot >= 0 ? c.pickSlots[slot] : b).pushLayeredUAction(0x265, 1, 2);   // the slot's pet, re-read (0x0055ED76)
  return b;
}

// 0x0056EE0D: PetzInfo+0x44 = time(NULL), before he is made: he finds no day gone by, and does not run off
function outNow(run, e) {
  e.days_since_out = 0;
  const ses = run.session ?? null;
  if (ses === null || !e.petzinfo) return;
  const b = e.brain ?? null;
  if (b !== null && !b.freed) b.petzinfo.f44 = ses.timeNow();
  e.petzinfo.pod.time_44 = ses.timeNow();
}

// PetModule::CheckForPetToComeOut 0x0056EC60, once per frame from the shell. opts.case: g_Case_ptr (default run.case);
// opts.pets: GetNonDependentPetsArray's pets out in the current area (default run.brains);
// opts.allPets: g_PetSpriteList for LoadPetz (oberon.js passes all three).
// It runs in a TransitionArea too, where a pet that comes out is lost [ORIG-BUG OB-640]
export function checkForPetToComeOut(run, shl, adopted, makePet, opts = {}) {
  const rng = run.rng;
  const c = opts.case ?? run.case;
  shl.f360 = run.tick;
  let idx = -1;
  if (shl.f348[0] !== 0 && shl.f274 && (shl.f360 === 1 || shl.f360 === 0x38)) {
    for (let i = 0; i < 2; i++) if (shl.f348[i] !== 0) idx = i;
  }
  shl.f368 -= 1;
  if (shl.f368 > 0 && idx === -1) {
    if (!(shl.f1C && shl.f360 === 0xE)) return null;
  }
  // GetNonDependentPetsArray 0x0056E600: the pets out (PetzMatch, vslot 0x138 false)
  const pets = (opts.pets ?? run.brains ?? []).filter((b) => !b.deleted);
  let flag = false;
  for (const b of pets) {
    if (idx !== -1 && (b.petId ?? null) === shl.f348[idx]) {
      flag = true;
      shl.f348[idx] = 0;
      idx = -1;
    }
  }
  let out = null;
  if (freeToTakeOut(shl, c, pets, run.adpt ?? null, adopted.length) && !flag) {
    let chosen = -1, neglected = -1, best = -1;
    const notout = [];
    if (shl.f274) {
      // GetPetsNotOut 0x0056E830
      const idsOut = new Set(pets.map((b) => adoptedId(b)));
      adopted.forEach((e, i) => {
        if (idx !== -1 && shl.f348[idx] === e.id) chosen = i;
        if (!idsOut.has(e.id) && !e.runaway && !e.dependent && !(shl.f2B && e.withYoung)) notout.push(i);
      });
      if (idx !== -1) shl.f348[idx] = 0;                 // 0x0056E9CB: asked for once, whoever comes
      if (notout.length && !shl.f2B) {
        // GetMostNeglectedPet 0x0056EA00
        for (const i of notout) {
          const e = adopted[i];
          if ((e.days_since_out ?? 0) > 0) {
            const v = e.bio7 ?? 0x32;
            if ((best < v || crand(rng, 100) < 50) && (e.f1C ?? 0) <= v) { neglected = i; best = v; }
          }
        }
      }
    }
    if (neglected >= 0 && chosen === -1) {
      if (crand(rng, 100) < 30) outNow(run, adopted[neglected]);
      chosen = neglected;
    }
    if (chosen === -1) chosen = randomPetToComeOut(rng, shl, notout, pets);
    if (chosen >= 0 && shl.f274 === 0) {
      // an s_DownloadedPetz index, not an adopted one: Sprite_Adpt::LoadPetz(idx + 3000, local_1c != -1,
      // false) (0x0056F1C7; adoption.js); without one (PORT) an event
      if (run.adpt) out = run.adpt.loadPetz(chosen + 3000, idx !== -1, false);
      else run.event(null, 'Sprite_Adpt::LoadPetz', chosen + 3000);
    } else if (chosen >= 0) {
      const e = adopted[chosen];
      if ((opts.allPets ?? pets).some((b) => adoptedId(b) === e.id && (b.deleted || b.pet?.s.vars?.delete))) {
        // 0x0056EE46: one with its PetzInfo is on its way out (vslot 0x68)
      } else if (shl.f2B) {
        out = comeIntoSaver(run, shl, e, opts.allPets ?? pets);
      } else if (!((e.f314 ?? 0) & 0xC00) && !e.dependent) {
        out = loadPetz(c, shl, adopted, e.id, idx !== -1, makePet, opts.allPets ?? null);
      }
    }
  }
  if (shl.f274 && !shl.f2B) shl.f368 = (crand(rng, 30) + 30) * 14;
  else shl.f368 = (crand(rng, 8) + 2) * 14;
  return out;
}

// +0x3E1A, the id of the adopted pet this one is: its own +0x3698 but for the screen saver's copies
export const adoptedId = (b) => (b.ssvEntry ? b.ssvEntry.id : b.petId ?? null);

// 0x0056EEA2 in the screen saver: the one live sprite of that adopted pet comes
// itself, else a second one is made with the same PetzInfo
function comeIntoSaver(run, shl, e, allPets) {
  if (e.withYoung || e.dependent || shl.fF) return null;
  if (e.module === '') return null;                  // PORT: of the game that is not installed
  const alive = allPets.filter((b) => adoptedId(b) === e.id);
  const ses = run.session;
  if (alive.length !== 1) return ses.makeSaverPet(run, e);
  const b = alive[0];
  if (b.f3E10) {
    b.f3E10 = 0;
    b.clipOn = 0;
    b.f4913 = 1;
    for (const f of [17, 18]) {
      b.pet.vm.fudge.fudgers[f].aimOff = 1;
      b.pet.vm.fudge.fudgers[f].setFudgerNow(0);
    }
  }
  b.gm.processing = true;
  b.leaveHost();
  ses.transferPet(b, run);
  b.moveAlpoToHere();
  ses.switchToNewEnvironment(b);
  return b;
}

// PetModule::GetIsFreeToTakeOutPet 0x0056E790 (in the screen saver: fewer than 2 pets out and one adopted): fewer than 2 pets out, +0x4DC /
// +0x4D8 clear, a free slot (the case's PickLoadPetz; in the adoption centre Sprite_Adpt::PickLoadPetz
// 0x005597D0, `adpt`, adoption.js; none outside a session: free); then false while the first pet out still has +0x3E10
function freeToTakeOut(shl, c, pets, adpt = null, nAdopted = 1) {
  let ok = false;
  if (shl.f2B) return pets.length < 2 && nAdopted > 0;
  if (pets.length < 2 && !shl.f4DC && !shl.f4D8) ok = shl.f274 ? c.pickLoadPetz() : (adpt ? adpt.pickLoadPetz() : true);
  if (pets.length && pets[0].f3E10 === 1) ok = false;
  return ok;
}

// DownloadInfo::s_DownloadedPetzCount 0x0064380C: the .dog files unless Catz-only (shl+0x278 == 0),
// the .cat files unless Dogz-only (1). PORT: the 11 + 11 breeds of the two CDs (breedinit.js)
export function downloadedPetzCount(shl) {
  const keys = Object.keys(BREED_INIT);
  const cats = keys.filter((k) => k.startsWith('Catz/')).length;
  const dogs = keys.filter((k) => k.startsWith('Dogz/')).length;
  const p = shl.f278 ?? 2;
  return (p !== 1 ? cats : 0) + (p !== 0 ? dogs : 0);
}

// PetModule::GetRandomPetToComeOut 0x0056EAE0. The screen saver: %100 < (pets out ? 50 : 100) -> any of them. Adoption centre (shl+0x274 ==
// 0, 0x0056EB4E): draw A %100 < (pets out ? 5 : 50), then draw B rand2(0, count - 1) over
// s_DownloadedPetz (no draw for one breed); a playscene: below
function randomPetToComeOut(rng, shl, notout, pets) {
  if (shl.f2B) {
    if (!notout.length || crand(rng, 100) >= (pets.length ? 0x32 : 100)) return -1;
    return notout[crand(rng, notout.length)];
  }
  if (!shl.f274) {
    if (crand(rng, 100) >= (pets.length ? 5 : 0x32)) return -1;
    const n = downloadedPetzCount(shl);
    if (n <= 0) return -1;
    return n - 1 <= 0 ? 0 : crand(rng, n);
  }
  if (!notout.length) return -1;
  const longAlone = !pets.length && shl.f360 - shl.f364 > 0x690;
  const first = !!shl.f1C && shl.f360 === 0xE;
  if (crand(rng, 100) < (pets.length ? 5 : 20) || longAlone || first) {
    if (pets.length && !(shl.f360 > 0x348)) return -1;
    return notout[crand(rng, notout.length)];
  }
  return -1;
}

// ------------------------------------------------------------------------------------------------
// py's `import petcase as _PC`: CaseMixin's members fill what the Brain class lacks,
// the door states join the registry, and Brain.pet_id is the sprite's id (spritesearch sprite_id)
export function installCase(cls, states = null) {
  const proto = cls.prototype;
  for (const k of Object.getOwnPropertyNames(CaseMixin.prototype)) {
    if (k === 'constructor' || k in proto) continue;
    Object.defineProperty(proto, k, Object.getOwnPropertyDescriptor(CaseMixin.prototype, k));
  }
  if (states) Object.assign(states, STATES);
  Object.defineProperty(proto, 'petId', { get() { return SS.spriteId(this.sprite); }, configurable: true });
}
