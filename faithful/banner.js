// BannerSprite, the tips bar at the bottom of the screen (g_BannerSprite 0x00643420).
import { centreOn, getHFont, getTextRect, textExtent, xDrawText } from './textdraw.js';
import { toyBase, toyDir } from './scene.js';
import { alpoRunAlways } from './scenebeh/_engine.js';

export const ID = 'banner';
const SESSION_ID0 = 0x3E8;                    // GetNewSessionID(0x3E8) at InitOberon
const E_TYPE = 4, Z = 30000, HEIGHT = 0x23;
const SIZE_MIN = 0xC, SIZE_MAX = 0x18;
const LEAST = 0x1C;                           // the frames a tip is shown before an event replaces it
const BLINKS = 4;
const NO_ITEM = 0x24;                         // the text area's right margin in shell modes 0 and 1
const BORDER = 0x07, CAPTION = 0xF3, TEXT = 0xF6;   // GetSysColorIndex(0, 1, 8) (PORT: Windows 98's defaults)
// the banner file of a toy DLL's other classes (absent: none loaded)
const CLASS_BASE = {
  'Beef Treat Box': { 1: 'TREA_B1' }, 'Bone Treat Box': { 1: 'TREA_O1' }, 'Candy Hearts': { 1: 'TREA_H1' },
  'Carnation Seeds': { 1: 'SEED_C2' }, 'Carrot Seeds': { 1: 'SEED_C1' }, Cheese: { 1: 'CRUM_C1' },
  'Chicken Treat Box': { 1: 'TREA_C1' }, 'Coal Bag': { 1: 'COAL_X1' }, 'Cotton Candy Treat Box': { 1: 'TREA_C2' },
  'Daisy Seeds': { 1: 'SEED_D1' }, 'Fish Treat Box': { 1: 'TREA_F1' }, 'Healthy Treat Box': { 1: 'TREA_L1' },
  'Olive Treat Dish': { 1: 'TREA_O2' }, 'Paint Can': { 1: 'PBRU_X1' }, 'Popcorn Treat Box': { 1: 'TREA_P1' },
  'Rose Seeds': { 1: 'SEED_R1' }, Surprise: { 1: 'PLID_W1', 2: 'BUBL_B1' }, 'Tulip Seeds': { 1: 'SEED_T1' },
  'Violet Seeds': { 1: 'SEED_V1' }, 'Xmas Light Box': { 1: 'XMAS_L1' }, 'Xmas Ornament Box': { 1: 'XMAS_B1' },
  'Yellow Cat Dancer': { 1: 'PPOM_Y1' },
};

// ------------------------------------------------------------------------------------------ the data
// one line's sscanf into the Banner all the lines share
function parseLine(line, prev) {
  const b = { text: prev.text, lib: prev.lib, n: [...prev.n] };
  let m = /^[^\t]+/.exec(line);
  if (m === null) return b;
  b.text = m[0];
  let rest = line.slice(m[0].length).replace(/^[ \t\r\n\v\f]+/, '');
  m = /^[^\t]+/.exec(rest);
  if (m === null) return b;
  b.lib = m[0];
  rest = rest.slice(m[0].length);
  for (let i = 0; i < 14; i++) {
    m = /^[ \t\r\n\v\f]*([+-]?[0-9]+)/.exec(rest);
    if (m === null) break;
    b.n[i] = parseInt(m[1], 10);
    rest = rest.slice(m[0].length);
  }
  return b;
}

// BannerSprite::AddBannerDataToBArray 0x0052D5F0 -> [{text, lib, n: 14 ints}]: a last line without a newline
// after it is lost. [ORIG-BUG OB-230]
export function parseEvents(text) {
  const out = [], lines = text.split(/[\r\n]+/);
  let prev = { text: '', lib: '', n: Array(14).fill(0) };
  for (const line of lines.slice(0, -1)) {
    if (line) { prev = parseLine(line, prev); out.push(prev); }
  }
  return out;
}

const files = new WeakMap();                  // per asset reader: path -> the parsed list (a promise)
export function loadEvents(io, module, name) {
  if (!files.has(io)) files.set(io, new Map());
  const m = files.get(io), key = `${module}/TXT/${name.toUpperCase()}.txt`;
  if (!m.has(key)) m.set(key, Promise.resolve(io.fetchBuf(key)).then((buf) => parseEvents(new TextDecoder('latin1').decode(buf))));
  return m.get(key);
}

// a toy's kit's lists, by class (sceneanim.js loadToy)
export async function loadToyEvents(io, name) {
  // (the Cowboy Boots of the host have theirs under a name spelt otherwise: none is found)
  const dir = toyDir(name), out = { 0: await loadEvents(io, dir, `BEVENT_${await toyBase(io, name)}`).catch((e) => { if (dir.startsWith('Clothes/')) return []; throw e; }) };
  for (const [k, base] of Object.entries(CLASS_BASE[name] ?? {})) out[k] = await loadEvents(io, dir, `BEVENT_${base}`);
  return out;
}

// a toy's own +0x3650 list
export function toyEvents(run, t) {
  const kit = run.toyKit?.get(t.toy) ?? run.session?.kitOf(t.toy);
  return kit.bevents[t.cls ?? 0] ?? [];
}

