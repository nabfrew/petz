#!/usr/bin/env python3
"""The cursor sprite and the cursor's animation stack: CursorSprite (g_CursorSprite 0x00643548)
RunUpdate / HandleCursorWiggling, and XCursor (XCursor::theirCursor 0x0063B138), transcribed from
the disassembly of `Petz 4.exe` (docs/reverse-engineering/notes/tricks.md "The cursor's gestures"; mirror:
faithful/cursorsprite.js).

XCursor (the Windows cursor's animation: frames pushed on a Stack, one popped per frame)
  ctor 0x00434390, InitCursor 0x00434420: the 23 sequences of 0x0061C830 (30 dwords each, -1
  ends one): seq[0] is the cursor type it starts from (+0x64 + 8i), seq[n - 1] the type it ends
  in (+0x68 + 8i), n at +8 + 4i; +0x128 = +0x12C = 0.  Fields: the Stack (+0x124: +0x9C entries,
  +0x90 count, +0x98 read index), +0x11C the image shown, +0x120 the image last set, +0x128 the
  type the stack ends in, +0x12C the repeat count, +0x130 the loop start, +0x134 the rate (1:
  SetRate 0x00434C60 is never called), +0x138 the frame counter.
  ResetStack(t) 0x00434AD0: t == 0 -> stack cleared, +0x12C = 0, +0x130 = +0x128 = -1; else
    +0x12C = 0 only.
  JumpCutToCursor(t, b) 0x00434B10: stack cleared, +0x130 = -1, +0x12C = 0, b -> +0x120 = -1;
    +0x128 = +0x11C = t; ChangeCursorImage(t).
  PushTransitionToNeutral(t) 0x00434540: +0x128 == -1 -> stack cleared, +0x12C = 0, +0x130 =
    -1, +0x128 = +0x11C = t, ChangeCursorImage(t), return.  t == +0x128 -> nothing.  Else the
    first sequence from +0x128 to t, else the first pair (a: from +0x128, then c: from a's end
    to t), else the first triple (a, b, c), each pushed (Stack::Compress 0x00468BC0 first, then
    entries 1 .. n - 1); none found: nothing pushed.  Then +0x128 = t, +0x12C = 0, +0x138 =
    +0x134.  (The push loops' overflow test reads +0x98, which Compress has just zeroed: it never
    fires.)
  PushStoredAction(seq, n) 0x00434980: Compress; PushTransitionToNeutral(seq's start type);
    +0x130 = the count; Compress; seq's entries 1 .. n - 1 pushed; +0x12C = n, +0x128 = seq's end
    type, +0x138 = +0x134.
  Update 0x00434BB0 (PetModule::DoDrawFrame 0x0056F448, before Oberon::Run): the stack empty
    (+0x90 <= +0x98) -> +0x12C -= 1, still > 0 and +0x130 >= 0 -> the read index = +0x130 (the
    loop); else +0x138 += 1, >= +0x134 -> the entry at the read index (0x4000002F would be
    Stack::ResolveRand: no sequence holds one, so no rand()), the index + 1, +0x11C = it,
    ChangeCursorImage, +0x138 = 0.  +0x12C < 0 -> 0.
  IsCursorStackEmpty 0x00434E80: +0x90 <= +0x98.
  ChangeCursorImage(t) 0x00434D10: the Windows cursor.  Nothing while +4 (Override / Restore, which
    have no caller: always 0, left out), while the window is not the active one (shl+0x28) or
    minimized (+0x29) unless +0x274 == 5 (Desktop), for the image last set (+0x120), in the
    screen saver (+0x2B).  t -100 .. -95: Windows' arrow, hourglass and four size arrows (jump
    table 0x00434E68), else GROUP_CURSOR 1000 + t of the exe (tools/cursors.py); none loaded:
    nothing.  SetClassLongA(GCL_HCURSOR), what Windows shows from the next mouse move on; and with
    the mouse in the playpen (+0x2AC) SetCursor at once and +0x120 = t.  Mode 5 also puts the
    mouse where it is (SetCursorPos).  PORT: `class_cursor` is the class's one, which
    faithful/cursorimage.js shows over the game's picture.

CursorSprite (in every area's Host list: Area::RealGoToArea 0x00528108 MoveAlpoToHost(cursor,
area, -1); its RunClicks / RunAlways do nothing: +0x3667 = 0, no filmstrip)
  InitCursorSprite 0x005334D0 (Oberon::InitOberon): XCursor ResetStack(0),
    PushTransitionToNeutral(0); +0x3C68 = +0x3CBC = +0x3CC0 = +0x3CC4 = 0, +0x3CC8 = -1, +0x3CCC
    = NULL; ClearCursorWigglingHistory 0x00533D40 (vslot 0x2E8: the 20 samples +0x3C6C = 0).
  RunUpdate 0x00533570 (the Host vslot 8): g_ShlGlobals+0x2EE (a double click) and not +0x2D0:
    +0x49C == 0 -> PlaySoundIndex(+0x278 ? PickFrom3(2, 3, 4) : PickFrom2(3, 4), 0, 100, 0, 0)
    (one rand()), XCursor ResetStack(0), PushStoredAction(0xF, 1), PushTransitionToNeutral(0),
    PushEventToAllPetz(0x2F, g_EmptySprite, g_CursorSprite, 0).  Else neither +0x2DA nor +0x2D0
    (no button down) -> XCursor PushTransitionToNeutral(0).  Then +0x49C = max(+0x49C - 1, 0)
    and HandleCursorWiggling (vslot 0x2E4).
  HandleCursorWiggling 0x00533800:
    +0x3CC8 != -1 and the XCursor stack empty -> +0x3CC8 = -1, +0x3CCC = NULL (the gesture lives
    while its cursor animation plays).
    20 samples (+0x3C68 >= 0x14): over the 19 neighbour pairs, a change after a run of fewer than
    4 equal pairs counts (+0x3CD0 = 1 only when all 20 are equal).  >= 10 counts (a wiggle):
      the current area's pets (GetHostList(g_CurrentArea, PetzMatch, 0)); any AmIPetting (vslot
      0x5DC) -> nothing more.  None in the area -> the event.  Else pet = the first one:
      +0x3CC8 == -1 and pet IsThisATrainableTreat(s_UserGrab) (vslot 0x784) -> XCursor
      ResetStack(1), +0x3CCC = pet FindBouncyBallishPropNearSprite(s_UserGrab) (vslot 0x834):
      found -> +0x3CC8 = 0, PushStoredAction(0x13, 1), the cursor's sound 5, banner 0x1680; else
      +0x3CC8 = pet GetCurrentGesture (vslot 0x8A0): 1 -> (0x13, sound 8, banner 0xD80), 2 ->
      (0x11, 9, 0xFC0), 3 -> (0x12, 6, 0x1200), 4 -> (0x14, 7, 0x1440) (jump table 0x00533D30).
      Otherwise the event: sp1 = s_UserGrab or g_CursorSprite (a mouse held: its +0x3D54 +0x2C
      vslot 0x10(100), PORT event); PushEventToAllPetz(4, sp1, g_CursorSprite, 0).
      Then +0x3C68 = 0 and ClearCursorWigglingHistory.
    Fewer: the samples shift down by 5 (+0x3C68 = 15, the last 5 zeroed).
    The cursor's draw point (vslot 0x34) unmoved since the last call -> +0x3CC4 += 1 (frames
    still); m = 14 * (+0x274 and +0x30 ? 0x3C : 0x12C): +0x3CC4 >= m and a multiple of m ->
    PushEventToAllPetz(0x31, g_EmptySprite, g_CursorSprite, 0).  Moved -> +0x3CC4 = 0.
    The sample: x < last x -> (y < last y ? 1 : 3), else (y < last y ? 2 : 4); stored at
    +0x3C6C[+0x3C68++]; the point kept in +0x3CBC / +0x3CC0.
  PetSprite::FindBouncyBallishPropNearSprite 0x0050E620 (vslot 0x834; tools/goaltricks.py).

rand() draws: only the double click's PickFrom2 / PickFrom3 (RunUpdate).

PORT: the cursor is not in run.area (the fixtures' orders are the areas' own sprites): its
RunUpdate runs in SceneRun's RunUpdate pass at its place in the area's list, which the pass visits last
first (`run_update_slot`: SceneRun.cursor_slot, where the depth sort stops at it); a double click (+0x2EE) is not in the port's mouse input
(getattr default 0); the cursor's sounds and banners are events.  The state is one per session (g_CursorSprite / XCursor::theirCursor are globals), on
`run.session` or, without one, on the run.  `run.vars['cursorWiggles']` mirrors +0x3CC4 for the
readers that predate this module (goalevent's EventCursor 0x31, the Paint Can).
"""

