// Music Box (Toyz/Music Box.toy, Sprite_MBox_H1): The pets' side: the DLL's goal
// MusicBox_behavior, plan MusicBox_plan and state StateMusicMetascript registered with
// SBehaviorRegistry, PatchDownloadedScripts giving a pet the downloaded scripts (scriptvm.js
// loadDownloadedScripts).  The dog's _DOG_MBOX_H1.bhd is a version 14 file: its load always throws,
// so a dog never dances.  [ORIG-BUG OB-69]
import { GrabToy, toyRunClicksGrabbed, toyRunClicksDropped, getGrabbing, userGrab, userStopped, setUserStop,
  pressFrame, cursorIn } from './_grab.js';
import { initAdj } from './White_Pillow.js';
import { getDrawPoint, setDrawPoint } from '../scenebeh/_engine.js';
import { setDirtyRect } from '../xstage.js';
import { deleteDigSprite } from '../petbrain.js';
import { GoalToken, EMPTY_SPRITE as EMPTY, N_EXE_GOALS, registerGoal, registerPlan, registerState, regList, cDiv, rand2,
  areWeAsleep } from '../goalmanager.js';
import { planTail, rewardAndSucceed } from '../goalexec.js';
import { adj04or05, isEmpty, DataValue } from '../goalfilters.js';
import { parseScp } from '../scriptvm.js';
import { getHostList, areaHost, PetzMatch, M_ALL, isToy } from '../spritesearch.js';
import * as hold from '../hold.js';
import { normAngle } from '../locomote.js';
import { timeGetTime } from '../petinit.js';

const ADJ = [[2, 0x11], [6, 0], [7, 0xD], [8, 50, 11], [9, 50, 11], [10, 32, 5], [0x13, 20, 11], [0x1A, 20, 11],
  [0x1B, 75, 11]];
const SONGZ_DIR = 'Songz';
// PORT: the FindFiles order taken as sorted by name (Resource\Songz, the same 17 files on both CDs)
export const SONGZ = ['Blinky.wav', 'Calypso.wav', 'Circus.wav', 'Country.wav', 'Dance.wav', 'Happy.wav', 'Leopardy.wav',
  'LoveAccordian.wav', 'LovePiano.wav', 'LoveStrings.wav', 'Lullaby.wav', 'Patio.wav', 'Plinky.wav', 'Pop.wav', 'Rap.wav',
  'Rock.wav', 'Spy.wav'];

const OWN = 'Toyz/Music_Box';              // the DLL's library list (+4): its own resources
export const DL_CAT = '\\ptzfiles\\cat\\_cat_mbox_h1\\_cat_mbox_h1.scp';
export const DL_DOG = '\\ptzfiles\\dog\\_dog_mbox_h1\\_dog_mbox_h1.scp';
const GOAL_BYTES = [0, 0, 1, 0, 1, 0, 0, 0];   // +0x14..+0x1B (Goal::Goal(.., 1, ..) then +0x18 = 1)
const GOAL_KEY = ['DEF ', 0x4E95];
const CAT_UA = { ua9: 100006, c1: 100003, c2: 100009, e: 100008, low: 100012 };
const DOG_UA = { ua9: 100009, c1: 100006, c2: 100012, e: 100011, low: 100015 };
// the resources, loaded by T.preload: name -> { scp, bhd } (the parsed .scp, the dog's BHD buffer)
const DL = new Map();
let dlIo = null;

const toyBeh = (b, sp) => (sp && typeof sp === 'object' ? b.pet.run.beh[sp.id] ?? null : null);
const trait = (b, i) => b.getTraitValue2(b.sprite, i);         // vslot 0x418
const r100 = (b) => (b.rng.rand() >> 2) % 100;

// -- the goal MusicBox_behavior ------------------------
function goalIndex(b) {
  const lst = regList(b.pet.run, 'dllGoals');
  for (let i = 0; i < lst.length; i++) if (lst[i].fourcc === GOAL_KEY[0] && lst[i].cls === GOAL_KEY[1]) return N_EXE_GOALS + i;
  return -1;
}

