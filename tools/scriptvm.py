#!/usr/bin/env python3
"""ScriptSprite VM: the Python reference of the SCP behaviour-script interpreter (docs/reverse-engineering/scp.md).

  python tools/scriptvm.py LNZ --action N [N ...] [--frames K] [--seed S] [--loop] [--json]
  e.g. python tools/scriptvm.py res/Catz/Calico/LNZ/CA.lnz --action 5 --frames 40 --seed 7

Prints, per game tick, the BallState fields the VM set (the "next" BallState ScriptSprite+0x31B8,
the one ScriptSprite::Draw 0x0045C730 hands to XBallz::DisplayBallzFrame) plus the events the VM
raised for the rest of the game.  faithful/scriptvm.js mirrors this module function by function.

Object layout (ScriptSprite field = byte offset; names below carry the offset in a comment):
  stacks      [0x3400+4i] main stacks (mode 0: 6), [0x3418] current, [0x2d64] stack-list depth,
              [0x341c+4L] layer stacks (5), capacity 5000 (InitScriptSprite mode 0)
  BallStates  [0x3084] current (previous frame), [0x31b8] next (drawn); AdvanceToNextBallState
              0x00459210 copies next -> current and increments next+4 (the whisker tick)
  poses       [0x3016..0x3022] SCP header (numPoses, startPose, anyPose, numExtPoses),
              [0x3028] pose, [0x302c] pose at action start, [0x3030] action
  RNG         MSVCRT rand() (one global stream, `rng`) and the per-sprite ScriptRand table
              [0x33f4] (150 x rand()>>2, InitScriptSprite 0x004577AB) with index [0x2dc0]

Verbs that need the rest of the game (sounds, fudgers, head/eye tracking, other sprites, the
stage rect, alignment/throw requests, footstep cues) are recorded as events (see EVENT_VERBS);
their RNG draws and stack reads are reproduced exactly.

Environment stand-ins (class Env; all PORT:):
  sprites    GetSpritePtrFromGenericType 0x0052FBA0: token 1 = the cursor sprite (always there),
             2 = DAT_00643e2c (unknown, absent), 3 = the other pet (env.other_fn: the brain's
             GetOtherSuitablePet; its VM's dialog state, StopWaitingForOtherPet and
             SetLastScriptIndex are called through it; None when alone), >= 100 = the
             sprite with that session id in g_Oberon+0x4C (every AlpoSprite; env.alpo holds those
             the brain handed out with env.session_id).
  callbacks  PetSprite::HandleCallbacks 0x0051B250: 0 percentChance (real rand()), 1 CanISoundAdult
             (env.adult_fn, the brain's), 2 g_ShlGlobals+0x30 == 0 (env.shl_30: 1, the
             CShlGlobals ctor 0x00453735 value; 0 only in the screen saver).
  screen     lookAtRandomPt uses g_ShlGlobals+0x2ac..0x2b8 (env.screen(), default 0,0,640,480).
  fudgers    UpdateFudgers 0x00460A60 is not run: every fudger is treated as idle (InternalUpdate
             passes values through), so head/eye/lid/scale fields keep whatever the caller set.
  position   MoveFrameRect(Ball) / DoLocationClipping / SetDrawRect (the sprite's screen rect) are
             not modelled; only their effect on BallState.rot (CheckAlignment) is.
"""
import argparse
import copy
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, HERE)
import scp as scpmod  # noqa: E402
import lnz as lnzmod  # noqa: E402
from ballz import XApexError  # noqa: E402
from ballz_pose import XBallz, ball_state, norm_angle, tdiv, s16, COS, SIN  # noqa: E402
from render_ballz import MsvcRand  # noqa: E402

VB = 0x40000000                 # verb base
RAND = 0x4000002F               # rand2 token
END = 0x40000063                # endPos
DL_BASE = 100000                # downloaded actions' ids (0x186A0: [0x33ac][a - 100000])
NARGS = [v[0] for v in scpmod.VERBS]    # theVerbInfo 0x0061E630 nargs
LIBRARY = {1: ('Catz_4_Rez', 'CAT'), 2: ('Dogz_4_Rez', 'DOG')}
STACK_CAP = 5000                # InitScriptSprite mode 0
MAIN_STACKS, LAYER_STACKS = 6, 5
SCRIPT_RAND_N = 150             # [0x33f4] table size

# Verbs whose effect lives outside the VM: executed as events (args read exactly as the original).
EVENT_VERBS = {
    0x04: 'alignBallToPtSetup', 0x05: 'alignBallToPtGo', 0x07: 'alignFudgeBallToPtSetup',
    0x0A: 'debugCode', 0x0B: 'disableFudgeAim', 0x0C: 'disableSwing', 0x0D: 'doneTalking',
    0x0E: 'doneTalking', 0x0F: 'enableFudgeAim', 0x10: 'enableSwing', 0x17: 'lookAtLocation',
    0x18: 'lookAtLocationEyes', 0x19: 'lookAtRandomPt', 0x1A: 'lookAtRandomPtEyes', 0x1B: 'lookAtSprite',
    0x1C: 'lookAtSpriteEyes', 0x1D: 'lookAtUser', 0x1E: 'lookFoward', 0x1F: 'lookFowardEyes',
    0x30: 'resetFudger', 0x31: 'resumeFudging', 0x37: 'setFudgeAimDefaults', 0x38: 'setFudgerDrift',
    0x39: 'setFudgerRate', 0x3A: 'setFudgerTarget', 0x3B: 'setFudgerNow', 0x43: 'soundEmptyQueue',
    0x44: 'soundLoop', 0x45: 'soundSetPan', 0x46: 'soundPlay', 0x4B: 'soundQueue',
    0x50: 'soundSetPitch', 0x51: 'soundSetPitch', 0x52: 'soundSetVolume', 0x54: 'startListening',
    0x5B: 'stopFudging', 0x5C: 'suspendFudging', 0x61: 'targetSprite', 0x62: 'throwMe',
}


def cmod(a, b):
    """C '%' (truncating): the sign follows the dividend."""
    r = abs(a) % abs(b)
    return r if a >= 0 else -r


def u32(v):
    return v & 0xFFFFFFFF


def s32(v):
    v &= 0xFFFFFFFF
    return v - (1 << 32) if v & 0x80000000 else v


# ---------------------------------------------------------------------------------------- Stack


class Stack:
    """class Stack 0x00468960 (vftable 0x0059A26C).  data keeps stale words past count, as the
    original's fixed buffer does (a read past the end sees them)."""

    def __init__(self, cap):
        self.data = [0] * cap          # +0x9c
        self.count = 0                 # +0x90
        self.cursor = 0                # +0x98
        self.saves = [0] * 11          # +0x5c + 4*depth (saved cursors)
        self.sdepth = 0                # +0x84
        self.pose = -1                 # +0x88 (PushStackList; Stack::Stack 0x00468960: -1)
        self.action = -1               # +0x8c

    def empty(self):
        return self.count <= self.cursor

    def read(self, rng):
        """The inlined 'next element' pattern: rand2 token -> ResolveRand, else cursor++."""
        v = self.data[self.cursor]
        if v == RAND:
            return self.resolve_rand(rng)
        self.cursor += 1
        return v

    def resolve_rand(self, rng):
        """Stack::ResolveRand 0x00468B50: r = hi-lo+1; r < 0 -> hi + (rand()>>2) % r (C '%')."""
        c = self.cursor
        lo, hi = self.data[c + 1], self.data[c + 2]
        self.cursor = c + 3
        r = hi - lo + 1
        if r < 0:
            return hi + cmod(rng.rand() >> 2, r)
        if r < 1:
            r = 1
        return lo + cmod(rng.rand() >> 2, r)

    def skip(self, n):
        """Stack::Skip 0x00468B10: rand2 tokens count as one argument (3 longs), no rand()."""
        while n > 0:
            c = self.cursor
            v = self.data[c]
            self.cursor = c + 1
            if v == RAND:
                self.cursor = c + 3
            n -= 1

    def compress(self):
        """Stack::Compress 0x00468BC0: move the unread elements to the front."""
        c = self.cursor
        if c != 0:
            n = self.count - c
            for i in range(n):
                self.data[i] = self.data[c + i]
            self.cursor = 0
            self.count -= c

    def append(self, v):
        self.data[self.count] = v
        self.count += 1

    def insert_element(self, val, pos):
        """Stack::InsertElement 0x00468D00."""
        n = self.count - pos
        self.data[pos + 1:pos + 1 + n] = self.data[pos:pos + n]
        self.data[pos] = val
        self.count += 1

    def push_cursor(self):
        self.sdepth += 1
        self.saves[self.sdepth] = self.cursor

    def pop_cursor(self):
        self.cursor = self.saves[self.sdepth]
        self.sdepth -= 1


# ---------------------------------------------------------------------------------------- environment


