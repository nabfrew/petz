// The JS side of tools/emu_family.py: the same pets made, mated, born, saved and loaded by one session of faithful/oberon.js
// without frames.  Each pet's PetzInfo goes back as the bytes faithful/petfile.js writes.
import { readFileSync } from 'node:fs';
import { Oberon, preloadStoredClothes } from '../faithful/oberon.js';
import { Registry } from '../faithful/shell.js';
import { PetSprite } from '../faithful/petsprite.js';
import { PetDrawer, makeColorTables } from '../faithful/pet.js';
import { MEM_LNZ } from '../faithful/lnz.js';
import { loadScpFor } from '../faithful/scriptvm.js';
import { brainTables } from '../faithful/petbrain.js';
import { preloadLnzKits } from '../faithful/clothes.js';
import { kitLnz } from '../faithful/genetics.js';
import { makeLoadinfo } from '../faithful/adoption.js';
import { petzinfoOf, loadAdoptedPets, saveAnAdoptedPet, adoptedIndex, live as liveOf } from '../faithful/petmodule.js';
import { mate } from '../faithful/breeding.js';
import { petzinfoOut, loadinfoOut, Writer } from '../faithful/petfile.js';
import * as OP from '../faithful/oldpets.js';
import { updateAdoptedPets } from '../faithful/petimport.js';

const ROOT = new URL('../data/', import.meta.url);
const read = (p) => { const b = readFileSync(new URL(p, ROOT)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); };
const json = (p) => JSON.parse(readFileSync(new URL(p, ROOT), 'utf8'));
const io = { fetchBuf: async (p) => read(p), fetchJson: async (p) => json(p) };
const b64 = (u) => Buffer.from(u).toString('base64');

class Family {
  static async create() {
    const f = new Family();
    Object.assign(io, { manifest: json('manifest.json'), palette: json('palette.json'), exeTables: json('exe_tables.json') });
    f.colors = makeColorTables(io.palette);
    f.pool = new Map();
    const reg = new Registry({ 'First Time Run': 0, 'Pets in Playpen': [0, 0], 'Want Banner Help': 0 });
    f.ob = await Oberon.create(io, { seed: 1, registry: reg, stage: null, now: 1000000, only: ['Family Room', 'Adoption Center'],
      kitFor: (n) => f.pool.get(n).shift(), PetSprite });
    f.run = f.ob.run;
    f.beh = { ...f.run.beh };
    f.props = { ...f.run.props };
    return f;
  }

  // the kits of the pets the case makes, in its order (tools/emu_family.py: Oberon.made)
  async reset(c) {
    const ob = this.ob;
    for (const [n, t] of Object.entries(c.mem_lnz ?? {})) MEM_LNZ.set(n.slice(n.lastIndexOf('/') + 1).toUpperCase(), t);
    this.pool.clear();
    for (const n of c.made) {
      const [lnz, child] = kitLnz(n);
      const pd = await PetDrawer.create(io, lnz, { seed: 1, randSeed: 1, colors: this.colors, child });
      await preloadLnzKits(io, pd.adult);
      const groups = new Map([...pd.bdtPaths()].map(([g, p]) => [g, read(p)]));
      if (!this.pool.has(n)) this.pool.set(n, []);
      this.pool.get(n).push({ pd, getBdt: (g) => groups.get(g), scp: await loadScpFor(io, lnz, pd.xb.species), tables: await brainTables(io, lnz) });
    }
    for (const r of ob.runs()) r.tick = c.tick;
    ob.tick = c.tick; ob.now = c.now; ob.shl.f274 = c.f274 ?? 0;
    this.run.beh = { ...this.beh };
    this.run.props = { ...this.props };
    ob.adopted = []; ob.store = new Map(); ob.made = []; ob.qpcN = 0;
    this.run.rng.srand(c.seed);
  }

  shelfless(make) {
    const c = this.run.case, s = c.s;
    c.s = null;
    try { return make(); } finally { c.s = s; }
  }

  newOf(breed) {
    const dl = this.ob.downloads.petz.find((d) => d.module === breed);
    return this.shelfless(() => this.ob.newPet(this.run, breed, makeLoadinfo(dl, dl.id), null));
  }

