#!/usr/bin/env python3
"""A ToySprite3D's ballz body: its Linez, XBallz, script stack, fudgers and drawing, built with the
pets' machinery (mirror: faithful/toyballz.js).  Used by every ToySprite3D (tools/toybeh/_toy_sprite3d.py):
the 3D toys, the digging dirt (tools/digsprites.py Dirt) and the 3D clothes (tools/clothes.py ClotMore:
CLOTHES.lnz / .bhd / .scp, one ball).

ToySprite3D::InitToyLnzAndScp(name, 0x3CBC, dir) 0x005686A0 (vslot 0x31C):
  SetAdjValue(5, 100); "\\PtzFiles\\<dir or name>\\<name>.lnz" / ".scp" (the toy DLL's own
  resources first: res/Toyz/<DLL>/LNZ/<NAME>.lnz for Fish Bone, Driftwood, the Auto-Rolling Ball;
  else Petz 4 Rez: BONE, STIC, TUGS, MILK, CLOTHES, DIRT, GRASS, SAND); new Linez (+0x3CA4),
  Linez::LoadLinezFile(lnz, NULL, seed 0) 0x0044AF10 -> ReallyLoadLinezFile 0x0044B0F0: seed 0 ->
  seed = max(rand(), 1) (1 draw, 0x0044B198); LinezCache::SetupCache 0x0040F820 with it
  (srand(seed + 1), 26 rand(), _parseFile's srand(seed) and the random lines' draws), then
  Randomize 0x0046BA90: srand(timeGetTime() / 17) (tools/petinit.py randomize): the global stream
  is the clock's from here on, as after a pet's LNZ;
ScriptSprite::InitScriptSprite(dir, linez, name, ?, mode 2) 0x004575A0: new XBallz, XBallz::
    InitBallz (the library <NAME>.bhd / .bdt: Petz_4_Rez BHD / BDT), +0x2D5C = 2 (UpdateFudgers'
    mode: PreRotation / PreRoll / PreTilt and sizeDiff14..16, no head / eyes / morphs), +0x2D4C =
    1000 (stack cap), +0x2D50 = 1 main stack, +0x2D54 = 0 layer stacks, +0x2D58 = 1; then
    InitScriptSprite 0x00457710: both BallStates cleared, the 150 ScriptRand draws, the 59
    fudgers' init and ResetParams;
  LoadScripts 0x004584C0 (1 draw; ResetStack(2, 5): ScriptSprite::ResetStack 0x00459310, no
    PetSprite fudger reset (Fudger +0x1828));
  the rotation / roll / tilt fudgers (+0x1E0 / +0x298 / +0x350) lower limit -0x80, then upper 0x80;
  the next BallState's +0x14 / +0x3C = Linez +0x118FC / +0x11900 (the [Default Scales]);
  SetXYZRotation(GetRestingX(1), GetRestingY(1), GetRestingZ(1), 1) (vslot 0x110, ScriptSprite
    0x0045A0E0: each of x / y / z in -0x80..0x80 -> SetFudgerNow on +0x350 (tilt) / +0x1E0
    (rotation) / +0x298 (roll)); the three calls Z first (tools/toybeh/_toy_sprite3d.py);
  BallState::operator= (+0x3084 = +0x31B8), then ScriptSprite::PopScript 0x0045D830.
A ToySprite3D's RunUpdate then runs ScriptSprite::PopScriptOnHoldPoint 0x00459D60 (pop_script_light
with the hold point kept: tools/toybeh/_toy_sprite3d.py), not PopScript: its scripts never run
past the init (only Sprite_Dirt's RunUpdate calls PopScript).

The sprite interface PopScript uses (vslots 0x28 GetDrawRect, MoveFrameRect / MoveFrameRectBall,
0xE4 DoLocationClipping, 0x2C SetDrawRect): ScriptSprite::DoLocationClipping 0x00460F20 with
GetIsChrz false: only the shift into the playpen (g_ShlGlobals+0x2AC..+0x2B8) when the rect is
entirely outside it (tools/petsprite.py location_clipping without the horizon); SetDrawRect is
AlpoSprite's (tools/toybeh/_foley.py set_draw_rect: ClipToPlaypen when GetClipable).
Draw: ToySprite3D::Draw 0x0056A0C0 -> ScriptSprite::Draw 0x0045C730: DisplayBallzFrame(port, the
rect +0x140, the next BallState +0x31B8), unclipped (as a pet: the scene dict's 'pet_draw'); the
render's rand() (fuzz) on the global stream as the pets'.  XSprite +0x138 = 1 (LoadScripts).

PORT: the VM keeps the pets' stack layout (6 main / 5 layer stacks, tools/scriptvm.py) where mode 2
has 1 x 1000 and no layers: DIRT / GRASS / SAND.scp (two sequence2 actions) cannot tell them apart.
XBallz+0x9A1C, which the fudgers read, is the ctor's 6 (0x00429159; tools/petfudge.py).
"""
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
if HERE not in sys.path:
    sys.path.insert(0, HERE)