class Env:
    """What the VM asks the rest of the game.  PORT: stand-ins, see the module docstring."""

    def __init__(self, rng):
        self.rng = rng                         # the global MSVCRT rand() stream
        self.screen = lambda: (0, 0, 640, 480)         # PORT: g_ShlGlobals+0x2ac..0x2b8 (left, top, right, bottom)
        self.can_sound_adult = None            # PetSprite::CanISoundAdult 0x0051B2A0: None asks adult_fn, a
        self.adult_fn = None                   # pet's brain (petbrain.can_i_sound_adult); PORT: neither: false
        self.shl_30 = 1                        # g_ShlGlobals+0x30 (CShlGlobals ctor 0x00453735; 0 = screen saver)
        self.sprites = {1: 'cursor'}           # PORT: token -> sprite (only the cursor exists)
        # token 3: GetSpritePtrFromGenericType -> CharacterSprite::GetOtherSuitablePet 0x00531EA0
        # (vslot 0x428), asked again at every use; the brain installs it (other_fn), else alone
        self.other_fn = None
        self.env_saved = 0                     # [0x32ec] (simulation in progress)
        # g_Oberon+0x4C (0x00643B0C, labelled g_PetSpriteList): Oberon::AddAlpo 0x0054A3D0 appends
        # every AlpoSprite to it (toys, the cursor, the pets' Sprite_Util point targets, pets).
        # PORT: only the sprites the brain hands to the VM by session id are in it (session_id()).
        self.alpo = {}                         # session id (AlpoSprite +0x3698) -> sprite
        self.alpo_ids = {}                     # id(sprite) -> session id
        self.next_session_id = 0x7000          # PORT: made-up ids (the exe's GetNewSessionID: >= 100)

    def session_id(self, sp, sid=None):
        """The session id (word AlpoSprite +0x3698) of `sp` as GetSpritePtrFromGenericType finds it.
        `sid`: the sprite's own id when the port knows it; otherwise one is made up on first use."""
        k = id(sp)
        if k in self.alpo_ids:
            return self.alpo_ids[k]
        if sid is None or sid < 100 or sid in self.alpo:
            while self.next_session_id in self.alpo:
                self.next_session_id += 1
            sid = self.next_session_id
            self.next_session_id += 1
        self.alpo[sid] = sp
        self.alpo_ids[k] = sid
        return sid

    @property
    def other_pet(self):
        """Token 3: GetOtherSuitablePet (vslot 0x428) through env.other_fn; None when alone."""
        return self.other_fn() if self.other_fn is not None else None

    def sprite(self, token):
        """CharacterSprite::GetSpritePtrFromGenericType 0x0052FBA0: >= 100 the sprite of
        g_Oberon+0x4C whose session id (+0x3698) is `token`; 1 cursor, 2 case, 3 other pet."""
        if token >= 100:
            return self.alpo.get(token, self.sprites.get(token))
        if token == 3:
            return self.other_pet
        return self.sprites.get(token) if 0 <= token < 100 and token != 0 else None


# ---------------------------------------------------------------------------------------- frame data


class FrameData:
    """The XBallz/XBallzData queries the VM makes (raw frames loaded with ModifyRawBallzData)."""

    def __init__(self, xb):
        self.xb = xb
        self.nb = xb.nb                                  # XBallzData+0x150
        self.lnz_num_ballz = xb.L.numBallz               # Linez+0x08
        self.default_glue = xb.L.defaultGlueBall         # Linez+0x322C

    def flags(self, f):
        """GetRawFramePtr(f)+0xC (u16): bit 0x1 start of a sequence, bit 0x2 end."""
        return self.xb.raw_frame(f)['hdr'][6] & 0xFFFF

    def check_alignment(self, f1, f2):
        """XBallzData::CheckAlignment 0x00427F60."""
        return self.xb.check_alignment(f1, f2)

    def get_alignment(self, f):
        """XBallzData::GetAlignment 0x00427DE0: 9999 (none) -> 0; a mouse's or a toy's frames keep the
        table's 9998 (not computed: ModifyRawBallzData fills it for cats and dogs only)."""
        self.xb.raw_frame(f)
        a = self.xb.align.get(f, 9998)
        return 0 if a == 9999 else a

    def raw_offset(self, f1, f2, ball):
        """XBallz::GetRawOffset 0x0042A9F0: ball of f1 minus ball of f2 rotated by the alignment."""
        A = self.xb.raw_frame(f1)['balls'][ball]
        B = self.xb.raw_frame(f2)['balls'][ball]
        ang = norm_angle(self.check_alignment(f1, f2))
        bx, by, bz = B[0], B[1], B[2]
        if ang:
            c, s = COS[ang], SIN[ang]
            bz, bx = s16((c * B[2] - s * B[0]) >> 8), s16((B[2] * s + c * B[0]) >> 8)
        return [A[0] - bx, A[1] - by, A[2] - bz]


# ---------------------------------------------------------------------------------------- the VM


def other_vm(sp):
    """The ScriptSprite of the pet sprite `sp` (a scene sprite dict of a petsprite.PetSprite), or
    None."""
    p = sp.get('pet') if isinstance(sp, dict) else None
    return getattr(p, 'vm', None)