// Goal Filter 0x10002700
export function goalFilter(b, context, event, sp1, sp2) {
  if (b.f4904 !== -1 && !GOAL_BYTES[5]) return null;
  if (b.getIsNewborn() && !GOAL_BYTES[6]) return null;
  if (b.getIsInfant() && !GOAL_BYTES[7]) return null;
  if (context !== 0 || b.shl30() === 0) return null;
  if (!b.amIOkToDoStuff()) return null;
  if (b.getIsNewborn()) return null;
  if (adj04or05(b, sp1)) return null;
  if (sp1 === null || sp1 === EMPTY) return null;
  if (b.isSpriteInStrongContainer1(sp1)) return null;
  if (b.getAdjValueOf(sp1, 2) !== 0x11) return null;
  if (!b.iFeelOkAbout(sp1)) return null;
  if (b.iFeelFinickyAbout(sp1)) return null;
  const att = sp1 === EMPTY ? 0 : b.matchAttitudeSprite(new DataValue(100, 100), sp1);
  if (!isEmpty(sp2)) { if (sp2 !== b.cursorSprite) return null; } else sp2 = EMPTY;
  const prio = [0x14, 5, 6, 0x15, 4, 0xD].includes(event) ? 0x62 : 0x19;
  if (sp2 !== b.cursorSprite || event === 0x13) {
    const t = b.gm.getGoalFromHistory(goalIndex(b));
    if (t !== null && Math.trunc(b.gm.clock() - t) < 30) {
      if (r100(b) < 0x5F) return null;
    }
  }
  return [cDiv(att, 3) + 1000, prio, sp1, sp2, -1, -1, -1];
}

// Goal Execute 0x10002B20
export function goalExecute(b, g) {
  const st = g.status;
  if (st !== 0) { if (st > 2 && st <= 4) g.status = 5; return; }
  if (r100(b) < 0x1E && goalSlot10(b) && g.priority === 0x62) {
    g.f138 = 1;
    goalSlot14(b, g.sp1, 0x62);
    g.status = 5;
    return;
  }
  if (b.f338C > 0) { g.status = 5; return; }
  const name = b.getAdjValue(1) === 1 ? DL_DOG : DL_CAT;
  const beh = toyBeh(b, g.sp1);
  // PORT: a toy without the vslot (ToySprite's own) answers false
  if (!beh?.patchDownloadedScripts || !beh.patchDownloadedScripts(b.pet.run, g.sp1, b, name, b.getAdjValue(1) === 1)) {
    g.status = 5;
    return;
  }
  b.f3CE8 = b.gm.activeGoalToken().goal;
  g.f138 = 1;
  if (b.getAdjValueOf(g.sp1, 2) !== 0x11) { g.status = 5; return; }
  g.pt.plan = g.sp1.vars.s3C70;
}

// Goal vslot 0x10 0x10002C60
export function goalSlot10(b) {
  let p = 10;
  if (trait(b, 0) > 0x4B && trait(b, 1) < 0x19 && trait(b, 2) > 0x4B) p = 100;
  if (trait(b, 3) < 0x32) p = 0x4B;
  if (trait(b, 0) < 0x19 && trait(b, 1) > 0x4B && trait(b, 2) < 0x19) p = 2;
  if (areWeAsleep(b)) return r100(b) < p;
  return true;
}

// Goal vslot 0x14 0x10002D30
export function goalSlot14(b, sp, prio) {
  const f13 = trait(b, 2) >= 0x32 && r100(b) < 0x5A;
  const run = trait(b, 3) < 0x32 && r100(b) < 0x5A;
  const snub = trait(b, 9) > 0x32 && r100(b) < 0x5A;
  const add = (gid, a = -1, b2 = -1, c = -1) => b.gm.addGoal(new GoalToken(gid, prio, sp, EMPTY, a, b2, c));
  if (run) add(0x52, 0, -1, -1);
  else if (f13) {
    const dog = b.getAdjValue(1) === 1;
    if (r100(b) < (dog ? 0x1E : 0xA)) add(0x19, 0x1F1, 1, -1);
    else if (b.getAdjValue(1) === 0) add(snub ? 0x5C : 0x61);
    else if (r100(b) < 0x14) add(9);
    else add(0xE);
  } else add(0x47);
}

