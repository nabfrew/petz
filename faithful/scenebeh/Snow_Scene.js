// Snow Scene.env: chimney smoke (Sprite_Smoke 0x10007DDC), the geese flights (Sprite_GeeseNS
// 0x10008124, Sprite_GeeseEW 0x1000846C) and the area timers (RunUpdate 0x100027B0).
import { PLAYPEN, areaSound, choice, intersects, pct, setDrawPoint, smoothPolarOffset } from './_engine.js';
import { M_ALL, F_AREAS, Match, getHostList, areaHost, getAdj } from '../spritesearch.js';
import * as G from '../toybeh/_grab.js';
import { xcursor } from '../cursorsprite.js';
import * as HC from '../hostchar.js';
import { registerSnowScene } from '../areagoals.js';

class Smoke {
  constructor() {}

  update(run, p) {          // RunUpdate 0x10001CE0
    if (run.tick % 3 === 0) {
      if (p.player.empty()) p.player.pushGroup('Smoke');
      run.updateFilmstripAndRect(p);
    }
  }
}

class GeeseNS {
  constructor(run, p) { p.vars.h838 = false; }

  update(run, p) {          // RunUpdate 0x10001F70
    const v = p.vars;
    if (v.h838 && p.player.empty()) {
      run.moveToCrib(p);
      v.h838 = false;
      return;
    }
    run.updateFilmstripAndRect(p);
  }

  static launch(run, p) {   // 0x10001FE0
    const flyA = (run.rand() >> 2) % 2 === 0, g = flyA ? 'FlyA' : 'FlyB';
    const fp = p.player, st = p.strip;
    fp.reset(false);
    fp.pushGroup(g);
    const b = st.bounds(st.commentIndex(g)), pl = PLAYPEN[0], pt = PLAYPEN[1];
    let x = (run.rand() >> 2) % (b[0] - b[2] - pl + 700);
    if (x >= (flyA ? 480 : 420)) x += 200;
    const dx = x - b[0] + pl, dy = pt - b[1];
    p.rect = [b[0] + dx, b[1] + dy, b[2] + dx, b[3] + dy];
    p.vars.h838 = true;
    run.moveToArea(p);
    p.flag = true;
    run.updateFilmstripAndRect(p);
  }
}

class GeeseEW {
  constructor(run, p) {
    Object.assign(p.vars, { h83C: false, h838: null, h7A8: 0, h7B0: 0, s3BE8: 0, s3BF0: 0 });
  }

  update(run, p) {          // RunUpdate 0x10002360
    const v = p.vars;
    if (v.h83C) {
      smoothPolarOffset(p, v.h7A8, v.h7B0);
      if (p.player.empty()) {
        if (!intersects(p.rect, PLAYPEN)) {
          run.moveToCrib(p);
          v.h83C = false;
          v.h7A8 = 0;
          run.updateFilmstripAndRect(p);
          return;
        }
        p.player.pushGroup(v.h838);
      }
    }
    run.updateFilmstripAndRect(p);
  }

  static launch(run, p) {   // 0x10002480
    const v = p.vars, fp = p.player, st = p.strip;
    const flyA = (run.rand() >> 2) % 2 !== 0;
    v.h7A8 = ((run.rand() >> 2) % 200) * 0.02 + 4.0;
    if (flyA) { v.h838 = 'FlyA'; v.h7B0 = Math.PI; } else { v.h838 = 'FlyB'; v.h7B0 = 0; }
    fp.reset(false);
    fp.pushGroup(v.h838);
    const b = st.bounds(st.commentIndex(v.h838));
    const dx = flyA ? PLAYPEN[2] - b[0] : PLAYPEN[0] - b[2], dy = PLAYPEN[1] - b[1];
    p.rect = [b[0] + dx, b[1] + dy, b[2] + dx, b[3] + dy];
    v.h83C = true;
    run.moveToArea(p);
    p.armed = true;
    run.updateFilmstripAndRect(p);
    p.flag = true;
  }
}

