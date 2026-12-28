#!/usr/bin/env python3
"""ScriptSprite align and throw requests (docs/reverse-engineering/notes/alignreq.md): the rect side of the SCP verbs
alignBallToPtSetup / alignBallToPtGo / alignBallToPtStop / alignFudgeBallToPtSetup and throwMe,
which tools/scriptvm.py only records as events.

  python tools/alignreq.py [--emu] [--quiet]
      self-test: ProcessAlignRequest sequences, the frame counts (rand2 tokens draw), the throw
      velocity, and the pet-door case (tools/petcase.py _pre_exit_setup pushes
      alignBallToPtSetup(ball, x, y)): the VM is patched at runtime (install()) and the ball must
      end at (x, y).  --emu also runs ProcessAlignRequest 0x0045C270, InitializeAlignRequest
      0x0045C320 (PopScript / Clone / GetBallOffset stubbed) and InitializeThrowRequest 0x0045C030
      under Unicorn (tools/emu.py) and compares every field.

Transcribed from the disassembly (tools/x86dis.py); the decompile was only a reading aid.  x87 with
control word 0x027F (53-bit precision, as tools/fudger.py): + - * / are Python doubles, a `fst`
/ `fstp dword` is f32().

The ScriptSprite fields (VM attribute -> offset).  tools/scriptvm.py already has:
  align_pending  [0x2D60]  alignScripts 0x03 (a different mechanism: MoveFrameRect on the next frame)
  align_request  [0x2DC4]  byte: ProcessAlignRequest runs at every frame end while set
  align_setup    [0x2DC5]  byte: set by alignBallToPtSetup 0x04 / alignFudgeBallToPtSetup 0x07,
                           cleared by alignBallToPtGo 0x05 (which then sets PopScript's local
                           [esp+0x12] "align go"; Setup 0x04 clears that local, 0x07 does not)
  align_args     [0x2DC8]  ball (>= 0), -11 rect centre, -12 fudgers only (0x07), else (0, 0)
                 [0x2DCC] / [0x2DD0]  target x / y (screen)
  swing          [0x3364]  the swing sprite (a throw unlinks it)
this module adds (ensure_fields):
  align_step     [0x2DD4] / [0x2DD8]  float32 dx / n, dy / n
  align_acc      [0x2DDC] / [0x2DE0]  float32 accumulators
  align_i        [0x2DE4]  frames done
  align_n        [0x2DE8]  frames of the request
  heft           [0x3038]  ScriptSprite::SetHeft 0x0045D490 (vslot 0xD4): ctor 6, pets 8
                           (InitPetSprite 0x0054D31A), mice 3 (InitMouseSprite): the throw decel
and uses vm.env.env_saved for [0x32EC] (the clone pointer: non-zero while a dry run is going on).

Where the exe calls them (ScriptSprite::PopScript 0x0045D830, frame end):
  0x00460330  after MoveFrameRectBall / MoveFrameRect on the local rect [esp+0x50]:
              if [0x2DC4]: ProcessAlignRequest(&rect)        -> process_align_request(vm, rect)
  0x00460346  then the offset fudgers YTrans / XTrans (tools/fudger.py move_rect_offsets),
              DoLocationClipping (unless [0x32EC]), cues, SetDrawRect(rect), alignScripts push
  0x0046042F  if the "align go" local: InitializeAlignRequest(&rect) -> initialize_align_request(vm, fudgers)
  0x00460443  if the throwMe local:    InitializeThrowRequest(&rect) -> initialize_throw_request(vm, fudgers, mouse)
  (both rect arguments are unused by the callees.)
"""
import argparse
import copy
import os
import struct
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
import fudger as FG  # noqa: E402
from fudger import s32, tdiv, ftol  # noqa: E402

VB = 0x40000000
ACTION_DONE = 0x40000001
ACTION_START = 0x40000002
ALIGN_STOP = 0x40000006          # alignBallToPtStop: a no-op verb, only a terminator for the count
RAND = 0x4000002F
FUDGE_ONLY = -12                 # [0x2DC8] after alignFudgeBallToPtSetup 0x0045F801
RECT_CENTRE = -11                # [0x2DC8] = -11: the draw rect's centre is the aligned point
HEFT_SCRIPT, HEFT_PET, HEFT_MOUSE = 6, 8, 3
THROW_K1 = 0.4                   # k_d0_4 0x00599728
THROW_K2 = 0.1                   # k_d0_1 0x00599720
THROW_MAX = 125
THROW_Y_DRIFT = 20               # YTrans SetDriftTarget(0x14) 0x0045C231


def _nargs():
    import scp
    return [v[0] for v in scp.VERBS]   # theVerbInfo 0x0061E630 (stride 0x30) nargs


NARGS = _nargs()


def f32(x):
    """fst / fstp dword: round a double to float32 (nearest even)."""
    return struct.unpack('<f', struct.pack('<f', x))[0]


def ensure_fields(vm, heft=None):
    """The ScriptSprite fields tools/scriptvm.py does not have yet (see the module docstring).
    The ctor 0x004566F0 does not initialise [0x2DD4..0x2DE8] (InitializeAlignRequest writes them
    before ProcessAlignRequest can read them); [0x3038] = 6 there."""
    if not hasattr(vm, 'align_step'):
        vm.align_step = [0.0, 0.0]         # [0x2DD4] / [0x2DD8] float32
    if not hasattr(vm, 'align_acc'):
        vm.align_acc = [0.0, 0.0]          # [0x2DDC] / [0x2DE0] float32
    if not hasattr(vm, 'align_i'):
        vm.align_i = 0                     # [0x2DE4]
    if not hasattr(vm, 'align_n'):
        vm.align_n = 0                     # [0x2DE8]
    if heft is not None:
        vm.heft = heft                     # [0x3038] SetHeft
    elif not hasattr(vm, 'heft'):
        vm.heft = HEFT_SCRIPT
    if not hasattr(vm, 'align_dry_events'):
        vm.align_dry_events = []           # PORT: the events the last dry run raised (dropped)


