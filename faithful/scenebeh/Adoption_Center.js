// Adoption Center.env: no prop animation of its own; the area RunUpdate 0x10001900 plays
// ambient birds and may let a butterfly in.
import { areaSound, choice } from './_engine.js';
import { pc, spawnButterfly, butterflies } from './Back_Yard.js';
import { Adpt } from '../adoption.js';

export const PROPS = {};
export const MAKES_TOYS = ['Flowers'];

// RealInitArea 0x10001320: in a session, new Sprite_Adpt + InitAdpt (adoption.js Adpt: the
// scene's 'adpt' sprite; no draws); 0x1000140B / 0x1000143D
export function initArea(run) {
  if (run.session) {
    const s = run.area.find((q) => q.id === 'adpt');
    if (s) {
      run.adpt = new Adpt(run, s, run.session.adptStrips);
      run.beh.adpt = run.adpt;
    }
  }
  const v = run.vars;
  const drawn = pc(run, 25);
  v.a90C = run.session || 'birdsChirping' in run.st.choices ? !!choice(run, 'birdsChirping', drawn) : drawn;
  v.a910 = run.tick + 0x690;
}

// RealGoToArea 0x10001C20: g_ShlGlobals+0x368 = 14 (no draw) on a first run at frame 0, else
// ((rand()>>2) % 5 + 15) * 14 (without a session: vars.door only); then g_Adpt's LoadPetzBMPs (PORT:
// no menu bitmaps) and AreaGoToCode (adoption.js)
export function realGoToArea(run) {
  const shl = run.session ? run.shl : null;
  if (shl && shl.f1C && shl.f360 === 0) shl.f368 = 14;
  else {
    const d = ((run.rand() >> 2) % 5 + 15) * 14;
    run.vars.door = d;
    if (shl) shl.f368 = d;
  }
  if (run.adpt) run.adpt.areaGoToCode();
}

// RealExitArea 0x10001CA0: Sprite_Adpt::KillPetz 0x00559C80 (adoption.js), then Area::RealExitArea
export function realExitArea(run) { if (run.adpt) run.adpt.killPetz(); }

// a first visit on its own (sceneanim.js without a session)
export function init(run) { initArea(run); realGoToArea(run); }

// Area RunUpdate 0x10001900
export function update(run) {
  if (run.tick % 14) return;
  const v = run.vars;
  if (v.a90C) {
    if (pc(run, 30)) {
      const r = run.rand() >> 2;
      areaSound(run, 0xF0 + r % 13, 0, 100, run.rand2(-100, 100), 0);
    }
    v.a90C = pc(run, 90);
  } else v.a90C = pc(run, 3);
  if (v.a910 < run.tick) {
    v.a910 = run.tick + 0x690;
    if (pc(run, 10)) {
      if (butterflies(run) < 2) spawnButterfly(run);   // GetHostSize(area, adj 2 == 3) < 2 (0x10001AA5)
    }
  }
}
