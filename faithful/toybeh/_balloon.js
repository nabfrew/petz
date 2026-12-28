// Sprite_Balloon (exe) and the code the three balloon DLLs share.  State +0x3C74: 1 on the machine, 2 inflating, 3 inflated,
// 4 floating, 5 burst, 6 landed.
import { GrabToy, setHoldPoint } from './_grab.js';
import { Toy } from './_toy.js';
import { playSoundIndex } from './_foley.js';

export class Balloon extends GrabToy {
  static GRAB_CURS = 5;                   // +0x366C: Sprite_Balloon ctor 0x00570BC4
  static ADJ6 = 2;
  static HOLD_MAGIC = [0x80, 0xac];         // Sprite_Balloon::GetHoldMagic 0x00570D10

  // Sprite_Balloon ctor 0x00570AF0
  constructor(run, t) {
    super(run, t);
    const v = t.vars;
    for (const k of ['f365C', 'f365D', 'f365E', 'f3660', 'f366A', 'f3667']) v[k] = false;
    v.f366C = 5;
    v.s3C74 = 1;                            // the state
    v.s3C78 = null;                         // the machine: its prop id
  }

  // InitToyExtraCode 0x10001220 (3 rand() when first)
  initExtra(run, t, first) {
    if (!first) return;
    this.setAdj(t, 2, 0x3c);
    this.setAdj(t, 6, this.constructor.ADJ6);
    this.setAdj(t, 7, 8);
    this.setAdj(t, 0x15, ((run.rand() >> 2) % 3) + 3);
    this.setAdj(t, 8, 100);
    this.setAdj(t, 9, ((run.rand() >> 2) % 11) + 40);
    this.setAdj(t, 10, ((run.rand() >> 2) % 5) + 28);
  }

  // PlayFoleySound 0x100012D0, then Sprite_Balloon::PlayFoleySound 0x00571030
  foley(run, t, kind, flavor) {
    if (kind === 0) playSoundIndex(run, t, ((run.rand() >> 2) % 3) + 3, false, 100, 0, 0);
    else if (kind === 0x16) playSoundIndex(run, t, (run.rand() >> 2) % 3, false, 100, 0, 0);
    else if (kind === 0x17) playSoundIndex(run, t, 6, false, 100, 0, 0);
    else if (kind !== 4) Toy.prototype.foley.call(this, run, t, kind, flavor);
  }

  // SetUsed 0x10001390
  setUsed(run, t, who = null) {
    Toy.prototype.setUsed.call(this, run, t, who);
    playSoundIndex(run, t, ((run.rand() >> 2) % 3) + 3, false, 100, 0, 0);
  }

  // Sprite_Balloon::RunUpdate 0x00570E80
  update(run, t) {
    Toy.prototype.update.call(this, run, t);
    const p = t.player;
    if (!p || !p.empty()) return;
    const v = t.vars, st = v.s3C74;
    if (st === 2) { v.s3C74 = 3; v.f3667 = true; }
    else if (st === 4) {
      const r = t.rect;
      if (r[3] < run.toyServices(this).horizon(r[0], r[2])) p.pushGroup('FloatA');
      else { p.pushGroup('DroppedA'); p.pushGroup('RestingA'); v.s3C74 = 6; }
    } else if (st === 5) this.setShouldIBeDeleted(run, t);
  }

  // Sprite_Balloon::RunClicksGrabbed 0x005710F0
  runClicksGrabbed(run, t, group) {
    const v = t.vars;
    if (v.s3C74 === 3 && v.s3C78 != null) {
      v.physical = true;
      const m = v.s3C78;
      run.beh[m].balloonReleased(run, run.props[m], t, 3);
      v.s3C78 = null;
      super.runClicksGrabbed(run, t, 'GrabbedB');
      return;
    }
    super.runClicksGrabbed(run, t, group);
  }

  // Sprite_Balloon::RunClicksDropped 0x00570FB0
  runClicksDropped(run, t, dropped, resting) {
    const r = t.rect;
    if (!(r[3] < run.toyServices(this).horizon(r[0], r[2]))) { super.runClicksDropped(run, t, dropped, resting); return; }
    t.player.reset(false);
    t.player.pushGroup('FloatA');
    t.vars.s3C74 = 4;
  }

  // -- BalloonInterface (+0x3C70)
  // DoInflate 0x00571050
  doInflate(run, t) {
    const v = t.vars, st = v.s3C74;
    if (st === 1) {
      t.player.pushGroup('InflateA');
      v.s3C74 = 2;
      this.foley(run, t, 0x16, -1);
    } else if (st === 3) {
      v.s3C74 = 5;
      const m = v.s3C78;
      run.beh[m].balloonReleased(run, run.props[m], t, 2);
      t.player.pushGroup('BurstA');
      this.foley(run, t, 0x17, -1);
      run.event(t, 'petEvent', 9);
    }
  }

  // AttachToMachineAt(pt, machine) 0x00571150
  attachToMachineAt(run, t, x, y, machine) {
    const v = t.vars;
    v.s3C78 = machine;
    (t.dlinks ??= []).push(() => this.unlink(run, t));
    v.s3C74 = 1;
    v.physical = false;
    t.player.reset(false);
    t.player.pushGroup('RestingB');
    setHoldPoint(run, this, t, x, y);
  }

  // MachineDetached 0x005711B0
  // ~Sprite_Balloon 0x00570C77: a machine still linked (the balloon burst on it) -> its slot 0 (this, 4): the
  // pump's wait for the next balloon starts again
  unlink(run, t) {
    const m = t.vars.s3C78;
    if (m != null && run.beh[m]) run.beh[m].balloonReleased(run, run.props[m], t, 4);
  }

  machineDetached(run, t) { t.vars.s3C78 = null; t.vars.physical = true; }
}