# ------------------------------------------------------------------------------- frame counts


def _count_frames(vm, stops):
    """The look-ahead loop shared by InitializeAlignRequest (0x0045C32B..0x0045C3E6) and
    InitializeThrowRequest (0x0045C05D..0x0045C0FE): push the current stack's cursor
    (saves[++sdepth] = cursor), then do { v = next element (a rand2 token is resolved: rand()
    draws, in order); stop on `stops`; v < 0x40000000 (signed) -> a frame, n++; else
    Stack::Skip(nargs) (a rand2 argument is 3 longs, no draw) } while count > cursor; pop the
    cursor.  The first element is read even when the stack is empty (do-while; the stale word)."""
    st = vm.cur
    st.push_cursor()
    n = 0
    while True:
        v = st.read(vm.rng)
        if v in stops:
            break
        if s32(v) < VB:
            n += 1
        else:
            st.skip(NARGS[v - VB])
        if not st.count > st.cursor:
            break
    st.pop_cursor()
    return n


def count_align_frames(vm):
    """InitializeAlignRequest's n 0x0045C32B: the frames from the cursor (the frame that ended
    this PopScript is already read) to the next alignBallToPtStop / actionDone / actionStart or
    the end of the current stack."""
    return _count_frames(vm, (ALIGN_STOP, ACTION_DONE, ACTION_START))


def count_throw_frames(vm):
    """InitializeThrowRequest's n 0x0045C05D: the frames to the next actionDone (only) or the end
    of the stack, minus one (0x0045C0F4)."""
    return _count_frames(vm, (ACTION_DONE,)) - 1


# ------------------------------------------------------------------------------- ProcessAlignRequest


def process_align_request(vm, rect):
    """ScriptSprite::ProcessAlignRequest 0x0045C270(XTRect *rect), called at frame end 0x00460341
    while [0x2DC4]: a0 = ftol(acc) (x then y, before the add); acc += step (the float32 sum is
    stored, the unrounded double stays on the x87 stack); d = ftol(sum - a0) (y first, then x);
    rect left / right += dx, top / bottom += dy; ++i >= n -> [0x2DC4] = 0.  The ftol of the
    float32 sum makes the total ftol(n * step) - a float32 step that rounds down loses a pixel
    (faithful).  Returns (dx, dy)."""
    ensure_fields(vm)
    a0x = ftol(vm.align_acc[0])
    a0y = ftol(vm.align_acc[1])
    sx = vm.align_step[0] + vm.align_acc[0]
    vm.align_acc[0] = f32(sx)
    sy = vm.align_step[1] + vm.align_acc[1]
    vm.align_acc[1] = f32(sy)
    dy = ftol(sy - a0y)
    dx = ftol(sx - a0x)
    rect[0] = s32(rect[0] + dx)
    rect[1] = s32(rect[1] + dy)
    rect[2] = s32(rect[2] + dx)
    rect[3] = s32(rect[3] + dy)
    vm.align_i = s32(vm.align_i + 1)
    if vm.align_i >= vm.align_n:
        vm.align_request = 0
    return dx, dy


# ------------------------------------------------------------------------------- Clone / RestoreFromClone

# VM attributes that are NOT part of the clone: objects the clone shares (the Stack objects:
# CloneCopy copies only the 6 + 5 stack pointers [0x3400..0x342C] and [0x3418]), state outside
# ScriptSprite+0x1CC..0x3070 / the BallStates / the smart pointers (PetSprite [0x3E1C],
# [0x33F4] ScriptRand table, [0x33FC] last-script vector), the game around the sprite, and this
# module's own bookkeeping.
_NOT_CLONED = frozenset((
    'stacks', 'layers', 'cur', 'events', 'rng', 'env', 'fd', 'sprite', 'actions', 'pool', 'matrix',
    'script_rand', 'last_script', 'last_tick', 'align_dry_events', 'ev', 'pop_script',
    '_alignreq', '_glue_dummy'))
# The smart pointers [0x3300..0x3384] (swing / target / tracked): CloneCopy copies the pointers, so
# the clone holds (and RestoreFromClone puts back) the same sprite, never a copy of it.
_BY_REF = frozenset(('tracked', 'target', 'swing'))


class Clone:
    """ScriptSprite::Clone(true) 0x004570F0: a new ScriptSprite (ctor(1), [0x134] = 1 "is a
    clone", [0x135] = the bool) + CloneCopy 0x00457180: XSprite::CloneCopy 0x00468280 (the draw
    rect +0x140 and the XSprite fields), the 0xBA9 dwords +0x1CC..+0x3070 (XSound, the 59
    fudgers +0x1E0, every VM field below 0x3070), XBallz [0x3080], the BallStates [0x3084] /
    [0x31B8] (operator=), the smart pointers [0x3300..0x3384] (swing / target / tracked), the
    stack pointers; for a clone with [0x135]: the SOURCE's current stack pushes its cursor.
    The stacks themselves are shared: whatever the dry run pushes / compresses / swaps inside them
    stays (only the current stack's cursor comes back), and the 5 layer stacks are not rewound at
    all (BUG, faithful: a dry run advances the layered animations by n frames). [ORIG-BUG OB-06]"""

    def __init__(self, vm, fudgers=None):
        self.attrs = {}
        for k, v in vm.__dict__.items():
            if k in _NOT_CLONED or (fudgers is not None and v is fudgers):
                continue
            self.attrs[k] = copy.deepcopy(v) if isinstance(v, (list, dict)) and k not in _BY_REF else v
        self.stacks = list(vm.stacks)          # [0x3400 + 4i]
        self.layers = list(vm.layers)          # [0x341C + 4L]
        self.cur = vm.cur                      # [0x3418]
        self.fudgers = [copy.deepcopy(f.__dict__) for f in fudgers] if fudgers is not None else None
        sp = vm.sprite
        self.rect = list(sp.get_draw_rect()) if sp is not None else None   # XSprite +0x140
        vm.cur.push_cursor()                   # 0x00457450 (Clone with [0x135] = 1)


