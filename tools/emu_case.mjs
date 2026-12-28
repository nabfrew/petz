// The JS side of tools/emu_case.py: faithful/petcase.js Door and Case on made-up fields, checkForPetToComeOut on made-up
// entries, pets and slots.  -> per case [calls with the rand() count, {fields}, rand state]
import { Door, Case, CaseMixin, checkForPetToComeOut, loadPetz, setUserStop } from '../faithful/petcase.js';
import { MsvcRand } from '../faithful/petmath.js';
import { setNumAdoptedPetz } from '../faithful/petmodule.js';

export const numAdopted = ({ cases }) => cases.map((c) => {
  const reg = {}, ob = { adopted: c.map(([dependent, pregnancy]) => ({ brain: null, petzinfo: { dependent, pregnancy } })), ssv: { f14: 99 },
    reg: { set: (k, v) => { reg[k] = v; } } };
  setNumAdoptedPetz(ob);
  return [ob.ssv.f14, reg['SSV Num Adopted']];
});

const num = (v) => (typeof v === 'boolean' ? Number(v) : v);
const zero = () => [0, 0, 0, 0];

export function petcase({ cases, tables, PLAY }) {
  return cases.map((c) => {
    const log = [], rng = new MsvcRand(c.seed), real = rng.rand.bind(rng);
    let draws = 0;
    rng.rand = () => { draws++; return real(); };
    const add = (...a) => { log.push([...a.map(num), draws]); };
    const shl = { f49C: 0, f2B: c.f2B ?? 0, fF: c.fF ?? 0, f348: [...(c.f348 ?? [0, 0])] };
    for (const k of ['f386', 'f274', 'f360', 'f364', 'f368', 'f4D8', 'f4DC', 'f278', 'f1C']) shl[k] = c[k] ?? 0;
    const run = { rng, shl, playpen: PLAY, vars: {}, cursor: c.cursor, button: c.button, buttonPrev: c.buttonPrev, area: [], crib: [], session: null,
      tick: c.f360 ?? 5, case: null, brains: [], adpt: null, sound: (s, ...a) => add('sound', s.id, ...a), event: (_s, ...a) => add('event', ...a),
      cursorSpriteState: { xc: { pushTransitionToNeutral: (t) => add('event', 'cursor.pushTransitionToNeutral', t) } } };
    if (c.fn === 'comeOut' || c.fn === 'loadPetz') {
      const k = Object.create(Case.prototype);
      Object.assign(k, { run, pick: c.pick, pickSlots: c.slots.map((x) => (x ? 'p2' : null)) });
      run.case = k;
      const adopted = c.adopted.map((a, i) => ({ ...a, withYoung: !!a.young, f314: 0, module: c.fn === 'comeOut' || a.module ? 'x' : '', i, name: `Pet ${i}`,
        loadinfo: { flags: a.flags ?? 0, path: [...`\\Resource\\B${i}.cat`].map((x) => x.charCodeAt(0)) } }));
      const fudger = () => ({ aimOff: 0, setFudgerNow() {} });
      const pets = c.pets.map((p, i) => ({ petId: p.id, f3E10: p.f3E10, deleted: !!p.deleted, clipOn: 1, f4913: 0, gm: { processing: false },
        leaveHost() {}, moveAlpoToHere: () => add('moveAlpoToHere', `p${i}`, -1),
        pet: { s: { id: `p${i}`, vars: p.deleted ? { delete: 1 } : {} }, vm: { fudge: { fudgers: { 17: fudger(), 18: fudger() } } } } }));
      if (c.f2B) {
        run.session = { transferPet() {}, switchToNewEnvironment: (q) => add('switchToNewEnvironment', q.pet.s.id),
          makeSaverPet(_r, e) {
            add('makePet', e.i);
            if (!c.adopted[e.i].module) return null;
            add('initPetSprite', e.i, 1);
            b.noSave = true;
            return b;
          } };
      }
      const b = { gm: { processing: true }, sprite: {}, pet: { run: {} }, moveAlpoToHere() {}, newState() {}, pushLayeredUAction: (...a) => add('pushLayeredUAction', ...a) };
      // initPetSpriteTail's first write is +0x491B: the InitPetSprite call; +0x4912 its second argument
      Object.defineProperty(b, 'f4912', { set(v) { add('initPetSprite', b.i, v); } });
      const make = (e) => { add('makePet', e.i); b.i = e.i; return e.module && c.adopted[e.i].module ? b : null; };
      if (c.fn === 'loadPetz') {
        run.session = { warnErrMessage: (err, cap, pro, args) => add('warnErr', err, cap, pro, ...args) };
        // (no such DLL: the port asks before DLLNew)
        for (const e of adopted) if (!e.module) Object.defineProperty(e, 'module', { get() { add('makePet', e.i); return ''; } });
        loadPetz(k, shl, adopted, c.id, !!c.wasOut, make, pets, !!c.errors);
      } else {
        checkForPetToComeOut(run, shl, adopted, make, { case: k, pets: pets.filter((_, i) => c.pets[i].here && !c.pets[i].dep), allPets: pets });
      }
      return [log, { f348: shl.f348, f364: shl.f364, f368: shl.f368, pick: k.pick, slots: k.pickSlots.map((s) => (s === b ? 'new' : s)),
        days: adopted.map((a) => a.days_since_out),
        ...(c.f2B ? { pets: pets.map((q) => [q.f3E10, q.clipOn, q.f4913, q.pet.vm.fudge.fudgers[17].aimOff, q.pet.vm.fudge.fudgers[18].aimOff,
          q.gm.processing].map(Number)), new: Number(!!b.noSave) } : {}) }, rng.s];
    }
    const sprite = (n, d) => {
      const t = tables[n];
      const player = { cur: d.cur, empty: () => !d.playing, pushGroup: (g) => add('pushGroup', n, g), reset: (b) => add('reset', n, b),
        jumpCut: (i) => { player.cur = i; add('jumpCut', n, i); } };
      return { strip: { commentIndex: (g) => t.index[g] ?? -1, bounds: (i) => [...t.bounds[i]] },
        s: { id: n, rect: [...d.spr], player, armed: true, frame: 0, vars: { moved: !!d.moved } } };
    };
    const d = Object.create(Door.prototype), k = Object.create(Case.prototype), la = tables.door.index.LockA;
    let q = c.door;
    Object.assign(d, sprite('door', q), { run, case: k, state: q.state, hold: q.hold, locked: q.locked, rect: [...q.rect], lockRect: [...q.lockRect],
      lockCur: la + q.lock, lockLo: la, lockHi: la + 6, updateFilmstripAndRect: () => add('update', 'door') });
    if (q.logged) d.s.vars.s3BA4 = [[0, 0, 1, 1]];
    d.inside = q.inside.map((r) => Object.assign(Object.create(CaseMixin.prototype), { pet: { run, s: { rect: [...r], vars: {} }, update() {} }, host: null, clipRect: zero() }));
    q = c.case;
    Object.assign(k, sprite('case', q), { run, door: d, size: q.size, travel: !!c.travel, hostState: q.hostState, buttons: q.buttons.map((r) => [...r]),
      bstate: [...q.bstate], press: [...q.press], out: [...q.out], icons: [zero(), zero()], toyz: zero(), cols: 3, rows: 3, nslots: 9, slotW: q.slotW,
      slotH: q.slotH, slotRects: Array.from({ length: 9 }, zero), pickSlots: q.slots.map((x) => (x ? {} : null)), pick: -1, shelf: false,
      ledge: q.ledge ? zero() : null, updateFilmstripAndRect: () => add('update', 'case') });
    run.adopted = new Array(c.adopted).fill(0);
    if (c.inArea) run.area.push(k.s);
    if (c.grab) run.vars.sUserGrab = 'p2';
    if (c.stop) setUserStop(run, c.stop === 'case' ? k.s : { id: 'p2' });
    if (c.fn === 'case.runClicks') {
      d.runClicks = () => add('doorRunClicks');
      k.alpoRunClicks = () => add('alpoRunClicks');
    }
    const [n, f] = c.fn.split('.'), o = n === 'door' ? d : k;
    if (f === 'runUpdate') d.runUpdate(run);
    else if (f === 'runClicks') { if (n === 'door') d.runClicks(run); else k.click(run); }
    else if (f === 'fixRects') o.fixRects(!!c.force);
    else if (f === 'setOpen') d.setOpen(c.open, c.hold);
    else if (f === 'setDone') d.setDone();
    else k.areaMoveCode(!!c.travel);
    const out = { door: [d.state, d.hold, d.locked, d.rect, d.lockRect, d.lockCur - la, d.s.rect, d.s.vars.moved].map(num),
      inside: d.inside.map((b) => [b.pet.s.rect, b.clipRect]), shl: [num(shl.f386), shl.f49C] };
    if (n === 'case') {
      out.case = [k.size, k.buttons, k.bstate, k.press, k.out, k.icons, k.toyz, k.slotRects, k.hostState, k.s.rect, num(k.s.vars.moved),
        k.s.vars.s3BB4 ?? zero(), k.ledge ?? zero()];
    }
    return [log, out, rng.s];
  });
}
