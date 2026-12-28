// Sprite_Hart, the heart a conception shows (g_Hart 0x00643F48).
import { loadFilmstrip } from './filmstrip.js';
import { lineText } from './textdraw.js';
import { FilmPlayer } from './sceneanim.js';
import { cursorFoley } from './cursorsprite.js';
import { moveAlpoToHere, remAlpo, setDirtyRect } from './hold.js';
import { setDrawPoint } from './scenebeh/_engine.js';
import { buttonDown, buttonPrev, cursorIn, runShl, setUserStop, userGrab, userStopSprite } from './petcase.js';

const REZ = 'Petz_4_Rez';
export const ID = 'hart';
export const SESSION_ID0 = 0x3E8;              // GetNewSessionID(0x3E8) at InitOberon
const E_TYPE = 4;
const Z = 30000;                               // +0x3B70
const ADJ = [[6, 2], [7, 0x16], [8, 100], [9, 100], [10, 100]];
const COUNTDOWN = 0x46;                        // +0x3C84 at Start
const FOLEY_AT = 0x37, FOLEY = 0x11;           // RunUpdate: g_CursorSprite PlayFoleySound(0x11, -1)
const VK_RETURN = 0xD;
const NAME_CUT = 12, NAMES_MAX = 0x18;
const cdiv = (a, b) => Math.trunc(a / b);

// Hart.flm (res/Petz_4_Rez HART), loaded once per asset reader
const STRIPS = new WeakMap();
export function loadHartStrip(io) {
  if (!STRIPS.has(io)) STRIPS.set(io, loadFilmstrip(io, REZ, 'HART'));
  return STRIPS.get(io);
}

const cut = (name) => Uint8Array.from([...name.slice(0, NAME_CUT), 0x2E, 0x2E, 0x2E]);   // "..." at +0xC

// Sprite_Hart::Start's strcpy + cut of the two names (byte arrays)
export function startNames(n1, n2) {
  if (n1.length + n2.length > NAMES_MAX) {
    if (n2.length < n1.length) {
      n1 = cut(n1);
      if (n2.length > NAME_CUT) n2 = cut(n2);
    } else {
      n2 = cut(n2);
      if (n1.length > NAME_CUT) n1 = cut(n1);
    }
  }
  return [n1, n2];
}

export class Hart {
  // owner: the session (oberon.js Oberon) or a SceneRun without one; its crib is the Crib
  constructor(owner, strip, sid) {
    this.owner = owner;
    this.strip = strip;
    this.run = null;                           // the run whose area holds it (null: the Crib)
    const s = this.s = { id: ID, strip, away: null, frame: -1, rect: [0, 0, 0, 0], z: 0, flag: false, draw: null,
      zfix: null, zmode: null, stacked: false, armed: true, vars: {} };
    s.player = new FilmPlayer(strip);          // new Filmstrip: +0x1A = -1
    s.toyDraw = () => this.drawItems();
    this.button = [0, 0, 0, 0];                // ctor: +0x3C68.. the button rect
    this.state = 0;                            // +0x3C78
    this.press = 0;                            // +0x3C7C
    this.out = 0;                              // +0x3C80
    this.countdown = 0;                        // +0x3C84
    this.names = [new Uint8Array(0), new Uint8Array(0), new Uint8Array(0)];
    this.initHart(sid);
  }

  // Sprite_Hart::InitHart 0x00562E20
  initHart(sid) {
    const s = this.s, v = s.vars;
    v.adj = [...Array(21).fill(-1), 50, 0, ...Array(14).fill(-1)];   // the AlpoSprite ctor's
    v.adj[0] = E_TYPE;                         // InitAlpoSprite(LoadInfo(id, "Heart"), 4)
    v.name = 'Heart';
    v.sid = sid;
    s.z = Z;
    s.flag = true;
    for (const [k, a] of ADJ) v.adj[k] = a;
    s.player.cur = 0;                          // the strip's +0x1A = 0
    s.frame = 0;
    this.setDrawRect(this.strip.bounds(this.strip.commentIndex('HartA')));
    this.owner.crib.push(s);                   // Oberon::AddAlpo: the Crib
    this.fixRects(null, s, false);
  }

  // AlpoSprite::SetDrawRect 0x005221C0 (no ClipToPlaypen: +0x3665 = 0)
  setDrawRect(r) {
    const s = this.s;
    s.vars.moved = true;
    s.vars.s3BB4 = [0, 0, 0, 0];
    s.rect = [...r];
    s.xsDirty = s.xsWhole = true;
  }

  setDrawPoint(x, y) { setDrawPoint(this.s, x, y); this.s.vars.moved = true; }   // +0x3BD0 too

  inArea(run) { return this.run === run && run.area.includes(this.s); }

  // Oberon::MoveAlpoToHere(this, -1) 0x0054A5D0
  moveToHere(run) {
    if (this.run !== null && this.run !== run) this.leave(this.run);
    moveAlpoToHere(run, this.s, -1);
    run.beh[ID] = this;
    run.props[ID] = this.s;
    this.run = run;
  }

  // Oberon::MoveAlpoToHost(this, Oberon::GetArea("Crib"), -1) 0x0054A610
  moveToCrib(run) {
    const r = this.run ?? run;
    if (r.area.includes(this.s)) remAlpo(r, this.s);
    if (!this.owner.crib.includes(this.s)) this.owner.crib.push(this.s);
    this.leave(r);
    r.numberSprites();
  }

  leave(r) {
    if (r.beh[ID] === this) delete r.beh[ID];
    if (r.props[ID] === this.s) delete r.props[ID];
    this.run = null;
  }

