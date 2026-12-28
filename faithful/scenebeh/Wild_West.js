// Wild West.env: pump (Sprite_Pump 0x10006DC8), handle (0x10007450), trough (0x10006A64), water
// flow (0x1000710C), saloon door (0x10007794); area RunUpdate 0x100033E0 + ambient 0x10003060.
// the wanted poster (Sprite_WantedPoster 0x10007AD8).
import { choice, clicked, instLoad, instSave, r4 } from './_engine.js';
import { keepToy, makeBeachToy, toyRect } from './Beach.js';
import { pc } from './Back_Yard.js';
import * as HC from '../hostchar.js';
import { preloadPicture, pictureRect, loadPhysical, loadPictFile, pictKey } from '../sprite_pict.js';

export const MAKES_TOYS = ['Longhorn Skull', 'Arrowhead', 'Fossil', 'Rattlesnake Tail', 'Desert Tortoise', 'Tumbleweedz'];

const GIFTS = ['Arrowhead', 'Rattlesnake Tail'];                            // 0x1000A154
const REFILL = { 1: 'Refill1to2', 2: 'Refill2to3', 3: 'Refill3to3' };       // else Refill0to1

// Sprite_LocalProp (Init 0x10001270 + UpdateFilmstripAndRect): RunUpdate 0x10001250.
class LocalProp {
  constructor(run, p) { p.player.shown = true; }
  update(run, p) { run.updateFilmstripAndRect(p); }
}

class Pump extends LocalProp {
  constructor(run, p) {
    super(run, p);
    Object.assign(p.vars, { h838: 'pumpHandle', h83C: 'trough', h840: 'waterFlow', h844: 0 });
  }

  update(run, p) {          // RunUpdate 0x10002500 (no advance)
    if (run.tick % 14 !== 0) return;
    const wf = run.props[p.vars.h840].player;
    if (wf.empty() && r4(run) % 50 === 0) {
      run.sound(p, r4(run) % 5, 0, 100, 0, 0);
      if (wf.empty()) wf.pushGroup('Drops');
    }
  }

  pumped(run, p) {          // 0x10002370
    const v = p.vars, tr = run.props[v.h83C], wf = run.props[v.h840].player;
    if (tr.vars.h848) return;
    run.event(p, 'petEvent', 0x11);
    v.h844++;
    if (v.h844 >= 3) {
      if (!wf.empty()) wf.reset(false);
      wf.pushGroup('Pumped');
      const tv = tr.vars, group = REFILL[tv.h840] || 'Refill0to1';
      if (tv.h840 === 3) tv.h840 = 2;
      tr.player.pushGroup(group);
      tv.h840++;
      run.st.flags.troughLevel = tv.h840;
      v.h844 = 0;
      run.sound(p, 5 + (r4(run) % 3), 0, 100, 0, 0);
    } else if (v.h844 < 2) {
      if (r4(run) % 2 === 0) {
        run.sound(p, r4(run) % 5, 0, 100, 0, 0);
        if (wf.empty()) wf.pushGroup('Drops');
      }
    }
  }
}

class PumpHandle extends LocalProp {
  click(run, p) {           // RunClicks 0x10001430
    if (!(clicked(run, p.rect) && p.player.empty())) return;
    run.beh.pump.pumped(run, run.props.pump);
    run.sound(p, r4(run) % 9, 0, 100, 0, 0);
    p.player.pushGroup('Handle');
  }
}

class Trough extends LocalProp {
  constructor(run, p) {
    super(run, p);
    let level = Number(run.st.flags.troughLevel ?? 1);
    if (run.session) {      // Init's 0x100016A0(false): level and time; a day: empty, over 20 minutes: one less
      const now = run.session.timeNow(), [was, then] = instLoad(run, p, 'Level', [level, now]);
      const d = now - then;
      level = was;
      if (Math.trunc(d * (1 / 86400)) !== 0) level = 0;                    // 0x10001747
      else if (Math.trunc(d * (1 / 60)) > 20 && level > 0) level--;        // 0x1000176A
      run.st.flags.troughLevel = level;
    }
    Object.assign(p.vars, { h840: level, h848: false });
  }

  saveProp(ob, p) { instSave(ob, p, 'Level', [p.vars.h840, ob.timeNow()]); }   // the dtor 0x100017B0

  update(run, p) {          // RunUpdate 0x100019A0
    if (p.player.empty()) p.vars.h848 = false;
    run.updateFilmstripAndRect(p);
  }
}

class Door extends LocalProp {
  constructor(run, p) {
    super(run, p);
    Object.assign(p.vars, { h838: false, h839: false, h83A: false });
  }

