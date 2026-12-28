// Kitchen.env: cabinets (exe Sprite_Cabn RunClicks 0x0055B030), windows (Sprite_WinK 0x100046B0),
// sink (Sprite_Sink 0x10004A24), area RunUpdate 0x10002540 (fridge hum).
import { armed, clicked, hit, instLoad, instSave, r4, setUserStop } from './_engine.js';
import { set49C } from '../toybeh/_grab.js';
import { setDirty, setDirtyRect } from '../xstage.js';
import * as CS from '../caseshelf.js';
import { ShelfProp } from './_shelf.js';

const CAB_CELLS = { cabinetA: [3, 3], cabinetB: [2, 1], cabinetC: [2, 1], cabinetD: [2, 2], cabinetE: [2, 2] };   // cols, rows

// FixRects pattern: a group's bounds moved by rect.tl - bounds(current).tl.
function groupRect(p, group) {
  const st = p.strip, b = st.bounds(p.player.cur), g = st.bounds(st.commentIndex(group));
  const dx = p.rect[0] - b[0], dy = p.rect[1] - b[1];
  return [g[0] + dx, g[1] + dy, g[2] + dx, g[3] + dy];
}

// Sprite_Cabn: a cupboard of cols x rows slots with real toys in it (./_shelf.js)
const FILL = {               // RealFillOnce 0x0055BB90: toy, slot, products, the first fill only
  A: [['Plate of Leftovers', 4, [0, 1, 2], true], ['Milk Bottle', 0, [0, 2], false], ['Cheese', 2, [0, 2], false]],
  B: [['Flea Spray Bottle', 0, [0, 1, 2], true]],
  C: [],
  D: [['Bone', 1, [1, 2], false]],
  E: [['Fish Treat Box', 2, [0, 2], false], ['Chicken Treat Box', 1, [1, 2], false]],
};
export const MAKES_TOYS = Object.values(FILL).flat().map((e) => e[0]);

// the toys the cabinets load again (sceneanim.js loads the DLLs ahead)
export async function preload(io, run) {
  const ob = run.session ?? null;
  if (ob === null || !ob.reg) return;
  for (let i = 0; i < 5; i++) {
    for (const name of CS.toysToLoad(ob.reg, `Kitchen_Cabinet ${'ABCDE'[i]} ${5000 + i}`)) await run.loadToy(io, name);
  }
}

class Cabinet extends ShelfProp {
  constructor(run, p) {     // InitCabn 0x0055AC90; InitAlpoSprite(LoadInfo(id, name), 5): the scene JSON's "alpo"
    const flag = `${p.id}Open`, letter = p.id.at(-1);
    const eopen = instLoad(run, p, 'Openness', run.st.flags[flag] ? 2 : 0);
    super(run, p, ...CAB_CELLS[p.id], groupRect(p, 'ToyzA'), eopen);
    this.letter = letter;
    p.vars.h10C = eopen;
    run.st.flags[flag] = eopen === 2;
    this.dropSound = false;
    this.initHost(`Kitchen_Cabinet ${letter} ${p.sid ?? 0}`);
    this.dropSound = letter === 'A';                                    // SetDoDropSound 0x10002E74
  }

  fill(mode, refill) {
    for (const [name, slot, products, once] of FILL[this.letter]) {
      if (products.includes(mode) && !(once && refill)) this.fillToy(name, slot);
    }
    this.fixRects(this.run, this.s, true);
  }

  drawOps() {               // Draw 0x0055BD60: open only
    const p = this.s;
    if (p.vars.h10C !== 2) return [];
    return [['frame', p.strip, p.frame, p.rect.slice(0, 2)], ...super.drawOps()];
  }

  saveProp(ob, p) { instSave(ob, p, 'Openness', p.vars.h10C); }          // ~Sprite_Cabn 0x0055AC0A

  foley(run, p, kind) {     // PlayFoleySound 0x0055BCE0 (vslot 0x2AC)
    if (kind === 0) run.sound(p, r4(run) % 4, 0, 100, 0, 0);
    else if (kind === 1) run.sound(p, 4 + (r4(run) % 3), 0, 100, 0, 0);
  }