SEQ_START = 0x0061C830
# XCursor's 23 sequences (0x0061C830, 0x78 bytes each; the -1 ends dropped): [from type, frames
# ..., to type]
SEQS = [
    [0, 40, 41, 42, 43, 44, 5],
    [5, 60, 61, 62, 0],
    [0, 80, 81, 82, 4],
    [4, 82, 81, 80, 0],
    [0, 200, 201, 202, 203, 204, 6],
    [6, 204, 203, 202, 201, 200, 0],
    [0, 160, 160, 161, 161, 162, 162, 1],
    [1, 180, 181, 182, 0],
    [0, 120, 121, 122, 123, 2],
    [2, 123, 122, 121, 120, 0],
    [2, 140, 141, 142, 143, 144, 145, 146, 145, 144, 143, 142, 141, 140, 2],
    [2, 220, 221, 222, 223, 224, 225, 226, 227, 228, 229, 228, 227, 226, 225, 224, 223, 222, 221, 220, 2],
    [2, 240, 241, 242, 243, 3],
    [3, 243, 242, 241, 240, 2],
    [3, 260, 261, 262, 263, 262, 261, 260, 3],
    [0, 20, 21, 22, 22, 23, 23, 24, 24, 25, 25, 24, 24, 23, 22, 21, 0],
    [0, 280, 281, 282, 283, 284, 285, 284, 283, 282, 281, 0],
    [4, 82, 300, 301, 302, 303, 302, 301, 300, 301, 302, 303, 302, 301, 300, 82, 4],
    [4, 320, 321, 322, 323, 324, 325, 324, 323, 322, 321, 322, 323, 324, 325, 324, 323, 322, 321, 320, 82, 4],
    [4, 82, 340, 341, 342, 343, 344, 345, 344, 343, 342, 341, 340, 341, 342, 343, 344, 345, 344, 343, 342, 341, 340,
     82, 4],
    [4, 82, 360, 361, 362, 363, 364, 363, 362, 361, 360, 361, 362, 363, 364, 363, 362, 361, 360, 4],
    [0, 380, 381, 382, 383, 384, 385, 7],
    [7, 385, 384, 383, 382, 381, 380, 0],
]
N_SEQ = 0x17
ARROW, WAIT = -100, -99          # CursorType's Windows cursors: IDC_ARROW, IDC_WAIT ..
SYSTEM = {-100: 0x7F00, -99: 0x7F02, -98: 0x7F84, -97: 0x7F85, -96: 0x7F82, -95: 0x7F83}
# the GROUP_CURSORs the exe has, less 1000
IMAGES = set(range(8)) | {b + i for b, n in (
    (20, 6), (40, 5), (60, 3), (80, 3), (120, 4), (140, 7), (160, 3), (180, 3), (200, 5), (220, 10), (240, 4), (260, 4),
    (280, 6), (300, 4), (320, 6), (340, 6), (360, 5), (380, 6)) for i in range(n)}
