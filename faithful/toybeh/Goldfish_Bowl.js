// Goldfish Bowl (Toyz/Goldfish Bowl.toy): the bowl Sprite_Fish_G1 and its goldfish Sprite_FshX_G1.
import { Toy } from './_toy.js';
import { ToyHost, initHost } from './_toy_host.js';
import { behOf } from '../caseshelf.js';
import { playFoleySound } from './_foley.js';
import { initAdj } from './White_Pillow.js';
import { holdPoint } from './Flowers.js';
import { cdiv, cmod, getDrawPoint, setDrawPoint } from '../scenebeh/_engine.js';
import { setDirtyRect, setDirtyRegion } from '../hold.js';
import { FilmPlayer } from '../sceneanim.js';
import { loadFilmstrip } from '../filmstrip.js';

const BOWL_ADJ = [[2, 0x34], [6, 0xB], [8, 75, 11], [9, 90, 11], [10, 26, 5], [0xD, 0], [0x1A, 15, 11]];
const FISH_ADJ = [[2, 0x35], [6, 4], [8, 20, 11], [9, 20, 11], [10, 26, 5], [0xD, 40, 11], [0x1A, 15, 11]];
const FISH_STRIPS = ['FSHL_G1', 'FSHR_G1'];

// the script tables: [weights (idle, feeding, bowl grabbed), next table, script]
const TABLES = {
  0: [[300, 100, 125, 0, 'IdleAA'], [300, 100, 125, 0, 'IdleAB'], [100, 100, 500, 0, 'Circle'],
    [100, 100, 125, 0, '*0,SwitchDir'], [10, 5, 0, 0, '*1,Flip'], [180, 50, 125, 1, 'TurnAtoB'],
    [10, 545, 0, 2, 'EatStart,Eat']],                                                  // 0x10004498
  1: [[333, 100, 100, 1, 'IdleBA'], [333, 100, 100, 1, 'IdleBB'], [334, 800, 800, 0, 'TurnBtoA']],   // 0x10004528
  2: [[900, 100, 900, 0, 'EatEnd'], [50, 900, 20, 2, 'Eat'], [50, 100, 20, 2, 'EatAndTurn,*0']],     // 0x10004568
};

// Sprite_Fish_G1, the bowl
export class T extends ToyHost {
  static GRAB_CURS = 5;           // +0x366C (0x10002389)
  static EOPEN = 3;

  constructor(run, t) {
    super(run, t);
    Object.assign(t.vars, { b3C7C: true, s3C80: -1, p3C84: null, f365D: true, f366A: true, s3C74: 0, s3C78: 0 });
  }

  initExtra(run, t, first) { if (first) initAdj(this, run, t, BOWL_ADJ); }   // 0x10002490

  // InitToyHostStuff 0x10002790: Host::InitHost(3, false, 0)
  initHostStuff(run, t) { initHost(run, t, 3, (mode, refill) => this.realFillOnce(run, t, mode, refill)); }
  loadToyz(run, t) { this.loadHosted(run, t); }                    // Host::LoadToyz (vslot 0xC)
  destroy(ob, run, t) { this.saveHosted(ob, run, t); }             // ~ToySprite -> Host::~Host's SaveToyz(true)

  // PlayFoleySound 0x10002550
  foley(run, t, kind, flavor) {
    if (kind === 0) run.sound(t, (run.rand() >> 2) % 2 + 2, 0, 100, 0, 0);
    else if (kind === 1 || kind === 4) run.sound(t, (run.rand() >> 2) % 2, 0, 100, 0, 0);
    else playFoleySound(run, t, kind, flavor);
  }

  // Sprite_FishInterface slot 0 0x10002B90
  fishFeed(run, t, on) {
    const q = t.vars.p3C84;
    if (q !== null) q.vars.b3DA4 = !!on;
  }

  // 0x10002850
  swimRect(run, t) {
    const st = t.strip, p = t.player;
    const name = p ? p.comment : '';
    if (!name) return [0, 0, 0, 0];            // PORT: t and b are left uninitialised by the original
    const off = p.cur - st.commentIndex(name);
    const mi = st.commentIndex(name.slice(0, -1) + 'M');
    const b = st.bounds(p.cur), d = t.rect;
    const dx = d[0] - b[0], dy = d[1] - b[1];
    const m = st.bounds(mi + off);
    return [m[0] + dx, m[1] + dy, m[2] + dx, m[3] + dy];
  }