// -- the plan MusicBox_plan: Execute 0x100035E0 -------
export function planExecute(b, pt) {
  const before = pt.plan;
  if (pt.status === 0) { pt.status = 1; pt.f6C = 0; b.gm.setupGoToStep(pt, 8); return; }
  const s = pt.step, sp1 = pt.sp1;
  if (s === 8) {
    b.resetLocomoteVariables0();
    b.f3D60 = b.f3E08 * 2; b.f3D64 = -0x40; b.f3D68 = 0x40; b.f3D75 = 0; b.f3D81 = 1; b.f3D78 = pt.f6C;
    b.locomoteToSprite1(pt.p1);
  } else if (s === 0xC) {
    const hi = trait(b, 2) >= 0x32 && r100(b) < 0x5A;
    const bio = b.getPetBiorhythm2(0);
    const t0 = trait(b, 0);
    if (bio >= 0x5F && r100(b) < 0x32) b.setPetBiorhythm3(0, 0x59);
    const low = bio < 0x1E || (bio < 0x32 && t0 < 0x19 && r100(b) < 0x14) ||
      b.getOverallEmotionValue(4) > 0x32 || b.getOverallEmotionValue(6) > 0x32 || r100(b) < 5;
    if (low) {
      pt.f50 = (b.getAdjValue(1) === 1 ? DOG_UA : CAT_UA).low;
      if (bio >= 0x1E && r100(b) < 0x19) b.setPetBiorhythm3(0, 0x1D);
    } else {
      let pick;
      if (hi && (bio < 0x5F || r100(b) < 0x32) && r100(b) < 0x55) pick = 'ua9';
      else if (r100(b) < 2) pick = 'ua9';
      else if (bio > 0x3C || (bio > 0x1E && t0 > 0x4B) || r100(b) < 5) pick = 'e';
      else if (r100(b) < 0x3C) pick = 'c1';
      else pick = 'c2';
      pt.f50 = (b.getAdjValue(1) === 1 ? DOG_UA : CAT_UA)[pick];
    }
    if (b.getAdjValue(1) === 1) planSlot10(b, sp1, pt.f50, 0, sp1, pt.sp2);
    else planSlotC(b, sp1, pt.f50, 0, sp1, pt.sp2);
  } else if (s === 0xD) {
    const beh = toyBeh(b, sp1);
    if (b.getAdjValueOf(sp1, 2) === 0x11 && !(beh && beh.getPlaying(b.pet.run, sp1))) {
      b.resetStack(0, 5);
      b.gm.setupGoToStep(pt, 0x10);
      return;
    }
    const a = b.pet.run.playpen, r = b.getDrawRect();
    let w = 0, h = 0;
    if (a[0] < r[2] && a[1] < r[3] && a[2] > r[0] && a[3] > r[1]) {
      w = Math.min(a[2], r[2]) - Math.max(a[0], r[0]);
      h = Math.min(a[3], r[3]) - Math.max(a[1], r[1]);
    }
    if (w < 0x1E || h < 0x1E) { pt.f6C = 1; b.gm.setupGoToStep(pt, 8); return; }
  } else if (s === 0x10) {
    planSlot14(b, sp1, 1, 0, sp1, pt.sp2, 1);
    b.lookAtSprite1(sp1);
  } else if (s === 0x14) {
    rewardAndSucceed(b);
    return;
  }
  planTail(b, pt, before);
}

const stateOf = (toy) => (toy && typeof toy === 'object' ? toy.vars.s3C74 : 1);

// Plan vslot 0xC 0x10003AE0 (a cat)
export function planSlotC(b, toy, ua, a2c, sp1, sp2) {
  b.f4B98 = a2c; b.resetStack(0, 5); b.f4B34 = 0; b.f4B20 = sp1; b.f4B30 = sp2;
  b.pushCatAction(ua);
  b.newState(stateOf(toy));
}

// Plan vslot 0x10 0x10003BE0 (a dog)
export function planSlot10(b, toy, ua, a2c, sp1, sp2) {
  b.f4B98 = a2c; b.resetStack(0, 5); b.f4B34 = 0; b.f4B20 = sp1; b.f4B30 = sp2;
  b.pushDogAction(ua);
  b.newState(stateOf(toy));
}

// Plan vslot 0x14 0x10003CE0
export function planSlot14(b, toy, ua, a2c, sp1, sp2, reset) {
  b.f4B34 = ua; b.f4B20 = sp1; b.f4B30 = sp2; b.f4B98 = a2c;
  if (reset) b.resetStack(0, 5);
  b.newState(stateOf(toy));
}