// Sprite_Snow (vtable 0x10007718): makes a snowball on a press-and-drag (RunClicks 0x10001660).
class SnowField {
  constructor(run, p) { p.vars.h838 = false; }       // the pressed flag +0x3C68
  update(run, p) {}                                   // AlpoSprite::RunUpdate: nothing for it

  click(run, p) {           // RunClicks 0x10001660
    if (!(countOk(run) && dragTest(run, p))) return;
    p.vars.h838 = false;
    xcursor(run).pushTransitionToNeutral(5);             // 0x100016A1
    const t = run.dllNew('Snowballz');
    run.initToy(t, true);
    const [x, y] = run.chist[0];
    setDrawPoint(t, x, y);
    run.moveToArea(t);
    G.setGrabbing(run, t, 'cursor', null);
  }
}

// 0x10001390: fewer than 30 sprites with adj[2] == 0x33 (snowballs) in the area
function countOk(run) {
  const lst = [];
  getHostList(areaHost(run), lst, new Match(M_ALL), F_AREAS, run);
  let n = 0;
  for (const sp of lst) {
    if (n >= 30) break;
    if (getAdj(sp, 2) === 0x33) n++;
  }
  return n < 30;
}

// 0x100014C0: the press on the snow sets the pressed flag; -> pressed and the cursor moved > 20.0
function dragTest(run, p) {
  const v = p.vars;
  if (v.h838 && !G.buttonDown(run)) v.h838 = false;
  let press = false;
  if (G.userGrab(run) === null && !G.userStopped(run) && G.pressFrame(run) && countOk(run) && G.cursorIn(run, p.rect)) {
    if (run.inArea(p)) G.setUserStop(run, p);
    press = true;
  }
  const moved = !!v.h838 && G.distance(run) > 20.0;
  if (press) v.h838 = true;
  return moved;
}

export const MAKES_TOYS = ['Snowballz'];               // the snow field's DLLNew

export const PROPS = { smoke: Smoke, geeseNS: GeeseNS, geeseEW: GeeseEW, snowField: SnowField };

// CreateHostCharacter's entries: [breed, LNZ, BEvent, info key, flag]
const DOG = [0x3F9, 'sd-snowhost.lnz', 'BEvent_Dog_Sd_snowhost.txt', 'Snow DogHostInfo Key', 0];
const CAT = [0x3EF, 'rd-snowhost.lnz', 'BEvent_Cat_Rd_snowhost.txt', 'Snow CatHostInfo Key', 1];
export const HOSTS = [DOG, CAT];

// SpawnHost 0x10004060 (vslot +0x134)
function spawnHost(run) {
  const v = run.vars;
  if (v.h91C && pct(run) < 80) return;
  const b = HC.createHostCharacter(run, DOG, CAT);
  v.h918 = b;
  if (b === null) return;
  HC.dismissOnDelete(run, b);
  v.h91C = true;
  if (pct(run) < 40) HC.addHostGoal(b, HC.EMPTY, HC.EMPTY);
}

const petEvent = (run, carrier) => run.event(null, 'petEvent', 0x0D, carrier);   // PushEventToAllPetz

