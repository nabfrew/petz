// Yellow Picture Frame.toy (Pict_Y1): the exe's Sprite_Pict.  Needs preload (the default picture).
import { Toy } from './_toy.js';
import { wallMountDropped } from './_grab.js';
import { initAdj } from './White_Pillow.js';
import { offset, Z_WALL } from './Cuckoo_Clock.js';
import { fixSessionId } from './_toy_host.js';
import { preloadPicture, defaultPicture, drawPictureTo, drawItem, awayItem, loadPhysical, loadPictFile, saveValues } from '../sprite_pict.js';

const ADJ = [[2, 0x15], [6, 4], [7, 12], [8, 100], [9, 80, 11], [10, 28, 5], [26, 15, 11]];

export class T extends Toy {
  static GRAB_CURS = 5;                   // +0x366C: Sprite_Pict ctor 0x0057C2B8
  static ADJ = ADJ;                       // the other frames' DLLs: adj[6] differs (0x10001140)
  // The default picture (sprite_pict.js).
  static async preload(io) { await preloadPicture(io); }

  constructor(run, t) {
    super(run, t);
    Object.assign(t.vars, { physical: false, moved: true, face: [0, 0, 0, 0], canvas: null });
  }

  // InitToyExtraCode 0x10001120 + Sprite_Pict::InitToyExtraCode 0x0057C550: the registry's
  // "Physical" / "PictFile" values (PORT: the session id fixed here).
  initExtra(run, t, first) {
    if (first) initAdj(this, run, t, this.constructor.ADJ);
    fixSessionId(run, t);
    loadPhysical(run.session ?? null, t);
    if (!t.vars.physical) {
      t.player.pushGroup('HangingA');
      t.z = Z_WALL;
      t.flag = true;
    }
    loadPictFile(run.session ?? null, t);
    this.pictureLoaded(run, t);
  }

  // LoadPicture 0x0057C9A0's tail 0x0057CB7D: FixRects(1), CreateScaled
  pictureLoaded(run, t) {
    this.fixRects(run, t, true);
    this.createScaled(t);
  }

  destroy(ob, run, t) { saveValues(ob, t); }      // ~Sprite_Pict 0x0057C340 at shutdown
  freed(ob, run, t) { saveValues(ob, t); }        // and in play

  createScaled(t) {
    const f = t.vars.face;
    t.vars.canvas = drawPictureTo(t.vars.pict ?? defaultPicture(), f[2] - f[0], f[3] - f[1]);
  }

  // Sprite_Pict::FixRects 0x0057C8C0: the picture rect = bounds(frame + 9) moved.
  fixRects(run, t, flag) {
    const v = t.vars;
    if (!(v.moved || flag)) return;
    v.moved = false;
    const st = t.strip, f = t.player.cur, b = st.bounds(f);
    v.face = offset(st.bounds(f + 9), t.rect[0] - b[0], t.rect[1] - b[1]);
  }

  // RunClicksClicked Sprite_Pict 0x0057C620: CommandList::Push({0xC, this}): the picture dialog
  // (PORT: without a session a 'shellRequest' event)
  runClicksClicked(run, t) {
    if (run.session) run.session.pushRequest(0xC, t);
    else run.event(t, 'shellRequest', 0xC);
  }

  // RunClicksDropped Sprite_Pict 0x0057C650: the wall test on the draw rect, bottom + 7
  runClicksDropped(run, t, dropped, resting) {
    const r = [...t.rect];
    r[3] += 7;
    wallMountDropped(run, this, t, r, dropped, resting);
  }

  // RemInHostExtraCode Sprite_Pict 0x0057CBB0: as Sprite_Cloc's
  remInHostExtra(run, t, grabbed, resting) {
    const ph = this.getPhysical(run, t);
    super.remInHostExtra(run, t, ph ? 'GrabbedA' : 'MountedA', ph ? 'RestingA' : 'HangingA');
  }

  // PlayFoleySound 0x100011E0: 5 -> sound (rand()>>2) % 3.
  foley(run, t, kind, flavor) {
    if (kind !== 5) return super.foley(run, t, kind, flavor);
    run.sound(t, (run.rand() >> 2) % 3, 0, 100, 0, 0);
  }

  // DrawAwayFrameTo 0x0057CFF0's picture over the away frame (caseshelf.js drawOps).
  awayOps(t) {
    const [c, i, x, y] = awayItem(t.rect, t.vars.pict ?? null);
    return [['frame', c, i, [x, y]]];
  }

  // Sprite_Pict::Draw 0x0057CEC0: the frame, then the canvas centred on the picture rect.
  drawItems(run, t) {
    const v = t.vars, f = v.face, w = f[2] - f[0], h = f[3] - f[1];
    if (!v.canvas || v.canvas.w !== w || v.canvas.h !== h) this.createScaled(t);
    return [[t.strip, t.frame, t.rect[0], t.rect[1]], drawItem(f, v.canvas)];
  }
}