class ScriptSprite:
    def __init__(self, frames, env):
        self.fd = frames
        self.env = env
        self.rng = env.rng
        self.events = []
        # The sprite's screen rect (tools/petsprite.py, docs/reverse-engineering/pet_sprite.md): None = not modelled,
        # else an object with get_draw_rect / move_frame_rect / move_frame_rect_ball /
        # location_clipping / set_draw_rect, called where PopScript calls them.
        self.sprite = None
        # ScriptSprite::ScriptSprite 0x004566F0
        self.hdr = [0, -12, -11, 0]          # [0x3016] numPoses, [0x301a] startPose, [0x301e] anyPose, [0x3022] numExt
        self.pose = -12                      # [0x3028]
        self.start_pose = -12                # [0x302c]
        self.action = -1                     # [0x3030]
        self.layer_base = [-1] * LAYER_STACKS     # [0x2d68+4L]
        self.layer_action = [-1] * LAYER_STACKS   # [0x2d7c+4L]
        self.layer_repeat = [0] * LAYER_STACKS    # [0x2d90+4L]
        self.layer_cond = [-1] * LAYER_STACKS     # [0x2da4+4L]
        self.layer_rot = [0] * LAYER_STACKS       # [0x2db8+L] suspendLayerRotation flags
        self.head_track_acuteness = 0x18     # [0x303c]
        self.head_track_default = 0x18       # [0x3040]
        self.head_track_mode = 0             # [0x3044]
        self.reverse_head_track = 0          # [0x3048]
        self.track_eyes_only = 0             # [0x3034]
        self.tracked = None                  # [0x3384] lookAtSprite
        self.target = None                   # [0x3374] targetSprite
        self.target_args = [0, 0, 4]         # [0x305c/60/64]
        self.swing = None                    # [0x3364]
        self.align_pending = 0               # [0x2d60] alignScripts
        self.align_request = 0               # [0x2dc4]
        self.align_setup = 0                 # [0x2dc5]
        self.align_args = [0, 0, 0]          # [0x2dc8/cc/d0]
        self.dl_remove = 0                   # [0x3389] remove-download-action request
        self.dl_safe = 1                     # [0x3388] the last action done was safe (ctor 0x00456B36: 1)
        self.dl_count = 0                    # [0x338c] downloaded actions appended (100000 + i)
        self.dl_pool = []                    # [0x3390] the downloaded file's pool ([0x3394] count)
        self.dl_actions = []                 # [0x33ac] downloaded records, those of an unloaded file too
        self.dl_size = 0                     # [0x33b0] their number: 0 once unloaded
        self.dl_matrix = {}                  # [0x33d4] / [0x33e0] the ext transition matrices
        self.actions_backup = []             # [0x33b8] LoadScripts' copy of the base records
        self.loop_depth = 0                  # [0x2fc0]
        self.loop_count = [0] * 12           # [0x2f98+4d]
        self.loop_start = [0] * 12           # [0x2fc4+4d]
        self.loop_cond = [-1] * 12           # [0x2fec+4d]
        self.depth = 0                       # [0x2d64]
        self.suppress = 0                    # [0x3015] SupressNextAutoTransition
        self.f3014 = 0                       # [0x3014]
        self.f214 = 0                        # [0x214]
        self.dialog = 0                      # [0x1d8]
        self.frames_played = 0               # [0x2f94]
        self.glue_2f88 = -1                  # [0x2f88] glue for the reset-blend list
        self.motion_frame = -1               # [0x2f8c]
        self.motion_scale = 0                # [0x2f90]
        self.pivot = -2                      # [0x304c]
        self.rb_n = 0                        # [0x2df0] reset-blend list count
        self.rb_i = 0                        # [0x2df4]
        self.rb_list = [0] * 100             # [0x2df8]
        self.cue_main = 0                    # [0x3068]
        self.cue_layer = 0                   # [0x306c]
        self.advanced = 0                    # [0x2d49]
        self.changed = 0                     # [0x2d48]
        self.wait_save = [0, 0, 0]           # [0x3050/54/58]
        self.last_tick = -1                  # PetSprite [0x3e1c]  PORT: initial value not traced
        self.script_rand = []                # [0x33f4]
        self.script_rand_idx = 0             # [0x2dc0]
        self.last_script = []                # [0x33fc]
        self.stacks = [Stack(STACK_CAP) for _ in range(MAIN_STACKS)]   # [0x3400+4i]
        self.layers = [Stack(STACK_CAP) for _ in range(LAYER_STACKS)]  # [0x341c+4L]
        self.cur = self.stacks[0]            # [0x3418]
        self.cbs = ball_state(pivot=-2, tick=0, heading=0)   # [0x3084]
        self.nbs = ball_state(pivot=-2, tick=0, heading=0)   # [0x31b8]
        self.actions = []
        self.pool = []
        self.matrix = {}
        self.fudge = None                    # tools/petfudge.py PetFudge: the 59 fudgers (+0x1E0)
        self.sounded = None                  # called when a script plays a sound (tools/petsprite.py): XSoundPlay at 0x004608F2, at once

    # [0x214] is byte +0x34 (aim off) of the rotation fudger +0x1E0: actionDone (0x0045DB6C) and the
    # brain's states write it; with the fudgers wired (petfudge) it is that fudger's field.
    @property
    def f214(self):
        fu = self.__dict__.get('fudge')
        return fu.fudgers[0].aim_off if fu is not None else self.__dict__.get('_f214', 0)

    @f214.setter
    def f214(self, v):
        fu = self.__dict__.get('fudge')
        if fu is not None:
            fu.fudgers[0].aim_off = v
        else:
            self.__dict__['_f214'] = v

    # ------------------------------------------------------------------ helpers
    def ev(self, *a):
        self.events.append(list(a))
        if self.fudge is not None:
            self.fudge.vm_event(a)               # applied where the verb runs (tools/petfudge.py)

    def rec(self, a):
        """The record of action a as PushStoredAction & co. index it: a < the base count ([0x33a4])
        -> [0x33a0][a], else [0x33ac][a - 100000] (no bounds check in the original: an action still
        running when its file is unloaded finds its record as it was)."""
        if 0 <= a < len(self.actions):
            return self.actions[a]
        k = a - DL_BASE
        if 0 <= k < len(self.dl_actions) and self.dl_actions[k] is not None:
            return self.dl_actions[k]
        raise IndexError('action %d not in the table (downloaded actions are not loaded)' % a)

    def pool_of(self, r):
        """PushStoredAction / PushLayeredAction's pool: the record's +0x1A (downloaded) -> [0x3390],
        else [0x33c4]."""
        return self.dl_pool if r.downloaded else self.pool

    def read(self):
        return self.cur.read(self.rng)

    def script_rand_next(self):
        """ScriptRand 0x00457E70 (inlined): if idx > 149 idx = 0; return table[idx++]."""
        if self.script_rand_idx > SCRIPT_RAND_N - 1:
            self.script_rand_idx = 0
        v = self.script_rand[self.script_rand_idx]
        self.script_rand_idx += 1
        return v

    def get_glue_ball(self, b):
        """GetGlueBall 0x00459280."""
        if b < 0 or b >= self.fd.lnz_num_ballz:
            b = self.fd.default_glue
        return b

    @staticmethod
    def clear_ball_state(st):
        """BallState::Clear 0x004267D0: zero-fill, +0xA0 = -2."""
        fresh = ball_state(pivot=-2, tick=0, heading=0)
        for k in list(st.keys()):
            if k not in fresh:
                del st[k]
        st.update(fresh)

    @property
    def look_mode(self):
        """[0x3240]: the next BallState's +0x88."""
        return self.nbs['look_mode']

    @look_mode.setter
    def look_mode(self, v):
        self.nbs['look_mode'] = v

    def advance_to_next_ball_state(self, inc):
        """AdvanceToNextBallState 0x00459210 (vslot 0x120)."""
        keys = [k for k in self.nbs if k not in ('heading', 'bounds')]        # (bytes 0..0xE3)
        self.changed = int(any(self.cbs.get(k) != self.nbs[k] for k in keys))
        self.cbs = _copy_bs(self.nbs)
        self.advanced = 1
        if inc:
            self.nbs['tick'] += 1

    # ------------------------------------------------------------------ init / load
    def init_script_sprite(self):
        """InitScriptSprite 0x00457710 (mode 0): clear both BallStates, fill the ScriptRand table."""
        self.frames_played = 0
        self.clear_ball_state(self.cbs)
        self.clear_ball_state(self.nbs)
        self.advanced = 1
        self.script_rand = [self.rng.rand() >> 2 for _ in range(SCRIPT_RAND_N)]   # 0x004577AB

    def load_scripts(self, scp):
        """LoadScripts 0x004584C0 on an already merged ScpFile (tools/scp.py merge = the child-file
        merge at 0x004587D6..0x00458ADE)."""
        self.script_rand_idx = cmod(self.rng.rand() >> 2, SCRIPT_RAND_N)
        self.loop_cond = [-1] * 12
        self.layer_cond = [-1] * LAYER_STACKS
        self.hdr = list(scp.header)
        self.actions = scp.actions
        self.pool = scp.pool
        self.matrix, dups = scpmod.transitions(scp)
        for ai, k, first in dups:
            self.ev('log', 'action %d is the duplicate' % ai)
        self.reset_stack(2, 5)
        self.action = -1
        self.pose = self.start_pose = self.hdr[1]
        self.swing = None
        self.head_track_mode = 0
        self.last_script = [-1] * len(self.actions)
        self.reset_params()
        self.actions_backup = list(self.actions)            # [0x33b8] (restored by UnloadDownloadedScripts)

    # ------------------------------------------------------------------ downloaded scripts
    def load_downloaded_scripts(self, scp, load_frames=None):
        """ScriptSprite::LoadDownloadedScripts 0x00457EA0 (name, loadFrames, XLibraryList): a toy's
        extra actions (the Music Box's _CAT_MBOX_H1 / _DOG_MBOX_H1).  UnloadDownloadedScripts
        first; then in a try: loadFrames -> XBallzDataBase::LoadDownloadedFrames 0x00428B40
        (`load_frames()`, raising); the .scp resource (`scp`: the parsed file, None = not found:
        thrown) with its signature strcmp'd; of its header only numExt (hdr[3]) is kept, at
        [0x33f0] and [0x3022]; [0x33ac] resized to the record count; the ext matrices emptied.
        Each record (downloaded = 1): from != to and a transition -> its matrix cell (base x base
        in [0x33c8], else the ext ones) = 100000 + [0x338c] (before any increment); id < the
        base count -> it replaces that base action; else [0x33ac][[0x338c]++] = it.  The pool ->
        [0x3390].  The catch (0x00458352): the XMemory deleted, UnloadDownloadedScripts,
        theirError -> lastClearedError.  -> [0x338c] > 0."""
        self.unload_downloaded_scripts()
        try:
            if load_frames is not None:
                load_frames()
            if scp is None:
                raise FileNotFoundError('downloaded scripts')      # XReallyLoadFromResource's error 4
            n_base = len(self.actions_backup)
            self.hdr[3] = scp.header[3]
            # Resize 0x0045CE60 from 0: its records zeroed; those past them stay unless the block had to grow
            n = len(scp.actions)
            self.dl_actions = [None] * n + self.dl_actions[n:]
            self.dl_size = n
            self.dl_matrix = {}
            for r0 in scp.actions:
                r = copy.copy(r0)
                r.downloaded = 1
                if r.from_pose != r.to_pose and r.is_transition:
                    v = DL_BASE + self.dl_count
                    if r.from_pose < self.hdr[0] and r.to_pose < self.hdr[0]:
                        self.matrix = dict(self.matrix)            # (the ScpFile's own is shared)
                        self.matrix[(r.from_pose, r.to_pose)] = v  # not restored by the unload
                    else:
                        self.dl_matrix[(r.from_pose, r.to_pose)] = v
                if r.id < n_base:
                    self.actions[r.id] = r                 # (the unload above made it a copy)
                else:
                    self.dl_actions[self.dl_count] = r
                    self.dl_count += 1
            self.dl_pool = scp.pool
        except (XApexError, FileNotFoundError, ValueError) as e:
            self.ev('log', 'LoadDownloadedScripts failed: %s' % e)
            self.unload_downloaded_scripts()
        return self.dl_count > 0

    def unload_downloaded_scripts(self):
        """ScriptSprite::UnloadDownloadedScripts 0x004583B0: [0x3389] = 0, [0x338c] = 0, the dl
        pool count 0, the ext matrices emptied, [0x33f0] = [0x3022] = 0; with base actions the
        records restored from [0x33b8] and [0x33ac]'s count = 0; the XBallzData +0x17c deleted;
        cbs's frame 0 unless a library holds it, nbs's frame = cbs's unless one holds it.
        Of the records and the pool only the counts become 0 (SetNull 0x0045CF30; [0x3394] at
        0x004583CD), the memory stays: rec, pool_of."""
        self.dl_remove = 0
        self.dl_count = 0
        self.dl_matrix = {}
        self.hdr[3] = 0
        if self.actions_backup:
            self.actions = list(self.actions_backup)
            self.dl_size = 0
        xb = getattr(self.fd, 'xb', None)
        if xb is not None and hasattr(xb, 'real_data'):
            if getattr(xb, 'dl_lib', None) is not None:
                xb.unload_downloaded_frames()
            if xb.real_data(self.cbs.get('frame', 0)) is None:
                self.cbs['frame'] = 0
            if xb.real_data(self.nbs.get('frame', 0)) is None:
                self.nbs['frame'] = self.cbs['frame']

    def _dl_frame(self, f):
        """_GetRealData(f, 0) == XBallzData+0x17c (False without one)."""
        xb = getattr(self.fd, 'xb', None)
        lib = getattr(xb, 'dl_lib', None)
        return lib is not None and xb.real_data(f) is lib

    def reset_params(self):
        """ResetParams 0x00459900 (vslot 0x88)."""
        self.loop_depth = 0
        self.target = None
        self.tracked = None
        self.suppress = 0
        self.depth = 0
        self.cur = self.stacks[0]
        self.cur.cursor = self.cur.count = 0
        self.head_track_acuteness = self.head_track_default
        self.look_mode = 1
        self.track_eyes_only = 0
        self.ev('setEyesTarget', None)
        self.align_request = self.align_setup = 0
        self.ev('fudgers.resetAll')
        self.target_args[2] = 4
        self.f3014 = 1
        self.nbs['blend_frame'] = -1
        self.nbs['blend_pct'] = 0
        self.rb_n = self.rb_i = 0
        self.glue_2f88 = -1
        self.motion_frame = -1
        self.motion_scale = 0
        self.dialog = 0
        self.pivot = -2

    # ------------------------------------------------------------------ transitions
    def cell(self, a, b):
        """TransitionCell 0x0045CD20 (0 = empty): base x base in [0x33c8], else the ext matrices."""
        if (a >= self.hdr[0] or b >= self.hdr[0]) and self.dl_matrix:
            v = self.dl_matrix.get((a, b))
            if v is not None:
                return v
        return self.matrix.get((a, b), 0)

    def _pose_iter(self):
        n, e = self.hdr[0], self.hdr[3]
        lim = 20000 + e if e >= 1 else n
        p = 0
        while p < lim:
            yield p
            p += 1
            if p == n:
                p = 20000

    def _chain(self, a, b):
        return self.rec(a).to_pose == self.rec(b).from_pose

    def build_transition(self, frm, to):
        """BuildTransition 0x0045A3C0 -> list of up to 5 actions or None (loop order matters)."""
        c = self.cell
        if c(frm, to):
            return [c(frm, to)]
        for p in self._pose_iter():
            if c(frm, p) and c(p, to) and self._chain(c(frm, p), c(p, to)):
                return [c(frm, p), c(p, to)]
        for p1 in self._pose_iter():
            if not c(frm, p1):
                continue
            for p2 in self._pose_iter():
                if c(p2, to) and self._chain(c(frm, p1), c(p1, p2)) and self._chain(c(p1, p2), c(p2, to)):
                    return [c(frm, p1), c(p1, p2), c(p2, to)]
        for p1 in self._pose_iter():
            if not c(frm, p1):
                continue
            for p3 in self._pose_iter():
                if not c(p3, to):
                    continue
                for p2 in self._pose_iter():
                    if (c(p1, p2) and self._chain(c(frm, p1), c(p1, p2)) and self._chain(c(p1, p2), c(p2, p3))
                            and self._chain(c(p2, p3), c(p3, to))):
                        self.ev('log', 'OPTIMIZATION: Just did a 3-deep search')
                        return [c(frm, p1), c(p1, p2), c(p2, p3), c(p3, to)]
        for p1 in self._pose_iter():
            if not c(frm, p1):
                continue
            for p4 in self._pose_iter():
                if not c(p4, to):
                    continue
                for p2 in self._pose_iter():
                    if not c(p1, p2):
                        continue
                    for p3 in self._pose_iter():
                        if (c(p2, p3) and self._chain(c(frm, p1), c(p1, p2)) and self._chain(c(p1, p2), c(p2, p3))
                                and self._chain(c(p2, p3), c(p3, p4)) and self._chain(c(p3, p4), c(p4, to))):
                            self.ev('log', 'OPTIMIZATION: Just did a 4-deep search')
                            return [c(frm, p1), c(p1, p2), c(p2, p3), c(p3, p4), c(p4, to)]
        self.ev('log', 'OPTIMIZATION: Failed to find transition')
        return None

    def push_transition_to_neutral_pos(self, target):
        """PushTransitionToNeutralPos 0x0045AEE0."""
        cur = self.pose
        any_pose, start = self.hdr[2], self.hdr[1]
        if target == cur or self.suppress or target == any_pose or cur == any_pose:
            return False
        if target == start or cur == start:
            self.pose = start
            return False
        out = self.build_transition(cur, target)
        if out is None:
            self.ev('log', 'WARNING: no transition for %d to %d' % (self.pose, target))
            out = []
        for a in out:
            if a < 0:
                break
            self.push_stored_action(a, -1)
        return True

    def push_transition_to_action(self, a):
        """PushTransitionToAction 0x0045AFE0."""
        return self.push_transition_to_neutral_pos(self.rec(a).from_pose)

    # ------------------------------------------------------------------ pushing
    def push_script(self, arr, pos, count, stack):
        """PushScript 0x0045BBC0 (vslot 0xA4): copy until endPos, expanding the sequence verbs
        (their rand2 args resolved with ScriptRand)."""
        stack.compress()
        while True:
            v = arr[pos]
            pos += 1
            if v == END:
                return
            if v == 0x40000033:                      # sequence a b
                a, pos = self._seq_arg(arr, pos)
                b, pos = self._seq_arg(arr, pos)
                if b < a:
                    while True:
                        stack.append(a)
                        a -= 1
                        if not b <= a:
                            break
                else:
                    while True:
                        stack.append(a)
                        a += 1
                        if not a <= b:
                            break
            elif v == 0x40000034:                    # sequenceToEnd a
                a, pos = self._seq_arg(arr, pos)
                a -= 1
                while True:
                    a += 1
                    stack.append(a)
                    if self.fd.flags(a) & 2:
                        break
            elif v == 0x40000035:                    # sequenceToStart a
                a, pos = self._seq_arg(arr, pos)
                a += 1
                while True:
                    a -= 1
                    stack.append(a)
                    if self.fd.flags(a) & 1:
                        break
            else:
                stack.append(v)
            count -= 1
            if count == 0:
                return

    def _seq_arg(self, arr, pos):
        v = arr[pos]
        if v == RAND:
            lo, hi = arr[pos + 1], arr[pos + 2]
            r = hi - lo + 1
            if r < 1:
                r = 1
            return cmod(self.script_rand_next(), r) + lo, pos + 3
        return v, pos + 1

    def push_script_elements(self, *elems):
        """PushScriptElements 0x0045BEE0 (vslot 0x90): up to 30 longs, endPos-terminated."""
        arr = list(elems)
        if arr[-1] != END:
            arr.append(END)
        self.push_script(arr, 0, len(arr), self.cur)

    def push_stored_action(self, a, idx):
        """PushStoredAction 0x0045B400 (vslot 0xAC) -> the script index used."""
        if not self.pool:
            return -1
        r = self.rec(a)
        if idx == -1:
            idx = self.script_rand_next()
        k = cmod(idx, r.n_scripts)
        pool = self.pool_of(r)
        p = r.pool_off
        for _ in range(max(0, k)):
            p += pool[p]
        self.push_transition_to_neutral_pos(r.from_pose)
        self.push_script_elements(0x40000002, a, END)
        self.push_script(pool, p + 1, 0, self.cur)
        self.push_script_elements(0x40000003, 0x40000001, END)
        if r.to_pose != self.hdr[2]:
            self.suppress = 0
            self.pose = r.to_pose
        return k

    def push_layered_action(self, a, idx, repeat, layer, base):
        """PushLayeredAction 0x0045B230 (vslot 0xB8)."""
        if not self.pool or repeat == 0:
            return
        self.layer_repeat[layer] = repeat
        self.layer_action[layer] = a
        r = self.rec(a)
        if idx == -1:
            idx = self.script_rand_next()
        k = cmod(idx, r.n_scripts)
        pool = self.pool_of(r)
        p = r.pool_off
        for _ in range(max(0, k)):
            p += pool[p]
        saved = self.cur
        self.cur = self.layers[layer]
        self.push_script_elements(0x4000003E, base, layer, END)
        self.cur = saved
        self.push_script(pool, p + 1, 0, self.layers[layer])
        if self.layer_base[layer] < 0:
            self.layer_base[layer] = 0

    def layered_frames_remaining(self, layer):
        """GetLayeredFramesRemaining 0x0045B0F0 (vslot 0x94): 1 if a frame is still ahead on the
        layer's stack (rand tokens on the way are resolved: rand() is drawn), else 0."""
        st = self.layers[layer]
        if not st.count > st.cursor:
            return 0
        res = 0
        st.push_cursor()
        while True:
            v = st.read(self.rng)
            if v < VB:
                res = 1
                break
            st.skip(NARGS[v - VB])
            if not st.count > st.cursor:
                break
        st.pop_cursor()
        return res

    def reset_layered_action(self, layer):
        """ResetLayeredAction 0x0045B1F0 (vslot 0xB4): +0x326C is the next BallState's
        diff_a, so the layer's last pose goes at once."""
        st = self.layers[layer]
        st.cursor = st.count = 0
        self.layer_base[layer] = self.nbs['diff_a'][layer] = -1
        self.layer_repeat[layer] = 0
        self.layer_rot[layer] = 0

    def push_stack_list(self):
        """PushStackList 0x0045A360 (vslot 0x130)."""
        self.cur.pose = self.pose
        self.cur.action = self.action
        self.depth += 1
        if self.depth >= MAIN_STACKS:
            raise RuntimeError('stack list overflow')
        self.cur = self.stacks[self.depth]
        self.cur.cursor = 0
        self.cur.count = 0
        self.pose = self.start_pose

    def pop_stack_list(self):
        """PopStackList 0x0045A320 (vslot 0x12C)."""
        self.depth -= 1
        self.cur = self.stacks[self.depth]
        self.pose = self.cur.pose
        self.action = self.cur.action

    def set_last_script_index(self, a, k):
        """SetLastScriptIndex 0x004591F0."""
        if a < len(self.actions):
            self.last_script[a] = k

    def stop_waiting_for_other_pet(self, other):
        """ScriptSprite::StopWaitingForOtherPet 0x00459A40 (vslot 0xA0)(the pet that stops it; not
        read).  Dialog state 2 / 3 -> 1, 4 -> 2, else (0, 1, > 4) nothing.  Then, an action playing
        ([0x3030] >= 0): the reset-blend list is refilled from the current stack (cursor saved and
        restored): [0x2df0] = [0x2df4] = 0; while elements remain: actionDone (0x40000001) or
        interruptionsEnable (0x40000016) ends the scan, another verb is skipped with its
        arguments, a frame is appended (at most 100); rand tokens are resolved (rand() drawn);
        [0x2df0] capped at 5.  Then the wait loop the startBlockDialogSynch / startBlockListen left
        in [0x3050/54] is cut: depth [0x2d64] = [0x3050] + 1, its stack emptied (cursor = count
        = 0), [0x3030] = that stack's action (+0x8c), PushScriptElements(actionDone) and
        (glueScripts), and the stack at [0x3050] resumes at [0x3054] (after the loop's endBlock).
        The loop depth [0x2fc0] is left as it is."""
        d = self.dialog
        if d < 2:
            return
        if d <= 3:
            self.dialog = 1
        elif d == 4:
            self.dialog = 2
        else:
            return
        if self.action >= 0:
            st = self.cur
            st.push_cursor()
            self.rb_n = 0
            self.rb_i = 0
            while st.count > st.cursor:
                w = st.read(self.rng)
                if w in (0x40000001, 0x40000016):
                    break
                if w >= VB:
                    st.skip(NARGS[w - VB])
                elif self.rb_n < 100:
                    self.rb_list[self.rb_n] = w
                    self.rb_n += 1
            st.pop_cursor()
            if self.rb_n > 5:
                self.rb_n = 5
        d = self.wait_save[0] + 1
        self.depth = d
        self.cur = self.stacks[d]
        self.cur.cursor = 0
        self.cur.count = 0
        self.action = self.cur.action
        self.push_script_elements(0x40000001, END)
        self.push_script_elements(0x40000013, END)
        self.stacks[d - 1].cursor = self.wait_save[1]

    # ------------------------------------------------------------------ stack scans
    def skip_to_end_of_loop(self, st):
        """SkipToEndOfLoop 0x0045C8B0 (startBlockListen 0x5A is not counted: quirk). [ORIG-BUG OB-44]"""
        nest = 0
        while True:
            v = st.read(self.rng)
            if v in (0x40000011, 0x40000012):
                if nest == 0:
                    return
                nest -= 1
            if v in (0x40000055, 0x40000057, 0x40000056, 0x40000059, 0x40000058):
                nest += 1
            if v >= VB:
                st.skip(NARGS[v - VB])
            if st.count <= st.cursor:
                return

    def walk_frames_backwards(self, st, k):
        """WalkFramesBackwards 0x0045C7A0: position after the k-th last frame (0 if fewer)."""
        buf = [0] * k
        st.push_cursor()
        st.cursor = 0
        while st.count > st.cursor:
            v = st.read(self.rng)
            if v >= VB:
                st.skip(NARGS[v - VB])
            else:
                buf[1:] = buf[:-1]
                buf[0] = st.cursor
        st.pop_cursor()
        return buf[k - 1]

    def get_num_frames_remaining(self):
        """GetNumFramesRemainingInCurAction 0x0045B030 (vslot 0x98)."""
        n = 0
        st = self.cur
        st.push_cursor()
        while st.cursor < st.count:
            v = st.read(self.rng)
            if v == 0x40000001:
                break
            if v < VB:
                n += 1
            else:
                st.skip(NARGS[v - VB])
        st.pop_cursor()
        return n

    # ------------------------------------------------------------------ ResetStack
    def reset_stack(self, kind, keep):
        """PetSprite::ResetStack 0x0051C900 (Fudger +0x1828 reset) -> ScriptSprite::ResetStack 0x00459310."""
        self.ev('fudger.reset', 0x1828)
        self.loop_depth = 0
        self.dialog = 0
        if kind == 0:
            st = self.cur
            st.push_cursor()
            while True:
                v = st.read(self.rng)
                if v in (0x40000001, 0x40000016):
                    break
                if v >= VB:
                    st.skip(NARGS[v - VB])
                if not st.cursor < st.count:
                    break
            end = st.cursor
            st.pop_cursor()
            st.count = end
            st.compress()
            if self.depth != 0:
                self.stacks[self.depth], self.stacks[0] = self.stacks[0], self.stacks[self.depth]
                self.depth = 0
                self.cur = self.stacks[0]
            a = self.action
            self.pose = self.start_pose if a < 0 else self.rec(a).to_pose
            self.push_script_elements(0x4000000B, 0, 0x40000032, -1, 0x40000003, END)
            return
        if kind == 1:
            a = self.action
            graceful_ok = (a >= 0 and self.rec(a).is_transition != 0) or not self.f3014
            if graceful_ok and self.frames_played > 1:
                self.reset_stack(0, 5)
                return
        elif kind != 2:
            return
        self.nbs['blend_frame'] = -1
        self.nbs['blend_pct'] = 0
        if self.action < 0:
            self.pose = self.start_pose
        else:
            st = self.cur
            st.push_cursor()
            self.rb_n = self.rb_i = 0
            pending = 0
            while st.cursor < st.count:
                v = st.read(self.rng)
                if v in (0x40000001, 0x40000016):
                    break
                if v < VB:
                    if self.rb_n < 100:
                        self.rb_list[self.rb_n] = v
                        self.rb_n += 1
                    pending += 1
                else:
                    st.skip(NARGS[v - VB])
            st.pop_cursor()
            r = self.rec(self.action)
            p = r.from_pose if self.frames_played < pending else r.to_pose
            self.start_pose = self.pose = p
            if keep < self.rb_n:
                self.rb_n = keep
            g = r.glue
            if g < 0 or g >= self.fd.lnz_num_ballz:
                g = self.fd.default_glue
            self.glue_2f88 = g
            if kind == 2:
                self.rb_i = self.rb_n = 0
        self.loop_depth = 0
        self.suppress = 0
        self.depth = 0
        self.cur = self.stacks[0]
        self.cur.cursor = self.cur.count = 0
        self.align_request = self.align_setup = 0
        if self.action < 0:
            g = self.fd.default_glue
        else:
            self.push_script_elements(0x40000001, END)
            g = self.rec(self.action).glue
            if not (0 <= g < self.fd.lnz_num_ballz):
                g = self.fd.default_glue
        if g < 0 or g >= self.fd.nb:
            g = self.fd.default_glue
        self.push_script_elements(0x4000000B, 0, 0x40000014, g, END)
        self.layer_rot = [0] * LAYER_STACKS

    # ------------------------------------------------------------------ callbacks / sound
    def handle_callbacks(self, code, arg):
        """PetSprite::HandleCallbacks 0x0051B250 (vslot 0x11C)."""
        if code == 0:
            return int(cmod(self.rng.rand() >> 2, 100) < arg)    # AlpoSprite::percentChance 0x00520D10
        if code == 1:
            self.ev('callback', 'CanISoundAdult')
            return int(bool(self.env.can_sound_adult if self.env.can_sound_adult is not None or self.env.adult_fn is None
                            else self.env.adult_fn()))
        if code == 2:
            return int(self.env.shl_30 == 0)                     # PORT
        return 0

    def handle_sound_verb(self, v, st):
        """HandleSoundVerb 0x00460650 -> True if v is a sound verb."""
        c = v - VB
        if c == 0x43:
            self.ev('soundEmptyQueue')
            return True
        if c in (0x44, 0x45, 0x50, 0x51, 0x52):
            x = st.read(self.rng)
            self.ev(EVENT_VERBS[c], x)
            return True
        if c == 0x53:                                            # soundStop: no-op
            return True
        if 0x46 <= c <= 0x4F:
            n = (c - 0x46) % 5 + 1
            ids = []
            for _ in range(n):
                x = st.read(self.rng)
                if x >= 0:
                    ids.append(x)
            if not ids or self.env.env_saved:
                return True
            pick = ids[cmod(self.rng.rand() >> 2, len(ids))]
            self.ev('soundPlay' if c < 0x4B else 'soundQueue', pick)
            if self.sounded is not None:
                self.sounded()
            return True
        return False

    # ------------------------------------------------------------------ PetSprite::PopScript
    def pet_pop_script(self, tick):
        """PetSprite::PopScript 0x0054F090 (vslot 0x484): at most once per global tick
        (g_ShlGlobals+0x360 vs [0x3e1c]); a run that empties the stack (bit 0) does not count."""
        if self.last_tick == tick:
            return None
        r = self.pop_script()
        if not r & 1:
            self.last_tick = tick
        return r

    # ------------------------------------------------------------------ ScriptSprite::PopScript
    def pop_script(self):
        """ScriptSprite::PopScript 0x0045D830: run elements up to the next frame, then the frame end."""
        flags = 0
        glue = -1                       # local_54
        look_user = False               # cStack_5f
        align_go = False                # uStack_5e
        throw = False                   # uStack_5d
        nbs = self.nbs
        sp = self.sprite
        rect = sp.get_draw_rect() if sp is not None else None     # local copy of +0x140 (vslot 0x28)
        if not self.advanced:
            self.advance_to_next_ball_state(True)
        self.advanced = 0
        self.cue_main = 0
        self.cue_layer = 0
        while True:
            if self.cur.empty():
                stop = False
                while True:
                    if self.depth == 0:
                        stop = True
                        break
                    self.pop_stack_list()
                    if not self.cur.empty():
                        break
                if stop:
                    break
            v = self.read()
            if v < VB:                                           # a frame (0x0045FA10)
                if not self.align_pending:
                    nbs['frame'] = v
                    break
                self.align_pending = 0
                self.ev('moveFrameRect')
                if sp is not None:
                    sp.move_frame_rect(rect, nbs, self.cbs)              # 0x0045FA3E: before the frame is set
                nbs['frame'] = v
                d = self.fd.check_alignment(v, self.cbs['frame'])
                if d > 6 or d < -6:
                    nbs['rot'] = norm_angle(nbs['rot'] + d)
                    if look_user:
                        self.ev('fudger.setAimTarget', 0x408, -nbs['rot'])
                self.ev('moveFrameRectBall', self.get_glue_ball(-1))
                if sp is not None:
                    sp.move_frame_rect_ball(rect, nbs, self.cbs, self.get_glue_ball(-1))
                self.advance_to_next_ball_state(False)
                continue
            r = self._verb(v, look_user)
            if r == 'frame':
                break
            if r == 'glue':
                glue = self._glue
            elif r == 'lookUser':
                look_user = True
            elif r == 'alignGo':
                align_go = True
            elif r == 'alignSetup':
                align_go = False
            elif r == 'throw':
                throw = True
        # ---------------------------------------------------------- frame end 0x0045FB67
        self.frames_played += 1
        nbs['pivot'] = self.pivot                                # [0x3258] = [0x304c]
        if self.cur.empty():
            flags = 1
            self.pose = self.start_pose
        if self.target is not None:
            # 0x0045FBAA: SetTargetLocation(GetDrawPoint(target)) (vslot 0xC0: the rotation fudger
            # +0x1E0 aims at it; tools/petfudge.py applies the event), then MakeFocusRectBall;
            # bit 1 when the target's draw point is in the focus rect (no reader found).
            self.ev('targetSprite.track', self.target, *self.target_args)   # PORT: bit 1 never set
        if self.motion_scale != 0:
            nbs['blend_frame'] = self.motion_frame
            nbs['blend_pct'] = self.motion_scale
        if self.rb_i != 0 and self.rb_i == self.rb_n:
            glue = self.get_glue_ball(self.glue_2f88)
            self.rb_i += 1
            nbs['blend_frame'] = -1
            nbs['blend_pct'] = 0
        if self.rb_i < self.rb_n:
            i = self.rb_i
            self.rb_i = i + 1
            nbs['blend_frame'] = self.rb_list[i]
            if self.rb_i == 1:
                g = self.get_glue_ball(self.glue_2f88)
                nbs['blend_off'] = self.fd.raw_offset(nbs['frame'], nbs['blend_frame'], g)
                rem = self.get_num_frames_remaining()
                if rem <= self.rb_n:
                    self.rb_n = rem
            nbs['blend_pct'] = tdiv(self.rb_i * 100, self.rb_n + 1)
        if self.tracked is not None:
            self.ev('trackSprite', self.tracked, 'eyes' if self.track_eyes_only else 'head')
        if self.swing is not None:
            self.ev('updateSwing', self.swing)
        self._layers()
        for L in range(LAYER_STACKS):
            nbs['diff_norot'][L] = bool(self.layer_rot[L])
        if self.fudge is not None:
            self.fudge.update()                                  # UpdateFudgers 0x00460A60 (vslot 0x124)
        nbs['heading'] = norm_angle(nbs['rot'] - self.fd.get_alignment(nbs['frame']) + 0x40)   # [0x32dc]
        if 0 <= glue < self.fd.nb:
            d = self.fd.check_alignment(nbs['frame'], self.cbs['frame'])
            if d > 6 or d < -6:
                nbs['rot'] = norm_angle(nbs['rot'] + d)
                if look_user:
                    self.ev('fudger.setAimTarget', 0x408, -nbs['rot'])
            self.ev('moveFrameRectBall', glue)
            if sp is not None:
                sp.move_frame_rect_ball(rect, nbs, self.cbs, glue)       # 0x00460311
        elif sp is not None:
            sp.move_frame_rect(rect, nbs, self.cbs)                      # 0x0046032B
        if self.align_request:
            self.ev('processAlignRequest')
            if self.fudge is not None:
                self.fudge.process_align(rect)                   # ProcessAlignRequest 0x0045C270
        if self.fudge is not None:
            self.fudge.offsets(rect)                             # YTrans / XTrans 0x00460346
        # GetDrawPoint (vslot 0x34) -> [0x1d0] is only read elsewhere
        if sp is not None and not self.env.env_saved:
            sp.location_clipping(rect)                                   # DoLocationClipping (vslot 0xE4)
        if not self.env.env_saved and (self.cue_main or self.cue_layer):
            self.ev('cues', u32(self.cue_main), u32(self.cue_layer))   # CheckForFootstepCues([0x3068])
            if hasattr(sp, 'footstep_cues'):
                sp.footstep_cues(u32(self.cue_main))                 # (vslot 0xF0; tools/footstep.py)
        if sp is not None:
            sp.set_draw_rect(rect)                                       # SetDrawRect (vslot 0x2C)
        if flags & 1:
            self.push_script_elements(0x40000003, END)
        if align_go:
            self.ev('initializeAlignRequest', *self.align_args)
            if self.fudge is not None:
                self.fudge.align()                               # InitializeAlignRequest 0x0045C320
        if throw:
            self.ev('initializeThrowRequest')
            if self.fudge is not None:
                self.fudge.throw()                               # InitializeThrowRequest 0x0045C030
        return flags

    def _layers(self):
        """Frame-end layer pass (0x0045FE27..0x0046025E)."""
        nbs = self.nbs
        for L in range(LAYER_STACKS):
            if self.layer_base[L] < 0:
                continue
            st = self.layers[L]
            if not st.empty():
                got = False
                while True:
                    v = st.read(self.rng)
                    if v < VB:
                        nbs['diff_a'][L] = self.layer_base[L]
                        nbs['diff_b'][L] = v
                        got = True
                        break
                    if v == 0x40000009:
                        c = st.read(self.rng)
                        self.cue_layer = u32(self.cue_layer | (1 << (c & 31)))
                    elif v in (0x40000032, 0x4000005D):
                        x = self.cur.read(self.rng)      # quirk: the argument is read from the MAIN stack [ORIG-BUG OB-45]
                        if x == -1:
                            x = L
                        self.layer_rot[x] = int(v == 0x4000005D)
                    elif v == 0x4000003E:
                        f = st.read(self.rng)
                        tl = st.read(self.rng)
                        if tl == -1:
                            tl = L
                        val = f
                        if f == -1:
                            ts = self.layers[tl]
                            ts.push_cursor()
                            n = ts.count - ts.cursor
                            while n != 0:
                                if ts.count <= ts.cursor:
                                    n = 0
                                    break
                                w = ts.read(self.rng)
                                val = w
                                if w < VB:
                                    break
                                ts.skip(NARGS[w - VB])
                                n += -1 - NARGS[w - VB]
                            ts.pop_cursor()
                            if n == 0:
                                val = 0
                        self.layer_base[tl] = val
                    elif v == 0x40000056:
                        code = st.read(self.rng)
                        arg = st.read(self.rng)
                        self.layer_cond[L] = self.handle_callbacks(code, arg)
                        if self.layer_cond[L] == 0:
                            self.skip_to_end_of_loop(st)
                    elif v == 0x40000059:
                        if self.layer_cond[L] != 0:
                            self.skip_to_end_of_loop(st)
                    else:
                        if not self.handle_sound_verb(v, st):
                            st.skip(NARGS[v - VB])
                    if st.empty():
                        break
                if got:
                    continue
                self.layer_repeat[L] -= 1
                if self.layer_repeat[L] < 1:
                    nbs['diff_b'][L] = nbs['diff_a'][L] = -1
                    self.layer_base[L] = self.layer_action[L] = -1
                else:
                    if self.layer_repeat[L] == 998:
                        self.layer_repeat[L] = 999
                    self.push_layered_action(self.layer_action[L], -1, self.layer_repeat[L], L, -1)
            else:
                self.layer_repeat[L] -= 1
                if self.layer_repeat[L] < 1:
                    nbs['diff_b'][L] = nbs['diff_a'][L] = -1
                    self.layer_base[L] = self.layer_action[L] = -1
                    self.layer_rot[L] = 0
                else:
                    if self.layer_repeat[L] == 998:
                        self.layer_repeat[L] = 999
                    self.push_layered_action(self.layer_action[L], -1, self.layer_repeat[L], L, -1)

    # ------------------------------------------------------------------ verbs (PopScript switch)
    def _verb(self, v, look_user):
        """One verb of the main stack.  Returns 'frame' when it ends the frame (blendToFrame),
        or a marker for the PopScript locals it sets."""
        c = v - VB
        R = self.read
        if c in (0x00, 0x06, 0x20, 0x63):
            return None
        if c == 0x01:                                            # actionDone 0x0045DAC5
            a = self.action
            if a >= 0:
                r = self.rec(a)
                if r.to_pose != self.hdr[2]:
                    self.start_pose = r.to_pose
                if self.depth == 0:
                    self.dialog = 0
                    o = other_vm(self.env.other_pet)                    # GetOtherPetPtr_CanReturnNull
                    if o is not None and o.dialog == 2:
                        self.ev('otherPet.stopWaiting')
                        o.stop_waiting_for_other_pet(self)              # its vslot 0xA0
            self.f3014 = 1
            self.f214 = 1
            self.pivot = -2
            if self.dl_remove and not self.env.env_saved:
                # 0x0045DB7D: the action just done is "safe" when it is a base one (0 <= a < the
                # base count), not downloaded (+0x1A) and neither ball state's frame is in the
                # XBallzData +0x17c library.  Safe twice in a row (+0x3388 set by the first) with
                # depth 0 and the current stack empty -> UnloadDownloadedScripts
                a = self.action
                safe = (0 <= a < len(self.actions_backup) and not self.rec(a).downloaded
                        and not self._dl_frame(self.cbs.get('frame', 0))
                        and not self._dl_frame(self.nbs.get('frame', 0)))
                if not safe:
                    self.dl_safe = 0
                elif not self.dl_safe:
                    self.dl_safe = 1
                elif self.depth == 0 and self.cur.empty():
                    self.ev('log', '#NOTE: calling UnloadDownloadedScripts because of '
                                   'm_HasRemoveDownloadActionReqest')
                    self.unload_downloaded_scripts()
                else:
                    self.ev('log', '#NOTE: safe actions, but stack was not empty')
            self.action = -1
            return None
        if c == 0x02:                                            # actionStart 0x0045D944
            a = R()
            self.action = a
            self.frames_played = 0
            r = self.rec(a)
            self.f3014 = int(r.glue == -2)
            if r.from_pose != self.hdr[2]:
                self.start_pose = r.from_pose
            if self.dialog == 0:
                if r.dialog == 1:
                    self.dialog = 4
                elif r.dialog == 2:
                    o = other_vm(self.env.other_pet)
                    s = o.dialog if o is not None else 0          # (alone: the original reads NULL)
                    if s == 3:
                        self.dialog = 4
                    elif s == 4:
                        self.dialog = 3
                    elif s == 5:
                        self.dialog = ((self.rng.rand() >> 2) & 1) + 3
                elif r.dialog == 0:
                    self.dialog = 3
                elif r.dialog == 3:
                    self.dialog = 0
            return None
        if c == 0x03:                                            # alignScripts
            self.align_pending = 1
            return None
        if c == 0x04:                                            # alignBallToPtSetup 0x0045F741
            self.align_args = [R(), R(), R()]
            self.align_setup = 1
            self.ev('alignBallToPtSetup', *self.align_args)
            return 'alignSetup'
        if c == 0x05:                                            # alignBallToPtGo 0x0045F7E2
            if self.align_setup:
                self.align_setup = 0
                return 'alignGo'
            return None
        if c == 0x07:                                            # alignFudgeBallToPtSetup 0x0045F801
            self.align_args[0] = -12
            self.align_setup = 1
            f = R()
            n = R()
            self.ev('alignFudgeBallToPtSetup', f, n)
            return None
        if c == 0x08:                                            # blendToFrame 0x0045FAC5
            a = R()
            b = R()
            p = R()
            self.nbs['frame'] = a
            self.nbs['blend_frame'] = b
            self.nbs['blend_pct'] = p
            return 'frame'
        if c == 0x09:                                            # cueCode 0x0045F8D8
            x = R()
            self.cue_main = u32(self.cue_main | (1 << (x & 31)))
            return None
        if c == 0x0A:                                            # debugCode: log only
            self.ev('debugCode', R())
            return None
        if c in (0x0B, 0x0F, 0x30, 0x31, 0x5B, 0x5C):          # fudger verbs (f)
            self.ev(EVENT_VERBS[c], R())
            return None
        if c == 0x0C:                                            # disableSwing 0x0045F05D
            self.swing = None
            self.ev('disableSwing')
            return None
        if c in (0x0D, 0x0E):                                    # doneTalking(#) 0x0045DF6C/0x0045DF95
            if c == 0x0E:
                R()
            o = self.env.sprite(3)
            self.dialog = 0
            self.ev('doneTalking', o)
            ov = other_vm(o)
            if ov is not None:
                ov.stop_waiting_for_other_pet(self)              # its vslot 0xA0 (alone: NULL call)
            return None
        if c == 0x10:                                            # enableSwing 0x0045EFC1
            s = self.env.sprite(R())
            self.swing = s
            self.ev('enableSwing', s)
            return None
        if c in (0x11, 0x12):                                    # endBlock(Align) 0x0045EA10
            d = self.loop_depth
            if d != 0:
                if self.loop_count[d] != 999:
                    self.loop_count[d] -= 1
                if self.loop_count[d] < 1:
                    self.loop_depth = d - 1
                else:
                    self.cur.cursor = self.loop_start[d]
                    if c == 0x12:
                        self._glue = self.get_glue_ball(-1)
                        return 'glue'
            return None
        if c in (0x13, 0x14):                                    # glueScripts(Ball) 0x0045E9BA
            self._glue = self.get_glue_ball(R() if c == 0x14 else -1)
            return 'glue'
        if c in (0x17, 0x18):                                    # lookAtLocation(Eyes)
            self.ev('resetHeadEyes' if c == 0x17 else 'resetEyes')
            x = R()
            y = R()
            self.ev(EVENT_VERBS[c], x, y)
            self.tracked = None
            return None
        if c in (0x19, 0x1A):                                    # lookAtRandomPt(Eyes)
            self.ev('resetHeadEyes' if c == 0x19 else 'resetEyes')
            left, top, right, bottom = self.env.screen()
            x = cmod(self.rng.rand() >> 2, right - left) + left
            y = cmod(self.rng.rand() >> 2, bottom - top) + top
            self.tracked = None
            self.ev(EVENT_VERBS[c], x, y)
            return None
        if c in (0x1B, 0x1C):                                    # lookAtSprite(Eyes)
            self.ev('resetHeadEyes')
            s = self.env.sprite(R())
            if s != self.tracked:
                self.tracked = s
            if self.tracked is None:
                s = self.env.sprite(1)
                if s != self.tracked:
                    self.tracked = s
            self.track_eyes_only = int(c == 0x1C)
            self.ev(EVENT_VERBS[c], self.tracked)
            return None
        if c == 0x1D:                                            # lookAtUser 0x0045F2C6
            self.ev('resetHeadEyes')
            self.ev('lookAtUser')
            self.tracked = None
            self.look_mode = 2
            return 'lookUser'
        if c in (0x1E, 0x1F):                                    # lookFoward(Eyes)
            self.ev('resetHeadEyes' if c == 0x1E else 'resetEyes')
            self.ev(EVENT_VERBS[c])
            self.tracked = None
            return None
        if c in (0x21, 0x5E, 0x5F, 0x60):                        # null1 / tail*: one argument
            R()
            return None
        if 0x22 <= c <= 0x26:                                    # null2..null6
            for _ in range(c - 0x20):
                R()
            return None
        if c in (0x27, 0x28, 0x29):                              # playAction(Recall/Store) 0x0045E4C5
            self._play_action(c)
            return None
        if c == 0x2A:                                            # playLayeredAction(a, rep, L)
            a = R()
            rep = R()
            L = R()
            self.push_layered_action(a, -1, rep, L, -1)
            return None
        if c == 0x2B:                                            # playLayeredAction(a, rep, L, base)
            a = R()
            rep = R()
            L = R()
            base = R()
            self.push_layered_action(a, -1, rep, L, base)
            return None
        if c in (0x2C, 0x2D):                                    # playLayeredActionCallback 0x0045E125
            code = R()
            a1 = R()
            a2 = R()
            rep = R()
            L = R()
            base = R() if c == 0x2D else -1
            hit = self.handle_callbacks(code, 0)
            self.push_layered_action(a1 if hit else a2, -1, rep, L, base)
            return None
        if c == 0x2E:                                            # playTransitionToAction 0x0045E47F
            a = R()
            self.push_stack_list()
            self.push_transition_to_action(a)
            return None
        if c == 0x32:                                            # resumeLayerRotation 0x0045F982
            L = R()
            if L == -1:
                for i in range(LAYER_STACKS):
                    self.layer_rot[i] = 0
            else:
                self.layer_rot[L] = 0
            return None
        if c == 0x36:                                            # setBlendOffset 0x0045E324
            a = R()
            b = R()
            ball = R()
            g = self.get_glue_ball(ball)
            self.nbs['blend_off'] = self.fd.raw_offset(a, b, g)
            return None
        if c == 0x37:                                            # setFudgeAimDefaults(f, 4 numbers)
            f = R()
            args = [R(), R(), R(), R()]
            self.ev('setFudgeAimDefaults', f, *args)
            return None
        if 0x38 <= c <= 0x3B:                                    # setFudgerDrift/Rate/Target/Now(f, #)
            f = R()
            x = R()
            self.ev(EVENT_VERBS[c], f, x)
            return None
        if c == 0x3C:                                            # setHeadTrackAcuteness
            x = R()
            self.head_track_acuteness = x if x >= 1 else self.head_track_default
            return None
        if c == 0x3D:
            self.head_track_mode = R()
            return None
        if c == 0x3E:                                            # setLayeredBaseFrame (main) 0x0045E3E6
            f = R()
            L = R()
            if L == -1:
                self.ev('log', 'WARNING: Ambiguous track number')
            elif self.layer_base[L] < 0:
                self.ev('log', 'WARNING: Calling verb setLayeredBaseFrame on an inactive layer')
            else:
                self.layer_base[L] = f
            return None
        if c in (0x3F, 0x40):                                    # setMotionScale 0x0045E299
            f = self.nbs['frame'] if c == 0x3F else R()
            s = R()
            self.motion_frame = f
            self.motion_scale = s
            self.nbs['blend_off'] = [0, 0, 0]
            return None
        if c == 0x41:
            self.reverse_head_track = int(R() != 0)
            return None
        if c == 0x42:                                            # setRotationPivotBall
            self.pivot = R()
            return None
        if c == 0x54:                                            # startListening
            self.env.sprite(3)
            self.dialog = 2
            self.ev('startListening')
            return None
        if 0x55 <= c <= 0x5A:                                    # blocks 0x0045DCB5
            self._block(v)
            return None
        if c == 0x5D:                                            # suspendLayerRotation 0x0045F91E
            L = R()
            if L == -1:
                for i in range(LAYER_STACKS):
                    self.layer_rot[i] = 1
            else:
                self.layer_rot[L] = 1
            return None
        if c == 0x61:                                            # targetSprite 0x0045F598
            o = R()
            if o == 0:
                self.target = None
                R()
                R()
                R()
            else:
                self.target = self.env.sprite(o)
                self.target_args = [R(), R(), R()]
            self.ev('targetSprite', self.target, *self.target_args)
            return None
        if c == 0x62:                                            # throwMe 0x0045F086
            if self.fudge is not None:                           # tilt, roll: idle, so out of the swing
                self.fudge.fudgers[2].state = self.fudge.fudgers[1].state = 0
            self.ev('throwMe')
            return 'throw'
        if not self.handle_sound_verb(v, self.cur):
            self.ev('log', 'verb %d not recognized' % v)         # interruptionsDisable/Enable, ...
        return None

    def _block(self, v):
        """startBlock* openers 0x0045DCB5 + common code 0x0045DEE2."""
        c = v - VB
        R = self.read
        wait = False
        if c == 0x55:
            cond = R()
        elif c == 0x56:
            code = R()
            arg = R()
            cond = self.handle_callbacks(code, arg)
        elif c == 0x57:
            p = R()
            cond = int(cmod(self.rng.rand() >> 2, 100) < p)
        elif c == 0x58:
            o = other_vm(self.env.sprite(3))                   # GetOtherPetPtr_NoNull
            s = o.dialog if o is not None else 0               # (alone: the original reads NULL) -> wait
            if s in (3, 4):
                cond = 0
                self.ev('otherPet.stopWaiting')
                o.stop_waiting_for_other_pet(self)
                if self.dialog == 3:
                    self.dialog = 1
                elif self.dialog == 4:
                    self.dialog = 2
            else:
                wait = True
        elif c == 0x59:
            cond = int(self.loop_cond[self.loop_depth] == 0)
            self.loop_cond[self.loop_depth] = cond
        if c == 0x5A or wait:
            cond = 999
            if c == 0x5A:
                self.env.sprite(3)
                self.dialog = 2
            st = self.cur
            st.push_cursor()
            self.skip_to_end_of_loop(st)
            self.wait_save = [self.depth, st.cursor, self.start_pose]
            st.pop_cursor()
        self.loop_cond[self.loop_depth] = cond
        if cond == 0:
            self.skip_to_end_of_loop(self.cur)
        else:
            self.loop_depth += 1
            self.loop_count[self.loop_depth] = cond
            self.loop_start[self.loop_depth] = self.cur.cursor
            if self.loop_depth > 9:
                self.ev('log', 'ERROR loop nesting overflow')

    def _play_action(self, c):
        """playAction / playActionRecall / playActionStore 0x0045E4C5."""
        R = self.read
        a = R()
        n = R()
        st = self.cur
        st.push_cursor()
        nxt = R()
        k_back = 0
        new_count = 0                                     # lStack_44
        if nxt == 0x4000000E:
            k_back = R()
        if nxt not in (0x4000000D, 0x4000000E):
            st.cursor = st.saves[st.sdepth]
        st.sdepth -= 1
        last = -1
        if n > 0:
            idx = -1
            self.push_stack_list()
            new_count = self.cur.count
            if c == 0x28:
                stored = self.last_script[a]
                if stored < 0:
                    self.ev('log', 'WARNING: Recalling script without storing')
                else:
                    idx = stored
            for _ in range(n):
                last = self.push_stored_action(a, idx)
            if c == 0x29:
                self.set_last_script_index(a, last)
                o = other_vm(self.env.other_pet)
                if o is not None:
                    self.ev('otherPet.setLastScriptIndex', a, last)
                    o.set_last_script_index(a, last)
        if nxt == 0x4000000D:
            if n == 0:
                self.push_stack_list()
            self.push_script_elements(0x4000000D, END)
        elif nxt == 0x4000000E:
            st = self.cur
            st.push_cursor()
            st.cursor = new_count
            while True:
                w = st.read(self.rng)
                if not w >= VB:
                    break
                st.skip(NARGS[w - VB])
                if not st.cursor < st.count:
                    break
            if st.cursor < st.count:
                lim = st.cursor + 1
                st.pop_cursor()
                pos = self.walk_frames_backwards(st, k_back)
                if pos < lim:
                    self.ev('log', 'WARNING: Starting doneTalking %d frames late' % (lim - pos))
                    pos = lim
                st.insert_element(0x4000000D, pos)
            else:
                self.ev('log', 'WARNING: doneTalking1 IGNORED (converted into regular doneTalking)')
                st.pop_cursor()
                self.push_script_elements(0x4000000D, END)
        if n != 0:
            self.push_transition_to_neutral_pos(self.pose)   # always a no-op (target == current pose)