  click(run, p) {           // RunClicks 0x0055B030; AlpoSprite::RunClicks first: the toys', when open
    super.click(run, p);
    if (!armed(run)) return;
    const v = p.vars;
    if (v.h10C === 2) {
      if (!hit(run, groupRect(p, 'ShutA'))) return;
      v.h10C = v.eopen = 0;
      this.foley(run, p, 1, -1);
      run.event(p, 'petEvent', 0x12);
    } else {
      if (!hit(run, groupRect(p, 'OpenA'))) return;
      v.h10C = v.eopen = 2;
      this.foley(run, p, 0, -1);
      run.event(p, 'petEvent', 0x11);
    }
    setDirty(p);                                      // vslot 0x4C (0x0055B0E3 / 0x0055B183)
    set49C(run);
    run.st.flags[`${p.id}Open`] = v.h10C === 2;
  }
}

class Window {
  constructor(run, p) {     // Init's LoadInfo(id, "Window", 5) (0x10001345): the scene JSON's "alpo"
    const flag = `${p.id}Open`;       // "Window <id>'s Open": B's id is the Family Room window's: one value [ORIG-BUG OB-252]
    p.vars.h838 = run.st.flags[flag] = instLoad(run, p, 'Open', !!run.st.flags[flag]);   // 0x100014D2
  }

  saveProp(ob, p) { instSave(ob, p, 'Open', p.vars.h838); }               // the dtor 0x100012E3

  getActive(run, p) { return p.vars.h838; }   // GetActive 0x10001210 (vslot 0x1E8): the open byte +0x3C68

  update(run, p) {          // RunUpdate 0x10001670
    const v = p.vars;
    if (v.h838 && run.tick % 14 === 0) {
      if (v.h839) {
        if (run.percentChance(30)) run.sound(p, r4(run) % 13, 0, 100, 0, 0);
        v.h839 = run.percentChance(90);
      } else v.h839 = run.percentChance(3);
    }
    run.updateFilmstripAndRect(p);
  }

  click(run, p) {           // RunClicks 0x10001520
    if (!clicked(run, p.rect)) return;
    const v = p.vars;
    if (v.h838) {
      v.h838 = false;
      run.sound(p, 14, 0, 100, 0, 0);
      run.event(p, 'petEvent', 0x12);
    } else {
      v.h838 = true;
      run.sound(p, 13, 0, 100, 0, 0);
      v.h839 = run.percentChance(25);
      run.event(p, 'petEvent', 0x11);
    }
    setDirty(p);                                      // vslot 0x4C (0x10001651)
    set49C(run);
    run.st.flags[`${p.id}Open`] = v.h838;
  }
}

class Sink {
  constructor(run, p) {     // Init's LoadInfo(id, "Sink", 5) (0x10001A65; the scene JSON's "alpo"): GoalSinkDrink's sprite
    const f = run.st.flags;
    f.sinkWarmPour = instLoad(run, p, 'WarmPour', !!f.sinkWarmPour);      // 0x10001C02
    f.sinkColdPour = instLoad(run, p, 'ColdPour', !!f.sinkColdPour);      // 0x10001C34
    Object.assign(p.vars, { h858: f.sinkWarmPour, h859: f.sinkColdPour,
      h85A: false, h85B: true, h868: 0, h86C: false, h880: 0 });
  }

  saveProp(ob, p) {                          // the dtor 0x100019E1 / 0x10001A11
    instSave(ob, p, 'WarmPour', p.vars.h858);
    instSave(ob, p, 'ColdPour', p.vars.h859);
  }

  getActive(run, p) { return p.vars.h85A; }  // GetActive 0x10001900 (vslot 0x1E8): the running byte +0x3C8A