  // FixRects 0x10002BB0
  fixRects(run, t, flag) {
    const r = this.swimRect(run, t);
    const q = t.vars.p3C84;
    if (q !== null) {
      setDirtyRect(run, t, q.rect, false);         // vslot 0x48
      setDirtyRegion(run, t, q, false);            // vslot 0x44
      behOf(run, q).setBounds(q, r);               // vslot 0x2F0
    }
    t.vars.moved = false;                          // SetMoved(0) (vslot 0x240)
  }

  // 0x100025F0
  makeFish(run, t) {
    const v = t.vars;
    const kids = this.hosted(t).filter((q) => q !== null);
    if (kids.length) { v.p3C84 = kids[0]; return; }
    const q = run.dllNew(t.toy, 1);
    run.initToy(q, true);
    v.p3C84 = q;
    this.hostAdd(run, t, q);
    const r = this.swimRect(run, t);
    const x = cdiv(r[0] + r[2], 2), y = cdiv(r[1] + r[3], 2);
    v.s3C74 = x; v.s3C78 = y;
    setDrawPoint(q, x, y);
    this.childSetDirty(run, t, q);
  }

  // AlpoSprite::RunUpdate 0x005217F0: Host::RunUpdate 0x0053D1B0 first (EOpen 3: every child, last first)
  alpoRunUpdate(run, t) {
    const kids = [...this.hosted(t)];
    for (let i = kids.length - 1; i >= 0; i--) if (kids[i] !== null) run.beh[kids[i].id].update(run, kids[i]);
    Toy.prototype.alpoRunUpdate.call(this, run, t);
  }

  // Host RunUpdate 0x10002980
  update(run, t) {
    const v = t.vars;
    Toy.prototype.update.call(this, run, t);       // ToySprite::RunUpdate
    if (v.s3C80 >= 0) {
      v.s3C80 -= 1;
      if (v.s3C80 < 0) run.sound(t, (run.rand() >> 2) % 5 + 4, 0, 100, 0, 0);
    }
    const [x, y] = getDrawPoint(t);
    const dx = x - v.s3C74, dy = y - v.s3C78;
    if (v.b3C7C) {
      v.b3C7C = false;
      this.makeFish(run, t);
    } else if (dx || dy) {
      for (const q of this.hosted(t).filter((e) => e !== null)) {
        const [qx, qy] = getDrawPoint(q);
        setDrawPoint(q, qx + dx, qy + dy);
        this.childSetDirty(run, t, q);
        setDirtyRect(run, t, q.rect, false);       // vslot 0x48
        setDirtyRegion(run, t, q, false);          // vslot 0x44
      }
    }
    v.s3C74 = x; v.s3C78 = y;
  }

  // Draw 0x10002C40: AlpoSprite::Draw, then each child's DrawStacked (vslot 0x70)
  drawItems(run, t) {
    const out = [[t.strip, t.frame, t.rect[0], t.rect[1]]];
    for (const q of this.hosted(t)) if (q !== null) out.push(...this.drawStacked(run, q));
    return out;
  }

  // 0x100027B0: the bowl at rest -> its splash and the countdown to the splash sound
  splash(run, t) {
    const p = t.player;
    if (p.comment === 'RestingA') {
      p.pushGroup('FlipSplashA');
      p.pushGroup('RestingA');
      t.vars.s3C80 = 0x11;
    }
  }
}

// Sprite_FshX_G1 (LoadInfo 1), the goldfish
export class Fish extends Toy {
  static nameOf() { return 'Goldfish'; }
  static async preload(io, run, name) {
    for (const base of FISH_STRIPS) {
      const key = `Toyz/${name}/${base}`;
      if (!run.toyStrips.has(key)) run.toyStrips.set(key, await loadFilmstrip(io, `Toyz/${name.replace(/ /g, '_')}`, base));
    }
  }

  constructor(run, t) {
    super(run, t);
    Object.assign(t.vars, { b3C70: true, s3C84: 1, s3C88: 0, script: null, s3DA0: 0, b3DA4: false, s3C74: 0,
      s3C78: 0, s3C7C: 0, s3C80: 0, f3667: false, physical: false, f366A: true, bounds: [0, 0, 0, 0] });
  }

  // InitToyResources 0x10002260
  initResources(run, t) {
    const v = t.vars;
    const [pl, pr] = FISH_STRIPS.map((base) => {
      const p = new FilmPlayer(run.toyStrip(t.toy, base));
      p.cur = 0;
      return p;
    });
    v.pL = pl; v.pR = pr;
    t.away = null;
    Fish.setStrip(t, pl);
    v.b3C70 = true;
    v.s3DA0 = 0;
  }