import scene as S  # noqa: E402
import scriptvm as VM  # noqa: E402
import scp as scpmod  # noqa: E402
import fudger as FG  # noqa: E402
import alignreq as AR  # noqa: E402
import draw_pet as DP  # noqa: E402
import lnz as lnzmod  # noqa: E402
import render_ballz as rb  # noqa: E402
from ballz_pose import XBallz  # noqa: E402
from petfudge import PetFudge  # noqa: E402
from petsprite import move_frame_rect, move_frame_rect_ball, get_ball_point, states_differ, StagePort  # noqa: E402
from render_ballz import line_statics  # noqa: E402

REZ_MOD = 'Petz_4_Rez'
REZ = os.path.join(S.ROOT, 'res', REZ_MOD)
ROT_LIMIT = 0x80
_TABLES = {}                    # the circle tables (process statics, filled once: own stream)


def kit_dir(prefix, toy_dir=None):
    """Where \\PtzFiles\\<name>\\<name>.lnz resolves: the toy DLL's own resources (toy_dir, its
    res/Toyz/<DLL>) when they hold LNZ/<NAME>.lnz, else Petz 4 Rez."""
    if toy_dir and os.path.exists(os.path.join(toy_dir, 'LNZ', prefix + '.lnz')):
        return toy_dir
    return REZ


class ToyDrawer(DP.PetDrawer):
    """draw_pet.PetDrawer on a toy's own ballz library (<NAME>.bhd), the LNZ parsed with `seed`."""

    def __init__(self, prefix, resdir=REZ, seed=1):
        lnz_path = os.path.join(resdir, 'LNZ', prefix + '.lnz')
        cache = lnzmod.load_cache(lnz_path, seed, None)    # LinezCache::SetupCache(seed)
        self.library = (os.path.basename(resdir), prefix)
        self.xb = XBallz(resdir, prefix, lnz_path, seed, None, cache=cache)
        self.breed = None
        self.L = self.xb.L
        self.pal = rb.load_game_palette()
        self.itable = rb.build_itable(self.pal)
        self.translate = rb.build_translate_table(self.pal, self.itable)
        if 'tables' not in _TABLES:
            _TABLES['tables'] = rb.CircleTables(rb.MsvcRand(1))   # PORT: as PetDrawer's (seed 1)
        self.tables = _TABLES['tables']
        self.rng = None
        self.dstate = rb.BallzDrawState(512)
        sc = self._static_scene()
        sc['texture_dirs'] = [resdir] + ([REZ] if resdir != REZ else [])
        self.scene = rb.load_scene(sc, self.pal, self.itable)