def restore_from_clone(vm, clone, fudgers=None):
    """ScriptSprite::RestoreFromClone 0x00457170 -> CloneCopy(this <- clone) with this[0x134] = 0:
    everything Clone saved comes back (lists / dicts in place, so references stay valid), then
    because the clone's [0x135] is set (0x004574AC): the current stack pops its cursor."""
    for k, v in clone.attrs.items():
        cur = vm.__dict__.get(k)
        if k in _BY_REF:
            setattr(vm, k, v)
        elif isinstance(cur, list) and isinstance(v, list):
            cur[:] = v
        elif isinstance(cur, dict) and isinstance(v, dict):
            cur.clear()
            cur.update(v)
        else:
            setattr(vm, k, v)
    vm.stacks[:] = clone.stacks
    vm.layers[:] = clone.layers
    vm.cur = clone.cur
    if fudgers is not None and clone.fudgers is not None:
        for f, d in zip(fudgers, clone.fudgers):
            f.__dict__.clear()
            f.__dict__.update(d)
    sp = vm.sprite
    if sp is not None and clone.rect is not None:
        _put_draw_rect(sp, clone.rect)
    vm.cur.pop_cursor()                         # 0x004574BC


def _put_draw_rect(sp, r):
    """XSprite::CloneCopy's +0x140 copy (no SetDrawRect side effects)."""
    if hasattr(sp, 'restore_draw_rect'):
        sp.restore_draw_rect(list(r))
    elif hasattr(sp, 's'):
        sp.s['rect'] = list(r)             # tools/petsprite.py PetSprite
    else:
        sp.draw_rect = list(r)


def ball_offset(vm, rect, ball):
    """XBallz::GetBallOffset 0x0042A880(&pt, BallState, rect, ball): GetCartesianCoordinates of
    the next BallState [0x31B8]; pt = ball.xy - bbox.min + rect.left/top (s16 reads; the ball
    index is not checked)."""
    fx = vm.fd.xb.get_cartesian(vm.nbs)
    return (s32(fx['balls'][ball][0] - fx['bbox'][0] + rect[0]),
            s32(fx['balls'][ball][1] - fx['bbox'][1] + rect[1]))


# ------------------------------------------------------------------------------- InitializeAlignRequest


def initialize_align_request(vm, fudgers=None, get_ball_offset=ball_offset):
    """ScriptSprite::InitializeAlignRequest 0x0045C320, at frame end 0x00460436 when the frame
    just ended had alignBallToPtGo after a Setup.  Returns n.
      n = count_align_frames (rand() for rand2 frames)                     0x0045C32B
      n <= 0: nothing else                                                 0x0045C3E6
      AlignOverStepsGo(n) on all 59 fudgers (only the armed ones act)      0x0045C3F7
      [0x2DC8] == -12 (alignFudgeBallToPtSetup): done                      0x0045C408
      [0x32EC] == 0 -> [0x32EC] = Clone(true) (vslot 0x7C)                 0x0045C415
      the dry run: ScriptSprite::PopScript (direct call, not PetSprite's) n times: the sprite plays
        the next n frames for real (rect moved, SetDrawRect, rand() draws, fudger verbs ...);
        [0x32EC] != 0 skips DoLocationClipping, the cues, soundPlay, removeDownloadedScripts
      rect = GetDrawRect (vslot 0x28, +0x140 after the dry run); pt =      0x0045C43E
        ball >= 0: XBallz::GetBallOffset(next BallState, rect, ball)
        -11: ((left + right) / 2, (top + bottom) / 2) (C division)
        else (0, 0)
      [0x32EC] != 0: RestoreFromClone (vslot 0x80), delete it (vslot 0), [0x32EC] = 0
      dx = [0x2DCC] - pt.x, dy = [0x2DD0] - pt.y; [0x2DC4] = 1; acc = 0, i = 0, [0x2DE8] = n;
      step = float32(dx / n), float32(dy / n)                              0x0045C4E1
    A nested request inside the dry run finds [0x32EC] set, uses the outer clone, restores from
    it and deletes it; the outer one then restores nothing (faithful).
    PORT: the events the VM raises during the dry run are dropped from vm.events (kept in
    vm.align_dry_events): what they would change in the exe is restored by the clone, except
    effects on other sprites (doneTalking, the other pet's dialog...).
    PORT: no sprite attached (vm.sprite None, the port's first-placement stand-in): rect (0,0,0,0)."""
    ensure_fields(vm)
    n = count_align_frames(vm)
    if n <= 0:
        return n
    if fudgers is not None:
        for f in fudgers:
            f.align_over_steps_go(n)
    if vm.align_args[0] == FUDGE_ONLY:
        return n
    env = vm.env
    if not env.env_saved:
        env.env_saved = Clone(vm, fudgers)
    mark = len(vm.events)
    for _ in range(n):
        vm.pop_script()
    sp = vm.sprite
    rect = list(sp.get_draw_rect()) if sp is not None else [0, 0, 0, 0]
    ball = vm.align_args[0]
    if ball >= 0:
        pt = get_ball_offset(vm, rect, ball)
    elif ball == RECT_CENTRE:
        pt = (tdiv(s32(rect[0] + rect[2]), 2), tdiv(s32(rect[1] + rect[3]), 2))
    else:
        pt = (0, 0)
    if env.env_saved:
        restore_from_clone(vm, env.env_saved, fudgers)
        env.env_saved = 0
    vm.align_dry_events = vm.events[mark:]
    del vm.events[mark:]
    dx = s32(vm.align_args[1] - pt[0])
    dy = s32(vm.align_args[2] - pt[1])
    vm.align_request = 1
    vm.align_acc = [0.0, 0.0]
    vm.align_i = 0
    vm.align_n = n
    vm.align_step = [f32(dx / n), f32(dy / n)]
    return n