  // Sprite_Hart::Start 0x00563420
  start(run, pt, n1, n2, word) {
    this.moveToHere(run);
    const st = this.strip, p = this.s.player;
    const i = st.commentIndex('HartA');
    if (i >= 0) p.jumpCut(i);
    p.pushGroup('HartA');
    this.setDrawRect(st.bounds(st.commentIndex('HartA')));
    this.setDrawPoint(pt[0], pt[1]);
    this.s.flag = true;                        // +0x3B7C = 1
    this.countdown = COUNTDOWN;
    [n1, n2] = startNames(Uint8Array.from(n1), Uint8Array.from(n2));
    this.names = [n1, n2, Uint8Array.from(word)];
  }

  setDirtyButton(run) { setDirtyRect(run, this.s, [...this.button], true); }

  // Sprite_Hart::RunClicks 0x00562F90
  click(run, s) {
    const stop = userStopSprite(run);
    if (userGrab(run) || (stop !== null && stop !== s)) {
      if (this.state === 1) {
        this.state = 0;
        if (this.out) this.out = 0;
        else this.press -= 1;
        this.setDirtyButton(run);
      }
      return;
    }
    if (cursorIn(run, s.rect) && stop !== s) setUserStop(run, s);
    if (this.countdown !== 0) return;
    const b = this.button, down = buttonDown(run), prev = buttonPrev(run);
    if (down && !prev) {                       // a press (0x00563081)
      if (cursorIn(run, b)) {
        runShl(run).f49C = 10;
        this.state += 1;
        this.press += 1;
        this.setDirtyButton(run);
      } else if (this.state === 1) {
        this.state = 0;
        if (this.out) this.out = 0;
        else { this.press -= 1; this.setDirtyButton(run); }
      }
    }
    let held = true;
    if (!down && prev) {                       // a release (0x00563117)
      if (this.state !== 1) held = false;
      else {
        this.state = cursorIn(run, b) ? 2 : 0;
        if (this.out) this.out = 0;
        else { this.press -= 1; this.setDirtyButton(run); }
      }
    }
    if (held && this.state === 1) {            // held: follow the cursor (0x00563183)
      if (cursorIn(run, b)) {
        if (this.out) { this.out = 0; this.press += 1; this.setDirtyButton(run); }
      } else if (!this.out) { this.out = 1; this.press -= 1; this.setDirtyButton(run); }
    }
    if (run.keysDown?.has(VK_RETURN)) this.state = 2;   // NonTestingKeyIsPressed(VK_RETURN) (PORT)
    if (this.state === 2) {                    // 0x00563206
      this.state = 0;
      this.moveToCrib(run);
    }
  }

  // Sprite_Hart::RunUpdate 0x005632A0
  update(run, s) {
    if (this.countdown === 0) this.setDirtyButton(run);
    else {
      this.countdown = Math.max(this.countdown - 1, 0);
      if (this.countdown === FOLEY_AT) cursorFoley(run, FOLEY);   // g_CursorSprite PlayFoleySound(0x11, -1)
    }
    run.updateFilmstripAndRect(s);
  }

  propFixRects(run, s, flag) { this.fixRects(run, s, flag); }

  // Sprite_Hart::FixRects 0x00563340
  fixRects(run, s, flag) {
    const v = s.vars;
    if (!(v.moved || flag)) return;
    v.moved = false;                           // SetMoved(0)
    const st = this.strip, cb = st.bounds(s.player.cur), r = s.rect;
    const dx = r[0] - cb[0], dy = r[1] - cb[1];
    const b = st.bounds(st.commentIndex('ButtA'));
    this.button = [b[0] + dx, b[1] + dy, b[2] + dx, b[3] + dy];
  }

  // Draw's two strings: "%s and %s" (+0x3C88, +0x3D88) and "%s" (+0x3E88)
  textLines() {
    const [n1, n2, w] = this.names;
    return [Uint8Array.from([...n1, ...[0x20, 0x61, 0x6E, 0x64, 0x20], ...n2]), w];
  }

  // Sprite_Hart::Draw 0x00563670: the current frame, the text lines once the frame stack has played out (the
  // first 0x3C above the centre), the button once the countdown is over
  drawItems() {
    const s = this.s, out = [[this.strip, s.frame, s.rect[0], s.rect[1], false]];
    if (s.player.empty()) this.textLines().forEach((t, i) => out.push(['text', lineText(String.fromCharCode(...t), s.rect, i === 0 ? 0x3C : 0), null, null, false]));
    if (this.countdown === 0) out.push([this.strip, this.strip.commentIndex('ButtA') + this.press, this.button[0], this.button[1], true]);
    return out;
  }
}

// g_Hart: the session's (InitOberon), else (PORT) the run's own, made at the first use (its strip
// loaded ahead: SceneRun.create's run.hartStrip)
export function hartOf(run) {
  const owner = run.session ?? run;
  if (!owner.hart) owner.hart = new Hart(owner, owner.hartStrip ?? run.hartStrip, SESSION_ID0);
  return owner.hart;
}

// InitOberon's g_Hart (0x005492A6): GetNewSessionID(0x3E8), InitHart
export async function initOberonHart(ob, io) {
  ob.hartStrip = await loadHartStrip(io);
  ob.hart = new Hart(ob, ob.hartStrip, ob.newSessionId(SESSION_ID0));
  return ob.hart;
}

// Area::RealExitArea / TransitionArea::RealExitArea: g_Hart (if any) to the Crib
export function exitAreaHart(run) {
  const owner = run.session ?? run;
  if (owner.hart) owner.hart.moveToCrib(run);
}

// harness: the centre of the heart's button
export function buttonPoint(run) {
  const b = hartOf(run).button;
  return [cdiv(b[0] + b[2], 2), cdiv(b[1] + b[3], 2)];
}
