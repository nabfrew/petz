// Xmas Tree (Toyz/Xmas Tree.toy, Sprite_Xmas_T1): the lights and ornaments hang on it.
import { cdiv, getDrawPoint, setDrawPoint } from '../scenebeh/_engine.js';
import { playFoleySound, playSoundIndex } from './_foley.js';
import { GrabToy, cursorIn, getGrabbing } from './_grab.js';
import { setZfix } from './_sprite_stol.js';
import { LIGHT, ORNAMENT, codeOf, overlap, pickFrom2, withCodes } from './_sprite_xmas.js';
import { deleteChild, registry } from './_toy_host.js';
import { initAdj } from './White_Pillow.js';

const ADJ = [[2, 0x2C], [6, 3], [7, 0xC], [8, 0x64], [9, 5, 11], [10, 30, 5]];
const BOXES = ['Xmas Ornament Box', 'Xmas Light Box'];
const CUR = 'Tree IDCurrent Key', TOTAL = 'Tree IDTotal Key';
const sizeKey = (i) => `Tree ${i}'s OrnamentListSizeKey`, infoKey = (i) => `Tree ${i}'s TreeInfoKey`;
const listKey = (i) => `Tree ${i}'s OrnamentInfoKey`;

const areaName = (run) => run.name.replace(/_/g, ' ');         // an Area's Host name +0x322

// Oberon::GetArea(name) 0x0054B160
function areaRun(run, name) {
  if (name === areaName(run) && name !== 'Crib') return run;
  return run.session?.find(name)?.run ?? null;
}

const del = deleteChild;

export class T extends GrabToy {
  static async preload(io, run) { for (const b of BOXES) await run.loadToy(io, b); }

  constructor(run, t) {
    super(run, t);
    Object.assign(t.vars, { hung: [], s3C7C: false, s3C7D: false, s3C7E: '', s3663: false });   // +0x3663: ctor 0x100011FF, never lands on ledges
    t.dropTest = (r, d) => this.getDropTest(r, t, d);
  }

  // InitToyExtraCode 0x100018A0, then Restore (vslot 0x2F0)
  initExtra(run, t, first) {
    if (first) {
      initAdj(this, run, t, ADJ);
      this.setAdj(t, 0x1C, ((run.rand() >> 2) - 3) & 5);
      this.setAdj(t, 0x1A, 15 + (run.rand() >> 2) % 11);
    }
    this.restore(run, t);
  }

  // 0x100015A0.  [ORIG-BUG OB-176]  PORT: without the counters: none
  restore(run, t) {
    const reg = registry(run);
    if (reg === null) return;
    const cur = reg.get(CUR, null);
    let total = reg.get(TOTAL, null);
    if (cur === null || total === null) return;
    if (cur === total - 1) total = -1;
    const n = reg.get(sizeKey(cur), null);
    if (n === null) return;
    const v = t.vars;
    v.hung = reg.get(listKey(cur), []).slice(0, n).map((x) => ({ ...x, q: null }));
    [v.s3C7D, v.s3C7E] = reg.get(infoKey(cur), [false, '']);
    for (const x of v.hung) {
      if (v.s3C7D) break;
      this.make(run, t, x);
      x.q.player.reset(true);
      x.q.player.pushGroup('HangingA');
      this.put(run, t, x);
      x.q.flag = true;
    }
    reg.set(CUR, cur + 1);
    reg.set(TOTAL, total);
  }

  // the dtor's own part 0x100012E1..0x100014C5.  [ORIG-BUG OB-176]
  destroy(ob, run, t) {
    const v = t.vars, reg = ob.reg;
    if (ob.shl.f2C && ob.shl.f30 && (v.saveable ?? true) && ob.shl.f2D && v.hung.length) {
      const i = Math.max(reg.get(TOTAL, -1), 0);
      reg.set(sizeKey(i), v.hung.length);
      reg.set(infoKey(i), [!!v.s3C7D, v.s3C7E]);
      reg.set(listKey(i), v.hung.map(({ light, sid, kind, speed, dx, dy }) => ({ light, sid, kind, speed, dx, dy })));
      reg.set(CUR, 0);
      reg.set(TOTAL, i + 1);
    }
  }