  static setStrip(t, p) { t.player = p; t.strip = p.strip; t.frame = p.cur; }   // +0x3C2C

  initExtra(run, t, first) { if (first) initAdj(this, run, t, FISH_ADJ); }   // 0x100013B0

  setBounds(t, r) { t.vars.bounds = [...r]; }      // vslot 0x2F0 0x10001250

  bowl(t) { return t.vars.host_toy ?? null; }

  // 0x10001E10
  swim(run, t) {
    const v = t.vars;
    v.s3C88 += 1;
    if (v.s3C88 >= v.s3C84) {
      const [l, tp, r, b] = v.bounds;
      if (l !== r) {
        v.s3C88 = 0;
        v.s3C84 = (run.rand() >> 2) % 30 + 20;
        const x = cmod(run.rand() >> 2, r - l) + l;
        const y = cmod(run.rand() >> 2, b - tp) + tp;
        const [hx, hy] = holdPoint(run, t);         // vslot 0x3C
        v.s3C74 = x - hx; v.s3C78 = y - hy;
      } else v.s3C84 = 1;
      v.s3C7C = 0; v.s3C80 = 0;
    }
    const k = v.s3C88 + 1;
    const nx = cdiv(v.s3C74 * k, v.s3C84), ny = cdiv(v.s3C78 * k, v.s3C84);
    const ddx = nx - v.s3C7C, ddy = ny - v.s3C80;
    if (ddx || ddy) {
      const [x, y] = getDrawPoint(t);               // vslot 0x34
      setDrawPoint(t, x + ddx, y + ddy);            // vslot 0x38
      const bw = this.bowl(t);
      if (bw !== null) run.beh[bw.id].childSetDirty(run, bw, t);
    }
    v.s3C7C = nx; v.s3C80 = ny;
  }

  // 0x10001900 over the table +0x3DA0 names
  pick(run, t) {
    const v = t.vars, tbl = TABLES[v.s3DA0];
    let r = (run.rand() >> 2) % 1000, i = 0;
    while (r >= 0 && i < tbl.length) {
      const e = tbl[i];
      let w;
      if (v.b3DA4) w = e[1];
      else {
        const bw = this.bowl(t);                    // vslot 0x220 GetGrabbing: +0x3C40
        w = bw !== null && (bw.vars.s3C40 ?? null) !== null ? e[2] : e[0];
      }
      r -= w;
      i += 1;
    }
    const e = tbl[i - 1];
    v.s3DA0 = e[3];
    v.script = e[4];
  }

  // a `*N` token
  command(run, t, n) {
    const v = t.vars;
    if (n === 0) {
      v.b3C70 = !v.b3C70;
      Fish.setStrip(t, v.b3C70 ? v.pL : v.pR);
    } else if (n === 1) {
      const bw = this.bowl(t);
      if (bw !== null) run.beh[bw.id].splash(run, bw);
    }
  }

  // the script step (0x10001F70 / 0x10001BB0 / 0x10001670 / 0x100019D0): until a group is pushed
  step(run, t) {
    const v = t.vars;
    for (;;) {
      if (v.script === null) this.pick(run, t);
      const s = v.script, i = s.indexOf(',');
      let tok;
      if (i >= 0) { tok = s.slice(0, i); v.script = s.slice(i + 1); } else { tok = s; v.script = null; }
      if (tok.slice(0, 1) === '*') { this.command(run, t, atol(tok.slice(1))); continue; }
      t.player.pushGroup(tok);
      return;
    }
  }

  // Host RunUpdate 0x10001F70
  update(run, t) {
    this.alpoRunUpdate(run, t);
    this.swim(run, t);
    if (t.player.empty()) this.step(run, t);
    run.updateFilmstripAndRect(t);
  }
}

// MSVCRT atol: leading blanks, a sign, then digits
function atol(s) {
  s = s.replace(/^[ \t\n\r\v\f]+/, '');
  let sign = 1;
  if (s[0] === '+' || s[0] === '-') { sign = s[0] === '-' ? -1 : 1; s = s.slice(1); }
  let n = 0;
  for (const c of s) {
    if (c < '0' || c > '9') break;
    n = n * 10 + c.charCodeAt(0) - 48;
  }
  return sign * n;
}

export const CLASSES = { 1: Fish };
