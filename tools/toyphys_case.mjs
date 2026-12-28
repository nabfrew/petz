// JS side of the DoDefaultPhysics case format of tools/emu_toyphys.py (gen_case / py_run /
// py_run_seq): builds the sprite and Services from a case and runs faithful/toyphys.js.
// Used by tools/emu_js.mjs (emu_tests.py `toyphys`) and tests/toyphys.test.mjs.
import { doDefaultPhysics, do2DPhysics, Services } from '../faithful/toyphys.js';
import { MsvcRand } from '../faithful/petmath.js';

const DOUBLES = ['s3BD8', 's3BE0', 's3BE8', 's3BF0', 's3BF8', 's3C00'];
const BYTES = ['s3C1C', 's3BA0', 's3BA1', 's3BA2', 's3663', 's3664'];

class CaseServices extends Services {
  constructor(c, me, others) {
    super(new MsvcRand(c.seed), c.playpen);
    this.c = c;
    this.taskbar = c.taskbar;
    this.mouse = [...c.mouse];
    this.mouse2 = [...c.mouse2];
    this.gravity = c.gravity;
    this.ledgeList = c.ledges.map(([id, r]) => [id, [...r]]);
    this.others = [me, ...others];
    this.case = c.case === 'self' ? me : (c.case === 'other' && others.length ? others[0] : null);
    this.userGrab = c.user_grab !== null && c.user_grab < others.length ? others[c.user_grab] : null;
    this.cursor = c.cursor !== null && c.cursor < others.length ? others[c.cursor] : null;
    this.drawRect = null;
  }
  horizon(l, r) { return (this.c.horizon + ((l * 3 + r) & 15)) | 0; }
  bouncey() { return this.c.bouncey; }
  foley(p, a, b) { this.log.push([a, b]); }
  setDrawRect(p, r) { this.drawRect = [...r]; p.rect = [...r]; p.vars.s3BB4 = [0, 0, 0, 0]; }
}

function resultOf(me, svc) {
  const v = me.vars;
  const out = { rect: [...me.rect], setDrawRect: svc.drawRect, foley: svc.log, rng: svc.rng.s };
  for (const k of DOUBLES) out[k] = v[k];
  for (const k of ['s3C08', 's3680', 's3BB4']) out[k] = [...v[k]];
  out.s3C18 = v.s3C18;
  for (const k of BYTES) out[k] = !!v[k];
  out.s3C20 = v.s3C20.map((h) => [...h]);
  out.s367C = v.s367C ?? null;
  return out;
}

function setup(c0) {
  const c = structuredClone(c0);
  const me = { rect: [...c.rect], vars: c.vars };
  const others = c.others.map((o) => ({ rect: o.rect, vars: o.vars }));
  return { c, me, svc: new CaseServices(c, me, others) };
}

// One DoDefaultPhysics call (= tools/emu_toyphys.py py_run).
export function runCase(c0) {
  const { c, me, svc } = setup(c0);
  doDefaultPhysics(me, svc, c.param);
  return resultOf(me, svc);
}

// c.ticks consecutive calls on the same sprite and rand stream (= py_run_seq).
export function runSequence(c0) {
  const { c, me, svc } = setup(c0);
  const out = [];
  for (let i = 0; i < c.ticks; i++) {
    svc.drawRect = null;
    svc.log = [];
    doDefaultPhysics(me, svc, i === 0 ? c.param : false);
    me.vars.dropped = false;
    out.push(resultOf(me, svc));
  }
  return out;
}

// One Do2DPhysics call (= tools/emu_toyphys.py py_run_2d).
export function run2DCase(c0) {
  const c = structuredClone(c0);
  const me = { rect: [...c.rect], vars: c.vars };
  const svc = new CaseServices(c, me, []);
  do2DPhysics(me, svc);
  return resultOf(me, svc);
}
