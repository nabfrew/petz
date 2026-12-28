// The JS side of tools/emu_world.py: a pet's questions about the sprites of one plain-data room.
import { Brain } from '../faithful/petbrain.js';
import * as SS from '../faithful/spritesearch.js';
import { MsvcRand } from '../faithful/petmath.js';

const camel = (k) => k.replace(/_([a-z0-9])/g, (_, c) => c.toUpperCase());
const nm = (x) => (x === null || x === undefined ? 'none' : typeof x === 'string' ? x : x.id);

function ask({ port, ret, kinds }, c) {
  const rng = new MsvcRand(c.seed), real = rng.rand.bind(rng);
  let draws = 0;
  rng.rand = () => { draws += 1; return real(); };
  const children = (h) => c.order.filter((n) => c.sp[n].host === h);
  const sp = {}, beh = {};
  for (const [n, s] of Object.entries(c.sp)) {
    if (n === 'cursor') { sp[n] = SS.CURSOR; continue; }
    sp[n] = { id: n, rect: [...s.rect], vars: { adj: [...s.adj], f3667: s.grabable, s3BD8: s.speed, s3BE0: 0, held: null, mouseState: s.state,
      rooted: s.rooted, basket: s.basket, s3C74: !!s.closed } };
    if (s.kind === 'toy') { sp[n].toy = n; beh[n] = { nonGrabbableFlying: s.flying }; }
    if (s.kind === 'mouse') Object.assign(sp[n], { mouse: true, state: s.state, mouseObj: { vm: { nbs: { rot: s.rot } } } });
  }
  const [f2F8, f2FC, f300, f304] = c.shl;
  const run = { rng, beh, vars: {}, crib: [], case: null, cursorRect: [...c.sp.cursor.rect], mice: [], shl: { f2F8, f2FC, f300, f304 } };
  const own = (o, k) => Object.fromEntries(Object.entries(k).map(([q, value]) => [q, { value, writable: true, configurable: true, enumerable: true }]));
  for (const [n, s] of Object.entries(c.sp)) {
    if (s.kind !== 'pet') continue;
    const b = Object.create(Brain.prototype);
    const pet = { s: sp[n], run, brain: b, vm: { nbs: { heading: s.heading } }, species: 1 + s.adj[1] };
    Object.defineProperties(b, own(b, { pet, vm: pet.vm, rng, sprite: sp[n], cursorSprite: SS.CURSOR, getIsDependent: () => s.dependent, shl: run.shl, f3CE4: null,
      f4908: [...c.f4908], f3E08: c.f3E08, ev() {}, setUsed() {} }));
    sp[n].pet = pet;
  }
  for (const [n, s] of Object.entries(c.sp)) {
    if (n === 'cursor') continue;
    const v = sp[n].vars, kids = children(n).map((k) => sp[k]);
    v.held = s.held ? sp[s.held] : null;
    if (s.kind === 'pet' || s.kind === 'mouse') v.heldSlot = kids.length ? kids.slice(0, 1) : [null];
    else if (s.eopen !== null) Object.assign(v, { hosted: kids, eopen: s.eopen });
    if (s.kind === 'pet') Object.defineProperties(sp[n].pet.brain, own(null, { f32FC: v.held }));
    if (s.grabbed) run.vars.sUserGrab = sp[n];
  }
  run.area = children('area').map((k) => sp[k]);
  if (sp.case) run.case = { s: sp.case, size: c.case, inArea: () => c.case_in };
  const b = sp.me.pet.brain;
  if (!('userGrabSprite' in Brain.prototype)) b.userGrabSprite = run.vars.sUserGrab ?? null;
  const a = c.args.map((x, i) => (x === 'none' ? null : typeof x === 'string' ? sp[x] : kinds[i] === 'b' ? !!x : x));
  let r;
  if (c.q === 'GetAllToys') r = SS.getAllToys(b, a[0], a[1], [], a[3], a[4]);
  else if (c.q === 'GetOtherPetSprites') { r = SS.getOtherPetSprites(b, [], a[1]); if (Array.isArray(r[1])) [, r] = r; } else {
    r = b[camel(port)](...a.filter((_, i) => kinds[i] !== 'osp' && kinds[i] !== 'chrz'));
  }
  if (ret === 'b') r = r ? 1 : 0;
  else if (ret === 's' || ret === 'osp') r = nm(r);
  else if (ret === 'list') r = r.map(nm);
  else if (ret === 'v') {
    r = [];
    for (const [n, s] of Object.entries(c.sp)) {
      if (n !== 'cursor' && (sp[n].vars.s3BD8 !== s.speed || sp[n].vars.s3BE0 !== 0)) r.push(n, sp[n].vars.s3BD8, sp[n].vars.s3BE0);
    }
  } else if (Array.isArray(r)) r = [...r];
  return [r, draws];
}

export function worldQuery(job) {
  return job.cases.map((c) => {
    try { return ask(job, c); } catch (ex) { return String(ex.stack).split('\n').slice(0, 2).join(' '); }
  });
}