  // the entry's PetzInfo: a live pet's own, but for +0x9C0, which SavePetzInfo sets
  entryInfo(e) {
    const b = liveOf(e);
    return b === null ? this.bytes(e.petzinfo) : this.info(b, e.petzinfo?.pod.colors);
  }

  bytes(p) {
    const w = new Writer();
    petzinfoOut(w, p);
    return b64(w.bytes());
  }

  state(live, r = null) {
    const ob = this.ob;
    return { r, rand: this.run.rng.s >>> 0,
      adopted: ob.adopted.map((e) => { const w = new Writer(); loadinfoOut(w, e.loadinfo); return [b64(w.bytes()), this.entryInfo(e)]; }),
      live: live.map((b) => [b.petId, b.f4904, b.f4906, Number(b.f3EA5), Number(b.f491C), Number(b.f3ED9), Number(!!b.pet.s.vars?.delete)]),
      posts: [...ob.posted, ...ob.requests].map((q) => [...q]),
      files: Object.fromEntries([...ob.store].map(([n, b]) => [n.toLowerCase(), b64(b)])) };
  }

  info(b, colors = null) {
    const p = petzinfoOf(this.ob, b);
    if (colors) p.pod = { ...p.pod, colors };
    return this.bytes(p);
  }
}

const FOLDERS = { 'adopted petz': 'store', 'petz missing breedz': 'storeMissing', 'invalid petz ii petz': 'storeInvalid' };

// tools/emu_oldpets.py PyOld: its steps, the answers scripted, its states
class Old {
  constructor(f, c) { this.f = f; this.c = c; this.ui = []; this.script = []; this.seen = 0; }

  put(files) {
    const { ob } = this.f;
    for (const [n, b] of Object.entries(files)) {
      const k = n.lastIndexOf('\\'), data = new Uint8Array(Buffer.from(b, 'base64'));
      if (n.slice(0, k).toLowerCase() === '\\adopted petz') {
        const file = n.slice(k + 1);
        for (const q of [...ob.store.keys()]) if (q.toLowerCase() === file.toLowerCase()) ob.store.delete(q);
        ob.store.set(file, data);
      } else ob.disk.set(n, data);
    }
  }

  waits() {
    const { events } = this.f.ob;
    for (const ev of events.slice(this.seen)) if (ev[2] === 'importWait') this.ui.push(['wait', 178, ev[3][0]]);
    this.seen = events.length;
  }

  drive(g) {
    let q = g.next(), again = false;
    while (!q.done) {
      const v = q.value;
      this.waits();
      if (v.kind !== 'dialog') this.ui.push(v.shutoff ? ['shutoff', v.err] : ['message', v.caption, v.text]);
      else if (!again) this.ui.push(v.id === 170 ? ['dialog', 170, v.name] : ['dialog', v.id, v.name, v.what]);
      let a = { id: 1, off: false };
      if (v.kind === 'dialog') { a = this.script.shift(); again = a === 0; }
      q = g.next(a);
    }
    this.waits();
  }

  * step([op, ...a], count) {
    const { ob } = this.f;
    if (op === 'load') {
      ob.loadBoxes = [];
      loadAdoptedPets(ob);
      yield* ob.showLoadBoxes();
      ob.shl.f2C = 1;
    } else if (op === 'fix') OP.fixUpV2(ob, false);
    else if (op === 'update') { this.put(a[0]); yield* updateAdoptedPets(ob); }
    else if (op === 'petz2') yield* OP.importAPetz2(ob, a[0], !!a[1], a[2], a[3], count);
    else if (op === 'dogz') yield* OP.importADog(ob, a[0], a[1], count);
    else if (op === 'catz') yield* OP.importACat(ob, a[0], a[1], count);
  }

