#!/usr/bin/env python3
"""The mice: MouseSprite (CharacterSprite, vtable 0x0059E2C4) and its GlobalMouseStateMachine
(vtable 0x0059EC3C), mirrored by faithful/mice.js.  docs/reverse-engineering/notes/mice.md has the whole reading.

  python tools/mice.py          self-test (non-zero exit on failure)

Who makes them: PetModule::PetModule 0x0056DCE0 sizes g_MouseSprite (0x00643A68, count
0x00643A6C) to 5 entries; PetModule::InitPetModule 0x0056E390, right after Oberon::InitOberon,
news each one (MouseSprite::MouseSprite 0x00547080, 0x3DDC bytes) and calls
MouseSprite::InitMouseSprite 0x00547780 with id ((i * 5 + 0x1E0) * 2) = 960, 970, 980, 990,
1000, then every one's global state machine (+0x3D50) vslot 0x20 NewState(1) (InMouseHole).
Entries 0 / 1 load \\PtzFiles\\Mouse\\mouse1.lnz / mouse2.lnz (two mice, +0x3D64 = 0), the
others cockroach.lnz (+0x3D64 = 1, name "Cockroach" at +0x369A).

InitMouseSprite, in order (the draws marked):
  LoadInfo(id, "Mouse"), InitAlpoSprite(info, EType 0) (adj 0 = 0), Host::InitHost(3, true, 1),
  SetAdjValue(1, 2) (EChrz mouse), (0x24, 100), (8, (rand()>>2)%11 + 40), (9, same),
  (10, (rand()>>2)%11 + 45)  [3 draws];
  new Linez, LoadLinezFile(lnz, NULL, 0) -> ReallyLoadLinezFile 0x0044B0F0: seed 0 ->
  max(rand(), 1) [1 draw], LinezCache::SetupCache srand(seed + 1) .. Randomize 0x0046BA90 =
  srand(timeGetTime() / 17)  [the clock reseed: `reseed`, PORT];
  +0x3D68 = 0; InitScriptSprite("\\PtzFiles\\Mouse\\", linez, "Mouse", 0x3DDC, mode 1) (2 main /
  2 layer stacks, cap 5000; UpdateFudgers mode 1: rotation / roll / tilt and the two scales only)
  [150 ScriptRand draws]; LoadScripts(mouse.scp) [1 draw];
  +0x3D50 = new GlobalMouseStateMachine, InitMouseGlobalState(this) (LoadStateNames(4000, 4));
  +0x3DBC / +0x3DCC = new Sprite_Util, InitUtil(GetNewSessionID(4000)) (no draws);
  SetHeft(3) (vslot 0xD4); InitBrain 0x00548000 [1 draw];
  fudgers: roll (+0x298) / tilt (+0x350) SetDefaultAimRate(5000, 3, 90, 0), limits roll -40..40,
  tilt -50..50, roll SetDefaultAimRate(3000, 3, 90, 0), SetFudgerNow(pet scale +0xED0, Linez
  +0x118FC), SetFudgerNow(ball scale +0xE18, Linez +0x11900), the state machine's
  LoadStateNames(2000, 9), the limits and roll rate again, rotation (+0x1E0) SetAimRate(5000);
  +0x3DA8 = +0x3DA9 = 0, +0x3DAB = percentChance(roach ? 90 : 50) [1 draw], +0x3DAA = +0x3DAC = 0;
  XSoundInit, Oberon::AddAlpo, Oberon::MoveAlpoToHere(this, -1) (into the current area).

The areas (Area vslots): GetHasMice 0x9C (Family Room, Back Yard, Arabia, South Seas Island:
true), GetHasCockroaches 0x98 (Kitchen), GetLairList 0x54 (+0x674: the DLL's Sprite_Lairs,
Family Room 2, Kitchen 3, Back Yard 2, Snow Scene 2; none without Catz, product 1).  Area::
RealExitArea gives every mouse of the area ResetMouse 0x00548920 (vslot 0x46C); Area::RealGoToArea
step 9 Area::MoveMice 0x005286D0: with lairs, every mouse of g_PetSpriteList (MiceMatch) goes into
a random lair (one draw each, Sprite_Lair::MoveAlpoInside 0x0057A240: SetDrawPoint(lair's draw
point), Host::MoveAlpoInside).  A mouse in a lair is run by the lair's RunUpdate
(AlpoSprite::RunUpdate -> Host::RunUpdate) but not drawn (DrawSprites draws the area's children).

The frame: MouseSprite::RunClicks 0x00547CE0 (Host::RunClicks, then the cursor's press on it ->
Dangling); MouseSprite::RunUpdate 0x00547EA0: AlpoSprite::RunUpdate, the z bias / shelf pointer,
the 4 biorhythms' Update, the global state machine's UpdateState, the state machine's
UpdateState, UpdateShiftSprite.  The states (MouseSprite::Dispatch 0x00548220): 1 WaitInHole
0x004C82D0, 2 MightComeOut 0x004C8C50, 3 Locomote 0x004C9260, 4 SniffingInterest 0x004C99B0,
5 LookAround 0x004C9E40, 6 Dangling 0x00548370, 7 PostDangling 0x00548630, 8 PlayDead
0x004C9F40; global (GlobalMouseStateMachine::Dispatch 0x00547010): 1 InMouseHole 0x004C8290,
2 Explore 0x004C9160, 3 Flee 0x004C9010.  Biorhythms (+0x3D54, 4 XBrains, centring): 0 (rate 8,
roach 2; 100 -> 0), 1 fear (rate 10, rand 30..99 -> 0), 2 (rate 10, 0 -> 0), 3 (100 -> 100).

What a mouse holds (the crumb / cheese it carries home, AttachSprite / DetachSprites /
UpdateShiftSprite) is in its own Host's one slot (tools/hold.py, as a pet's); the user's hold is
AlpoSprite::SetGrabbing (tools/toybeh/_grab.py); a dropped mouse falls by the toys' physics
(MouseSprite::DoPhysics 0x00547C80, tools/toyphys.py).  Never called in the original (no caller in
the exe or the DLLs): CheeseJustTakenOut 0x004CB340 (vslot 0x444), the only writer of a mouse's
"come out now" besides WaitInHole.

PORT (docs/reverse-engineering/notes/mice.md): the clock reseed is `reseed` (None: no reseed); the VM keeps the pets'
stack layout; the banner is an event; head tracking is an event too (it only sets the head / eye
fudgers and UpdateFudgers mode 1 never reads those; no draws); the mice draw unclipped as the
pets; Draw is ScriptSprite's.
"""
import math
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
if HERE not in sys.path:
    sys.path.insert(0, HERE)
import scene as S  # noqa: E402
import fdlibm  # noqa: E402  PORT: fdlibm (= V8 Math) instead of the x87 fpatan
import locomote as LO  # noqa: E402
import scriptvm as VM  # noqa: E402
import scp as scpmod  # noqa: E402
import toyphys as TP  # noqa: E402
import fudger as FG  # noqa: E402
import alignreq as AR  # noqa: E402
import draw_pet as DP  # noqa: E402
import lnz as lnzmod  # noqa: E402
import render_ballz as rb  # noqa: E402
import spritesearch as SS  # noqa: E402
from ballz_pose import XBallz  # noqa: E402
from petbrain import StateMachine  # noqa: E402
from petsensors import XBrain  # noqa: E402
from petsprite import move_frame_rect, move_frame_rect_ball, StagePort, PAWS, get_ball_point  # noqa: E402
import banner as BN  # noqa: E402
from render_ballz import line_statics  # noqa: E402
from toyballz import ToyFudge, ToyScriptSprite  # noqa: E402

REZ_MOD = 'Petz_4_Rez'
REZ = os.path.join(S.ROOT, 'res', REZ_MOD)
N_MICE = 5                                           # PetModule::PetModule 0x0056DD7E: 5 entries
# A session case without its own `reseed` gets this one.  The 5 InitMouseSprite (tools/mice.py) end 153
# draws after their last reseed; srand(SAME_STREAM) puts the stream there where it stood before the mice
# (the area hosts' Randomize fixes that point whatever the seed), so the sessions written before the mice
# keep theirs until a mouse in its hole draws (frame 99 in an area with mice).  It is a test seed: too
# large for the original's timeGetTime() / 17.
SAME_STREAM = 1896424856
LNZ = ['MOUSE1', 'MOUSE2', 'COCKROACH', 'COCKROACH', 'COCKROACH']
LIBRARY = 'MOUSE'
# MouseState (+0x3D08 +4)
WAIT_IN_HOLE, MIGHT_COME_OUT, LOCOMOTE, SNIFFING, LOOK_AROUND, DANGLING, POST_DANGLING, PLAY_DEAD = range(1, 9)
# MouseGlobalState (+0x3D50 +4)
GS_IN_HOLE, GS_EXPLORE, GS_FLEE = 1, 2, 3
U32 = 0xFFFFFFFF
TWO_PI = 6.283185307179586                           # [0x00642A98] (= 0x0059BFF8, 0x004C81F0)
SECONDS_TO_DAYS = 1.1574074074074073e-05             # c_SecondsToDays 0x0059BED8
CURSOR = SS.CURSOR
CASE = SS.CASE
_TABLES = {}
# the areas' GetHasMice (vslot 0x9C) / GetHasCockroaches (0x98): extract/scenes/*.json `overrides`
HAS_MICE = {'Family Room', 'Back Yard', 'Arabia', 'South Seas Island'}
HAS_ROACHES = {'Kitchen'}


def cdiv(a, b):
    q = abs(a) // abs(b)
    return q if (a >= 0) == (b > 0) else -q


def cmod(a, b):
    return a - b * cdiv(a, b)


def s32(v):
    v &= U32
    return v - 0x100000000 if v & 0x80000000 else v


def ftol_round(d):
    """The rounding the mice's distance code inlines (FUN_00430D00 / ComputeComfort): ftol (toward
    zero), then +1 when the rest is >= 0.5 (-1 for a negative < -0.5)."""
    if d > 0:
        i = int(d)
        return i + 1 if d - i >= 0.5 else i
    if d < 0:
        i = int(d)
        return i - 1 if i - d >= 0.5 else i
    return 0