RAND_FRAME = 0x4000002F          # Stack::ResolveRand's marker (in no sequence)
N_SAMPLES = 0x14
STILL_SHELL = 0x3C               # HandleCursorWiggling: +0x274 and +0x30 (the playpen with pets)
STILL_OTHER = 0x12C
# GetCurrentGesture -> (XCursor sequence, the cursor's sound, banner): jump table 0x00533D30
GESTURE_ACTIONS = {1: (0x13, 8, 0xD80), 2: (0x11, 9, 0xFC0), 3: (0x12, 6, 0x1200), 4: (0x14, 7, 0x1440)}
PROP_ACTION = (0x13, 5, 0x1680)  # a bouncy-ballish prop near the treat: gesture 0
EV_CURSOR_WIGGLE = 4
EV_CLICK_NOTHING = 0x2F
EV_CURSOR_STILL = 0x31
CURSOR = 'cursor'                # g_CursorSprite (petbrain.CURSOR)


class XCursor:
    """XCursor::theirCursor 0x0063B138 after XCursor::XCursor 0x00434390 + InitCursor 0x00434420.  `shl`: g_ShlGlobals
    (None: a run without one, taken as active with the mouse in the playpen)."""

    def __init__(self, shl=None):
        self.shl = shl
        self.class_cursor = ARROW                # the window class's (RegisterWindowClass 0x00475EF8)
        self.frm = [s[0] for s in SEQS]          # +0x64 + 8i
        self.to = [s[-1] for s in SEQS]          # +0x68 + 8i
        self.stack = []                          # Stack +0x9C (the count +0x90 = len)
        self.read = 0                            # Stack +0x98
        self.f11C = -1
        self.f120 = -1
        self.f128 = 0
        self.f12C = 0
        self.f130 = -1
        self.f134 = 1
        self.f138 = 0

    def compress(self):
        """Stack::Compress 0x00468BC0: the read entries dropped, the read index 0."""
        if self.read:
            del self.stack[:self.read]
            self.read = 0

    def _clear(self):
        self.stack = []
        self.read = 0

    def _push_seq(self, i):
        self.compress()
        self.stack.extend(SEQS[i][1:])

    def change_cursor_image(self, t):
        """XCursor::ChangeCursorImage 0x00434D10 (the module docstring)."""
        shl = self.shl
        if _g(shl, 'f274') != 5 and shl is not None and (not getattr(shl, 'f28', 1) or _g(shl, 'f29')):
            return
        if t == self.f120 or _g(shl, 'f2B'):
            return
        if t not in SYSTEM and t not in IMAGES:                  # LoadCursorA: NULL
            return
        self.class_cursor = t
        r = getattr(shl, 'r2AC', None)
        if r is not None:
            x, y = _g(shl, 'f2F8'), _g(shl, 'f2FC')
            if not (r[0] <= x < r[2] and r[1] <= y < r[3]):
                return
        self.f120 = t

    def is_cursor_stack_empty(self):
        """XCursor::IsCursorStackEmpty 0x00434E80."""
        return len(self.stack) <= self.read

    def reset_stack(self, t):
        """XCursor::ResetStack 0x00434AD0."""
        if t == 0:
            self._clear()
            self.f12C = 0
            self.f130 = -1
            self.f128 = -1
        else:
            self.f12C = 0

    def jump_cut_to_cursor(self, t, b=False):
        """XCursor::JumpCutToCursor 0x00434B10."""
        self._clear()
        self.f130 = -1
        self.f12C = 0
        if b:
            self.f120 = -1
        self.f128 = self.f11C = t
        self.change_cursor_image(t)

    def push_transition_to_neutral(self, t):
        """XCursor::PushTransitionToNeutral 0x00434540."""
        cur = self.f128
        if cur == -1:
            self._clear()
            self.f12C = 0
            self.f130 = -1
            self.f128 = self.f11C = t
            self.change_cursor_image(t)
            return
        if t == cur:
            return
        frm, to = self.frm, self.to
        path = None
        for i in range(N_SEQ):
            if frm[i] == cur and to[i] == t:
                path = (i,)
                break
        if path is None:
            for a in range(N_SEQ):
                if frm[a] != cur:
                    continue
                for c in range(N_SEQ):
                    if frm[c] == to[a] and to[c] == t:
                        path = (a, c)
                        break
                if path is not None:
                    break
        if path is None:
            for a in range(N_SEQ):
                if frm[a] != cur:
                    continue
                for b in range(N_SEQ):
                    if frm[b] != to[a]:
                        continue
                    for c in range(N_SEQ):
                        if frm[c] == to[b] and to[c] == t:
                            path = (a, b, c)
                            break
                    if path is not None:
                        break
                if path is not None:
                    break
        for i in path or ():
            self._push_seq(i)
        self.f128 = t
        self.f12C = 0
        self.f138 = self.f134

    def push_stored_action(self, seq, n):
        """XCursor::PushStoredAction 0x00434980."""
        self.compress()
        self.push_transition_to_neutral(self.frm[seq])
        self.f130 = len(self.stack)
        self._push_seq(seq)
        self.f12C = n
        self.f128 = self.to[seq]
        self.f138 = self.f134

    def update(self):
        """XCursor::Update 0x00434BB0."""
        if len(self.stack) <= self.read:
            self.f12C -= 1
            if self.f12C > 0 and self.f130 >= 0:
                self.read = self.f130
        else:
            self.f138 += 1
            if self.f138 >= self.f134:
                v = self.stack[self.read]
                if v == RAND_FRAME:
                    raise AssertionError('XCursor: Stack::ResolveRand (no sequence has a random frame)')
                self.read += 1
                self.f11C = v
                self.change_cursor_image(v)
                self.f138 = 0
        if self.f12C < 0:
            self.f12C = 0