// -- the state StateMusicMetascript: Execute 0x10003E20 ----------------------------------------
export function stateExecute(b, enter, exit) {
  if (enter) {
    b.f4B7C = 0; b.f3EA4 = b.f4B98; b.f4B99 = 0;
    if (b.f4B34 !== 0) b.pushUAction(b.f4B34);
  }
  if (exit) {
    if (b.f4AD0 !== null) { deleteDigSprite(b); b.f4AD0 = null; }
    b.stopAnySocialDiversion();
    b.ev('fudger.setDriftTarget', 0x1E0, 0);
    return;
  }
  b.ifOffscreenThenAnimateOnscreen();
  const [popped, r] = b.popScript();
  if (popped) return;
  if (b.cued(5)) b.lookAt(b.f4B30);
  if (b.cued(4) && b.vmSprite330C() !== b.f4B20) b.lookAt(b.f4B20);
  if (b.cued(6) && b.f4B9A) {
    const t = b.f4B20;
    const v = rand2(b, 5, 0x14);
    const a = normAngle(b.getSpriteRotation1(b.sprite) - 0x80);
    if (isToy(t)) { hold.setSpeed(t, v); hold.setAngle(t, a); } else {
      b.ev('sprite.setSpeed', t, v);
      b.ev('sprite.setAngle', t, a);
    }
    b.setUsed(t);
  }
  if (r & 1) b.setPlanStepStatus(3);
}

const offset = (b, dx, dy) => [b[0] + dx, b[1] + dy, b[2] + dx, b[3] + dy];
const soundOn = (run) => (run.shl ? !!(run.shl.f380 ?? 1) : true);     // g_ShlGlobals+0x380
function setCursor49C(run) { if (run.shl) run.shl.f49C = 10; }           // g_ShlGlobals+0x49C = 10
const hostIsArea = (run, t) => run.inArea(t) || run.crib.includes(t);  // __RTDynamicCast(host, Area)

export class T extends GrabToy {
  static GRAB_CURS = 5;                   // +0x366C: the DLL ctor 0x10001214
  // the downloaded scripts (the cat's and dog's .scp, the dog's BHD), for PatchDownloadedScripts
  static async preload(io, run, name) {
    dlIo = io;
    for (const [nm, stem] of [[DL_CAT, '_CAT_MBOX_H1'], [DL_DOG, '_DOG_MBOX_H1']]) {
      if (DL.has(nm)) continue;
      const scp = parseScp(await io.fetchBuf(`${OWN}/SCP/${stem}.scp`), `${stem}.scp`);
      const bhd = nm === DL_DOG ? await io.fetchBuf(`${OWN}/BHD/${stem}.bhd`) : null;
      DL.set(nm, { scp, bhd, stem });
    }
  }

  constructor(run, t) {
    super(run, t);
    Object.assign(t.vars, { f365C: true, f365D: true, f365E: true, f3660: true, saveable: true, s366C: 5,
      want: false, open: false, playing: false, love: false, snd: false, lid: [0, 0, 0, 0], push: [0, 0, 0, 0],
      push_on: false, push_i: 0, push_f: 0, push_n: 0, song: 0, timer: 0, songs: [], dl_time: [0, 0, 0, 0],
      dl_pet: null, dl_idx: 0, push_draw: null });
  }

  // InitToyExtraCode 0x10001420: 7 + 1 rand()
  initExtra(run, t, first) {
    if (first) initAdj(this, run, t, ADJ);
    const v = t.vars, st = t.strip;
    v.push_i = st.commentIndex('PushA');
    v.push_n = st.commentCount(v.push_i);
    v.songs = [...SONGZ];
    if (v.songs.length) v.song = (run.rand() >> 2) % v.songs.length;
    v.dl_time = [0, 0, 0, 0];
    v.dl_pet = null; v.dl_idx = 0;
    v.s3C70 = registerPlan(run, 'DEF ', 'MusicBox_plan', planExecute);
    v.s3C74 = registerState(run, 0x61FD, 'DEF ', 'StateMusicMetascript', stateExecute);
    registerGoal(run, GOAL_KEY[0], GOAL_KEY[1], 'MusicBox_behavior', GOAL_BYTES, goalExecute, goalFilter);   // (the index is not kept)
  }