// AncestryInfo +0x30 (PORT: an ancestry petinit.js defaultSaved made is a new pet's: pure)
export function isPure(b) {
  const a = b.petzinfo?.saved?.ancestry ?? null;
  return a === null ? true : !!(a.flags & 1);
}

// a pet's own +0x3650 list: a host character's, else its breed's or its species' "Mixed" one. PORT: the lists
// are loaded with the session's banner; without a session only the count is known
export function petEvents(b) {
  if (b.bevents) return b.bevents;
  const lists = bannerOf(b.pet.run)?.breeds;
  if (!lists) return Array(isPure(b) ? 1 : 4).fill(null);
  const m = b.module ?? b.pet.drawer.breed;
  if (!isPure(b)) return lists.get(m.startsWith('Catz') ? 'cat' : 'dog');
  return lists.get(m);
}

async function loadBreeds(io, manifest) {
  const out = new Map();
  for (const [kind, dir] of [['cat', 'Catz_4_Rez'], ['dog', 'Dogz_4_Rez']]) {
    if (manifest[`${dir}/TXT`]) out.set(kind, await loadEvents(io, dir, `BEVENT_${kind.toUpperCase()}_MIXED`));
  }
  await Promise.all(Object.keys(manifest).filter((k) => /^(Catz|Dogz)\/[^/]+\/TXT$/.test(k)).map(async (k) => {
    const f = manifest[k].find((x) => x.startsWith('BEVENT_'));
    if (f) out.set(k.slice(0, -4), await loadEvents(io, k.slice(0, -4), f.replace(/\.txt$/, '')));
  }));
  return out;
}

// --------------------------------------------------------------------------------------- the writers
// g_BannerSprite, from a run or the session; null for a run without a session
export const bannerOf = (o) => (o?.session ?? o)?.banner ?? null;
export function globalEvent(o, i) { const g = bannerOf(o); if (g !== null) g.sBEvent = g.events[i]; }
export function ownEvent(o, events, i = 0) { const g = bannerOf(o); if (g !== null) g.sBEvent = events[i]; }
export function toyEvent(run, t, i = 0) {
  if (bannerOf(run) === null) return;
  const l = toyEvents(run, t);
  if (l.length) ownEvent(run, l, i);
}

// ---------------------------------------------------------------------------------------- the sprite
const NOTHING = { text: '', lib: '', n: [...Array(11).fill(-1), 0, 0, 0] };   // the ctor's Banner

export class Banner {
  constructor(owner, sid, cycle, events, breeds) {
    this.owner = owner;
    this.breeds = breeds;
    this.run = null;                          // the run whose area holds it (null: the Crib)
    this.s = { id: ID, strip: null, away: null, frame: -1, rect: [0, 0, 0, 0], z: 0, flag: false, draw: null,
      zfix: null, zmode: null, stacked: false, armed: true, vars: {}, player: null };
    this.s.caseDraw = () => this.drawOps();
    this.cur = NOTHING;                       // +0x3C68
    this.sBEvent = NOTHING;                   // BannerAble::s_BEvent
    this.index = 0;                           // +0x3EAC
    this.timer = 0;                           // +0x3EB0
    this.blink = 0;                           // +0x3EB4
    this.size = SIZE_MAX;                     // +0x3EB8
    const v = this.s.vars;
    v.adj = [...Array(21).fill(-1), 50, 0, ...Array(14).fill(-1)];   // the AlpoSprite ctor's
    v.adj[0] = E_TYPE;                        // InitAlpoSprite(LoadInfo(id, "Banner"), 4)
    v.name = 'Banner';
    v.sid = sid;
    this.cycle = [...cycle];
    this.events = events;
    owner.crib.push(this.s);                  // Oberon::AddAlpo: the Crib
  }

  inArea(run) { return this.run === run; }

  // Host::RemAlpo; Area::RemAlpoExtraCode's FixStage only for the current area
  leave(stage) {
    const r = this.run;
    if (r === null) {
      const c = this.owner.crib, k = c.indexOf(this.s);
      if (k >= 0) c.splice(k, 1);
      return;
    }
    if (stage && r.xstage) r.xstage.fixStage(this.s);
    r.areaRemove(this.s);
    delete r.beh[ID];
    delete r.props[ID];
    this.run = null;
  }

  // Area::RunUpdate 0x005272C0's part (`run` is g_CurrentArea)
  areaRunUpdate(run) {
    const on = this.owner.shl.f385;
    if (on && this.run !== run) {
      this.leave(false);
      this.s.vars.s3B78 = run.area.length;
      run.area.push(this.s);                  // Oberon::MoveAlpoToHere(this, -1)
      run.beh[ID] = this;
      run.props[ID] = this.s;
      this.run = run;
      run.numberSprites();
      this.setDirty();
    } else if (!on && this.run === run) {
      this.leave(true);                       // MoveAlpoToHost(this, GetArea("Crib"), -1)
      this.owner.crib.push(this.s);
      run.numberSprites();
    }
  }