class ToyScriptSprite(VM.ScriptSprite):
    """ScriptSprite without PetSprite::ResetStack's fudger reset (vslot 0x84 = 0x00459310)."""

    def reset_stack(self, kind, keep):
        n = len(self.events)
        super().reset_stack(kind, keep)
        if len(self.events) > n and list(self.events[n]) == ['fudger.reset', 0x1828]:   # (a list: ScriptSprite.ev)
            del self.events[n]

    def handle_callbacks(self, code, arg):
        """ScriptSprite::HandleCallbacks 0x0045C750 (vslot 0x11C): 0 a chance of arg %, 1 a coin."""
        if code not in (0, 1):
            return 0
        r = self.rng.rand() >> 2
        return r & 1 if code else int(r % 100 < arg)


class ToyFudge(PetFudge):
    """The ScriptSprite's 59 fudgers on a toy (InitScriptSprite's, no PetSprite calls), UpdateFudgers
    in mode 2."""

    def __init__(self, body):
        object.__setattr__(self, 'pet', body)
        vm = body.vm
        object.__setattr__(self, 'vm', vm)
        L = body.xb.L
        F = FG.make_fudgers('script')
        vm.fudgers = F
        vm.f3230 = 0
        vm.swing_flag_roll = 0             # ScriptSprite ctor 0x004566F0: [0x2D38..0x2D3A] = 0,
        vm.swing_flag_tilt = 0
        vm.swing_auto_len = 0
        vm.swing_len = 0x93                # [0x2D3C] = 0x93, [0x2D40] = 0.2
        vm.swing_damp = 0.2
        AR.ensure_fields(vm, AR.HEFT_SCRIPT)   # [0x3038] = 6 (the ctor)
        self.fudgers = F
        self.rng = vm.rng
        self.mode_2d5c = 2                 # InitScriptSprite mode 2
        self.xballz_9a1c = 6               # XBallz ctor 0x00429159
        self.log = []
        self.breed_eyes = None
        self.neck = L.keyBalls.get('neck', -1)
        self.belly = L.keyBalls.get('belly', -1)
        vm.fudge = self

    def update(self):
        """ScriptSprite::UpdateFudgers 0x00460A60, mode 2."""
        L = self.pet.xb.L
        fields = {'mode': 2, 'linez_118fc': L.defaultScales[0], 'linez_11900': L.defaultScales[1]}
        FG.update_fudgers(fields, self.fudgers, self.vm.nbs)