# ------------------------------------------------------------------------------- InitializeThrowRequest


def throw_velocity(mouse):
    """InitializeThrowRequest 0x0045C154..0x0045C21C.  mouse = the cursor history
    g_ShlGlobals+0x2F8 (this frame), +0x300 (last frame), +0x308 (the one before), each (x, y),
    shifted by PetzApp::PrepareDrawFrame 0x00472BC0 (10 entries up to +0x340; +0x2F8 =
    GetCursorPos - client origin - g_ShlGlobals+0x2BC/+0x2C0).
    v = ftol((p0 - p1) * 0.4) + ftol((p1 - p2) * 0.1), clamped to [-125, 125]."""
    (x0, y0), (x1, y1), (x2, y2) = mouse
    vx = s32(ftol(s32(x0 - x1) * THROW_K1) + ftol(s32(x1 - x2) * THROW_K2))
    vy = s32(ftol(s32(y0 - y1) * THROW_K1) + ftol(s32(y1 - y2) * THROW_K2))
    vx = max(-THROW_MAX, min(THROW_MAX, vx))
    vy = max(-THROW_MAX, min(THROW_MAX, vy))
    return vx, vy


def initialize_throw_request(vm, fudgers, mouse, heft=None):
    """ScriptSprite::InitializeThrowRequest 0x0045C030, at frame end 0x0046044A after a throwMe.
      [0x3364] (swing sprite) -> unlinked, 0                               0x0045C03A
      n = count_throw_frames (frames to actionDone, minus 1)                0x0045C05D
      n < 1: Reset tilt (0x350) then roll (0x298); return (no offsets!)    0x0045C106
      tilt SetupAlign(0), roll SetupAlign(0), tilt / roll AlignOverStepsGo(n)
      (vx, vy) = throw_velocity(mouse)
      XTrans 0xA80 SetDriftTarget(0), YTrans 0xB38 SetDriftTarget(20),
      XTrans DecayToTarget(0, vx, [0x3038]), YTrans DecayToTarget(0, vy, [0x3038])
    The offsets act at every frame end (tools/fudger.py move_rect_offsets): rect += (drift +
    round(vel)), vel decaying by heft per frame; YTrans keeps its drift 20 after the decay ends
    only while state 5 - see docs/reverse-engineering/notes/fudger.md Decay.  Returns (n, (vx, vy) or None)."""
    ensure_fields(vm)
    if heft is None:
        heft = vm.heft
    if getattr(vm, 'swing', None) is not None:
        vm.swing = None
    n = count_throw_frames(vm)
    F = fudgers
    if n < 1:
        if F is not None:
            F[FG.F_TILT].reset()
            F[FG.F_ROLL].reset()
        return n, None
    if F is not None:
        F[FG.F_TILT].setup_align(0)
        F[FG.F_ROLL].setup_align(0)
        F[FG.F_TILT].align_over_steps_go(n)
        F[FG.F_ROLL].align_over_steps_go(n)
    vx, vy = throw_velocity(mouse)
    if F is not None:
        F[FG.F_XTRANS].set_drift_target(0)
        F[FG.F_YTRANS].set_drift_target(THROW_Y_DRIFT)
        F[FG.F_XTRANS].decay_to_target(0, vx, heft)
        F[FG.F_YTRANS].decay_to_target(0, vy, heft)
    return n, (vx, vy)


def align_fudge_setup(vm, fudgers, ftype, t):
    """The fudger half of alignFudgeBallToPtSetup 0x0045F801(f, t) (the VM already sets
    [0x2DC8] = -12, [0x2DC5] = 1): UpdateRequestedFudgerList(f), SetupAlign(t) on each listed
    fudger, inline in the verb (before this frame's InitializeAlignRequest)."""
    for i in FG.update_requested_fudger_list(ftype):
        fudgers[i].setup_align(t)


# ------------------------------------------------------------------------------- runtime patch