def _copy_bs(st):
    out = {}
    for k, v in st.items():
        out[k] = list(v) if isinstance(v, list) else v
    return out


# ---------------------------------------------------------------------------------------- loading


def breed_scp(lnz_path):
    """The breed (child) SCP next to an LNZ: <module>/LNZ/XX.lnz -> <module>/SCP/XX.scp (else the
    module's only SCP).  PORT: the game takes it from the breed file (.cat/.dog) resources."""
    mod = os.path.dirname(os.path.dirname(os.path.abspath(lnz_path)))
    d = os.path.join(mod, 'SCP')
    if not os.path.isdir(d):
        return None
    stem = os.path.splitext(os.path.basename(lnz_path))[0].upper()
    files = sorted(f for f in os.listdir(d) if f.lower().endswith('.scp'))
    for f in files:
        if os.path.splitext(f)[0].upper() == stem:
            return os.path.join(d, f)
    return os.path.join(d, files[0]) if len(files) == 1 else None


def load_scp(lnz_path, species, own=True):
    """The species' script file with the breed's merged in (own False: the breed's was not found)."""
    mod, prefix = LIBRARY[species]
    parent_path = os.path.join(ROOT, 'res', mod, 'SCP', prefix + '.scp')
    f = scpmod.ScpFile(open(parent_path, 'rb').read(), os.path.basename(parent_path))
    child = breed_scp(lnz_path) if own else None
    if child:
        f = scpmod.merge(f, scpmod.ScpFile(open(child, 'rb').read(), os.path.basename(child)))
    return f


