// Circus Cannon (Toyz/Circus Cannon.toy, Sprite_Cnon_C1).
import * as CS from '../caseshelf.js';
import { behOf } from '../caseshelf.js';
import { toyEvent } from '../banner.js';
import { Toy } from './_toy.js';
import { wasClicked, cursorIn, setUserStop, set49C } from './_grab.js';
import { postPhoto } from '../shell.js';
import { ToyHost, initHost, hostName, registry } from './_toy_host.js';
import { cdiv, getDrawPoint, setDrawPoint } from '../scenebeh/_engine.js';


export class T extends Toy {
  constructor(run, t) {
    super(run, t);
    Object.assign(t.vars, { state: 4, timer: 0, physical: false, f3667: false });   // ctor 0x10001120
    t.dropTest = (r, d) => this.getDropTest(r, t, d);              // vslot 0x1A8
    t.moveInside = (r, q, by) => this.moveAlpoInside(r, t, q, by);  // Host +0x14
  }

  // InitToyResources 0x100013B0: +0x1A stays -1, so PushGroup sets the first frame
  initResources(run, t) {
    const fp = t.player;
    fp.cur = -1;
    fp.pushGroup('RestingA');
    t.frame = fp.cur;
  }

  // InitToyExtraCode 0x10001320
  initExtra(run, t, first) {
    if (!first) return;
    this.setAdj(t, 2, 0x3E);
    this.setAdj(t, 6, 1);
    this.setAdj(t, 7, 13);
    this.setAdj(t, 8, 100);
    this.setAdj(t, 9, ((run.rand() >> 2) % 11) + 80);
    this.setAdj(t, 10, ((run.rand() >> 2) % 5) + 80);
  }

  // InitToyHostStuff 0x10001540: InitHost(3, false, 0)
  initHostStuff(run, t) { initHost(run, t, 3, () => {}); }
  loadToyz(run, t) {                     // Host::LoadToyz 0x0053DB60: through its own MoveAlpoInside
    const reg = registry(run);
    if (reg === null) return;
    for (const rec of CS.saved(reg, hostName(t))) this.moveAlpoInside(run, t, CS.loadOne(run, rec), null);
  }
  destroy(ob, run, t) { ToyHost.prototype.saveHosted.call(this, ob, run, t); }   // Host::~Host's SaveToyz(true)
  freed(ob, run, t) { ToyHost.prototype.freed.call(this, ob, run, t); }          // ~Host in play
  freeOwn(run, t) { ToyHost.prototype.freeOwn.call(this, run, t); }

  // -- the Host part
  hosted(t) { return (t.vars.hosted ??= []); }

  // GetDropTest 0x10001AF0
  getDropTest(run, t, d) {
    const b = behOf(run, d);
    if (!b || !b.fodderMayLoad || t.vars.state !== 4) return 0;
    const r = this.locRect(t, 'LoadLoc');
    const [x, y] = getDrawPoint(d);
    if (r[0] <= x && x < r[2] && r[1] <= y && y < r[3] && b.fodderMayLoad(run, d, 1)) return 2;
    return 0;
  }

  // MoveAlpoInside 0x10001C30
  moveAlpoInside(run, t, q, by) {
    behOf(run, q).fodderLoaded(run, q, 1);
    t.vars.state = 1;
    ToyHost.prototype.hostAdd.call(this, run, t, q);
  }

  addAlpoExtra(run, t, q) { if (t.vars.eopen !== 0) postPhoto(run); t.vars.eopen = 0; }   // AddAlpoExtraCode 0x10001DC0
  remAlpoExtra(run, t, q) { if (t.vars.eopen !== 3) postPhoto(run); t.vars.eopen = 3; }   // RemAlpoExtraCode 0x10001E10

  // Launch 0x10001630
  launch(run, t) {
    const q = this.hosted(t)[0];
    ToyHost.prototype.hostRemove.call(this, run, t, q);   // Oberon::MoveAlpoToHost(q, the area, -1)
    run.area.push(q);
    run.addInHost(q);
    run.renumber();
    const r = this.locRect(t, 'LaunchLoc'), v = q.vars;
    v.s3BD8 = (((run.rand() >> 2) % 101) * 0.03 + 3.0) * 30.0;
    v.s3BE0 = (((run.rand() >> 2) & 15) + 200) * Math.PI * (1 / 180.0);
    setDrawPoint(q, cdiv(r[0] + r[2], 2), cdiv(r[1] + r[3], 2));
    const b = behOf(run, q);
    b.doDefaultPhysics(run, q, true);
    run.sound(t, (run.rand() >> 2) & 3, 0, 100, 0, 0);
    b.fodderFired(run, q);
  }

  // Host RunUpdate 0x10001560
  update(run, t) {
    if (t.vars.eopen === 3) {                     // Host::RunUpdate 0x0053D1B0: the children
      for (const q of [...this.hosted(t)].reverse()) { const b = behOf(run, q); if (b) b.update(run, q); }
    }
    this.alpoRunUpdate(run, t);
    const v = t.vars, fp = t.player, e = fp.empty();
    if (v.state === 5) {
      v.timer -= 1;
      if (v.timer <= 0) { v.state = 4; fp.pushGroup('RestingA'); }
    }
    if (v.state === 2 && e) {
      v.state = 3;
      this.launch(run, t);
      fp.pushGroup('Launch');
    }
    if (v.state === 3 && e) { v.state = 5; v.timer = 28; }
    run.updateFilmstripAndRect(t);
  }

  // Draw 0x10001C80.  PORT: the spark is not clipped to the sprite's dirty rect.
  // 0x100018F0: the first frame of `name`'s bounds, moved by rect.topleft - bounds(the frame shown)
  locRect(t, name) {
    const s = t.strip, r = t.rect, b0 = s.bounds(t.player.cur), b1 = s.bounds(s.commentIndex(name));
    const dx = r[0] - b0[0], dy = r[1] - b0[1];
    return [b1[0] + dx, b1[1] + dy, b1[2] + dx, b1[3] + dy];
  }

  // RunClicks 0x100019A0 (in place of AlpoSprite::RunClicks): state 1 and a click on "FuseLoc" -> Fire
  click(run, t) {
    if (!wasClicked(run, t)) return;
    const v = t.vars;
    if (v.state === 1 && cursorIn(run, this.locRect(t, 'FuseLoc'))) {
      setUserStop(run, t);
      set49C(run);
      t.player.pushGroup('Fire');
      v.state = 2;
    } else toyEvent(run, t, v.state === 1 ? 1 : 0);
  }

  drawItems(run, t) {
    const s = t.strip, r = t.rect;
    const out = [[s, t.frame, r[0], r[1]]];
    if (t.vars.state === 2) {
      const d = t.frame - s.commentIndex('Fire'), spark = s.commentIndex('Spark');
      if (d < s.commentCount(spark)) {
        const f = d + spark, b0 = s.bounds(t.frame), b1 = s.bounds(f);
        out.push([s, f, b1[0] + r[0] - b0[0], b1[1] + r[1] - b0[1]]);
      }
    }
    return out;
  }
}
T.EOPEN = 3;