  update(run, p) {          // RunUpdate 0x10001ED0
    const v = p.vars, fp = p.player, t = run.tick;
    if (v.h85A) {
      if (!v.h858 && !v.h859) {
        v.h85A = v.h85B = false;
        if (v.h86C) { run.event(p, 'sound_stop', 1); v.h86C = false; }
        run.event(p, 'petEvent', 0x12);
      } else if (v.h868 < t && v.h868 !== -1) {
        v.h868 = -1;
        run.sound(p, 1, 1, 100, 0, 0);
        v.h86C = true;
      }
    } else if (v.h858 || v.h859) {
      v.h85A = true;
      fp.pushGroup('PourA');
      v.h868 = t + 2;
      run.event(p, 'petEvent', 0x11);
    }
    if (v.h880 === t) run.sound(p, 4 + (r4(run) % 2), 0, 100, 0, 0);
    if (fp.empty()) {
      if (v.h85A) fp.pushGroup('PourB');
      else if (v.h85B) {
        if (v.h85C) v.h85C = Math.max(v.h85C - 1, 0);
        else {
          v.h85C = 140 + (r4(run) % 70);
          fp.pushGroup('DripA');
          v.h880 = t + 10;
        }
      } else {
        v.h85B = true;
        fp.pushGroup('PourC');
        fp.pushGroup('DripA');
        v.h880 = t + 12;
      }
    }
    run.updateFilmstripAndRect(p);
    run.st.flags.sinkPastSinkA = p.frame > p.strip.commentIndex('SinkA');
  }

  click(run, p) {           // RunClicks 0x10001C60
    if (!armed(run)) return;
    const v = p.vars;
    for (const [group, key, flag] of [['KnobA', 'h858', 'sinkWarmPour'], ['KnobB', 'h859', 'sinkColdPour']]) {
      if (!hit(run, groupRect(p, group))) continue;
      setUserStop(run, p);
      if (v[key]) {
        v[key] = false;
        run.sound(p, 2 + (r4(run) % 2), 0, 100, 0, 0);
      } else {
        v[key] = true;
        run.sound(p, 0, 0, 100, 0, 0);
      }
      setDirtyRect(p, groupRect(p, group));          // vslot 0x48 (0x10001DA9 / 0x10001EB2)
      set49C(run);
      run.st.flags[flag] = v[key];
    }
  }
}

export const PROPS = {                  // (the cabinets: initTempAlpo)
  windowA: Window, windowB: Window, sink: Sink,
};

// RealInitArea 0x10002720 tail (once, after the toys): the fridge hum roll 0x10002AC3
export function initArea(run) {
  Object.assign(run.vars, { h92C: r4(run) % 100 < 5, h930: 0, h934: -9000, h938: false });
}

// a first visit on its own (sceneanim.js without a session)
export function init(run) { initArea(run); initTempAlpo(run); }

// InitTempAlpo 0x10002DB0 (every visit; KillTempAlpo 0x10003060 deletes them): the cabinets,
// windows' percentChance(25), sink ctor rand, PushGroup(SinkA).
export function initTempAlpo(run) {
  for (const sid of Object.keys(CAB_CELLS)) if (run.props[sid]) run.beh[sid] = new Cabinet(run, run.props[sid]);
  for (const sid of ['windowA', 'windowB']) if (run.props[sid]) run.props[sid].vars.h839 = run.percentChance(25);
  const p = run.props.sink;
  if (p) {
    p.vars.h85C = 140 + (r4(run) % 70);
    p.player.pushGroup('SinkA');
  }
  run.st.flags.sinkPastSinkA = false;
}

// Area RunUpdate 0x10002540: the fridge hum.
export function update(run) {
  const t = run.tick, v = run.vars;
  if (t % 14 !== 0) return;
  if (v.h92C) {
    v.h92C = r4(run) % 100 < 95 || t < v.h934 + 140;
    if (v.h930 < t && v.h930 !== -1) {
      v.h930 = -1;
      run.sound(null, 241, 1, 100, -40, 0);
      v.h938 = true;
    }
    if (!v.h92C) {
      run.sound(null, 242, 0, 100, -40, 0);
      if (v.h938) { run.event(null, 'sound_stop', 241); v.h938 = false; }
    }
  } else {
    const fridge = run.props.cabinetA, open = !!fridge && fridge.vars.h10C === 2;
    const r = r4(run) % 100;
    v.h92C = r < (open ? 25 : 2) && t > v.h934 + (open ? 350 : 2520);
    if (v.h92C) {
      v.h930 = t + 35;
      v.h934 = t;
      run.sound(null, 240, 0, 100, -40, 0);
    }
  }
}