def make_pet(lnz_path, seed=1, rand_seed=1, lnz_seed=1):
    """Build the VM for one pet: Linez + XBallz (frame data), then InitScriptSprite (150 rand())
    and LoadScripts (1 rand()) on one MSVCRT stream seeded with rand_seed."""
    cache = lnzmod.load_cache(lnz_path, lnz_seed, None)
    species = lnzmod.atoi(cache.first_line('[Species]') or '0')
    if species not in LIBRARY:
        raise ValueError('%s: species %d has no ballz library' % (lnz_path, species))
    mod, prefix = LIBRARY[species]
    xb = XBallz(os.path.join(ROOT, 'res', mod), prefix, lnz_path, lnz_seed, None, cache=cache)
    import draw_pet
    breed = draw_pet.lnz_breed_key(lnz_path)
    frames = draw_pet.breed_frames(breed)
    if frames:                         # the breed DLL's InitPet: LoadBreedFrames (Bunny BN.bhd)
        xb.load_breed_frames(frames, [breed])
    rng = MsvcRand(rand_seed)
    env = Env(rng)
    vm = ScriptSprite(FrameData(xb), env)
    vm.init_script_sprite()
    vm.load_scripts(load_scp(lnz_path, species))
    return vm


TRACE_KEYS = ('frame', 'blend_frame', 'blend_pct', 'blend_off', 'diff_a', 'diff_b', 'diff_norot', 'rot',
              'tick', 'pivot', 'heading')