def install(vm, fudgers=None, mouse=None, heft=None):
    """Patch a tools/scriptvm.py ScriptSprite INSTANCE so its frame end does the requests (for
    the self-test and experiments; the real wiring goes into pop_script, see docs/reverse-engineering/notes/alignreq.md):
      - vm.pop_script is wrapped to keep, per (nested) call, the local rect PopScript took from
        sprite.get_draw_rect() (that list object is what MoveFrameRect*, DoLocationClipping and
        SetDrawRect get);
      - vm.ev: 'processAlignRequest' -> process_align_request(vm, that rect) (the VM raises it at
        0x00460330, after the MoveFrameRect step, before clipping / SetDrawRect);
        'initializeAlignRequest' -> initialize_align_request(vm, fudgers);
        'initializeThrowRequest' -> initialize_throw_request(vm, fudgers, mouse());
        'alignFudgeBallToPtSetup' -> align_fudge_setup when fudgers are given.
    mouse: a callable returning the 3-entry cursor history (default: no motion)."""
    ensure_fields(vm, heft)
    if getattr(vm, '_alignreq', None) is not None:
        return vm._alignreq
    state = {'rects': [], 'log': []}
    vm._alignreq = state
    orig_pop = vm.pop_script
    orig_ev = vm.ev

    def _wrap_sprite(sp):
        if sp is None or getattr(sp, '_alignreq_wrapped', False):
            return
        g = sp.get_draw_rect

        def get_draw_rect():
            r = g()
            if state['rects']:
                state['rects'][-1] = r
            return r
        sp.get_draw_rect = get_draw_rect
        sp._alignreq_wrapped = True

    def pop_script():
        _wrap_sprite(vm.sprite)
        state['rects'].append(None)
        try:
            return orig_pop()
        finally:
            state['rects'].pop()

    def ev(*a):
        orig_ev(*a)
        k = a[0]
        if k == 'processAlignRequest':
            r = state['rects'][-1] if state['rects'] else None
            if r is not None:
                d = process_align_request(vm, r)
                state['log'].append(('process', vm.align_i, vm.align_n, d, list(r)))
        elif k == 'initializeAlignRequest':
            n = initialize_align_request(vm, fudgers)
            state['log'].append(('initialize', n, list(vm.align_args), list(vm.align_step)))
        elif k == 'initializeThrowRequest':
            m = mouse() if mouse is not None else ((0, 0), (0, 0), (0, 0))
            state['log'].append(('throw',) + initialize_throw_request(vm, fudgers, m))
        elif k == 'alignFudgeBallToPtSetup' and fudgers is not None:
            align_fudge_setup(vm, fudgers, a[1], a[2])
    vm.pop_script = pop_script
    vm.ev = ev
    return state


# ------------------------------------------------------------------------------- self-test


class _FakeEnv:
    def __init__(self):
        self.env_saved = 0
        self.pops = 0                        # (shared, not cloned) dry-run PopScript count
        self.pop_reads = True                # the stand-in PopScript consumes one element


class _FakeVM:
    """Just what the counting loops / ProcessAlignRequest / InitializeAlignRequest touch."""

    def __init__(self, data, rng, args=(0, 0, 0), rect=(0, 0, 0, 0)):
        import scriptvm as V
        self.cur = V.Stack(200)
        for v in data:
            self.cur.append(v)
        self.stacks = [self.cur]
        self.layers = []
        self.rng = rng
        self.env = _FakeEnv()
        self.events = []
        self.align_args = list(args)
        self.align_request = 0
        self.sprite = None
        self.nbs = {}
        self.swing = None
        self._rect = list(rect)

    def pop_script(self):
        self.env.pops += 1
        if self.env.pop_reads:
            self.cur.read(self.rng)              # stand-in: consume one element
        self.events.append(['dry'])


def _seq_check(say):
    bad = 0
    # 1. ProcessAlignRequest: the walk reaches ftol(n * step) - not always d
    cases = [(37, 10), (-37, 10), (100, 3), (-1, 7), (486, 10), (1, 1), (-250, 13), (7, 30)]
    for d, n in cases:
        vm = _FakeVM([], None)
        ensure_fields(vm)
        vm.align_request, vm.align_n, vm.align_i = 1, n, 0
        vm.align_step = [f32(d / n), f32(-d / n)]
        vm.align_acc = [0.0, 0.0]
        rect = [0, 0, 10, 10]
        steps = []
        for _ in range(n):
            steps.append(process_align_request(vm, rect)[0])
        say('  ProcessAlignRequest d=%5d n=%2d: moved (%d, %d) steps %s request %d' % (
            d, n, rect[0], rect[1], steps, vm.align_request))
        if vm.align_request != 0 or abs(rect[0] - d) > 1 or abs(rect[1] + d) > 1:
            bad += 1
    # 2. the frame counts, with rand2 tokens (frames draw, arguments do not)
    from render_ballz import MsvcRand
    data = [10, 11, VB + 0x09, 3, RAND, 20, 25, VB + 0x0A, RAND, 1, 9, 12, ALIGN_STOP, 13, 14, ACTION_DONE]
    rng = MsvcRand(5)
    vm = _FakeVM(data, rng)
    n = count_align_frames(vm)
    rng2 = MsvcRand(5)
    rng2.rand()
    say('  count_align_frames: n=%d (want 4), cursor back to %d, exactly one rand() draw: %s' % (
        n, vm.cur.cursor, rng.s == rng2.s))
    bad += int(n != 4 or vm.cur.cursor != 0 or rng.s != rng2.s)
    vm = _FakeVM(data, MsvcRand(5))
    nt = count_throw_frames(vm)
    say('  count_throw_frames: n=%d (want 6 frames to actionDone - 1 = 5)' % nt)
    bad += int(nt != 5)
    vm = _FakeVM([ACTION_DONE], MsvcRand(5))
    bad += int(count_align_frames(vm) != 0)
    # 3. throw velocity
    for m, want in ((((300, 200), (250, 190), (240, 185)), (21, 4)),
                    (((0, 0), (400, -500), (0, 0)), (-120, 125)),
                    (((10, 10), (12, 13), (20, 20)), (0, -1))):
        got = throw_velocity(m)
        say('  throw_velocity %s -> %s' % (m, got))
        bad += int(got != want)
    # 4. InitializeAlignRequest on a fake VM: -11 rect centre, counting + steps
    vm = _FakeVM([5, 6, 7, ALIGN_STOP], MsvcRand(1), args=(RECT_CENTRE, 100, 50))

    class _Sp:
        s = {'rect': [10, 20, 30, 40]}

        def get_draw_rect(self):
            return list(self.s['rect'])
    vm.sprite = _Sp()
    n = initialize_align_request(vm)
    say('  InitializeAlignRequest(-11 -> (100, 50)) on rect (10,20,30,40): n=%d step %s request %d '
        'dry pops %d cursor %d events %s' % (n, vm.align_step, vm.align_request, vm.env.pops,
                                             vm.cur.cursor, vm.events))
    bad += int(n != 3 or vm.env.pops != 3 or vm.cur.cursor != 0 or vm.events
               or vm.align_step != [f32(80 / 3), f32(20 / 3)] or vm.env.env_saved != 0)
    # throw on fudgers
    F = FG.make_fudgers('pet')
    vm = _FakeVM([1, 2, 3, ACTION_DONE], MsvcRand(1))
    vm.swing = 'cursor'
    r = initialize_throw_request(vm, F, ((300, 200), (250, 190), (240, 185)), HEFT_PET)
    say('  InitializeThrowRequest: %s, XTrans %r drift %d decay %d, YTrans %r drift %d, swing %r' % (
        r, F[FG.F_XTRANS], F[FG.F_XTRANS].drift, F[FG.F_XTRANS].decay, F[FG.F_YTRANS],
        F[FG.F_YTRANS].drift, vm.swing))
    bad += int(r != (2, (21, 4)) or F[FG.F_XTRANS].state != FG.DECAY or F[FG.F_YTRANS].drift != 20
               or vm.swing is not None)
    return bad


