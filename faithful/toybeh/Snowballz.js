// Snowballz (Toyz/Snowballz.toy, SnwB_B1): made by the Snow Scene's snow field and handed to the
// cursor.  State +0x3C90: 0 made,
// 1 growing in the hand, 2 thrown, 3 resting, 4 done growing, 5 splat; +0x3C8C: 1 small (A), 0 big (B).
import { isPet, isToy, getAdj, M_ALL, F_AREAS, Match, getHostList, areaHost } from '../spritesearch.js';
import { getDrawPoint, intersects } from '../scenebeh/_engine.js';
import * as G from './_grab.js';
import { Toy } from './_toy.js';
import { GoalToken, EMPTY_SPRITE, registerGoal, extendRegistry } from '../goalmanager.js';
import { horizonAt, playSoundIndex } from './_foley.js';
import * as PP from './_plush_pet.js';
import * as X87 from '../x87.js';

const K_GROW = 20.0, K_STOP = 1.0, K_HIT_COS = 0.707, K_SPLAT = 3.0, K_CLOSING = 256.0;
const ab = (t, a, b) => (t.vars.s3C8C ? a : b);

export class T extends G.GrabToy {
  static GRAB_CURS = 5;                   // +0x366C: the DLL ctor 0x100011E0
  // ctor 0x10001120
  constructor(run, t) {
    super(run, t);
    const v = t.vars;
    v.s3C8C = true;
    for (const k of ['f366A', 'f365C', 'f365D']) v[k] = false;
    v.f366C = 5;
    v.s3C94 = 0;
    PP.initDl(null, t);
  }

  // InitToyResources 0x10001520: +0x1A = "GrowingA", state 0
  initResources(run, t) {
    const i = t.strip.commentIndex('GrowingA');
    t.player.cur = i;
    t.frame = i;
    t.vars.s3C90 = 0;
  }

  // InitToyExtraCode 0x100012D0 (8 rand() when first)
  initExtra(run, t, first) {
    if (first) {
      const r = (n) => (run.rand() >> 2) % n;
      this.setAdj(t, 2, 0x33);
      this.setAdj(t, 6, 0);
      this.setAdj(t, 7, 14);
      this.setAdj(t, 8, r(11) + 20);
      this.setAdj(t, 9, r(11) + 15);
      this.setAdj(t, 11, r(11));
      this.setAdj(t, 0x17, r(6) + 20);
      this.setAdj(t, 0x19, r(11) + 90);
      this.setAdj(t, 0x1a, r(11));
      this.setAdj(t, 0x1b, r(11) + 15);
      this.setAdj(t, 10, r(11) + 40);
    }
    // Goal::Goal(0x4EA0, "snowball_hitBySnowball", 1, 'DEF ') + the DLL ctor's bytes; the index
    t.vars.s3C70 = registerGoal(run, 'DEF ', 0x4EA0, 'snowball_hitBySnowball',
      [0, 0, 1, 0, 1, 0, 0, 1], goalHitBySnowballExecute);
  }

  // PatchDownloadedScripts 0x100023C0 (vslot 0x1F0; never reached)
  patchDownloadedScripts(run, t, b, name, loadFrames) {
    return PP.patchDownloadedScripts({ own: 'Toyz/Snowballz' }, run, t, b, name, loadFrames);
  }

  // PlayFoleySound 0x10001610
  foley(run, t, kind, flavor) {
    if (kind === 0) playSoundIndex(run, t, ((run.rand() >> 2) % 2) + 10, false, 100, 0, 0);
    else if (kind === 1 || kind === 4) {
      this.surfaceContactSound(run, t);
      playSoundIndex(run, t, (run.rand() >> 2) % 2, false, 100, 0, 0);
    } else Toy.prototype.foley.call(this, run, t, kind, flavor);
  }

  // RemInHostExtraCode 0x10002180
  remInHostExtra(run, t, grabbed, resting) {
    super.remInHostExtra(run, t, ab(t, 'GrabbedA', 'GrabbedB'), ab(t, 'RestingA', 'RestingB'));
  }

  // RunClicksGrabbed 0x10001820
  runClicksGrabbed(run, t, group) { super.runClicksGrabbed(run, t, ab(t, 'GrabbedA', 'GrabbedB')); }

  // RunClicksDropped 0x10001840
  runClicksDropped(run, t, dropped, resting) {
    t.vars.s3C90 = 2;
    G.alpoRunClicksDropped(run, this, t);
    t.player.reset(false);
    t.vars.s3C90 = 2;
    t.player.pushGroup(ab(t, 'ThrowA', 'ThrowB'));
  }

  // Host RunClicks 0x100016C0
  click(run, t) {
    G.runClicks(run, this, t);
    const v = t.vars, p = t.player;
    if (v.s3C90 !== 1 || G.getGrabbing(t) === null || !p.empty()) return;
    v.s3C94 += 1;
    const [x, y] = getDrawPoint(t), h = horizonAt(run, x, y);
    if (G.distance(run) > K_GROW && y > h) {
      p.pushGroup('GrowingB');
      p.pushGroup('GrabbedB');
      v.s3C8C = false;
      run.updateFilmstripAndRect(t);
      v.s3C90 = 4;
      return;
    }
    if (y < h || v.s3C94 > 14 || run.percentChance(50)) v.s3C90 = 4;
  }