class CursorSprite:
    """g_CursorSprite's own fields after InitCursorSprite 0x005334D0, and the XCursor."""

    def __init__(self, shl=None):
        self.xc = XCursor(shl)
        self.vars = {}                       # s3BA4: the draw rect log (AlpoSprite::RunAlways)
        self.xc.reset_stack(0)
        self.xc.f120 = 0                     # (the ctor runs before the mouse is read: +0x2F8 = +0x2FC = 0, in the playpen)
        self.xc.push_transition_to_neutral(0)
        self.f3C68 = 0                       # samples taken
        self.samples = [0] * N_SAMPLES       # +0x3C6C
        self.f3CBC = 0                       # the last point
        self.f3CC0 = 0
        self.f3CC4 = 0                       # frames the cursor stayed still
        self.f3CC8 = -1                      # the gesture (GetCurrentGesture; 0: a prop)
        self.f3CCC = None                    # the prop (FindBouncyBallishPropNearSprite)
        self.f3CD0 = 0
        self.clear_history()

    def clear_history(self):
        """CursorSprite::ClearCursorWigglingHistory 0x00533D40 (vslot 0x2E8)."""
        self.samples = [0] * N_SAMPLES


def cursor_foley(run, kind):
    """g_CursorSprite->PlayFoleySound(kind, -1) 0x00522EC0 (vslot 0x2AC): GetAdjValue(7) of the cursor
    is in no flavor group, so the default group's sound (a draw only for kind 0x11), from
    Sounds_Global."""
    from toybeh._foley import play_foley_sound
    run.event(None, 'cursorFoley', kind)
    play_foley_sound(run, {'id': CURSOR, 'vars': {'adj': [0] * 8}}, kind, -1)