def trace_record(t, r, vm):
    st = vm.nbs
    rec = {'t': t, 'flags': r}
    for k in TRACE_KEYS:
        v = st[k]
        if k == 'diff_norot':
            v = [int(x) for x in v]
        rec[k] = list(v) if isinstance(v, list) else v
    rec['pose'] = vm.pose
    rec['action'] = vm.action
    rec['ev'] = vm.events
    vm.events = []
    return rec


def run(vm, actions, ticks, loop=False, reset=None, sched=()):
    """Driver used by the CLI and the fixtures: (optionally ResetStack), push the actions, then one
    PetSprite::PopScript per global tick (tick numbers from 1).  With loop, an emptied stack gets
    the actions pushed again and is popped again in the same tick, as a State::Execute does.
    sched: [tick, op, arg] applied before that tick's pop: 'reset' -> ResetStack(arg, 5) (what the
    brain does on an interruption), 'push' -> PushStoredAction(a, -1) for each a in arg."""
    out = [{'t': 0, 'flags': None, 'init': True, 'ev': vm.events}]
    vm.events = []
    if reset is not None:
        vm.reset_stack(reset, 5)
    for a in actions:
        vm.push_stored_action(a, -1)
    for t in range(1, ticks + 1):
        for st, op, arg in sched:
            if st != t:
                continue
            if op == 'reset':
                vm.reset_stack(arg, 5)
            elif op == 'push':
                for a in arg:
                    vm.push_stored_action(a, -1)
        r = vm.pet_pop_script(t)
        if r is not None and r & 1 and loop:
            for a in actions:
                vm.push_stored_action(a, -1)
            r = vm.pet_pop_script(t)
        out.append(trace_record(t, r, vm))
    return out