  setDirty() { this.s.xsDirty = this.s.xsWhole = true; }

  // GetCanIShowThis 0x0052DC80
  canShow(b) {
    const { shl } = this.owner, { n } = b;
    if (n[0] === -1 || n[1] === -1) return false;
    if ((n[1] === 1 && !shl.f30) || (n[1] === 2 && shl.f30)) return false;
    if (n[2] === -1 || (n[2] === 1 && !shl.f278) || (n[2] === 2 && shl.f278 === 1)) return false;
    if (n[3] === -1) return false;             // the Glasses' line, a tab short [ORIG-BUG OB-231]
    const want = { 1: 2, 2: 0, 3: 1 }[n[3]];  // a playscene, the Adoption Center, the Toy Closet
    return want === undefined || shl.f274 === want;
  }

  take(b) {
    this.cur = b;
    this.timer = b.n[12];
    this.blink = 0;
    if (b.n[0] === 0) this.newPointSize();
    else if (b.n[0] === 1) throw new Error('BannerSprite::GetNewFilmstrip: no bitmap tip in the data');
    this.setDirty();
  }

  // BannerSprite::RunAlways 0x0052D7F0
  runAlways(run, s) {
    alpoRunAlways(s);
    if (this.timer < Math.max(1, this.cur.n[12] - LEAST) && this.canShow(this.sBEvent)) {
      this.take(this.sBEvent);
      this.sBEvent = { ...this.sBEvent, n: [-1, ...this.sBEvent.n.slice(1)] };
    }
    if (this.timer !== 0) {
      this.timer = Math.max(0, this.timer - 1);
      if (this.blink < BLINKS) { this.blink++; this.setDirty(); }
      return;
    }
    const c = this.cycle, n = c.length;
    let looking = true;
    for (let i = 0; looking; i++) {
      if (this.index === 0) {
        for (let k = 0; k < n; k++) {
          const a = (run.rand() >> 2) % n, b = (run.rand() >> 2) % n;
          [c[a], c[b]] = [c[b], c[a]];
        }
      }
      this.index = (this.index + 1) % n;
      const t = c[this.index];
      if (this.canShow(t) && (run.rand() >> 2) % t.n[11] === 0) { this.take(t); looking = false; }
      if (i > 4 * n) { this.take(c[0]); looking = false; }   // "We've been looking for a banner waaaaay to long!"
    }
  }

  // BannerSprite::RunUpdate 0x0052DB40
  update(run, s) {
    s.z = Z;
    s.flag = true;
    const [l, , r, b] = this.owner.shl.r2AC, rect = [l, b - HEIGHT, r, b];
    if (rect.some((x, i) => x !== s.rect[i])) {
      s.vars.moved = true;                    // SetDrawRect (AlpoSprite's; not clipable)
      s.vars.s3BB4 = [0, 0, 0, 0];
      s.rect = rect;
      this.newPointSize();
      this.setDirty();
    }
  }

  // GetNewPointSize 0x0052DD60: +0x3EB8, from the last tip's on
  newPointSize() {
    if (this.cur.n[0] !== 0) return;
    const measure = () => textExtent(this.cur.text, getHFont(0, -this.size));
    let [cx, cy] = measure();
    const [l, t, r, b] = this.s.rect, h = b - 4 - (t + 3 + 4);
    let w = r - 4 - (l + 4), shrunk = false;
    if (this.owner.shl.f274 === 0 || this.owner.shl.f274 === 1) w -= NO_ITEM;
    if (cx > w || cy > h) {
      for (;;) {
        this.size--;
        if (this.size < SIZE_MIN) { this.size++; break; }
        [cx, cy] = measure();
        if (cx < w && cy < h) break;
      }
      shrunk = true;
    }
    if (cx < w && cy < h && !shrunk) {
      for (;;) {
        this.size++;
        if (this.size > SIZE_MAX) break;
        [cx, cy] = measure();
        if (cx > w || cy > h) break;
      }
      this.size--;
    }
  }

  // BannerSprite::Draw 0x0052E0B0: the whole bar whatever the clip
  drawOps() {
    const r = this.s.rect;
    if (r[2] <= r[0] || r[3] <= r[1]) return [];
    const out = [['fill', [...r], BORDER]];
    if (this.cur.n[0] === 0) {
      const area = [r[0], r[1] + 3, r[2], r[3]];
      out.push(['fill', area, CAPTION]);
      if (this.blink >= BLINKS || ((this.blink + 1) >> 1) % 2) {
        const at = centreOn(getTextRect(this.cur.text, 0, -this.size), area);
        out.push(['text', xDrawText(this.cur.text, at, TEXT, CAPTION, 0, -this.size, 0)]);
      }
    }
    return out;
  }
}

// InitOberon 0x00549357
export async function initOberonBanner(ob, io) {
  const cycle = await loadEvents(io, 'Petz_4_Rez', 'BCYCLE_GLOBAL'), events = await loadEvents(io, 'Petz_4_Rez', 'BEVENT_GLOBAL');
  ob.banner = new Banner(ob, ob.newSessionId(SESSION_ID0), cycle, events, await loadBreeds(io, ob.manifest));
}
