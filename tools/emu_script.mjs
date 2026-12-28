// The JS side of tools/emu_script.py: the same two pets and operations on faithful/scriptvm.js + faithful/petfudge.js.  Every
// operation's result is hashed like the Python side's; the first that differs is returned whole.
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { loadCache, Linez, Resolver, lnzText, atoi } from '../faithful/lnz.js';
import { XBallz } from '../faithful/pose.js';
import { MsvcRand } from '../faithful/petmath.js';
import { LIBRARY, loadScpFor, makeVm } from '../faithful/scriptvm.js';
import { PetFudge } from '../faithful/petfudge.js';
import { lnzBreedKey } from '../faithful/pet.js';
import { BREED_INIT } from '../faithful/breedinit.js';
import { findResource } from '../faithful/pet.js';
import { moveFrameRect, moveFrameRectBall } from '../faithful/petsprite.js';

const ROOT = new URL('../data/', import.meta.url);
const NAMES = ['me', 'other'];
const read = (p) => { const b = readFileSync(new URL(p, ROOT)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); };
const camel = (k) => k.replace(/_([a-z0-9])/g, (m, c) => c.toUpperCase());
const other = (n) => (n === 'me' ? 'other' : 'me');
const full = (count) => count > 1200;

async function pet(path, rng) {
  const manifest = JSON.parse(readFileSync(new URL('manifest.json', ROOT), 'utf8'));
  const io = { fetchBuf: async (p) => read(p), manifest };
  const cache = await loadCache(path, 1, null, new Resolver(manifest), async (p) => lnzText(read(p)));
  const species = atoi(cache.firstLine('[Species]') ?? '0');
  const [mod, prefix] = LIBRARY[species];
  const bhd = read(`${mod}/BHD/${prefix}.bhd`);
  const L = new Linez(cache, new DataView(bhd).getInt16(6, true)).load();
  const xb = new XBallz(bhd, null, L);
  const own = BREED_INIT[lnzBreedKey(path)]?.breedFrames;      // Bunny: BN.bhd (faithful/pet.js)
  const dir = own && findResource('BHD', own, manifest, [lnzBreedKey(path)]);
  if (dir) xb.loadBreedFrames(read(`${dir[0]}/BHD/${dir[1]}`), null);
  const bdt = (g) => {
    const lib = xb.libOfGroup(g);
    return read(lib === xb.breedLib ? `${dir[0]}/BDT/${dir[1].replace(/\.[^.]*$/, '')}${g - lib.g0}.bdt` : `${mod}/BDT/${prefix}${g}.bdt`);
  };
  return makeVm(xb, bdt, await loadScpFor(io, path, species), rng);
}