  update(run, p) {          // RunUpdate 0x100027A0
    const v = p.vars;
    if (p.player.empty() && v.h83A && !v.h838) {
      p.player.pushGroup(v.h839 ? 'ClosingIn' : 'ClosingOut');
      run.sound(p, r4(run) % 4, 0, 100, 0, 0);
      v.h83A = false;
      run.event(p, 'petEvent', 0x11);
    }
    run.updateFilmstripAndRect(p);
  }

  click(run, p) {           // RunClicks 0x10002870
    const v = p.vars, h = clicked(run, p.rect);
    if (h) v.h838 = true;
    if (v.h838 && !run.button) v.h838 = false;       // +0x2DA, 0x10002911: open while held
    if (p.player.empty() && h) {
      v.h839 = r4(run) % 2 === 0;
      p.player.pushGroup(v.h839 ? 'In' : 'Out');
      run.sound(p, 4 + (r4(run) % 4), 0, 100, 0, 0);
      run.event(p, 'petEvent', 0x11);
      v.h83A = true;
    }
  }
}

// Sprite_WantedPoster (Init 0x10002BE0, FixRects 0x10002D50, RunClicks 0x10002E30): a Sprite_Pict.
class WantedPoster {
  constructor(run, p) {
    const pl = p.player;
    pl.reset(false);                            // Filmstrip::Reset(0)
    pl.cur = -1;                                // new Filmstrip: +0x1A = -1
    pl.pushFrame(p.strip.commentIndex('Hanging'));
    pl.reset(false);                            // RemInHostExtraCode 0x00568217, out of the Crib
    pl.pushGroup('HangingA');
    Object.assign(p.vars, { name: 'WantedA', physical: false });
    p.sid ??= -1;                               // (giveSid's in a session)
    loadPhysical(run.session ?? null, p);       // Sprite_Pict::InitToyExtraCode
    if (!p.vars.physical) pl.pushGroup('HangingA');
    loadPictFile(run.session ?? null, p);
    p.frame = pl.cur;
    p.vars.moved = true;                        // SetDrawPoint's SetDrawRect: +0x3BD0
    this.pictureLoaded(run, p);
  }

  pictureLoaded(run, p) { this.propFixRects(run, p, true); }           // LoadPicture's tail
  // Its own dtor 0x10002AF0, as the area is left and at shutdown alike: the picture's name saved, an empty one
  // too [ORIG-BUG OB-212]; +0x366A (saveable) = 0, so ~Sprite_Pict neither saves nor deletes anything
  saveProp(ob, p) { ob.reg.set(pictKey(p), p.vars.pictName); }

  update(run, p) { run.updateFilmstripAndRect(p); }   // ToySprite::RunUpdate 0x00567DE0

  propFixRects(run, p, flag) {                  // FixRects 0x10002D50: bounds(+0x1A + 1) moved
    const v = p.vars;
    if (!(v.moved || flag)) return;
    v.moved = false;
    v.face = pictureRect(p.strip, p.player.cur, p.rect, 1);
  }

  click(run, p) {                               // -> Sprite_Pict::RunClicksClicked 0x0057C620: the picture dialog
    if (!clicked(run, p.rect)) return;
    if (run.session) run.session.pushRequest(0xC, p);
    else run.event(p, 'shellRequest', 0xC);
  }
}

export const PROPS = { pump: Pump, pumpHandle: PumpHandle, trough: Trough, waterFlow: LocalProp, door: Door, wantedPoster: WantedPoster };

// The poster's default picture (sprite_pict.js).
export const preload = (io) => preloadPicture(io);

export const TEMP = ['pumpHandle', 'trough', 'waterFlow'];                  // made by the pump's Init 0x10001E60
export const FLAGGED = ['wantedPoster'];                                    // KillTempAlpo 0x10004044: vslot 0x6C, not the destructor
export const LATE = ['wantedPoster'];                                       // made after the western toy (0x10003E07): freed after it, too
const WESTERN = ['Longhorn Skull', 'Arrowhead', 'Fossil', 'Rattlesnake Tail'];   // 0x1000A144

export function init(run) {                                // a first visit on its own (no session)
  initArea(run);
  initTempAlpo(run);
}

// RealInitArea 0x10003760 (h925 / h926: PetzNew's 0, then what the last visit left)
export function initArea(run) { Object.assign(run.vars, { h918: null, h924: false, h925: false, h926: false }); }