def get(run):
    """The session's (or the lone run's) cursor sprite, made at first use (InitCursorSprite)."""
    owner = getattr(run, 'session', None) or run
    c = getattr(owner, 'cursor_sprite_state', None)
    if c is None:
        c = CursorSprite(_shl(run))
        owner.cursor_sprite_state = c
    elif getattr(c.xc, 'shl', 0) is None:
        c.xc.shl = _shl(run)
    return c


def xcursor(run):
    return get(run).xc


def _shl(run):
    """g_ShlGlobals as the run has it: the session's / the case run's, else the first brain's."""
    shl = getattr(run, 'shl', None)
    if shl is not None:
        return shl
    for b in getattr(run, 'beh', {}).values():
        br = getattr(b, 'brain', None)
        if br is not None:
            return br.shl
    return None


def cursor_reload(run):
    """The end of PetModule::DoDrawFrame (0x0056F4CB): g_ShlGlobals+0x2C4 (a closet has loaded its shelf under
    the hourglass) -> 0, JumpCutToCursor(0, 0)."""
    c = getattr(run, 'closet', None)
    shl = c.shl() if c is not None else _shl(run)
    if _g(shl, 'f2C4'):
        shl.f2C4 = 0
        xcursor(run).jump_cut_to_cursor(0, False)


def _g(shl, k):
    return getattr(shl, k, 0) if shl is not None else 0


def _push_all(run, e, sp1, sp2):
    import petsensors as PS
    PS.push_event_to_all_petz(run, e, sp1, sp2, None)


def _user_grab(run):
    """AlpoSprite::s_UserGrab_ptr 0x00643204 (run.vars['sUserGrab'])."""
    return run.vars.get('sUserGrab')


def into_list(run, lst):
    """PORT: puts CURSOR into a list Host::GetHostList made of the area (tools/spritesearch.py leaves it out) at its place."""
    after = run.area[run_update_slot(run):]
    lst.insert(next((i for i, q in enumerate(lst) if any(q is p for p in after)), len(lst)), CURSOR)


def get_speed(run):
    """GetSpeed (vslot 0x280) of g_CursorSprite: AlpoSprite's 0x00520CC0, the double +0x3BD8, 0.0 from the ctor
    (0x005204B0).  Written by StateMetascript's cue 6 alone (0x004A0775; tools/petbrain.py _metascript_push_cue)."""
    return get(run).vars.get('s3BD8', 0.0)