def angle_256(dy, dx, base):
    """Normalize(round(atan2(dy, dx) * 256 / 2pi) + base), rounded half away (DoMouseLocomote
    0x004C9646..0x004C9706).  PORT: fdlibm's atan2 for the x87 fpatan (as tools/locomote.py)."""
    return LO.norm_angle(LO.xround(fdlibm.atan2(float(dy), float(dx)) * 256.0 / TWO_PI) + base)


def draw_point(sp):
    r = sp['rect']
    return cdiv(r[0] + r[2], 2), cdiv(r[1] + r[3], 2)


class PointUtil:
    """A Sprite_Util (+0x3DBC / +0x3DCC): an AlpoSprite point the mouse aims at (GetMouseHole's
    hole point).  SetDrawPoint (vslot 0x38) on its empty rect."""

    def __init__(self, ident):
        self.s = {'id': ident, 'rect': [0, 0, 0, 0], 'vars': {'adj': adj_table({0: -1})},
                  'util': True, 'frame': -1}

    def set_draw_point(self, x, y):
        r = self.s['rect']
        cx, cy = draw_point(self.s)
        self.s['rect'] = [r[0] + x - cx, r[1] + y - cy, r[2] + x - cx, r[3] + y - cy]


def adj_table(vals):
    """The AlpoSprite ctor's adj array (-1; adj 21 = 50, adj 22 = 0) with `vals` set."""
    a = [-1] * SS.ADJ_N
    a[21], a[22] = 50, 0
    for k, v in vals.items():
        a[k] = v
    return a


class MouseDrawer(DP.PetDrawer):
    """draw_pet.PetDrawer on the mouse library (MOUSE.bhd in Petz 4 Rez), its LNZ with `seed`."""

    def __init__(self, name, seed):
        lnz_path = os.path.join(REZ, 'LNZ', name + '.lnz')
        cache = lnzmod.load_cache(lnz_path, seed, None)
        self.library = (REZ_MOD, LIBRARY)
        self.xb = XBallz(REZ, LIBRARY, lnz_path, seed, None, cache=cache)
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
        sc['texture_dirs'] = [REZ]
        self.scene = rb.load_scene(sc, self.pal, self.itable)


class MouseFudge(ToyFudge):
    """The 59 fudgers, UpdateFudgers in mode 1 (InitScriptSprite mode 1)."""

    def __init__(self, body):
        super().__init__(body)
        self.mode_2d5c = 1
        self.vm.swing_auto_len, self.vm.swing_len = 1, 0x2F        # MouseSprite ctor 0x0054730A, 0x00547300

    def update(self):
        L = self.pet.xb.L
        fields = {'mode': 1, 'linez_118fc': L.defaultScales[0], 'linez_11900': L.defaultScales[1]}
        FG.update_fudgers(fields, self.fudgers, self.vm.nbs)