  // Host RunUpdate 0x10001D80
  update(run, t) {
    const v = t.vars, p = t.player;
    if (v.s3C90 === 0) {
      p.reset(false);
      p.pushGroup('GrowingA');
      playSoundIndex(run, t, ((run.rand() >> 2) % 4) + 6, false, 100, 0, 0);
      v.s3C90 = 1;
    }
    Toy.prototype.update.call(this, run, t);
    if (G.getGrabbing(t) === null) {
      const st = v.s3C90;
      if (st === 2) this.thrown(run, t);
      else if (st === 5 && p.empty()) this.setShouldIBeDeleted(run, t);
    }
    run.updateFilmstripAndRect(t);
  }

  // RunUpdate's state 2 (0x10001E2B..0x1000213B)
  thrown(run, t) {
    const v = t.vars, p = t.player;
    const hit = this.findHit(run, t);
    if (v.s3BA0) {
      p.reset(false);
      p.pushGroup(ab(t, 'DroppedA', 'DroppedB'));
      p.pushGroup(ab(t, 'RestingA', 'RestingB'));
      return;
    }
    const [x, y] = getDrawPoint(t), h = horizonAt(run, x, y);
    if (v.s3BD8 < K_STOP && h > y) {
      v.s3C90 = 3;
      p.reset(false);
      p.pushGroup(ab(t, 'DroppedA', 'DroppedB'));
      p.pushGroup(ab(t, 'RestingA', 'RestingB'));
      return;
    }
    if (hit !== null && v.s3BD8 > K_SPLAT) {
      if (isPet(hit)) { this.splat(run, t); this.hitPet(run, t, hit); return; }
      if (isToy(hit) && getAdj(hit, 8) < 90 && getAdj(hit, 9) < 90) run.beh[hit.id].setUsed(run, hit, t);
      this.splat(run, t);
      return;
    }
    if (p.empty()) {
      if (v.s3BD8 < K_STOP) { v.s3C90 = 3; p.pushGroup(ab(t, 'RestingA', 'RestingB')); }
      else p.pushGroup(ab(t, 'ThrowA', 'ThrowB'));
    }
  }

  splat(run, t) {
    const v = t.vars;
    t.player.reset(false);
    const c = X87.cos(v.s3BE0);
    v.s3BD8 = 0.0;
    v.s3C90 = 5;
    t.player.pushGroup(c < 0.0 ? ab(t, 'SplatLeftA', 'SplatLeftB') : ab(t, 'SplatRightA', 'SplatRightB'));
    playSoundIndex(run, t, ((run.rand() >> 2) % 4) + 2, false, 100, 0, 0);
  }

  // vslot 0x2F0 0x100021C0: AddGoal(GoalToken(+0x3C70, 100, Empty, Empty, -1, -1, -1)) unless
  // +0x3E10, goal processing off or a newborn.  PORT: a pet without a brain logs 'snowballGoal'.
  hitPet(run, t, pet) {
    const br = pet?.pet?.brain ?? null;
    if (br === null) { run.event(t, 'snowballGoal', pet.id, t.vars.s3C70); return; }
    if (br.f3E10 || !br.gm.processing || br.getIsNewborn()) return;
    extendRegistry(br.gm.registry, run);
    br.gm.addGoal(new GoalToken(t.vars.s3C70, 100, EMPTY_SPRITE, EMPTY_SPRITE, -1, -1, -1));
  }

  // 0x100019D0
  findHit(run, t) {
    const lst = [];
    getHostList(areaHost(run), lst, new Match(M_ALL), F_AREAS, run);
    const v = t.vars, r = [...t.rect];
    let c = X87.cos(v.s3BE0);
    if (c < 0.0) c = -c;
    if (c < K_HIT_COS) return null;
    const cs = run.case ? run.case.s : null, [x, y] = getDrawPoint(t);
    for (const sp of lst) {
      const notself = sp !== t;
      const over1 = cs !== null && sp === cs && intersects(r, sp.rect);
      const over2 = isToy(sp) && run.beh[sp.id].getPhysical(run, sp) && getAdj(sp, 0x19) < 70 && getAdj(sp, 8) > 40 && intersects(r, sp.rect);
      const q = sp.rect;
      const over3 = isPet(sp) && q[0] <= x && x < q[2] && q[1] <= y && y < q[3];
      if (notself && (over1 || over2 || over3)) {
        const s = G.speedOf(sp), me = v.s3BD8;
        const a = me * me + s * s, b = X87.cosMul(v.s3BE0 - G.angleOf(sp), s) * me;
        if (a - (b + b) > K_CLOSING) return sp;
      }
    }
    return null;
  }
}

// The DLL goal snowball_hitBySnowball's Execute 0x10002600 (Filter 0x100025F0 returns 0)
export function goalHitBySnowballExecute(b, g) {
  if (g.status === 0) {
    if (g.f3C === 0) {
      if (((b.rng.rand() >> 2) % 100) < 0x4B) b.detachSprites(10, 0x29A);
      g.pt.plan = 0x36;
      g.pt.a28 = 0x1D9;
    } else if (g.f3C === 1) {
      g.f138 = 1;
      g.priority = 0x63;
      g.pt.plan = 0x36;
      g.pt.a28 = 0x1CA;
      g.pt.a2c = 0;
      g.pt.a30 = 0;
    }
    return;
  }
  if (g.status === 3) {
    if (g.f3C >= 1) { g.status = 5; return; }
    g.f3C += 1;
    b.gm.activeGoalToken().status = 0;
    b.gm.updateGoals();
    return;
  }
  if (g.status === 4) g.status = 5;
}
