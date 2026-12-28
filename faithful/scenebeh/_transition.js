// The transition scenes (TransitionArea).
import { areaSound } from './_engine.js';

// the DLL's RealExitArea (0x100012A0 in ArabiaTrn): soundPlayed +0x920 = 0
export function realExitArea(run) { run.vars.a920 = false; }

// init is TransitionArea::RealGoToArea 0x0052A2A0's part (the module's realGoToArea in a session)
export function make(nextScene, base, n) {
  function init(run) {
    const first = run.st.flags.firstVisit ?? true;
    run.vars.a910 = 0;
    run.vars.a91C = first ? 56 : 28;
    run.st.flags.firstVisit = false;
    run.vars.a920 = false;
  }

  function update(run) {
    const v = run.vars;
    v.a910 += 1;
    if (v.a910 > v.a91C) run.event(null, 'goToArea', nextScene);
    if (!v.a920) {
      areaSound(run, base + ((run.rand() >> 2) % n), false, 100, 0, 0);
      v.a920 = true;
    }
  }

  return { init, update };
}