// InitTempAlpo 0x10003A90, every visit: westernToy (+3), tortoise, tumbleweedz (+2)
export function initTempAlpo(run) {
  if (choice(run, 'westernToy', pc(run, 5))) {
    const name = choice(run, 'westernToyName', WESTERN[(run.rand() >> 2) % 4]);   // 0x10003D58
    keepToy(run, 'h930', makeBeachToy(run, name ?? WESTERN[0]));
  }
  if (run.session) {
    run.makeTemp(LATE);
    run.makeProps(LATE);
  }
  if (choice(run, 'desertTortoise', pc(run, 10))) keepToy(run, 'h938', run.makeToy('Desert Tortoise', [600, 500]));
  if (choice(run, 'tumbleweedz', pc(run, 10))) {
    const R = toyRect(run);
    const x = R[0] + ((run.rand() >> 2) % (R[2] - R[0]));
    const y = R[1] + ((run.rand() >> 2) % (R[3] - R[1]));
    run.vars.h93C = run.makeToy('Tumbleweedz', [x, y]);
  }
}

// KillTempAlpo 0x10003FC0: the western toy when it is this area's child; the tortoise wherever it is [ORIG-BUG OB-250]
// the toys killTempAlpo would delete now (toyguard.js)
export function visitToys(run) {
  const { h930, h938 } = run.vars;
  return [h930 != null && run.inArea(h930) ? h930 : null, h938].filter((t) => t != null);
}

export function killTempAlpo(run) {
  const v = run.vars;
  if (v.h930 != null && run.inArea(v.h930)) {
    run.beh[v.h930.id].setShouldIBeDeleted(run, v.h930);
    v.h930 = null;
  }
  if (v.h938 != null) {
    run.deleteAlpo(v.h938);
    v.h938 = null;
  }
}

// RealExitArea 0x10003040: DismissHost 0x100044F0
export function realExitArea(run) { HC.dismissHost(run); }

// CreateHostCharacter's entries: [breed, LNZ, BEvent, info key, flag]
const DOG = [0x3F3, 'ch-westhost.lnz', 'BEvent_Dog_Ch_westhost.txt', 'West DogHostInfo Key', 0];
const CAT = [0x3F0, 'ac-westhost.lnz', 'BEvent_Cat_Ac_westhost.txt', 'West CatHostInfo Key', 1];
export const HOSTS = [DOG, CAT];

// SpawnHost 0x10004070 (vslot +0x134)
export const ODDS = [50, 20];   // of 100: the host passes through, with a gift (a test raises them)
function spawnHost(run) {
  const v = run.vars;
  if (v.h924 && r4(run) % 100 < 80) return;
  const b = HC.createHostCharacter(run, DOG, CAT);
  v.h918 = b;
  if (b === null) return;
  HC.dismissOnDelete(run, b);
  v.h924 = true;
  if (r4(run) % 100 >= ODDS[0]) return;
  let gift = null;
  if (r4(run) % 100 < ODDS[1]) gift = HC.giveGift(run, b, GIFTS[r4(run) & 1]);
  HC.addHostGoal(b, gift, HC.CURSOR);
}

const pan = (run) => run.rand2(-100, 100);

// 0x10003060: ambient sounds (index rand() before the pan's rand2).
function ambient(run) {
  const v = run.vars;
  if (v.h925) {
    if (r4(run) % 100 < 30) {
      const i = r4(run) % 8;
      run.sound(null, 245 + i, 0, 100, pan(run), 0);
    } else if (r4(run) % 100 < 30) {
      const i = r4(run) % 3;
      run.sound(null, 253 + i, 0, 100, pan(run), 0);
    }
    v.h925 = r4(run) % 100 < 50;
  } else v.h925 = r4(run) % 100 < 2;
  if (v.h926) {
    if (r4(run) % 100 < 30) {
      const i = r4(run) % 2;
      run.sound(null, 240 + i, 0, 100, pan(run), 0);
    }
    v.h926 = r4(run) % 100 < 10;
  } else v.h926 = r4(run) % 100 < 1;
  if (r4(run) % 100 >= 20) return;
  if (r4(run) % 100 < 2) { run.sound(null, 257 + (r4(run) % 3), 0, 100, 0, 0); return; }
  if (r4(run) % 100 < 1 && r4(run) % 100 < 10) { run.sound(null, 256, 0, 100, pan(run), 0); return; }
  if (r4(run) % 100 < 1 && r4(run) % 100 < 15) { const i = r4(run) % 3; run.sound(null, 242 + i, 0, 100, pan(run), 0); return; }
  if (r4(run) % 100 < 1 && r4(run) % 100 < 7) { const i = r4(run) % 2; run.sound(null, 260 + i, 0, 100, pan(run), 0); return; }
  if (r4(run) % 100 < 1 && r4(run) % 100 < 7) { const i = r4(run) % 3; run.sound(null, 262 + i, 0, 100, pan(run), 0); }
}

// Area RunUpdate 0x100033E0.
export function update(run) {
  const t = run.tick;
  if (t % 14 === 0) {
    if (!run.vars.h918 && t > 50) spawnHost(run);
    ambient(run);
  }
}