# ------------------------------------------------------------------------------------------------
class Mouse:
    """One MouseSprite.  `s` is its sprite dict (rect = +0x140, vars: adj, state ...); the
    spritesearch helpers see it as a b with .pet (itself), .run and .rng."""

    def __init__(self, ses, index):
        self.ses = ses
        self.index = index
        self.run = None
        self.rng = ses.rng
        self.pet = self
        self.roach = index >= 2                      # +0x3D64
        self.sid = (index * 5 + 0x1E0) * 2           # InitMouseSprite's id; FixSessionID: the fifth's, 1000, is the case's
        if hasattr(ses, 'new_session_id'):
            self.sid = ses.new_session_id(self.sid)
        self.s = {'id': 'mouse:%d' % index, 'mouse': True, 'roach': self.roach, 'strip': None,
                  'frame': -1, 'rect': [0, 0, 0, 0], 'z': 0, 'flag': False, 'draw': None,
                  'zfix': None, 'zmode': None, 'stacked': False, 'armed': True, 'player': None,
                  'xs_always': True, 'sid': self.sid, 'state': 0, 'rot': 0,
                  'vars': {'mouse_state': 0, 'adj': adj_table({0: 0})}}
        self.s['mouse_obj'] = self
        self.events = []
        self.f3D68 = 0           # the hole index
        self.f3D6C = 0
        self.f3D70 = 0           # counter
        self.f3D74 = 0
        self.target = None       # +0x3D84 (XTSmartPtr: the curiosity)
        self.grabber = None      # +0x3DA4 (who dangles it)
        self.f3DA8 = self.f3DA9 = self.f3DAA = self.f3DAB = self.f3DAC = 0
        TP.init_vars(self.s)     # the AlpoSprite physics fields (speed 0, state 1)
        v = self.s['vars']
        v['s3310'] = -1          # +0x3310 (ScriptSprite ctor): the ball it holds / is held by
        v['s3320'] = v['s330C'] = v['held'] = None   # +0x3320 holder, +0x330C, +0x32FC held
        self.util_a = PointUtil('mouse:%d:util' % index)     # +0x3DBC
        self.hole = PointUtil('mouse:%d:hole' % index)       # +0x3DCC
        self.sm = StateMachine(self._dispatch, self.clock17)          # +0x3D08
        self.gsm = StateMachine(self._gdispatch, self.clock17)        # +0x3D50
        self.bio = [XBrain(self.clock17) for _ in range(4)]          # +0x3D54
        self.body = None
        self.tracked = None      # +0x3384 (the head-tracked sprite)

    # -- the clock / events -----------------------------------------------------------------
    def clock17(self):
        """timeGetTime() / 17 (PORT: the session's frames * 30 ms, as the pets')."""
        return ((getattr(self.ses, 'uptime', 0) + self.ses.tick * 30) // 17) & U32

    def ev(self, what, *args):
        self.ses.event(self.s, 'mouse', what, *args)

    @property
    def state(self):
        return self.sm.cur

    @property
    def host(self):
        """+0x3B68: None in an Area, else the lair (vars['host_toy']) or the pet carrying it."""
        v = self.s['vars']
        return v.get('host_pet') or v.get('host_toy')

    @property
    def grabbing(self):
        """GetGrabbing (vslot 0x220): +0x3C40."""
        return self.s['vars'].get('s3C40')

    @property
    def held(self):
        """GetControlSprite (vslot 0x100): +0x32FC, what it holds."""
        return self.s['vars'].get('held')

    def set_grabbing(self, grabber):
        """AlpoSprite::SetGrabbing(grabber, 0) 0x00522860 (vslot 0x224)."""
        from toybeh import _grab
        _grab.set_grabbing(self.run, self.s, grabber, None)

    def global_state(self):
        return self.gsm.cur

    # -- InitMouseSprite ---------------------------------------------------------------------
    def init_mouse_sprite(self, reseed):
        rng = self.rng
        adj = self.s['vars']['adj']
        adj[1] = SS.CHRZ_MOUSE                        # SetAdjValue(1, 2)
        adj[0x24] = 100
        adj[8] = (rng.rand() >> 2) % 11 + 0x28
        adj[9] = (rng.rand() >> 2) % 11 + 0x28
        adj[10] = (rng.rand() >> 2) % 11 + 0x2D
        seed = max(rng.rand(), 1)                     # ReallyLoadLinezFile 0x0044B19E
        self.seed = seed
        if reseed is not None:
            rng.srand(reseed)                         # SetupCache's Randomize (PORT: `reseed`)
        if self.roach:
            self.s['name'] = 'Cockroach'              # +0x369A
        d = self.drawer = MouseDrawer(LNZ[self.index], seed)
        d.rng = rng                                   # whiskers / fuzz: the global stream
        d.dstate.lines = line_statics(self.ses.statics)
        d.tables = self.ses.statics.get('circles', d.tables)
        xb = self.xb = d.xb
        env = VM.Env(rng)
        env.screen = lambda: self.ses.playpen
        vm = self.vm = ToyScriptSprite(VM.FrameData(xb), env)
        vm.init_script_sprite()                       # 150 draws
        MouseFudge(self)
        path = os.path.join(REZ, 'SCP', 'MOUSE.scp')
        vm.load_scripts(scpmod.ScpFile(open(path, 'rb').read(), os.path.basename(path)))   # 1 draw
        AR.ensure_fields(vm, AR.HEFT_MOUSE)           # SetHeft(3)
        self.init_brain()                             # 1 draw
        F = vm.fudgers
        F[FG.F_ROLL].set_default_aim_rate(5000, 3, 0x5A, 0)
        F[FG.F_TILT].set_default_aim_rate(5000, 3, 0x5A, 0)
        for _ in range(2):
            F[FG.F_ROLL].set_lower_lim(-0x28)
            F[FG.F_ROLL].set_upper_lim(0x28)
            F[FG.F_TILT].set_lower_lim(-0x32)
            F[FG.F_TILT].set_upper_lim(0x32)
            F[FG.F_ROLL].set_default_aim_rate(3000, 3, 0x5A, 0)
            if _ == 0:
                F[FG.F_PET_SCALE].set_fudger_now(xb.L.defaultScales[0])
                F[FG.F_BALL_SCALE].set_fudger_now(xb.L.defaultScales[1])
        F[FG.F_ROTATION].set_aim_rate(5000)
        self.f3DA8 = self.f3DA9 = 0
        self.f3DAB = 1 if self.percent_chance(0x5A if self.roach else 0x32) else 0
        self.f3DAA = self.f3DAC = 0
        vm.sprite = self
        self.s['pet_draw'] = self.draw
        self.s['sounds'] = []
        run = self.ses.run
        self.run = run
        run.area.append(self.s)                       # Oberon::MoveAlpoToHere(this, -1)
        run.beh[self.s['id']] = self
        run.number_sprites()

    def init_brain(self):
        """MouseSprite::InitBrain 0x00548000."""
        b = self.bio
        b[0].init_brain(2, 0)
        b[0].set_center_val(0)
        b[0].set_centering_rate(2 if self.roach else 8)
        b[0].set_val(100)
        for i in (1, 2):
            b[i].init_brain(2, i)
            b[i].set_center_val(0)
            b[i].set_centering_rate(10)
            b[i].set_val(0)
        b[3].init_brain(2, 3)
        b[3].set_center_val(100)
        b[3].set_centering_rate(10)
        b[3].set_val(100)
        b[1].set_val((self.rng.rand() >> 2) % 0x46 + 0x1E)

    # -- small helpers -----------------------------------------------------------------------
    def percent_chance(self, n):
        """AlpoSprite::percentChance 0x00520D10 (vslot 0x2BC)."""
        return (self.rng.rand() >> 2) % 100 < n

    def map_biorhythm_to_range(self, n, a, b):
        """MapBiorhythmToRange 0x00548880 (vslot 0x4B4): f = v * 0.01 (v the biorhythm); b > a:
        a + ftol(f * (b - a)); else b + ftol((1 - f) * (a - b)) (from a at v 0 to b at v 100 both
        ways; doubles: MSVC's x87 runs at 53 bits)."""
        v = self.bio[n].get_val()
        f = v * 0.01
        if b > a:
            return a + int(f * float(b - a))
        return b + int((1.0 - f) * float(a - b))

    def positive_trait(self, n):
        """PositiveTrait 0x00547510 (vslot 0x4B8): biorhythm n > 49."""
        return self.bio[n].get_val() > 0x31

    def area(self):
        return self.ses.current

    def has_mice(self):
        u = getattr(self.ses.run, 'user', None)
        return self.ses.current.name in HAS_MICE if u is None else u.has_mice()

    def has_roaches(self):
        return self.ses.current.name in HAS_ROACHES

    def lairs(self):
        """g_CurrentArea vslot 0x54 GetLairList (+0x674)."""
        return lair_list(self.ses.run)

    def draw_point(self):
        return draw_point(self.s)

    def set_dirty(self):
        """AlpoSprite::SetDirty(true) 0x00521E90 (vslot 0x4C).  In a lair: the lair's SetDirty(rect, true) and
        SetDirty(own region, true) instead, so mice waiting in the hole keep the lair dirty and the stage
        drawing, and with it SetClean of every sprite, in each frame (seen in the running game)."""
        s = self.s
        lair = s['vars'].get('host_toy')
        if lair is None or self.run is None:
            s['xs_dirty'] = s['xs_whole'] = True
            return
        import hold
        if s.get('xs_whole'):
            hold.set_dirty_rect(self.run, lair, s['rect'], True)
        hold.set_dirty_region(self.run, lair, s, True)

    def set_draw_point(self, x, y):
        """AlpoSprite::SetDrawPoint 0x00522220 (vslot 0x38): ClipToPlaypen with an Area host."""
        s = self.s
        cx, cy = draw_point(s)
        r = s['rect']
        s['rect'] = [r[0] + x - cx, r[1] + y - cy, r[2] + x - cx, r[3] + y - cy]
        s['vars']['moved'] = True
        s['vars']['s3BB4'] = [0, 0, 0, 0]
        self.set_dirty()
        if self.host is None and self.run is not None:
            from toybeh._foley import clip_to_playpen
            clip_to_playpen(self.run, s)

    def loc_of(self, sp):
        """CharacterSprite::GetSpriteLocation1 (vslot 0x31C) on the scene's sprites: NULL -> this
        mouse; the cursor -> the cursor sprite's point; else the draw point."""
        if sp is None:
            return draw_point(self.s)
        if sp == CURSOR:
            return self.run.cursor_point()
        if sp == CASE:
            return draw_point(self.ses.case.s)
        if isinstance(sp, PointUtil):
            return draw_point(sp.s)
        return draw_point(sp)

    def rect_of(self, sp):
        """vslot 0x32C GetSpriteDrawRect1 / a sprite's vslot 0x28."""
        if sp is None or sp == CURSOR:
            return list(self.run.cursor_rect)
        if sp == CASE:
            return list(self.ses.case.s['rect'])
        if isinstance(sp, PointUtil):
            return list(sp.s['rect'])
        return list(sp['rect'])

    def dist(self, a, b):
        dx, dy = a[0] - b[0], a[1] - b[1]
        return ftol_round(math.sqrt(dx * dx + dy * dy))

    def above_horizon(self, sp):
        """CharacterSprite::IsSpriteAboveHorizon1 0x0052F0F0 (vslot 0x368): NULL -> false."""
        if sp is None:
            return False
        x, y = self.loc_of(sp)
        from toybeh._foley import horizon_at
        return horizon_at(self.run, x, y) > y

    def area_hosts(self, match, flags=0):
        """Area_CollectHosts 0x0048B340 (g_CurrentArea, list, match, flags)."""
        out = []
        SS.get_host_list(SS.area_host(self.run), out, match, flags, self.run)
        return out

    def area_pets(self):
        """FUN_0048B060(g_CurrentArea, list, PetzMatch, 0, 0): the area's pets (direct children)."""
        return self.area_hosts(SS.PetzMatch(), 0)

    def adj_of(self, sp, n):
        if n == 0 and sp == CURSOR:
            return 4                                     # InitCursorSprite 0x005334D0
        if sp is None or sp == CURSOR or sp == CASE or isinstance(sp, PointUtil):
            return {21: 50, 22: 0}.get(n, -1)
        return SS.get_adj(sp, n)

    def user_grab(self):
        return self.run.vars.get('sUserGrab') if self.run is not None else None

    @property
    def user_grab_sprite(self):
        """AlpoSprite::s_UserGrab (spritesearch's get_sprite_holding_this)."""
        return self.user_grab()

    def cursor_still(self):
        """g_CursorSprite +0x3CD0: 1 when its 20 wiggle samples are all equal (tools/cursorsprite.py)."""
        import cursorsprite as CU
        return bool(CU.get(self.run).f3CD0)

    # -- the state machines ---------------------------------------------------------------------
    def new_state(self, st):
        """MouseSprite::NewState 0x00548160: BaseNewState; then (st not 6 / 7) with the next
        BallState tilted (+0x31FC) or rolled (+0x3200): "NOTE: Doing extra special tilt/roll
        reset", the swing sprite +0x3364 cleared, and the tilt (+0x350) / roll (+0x298) fudger of
        each that is not 0: SetupAlign(0), AlignOverStepsGo(5)."""
        self.s['state'] = self.s['vars']['mouse_state'] = st
        self.sm.base_new_state(st)
        self.s['state'] = self.s['vars']['mouse_state'] = self.sm.cur
        nbs = self.vm.nbs
        if st in (DANGLING, POST_DANGLING) or (nbs['tilt'] == 0 and nbs['roll'] == 0):
            return
        self.vm.swing = None
        for k, i in (('tilt', FG.F_TILT), ('roll', FG.F_ROLL)):
            if nbs[k] != 0:
                self.vm.fudgers[i].setup_align(0)
                self.vm.fudgers[i].align_over_steps_go(5)

    def global_new_state(self, st):
        """GlobalMouseStateMachine::NewState 0x00546FE0 (vslot 0x20) = BaseNewState."""
        self.gsm.base_new_state(st)

    def _dispatch(self, enter, exit_):
        """MouseSprite::Dispatch 0x00548220."""
        f = {WAIT_IN_HOLE: self.do_wait_in_hole, MIGHT_COME_OUT: self.do_might_come_out,
             LOCOMOTE: self.do_locomote, SNIFFING: self.do_sniffing, LOOK_AROUND: self.do_look_around,
             DANGLING: self.do_dangling, POST_DANGLING: self.do_post_dangling,
             PLAY_DEAD: self.do_play_dead}.get(self.sm.cur)
        if f is not None:
            f(enter, exit_)

    def _gdispatch(self, enter, exit_):
        """GlobalMouseStateMachine::Dispatch 0x00547010."""
        f = {GS_IN_HOLE: self.do_gs_in_hole, GS_EXPLORE: self.do_gs_explore,
             GS_FLEE: self.do_gs_flee}.get(self.gsm.cur)
        if f is not None:
            f(enter, exit_)

    # -- the VM's sprite interface -----------------------------------------------------------------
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

    def should_do_horizon(self):
        """MouseSprite::GetShouldIDoHorizon 0x005489A0 (GetMouseHole: a draw when +0x3D68 is past
        the lairs)."""
        st = self.sm.cur
        if st == LOCOMOTE:
            hx, hy = draw_point(self.get_mouse_hole().s)
            x, y = draw_point(self.s)
            if hy - 0x32 < y and hx - 0x32 < x < hx + 0x32:
                return False
        if self.ses.shl.f2B:
            return False
        return st != MIGHT_COME_OUT and (st != POST_DANGLING or self.f3D6C)

    def footstep_cues(self, cue):
        """CheckForFootstepCues 0x00461280: sounds only (XSprite::GetShouldIDoFootprints false; tools/footstep.py)."""
        import footstep
        footstep.check_for_footstep_cues(self.run, self, cue)

    def location_clipping(self, rect):
        """ScriptSprite::DoLocationClipping 0x00460F20 (a Chrz in an Area: the horizon, by the paws
        MapFromUBall(6..9), ball 0 four times for a mouse; GetMustIDoHorizon false), then the playpen shift."""
        if self.host is not None:
            return
        run = self.run
        L, T, R, B = run.playpen
        from toybeh._foley import horizon_at
        if self.should_do_horizon():
            cx, cy = cdiv(rect[0] + rect[2], 2), cdiv(rect[1] + rect[3], 2)
            if rect[1] < horizon_at(run, cx, cy):
                must = rect[2] - L < 5 or R - rect[0] < 5
                push = 0
                old = self.s['rect']
                for mask, ub in PAWS:
                    if self.paw_in_air(mask) and not must:
                        continue
                    x, y = get_ball_point(self.xb, self.vm.nbs, old, self.map_from_uball(ub))
                    d = horizon_at(run, x, y) - y
                    if d > push:
                        push = d
                if push > 0:
                    rect[1] += push
                    rect[3] += push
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
        """AlpoSprite::SetDrawRect 0x005221C0 (vslot 0x2C)."""
        s = self.s
        s['vars']['moved'] = True
        s['vars']['s3BB4'] = [0, 0, 0, 0]
        s['rect'] = list(rect)
        self.set_dirty()
        if self.host is None and self.run is not None:
            from toybeh._foley import clip_to_playpen
            clip_to_playpen(self.run, s)

    # -- the stack ---------------------------------------------------------------------------------
    def pop_script(self):
        r = self.vm.pop_script()
        self._forward()
        return r

    def push_stored_action(self, a):
        self.vm.push_stored_action(a, -1)            # vslot 0xAC (a, -1, 0)
        self._forward()

    def push_layered_action(self, a):
        self.vm.push_layered_action(a, -1, 1, 0, -1)   # vslot 0xB8 (a, -1, 1, 0, -1)
        self._forward()

    def reset_stack(self, kind, keep):
        self.vm.reset_stack(kind, keep)              # vslot 0x84
        self._forward()

    def layered_frames_remaining(self):
        r = self.vm.layered_frames_remaining(0)      # vslot 0x94(0)
        self._forward()
        return r

    def set_head_tracking(self, on, sp, mode, rate, eyes):
        """ScriptSprite::SetHeadTracking (vslot 0xDC).  PORT: an event (see the module docstring)."""
        self.tracked = sp if on else None            # +0x3384
        self.ev('setHeadTracking', int(on), sp, mode, rate, int(eyes))

    def _forward(self):
        for e in self.vm.events:
            self.ses.event(self.s, 'mouse', *e)
        self.vm.events = []

    # -- GetMouseHole / GetNewMouseholeIndex ---------------------------------------------------------
    def get_new_mousehole_index(self):
        """GetNewMouseholeIndex 0x004CB450: lairs n < 1 -> 0, else (rand() >> 2) % n."""
        n = len(self.lairs())
        if n < 1:
            return 0
        return (self.rng.rand() >> 2) % n

    def get_mouse_hole(self):
        """GetMouseHole 0x004CB480 (vslot 0x4A8): the hole point (+0x3DCC) moved to the screen
        saver's / no-lair left edge (playpen left - 25, middle height) or the lair +0x3D68's draw
        rect centre (a new index when it is past the list)."""
        lairs = self.lairs()
        shl = self.ses.shl
        if shl.f2B or len(lairs) < 1:
            L, T, R, B = self.run.playpen
            self.hole.set_draw_point(L - 0x19, cdiv(B - T, 2) + T)
            return self.hole
        if len(lairs) <= self.f3D68:
            self.f3D68 = self.get_new_mousehole_index()
        r = lairs[self.f3D68]['rect']
        self.hole.set_draw_point(cdiv(r[0] + r[2], 2), cdiv(r[1] + r[3], 2))
        return self.hole

    # -- the comfort / danger tests ------------------------------------------------------------------
    def compute_comfort(self, sp):
        """ComputeComfort 0x004CA100 (vslot 0x48C): distance < MapValue(100, 150, fear)."""
        d = self.dist(self.loc_of(sp), draw_point(self.s))
        v = self.bio[1].get_val()
        return d < 100 + cdiv(v * 50, 100)

    def is_sprite_too_close_for_comfort(self, sp):
        """IsSpriteTooCloseForComfort 0x004C9F90 (vslot 0x488): NULL -> any area pet; the cursor
        while it is still (+0x3CD0) -> false; else ComputeComfort."""
        if sp is None:
            hit = False
            for p in self.area_pets():
                if self.compute_comfort(p):
                    hit = True
            return hit
        if sp == CURSOR and self.cursor_still():
            return False
        return self.compute_comfort(sp)

    def is_mouse_in_danger(self):
        """IsMouseInDanger 0x004CA1F0 (vslot 0x490): fear > 90 -> true; each area pet within 200
        whose biorhythm 8 (its PetzInfo+0x9B0+0x160) > 19 and not asleep (vslot 0x314), or any pet
        when PositiveTrait(1): fear = rand 50..99 unless PositiveTrait(1); true."""
        if self.bio[1].get_val() > 0x5A:
            return True
        x, y = draw_point(self.s)
        for p in self.area_pets():
            px, py = self.loc_of(p)
            d = self.dist((px, py), (x, y))
            pos = self.positive_trait(1)
            hit = pos
            if not hit and d < 0xC9:
                b = p['pet'].brain
                bio8 = b.get_pet_biorhythm2(8) if b is not None else 0
                asleep = False
                if b is not None and getattr(b, 'gm', None) is not None:
                    import goalmanager as GMG
                    asleep = GMG.are_we_asleep(b)       # vslot 0x314 AreWeAsleep
                hit = bio8 > 0x13 and not asleep
            if hit:
                if not self.positive_trait(1):
                    self.bio[1].set_val((self.rng.rand() >> 2) % 0x32 + 0x32)
                return True
        return False

    def modify_vector(self, vec, sp, level, n):
        """ModifyVector 0x004CA410 (vslot 0x494): level 1 (toward) dst - me, else me - dst,
        NormalizeVector to length n, added to vec."""
        px, py = self.loc_of(sp)
        x, y = draw_point(self.s)
        if level == 1:
            dx, dy = px - x, py - y
        else:
            dx, dy = x - px, y - py
        nx, ny = normalize_vector(dx, dy, n)
        vec[0] += nx
        vec[1] += ny

    def make_focus_rect(self, x, y, w=0x28, h=0x28, n=4):
        """ScriptSprite::MakeFocusRect 0x0045A1E0 (vslot 0xCC)(out, pt, w, h, n): a w x h rect whose
        centre is the point moved ftol(hypot(w, h)) / n ahead along the next BallState's rotation
        (+0x31F8) and tilt (+0x31FC)."""
        nbs = self.vm.nbs
        a, b = LO.norm_angle(nbs['tilt']), LO.norm_angle(nbs['rot'])
        d = cdiv(int(math.sqrt(float(w * w + h * h))), n)
        x -= cdiv(s32(LO.SIN[b] * LO.COS[a] * d), 65536)
        y -= cdiv(s32(LO.SIN[a] * d), 256)
        l, t = x - cdiv(w, 2), y - cdiv(h, 2)
        return l, t, l + w, t + h

    def collision_detect(self, sp):
        """CollisionDetect 0x004CA5C0 (vslot 0x49C): the nose ball (9) point of the next ball state;
        make_focus_rect(nose) (vslot 0xCC) -> r; the target: the cursor -> its point +-15;
        the hole -> its point +-5; a roach -> point-in-draw-rect; else its draw rect; overlap."""
        bx, by = get_ball_point(self.xb, self.vm.nbs, self.s['rect'], 9)
        fl, ft, fr, fb = self.make_focus_rect(bx, by)
        if sp == CURSOR:
            x, y = self.loc_of(CURSOR)
            l, t, r, b = x - 0xF, y - 0xF, x + 0xF, y + 0xF
        elif sp is self.hole:
            x, y = draw_point(self.hole.s)
            l, t, r, b = x - 5, y - 5, x + 5, y + 5
        elif self.roach:
            x, y = self.loc_of(sp)
            me = self.s['rect']
            return me[0] < x + 1 and me[1] < y + 1 and x - 1 < me[2] and y - 1 < me[3]
        else:
            if sp is None:
                return False
            l, t, r, b = self.rect_of(sp)
        return fl < r and ft < b and l < fr and t < fb

    def technical_constraints_okay(self):
        """TechnicalConstraintsOkay 0x004CB1E0 (vslot 0x4A4)."""
        shl = self.ses.shl
        if self.roach:
            if not self.has_roaches():
                return False
            if any(m.f3DAC for m in self.ses.mice if m.roach):
                return False
            days = int(float(self.ses.time_now() - shl.f24) * SECONDS_TO_DAYS)   # difftime
            if shl.f360 < 0x41A0 or days < 7:        # a week since Time First Launched, frame 16800
                return False
            return True
        if not self.has_mice():
            return False
        if shl.f383:                                 # IsMouseHoleCovered (Cover Mouse Hole)
            return False
        if shl.f278 == 1:                            # Dogz only
            return False
        return True

    def get_other(self):
        """GetOther 0x005487B0: mouse 0 <-> mouse 1 (a roach gets mouse 0)."""
        m = self.ses.mice
        return m[1] if m[0] is self else m[0]

    # -- the curiosity ---------------------------------------------------------------------------------
    def _pick(self, match):
        lst = self.area_hosts(match, 0)
        n = len(lst)
        if n <= 0:
            return False, None
        pick = lst[(self.rng.rand() >> 2) % n]
        if not self.above_horizon(pick):
            return True, pick
        for q in lst:
            if not self.above_horizon(q):
                return True, q
        return False, None

    def get_next_curiosity(self):
        """GetNextCuriosity 0x004CA760 (vslot 0x4A0): a mouse: the cheese (adj 7 == 7); any:
        food (adj 0xC >= 2); a mouse: adj 2 == 0x10; any: a toy (adj 0 == 6); each a rand() pick
        among the area's direct children, kept when it is not above the horizon, else the first
        that is not.  None: a roach with the shelf here -> the case, else the cursor."""
        if not self.roach:
            ok, sp = self._pick(SS.AdjMatch(SS.M_ALL, [(7, SS.T_EQ, 7)]))
            if ok:
                return sp
        ok, sp = self._pick(SS.AdjMatch(SS.M_ALL, [(0xC, SS.T_GE, 2)]))
        if ok:
            return sp
        if not self.roach:
            ok, sp = self._pick(SS.AdjMatch(SS.M_ALL, [(2, SS.T_EQ, 0x10)]))
            if ok:
                return sp
        ok, sp = self._pick(SS.AdjMatch(SS.M_ALL, [(0, SS.T_EQ, 6)]))
        if ok:
            return sp
        if self.roach and self.is_shelf_here():
            return CASE
        return CURSOR

    def is_shelf_here(self):
        """CharacterSprite::IsShelfHere0 (vslot 0x354): the case in the current area."""
        return SS.is_shelf_here(self)

    def is_sprite_in_shelf(self, sp):
        """MouseSprite::IsSpriteInShelf 0x005487A0 (vslot 0x448): always true."""
        return True

    def bump_any_toys(self):
        """BumpAnyToys 0x004CB560 (vslot 0x4AC): a mouse only: every toy (GetAllToys) but the
        target, held by nobody, adj 8 < 100, in an Area, whose rect overlaps this mouse's rect
        shrunk by 10 (15 in MightComeOut): not rooted (vslot 0x264) -> d = rand2(2, 10), a =
        rand2(-40, 40), SetVelocity(ProjectPoint((0, 0), +0x31F8 + a, d)) (vslot 0x29C);
        percentChance(25) -> SetUsed(this) (vslot 0x278)."""
        if self.roach:
            return
        import hold
        run = self.run
        lst = SS.get_all_toys(self, False, None, [], False)
        r = self.s['rect']
        k = 10 if self.sm.cur != MIGHT_COME_OUT else 0xF             # sbb, 0x004CB5DD
        il, it, ir, ib = r[0] + k, r[1] + k, r[2] - k, r[3] - k
        for t in lst:
            if t is None or t is self.target:
                continue
            if SS.get_sprite_holding_sprite(self, t) is not None:
                continue
            if SS.get_adj(t, 8) >= 100:
                continue
            if not run.in_area(t):
                continue
            tr = self.rect_of(t)
            if il < tr[2] and it < tr[3] and tr[0] < ir and tr[1] < ib:
                if not t.get('vars', {}).get('rooted', False):
                    d = run.rand2(2, 10)
                    a = run.rand2(-0x28, 0x28)
                    vx, vy = LO.project_point((0, 0), self.vm.nbs['rot'] + a, d)
                    b = run.beh.get(t['id'])
                    if b is not None and hasattr(b, 'set_velocity'):
                        b.set_velocity(t, vx, vy)
                if self.percent_chance(0x19):
                    hold.set_used(run, t, self.s)

    def juxtaposed_with_shelf(self, sp):
        """CharacterSprite::IsSpriteJuxtaposedWithShelf1 0x0052EDA0 (vslot 0x358) (sp, 1), as
        petsensors.is_sprite_juxtaposed_with_shelf1."""
        r, c = sp['rect'], self.ses.case.s['rect']
        jx = c[0] <= r[0] <= c[2] or c[0] <= r[2] <= c[2]
        return jx and c[1] - cdiv(r[3] - r[1], 2) < r[3] < c[3]

    # -- what it holds (CharacterSprite's, `this` a mouse) --------------------------------------------
    def attach_sprite(self, sp, ball, free=-1):
        """CharacterSprite::AttachSprite 0x0052FE90 (vslot 0x398) as SniffingInterest calls it:
        (sp, ball, 0, -1, 0, 1, 0); the gates and the order in goalexec.attach_sprite.  sp is a
        toy here (food).  No draws."""
        import hold
        from toybeh import _grab
        if sp is None or not isinstance(sp, dict) or SS.is_sprite_in_container(self, sp):
            return
        if SS.get_adj(sp, 8) == 0x64 or SS.get_adj(sp, 2) == 0x10:
            return
        if not sp.get('vars', {}).get('f3667', True):       # GetGrabable
            return
        if self.is_shelf_here() and self.juxtaposed_with_shelf(sp) != self.juxtaposed_with_shelf(self.s):
            return
        run, s = self.run, self.s
        v = s['vars']
        self.detach_sprites()
        hold.end_control_sprite_of(sp)                       # vslot 0x104
        _grab.set_grabbing(run, sp, s, None)                 # vslot 0x224
        hold.set_speed(sp, 0.0)                              # vslot 0x284
        v['held'] = v['s330C'] = sp                          # SetControlSprite 0x00459DB0, shift 0
        v['s3310'] = ball
        sp['vars']['s3320'] = s
        sp['vars']['s3310'] = free
        hold.set_dirty_rect(run, s, sp['rect'], False)
        arr = [None] * (ball + 1)                            # XBallz::SetStackedSprite, stack 0
        arr[ball] = sp
        v['ballz_stacked'] = arr
        self.ev('attachSprite', sp['id'], ball)
        hold.move_alpo_to_host(run, sp, s, 0)

    def detach_sprites(self):
        """CharacterSprite::DetachSprites(-1, 0x29A) 0x005300E0 (vslot 0x3A4): EndControlSprite;
        a toy: SetGrabbing(0, this), SetSpeed(0); Oberon::MoveAlpoToHere(held, -1).  (The z-fix
        tail is a pet's: vslot 0x10 is false.)  No draws."""
        import hold
        from toybeh import _grab
        v = self.s['vars']
        held = v.get('held')
        if held is None:
            return
        run = self.run
        v['ballz_stacked'] = []                              # EndControlSprite 0x00459F50
        v['ballz_stacked1'] = None
        hold.end_control_sprite_of(self.s)
        hold.end_control_sprite_of(held)
        v['held'] = None
        self.ev('detachSprites', held['id'])
        if SS.is_toy(held):
            _grab.set_grabbing(run, held, None, self.s)
            hold.set_speed(held, 0.0)
        hold.move_alpo_to_here(run, held, -1)

    def hold_point(self):
        """GetHoldPoint (vslot 0x3C) 0x00522300 -> ScriptSprite's 0x00459CD0 (no filmstrip): the
        ball +0x3310's point, else the draw rect's centre."""
        b = self.s['vars'].get('s3310', -1)
        if b > -1:
            return get_ball_point(self.xb, self.vm.nbs, self.s['rect'], b)
        return draw_point(self.s)

    def set_hold_point(self, x, y):
        """AlpoSprite::SetHoldPoint 0x00522440 (vslot 0x40): the rect moved so that the hold point
        is on (x, y); SetDirty (to the pet holding it), ClipToPlaypen (in an Area)."""
        import hold
        from toybeh._foley import clip_to_playpen
        s, v = self.s, self.s['vars']
        hx, hy = self.hold_point()
        r = s['rect']
        s['rect'] = [r[0] + x - hx, r[1] + y - hy, r[2] + x - hx, r[3] + y - hy]
        v['moved'] = True
        v['s3BB4'] = [0, 0, 0, 0]
        if v.get('host_pet') is not None:
            hold.hosted_set_dirty(self.run, s, True)
        else:
            self.set_dirty()
        if self.host is None:
            clip_to_playpen(self.run, s)

    def update_shift_sprite(self):
        """ScriptSprite::UpdateShiftSprite 0x0045A050 (vslot 0x108): +0x330C's Shift (its
        SetHoldPoint) onto the mouse's ball +0x3310; SetDirty of what it holds."""
        import hold
        from toybeh import _grab
        v = self.s['vars']
        sp = v.get('s330C')
        if sp is not None and v.get('s3310', -1) > -1:
            x, y = self.hold_point()
            _grab.set_hold_point(self.run, self.run.beh.get(sp['id']), sp, x, y)
        held = v.get('held')
        if held is not None:
            hold.set_dirty_rect(self.run, self.s, held['rect'], False)
            hold.set_dirty_region(self.run, self.s, held, False)

    # -- global states ---------------------------------------------------------------------------------
    def do_gs_in_hole(self, enter, exit_):
        """DoGSInMouseHole 0x004C8290: enter -> drop what it holds (DetachSprites(-1, 0x29A), its
        SetShouldIBeDeleted(1)), NewState(1)."""
        if enter:
            held = self.held
            if held is not None:
                self.detach_sprites()
                b = self.run.beh.get(held['id'])
                if b is not None:
                    b.set_should_i_be_deleted(self.run, held)     # vslot 0x6C (1)
            self.new_state(WAIT_IN_HOLE)

    def do_gs_explore(self, enter, exit_):
        """DoGSMouseExplore 0x004C9160."""
        if enter:
            if self.target is not None:
                self.set_head_tracking(1, self.target, 0, 0x9C4, 0)
            self.new_state(LOCOMOTE)
            return
        if exit_:
            return
        if self.is_mouse_in_danger():
            self.reset_stack(2, 5)
            self.global_new_state(GS_FLEE)
            return
        if self.bio[0].get_val() < 10:
            h = self.get_mouse_hole()
            if self.target is not h:
                self.target = self.get_mouse_hole()
                self.new_state(LOCOMOTE)

    def do_gs_flee(self, enter, exit_):
        """DoGSMouseFlee 0x004C9010."""
        if enter and self.target is not None:
            self.set_head_tracking(1, self.target, 0, 0x9C4, 0)
        st = self.sm.cur
        if exit_ or st in (PLAY_DEAD, DANGLING, POST_DANGLING):
            return
        if self.grabber is not None and self.holder_is_pet():
            self.reset_stack(2, 5)
            self.push_layered_action(10)
            self.new_state(DANGLING)
            return
        h = self.get_mouse_hole()
        if self.target is not h:
            self.reset_stack(2, 5)
            self.vm.reset_layered_action(0)          # vslot 0xB4(0)
            self._forward()
            if not self.roach:
                self.push_stored_action(0x29)
            self.target = self.get_mouse_hole()
            self.new_state(LOCOMOTE)

    # -- the states ------------------------------------------------------------------------------------
    def do_wait_in_hole(self, enter, exit_):
        """DoMouseWaitInHole 0x004C82D0."""
        if self.roach:
            if not self.has_roaches():
                return
        elif not self.has_mice():
            return
        rng = self.rng
        if enter:
            self.vm.nbs['rot'] = 0                    # +0x31F8
            self.f3D6C = 0
            self.f3D70 = 0
            self.target = None
            self.set_head_tracking(0, None, 0, 0x9C4, 0)
            self.push_stored_action(0x1C)
            if SS.my_get1_alpo_by_adj(self, False, None, (2, SS.T_EQ, 0x20)) is None:
                self.f3DA8 = 1
        if exit_:
            self.f3DA8 = 0
            return
        if self.f3DA9:
            self.f3DA9 = 0
            self.set_grabbing(CURSOR)                # SetGrabbing(g_CursorSprite, 0)
            self.grabber = CURSOR
            self.push_layered_action(10)
            self.new_state(DANGLING)
            return
        if self.f3D70 < 0:
            self.f3D70 = 0
        if self.f3D70 <= 0x64:
            self.f3D70 += 1
        else:
            self.f3D70 = 0
            h = self.get_mouse_hole()
            self.set_draw_point(*draw_point(h.s))
            self.bio[0].increment(5)
            mice = self.area_hosts(SS.AdjMatch(SS.M_ALL, [(7, SS.T_EQ, 7)]), 0)
            n = len(mice)
            if self.roach:
                found = SS.my_get1_alpo_by_adj(self, False, None, (0xC, SS.T_GE, 2))
            else:
                found = SS.my_get1_alpo_by_adj(self, False, None, (0xC, SS.T_GE, 2), (8, SS.T_LE, 0x14))
            if self.above_horizon(found):
                found = None
            pick = found
            if n < 1:
                if found is not None:
                    self.bio[0].increment(0x14)
                    self.bio[1].decrement(0x14)
                    self.bio[2].decrement(0x14)
                    pick = self._perhaps_bold(found)
            else:
                hx, hy = draw_point(self.s)         # (just set to the hole's, clipped)
                for q in mice:
                    if not self.above_horizon(q):
                        qx, qy = self.loc_of(q)
                        if self.dist((qx, qy), (hx, hy)) < 100:
                            self.bio[0].increment(10)
                            self.bio[1].decrement(10)
                            self.bio[2].decrement(5)
                pick = mice[(rng.rand() >> 2) % n]
                if not self.above_horizon(pick):
                    pick = self._perhaps_bold(pick)
                else:
                    pick = None
            if self.roach:
                self.target = self.get_next_curiosity()
            if self.percent_chance(self.map_biorhythm_to_range(2, 100, 0)) and pick is not None:
                self.target = pick
            elif self.percent_chance(self.map_biorhythm_to_range(3, 0, 100)):
                self.target = self.get_next_curiosity()
            else:
                self.target = None
            n1 = 0x46 if self.ses.shl.f2B else 0
            bold = self.percent_chance(self.map_biorhythm_to_range(1, 100, n1)) and not self.positive_trait(1)
            if (self.percent_chance(self.bio[0].get_val()) and self.technical_constraints_okay()
                    and self.target is not None and bold and not self.is_mouse_in_danger()
                    and not self.is_sprite_too_close_for_comfort(None)
                    and not self.is_sprite_too_close_for_comfort(CURSOR)
                    and (not self.roach or found is not None)
                    and self.get_other().sm.cur != MIGHT_COME_OUT):
                if not self.roach or not self.percent_chance(0x19):
                    self.f3D68 = self.get_new_mousehole_index()
                    self.reset_stack(2, 5)
                    self.vm.nbs['rot'] = 0
                    self.new_state(MIGHT_COME_OUT)
                    return
                self.bio[1].set_val(100)
                self.bio[0].set_val(0)
        r = self.pop_script()
        if not r & 1:
            h = self.get_mouse_hole()
            self.set_draw_point(*draw_point(h.s))
        elif not self.f3D6C:
            self.f3D6C = 1
            lairs = self.lairs()
            if self.f3D68 < len(lairs):
                move_into_lair(self.ses, self, lairs[self.f3D68])

    def _perhaps_bold(self, sp):
        """The PetSprite_AmIFertile tail of WaitInHole 0x004C8650: with something to come out for
        and +0x3DAB clear, percentChance(90) -> biorhythms 0 = 100, 1 = 10, 2 = 10."""
        if sp is not None and not self.f3DAB and self.percent_chance(0x5A):
            self.bio[0].set_val(100)
            self.bio[1].set_val(10)
            self.bio[2].set_val(10)
        return sp

    def do_might_come_out(self, enter, exit_):
        """DoMouseMightComeOut 0x004C8C50."""
        h = self.get_mouse_hole()
        self.set_draw_point(*draw_point(h.s))
        shl = self.ses.shl
        if enter:
            self.f3D70 = 0
            self.f3D74 = 0x14
            self.f3D6C = 0
            if self.roach and (not self.f3DAA or self.percent_chance(10)):
                self.ev('banner', 'roach')
                BN.global_event(self.ses, 20)        # +0x2D00
                for m in self.ses.mice:
                    if m.roach:
                        m.f3DAA = 1
            self.f3DAB = 1
            move_out_of_lair(self.ses, self)          # Oberon::MoveAlpoToHere(this, -1)
            if not self.roach and self.is_shelf_here():
                self.s['zfix'] = self.ses.case.s['id']    # +0x3B80 = g_Case, +0x3B90 = 0
                self.s['zmode'] = 0
                self.s['flag'] = True                 # +0x3B7C = 1 (re-sort)
            self.grabber = None
            if self.target is not None:
                self.set_head_tracking(1, self.target, 0, 0x9C4, 0)
            if self.roach or not shl.f30 or shl.f2B:
                self.global_new_state(GS_EXPLORE)
                return
            self.push_stored_action(0x16)
        if exit_:
            return
        r = self.pop_script()
        if not self.technical_constraints_okay():
            self.reset_stack(2, 5)
            self.new_state(WAIT_IN_HOLE)
            return
        if self.f3D70 == 10:
            self.bump_any_toys()
        if self.f3D70 < self.f3D74:
            self.f3D70 += 1
        else:
            grab = self.user_grab()
            held_cheese = grab is not None and SS.get_adj(grab, 7) == 7
            if (self.is_mouse_in_danger() or self.is_sprite_too_close_for_comfort(None)
                    or (self.is_sprite_too_close_for_comfort(CURSOR) and not held_cheese)):
                self.reset_stack(1, 5)
                self.new_state(WAIT_IN_HOLE)
                return
            if self.percent_chance(0x50) and self.f3D6C:
                self.reset_stack(1, 5)
                self.global_new_state(GS_EXPLORE)
                return
            self.f3D70 = 0
            k = self.bio[1].get_val()
            self.f3D74 = cmod(self.rng.rand() >> 2, k + 10)
            if self.percent_chance(self.bio[3].get_val()) and self.layered_frames_remaining() == 0:
                self.push_layered_action(0x15)
        if r & 1:
            self.f3D6C = 1
            self.push_stored_action(0x16)
            self.pop_script()

    def do_locomote(self, enter, exit_):
        """DoMouseLocomote 0x004C9260."""
        rot = self.vm.nbs.get('rot', 0)
        if enter:
            self.f3D70 = 0
        if exit_:
            return
        r = self.pop_script()
        shl = self.ses.shl
        if self.roach:
            speed, act = 100, 0x1E
        else:
            reach = False
            if self.target is None:
                reach = True
            else:
                if shl.f360 % 0xE == 0:
                    h = self.get_mouse_hole()
                    if self.target is not h and self.above_horizon(self.target):
                        reach = True
            if reach:
                self.target = self.get_next_curiosity()
                speed = self.bio[3].get_val()
                act = 0x13 if self.bio[0].get_val() < 0x1A else 1
            else:
                h = self.get_mouse_hole()
                if self.target is h:
                    speed = self.bio[1].get_val()
                    act = 0x1E
                    h = self.get_mouse_hole()
                    hr = h.s['rect']
                    L, T, R, B = self.run.playpen
                    if hr[2] <= L or hr[3] <= T or R <= hr[0] or B <= hr[1]:
                        mr = self.s['rect']
                        if mr[2] <= L or mr[3] <= T or R <= mr[0] or B <= mr[1]:
                            self.reset_stack(1, 5)
                            self.global_new_state(GS_IN_HOLE)
                            return
                elif self.adj_of(self.target, 7) == 7:
                    speed = self.map_biorhythm_to_range(2, 100, 0)
                    act = 1
                else:
                    speed = self.bio[3].get_val()
                    act = 0x13 if self.bio[0].get_val() < 0x1A else 1
        fear = self.bio[1].get_val()
        if speed < 0x19:
            speed = 0x19
        vec = [0, 0]
        scared = False
        for p in self.area_pets():
            if self.is_sprite_too_close_for_comfort(p):
                scared = True
                self.modify_vector(vec, p, 2, fear * 2)
        if self.is_sprite_too_close_for_comfort(CURSOR):
            scared = True
            self.modify_vector(vec, CURSOR, 2, fear * 2)
        if not scared or self.percent_chance(self.map_biorhythm_to_range(1, 100, 0)):
            self.modify_vector(vec, self.target, 1, speed)
        if vec[0] or vec[1]:
            rot = angle_256(vec[1], vec[0], -0x40)
        self.vm.fudgers[FG.F_ROTATION].set_aim_target(rot)
        if not r & 1:
            return
        if self.f3D70 < 0x1F or act == 0x1E:
            if self.percent_chance(0x32) and self.layered_frames_remaining() == 0:
                self.push_layered_action(0x15)
            if not self.collision_detect(self.target):
                if (not self.roach and self.target is not self.get_mouse_hole()
                        and self.percent_chance(5)):
                    self.new_state(LOOK_AROUND)
                    return
            else:
                h = self.get_mouse_hole()
                if self.target is h:
                    if shl.f274 == 0:
                        self.bio[1].set_val(100)
                    self.reset_stack(1, 5)
                    self.global_new_state(GS_IN_HOLE)
                    return
                if not scared and not SS.is_sprite_in_shelf(self, self.target):   # vslot 0x34C
                    self.new_state(SNIFFING)
                    return
            self.push_stored_action(act)
            self.f3D70 += 1
            self.bio[0].decrement(1)
            self.pop_script()
            self.bump_any_toys()
        else:
            if not self.roach and self.positive_trait(3):
                self.target = self.get_next_curiosity()
                st = LOOK_AROUND
            else:
                self.target = self.get_mouse_hole()
                st = LOCOMOTE
            self.new_state(st)

    def do_sniffing(self, enter, exit_):
        """DoMouseSniffingInterest 0x004C99B0."""
        if enter:
            self.push_stored_action(7)
        if exit_:
            return
        r = self.pop_script()
        if (self.is_sprite_too_close_for_comfort(None) or self.is_sprite_too_close_for_comfort(CURSOR)
                or not self.collision_detect(self.target)):
            self.reset_stack(1, 5)
            self.new_state(LOCOMOTE)
            return
        if not r & 1:
            return
        tgt = self.target
        if self.adj_of(tgt, 0xC) < 2:
            self.bio[0].decrement(5)
            if self.percent_chance(0x14) and self.layered_frames_remaining() == 0:
                self.push_layered_action(0x15)
            if self.percent_chance(self.bio[3].get_val()):
                self.target = self.get_next_curiosity()
            if self.percent_chance(10):
                self.new_state(LOOK_AROUND)
                return
            self.push_stored_action(7)
            self.pop_script()
            return
        nx, ny = get_ball_point(self.xb, self.vm.nbs, self.s['rect'], 10)
        tr = self.rect_of(tgt)
        eat = False
        if not self.roach:
            inside = tr[0] - 5 <= nx < tr[2] + 5 and tr[1] - 5 <= ny < tr[3] + 5
            if inside or abs(self.vm.nbs.get('rot', 0)) >= 0x61:
                eat = True
        if eat and self.adj_of(tgt, 8) > 10:
            crum = None
            if self.adj_of(tgt, 2) == 0xE:
                crum = self.get_new_crum(tgt)
            if crum is None:
                eat = False
            else:
                self.push_layered_action(0x1F)
                self.target = tgt = crum
        if not eat:
            if self.percent_chance(0x32) and self.layered_frames_remaining() == 0:
                self.push_layered_action(0x1F)
                self.bio[2].increment(10)
            k = (self.rng.rand() >> 2) % 0x1E + 0x46
            if k <= self.bio[2].get_val():
                self.target = self.get_next_curiosity()
                self.new_state(LOOK_AROUND)
                return
            self.push_stored_action(7)
            self.pop_script()
            return
        if self.user_grab() is tgt and tgt is not None:
            from toybeh import _grab
            _grab.set_grabbing(self.run, tgt, None, None)
            self.xcursor().push_transition_to_neutral(0)
        self.attach_sprite(tgt, 0xA)                  # (tgt, 0xA, 0, -1, 0, 1, 0)
        self.push_stored_action(0xB)
        self.target = self.get_mouse_hole()
        self.new_state(LOCOMOTE)

    def get_new_crum(self, cheese):
        """The cheese's vslot 0x2F0 (Sprite_Food::GetNewCrum): a crumb of it, or NULL.
        PORT: tools/toybeh/Cheese.py's when it has one, else NULL (an event)."""
        b = self.run.beh.get(cheese.get('id')) if isinstance(cheese, dict) else None
        if b is not None and hasattr(b, 'get_new_crum'):
            return b.get_new_crum(self.run, cheese)
        self.ev('unported', 'GetNewCrum')
        return None

    def do_look_around(self, enter, exit_):
        """DoMouseLookAround 0x004C9E40."""
        if enter:
            self.set_head_tracking(0, None, 0, 0x9C4, 0)
            self.push_stored_action(0x1D + (0xE if self.percent_chance(0x14) else 0))
        if exit_:
            if self.target is not None:
                self.set_head_tracking(1, self.target, 0, 0x9C4, 0)
            return
        r = self.pop_script()
        if not self.is_sprite_too_close_for_comfort(None) and not self.is_sprite_too_close_for_comfort(CURSOR):
            if not r & 1:
                return
            if self.percent_chance(0x1E):
                self.push_stored_action(0x20)
                self.pop_script()
                return
        else:
            self.reset_stack(1, 5)
        self.new_state(LOCOMOTE)

    def do_play_dead(self, enter, exit_):
        """DoMousePlayDead 0x004C9F40."""
        if exit_:
            return
        r = self.pop_script()
        if self.grabber is None:
            self.new_state(POST_DANGLING)
            return
        if r & 1:
            self.push_stored_action(0x21)
            self.pop_script()

    def do_dangling(self, enter, exit_):
        """DoMouseDangling 0x00548370 (held by the tail: +0x3DA4 the cursor, or a pet)."""
        rng = self.rng
        if enter:
            # the holder's +0x3698 is read before its NULL test (no holder: a crash; every way in
            # sets one) [ORIG-BUG OB-140]; enableSwing: it swings from the holder
            self.vm.push_script_elements(0x40000010, self.holder_sid(), 0x40000063)   # vslot 0x90
            self._forward()
            if self.holder_is_pet():
                self.f3D70 = 0
            else:
                self.bio[1].increment(0x64 if self.roach else 0x2D)
                self.xcursor().jump_cut_to_cursor(0, False)
                self.xcursor().push_transition_to_neutral(1)
            self.vm.fudgers[FG.F_ROTATION].aim_off = 0          # byte +0x214 = 0
            self.vm.fudgers[FG.F_ROTATION].set_drift_target(cmod(rng.rand() >> 2, 3) - 4)
        if exit_:
            self.set_grabbing(None)                              # SetGrabbing(0, 0) (vslot 0x224)
            self.vm.swing = None                                 # the swing sprite +0x3358
            if self.grabber == CURSOR:
                self.xcursor().push_transition_to_neutral(0)
            return
        run = self.run
        if self.grabber is None or (self.grabber == CURSOR and not run.lhist[0] and not run.rhist[0]):
            self.reset_stack(2, 5)
            self.new_state(POST_DANGLING)
            return
        r = self.pop_script()
        if r & 1:
            if self.holder_is_pet():
                k = self.f3D70
                if k < cmod(rng.rand() >> 2, 3) + 2:
                    self.f3D70 = k + 1
                elif not self.roach:
                    self.new_state(PLAY_DEAD)
                    return
            else:
                self.bio[1].increment(5)
            self.push_stored_action(0x28 if self.roach else 4)
            if self.percent_chance(0x32):
                self.push_layered_action(0x15)
            self.pop_script()
        rr = self.s['rect']
        bx, by = get_ball_point(self.xb, self.vm.nbs, rr, 0xF)
        cx, cy = run.chist[0]                                    # g_ShlGlobals+0x2F8 / +0x2FC
        self.set_draw_rect([rr[0] + cx - bx, rr[1] + cy - by, rr[2] + cx - bx, rr[3] + cy - by])

    def holder_is_pet(self):
        """+0x3DA4 vslot 0x10 GetIsPetz (the cursor's: false)."""
        return isinstance(self.grabber, dict) and 'pet' in self.grabber

    def holder_sid(self):
        """+0x3DA4's +0x3698 id, which the VM's GetSpritePtrFromGenericType finds again (PORT:
        scriptvm.Env.session_id, as locomote.sprite_token)."""
        g = self.grabber
        sid = g.get('sid') if isinstance(g, dict) else None
        return self.vm.env.session_id(g, sid if isinstance(sid, int) else None)

    def xcursor(self):
        """XCursor::theirCursor (tools/cursorsprite.py)."""
        import cursorsprite as CU
        return CU.xcursor(self.run)

    def do_post_dangling(self, enter, exit_):
        """DoMousePostDangling 0x00548630."""
        if enter:
            self.grabber = None
            self.vm.push_script_elements(0x40000062, 0x40000063)
            self._forward()
            self.vm.fudgers[FG.F_ROTATION].set_drift_target(0)
            self.vm.fudgers[FG.F_ROTATION].aim_off = 1
            if not self.am_i_above_horizon():
                self.f3D6C = 1
                self.vm.push_transition_to_neutral_pos(9)
                self._forward()
            else:
                self.f3D6C = 0
                self.push_stored_action(4 + (0x24 if self.roach else 0))
        if exit_:
            return
        r = self.pop_script()
        if not self.f3D6C and not self.am_i_above_horizon():
            self.f3D6C = 1
            self.reset_stack(2, 5)
            self.push_stored_action(0x29)
        if r & 1:
            if not self.f3D6C:
                self.push_stored_action(4 + (0x24 if self.roach else 0))
                self.pop_script()
                return
            self.global_new_state(GS_EXPLORE)

    def am_i_above_horizon(self):
        """MouseSprite::AmIAboveHorizon 0x00547CB0: IsPointAboveHorizon1(draw point + (0, 100))."""
        x, y = draw_point(self.s)
        from toybeh._foley import horizon_at
        return horizon_at(self.run, x, y + 100) > y + 100

    def reset_mouse(self):
        """ResetMouse 0x00548920 (vslot 0x46C, Area::RealExitArea): ResetStack(2, 5),
        SupressNextAutoTransition, ResetLayeredAction(0), SetHeadTracking(0, ..), the head fudgers'
        aim 0, Oberon::MoveAlpoToHere(this, -1), the global NewState(1)."""
        self.reset_stack(2, 5)
        self.vm.suppress = 1                         # vslot 0xBC SupressNextAutoTransition
        self.vm.reset_layered_action(0)
        self._forward()
        self.set_head_tracking(0, None, 0, 0x9C4, 0)
        for i in (FG.F_HEAD_ROT, FG.F_HEAD_TILT, FG.F_HEAD_COCK):
            self.vm.fudgers[i].set_aim_target(0)
        move_out_of_lair(self.ses, self)
        self.global_new_state(GS_IN_HOLE)

    def handle_sprite_destroyed(self, sp):
        """HandleSpriteDestroyed 0x005487D0 (vslot 0x464, PushEventToAllPetz 0xB): what it holds
        (+0x330C, NULL too) is sp -> DetachSprites(-1, 0x29A) (vslot 0x3A4); the target
        (+0x3D84) is sp -> GetNextCuriosity; the head-tracked sprite (+0x3384) is sp ->
        SetHeadTracking(0, NULL, 0, 0x9C4, 0)."""
        if self.s['vars'].get('s330C') is sp:
            self.detach_sprites()
        if self.target is sp:
            self.target = self.get_next_curiosity()
        if self.tracked is sp:
            self.set_head_tracking(0, None, 0, 0x9C4, 0)

    def sprite_freed(self, sp):
        """~XSmartObject 0x004291E0 of a sprite that goes: the XTSmartPtrs to it read NULL.  The target too, which
        HandleSpriteDestroyed can have set to the same toy again (it is still in the area then)."""
        if self.target is sp:
            self.target = None                        # +0x3D84
        if self.grabber is sp:
            self.grabber = None                       # +0x3DA4
        if self.tracked is sp:
            self.tracked = None                       # +0x3384

    # -- the frame ---------------------------------------------------------------------------------------
    def click(self, run, s):
        """MouseSprite::RunClicks 0x00547CE0: Host::RunClicks, then with nothing grabbing it, no
        s_UserGrab and no s_UserStop: the cursor in its draw rect -> s_UserStop = this (an Area
        host); a fresh left or right press and not in the hole (state != 1) and +0x3320 == 0 ->
        SetGrabbing(cursor), +0x3DA4 = cursor, ResetStack(2, 5), NewState(6)."""
        import hold
        from toybeh import _grab
        hold.host_run_clicks(run, s)
        if self.grabbing is not None or _grab.user_grab(run) is not None or _grab.user_stopped(run):
            return
        cx, cy = run.chist[0] if hasattr(run, 'chist') else (0, 0)
        r = s['rect']
        if not (r[0] <= cx < r[2] and r[1] <= cy < r[3]):
            return
        if self.host is None:
            _grab.set_user_stop(run, s)
        lpress = run.lhist[0] and not run.lhist[1]
        rpress = run.rhist[0] and not run.rhist[1]
        if (lpress or rpress) and self.sm.cur != WAIT_IN_HOLE and not s['vars'].get('s3320'):
            self.set_grabbing(CURSOR)
            self.grabber = CURSOR
            self.reset_stack(2, 5)
            self.new_state(DANGLING)

    def update(self, run, s):
        """MouseSprite::RunUpdate 0x00547EA0: AlpoSprite::RunUpdate 0x005217F0 (Host::RunUpdate:
        what it holds; grabbed by the cursor -> RunUpdateGrabbed 0x00521910: SetHoldPoint(cursor),
        which shows on the frame it is let go; not grabbed, GetPhysical (the ctor's 1) and in an
        Area -> DoPhysics); inside = Dangling / PostDangling, or its draw point in g_Case's draw
        rect; a roach not inside -> z (+0x3B70) = -40000; else the shelf here and not inside ->
        z-fix (+0x3B80) = g_Case, mode (+0x3B90) 0 (-1 without a case); the 4 biorhythms'
        Update; the global state machine's UpdateState, the state machine's; UpdateShiftSprite
        (vslot 0x108); the sliders (NULL)."""
        import hold
        self.run = run
        hold.host_run_update(run, s)
        if self.grabbing == CURSOR:
            self.set_hold_point(*run.chist[0])       # (OffsetPointALittle's table is all 0)
        if self.grabbing is None and self.host is None:
            self.do_physics(run, s)
        st = self.sm.cur
        case = getattr(self.ses, 'case', None)
        inside = st in (DANGLING, POST_DANGLING)
        if not inside and case is not None:
            cr = case.s['rect']
            x, y = draw_point(s)
            inside = cr[0] <= x < cr[2] and cr[1] <= y < cr[3]
        if self.roach and not inside:
            s['z'] = -40000
        elif self.is_shelf_here() and not inside:
            if s.get('zfix') != case.s['id']:
                s['zfix'] = case.s['id']
            s['zmode'] = 0
        for b in self.bio:
            b.update()
        self.gsm.update_state()
        self.sm.update_state()
        self.update_shift_sprite()

    def do_physics(self, run, s):
        """MouseSprite::DoPhysics 0x00547C80 (vslot 0x2C0): in PostDangling and AmIAboveHorizon
        (vslot 0x43C) -> AlpoSprite::DoPhysics 0x005235E0: the fall (SetGrabbing(cursor) set
        +0x3C18 = 1, at rest, so it starts falling from where it was let go)."""
        if self.sm.cur == POST_DANGLING and self.am_i_above_horizon():
            if TP.area_2d(run):
                TP.do_2d_physics(s, run.toy_services(self))
            else:
                TP.do_default_physics(s, run.toy_services(self), False)

    def foley(self, run, s, kind, flavor):
        """MouseSprite::PlayFoleySound 0x00547540 (vslot 0x2AC): empty."""

    # -- the draw ------------------------------------------------------------------------------------------
    def draw(self, port):
        """MouseSprite::Draw 0x00548350 -> ScriptSprite::Draw 0x0045C730."""
        import numpy as np
        from scene import W, H, DESKTOP
        p = StagePort(W, H, DESKTOP)
        p.window()[:, :] = np.frombuffer(bytes(port), np.uint8).reshape(H, W)
        r = self.s['rect']
        nbs = self.vm.nbs
        import hold
        stk = hold.stacked_hook(self.run, self.s, self.head_total())
        self.drawer.draw_into(p, nbs, (r[0], r[1]), DP.eyes_state(self.vm), nbs['tick'], stk)
        port[:] = p.window().tobytes()

    def head_total(self):
        """XSpeciesInfo +0x70 (FixupBodyAreas 0x00466540), as petsprite.PetSprite.head_total."""
        from ballz_pose import HEAD_AREAS
        xb = self.xb
        return sum(1 for i in range(xb.nb + xb.nadd) if xb.area(i) in HEAD_AREAS)


def normalize_vector(dx, dy, n):
    """NormalizeVector(XTPoint *, long) 0x0046BE30: (0, 0) stays; else a = round(atan2(dy, dx) *
    256 / 2pi) (half away), (cos[a] * n / 256, sin[a] * n / 256) by theCosTable / theSinTable (C
    division)."""
    if dx == 0 and dy == 0:
        return 0, 0
    a = LO.xround(fdlibm.atan2(float(dy), float(dx)) * 256.0 / TWO_PI)
    return cdiv(s32(LO.COS[a] * n), 256), cdiv(s32(LO.SIN[a] * n), 256)


# ------------------------------------------------------------------------------------------------
# the lairs as hosts, the session hooks
def lair_list(run):
    """Area +0x674 (GetLairList): the scene's Sprite_Lair sprites in creation order."""
    if run is None:
        return []
    if getattr(run, 'user', None) is not None:
        return run.user.lairs(run)
    out = []
    for sp in run.sc.get('sprites', []):
        if 'Sprite_Lair' in str(sp.get('class', '')):
            p = run.props.get(sp['id'])
            if p is None:
                p = next((q for q in run.area if q.get('id') == sp['id']), None)
            if p is not None:
                out.append(p)
    return out


class LairHost:
    """A Sprite_Lair's Host while it holds mice (Sprite_Lair::RunUpdate 0x0057A220 =
    AlpoSprite::RunUpdate -> Host::RunUpdate on its children, then FixRects)."""

    def __init__(self, lair):
        self.lair = lair

    def click(self, run, p):
        for m in list(reversed(p['vars'].get('hosted', []))):
            mo = m.get('mouse_obj')
            if mo is not None:
                mo.click(run, m)

    def update(self, run, p):
        for m in list(reversed(p['vars'].get('hosted', []))):
            mo = m.get('mouse_obj')
            if mo is not None and any(q is m for q in p['vars'].get('hosted', [])):
                mo.update(run, m)
        import hold
        for m in p['vars'].get('hosted', []):            # Sprite_Lair::FixRects 0x0057A290 (its second loop; a
            hold.set_dirty_rect(run, p, m['rect'], False)      # lair never moves, so not the first)
            hold.set_dirty_region(run, p, m, False)


def move_into_lair(ses, m, lair):
    """Sprite_Lair::MoveAlpoInside 0x0057A240 (Host vslot 0x14): SetDrawPoint(lair's draw point),
    Host::MoveAlpoInside (out of its old host, appended to the lair's)."""
    run = ses.run
    x, y = draw_point(lair)
    m.set_draw_point(x, y)
    _remove(ses, m)
    v = lair.setdefault('vars', {})
    v.setdefault('hosted', []).append(m.s)
    v.setdefault('eopen', 3)
    m.s['vars']['host_toy'] = lair
    lair['xs_dirty'] = lair['xs_whole'] = True       # AlpoSprite::AddAlpoExtraCode 0x00521F90
    m.run = run
    if lair['id'] not in run.beh:
        run.beh[lair['id']] = LairHost(lair)
    run.beh[m.s['id']] = m
    run.number_sprites()                             # Oberon::MoveAlpoToHost 0x0054A610


def move_out_of_lair(ses, m):
    """Oberon::MoveAlpoToHere(this, -1): into the current area, appended."""
    run = ses.run
    _remove(ses, m)
    run.area.append(m.s)
    m.run = run
    run.beh[m.s['id']] = m
    run.number_sprites()


def _remove(ses, m):
    """Host::RemAlpo from wherever it is (an area's list or a lair's)."""
    s = m.s
    for a in ses.areas:
        r = a.run
        if r is None:
            continue
        if any(q is s for q in r.area):
            if r.xstage is not None and r is ses.run:
                r.xstage.fix_stage(s)
            r.area_remove(s) if r is ses.run else r.area.remove(s)
        if r.beh.get(s['id']) is m and r is not ses.run:
            del r.beh[s['id']]
    v = s['vars']
    if v.get('host_pet') is not None:
        import hold
        hold.rem_alpo(ses.run, s)
    lair = v.pop('host_toy', None)
    if lair is not None:
        h = lair['vars'].get('hosted', [])
        h[:] = [q for q in h if q is not s]
        lair['xs_dirty'] = lair['xs_whole'] = True   # AlpoSprite::RemAlpoExtraCode 0x00522000


def init_pet_module(ses, reseed):
    """PetModule::InitPetModule 0x0056E390 after InitOberon: the 5 mice, then each one's global
    NewState(1)."""
    ses.mice = []
    for i in range(N_MICE):
        m = Mouse(ses, i)
        ses.mice.append(m)
        m.init_mouse_sprite(reseed)
    for m in ses.mice:
        m.global_new_state(GS_IN_HOLE)


def move_mice(ses, run):
    """Area::MoveMice 0x005286D0 (vslot 0xD8, RealGoToArea step 9): with lairs, every mouse of
    g_PetSpriteList (MiceMatch) into lair[(rand() >> 2) % n] (MoveAlpoInside)."""
    if getattr(run, 'user', None) is not None:       # Area_Editor's 0x1000F010
        run.user.move_mice(ses, run)
        return
    lairs = lair_list(run)
    if not lairs:
        return
    for m in ses.mice:
        lair = lairs[(ses.rng.rand() >> 2) % len(lairs)]
        move_into_lair(ses, m, lair)


# ------------------------------------------------------------------------------------------------
def _self_test():
    import oberon as OB
    ob = OB.Oberon(1, None, [], stage=None, now=946684800, reseed=1)
    assert len(ob.mice) == 5 and [m.roach for m in ob.mice] == [False, False, True, True, True]
    m = ob.mice[0]
    assert m.s['vars']['adj'][1] == 2 and m.s['vars']['adj'][0x24] == 100
    assert 40 <= m.s['vars']['adj'][8] <= 50 and 45 <= m.s['vars']['adj'][10] <= 55
    assert m.global_state() == GS_IN_HOLE and m.state == WAIT_IN_HOLE
    assert [b.get_val() for b in m.bio][0] == 100 and 30 <= m.bio[1].get_val() < 100
    assert angle_256(0, 1, -0x40) == -0x40 and angle_256(1, 0, -0x40) == 0
    assert angle_256(0, -1, -0x40) == 0x40
    assert normalize_vector(10, 0, 50) == (50, 0) and normalize_vector(0, 0, 9) == (0, 0)
    assert ftol_round(2.5) == 3 and ftol_round(-2.5) == -3 and ftol_round(2.4) == 2
    for _ in range(300):
        ob.timer_frame()
    fr = ob.find('Family Room').run
    hosted = [q for l in lair_list(fr) for q in l['vars'].get('hosted', [])]
    print('mice self-test: area', ob.current.name, 'states', [mm.state for mm in ob.mice],
          'in lairs', len(hosted))
    return 0


if __name__ == '__main__':
    sys.exit(_self_test())