def fmt_record(rec):
    if rec.get('init'):
        return 'init: %s' % ('; '.join(_fmt_ev(e) for e in rec['ev']) or '-')
    s = 't=%4d fl=%s frame=%5d' % (rec['t'], '-' if rec['flags'] is None else rec['flags'], rec['frame'])
    if rec['blend_pct'] or rec['blend_frame'] != -1:
        s += ' blend=%d@%d%%' % (rec['blend_frame'], rec['blend_pct'])
    if any(rec['blend_off']):
        s += ' off=%s' % rec['blend_off']
    lay = ['L%d:%d/%d%s' % (L, a, b, 'n' if n else '') for L, (a, b, n)
           in enumerate(zip(rec['diff_a'], rec['diff_b'], rec['diff_norot'])) if (a, b) != (0, 0) and (a, b) != (-1, -1)]
    if lay:
        s += ' layers=' + ','.join(lay)
    s += ' rot=%d tick=%d pivot=%d hd=%d pose=%d act=%d' % (rec['rot'], rec['tick'], rec['pivot'], rec['heading'],
                                                         rec['pose'], rec['action'])
    if rec['ev']:
        s += '  | ' + '; '.join(_fmt_ev(e) for e in rec['ev'])
    return s


def _fmt_ev(e):
    return e[0] + ('(%s)' % ', '.join(str(x) for x in e[1:]) if len(e) > 1 else '')