def door_case(say, ticks=40, align=True, seed=1):
    """The pet coming out of the pet door (tools/petsprite.py --brain --case).  The sprite is
    attached to the VM before the brain's first PopScript (inside InitPetSprite's tail), so that
    the align request made in that first PopScript has a draw rect (PORT: tools/petsprite.py only
    attaches it after the first tick).  Returns (target, [(tick, frame, ball point)], log)."""
    import sceneanim as SA
    import petbrain
    import petsprite
    orig_start = petbrain.Brain.start
    holder = {}

    def start(self, *a, **k):
        vm = self.pet.vm
        vm.sprite = self.pet                       # attach before the first PopScript
        if align:
            holder['state'] = install(vm, FG.make_fudgers('pet'), heft=HEFT_PET)
        return orig_start(self, *a, **k)
    petbrain.Brain.start = start
    try:
        run = SA.SceneRun('Family_Room', None, seed, case=True)
        pet = run.add_pet(os.path.join(ROOT, 'res', 'Catz', 'Calico', 'LNZ', 'CA.lnz'), [0], (512, 600),
                          brain=True)
    finally:
        petbrain.Brain.start = orig_start
    vm = pet.vm
    ball, tx, ty = vm.align_args

    def point():
        return petsprite.get_ball_point(pet.xb, vm.nbs, pet.s['rect'], ball)

    def row():
        return (run.tick, vm.nbs['frame'], point(), list(pet.s['rect']),
                getattr(vm, 'align_i', 0), getattr(vm, 'align_n', 0), vm.align_request)
    track = [row()]
    for _ in range(ticks):
        run.step()
        track.append(row())
    return (ball, tx, ty), track, (holder.get('state') or {}).get('log', [])


def _door_check(say):
    _tgt0, base, _ = door_case(say, align=False)
    tgt, track, log = door_case(say, align=True)
    ball, tx, ty = tgt
    say('  door case: alignBallToPtSetup(ball %d, %d, %d), pushed by _pre_exit_setup' % (ball, tx, ty))
    for e in log[:2]:
        say('    %s' % (e,))
    n = next((e[1] for e in log if e[0] == 'initialize'), 0)
    end = next((k for k, r in enumerate(track) if n and r[4] == n and not r[6]), None)
    stop = (end or 0) + 3
    say('   tick  frame  ball(no align)  ball(align)   i/n  rect(align)')
    for r0, r1 in zip(base[:stop], track[:stop]):
        say('   %4d  %5d  %-14s  %-12s  %2d/%-2d %s%s' % (r1[0], r1[1], r0[2], r1[2], r1[4], r1[5], r1[3],
                                                      '  <- done' if r1 is track[end or 0] and end else ''))
    p = track[end][2] if end is not None else None
    ok = p is not None and abs(p[0] - tx) <= 1 and abs(p[1] - ty) <= 1
    say('  door case: after the %d aligned frames (tick %s) the ball is at %s, target (%d, %d): %s' % (
        n, end, p, tx, ty, 'OK' if ok else 'MISSED'))
    return 0 if ok else 1


# ------------------------------------------------------------------------------- Unicorn


def _emu_stack(e, data, cap=64):
    """A Stack object in emulated memory: +0x5C saves, +0x84 sdepth, +0x90 count, +0x98 cursor,
    +0x9C data pointer."""
    st = e.alloc(0xA0)
    buf = e.alloc(4 * cap)
    for i, v in enumerate(data):
        e.w32(buf + 4 * i, v & 0xFFFFFFFF)
    e.w32(st + 0x84, 0)
    e.w32(st + 0x90, len(data))
    e.w32(st + 0x98, 0)
    e.w32(st + 0x9C, buf)
    return st