// RunUpdate 0x100027B0 (after Area::RunUpdate): every 14th tick.
export function update(run) {
  if (run.tick % 14) return;
  const v = run.vars;
  if (v.h930) {
    if (pct(run) < 30) {
      const r = run.rand() >> 2;
      areaSound(run, (r % 6) + 0xF2, 0, 100, run.rand2(-100, 100), 0);
    } else if (pct(run) < 30) {
      const r = run.rand() >> 2;
      areaSound(run, (r % 3) + 0xF8, 0, 100, run.rand2(-100, 100), 0);
    }
    v.h930 = pct(run) < 50;
  } else v.h930 = pct(run) < 2;
  if (pct(run) < 3) petEvent(run, 'runAndSlide');
  if (pct(run) < 1 && pct(run) < 20) petEvent(run, 'actCold');
  if (!v.h918 && run.tick > 50) spawnHost(run);
  if (v.h931) {
    if (v.h934 < run.tick) {
      v.h934 = run.tick + 0x70;
      v.h931 = pct(run) < 10;
      areaSound(run, 0xFB, 0, 100, v.h938, 0);
    }
  } else v.h931 = pct(run) < 1 && pct(run) < 20;
  if (v.h93C) {
    if (v.h940 < run.tick) {
      v.h940 = run.tick + 0x8C;
      v.h93C = pct(run) < 10;
      areaSound(run, ((run.rand() >> 2) % 3) + 0x101, 0, 100, v.h944, 0);
    }
  } else v.h93C = pct(run) < 1 && pct(run) < 10;
  const ns = run.props.geeseNS, ew = run.props.geeseEW;
  if (v.h950 && v.h954 >= run.tick) {
    if (!ns.vars.h838 && !ew.vars.h83C) {
      if ((run.rand() >> 2) % 2 === 0) GeeseEW.launch(run, ew);
      else GeeseNS.launch(run, ns);
      v.h950 = false;
    }
  }
  if (pct(run) >= 20) return;
  if (pct(run) < 6) {
    areaSound(run, ((run.rand() >> 2) % 4) + 0xFD, 0, 100, 0, 0);
    if (pct(run) < 20) petEvent(run, 'actCold');
  } else {
    let played = false;
    if (pct(run) < 1 && pct(run) < 7) {
      const r = run.rand() >> 2;
      areaSound(run, (r % 2) + 0xF0, 0, 100, run.rand2(-100, 100), 0);
      played = true;
    }
    if (!played && pct(run) < 1 && pct(run) < 7) areaSound(run, 0xFC, 0, 100, run.rand2(-100, 100), 0);
  }
  if (!ns.vars.h838 && !ew.vars.h83C && !v.h950) {
    if (pct(run) < 3) {
      v.h950 = true;
      run.sound(null, ((run.rand() >> 2) % 2) + 0xF0, 0, 100, 0, 0);
      v.h954 = run.tick + 28;
    }
  }
}

// RealInitArea 0x10002FF0, InitTempAlpo 0x10003A20 (one rand(): PORT, the smoke choice decides),
// the smoke's Init.
export const LATE = ['smoke'];

export function init(run) {                                // a first visit on its own (no session)
  initArea(run);
  initTempAlpo(run);
}

export function initArea(run) {
  const v = run.vars;
  v.h918 = null;
  v.h930 = pct(run) < 25;
  v.h934 = 0;
  v.h931 = pct(run) < 5;
  v.h938 = pct(run) < 50 ? run.rand2(-90, -50) : run.rand2(50, 90);
  v.h940 = 0;
  v.h93C = pct(run) < 5;
  v.h944 = pct(run) < 50 ? run.rand2(-90, -50) : run.rand2(50, 90);
  v.h950 = false;
  v.h954 = 0;
  v.h91C = false;
  registerSnowScene(run);                                  // 0x100034B0..0x10003665
}

// InitTempAlpo 0x10003A20, every visit: its one rand() (0x10003C78) picks the smoke
export function initTempAlpo(run) {
  const smoke = choice(run, 'smoke', (run.rand() >> 2) % 2 === 0);
  if (run.session && smoke) {
    run.makeTemp(['smoke']);
    run.makeProps(['smoke']);
  }
  const p = run.props.smoke;
  if (p) {
    p.player.reset(false);
    p.player.pushGroup('Smoke');
    run.updateFilmstripAndRect(p);
  }
}

// RealExitArea 0x10002790: DismissHost 0x10004390 (the host saved)
export function realExitArea(run) { HC.dismissHost(run, 'h91C', true); }
