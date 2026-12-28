// ToySprite: what the exe does for a toy placed in a playscene.  Per-toy code: toybeh/<Name_With_Underscores>.js exporting
// `class T extends Toy`.
import { doDefaultPhysics, do2DPhysics, area2d, initVars, SceneServices } from '../toyphys.js';
import { playFoleySound, playSurfaceContactSound, setDrawRect } from './_foley.js';
import * as X87 from '../x87.js';

export const E_TYPE_TOY = 6;

export class Toy {
  constructor(run, t) { this.run = run; this.t = t; }

  static HOLD_MAGIC = [128, 90];             // GetHoldMagic (vslot 0x208) AlpoSprite 0x00520A00
  static GRAB_CURS = 4;                      // +0x366C: AlpoSprite ctor 0x00520308 (the 5s)

  // GetGrabCurs (vslot 0x180) 0x00520710: +0x366C
  getGrabCurs(t) { return t.vars.grab_curs ?? this.constructor.GRAB_CURS; }

  // -- creation
  initResources(run, t) {}                   // vslot 0x2E4 0x00567C10 (strips loaded by makeToy)
  initExtra(run, t, first) {}                // vslot 0x2E8 0x00567AC0: empty
  initHostStuff(run, t) {}                   // vslot 0x2EC 0x00567AD0: empty

  // AddInHostExtraCode (vslot 0x200) ToySprite 0x005680E0: AlpoSprite's 0x00522070 (just let go
  // into the case: PushEventToAllPetz(1, this, +0x3C50, 0)), then UpdateFilmstripAndRect unless
  // the host's EOpen is 3 (every Area is).
  addInHostExtra(run, t, hostOpen) {
    const who = t.vars.f3C50 ?? null;
    if (who !== null && t.vars.add_host === 'case') run.event(t, 'petEventFrom', 1, who);
    if (!t.player || t.vars.f3666 === false) return;
    if (this.getAdj(t, 4) === -1 && this.getAdj(t, 5) === -1 && hostOpen !== 3) run.updateFilmstripAndRect(t);
  }

  // RemInHostExtraCode (vslot 0x204) ToySprite 0x00568140: AlpoSprite's 0x005220B0 (grabbed out of
  // the case: PushEventToAllPetz(0, this, +0x3C40, 0)), then Reset(false), PushGroup(grabbed ??
  // "GrabbedA") when GetGrabbing is set and is the cursor (then RunUpdateGrabbed, vslot 0x1A4) or
  // +0x3320 is set (a pet holds it at a ball), else PushGroup(resting ?? "RestingA").
  remInHostExtra(run, t, grabbed, resting) {
    const g = t.vars.s3C40 ?? null;
    if (g !== null && t.vars.rem_host === 'case') run.event(t, 'petEventFrom', 0, g);
    if (!t.player || t.vars.f3666 === false) return;
    if (this.getAdj(t, 4) !== -1 || this.getAdj(t, 5) !== -1) return;
    t.player.reset(false);
    if (g !== null && (g === 'cursor' || (t.vars.s3320 ?? null) !== null)) {
      t.player.pushGroup(grabbed ?? 'GrabbedA');
      if (g === 'cursor') this.runUpdateGrabbed?.(run, t);
    } else t.player.pushGroup(resting ?? 'RestingA');
  }
  fixRects(run, t, flag) {}                  // vslot 0x1B0 AlpoSprite 0x00520780: empty

  // -- per tick: Host RunUpdate slot -> ToySprite::RunUpdate 0x00567DE0
  update(run, t) {
    this.alpoRunUpdate(run, t);
    run.updateFilmstripAndRect(t);
  }

  // AlpoSprite::RunUpdate 0x005217F0: grabbed by the cursor -> RunUpdateGrabbed (vslot 0x1A4,
  // _grab.js GrabToy); then not grabbed, physical, in an Area -> DoPhysics (a toy a pet holds:
  // grabbed, and its host is the pet: neither).
  alpoRunUpdate(run, t) {
    const v = t.vars;
    if (v.s3C40 === 'cursor') this.runUpdateGrabbed(run, t);
    if ((v.s3C40 ?? null) === null && this.getPhysical(run, t) && run.inArea(t)) this.doPhysics(run, t);
  }

  getPhysical(run, t) { return t.vars.physical ?? true; }          // vslot 0x170: +0x3669, ctor 1
  doPhysics(run, t) {                                                // 0x005235E0 -> area 0xAC
    if (area2d(run)) do2DPhysics(t, run.toyServices(this));
    else this.doDefaultPhysics(run, t, false);
  }
  doDefaultPhysics(run, t, param) { doDefaultPhysics(t, run.toyServices(this), param); }

  foley(run, t, kind, flavor) { playFoleySound(run, t, kind, flavor); }          // vslot 0x2AC 0x00522EC0
  surfaceContactSound(run, t) { playSurfaceContactSound(run, t); }                 // vslot 0x2B0 0x00523500