class ToyBallz:
    """The ballz body of a ToySprite3D scene dict `t` in `run` (see the module docstring); built by
    init (the LNZ seed is drawn there)."""

    def __init__(self, run, t, prefix, toy_dir=None):
        self.run = run
        self.s = t
        self.prefix = prefix.upper()
        self.resdir = kit_dir(self.prefix, toy_dir)
        self.drawer = self.xb = self.vm = None
        self.events = []

    def _build(self, seed):
        run = self.run
        d = self.drawer = ToyDrawer(self.prefix, self.resdir, seed)
        d.rng = run.rng                              # the render's rand(): the global stream
        d.dstate.lines = line_statics(run.statics)
        d.tables = run.statics.get('circles', d.tables)
        xb = self.xb = d.xb
        env = VM.Env(run.rng)
        env.screen = lambda: self.run.playpen
        self.vm = ToyScriptSprite(VM.FrameData(xb), env)

    def init(self, resting):
        """InitToyLnzAndScp from LoadLinezFile on (the caller sets adj 5).  resting: () -> (x, y, z)
        the GetResting* calls (their draws, Z first)."""
        import petinit
        run = self.run
        seed = max(run.rand(), 1)                    # ReallyLoadLinezFile 0x0044B198 (seed 0)
        self._build(seed)                            # LinezCache::SetupCache(seed)
        petinit.randomize(run)                       # SetupCache -> Randomize 0x0046BA90
        vm, xb = self.vm, self.xb
        vm.init_script_sprite()                      # 150 draws
        ToyFudge(self)
        path = os.path.join(self.resdir, 'SCP', self.prefix + '.scp')
        vm.load_scripts(scpmod.ScpFile(open(path, 'rb').read(), os.path.basename(path)))   # 1 draw
        F = vm.fudgers
        for i in (FG.F_TILT, FG.F_ROTATION, FG.F_ROLL):
            F[i].set_lower_lim(-ROT_LIMIT)
        for i in (FG.F_TILT, FG.F_ROTATION, FG.F_ROLL):
            F[i].set_upper_lim(ROT_LIMIT)
        vm.nbs['pet_scale'], vm.nbs['ball_scale'] = xb.L.defaultScales[0], xb.L.defaultScales[1]
        x, y, z = resting()
        self.set_xyz_rotation(x, y, z)
        vm.cbs = VM._copy_bs(vm.nbs)                 # BallState::operator=
        vm.sprite = self
        self.hosted = False                          # InitToyResources comes before AddAlpo: nothing clips it
        self.pop_script()
        self.hosted = True
        return x, y, z

    def set_xyz_rotation(self, x, y, z, now=True):
        """ScriptSprite::SetXYZRotation(x, y, z, now) 0x0045A0E0 (vslot 0x110; fudger.FudgerSprite's)."""
        self.vm.fudge.set_xyz_rotation(x, y, z, now)

    def aim(self, i, v):
        """Fudger::SetAimTarget 0x00444020 on fudger i (39 +0x1DE8 PreRotation, 40 +0x1EA0 PreRoll,
        41 +0x1F58 PreTilt; F_ROLL +0x298, F_TILT +0x350)."""
        self.vm.fudgers[i].set_aim_target(v)

    def drift(self, i, v):
        """Fudger::SetDriftTarget on fudger i."""
        self.vm.fudgers[i].set_drift_target(v)

    def clear_aim_offs(self):
        """Bytes +0x214 / +0x2CC / +0x384 = 0: the rotation / roll / tilt fudgers' +0x34 (aim_off)."""
        for i in (FG.F_ROTATION, FG.F_ROLL, FG.F_TILT):
            self.vm.fudgers[i].aim_off = 0

    # -- the stack ---------------------------------------------------------------------------
    def pop_script(self):
        """ScriptSprite::PopScript 0x0045D830; the VM's events are logged on the run."""
        r = self.vm.pop_script()
        self.forward_events()
        return r

    def pop_script_light(self):
        """ScriptSprite::PopScriptLight 0x0045D730: r = GetDrawRect (vslot 0x28); +0x3364 (the
        XTSmartPtr +0x3358: the cursor while it holds the toy) -> UpdateSwing (vslot 0x128);
        UpdateFudgers (vslot 0x124); XBallz::MoveFrameRect(r, next, cur); cur+4 = next+4 (the
        tick); r changed or the 0x39 dwords of cur / next differ -> SetDrawRect(r) (vslot 0x2C);
        +0x2D48 = they differ; cur = next.  The script stack is not touched."""
        vm = self.vm
        r0 = self.get_draw_rect()
        r = list(r0)
        if self.s['vars'].get('s3364') is not None:
            vm.fudge.update_swing(self.s['vars']['s3364'])
        vm.fudge.update()
        move_frame_rect(self.xb, r, vm.nbs, vm.cbs)
        vm.cbs['tick'] = vm.nbs['tick']
        if r != r0 or states_differ(vm.cbs, vm.nbs):
            self.set_draw_rect(r)
        vm.changed = 1 if states_differ(vm.cbs, vm.nbs) else 0
        vm.cbs = VM._copy_bs(vm.nbs)

    def ball_offset(self, ball, rect=None):
        """XBallz::GetBallOffset 0x0042A880 (== GetBallPoint 0x0042A8D0) of a ball on the next
        BallState and `rect` (the draw rect +0x140 by default)."""
        return get_ball_point(self.xb, self.vm.nbs, self.s['rect'] if rect is None else rect, ball)

    def get_num_frames_remaining(self):
        return self.vm.get_num_frames_remaining()   # vslot 0x98, 0x0045B030

    def push_stored_action(self, a):
        self.vm.push_stored_action(a, -1)            # vslot 0xAC (a, -1, 0)
        self.forward_events()

    def reset_stack(self, kind, keep):
        self.vm.reset_stack(kind, keep)              # vslot 0x84, ScriptSprite's
        self.forward_events()

    def set_fudger_now(self, i, v):
        self.vm.fudgers[i].set_fudger_now(v)         # Fudger::SetFudgerNow 0x00443F50

    def forward_events(self):
        for e in self.vm.events:
            self.run.event(self.s, 'toy', *e)
        self.vm.events = []

    # -- the VM's sprite interface -----------------------------------------------------------
    def get_draw_rect(self):
        return list(self.s['rect'])

    def move_frame_rect(self, rect, nbs, cbs):
        move_frame_rect(self.xb, rect, nbs, cbs)

    def move_frame_rect_ball(self, rect, nbs, cbs, ball):
        move_frame_rect_ball(self.xb, rect, nbs, cbs, ball)

    def map_from_uball(self, u):
        return 0                                     # ScriptSprite::MapFromUBall 0x0045D500: xor eax, eax

    def paw_in_air(self, mask):
        return (self.vm.fd.flags(self.vm.nbs['frame']) & mask) != 0

    def map_from_uball(self, u):
        return 0                                     # ScriptSprite::MapFromUBall 0x0045D500

    def footstep_cues(self, cue):
        """CheckForFootstepCues 0x00461280: sounds only (XSprite::GetShouldIDoFootprints false; tools/footstep.py)."""
        import footstep
        footstep.check_for_footstep_cues(self.run, self, cue)

    def location_clipping(self, rect):
        """ScriptSprite::DoLocationClipping 0x00460F20, not Chrz: the playpen shift only, and with an Area
        for a host (0x00460F34)."""
        v = self.s['vars']
        if not self.hosted or v.get('host_pet') is not None or v.get('host_toy') is not None or v.get('in_case'):
            return
        L, T, R, B = self.run.playpen
        if rect[2] < L:
            d = L - rect[2]
            rect[0] += d
            rect[2] += d
        if rect[3] < T:
            d = T - rect[3]
            rect[1] += d
            rect[3] += d
        if rect[0] > R:
            d = R - rect[0]
            rect[0] += d
            rect[2] += d
        if rect[1] > B:
            d = B - rect[1]
            rect[1] += d
            rect[3] += d

    def set_draw_rect(self, rect):
        from toybeh import _foley as F
        F.set_draw_rect(self.run, self.s, rect, self.hosted)      # AlpoSprite::SetDrawRect (vslot 0x2C)

    # -- the draw ----------------------------------------------------------------------------
    def draw(self, port):
        """ScriptSprite::Draw 0x0045C730 into the stage port (top-down bytearray W x H)."""
        import numpy as np
        from scene import W, H, DESKTOP
        p = StagePort(W, H, DESKTOP)
        p.window()[:, :] = np.frombuffer(bytes(port), np.uint8).reshape(H, W)
        r = self.s['rect']
        nbs = self.vm.nbs
        self.drawer.draw_into(p, nbs, (r[0], r[1]), DP.eyes_state(self.vm), nbs['tick'], None)
        port[:] = p.window().tobytes()


def attach(run, t, prefix, toy_dir=None):
    """The scene dict's ballz drawing (PetSprite-like: unclipped, drawn whole).  toy_dir: the toy
    DLL's resources (kit_dir)."""
    body = ToyBallz(run, t, prefix, toy_dir)
    t['ballz'] = body
    t['xs_always'] = True                            # XSprite +0x138 (LoadScripts)
    t['pet_draw'] = body.draw
    return body
