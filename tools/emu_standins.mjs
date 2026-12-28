// The JS side of tools/emu_standins.py: the cases (JSON on stdin) -> [answer, log, rand state] each.
import { readFileSync } from 'node:fs';
import { Brain } from '../faithful/petbrain.js';
import * as SS from '../faithful/spritesearch.js';
import { MsvcRand } from '../faithful/petmath.js';

const adjs = (v2) => { const a = new Array(40).fill(0); a[2] = v2; return a; };

function strong(b, c) {
  const vars = { adj: adjs(c.adj2), f3667: !!c.grab, s3C74: c.out, rooted: !!c.rooted };
  const sp = { id: 't', toy: 'Bone', vars };
  if (c.mouse) { sp.mouse = true; vars.mouseState = c.state; }
  const run = b.pet.run;
  run.beh = { t: { nonGrabbableFlying: !!c.flying } };
  const box = { id: 'box', toy: 'Box', vars: { hosted: [sp], eopen: c.eopen, adj: adjs(0) } };
  if (c.host !== 'none') run.area.push(box);
  if (c.host === 'case') run.case = { s: box, size: c.minimized ? 0 : 1, inArea: () => !!c.here };
  if (c.held) run.area.push({ id: 'p', pet: {}, vars: { held: sp } });
  b.sprite = b.pet.s = { id: 'me', toy: 'x', vars: { adj: adjs(c.me2) } };
  return Number(SS.isSpriteInStrongContainer(b, sp));
}

function run(c) {
  const log = [];
  const say = (...a) => { log.push(a); };
  const rng = new MsvcRand(c.seed);
  const b = { rng, pet: { run: { playpen: c.playpen, area: [], case: null, crib: [], props: {}, sc: { sprites: [] } } } };
  let out = null;
  if (c.fn === 'tired') {
    b.mapTraitToRange = (...a) => { say('trait', ...a); return c.trait; };
    b.bio = [0, 1, 2].map((i) => ({ decrement: (n) => say('down', i, n) }));
    Brain.prototype.petGetsTiredAndHungry.call(b, c.a, c.c);
  } else if (c.fn === 'strong') out = strong(b, c);
  else if (c.fn === 'puthole') {
    b.pet.run.sc.sprites = c.lairs.map((r, i) => ({ id: `l${i}`, class: 'Sprite_Lair' }));
    c.lairs.forEach((r, i) => { b.pet.run.props[`l${i}`] = { rect: r }; });
    b.shl = { f2B: c.ss };
    b.f4AF0 = { place: (x, y) => say('place', x, y) };
    b.areaHorizonAt = (x, y) => { say('horizon', x, y); return c.horizon; };
    out = Number(Brain.prototype.putUtilityAtMouseHole.call(b));
  } else if (c.fn === 'nearhole') {
    b.f3E08 = c.width;
    b.drawPoint = () => c.pt;
    out = Brain.prototype.getPointNearMouseHole.call(b);
  } else if (c.fn === 'miceout') {
    b.miceInArea = () => c.states;
    b.spriteState = (m) => m;
    out = Number(Brain.prototype.areAnyMiceOut.call(b, !!c.flag));
  } else if (c.fn === 'snooty') {
    b.f3DE8 = 0x1234;
    b.eyeTrackSprite1 = (sp) => say('eyetrack', sp);
    b.ev = (what, i, v) => say('aim', i, v);
    b.eyes = (p) => say(`eyes${p}`);
    Brain.prototype.snootyNose.call(b);
  } else if (c.fn === 'child') {
    const guid = (x) => new Uint8Array(16).fill(x);
    const o = { petzinfo: { saved: { ancestry: { guid: guid(c.guid) } }, f5BBA0: c.female } };
    b.sprite = 'me';
    b._other = () => o;
    b._pi = () => o.petzinfo;
    b._parent = (sp, i) => (c.parents[i] === null ? null : { guid: guid(c.parents[i]) });
    out = Number(Brain.prototype.amIYourChild.call(b, 'o'));
  }
  return [out, log, rng.s >>> 0];
}

console.log(JSON.stringify(JSON.parse(readFileSync(0, 'utf8')).map(run)));