  // -- what other sprites call on a toy
  // AlpoSprite::SetVelocity 0x00522B70 (vslot 0x29C): speed, heading (atan2; (0, 0) -> 0), remainders 0
  setVelocity(t, x, y) {
    const v = t.vars;
    v.s3BD8 = Math.sqrt(x * x + y * y);
    v.s3BE0 = x === 0 && y === 0 ? 0.0 : X87.atan2(y, x);
    v.s3BE8 = 0.0;
    v.s3BF0 = 0.0;
  }

  // AlpoSprite::SetUsed(who) 0x00522A70 (vslot 0x278): a "UsedA" group -> (stack empty: UsedA,
  // RestingA) + PlayFoleySound(1, -1); else SetGrabbing(NULL, who) 0x00522860 (z = +0x3B74,
  // +0x3C40 = NULL, +0x3C60 = who), speed >= 30.0 (0x0059C4D0) -> PlayFoleySound(1, -1).
  setUsed(run, t, who = null) {
    const p = t.player;
    if (p && t.strip && t.strip.commentIndex('UsedA') >= 0) {
      if (p.empty()) { p.pushGroup('UsedA'); p.pushGroup('RestingA'); }
      this.foley(run, t, 1, -1);
      return;
    }
    const v = t.vars;
    this.setGrabbing(run, t, null, who);       // 0x00522860 (toybeh/_grab.js): out of the user's hand too
    if (!(v.s3BD8 < 30.0)) this.foley(run, t, 1, -1);
  }

  // AlpoSprite::SetShouldIBeDeleted(1) 0x00522760 (vslot 0x6C): to the Crib, +0x1C8 = 1
  setShouldIBeDeleted(run, t) {
    t.vars.delete = true;
    run.event(t, 'delete');
    run.moveToCrib(t);
  }

  // A DLL Draw override: drawItems(run, t) -> [[strip, frame, x, y], ...] (define only where the DLL overrides Draw).

  setAdj(t, i, v) { t.vars.adj[i] = v; }   // SetAdjValue (vslot 0x190) 0x00520740
  getAdj(t, i) { return t.vars.adj[i]; }   // GetAdjValue (vslot 0x18C) 0x00520730
}

// The physics' view of the scene for one toy.
export class ToyServices extends SceneServices {
  constructor(run, beh) {
    super(run.surface, run.rng, run.playpen);
    this.run = run;
    this.beh = beh;
    this.others = run.area;
    this.userGrab = run.vars.sUserGrab ?? null;   // AlpoSprite::s_UserGrab target
    this.ledgeList = run.ledges;             // area vslot 0x50 GetLedgeList
    this.case = (run.case ?? run.session?.case ?? null)?.s ?? null;   // g_Case 0x00643E2C: a toy can lie on it
    this.taskbar = !!run.session?.shl.f385;  // "Want Banner Help": the tips bar's rows off the playpen (banner.js)
    const ch = run.chist;                    // g_ShlGlobals+0x2F8.. (SceneRun.prepareDrawFrame)
    if (ch) {
      this.mouse = [ch[0][0], ch[0][1], ch[1][0], ch[1][1]];     // +0x2F8/+0x2FC/+0x300/+0x304
      this.mouse2 = [ch[2][0], ch[2][1], ch[3][0], ch[3][1]];    // +0x308/+0x30C/+0x310/+0x314
    }
  }
  // GetSpeed (vslot 0x280): a flower's and a bubble's 1.0, the Red Toy Car's 10.0: nothing comes to lie on them
  speed(q) {
    const b = this.run.beh[q.id];
    return b && b.getSpeed ? b.getSpeed(this.run, q) : super.speed(q);
  }
  // A deleted ledge +0x367C still points at (a stool's, put away: ledges.js deleteLedge): PORT,
  // the freed Ledge read as the rect it last had
  ledgeRect(lid) { return [...((this.run.vars.deadLedges ?? {})[lid] ?? [0, 0, 0, 0])]; }
  foley(p, a, b) { this.beh.foley(this.run, p, a, b); }
  // GetDropped (vslot 0x1D8) 0x00520800: not grabbed, grabbed last frame (+0x3C50, _grab.js)
  dropped(p) {
    const v = p.vars;
    return ((v.s3C40 ?? null) === null && (v.f3C50 ?? null) !== null) || !!v.dropped;
  }
  setDrawRect(p, r) { setDrawRect(this.run, p, r); }   // vslot 0x2C 0x005221C0, ClipToPlaypen included
}

// AlpoSprite ctor 0x00520110 fields + InitAlpoSprite's adj[0] = 6.
export function newToyVars() {
  const v = initVars({});
  v.adj[0] = E_TYPE_TOY;
  v.physical = true;
  v.moved = true;                          // +0x3BD0 (ctor 0x005204C2)
  return v;
}
