// The footsteps: a sound per step and the footprints on soft ground (Sprite_Foot).
import { loadFilmstrip } from './filmstrip.js';
import { moveAlpoToHere } from './hold.js';
import { getBallPoint } from './petsprite.js';
import { getDrawPoint, setDrawPoint } from './scenebeh/_engine.js';
import { surfaceAt, SURFACE_TABLE } from './toybeh/_foley.js';

const FOOT_TYPES = { 1: 'D1', 2: 'G1', 5: 'C1', 11: 'S1', 12: 'W1' };   // 0x00529378 / 0x00529360
const USER_FOOT_TYPES = { 1: 'C1', 2: 'D1', 3: 'S1', 4: 'W1' };         // Editor!0x10023D2C
const PAWS = [[0x13, 6], [0x14, 7], [0x15, 8], [0x16, 9]];              // cue (or cue + 4), UBall
const E_TYPE = 4, SID0 = 4000, Z = -40000;

// The Foot_<type>.flm strips, loaded ahead (SceneRun.create): run.footStrips.
export async function loadFootStrips(io) {
  const out = {};
  for (const k of Object.values(FOOT_TYPES)) out[k] = await loadFilmstrip(io, 'Petz_4_Rez', `FOOT_${k}`).catch(() => null);
  return out;
}

// Sprite_Foot (ctor 0x005628E0, InitFoot 0x00562A00)
class Foot {
  constructor(run, pt, kind) {
    const n = run.feetMade ?? 0;                     // PORT (ids only)
    run.feetMade = n + 1;
    const st = run.footStrips[kind];
    const s = this.s = run.prep({ id: `foot:${n}`, strip: st, away: null, frame: -1, rect: [0, 0, 0, 0], z: Z, flag: true,
      draw: null, zfix: null, zmode: null, stacked: false });
    delete run.props[s.id];
    s.player.cur = -1;                               // new Filmstrip: +0x1A = -1
    const v = s.vars;
    v.adj = [...Array(21).fill(-1), 50, 0, ...Array(14).fill(-1)];   // the AlpoSprite ctor's
    v.adj[0] = E_TYPE;
    v.name = 'Foot';
    v.sid = SID0;                                    // PORT: GetNewSessionID(4000), no pet's
    s.player.pushGroup('FootA');
    s.frame = s.player.cur;
    s.rect = [...st.bounds(st.commentIndex('FootA'))];
    s.xsDirty = s.xsWhole = true;
    setDrawPoint(s, pt[0], pt[1]);
    run.beh[s.id] = this;
    run.crib.push(s);                                // Oberon::AddAlpo
  }

  // Sprite_Foot::RunUpdate 0x00562B70
  update(run, s) {
    if (s.player.empty()) {
      s.vars.delete = true;                          // SetShouldIBeDeleted(1) 0x00522760: into the Crib
      run.moveToCrib(s);
    }
    run.updateFilmstripAndRect(s);
  }
}

// The current area's PlayFootstep (vslot 0x80): DownloadArea 0x005291F0, Area_Editor 0x1000EE60, Area none
export function playFootstep(run, pt, dog, foot, none) {
  let kind;
  if (run.user && !run.user.footsteps) return;       // the areas inside the exe (exeareas.js)
  if (run.user) {
    const q = run.user.belowAt(pt[0], pt[1]);
    if (q.sounds.length) run.user.play(run, q.sounds[(run.rand() >> 2) % q.sounds.length]);
    kind = USER_FOOT_TYPES[q.foot];
  } else {
    if (!run.surface) return;
    const k = surfaceAt(run, pt[0], pt[1]);
    const n = (run.rand() >> 2) % 10 + 10 * (SURFACE_TABLE[k] + 4 * (foot + 3 * (dog ? 1 : 0)));
    run.sound(null, n, false, 100, 0, 0);            // vslot 0x128 DownloadArea::PlaySoundIndex 0x005299D0
    kind = FOOT_TYPES[k];
  }
  if (foot === 2 || none || kind === undefined) return;
  moveAlpoToHere(run, new Foot(run, pt, kind).s, -1);   // Oberon::MoveAlpoToHost(foot, area, -1)
}

// ScriptSprite::CheckForFootstepCues 0x00461280; cue: the main stack's (+0x3068); sp: the VM's sprite
export function checkForFootstepCues(run, sp, cue, dog = false, prints = false) {
  if (!(cue & 0x0FF80000)) return;
  const r = sp.s.rect;
  for (const [c, ub] of PAWS) {
    if ((cue >>> c) & 1 || (cue >>> (c + 4)) & 1) {
      playFootstep(run, getBallPoint(sp.xb, sp.vm.nbs, r, sp.mapFromUBall(ub)), dog, (cue >>> c) & 1 ? 0 : 1, !prints);
    }
  }
  if ((cue >>> 0x1B) & 1) playFootstep(run, [getDrawPoint(sp.s)[0], r[3]], dog, 2, !prints);
}
