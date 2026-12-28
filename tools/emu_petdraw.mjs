// The JS side of tools/emu_petdraw.py: Brain.handleBlinking, handleCaseZSort and snagHangDraw on a made-up pet
import { Brain } from '../faithful/petbrain.js';
import { MsvcRand } from '../faithful/petmath.js';

const FIELDS = ['f3E34', 'f3E3C', 'f4928', 'f4930', 'f3DEC', 'f3DF0', 'f3DF4', 'f3DF8', 'f3DFC', 'f3E00', 'f3E04', 'f3B90'];
const BYTES = ['f3E38', 'f3E39', 'f4924', 'f3E10'];
const BALL = { 106: 0, 107: 1, 108: 2, 109: 3, 103: 1 };
const centre = (r) => [Math.trunc((r[0] + r[2]) / 2), Math.trunc((r[1] + r[3]) / 2)];
const moved = (r, x, y) => { const [cx, cy] = centre(r); return [r[0] + x - cx, r[1] + y - cy, r[2] + x - cx, r[3] + y - cy]; };

export function petdraw({ cases }) {
  return cases.map((c) => {
    const b = Object.create(Brain.prototype), rng = new MsvcRand(c.seed);
    let log = [], now = null;
    const kase = { s: { id: 'case', rect: [...c.case] }, fixRects: (k) => log.push(['fixrects', Number(k)]), setVelocity: (x, y) => log.push(['velocity', x, y]),
      getDrawPoint: () => centre(kase.s.rect), setDrawPoint: (x, y) => { kase.s.rect = moved(kase.s.rect, x, y); } };
    const sp = { id: 'me', rect: [...c.rect], flag: false, vars: {} }, lids = [...c.lids];
    for (const k of [...FIELDS, ...BYTES]) b[k] = c.f[k] ?? 0;
    const base = new Array(128).fill(c.size);
    Object.assign(b, { rng, sprite: sp, f3B80: null, f3B8C: null, f3B7C: 0, f3E20: 0, cursorSprite: 'mouse', shl: { b2B: c.saver, f360: 0 },
      pet: { s: sp, run: { case: kase, rng }, xb: { base, fat: new Array(128).fill(0) } },
      vm: { nbs: { lids, ball_scale: 256 }, env: { shl30: c.shl30 } },
      isSpriteBeingHeldByCursor1: () => !!now.held, isShelfHere: () => !!c.here, state: () => now.state, getGrabbing: () => (c.grabbing ? 'x' : null),
      hostAlpo: () => (c.host === 2 ? 'x' : null), getSpriteRotation1: () => now.rot, getIsNewborn: () => !!c.newborn, getIsInfant: () => !!c.infant,
      getPetBiorhythm2: () => c.age, biorhythm: (k) => c.bio[k - 1], areaHorizonAt: () => c.horizon, getAdjValue: () => c.dog, gm: { activeGoalToken: () => ({ goal: c.asleep ? 0x59 : -1, a28: 0 }) },
      playSoundIndex: (...a) => log.push(['sound', ...a]), mapAndPlayPetSound: (k) => log.push(['petsound', k]),
      getIfPawIsInAir: (m) => !!now.air[Number(m === 16)], mapFromUBall: (u) => u + 100,
      getBallPoint: (_s, n) => [sp.rect[0] + now.balls[BALL[n]][0], sp.rect[1] + now.balls[BALL[n]][1]], spriteRect: (s) => s.rect,
      getSpriteLocation1: () => now.mouse, getDrawPoint: () => centre(sp.rect), setDrawPoint: (x, y) => { sp.rect = moved(sp.rect, x, y); },
      setDrawRect: (r) => { sp.rect = [...r]; } });
    return c.ticks.map((t, i) => {
      now = t;
      log = [];
      sp.rect = sp.rect.map((v, j) => v + t.move[j & 1]);
      sp.flag = false;
      b.shl.f360 = c.frame + i;
      ({ blink: () => b.handleBlinking(), zsort: () => b.handleCaseZSort(), snag: () => b.snagHangDraw() })[c.fn]();
      return [FIELDS.map((k) => b[k]), BYTES.map((k) => Number(b[k])), [...lids], [...sp.rect], [...kase.s.rect], Number(b.f3B8C === kase.s),
        Number(sp.flag), log, rng.s];
    });
  });
}