export async function scriptvm(j) {
  const rng = new MsvcRand(j.seed), log = [], sp = {}, vms = {};
  for (const n of [...NAMES, ...Object.keys(j.toys)]) sp[n] = { id: n, pet: null, rect: [0, 0, 0, 0] };
  const run = { cursorRect: [0, 0, 0, 0], mouseHist: [[0, 0], [0, 0], [0, 0]] };
  for (const [i, n] of NAMES.entries()) {
    const vm = vms[n] = await pet(j.paths[i], rng), snd = [100, 0, 0, 0], xb = vm.fd.xb;
    vm.env.screen = () => j.screen;
    vm.env.sprites = { 1: sp.cursor };
    for (const [t, id] of Object.entries(j.toys)) if (id >= 100) vm.env.sessionId(sp[t], id);
    vm.env.otherFn = () => sp[other(n)];
    const ev = vm.ev.bind(vm), names = ['soundSetVolume', 'soundSetPan', 'soundSetPitch', 'soundLoop'];
    vm.ev = (...a) => {
      const k = names.indexOf(a[0]);
      if (a[0] === 'soundPlay') log.push(['sound', n, a[1], [...snd]]);
      else if (k >= 0) snd[k] = k < 3 ? a[1] : Number(a[1] !== 0);
      ev(...a);
      vm.events = [];
    };
    const p = { vm, xb, s: sp[n], run, brain: null };
    sp[n].pet = p;
    sp[n].rect = [...j.rects[n]];
    for (const st of [vm.cbs, vm.nbs]) [st.pet_scale, st.ball_scale] = xb.L.defaultScales;
    vm.env.canSoundAdult = true;                       // (as EmuScript.adult at the start)
    new PetFudge(p);
    vm.sprite = {
      getDrawRect: () => [...sp[n].rect],
      locationClipping: (r) => { log.push(['clip', n, [...r]]); },
      setDrawRect: (r) => { sp[n].rect = [...r]; log.push(['setdrawrect', n, [...r]]); },
      moveFrameRect: (r, a, b) => moveFrameRect(xb, r, a, b),
      moveFrameRectBall: (r, a, b, ball) => moveFrameRectBall(xb, r, a, b, ball),
    };
  }

  const act = (op) => {
    const [k, n, ...a] = op;
    if (k === 'rect') { sp[n].rect = [...a[0]]; if (n === 'cursor') run.cursorRect = [...a[0]]; return null; }
    if (k === 'mouse') { run.mouseHist = n; return null; }
    if (k === 'adult') { for (const vm of Object.values(vms)) vm.env.canSoundAdult = !!n; return null; }
    const vm = vms[n];
    if (['push', 'elements', 'transition', 'toaction'].includes(k) && full(vm.cur.count)) return 'full';
    if (k === 'layer' && full(vm.layers[a[3]].count)) return 'full';
    switch (k) {
      case 'saved': vm.env.envSaved = a[0]; return null;
      case 'pop': return vm.popScript();
      case 'elements': vm.pushScriptElements(...a[0]); return null;
      case 'push': return vm.pushStoredAction(...a);
      case 'transition': vm.pushTransitionToNeutralPos(a[0]); return null;
      case 'toaction': vm.pushTransitionToAction(a[0]); return null;
      case 'layer': vm.pushLayeredAction(...a); return null;
      case 'resetlayer': vm.resetLayeredAction(a[0]); return null;
      case 'reset': vm.resetStack(...a); return null;
      case 'params': vm.resetParams(); return null;
      case 'suppress': vm.suppress = 1; return null;
      case 'stopwait': vm.stopWaitingForOtherPet(vms[other(n)]); return null;
      case 'frames': return vm.getNumFramesRemaining();
      case 'layerframes': return vm.layeredFramesRemaining(a[0]);
      default: throw new Error(k);
    }
  };

  const state = (n) => {
    const vm = vms[n], out = [];
    for (const [, kind, key, i] of j.fields) {
      let v = vm[camel(key)];
      if (i !== undefined) v = v[i];
      out.push(kind === 's' ? (v && v.id ? v.id : v ?? null) : kind === 'b' ? Number(v) & 0xff : Number(v) | 0);
    }
    for (const bs of ['cbs', 'nbs']) {
      for (const [, key, i] of j.ballstate) out.push((i === undefined ? vm[bs][key] : vm[bs][key][i]) | 0);
      out.push(vm[bs].diff_norot.map(Number));
    }
    out.push(vm.rbList.slice(0, Math.max(0, Math.min(vm.rbN, 100))).map((v) => v | 0), [...sp[n].rect], vm.stacks.indexOf(vm.cur));
    for (const st of [...vm.stacks, ...vm.layers]) out.push([st.count, st.cursor, st.sdepth, Array.from(st.data.slice(st.cursor, Math.max(st.cursor, st.count)), (v) => v | 0)]);
    out.push([...vm.lastScript].map((v, i) => [i, v]).filter((q) => q[1] !== -1));
    out.push(vm.fudgers.map((f) => Buffer.from(f.toBytes()).toString('hex')));
    return out;
  };

  for (const [i, op] of j.ops.entries()) {
    if (i >= j.sums.length) break;
    let ret;
    try { ret = act(op); } catch (e) { return { at: i, stops: String(e.stack).slice(0, 400) }; }
    const all = [ret ?? null, log.splice(0), rng.s, state('me'), state('other')];
    if (createHash('md5').update(JSON.stringify(all)).digest('hex') !== j.sums[i]) return { at: i, all };
  }
  return { at: j.sums.length };
}