def main(argv):
    ap = argparse.ArgumentParser(description='ScriptSprite VM trace (docs/reverse-engineering/scp.md)')
    ap.add_argument('lnz')
    ap.add_argument('--action', type=lambda s: int(s, 0), nargs='+', required=True)
    ap.add_argument('--frames', type=int, default=None, help='game ticks (default: until the stack runs out)')
    ap.add_argument('--seed', type=int, default=1, help='MSVCRT srand() seed of the one rand() stream')
    ap.add_argument('--lnz-seed', type=int, default=1)
    ap.add_argument('--loop', action='store_true', help='push the actions again whenever the stack runs out')
    ap.add_argument('--reset', type=int, default=None, help='ResetStack(type, 5) before pushing')
    ap.add_argument('--json', action='store_true')
    a = ap.parse_args(argv)
    vm = make_pet(a.lnz, rand_seed=a.seed, lnz_seed=a.lnz_seed)
    if a.frames is None:
        recs = run(vm, a.action, 0, reset=a.reset)
        t = 0
        while t < 5000:
            t += 1
            r = vm.pet_pop_script(t)
            recs.append(trace_record(t, r, vm))
            if r is not None and r & 1:
                break
    else:
        recs = run(vm, a.action, a.frames, a.loop, a.reset)
    if a.json:
        print(json.dumps(recs))
        return 0
    for rec in recs:
        print(fmt_record(rec))
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