  // PatchDownloadedScripts 0x100024E0 (vslot 0x1F0). `b`: the pet's brain.
  // The dog's frames: XBallzDataBase::LoadDownloadedFrames 0x00428B40 (its BHD is version 14: thrown). [ORIG-BUG OB-69]
  patchDownloadedScripts(run, t, b, name, loadFrames) {
    const v = t.vars, lst = [];
    getHostList(areaHost(run), lst, new PetzMatch(M_ALL), 0, run);
    let i = 0;
    lst.forEach((q, k) => { if (q === b.sprite) i = k; });
    if (!(i >= 0 && i < 4)) i = 0;
    if (b.f338C > 0 || b.f3389 || b.f3E10 || !b.gm.processing) return false;
    const now = Math.trunc(timeGetTime(run) / 17) >>> 0;
    if (!(((v.dl_time[i] + 0xB4) >>> 0) < now)) return false;
    v.dl_time[i] = Math.trunc(timeGetTime(run) / 17);
    const vm = b.vm, dl = DL.get(name);
    let frames = null;
    if (loadFrames) {
      frames = () => {
        const log = [];
        try {
          vm.fd.xb.loadDownloadedFrames(dl ? dl.bhd : null, (g) => dlIo.fetchBuf(`${OWN}/BDT/${dl.stem}${g}.bdt`),
            { dir: OWN, prefix: dl?.stem }, log, name);
        } finally {
          for (const m of log) vm.ev('log', m);
        }
      };
    }
    if (!vm.loadDownloadedScripts(dl ? dl.scp : null, frames)) return false;
    v.dl_pet = b.sprite && typeof b.sprite === 'object' ? b.sprite.id ?? null : null;   // PORT: the pet's id
    v.dl_idx = i;
    return true;
  }

  songPath(t) { return `${SONGZ_DIR}/${t.vars.songs[t.vars.song]}`; }

  // XSoundPlay(name, {100, 0, 0, loop}) 0x00467AF0, vslot 0x2F4(name), PushEventToAllPetz(0x11, ..)
  playSong(run, t) {
    const path = this.songPath(t);
    run.event(t, 'sound_file', path, 1, 100, 0, 0);
    this.setSongName(t, path);
    run.event(t, 'petEvent', 0x11);
  }

  stopMine(run, t) { run.event(t, 'sound_stop_mine'); }   // XSound::XSoundStopMine 0x00467D60

  // the dtor 0x10001320: +0x3C7C (playing) -> XSoundStopMine
  freeOwn(run, t) { if (t.vars.playing) this.stopMine(run, t); }
  freed(ob, run, t) { this.freeOwn(run, t); }
  destroy(ob, run, t) { this.freeOwn(run, t); }

  // XSoundPlay((rand()>>2) & 1, {100, 0, 0, 0}) 0x00467510: LID1 / LID2
  lidSound(run, t) {
    const r = run.rand() >> 2;
    run.sound(t, r & 1, 0, 100, 0, 0);
  }

  newTimer(run, t) { t.vars.timer = (run.rand() >> 2) % 0xE1 + 0x2A3; }