  // the dtor with g_ShlGlobals+0x2D clear
  freed(ob, run, t) { this.freeOwn(run, t); }
  freeOwn(run, t) { for (const x of t.vars.hung) if (x.q !== null) del(run, x.q); }

  // -- the records
  make(run, t, x) {                              // 0x10001C10
    const to = areaRun(run, t.vars.s3C7E), r = to ?? run;
    const q = r.dllNew(BOXES[x.light], 1), w = q.vars;
    w.s3C70 = x.kind;
    if (x.light) w.s3C7C = x.speed;
    r.initToy(q, true);
    w.s3C74 = true;
    if (x.light) w.s3C78 = run.percentChance(50) ? 0 : -1;
    x.sid = q.sid;
    x.q = q;
    if (to !== null) {
      r.moveToArea(q);
      r.numberSprites();
    }
    w.physical = false;
    w.adj[0x1C] = 0;
    w.adj[8] = 100;
    w.adj[4] = 100;
  }

  bind(q) {
    q.vars.physical = q.vars.saveable = false;
    q.vars.adj[4] = 100;
    q.vars.adj[8] = 100;
    q.vars.adj[0x1C] = 0;
  }

  add(run, t, q) {                               // 0x10002040 / 0x10001E20
    const [x0, y0] = getDrawPoint(t), [x1, y1] = getDrawPoint(q);
    this.bind(q);
    const known = t.vars.hung.find((x) => x.sid === q.sid);
    if (known) {
      known.dx = x0 - x1;
      known.dy = y0 - y1;
      return;
    }
    const light = codeOf(q) === LIGHT;
    t.vars.hung.push({ light: light ? 1 : 0, sid: q.sid, kind: q.vars.s3C70, speed: light ? q.vars.s3C7C : 0, q,
      dx: x0 - x1, dy: y0 - y1 });
  }

  remove(run, t, sid) {                          // 0x10001F50
    const L = t.vars.hung;
    for (let i = 0; i < L.length; i++) {         // the record after a removed one is stepped over
      if (L[i].sid !== sid) continue;
      const w = L[i].q.vars;
      w.physical = true;
      w.saveable = false;
      w.adj[8] = 0xF;
      w.adj[4] = -1;
      w.adj[0x1C] = 100;
      L.splice(i, 1);
    }
  }

  throwOff(run, t, q) {                          // 0x10002310
    const r = t.rect;
    q.vars.s3BD8 = getDrawPoint(q)[1] < cdiv(r[3] + r[1], 2) ? 50.0 : 30.0;
    q.vars.s3BE0 = Math.PI * 0.5;
    run.beh[q.id].doDefaultPhysics(run, q, true);
  }

  clearDoubles(run, t, x) {                      // 0x10001970
    const [px, py] = getDrawPoint(x.q);
    for (const q of withCodes(run, [LIGHT, ORNAMENT])) {
      const [a, b] = getDrawPoint(q);
      if (a === px && b === py && q.sid !== x.sid && codeOf(q) === codeOf(x.q)) del(run, q);
    }
  }

  put(run, t, x) {                               // SetDrawPoint, +0x3B80 = the tree, +0x3B90 = 2
    const [X, Y] = getDrawPoint(t);
    setDrawPoint(x.q, X - x.dx, Y - x.dy);
    const flag = x.q.flag;
    setZfix(x.q, t, 2);
    x.q.flag = flag;
  }

  inside(t, [x, y]) {                            // 0x10002240
    const [l, top, r, b] = t.rect;
    if (y >= b - 0x14) return false;
    if (l + 0x32 <= x && x < r - 0x32 && y >= top + 0x36) return true;
    if (((l + 0x1D <= x && x < l + 0x32) || (r - 0x32 <= x && x < r - 0x1D)) && y >= top + 0x73) return true;
    return ((l + 5 <= x && x < l + 0x1D) || (r - 0x1D <= x && x < r - 5)) && y >= top + 0x96;
  }

