// Family Room.env: fireplace (Sprite_Fire, vtable 0x10005690) and window (Sprite_WinF,
// vtable 0x10005A2C).
import { clicked, instLoad, instSave } from './_engine.js';
import { set49C } from '../toybeh/_grab.js';
import { setDirty, setDirtyRect } from '../xstage.js';
import { registerFamilyRoom } from '../areagoals.js';

class Fire {
  constructor(run, p) {
    const burning = run.st.flags.fireBurning = instLoad(run, p, 'Burn', !!run.st.flags.fireBurning);   // 0x100014F1
    Object.assign(p.vars, { h848: burning, h849: true, h84C: 0, h850: 0 });
  }

  getActive(run, p) { return p.vars.h848; }                             // GetActive 0x10001260 (vslot 0x1E8)

  saveProp(ob, p) { instSave(ob, p, 'Burn', p.vars.h848); }             // the dtor 0x10001333

  // FixRects 0x10001920: KnobA's bounds moved with the sprite.
  knob(p) {
    const st = p.strip, b = st.bounds(p.player.cur), k = st.bounds(st.commentIndex('KnobA'));
    const dx = p.rect[0] - b[0], dy = p.rect[1] - b[1];
    return [k[0] + dx, k[1] + dy, k[2] + dx, k[3] + dy];
  }

  update(run, p) {          // RunUpdate 0x100017B0
    const v = p.vars, fp = p.player;
    if (v.h848) {
      if (v.h84C < run.tick) {
        const r = run.rand2(15, 30);
        v.h84C = run.tick + r * 14;
        run.sound(p, ((run.rand() >> 2) % 3) + 2, 0, 100, 0, 0);
      }
      if (v.h850 < run.tick && v.h850 !== -1) {
        v.h850 = -1;
        run.sound(p, 1, 1, 100, 0, 0);
      }
    }
    if (fp.empty()) {
      if (v.h848) fp.pushGroup((run.rand() >> 2) % 2 ? 'BurnB' : 'BurnC');
      else if (!v.h849) { v.h849 = true; fp.pushGroup('DoneA'); }
    }
    run.updateFilmstripAndRect(p);
  }

  click(run, p) {           // RunClicks 0x10001540
    if (!clicked(run, this.knob(p))) return;
    set49C(run);                                      // 0x1000179C
    const v = p.vars;
    if (v.h848) {
      v.h848 = false;
      v.h849 = false;
      run.sound(p, ((run.rand() >> 2) % 3) + 6, 0, 100, 0, 0);
      run.sound(p, 5, 0, 100, 0, 0);
      run.event(p, 'sound_stop', 1);              // XSoundStop(+0x3C84, the fire's loop) if valid
      if (run.percentChance(50)) run.sound(p, ((run.rand() >> 2) % 3) + 2, 0, 100, 0, 0);
      run.event(p, 'petEvent', 0x12);
    } else {
      v.h848 = true;
      p.player.pushGroup('BurnA');
      run.sound(p, ((run.rand() >> 2) % 3) + 6, 0, 100, 0, 0);
      run.sound(p, 0, 0, 100, 0, 0);
      v.h84C = run.tick + run.rand2(15, 30) * 14;
      v.h850 = run.tick + 8;
      run.event(p, 'petEvent', 0x11);
    }
    setDirtyRect(p, this.knob(p));                    // vslot 0x48 (0x10001791)
    run.st.flags.fireBurning = v.h848;
  }
}

class Window {
  constructor(run, p) { p.vars.h838 = run.st.flags.windowOpen = instLoad(run, p, 'Open', !!run.st.flags.windowOpen); }   // 0x100028A3

  saveProp(ob, p) { instSave(ob, p, 'Open', p.vars.h838); }   // the dtor 0x100026D3: the Kitchen window B's value too [ORIG-BUG OB-252]

  update(run, p) {          // RunUpdate 0x10002A20
    const v = p.vars;
    if (v.h838 && run.tick % 14 === 0) {
      if (v.h839) {
        if (run.percentChance(30)) run.sound(p, (run.rand() >> 2) % 13, 0, 100, 50, 0);
        v.h839 = run.percentChance(90);
      } else v.h839 = run.percentChance(3);
    }
    run.updateFilmstripAndRect(p);
  }

  getActive(run, p) { return p.vars.h838; }   // GetActive 0x10002600 (vslot 0x1E8)

  click(run, p) {           // RunClicks 0x100028D0
    if (!clicked(run, p.rect)) return;
    const v = p.vars;
    if (v.h838) {
      v.h838 = false;
      run.sound(p, 14, 0, 100, 50, 0);
      run.event(p, 'petEvent', 0x12);
    } else {
      v.h838 = true;
      v.h839 = run.percentChance(25);
      run.sound(p, 13, 0, 100, 50, 0);
      run.event(p, 'petEvent', 0x11);
    }
    run.st.flags.windowOpen = v.h838;
    setDirty(p);                                      // vslot 0x4C (0x10002A02)
    set49C(run);
  }
}

export const PROPS = { fire: Fire, window: Window };

// RealInitArea's last act, once at start-up: the goal's registration (0x10002DCC)
export function initArea(run) { registerFamilyRoom(run); }

// InitTempAlpo 0x10003150 (every visit; KillTempAlpo 0x10003250 deletes both): the fire, then the
// window (Init 0x10002710: h839 = percentChance(25)).
export function initTempAlpo(run) {
  if (run.props.window) run.props.window.vars.h839 = run.percentChance(25);
}

// RealInitArea (0x10002D8E), once at start-up: the pets' goal familyRoom_watchFire

// a first visit on its own (sceneanim.js without a session)
export function init(run) { initArea(run); initTempAlpo(run); }