def set_speed(run, v):
    """SetSpeed (vslot 0x284) 0x00520CD0 on g_CursorSprite."""
    get(run).vars['s3BD8'] = float(v)


def set_angle(run, a):
    """SetAngle (vslot 0x28C) 0x00520CF0 on g_CursorSprite: +0x3BE0."""
    get(run).vars['s3BE0'] = float(a)


def run_update_slot(run):
    """PORT: the cursor's index in the area's list, of which it is a member in the original (Area::RealGoToArea
    0x005280FA): SceneRun.cursor_slot.  A scene without a session, not sorted yet: by its key, after the last sprite
    whose rect bottom + z <= the cursor's y."""
    if getattr(run, 'session', None) is not None or getattr(run, 'before_cursor', None) is not None:
        return run.cursor_slot()
    cy = run.cursor_point()[1]
    pos = 0
    for i, p in enumerate(run.area):
        if p['rect'][3] + p.get('z', 0) <= cy:
            pos = i + 1
    return pos


def _buttons(run, shl):
    """+0x2DA or +0x2D0: a mouse button down this frame (a scene run without a session: its own)."""
    if shl is not None:
        return _g(shl, 'b2DA') or _g(shl, 'b2D0')
    return getattr(run, 'button', False) or getattr(run, 'rhist', [0])[0]


def run_update(run):
    """CursorSprite::RunUpdate 0x00533570."""
    c = get(run)
    xc = c.xc
    shl = _shl(run)
    if _g(shl, 'b2EE') and not _g(shl, 'b2D0'):
        if _g(shl, 'f49C') == 0:
            from locomote import crand
            if _g(shl, 'f278'):
                snd = (2, 3, 4)[crand(run.rng, 3)]          # PickFrom3 0x0046BF50
            else:
                snd = (3, 4)[crand(run.rng, 2)]             # PickFrom2 0x0046BF20
            run.event(None, 'cursor.playSoundIndex', snd, 0, 100, 0, 0)
            xc.reset_stack(0)
            xc.push_stored_action(0xF, 1)
            xc.push_transition_to_neutral(0)
            import goalexec as GE
            _push_all(run, EV_CLICK_NOTHING, GE.EMPTY, CURSOR)
    elif not _buttons(run, shl):
        xc.push_transition_to_neutral(0)
    if shl is not None:
        shl.f49C = max(_g(shl, 'f49C') - 1, 0)
    handle_cursor_wiggling(run)


def _area_pets(run):
    import spritesearch as SS
    lst = []
    SS.get_host_list(SS.area_host(run), lst, SS.PetzMatch(), 0, run)
    return lst


def _brain(sp):
    p = sp.get('pet') if isinstance(sp, dict) else None
    return getattr(p, 'brain', None) if p is not None else None