def emu_check(say):
    from emu import Emu
    from render_ballz import MsvcRand
    import random
    import scriptvm as V
    from unicorn import UC_HOOK_CODE
    e = Emu(static_init=True)
    rr = random.Random(7)
    bad = 0
    calls = 0
    sp = e.alloc(0x3440)

    def rf(off):
        return struct.unpack('<f', e.read(sp + off, 4))[0]
    # 1. ProcessAlignRequest sequences
    for _ in range(60):
        n = rr.randint(1, 40)
        dx, dy = rr.randint(-500, 500), rr.randint(-500, 500)
        vm = _FakeVM([], None)
        ensure_fields(vm)
        vm.align_request, vm.align_n, vm.align_i = 1, n, 0
        vm.align_step = [f32(dx / n), f32(dy / n)]
        vm.align_acc = [0.0, 0.0]
        rect = [rr.randint(-100, 600), rr.randint(-100, 400), 0, 0]
        rect[2], rect[3] = rect[0] + 90, rect[1] + 120
        e.write(sp + 0x2DD4, struct.pack('<4f', vm.align_step[0], vm.align_step[1], 0.0, 0.0))
        e.w32(sp + 0x2DE4, 0)
        e.w32(sp + 0x2DE8, n)
        e.w8(sp + 0x2DC4, 1)
        er = e.alloc(16)
        e.write(er, struct.pack('<4i', *rect))
        for _k in range(n + 1):
            process_align_request(vm, rect)
            e.call(0x0045C270, er, this=sp)
            calls += 1
            got = (e.s32s(er, 4), [rf(0x2DDC), rf(0x2DE0)], e.s32(sp + 0x2DE4), e.u8(sp + 0x2DC4))
            want = (rect, vm.align_acc, vm.align_i, vm.align_request)
            if got[0] != want[0] or struct.pack('<2f', *got[1]) != struct.pack('<2f', *want[1]) \
                    or got[2] != want[2] or got[3] != want[3]:
                say('  ProcessAlignRequest MISMATCH emu %s py %s' % (got, want))
                bad += 1
    say('emu: ProcessAlignRequest %d calls, rect / accumulators / i / flag compared: %d mismatches'
        % (calls, bad))
    # 2. InitializeAlignRequest with PopScript, the vslots and GetBallOffset stubbed
    pops = [0]
    restore_calls = [0]
    e.uc.mem_write(0x0045D830, b'\xc3')                       # ScriptSprite::PopScript -> ret
    e.uc.hook_add(UC_HOOK_CODE, lambda uc, a, s, _: pops.__setitem__(0, pops[0] + 1),
                  begin=0x0045D830, end=0x0045D830)
    e.uc.mem_write(0x0042A880, b'\xc2\x10\x00')               # XBallz::GetBallOffset -> ret 0x10

    def gbo(uc, a, s, _):
        esp = e.reg('esp')
        pt, rect, ball = e.u32(esp + 4), e.u32(esp + 12), e.s32(esp + 16)
        r = e.s32s(rect, 4)
        e.w32(pt, (r[0] + 7 * ball) & 0xFFFFFFFF)
        e.w32(pt + 4, (r[1] + 3) & 0xFFFFFFFF)
    e.uc.hook_add(UC_HOOK_CODE, gbo, begin=0x0042A880, end=0x0042A880)
    erect = e.alloc(16)
    clone = e.alloc(0x40)
    cvt = e.alloc(0x10)
    e.w32(clone, cvt)
    e.w32(cvt, e.stub(lambda em, a: 0, 1, 'thiscall'))         # clone's vdtor(1)
    vt = e.alloc(0x100)
    e.w32(sp, vt)
    e.w32(vt + 0x7C, e.stub(lambda em, a: clone, 1, 'thiscall'))                 # Clone(true)
    e.w32(vt + 0x80, e.stub(lambda em, a: restore_calls.__setitem__(0, restore_calls[0] + 1) or 0,
                            1, 'thiscall'))                                      # RestoreFromClone
    e.w32(vt + 0x28, e.stub(lambda em, a: erect, 0, 'thiscall'))                 # GetDrawRect
    bad2 = 0
    for case in range(40):
        kind = (FUDGE_ONLY, RECT_CENTRE, 3, 17, -5)[case % 5]
        data = []
        for _ in range(rr.randint(0, 9)):
            c = rr.random()
            if c < 0.55:
                data.append(rr.randint(0, 3000))
            elif c < 0.7:
                lo = rr.randint(0, 50)
                data += [RAND, lo, lo + rr.randint(-3, 9)]
            elif c < 0.8:
                data += [VB + 0x09, rr.randint(0, 9)]
            elif c < 0.88:
                data += [VB + 0x46, RAND, 1, 4]                 # soundPlay1 with a rand2 argument
            else:
                data.append(rr.choice((ALIGN_STOP, ACTION_DONE, ACTION_START, VB + 0x03)))
        data += [rr.choice((ALIGN_STOP, ACTION_DONE, ACTION_START))]
        rect = [rr.randint(0, 500), rr.randint(0, 300), 0, 0]
        rect[2], rect[3] = rect[0] + rr.randint(1, 99), rect[1] + rr.randint(1, 99)
        tx, ty = rr.randint(0, 640), rr.randint(0, 480)
        F = FG.make_fudgers('pet')
        F[FG.F_TILT].setup_align(10)
        F[FG.F_HEAD_ROT].setup_align(-20)
        seed = rr.randint(1, 1 << 30)
        # python
        vm = _FakeVM(data, MsvcRand(seed), args=(kind, tx, ty))
        vm.env.pop_reads = False             # the emulated PopScript is a bare `ret`
        vm.sprite = type('S', (), {'s': {'rect': list(rect)},
                                   'get_draw_rect': lambda self: list(self.s['rect'])})()
        n = initialize_align_request(vm, F, lambda _vm, r, b: (r[0] + 7 * b, r[1] + 3))
        # emu
        e.holdrand = seed
        e.rand_calls = 0
        st = _emu_stack(e, data)
        e.w32(sp + 0x3418, st)
        e.w32(sp + 0x32EC, 0)
        e.w8(sp + 0x2DC4, 0)
        e.write(sp + 0x2DC8, struct.pack('<3i', kind, tx, ty))
        e.write(sp + 0x2DD4, b'\0' * 0x18)
        for i, f in enumerate(FG.make_fudgers('pet')):
            if i == FG.F_TILT:
                f.setup_align(10)
            if i == FG.F_HEAD_ROT:
                f.setup_align(-20)
            e.write(sp + FG.foff(i), f.to_bytes())
        e.write(erect, struct.pack('<4i', *rect))
        pops[0] = restore_calls[0] = 0
        e.call(0x0045C320, erect, this=sp)
        msg = []
        if e.s32(st + 0x98) != vm.cur.cursor or e.s32(st + 0x84) != vm.cur.sdepth:
            msg.append('stack')
        if e.holdrand != vm.rng.s:
            msg.append('rand')
        if pops[0] != vm.env.pops:
            msg.append('pops %d/%d' % (pops[0], vm.env.pops))
        for i in range(FG.NUM_FUDGERS):
            if FG.Fudger.from_bytes(e.read(sp + FG.foff(i), FG.FUDGER_SIZE)).fields() != F[i].fields():
                msg.append('fudger %d' % i)
        req = e.u8(sp + 0x2DC4)
        if req != vm.align_request:
            msg.append('request')
        if req:
            if e.s32(sp + 0x2DE8) != vm.align_n or e.s32(sp + 0x2DE4) != 0 or \
                    e.read(sp + 0x2DD4, 16) != struct.pack('<4f', vm.align_step[0], vm.align_step[1], 0, 0):
                msg.append('steps')
            if restore_calls[0] != 1 or e.u32(sp + 0x32EC) != 0:
                msg.append('clone')
        if msg:
            say('  InitializeAlignRequest case %d (kind %d, n %d): MISMATCH %s' % (case, kind, n, msg))
            bad2 += 1
    say('emu: InitializeAlignRequest 40 cases (count + rand2 draws, 59 fudgers, -12 / -11 / ball / '
        'other, steps, clone calls): %d mismatches' % bad2)
    # 3. InitializeThrowRequest
    shl = e.alloc(0x400)
    e.w32(0x00640A40, shl)
    e.w32(sp + 0x3364, 0)
    bad3 = 0
    for case in range(40):
        data = [rr.randint(0, 3000) for _ in range(rr.randint(0, 5))]
        if rr.random() < 0.4:
            data += [RAND, 5, 9]
        if rr.random() < 0.3:
            data += [VB + 0x09, 2, ALIGN_STOP]
        data += [rr.randint(0, 3000) for _ in range(rr.randint(0, 3))] + [ACTION_DONE, 77]
        m = tuple((rr.randint(-50, 700), rr.randint(-50, 500)) for _ in range(3))
        heft = rr.choice((8, 6, 3, 0))
        seed = rr.randint(1, 1 << 30)
        F = FG.make_fudgers('pet')
        vm = _FakeVM(data, MsvcRand(seed))
        nret = initialize_throw_request(vm, F, m, heft)
        e.holdrand = seed
        st = _emu_stack(e, data)
        e.w32(sp + 0x3418, st)
        e.w32(sp + 0x3038, heft)
        for i, f in enumerate(FG.make_fudgers('pet')):
            e.write(sp + FG.foff(i), f.to_bytes())
        for k, (x, y) in enumerate(m):
            e.w32(shl + 0x2F8 + 8 * k, x & 0xFFFFFFFF)
            e.w32(shl + 0x2FC + 8 * k, y & 0xFFFFFFFF)
        e.call(0x0045C030, erect, this=sp)
        msg = []
        if e.s32(st + 0x98) != vm.cur.cursor or e.s32(st + 0x84) != vm.cur.sdepth:
            msg.append('stack')
        if e.holdrand != vm.rng.s:
            msg.append('rand')
        for i in range(FG.NUM_FUDGERS):
            if FG.Fudger.from_bytes(e.read(sp + FG.foff(i), FG.FUDGER_SIZE)).fields() != F[i].fields():
                msg.append('fudger %d' % i)
        if msg:
            say('  InitializeThrowRequest case %d %s: MISMATCH %s' % (case, nret, msg))
            bad3 += 1
    say('emu: InitializeThrowRequest 40 cases (count, rand2 draws, mouse history, tilt / roll / '
        'XTrans / YTrans, all 59 fudgers): %d mismatches' % bad3)
    del V
    return bad + bad2 + bad3


def selftest(quiet=False, emu=False):
    say = (lambda *a: None) if quiet else print
    bad = _seq_check(say)
    bad += _door_check(say)
    if emu:
        bad += emu_check(say)
    return bad == 0


def main(argv):
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--emu', action='store_true')
    ap.add_argument('--quiet', action='store_true')
    a = ap.parse_args(argv)
    good = selftest(a.quiet, a.emu)
    print('OK' if good else 'FAIL')
    return 0 if good else 1


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