  // -- clicks
  getDropTest(run, t, d) {                       // 0x100023E0
    const v = t.vars;
    if (v.s3C7D) return 0;
    const hangs = [LIGHT, ORNAMENT].includes(codeOf(d));
    if (run.cursor && this.inside(t, run.cursor)) {
      if (!hangs) {
        this.throwOff(run, t, d);                // (d a toy or the case; a pet let go is never asked)
        return 0;
      }
      let hit = false, known = false;
      for (const x of v.hung) {
        if (!overlap(x.q.rect, d.rect)) continue;
        if (x.sid === d.sid) known = true;
        else hit = true;
      }
      if (hit) {
        if (known) this.remove(run, t, d.sid);
        this.throwOff(run, t, d);
        return 0;
      }
      this.add(run, t, d);
      return 1;
    }
    if (hangs) {
      for (const x of [...v.hung]) if (x.sid === d.sid && !this.inside(t, getDrawPoint(x.q))) this.remove(run, t, x.sid);
    }
    return 0;
  }

  runClicksGrabbed(run, t, group) {              // 0x10002620
    const v = t.vars;
    v.s3C7E = areaName(run);
    if (v.s3C7C) {
      if (!v.s3C7D) {
        for (const x of v.hung) {
          this.make(run, t, x);
          this.clearDoubles(run, t, x);
          this.put(run, t, x);
          x.q.flag = true;
        }
        v.s3C7C = false;
      } else v.s3C7D = false;                    // (the items at the next tick)
    }
    super.runClicksGrabbed(run, t, group);
  }

  runClicksDropped(run, t, dropped, resting) {   // 0x100027B0
    for (const x of t.vars.hung) {
      const p = x.q.player;
      p.reset(true);
      for (const n of [75, 60, 50]) if (run.percentChance(n)) p.pushGroup('HangingA');
      p.pushGroup('HungA');
      p.pushGroup('HangingA');
    }
    super.runClicksDropped(run, t, dropped, resting);
  }

  fixRects(run, t, flag) {                       // 0x100028C0
    const v = t.vars;
    if (v.s3C7C && !v.s3C7D) {
      for (const x of v.hung) {
        this.make(run, t, x);
        this.clearDoubles(run, t, x);
        x.q.player.pushGroup('HangingA');
        this.put(run, t, x);
        x.q.flag = flag = true;
      }
      v.s3C7C = false;
    }
    if (v.s3C7C || v.s3C7D) return;
    if (v.moved || flag) {
      v.moved = false;
      for (const x of v.hung) {
        if (x.q === null) continue;
        this.put(run, t, x);
        t.flag = true;
        if (getGrabbing(t) === null && x.q.player.empty()) x.q.player.pushGroup('HungA');
      }
      return;
    }
    for (let i = 0; i < v.hung.length; i++) {
      const x = v.hung[i];
      if (x.q === null || cursorIn(run, x.q.rect)) continue;
      const [a, b] = getDrawPoint(x.q);
      if (!this.inside(t, [a, b])) {
        this.remove(run, t, x.sid);
        continue;
      }
      const [X, Y] = getDrawPoint(t);
      if (a !== X - x.dx || b !== Y - x.dy) {
        this.put(run, t, x);
        t.flag = true;
      }
    }
  }

  putStuffInShelf(run, t, c) {                   // 0x10002CB0
    const v = t.vars;
    if (v.s3C7C) return;
    for (const x of v.hung) {
      if (x.q !== null) del(run, x.q);
      x.q = null;
    }
    v.s3C7C = v.s3C7D = true;
    v.s3C7E = 'null';
  }

  foley(run, t, kind, flavor) {                  // PlayFoleySound 0x10002D40
    if (kind === 1 && t.vars.hung.length) {
      const i = (run.rand() >> 2) % 6;
      playSoundIndex(run, t, i, false, 100, pickFrom2(run, -90, 90), 0);
    }
    playFoleySound(run, t, kind, flavor);
  }
}