def handle_cursor_wiggling(run):
    """CursorSprite::HandleCursorWiggling 0x00533800 (vslot 0x2E4)."""
    import goalexec as GE
    c = get(run)
    xc = c.xc
    if c.f3CC8 != -1 and xc.is_cursor_stack_empty():
        c.f3CC8 = -1
        c.f3CCC = None
    if c.f3C68 >= N_SAMPLES:
        s = c.samples
        run_ = changes = 0
        c.f3CD0 = 1
        for i in range(N_SAMPLES - 1):
            if s[i] != s[i + 1]:
                if run_ < 4:
                    changes += 1
                run_ = 0
                c.f3CD0 = 0
            else:
                run_ += 1
        if changes >= 10:
            pets = _area_pets(run)
            petting = False
            for q in pets:
                b = _brain(q)
                if b is not None and b.am_i_petting():          # vslot 0x5DC
                    petting = True
            grab = _user_grab(run)
            event = not petting
            if pets and not petting:
                b = _brain(pets[0])
                trainable = b is not None and b.is_this_a_trainable_treat(grab)   # vslot 0x784
                if c.f3CC8 == -1 and trainable:
                    event = False
                    xc.reset_stack(1)
                    c.f3CCC = b.find_bouncy_ballish_prop_near_sprite(grab)        # vslot 0x834
                    if c.f3CCC is not None:
                        c.f3CC8 = 0
                        act = PROP_ACTION
                    else:
                        c.f3CC8 = b.get_current_gesture()                         # vslot 0x8A0
                        act = GESTURE_ACTIONS.get(c.f3CC8)
                    if act is not None:
                        xc.push_stored_action(act[0], 1)
                        run.event(None, 'cursor.sound', act[1])              # XSound::XSoundPlay
                        run.event(None, 'banner', act[2])                    # BannerAble::s_BEvent
                        import banner as BN
                        BN.global_event(run, act[2] // 0x240)
            if event:
                sp1 = grab if grab is not None else CURSOR
                if grab is not None and grab.get('mouse'):
                    grab['mouse_obj'].bio[1].set_val(100)    # its fear +0x3D54 + 0x2C, vslot 0x10
                _push_all(run, EV_CURSOR_WIGGLE, sp1, CURSOR)
            c.f3C68 = 0
            c.clear_history()
        else:
            c.samples = s[5:] + [0] * 5
            c.f3C68 = 15
    x, y = run.cursor_point()                                    # vslot 0x34
    if x != c.f3CBC or y != c.f3CC0:
        c.f3CC4 = 0
    else:
        c.f3CC4 += 1
        shl = _shl(run)
        m = 14 * (STILL_SHELL if _g(shl, 'f274') and _g(shl, 'f30') else STILL_OTHER)
        if c.f3CC4 >= m and c.f3CC4 % m == 0:
            _push_all(run, EV_CURSOR_STILL, GE.EMPTY, CURSOR)
    if x < c.f3CBC:
        v = 1 if y < c.f3CC0 else 3
    else:
        v = 2 if y < c.f3CC0 else 4
    c.samples[c.f3C68] = v
    c.f3CBC, c.f3CC0 = x, y
    c.f3C68 += 1
    run.vars['cursorWiggles'] = c.f3CC4


def sprite_freed(run, sp):
    """PORT (the freed-sprite walk, sceneanim.fix_should_i_be_deleted): +0x3CCC is a raw pointer in
    the original; the port empties it so a freed prop is not handed to a trick plan."""
    c = get(run)
    if c.f3CCC is sp:
        c.f3CCC = None


def _selftest():
    xc = XCursor()
    xc.reset_stack(0)
    xc.push_transition_to_neutral(0)
    assert xc.f128 == 0 and xc.is_cursor_stack_empty()
    xc.push_stored_action(0x13, 1)                   # 0 -> 4 (seq 2: 4 entries), then 24
    assert len(xc.stack) == 4 + 24 and xc.f128 == 4, (len(xc.stack), xc.f128)
    n = 0
    while not xc.is_cursor_stack_empty():
        xc.update()
        n += 1
    assert n == 28, n
    xc.push_transition_to_neutral(1)                 # 4 -> 0 -> 1: seq 3 then seq 6
    assert len(xc.stack) == 4 + 7, len(xc.stack)
    xc.push_transition_to_neutral(3)                 # 1 -> 0 -> 2 -> 3: seq 7, 8, 12
    assert xc.f128 == 3
    xc.jump_cut_to_cursor(4)
    xc.push_stored_action(0x11, 2)                   # 4 -> 4: nothing, 16 entries, twice
    n = 0
    while not xc.is_cursor_stack_empty() or xc.f12C > 0:
        xc.update()
        n += 1
        assert n < 100
    assert n == 16 + 1 + 16 + 1, n                   # the loop: one empty frame re-reads +0x130
    shl = type('Shl', (), {'f28': 1, 'f274': 2, 'r2AC': (0, 0, 1024, 768), 'f2F8': 5, 'f2FC': 5})()
    assert all(v in IMAGES for s in SEQS for v in s)
    xc = XCursor(shl)
    xc.jump_cut_to_cursor(5)
    assert (xc.class_cursor, xc.f120) == (5, 5)
    shl.f28 = 0
    xc.jump_cut_to_cursor(4)                         # another program's window is in front
    assert (xc.class_cursor, xc.f120, xc.f11C) == (5, 5, 4)
    shl.f28, shl.f2F8 = 1, 1024
    xc.jump_cut_to_cursor(4)                         # the mouse is outside the playpen: the class's only
    assert (xc.class_cursor, xc.f120) == (4, 5)
    xc.jump_cut_to_cursor(9)                         # no such resource
    assert (xc.class_cursor, xc.f120) == (4, 5)
    print('OK')


if __name__ == '__main__':
    _selftest()