  state(imported) {
    const { f } = this, { ob } = f, files = {};
    for (const [d, s] of Object.entries(FOLDERS)) for (const [n, b] of ob[s]) files[`${d}\\${n.toLowerCase()}`] = b64(b);
    const raw = (p) => ({ v2: p.v2, pod: { ...p.pod, magic: 0, block_50: b64(p.pod.block_50), colors: { b0: p.pod.colors.b0, b1: p.pod.colors.b1 } },
      female: p.female, neutered: p.neutered, dependent: p.dependent, i5bbbc: p.i5bbbc, i5bbf0: p.i5bbf0,
      ancestry: { ...p.ancestry, guid: b64(p.ancestry.guid), name: b64(p.ancestry.name), breed: b64(p.ancestry.breed), adopter: b64(p.ancestry.adopter) } });
    return { rand: f.run.rng.s >>> 0, ui: [...this.ui], imported, left: this.script.length, f274: ob.shl.f274, files,
      flags: [ob.dlg.f168, ob.dlg.f169, ob.dlg.f16A].map((x) => Number(!!x)),
      adopted: ob.adopted.map((e) => { const w = new Writer(); loadinfoOut(w, e.loadinfo); return [b64(w.bytes()), e.petzinfo.v2 ? { ...raw(e.petzinfo), guid: b64(e.loadinfo.guid) } : f.entryInfo(e)]; }) };
  }
}

const OPS = {
  old(f, c) {
    const { ob } = f, o = new Old(f, c), out = [], count = [0];
    delete ob.statics.Vertex4List;
    ob.startPet = () => {};
    Object.assign(ob.shl, { f240: c.user, f278: c.f278, f35C: c.new_day, f2C: 0 });
    Object.assign(ob.dlg, { f168: 0, f169: 0, f16A: 0, f173: 1, f174: 1 });
    ob.requests.length = 0; ob.posted.length = 0;
    ob.storeMissing = new Map(); ob.storeInvalid = new Map(); ob.disk = new Map();
    o.put(c.files);
    for (const s of c.steps) {
      o.ui = [];
      o.script = [...s[s.length - 1]];
      o.seen = ob.events.length;
      f.shelfless(() => o.drive(o.step(s.slice(0, -1), count)));
      out.push(o.state(count[0]));
    }
    delete ob.startPet;
    ob.shl.f278 = 2;
    return out;
  },
  oldreaders(f, c) {
    return c.jobs.map(([what, a]) => {
      if (what === 'ramp') return OP.nearestRampColor(...a);
      if (what === 'translate') return OP.translateBreedName(...a);
      if (what === 'strip') return OP.stripName(...a);
      const files = new Map(Object.entries(a[0]).map(([n, b]) => [n, new Uint8Array(Buffer.from(b, 'base64'))]));
      const r = (what === 'dog' ? OP.getDogColor : OP.getCatColor)(files, a[1], a[2]);
      return r === null ? null : { ...r, bytes_008: b64(r.bytes_008) };
    });
  },
  new(f, c) {
    const b = f.newOf(c.breed);
    return { info: f.info(b), end: [f.run.rng.s >>> 0, ...b.f4908, b.f3ED9] };
  },
  // tools/emu_family.py PyFamily.family
  async family(f, c) {
    const ob = f.ob, out = [], live = [];
    delete ob.statics.Vertex4List;
    ob.shl.f240 = 'Me';
    ob.shl.f35C = c.new_day;
    ob.startPet = () => {};                                    // (no pet door in the emulator's area)
    ob.requests.length = 0; ob.posted.length = 0;
    ob.store = new Map(Object.entries(c.files).map(([n, b]) => [n, new Uint8Array(Buffer.from(b, 'base64'))]));
    await preloadStoredClothes(io, ob.store);
    loadAdoptedPets(ob);
    out.push(f.state(live));
    for (const [step, ...a] of c.steps) {
      let r = null;
      if (step === 'out') {
        r = live.length;
        live.push(f.shelfless(() => ob.makeAdoptedPet(f.run, ob.adopted[a[0]])));
        for (const b of ob.allPets()) if (!live.includes(b)) live.push(b);
      } else if (step === 'mate') r = Number(mate(live[a[0]], live[a[1]], ob.timeNow()));
      else if (step === 'save') r = Number(saveAnAdoptedPet(ob, ob.adopted[adoptedIndex(ob, live[a[0]].petId)], true));
      out.push(f.state(live, r));
    }
    delete ob.startPet;
    return out;
  },
};

export async function family(j) {
  const f = await Family.create(), out = [];
  for (const c of j.cases) {
    if (c.op !== 'oldreaders') await f.reset(c);
    out.push(await OPS[c.op](f, c));
  }
  return out;
}