  // vslot 0x2F4 0x10002350
  setSongName(t, path) {
    const base = path.replace(/\//g, '\\').split('\\').pop();
    t.vars.love = base.slice(0, 4).toUpperCase() === 'LOVE';
  }

  getLove(run, t) { return !!(t.vars.playing && t.vars.love); }   // vslot 0x26C 0x100012D0
  getPlaying(run, t) { return !!t.vars.playing; }               // vslot 0x2F0 0x100012C0

  // SetUsed (vslot 0x278) 0x10002320: ONE rand() with songs
  setUsed(run, t, who = null) {
    const v = t.vars;
    v.want = true;
    if (v.songs.length) v.song = (run.rand() >> 2) % v.songs.length;
  }

  // FixSound (vslot 0x1B4) 0x100012A0
  fixSound(run, t) {
    if (t.vars.snd) { t.vars.snd = false; this.stopMine(run, t); }
  }

  // Host RunClicks 0x10001A20, then AlpoSprite::RunClicks
  click(run, t) {
    const v = t.vars;
    if (getGrabbing(t) === null && userGrab(run) === null && !userStopped(run) && hostIsArea(run, t) && pressFrame(run)) {
      if (cursorIn(run, v.lid)) { v.want = true; setCursor49C(run); }
      if (cursorIn(run, v.push) && v.open) {
        setUserStop(run, t);
        const n = v.songs.length;
        v.playing = n !== 0;
        v.snd = !!n && soundOn(run);
        v.push_on = true;
        v.push_f = 0;
        this.stopMine(run, t);
        if (v.playing && v.snd) {
          v.song = (v.song + 1) % n;
          this.playSong(run, t);
        }
        this.newTimer(run, t);
        this.lidSound(run, t);
        setCursor49C(run);
        run.event(t, 'petEvent', 0xD);
      }
    }
    super.click(run, t);
  }

  runClicksGrabbed(run, t, group) { toyRunClicksGrabbed(run, this, t, t.vars.open ? 'GrabbedB' : 'GrabbedA'); }   // 0x100020D0

  // RunClicksDropped 0x100020F0
  runClicksDropped(run, t, dropped, resting) {
    const o = t.vars.open;
    toyRunClicksDropped(run, this, t, o ? 'DroppedB' : 'DroppedA', o ? 'RestingB' : 'RestingA');
    const [x, y] = getDrawPoint(t);
    setDrawPoint(t, x, y + 5);
  }

  // Host RunUpdate 0x10001D00
  update(run, t) {
    this.alpoRunUpdate(run, t);
    const v = t.vars, p = t.player;
    if (v.snd) {
      if (!soundOn(run)) { v.snd = false; this.stopMine(run, t); }
    } else if (v.playing && soundOn(run)) {
      v.snd = true;
      this.playSong(run, t);
    }
    if (v.want) {
      const spinning = p.comment === 'SpinA';
      if (p.empty() || spinning) {
        v.want = false;
        if (v.open) {
          v.open = v.playing = v.snd = false;
          this.stopMine(run, t);
        } else {
          v.open = true;
          const n = v.songs.length;
          v.playing = n !== 0;
          v.snd = !!n && soundOn(run);
          if (v.playing && v.snd) this.playSong(run, t);
          this.newTimer(run, t);
        }
        if (spinning) p.reset(true);
        p.pushGroup(v.open ? 'OpenA' : 'ShutA');
        this.lidSound(run, t);
      }
    }
    if (v.playing) {
      if (v.timer !== 0) {
        v.timer -= 1;
        if (v.timer % 0x2A === 0) run.event(t, 'petEvent', 0xD);
        if (p.empty()) p.pushGroup('SpinA');
      } else {
        p.reset(true);
        v.playing = v.snd = false;
        this.stopMine(run, t);
      }
    }
    run.updateFilmstripAndRect(t);
    v.push_draw = null;
    if (v.push_on || v.push_f) {
      setDirtyRect(t, v.push);
      // Draw 0x10002460's button image and step (PORT: taken here, once per tick)
      v.push_draw = [v.push_i + v.push_f, [...v.push]];
      v.push_on = false;
      v.push_f = v.push_n ? (v.push_f + 1) % v.push_n : 0;
    }
  }

  // FixRects 0x10002150
  fixRects(run, t, flag) {
    const v = t.vars;
    if ((v.moved ?? true) || flag) {
      v.moved = false;
      const st = t.strip, b = st.bounds(t.player.cur);
      v.push = offset(st.bounds(v.push_i + v.push_f), t.rect[0] - b[0], t.rect[1] - b[1]);
    }
    if (hostIsArea(run, t)) {
      const r = t.rect, h = v.open ? 40 : 30;
      v.s3BB4 = [r[0], r[1] + h, r[2], r[3]];
      v.lid = [r[0], r[1], r[2], r[1] + h];
    } else {
      v.s3BB4 = [0, 0, 0, 0];
      v.lid = [0, 0, 0, 0];
    }
  }

  // AddInHostExtraCode 0x100023D0
  addInHostExtra(run, t, hostOpen) {
    super.addInHostExtra(run, t, hostOpen);
    const v = t.vars;
    if (!(v.add_host === 'case' || v.add_host === 'closet' || (v.hostPet ?? null) !== null || (v.host_toy ?? null) !== null)) return;
    if (v.snd) this.stopMine(run, t);
    if (hostOpen === 3) { t.player.reset(true); t.player.pushGroup('ShutA'); }
    v.want = v.open = v.playing = v.snd = false;
  }

  // Draw 0x10002460: AlpoSprite::Draw, then the PushA image at `push` (clip = push)
  drawItems(run, t) {
    const items = [[t.strip, t.frame, t.rect[0], t.rect[1]]];
    const d = t.vars.push_draw;
    if (d) items.push([t.strip, d[0], d[1][0], d[1][1], true]);
    return items;
  }
}
