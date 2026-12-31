#!/usr/bin/env python3
"""The carrying case, its pet door and how a pet comes out of it (docs/reverse-engineering/notes/petcase.md).

Transcribed from Petz 4.exe (VAs):
  Sprite_Case      ctor 0x0055C150, InitCase 0x0055C6C0, FixRects 0x0055D9F0, RunUpdate 0x0055D310,
                   Draw 0x0055F200, AreaMoveCode 0x0055E4B0, PickLoadPetz 0x0055E620,
                   LoadPetz 0x0055E9E0 (vslot 0x2E0), RunClicks 0x0055CE30, PickPetz 0x0055E650
  Sprite_Door      ctor 0x00561A60, InitDoor 0x00561BD0, RunUpdate 0x00561F50, FixRects 0x00562230,
                   SetOpen 0x00562570, SetDone 0x005624C0, MoveAlpoInside 0x00562210, Draw 0x005626A0,
                   RunClicks 0x00561DA0
  states           StatePreExitPetDoor 0x004A15B0 (0xE), StateWaitBehindPetDoor 0x004A22E0 (0xF),
                   StateExitPetDoor 0x004A2DC0 (0x10)
  PetModule        CheckForPetToComeOut 0x0056EC60 and its helpers 0x0056E600..0x0056EAE0

Conventions as tools/petbrain.py: a state is `state_x(b, enter, exit_)` (the enter call also runs
the tick body, as Execute does); `STATES` maps state numbers to them for merging into
petbrain.STATES.  What Brain does not have yet is in `CaseMixin` (each method names its VA).
Every rand() is `(rand() >> 2) % n` on the run's shared MsvcRand, in the original's order.

  python tools/petcase.py          self-test: default case, a fake pet through 0xE -> 0x10
"""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import x87
import scene as S  # noqa: E402
import textdraw as TD  # noqa: E402
import banner as BN  # noqa: E402
from scenebeh._engine import cdiv, get_draw_point, intersects, alpo_run_always  # noqa: E402

REZ = os.path.join(S.ROOT, 'res', 'Petz_4_Rez')
CASE_ICONS = ('CASEICON_CATF', 'CASEICON_CATM', 'CASEICON_DOGF', 'CASEICON_DOGM')
END = 0x40000063                       # endPos (scriptvm.END)

ST_PRE_EXIT_PET_DOOR = 0x0E
ST_WAIT_BEHIND_PET_DOOR = 0x0F
ST_EXIT_PET_DOOR = 0x10
ST_DOOR_STATES = (0x0E, 0x0F, 0x10, 0x0D)     # the 0x004A1AC8 test (0xD = EnterPetDoor's)

SIZE_GROUPS = ('SizeAA', 'SizeBA')            # 0x006303E4 (by Case Size +0x3C68)
SIZE_GROUPS_TRAVEL = ('SizeAB', 'SizeBB')     # 0x006303EC (DownloadArea && GetIsTravelEnv)
BUTTONS = ('ButtA', 'ButtB', 'ButtC', 'ButtD', 'ButtE')
SPOT_OFFSET = (20, 400)                       # InitCase's default "Case Spot" = frame centre + this
CASE_ADJ = ((6, 4), (7, 8), (8, 100), (9, 100), (10, 70), (0x16, 20))   # SetAdjValue (vslot 0x190)
DOOR_ADJ0 = 2                                 # InitDoor LoadInfo(.., "Door", 2): DoorMatch adj 0


def crand(rng, n):
    """(rand() >> 2) % n (rand() >= 0, so C's % is a plain modulo)."""
    return (rng.rand() >> 2) % n


def _brain(sp):
    """A pet sprite's brain (petsprite.PetSprite.brain); None stays None."""
    if isinstance(sp, dict) and 'pet' in sp:
        return getattr(sp['pet'], 'brain', None) or sp['pet']
    return sp


def _is_pet(v, b):
    """A pet pointer kept as a sprite or as its brain (g_ShlGlobals+0x2C8) == the pet b (a brain, or None)."""
    return v is not None and b is not None and (v is b or v is b.sprite)


def warning_with_shutoff(run, s, err, caption, prologue, flag):
    """WarnErr::WarningMessageWithShutoff 0x00471460, `flag` the g_DlgGlobals byte its "don't show again"
    clears (tools/oberon.py); without a session an event."""
    ses = getattr(run, 'session', None)
    if ses is not None:
        ses.warning_with_shutoff(err, caption, prologue, flag)
    else:
        run.event(s, 'warning', err, caption, prologue)


def centre(r):
    """The inlined XTRect centre (cdq; sub; sar 1): 0x004A7ED0."""
    return cdiv(r[0] + r[2], 2), cdiv(r[1] + r[3], 2)


def offset(r, dx, dy):
    return [r[0] + dx, r[1] + dy, r[2] + dx, r[3] + dy]


def _sprite(sid, strip, frame, rect, z=0, flag=True):
    """A scene sprite dict like sceneanim's props (AlpoSprite ctor: z bias +0x3B70 = 0,
    re-sort byte +0x3B7C = 1)."""
    from sceneanim import FilmPlayer
    s = {'id': sid, 'strip': strip, 'frame': frame, 'rect': list(rect), 'z': z, 'flag': flag,
         'draw': None, 'zfix': None, 'zmode': None, 'stacked': False, 'vars': {}, 'armed': True}
    s['player'] = FilmPlayer(strip)
    s['player'].cur = frame
    return s


def sound_bank(name):
    """XSoundInit's TXT bank in Petz 4 Rez.dll (tools/xsound.py), or None without res/."""
    try:
        import xsound as X
        return ('Petz_4_Rez', name, X.load_bank('Petz_4_Rez', name))
    except Exception:
        return ('Petz_4_Rez', name, None)


def host_dirty(run, s, rect=None):
    """The case's / the adoption board's SetDirty: AlpoSprite::SetDirty(rect, true) 0x00520890 (vslot 0x48), no
    rect: SetDirty(true) 0x00521E90 (vslot 0x4C), the whole sprite."""
    if s is None:                                      # (still in its making)
        return
    if rect is None:
        s['xs_dirty'] = s['xs_whole'] = True
    else:
        import hold
        hold.set_dirty_rect(run, s, rect, True)


# ============================================================================================ door
class Door:
    """Sprite_Door (0x3CAC bytes).  Fields by offset:
    +0x3C68 state (0 shut, 1 open forwards, 2 open backwards), +0x3C6D hold, +0x3C6E locked
    (= g_ShlGlobals+0x386 "Want Door Locked" every RunUpdate), +0x3C70 door rect, +0x3C80 lock rect,
    +0x3C90 lock frame, +0x3C94 / +0x3C98 first / last LockA frame.  Its Host (+0x3430,
    InitHost(3, false, 0)) holds the pets behind the door: `inside`."""

    def __init__(self, run, case, strip=None):
        # ctor 0x00561A60: +0x3665/+0x3667/+0x3668/+0x3669/+0x366A = 0 (not clipable, not physical)
        self.run = run
        self.case = case
        self.state = 0
        self.hold = 0
        self.locked = 0
        self.rect = [0, 0, 0, 0]
        self.lock_rect = [0, 0, 0, 0]
        self.lock_cur = self.lock_lo = self.lock_hi = 0
        self.inside = []              # host list (Brain-like objects with .pet.s)
        self.strip = strip or S.Strip(REZ, 'CASEDOOR')
        self.s = None

    # -- InitDoor 0x00561BD0 (id, "Case") ------------------------------------------------------
    def init_door(self, sid='case:door'):
        """LoadInfo(id, "Door", 2); filmstrip sprintf("\\Art\\Sprites\\%s\\%sDoor.flm") ->
        \\Art\\Sprites\\Case\\CaseDoor.flm (Sprite_Adpt's: Adpt\\AdptDoor.flm, tools/adoption.py);
        JumpCut DoorA; SetDrawRect(DoorA bounds); lock frames = LockA .. LockA + count - 1;
        XSoundInit Sounds_Door.txt; Oberon::AddAlpo; InitHost(3, false, 0); FixRects(0)."""
        st = self.strip
        da = st.comment_index('DoorA')
        self.s = _sprite(sid, st, da, st.bounds(da))
        self.s['player'].jump_cut(da)
        self.s['vars']['moved'] = True                  # SetDrawRect (no ClipToPlaypen: +0x3665 = 0)
        la = st.comment_index('LockA')
        self.lock_cur = self.lock_lo = la
        self.lock_hi = la + st.comment_count(la) - 1
        self.s['sounds'] = sound_bank('SOUNDS_DOOR')
        self.s['vars']['hosted'] = []                   # InitHost(3, false, 0): the pets inside
        self.s['vars']['eopen'] = 3
        # InitAlpoSprite(LoadInfo(id, "Door"), EType 2) (0x00561C0C..0x00561C28): DoorMatch's adj 0
        from sceneanim import init_alpo
        init_alpo(self.s, {'name': 'Door', 'etype': DOOR_ADJ0})
        self.fix_rects(False)

    def set_draw_rect(self, r):
        """AlpoSprite::SetDrawRect 0x005221C0 (the door is not clipable)."""
        self.s['rect'] = list(r)
        self.s['vars']['moved'] = True
        self.s['vars']['s3BB4'] = [0, 0, 0, 0]
        self.set_dirty(self.s['rect'])

    def set_dirty(self, rect):
        """The door's SetDirty reaches the case: AlpoSprite::SetDirty 0x00521E90 -> the host's SetDirty(the rect
        now, true) (the door's own +0x13C, set while it had no host, is never cleared: no DrawSprites has it in its
        list).  So a new frame dirties its own rect only: what the old one alone covered stays in the picture (the
        lock beside the door when it opens backwards, seen in the running game)."""
        host_dirty(self.case.run, getattr(self.case, 's', None), rect)

    def fix_rects(self, force):
        """Sprite_Door::FixRects 0x00562230: when moved (+0x3BD0) or forced: the door rect and the
        lock rect follow the draw rect (off = rect.tl - bounds(cur).tl); the pets inside move by the
        change of the door rect's centre and get it as clip rect (+0x32A8..+0x32B4)."""
        v = self.s['vars']
        if not (v.get('moved') or force):
            return
        v['moved'] = False
        st = self.strip
        b = st.bounds(self.s['player'].cur)
        dx, dy = self.s['rect'][0] - b[0], self.s['rect'][1] - b[1]
        ox, oy = centre(self.rect)
        self.rect = offset(st.bounds(st.comment_index('DoorA')), dx, dy)
        self.lock_rect = offset(st.bounds(st.comment_index('LockA')), dx, dy)
        nx, ny = centre(self.rect)
        for b in self.inside if v.get('s3BA4') else ():      # 0x00562397: no RunAlways yet, no pets moved
            px, py = get_draw_point(b.pet.s)
            b.set_draw_point(px + nx - ox, py + ny - oy)
            b.clip_rect = list(self.rect)

    def set_open(self, state, hold):
        """Sprite_Door::SetOpen 0x00562570.  QUIRK: the second group is "OpenA" for state 1, which [ORIG-BUG OB-36]
        CASEDOOR.flm does not have (PushGroup ignores it); state 2 pushes BackA."""
        if state == 0:
            self.hold = 0
            return
        self.state = state
        self.hold = hold
        p = self.s['player']
        p.reset(True)
        p.push_group('OpenForwA' if state == 1 else 'OpenBackA')
        p.push_group('OpenA' if state == 1 else 'BackA')
        self.play_sound(crand(self.run.rng, 8) + 8)              # DoorOpen01..08
        self.set_dirty(self.s['rect'])                           # 0x00562685: the host's SetDirty(GetDrawRect, true)

    def set_done(self):
        """Sprite_Door::SetDone 0x005624C0."""
        self.state = 0
        self.hold = 0
        p = self.s['player']
        p.reset(False)
        da = self.strip.comment_index('DoorA')
        p.jump_cut(da)
        self.set_draw_rect(self.strip.bounds(da))
        self.update_filmstrip_and_rect()

    def play_sound(self, idx):
        """AlpoSprite::PlaySoundIndex (vslot 0x2A8) (idx, 0, 100, 0, 0): no rand()."""
        self.run.sound(self.s, idx, 0, 100, 0, 0)

    def move_alpo_inside(self, b):
        """Sprite_Door::MoveAlpoInside 0x00562210 -> Host::MoveAlpoInside 0x0053E1E0 ->
        Oberon::MoveAlpoToHost(pet, door host, -1): out of its host, appended to the door's."""
        b.leave_host()
        self.inside.append(b)
        self.s['vars']['hosted'].append(b.pet.s)      # the Host list as the sprite searches see it
        self.hosted_changed()
        b.host = self

    def hosted_changed(self):
        """AlpoSprite::AddAlpoExtraCode 0x00521F90 / RemAlpoExtraCode 0x00522000 on the door: the case's
        FixRects(1), the door's SetDirty(true)."""
        self.case.fix_rects(True)
        self.set_dirty(self.s['rect'])

    def run_always(self):
        """AlpoSprite::RunAlways 0x00521680: Host::RunAlways (the pets inside) then armed."""
        for b in self.inside:
            alpo_run_always(b.pet.s)
        alpo_run_always(self.s)

    def run_update(self, run):
        """Sprite_Door::RunUpdate 0x00561F50 (Host vslot 8)."""
        # AlpoSprite::RunUpdate 0x005217F0 -> Host::RunUpdate 0x0053D1B0 (+8 = 1, EOpen 3): the
        # pets inside, last first, count read once
        n = len(self.inside)
        for i in range(n - 1, -1, -1):
            if i < len(self.inside):
                self.inside[i].pet.update(run, self.inside[i].pet.s)
        self.locked = run_shl(run).f386
        p = self.s['player']
        if p.empty():
            if self.state != 0:
                if not self.hold and not self._clicked(run):
                    p.push_group('ShutForwA' if self.state == 1 else 'ShutBackA')
                    p.push_group('DoorA')
                    self.play_sound(crand(run.rng, 8) + 8)       # DoorOpen01..08
                    import cursorsprite
                    cursorsprite.xcursor(run).push_transition_to_neutral(0)
                    self.state = 0
                    self.lock_cur = self.lock_lo
            else:
                old = self.lock_cur
                if self.locked:
                    self.lock_cur = min(old + 1, self.lock_hi)
                else:
                    self.lock_cur = max(old - 1, self.lock_lo)
                if self.lock_cur != old:
                    if self.locked and old == self.lock_lo + 1:
                        self.play_sound(crand(run.rng, 3) + 0x14)    # LockOpen01..03
                    elif not self.locked and old == self.lock_hi - 1:
                        self.play_sound(crand(run.rng, 3) + 0x17)    # LockShut01..03
                    self.set_dirty(self.lock_rect)               # 0x0056217E (and the parent's again: 0x005621E5)
        self.update_filmstrip_and_rect()

    def _clicked(self, run):
        """0x00561FB8: g_ShlGlobals+0x2DA (the button is down this frame: held, not only pressed)
        with the cursor (+0x2F8) in the door's draw rect (vslot 0x28 GetDrawRect of [esi-0x3430],
        the door sprite): the door stays open while the user holds the button on it."""
        return button_down(run) and cursor_in(run, self.s['rect'])

    def run_clicks(self, run):
        """Sprite_Door::RunClicks 0x00561DA0 (Host vslot 0), from the case's Host::RunClicks
        0x0053D0E0 (slot 9 of the case host) or, with the case host's state 0 (Case Size 0),
        directly from Sprite_Case::RunClicks 0x0055CE43.
        AlpoSprite::RunClicks 0x00521210 first: Host::RunClicks (0x0052124E) over the pets inside, last
        first (PetSprite::RunClicks 0x0054E510: a baby its mother carries behind the door gets its NewState(9),
        0x0054E992); the door is not grabable (+0x3667 = 0), so nothing else.  Then: GetGrabbing (vslot 0x220, +0x3C40), AlpoSprite::s_UserGrab and
        s_UserStop (+0xC) must be empty and the cursor in the door's draw rect (vslot 0x28).  The
        s_UserStop claim needs an Area parent (dynamic_cast<Area>(+0x3B68)): the door's parent is
        the case, so the door never claims it.  On a press frame (+0x2DA and not +0x2DB):
        g_ShlGlobals+0x49C = 10; nothing while the door's frame stack plays (count +0x90 > cursor
        +0x98); a press in the lock rect (+0x3C80) toggles the lock (g_ShlGlobals+0x386 "Want Door
        Locked" = !locked, +0x3C6E = !locked); anywhere else XCursor::PushTransitionToNeutral(7)
        and SetOpen(2, 0): the door swings open backwards with no hold (no rand() but SetOpen's)."""
        for i in range(len(self.inside) - 1, -1, -1):
            if i < len(self.inside):
                self.inside[i].pet.click(run, self.inside[i].pet.s)
        if user_grab(run) or user_stopped(run):
            return
        if not cursor_in(run, self.s['rect']):
            return
        if not press_frame(run):
            return
        shl = run_shl(run)
        shl.f49C = 10
        if not self.s['player'].empty():
            return
        if cursor_in(run, self.lock_rect):
            shl.f386 = int(not self.locked)
            self.locked = int(not self.locked)
            return
        import cursorsprite
        cursorsprite.xcursor(run).push_transition_to_neutral(7)
        self.set_open(2, 0)

    def update_filmstrip_and_rect(self):
        """AlpoSprite::UpdateFilmstripAndRect 0x005220F0 (vslot 0x1FC) then FixRects(0)."""
        s = self.s
        if not s['armed']:
            return
        s['armed'] = False
        r = list(s['rect'])
        new = s['player'].update(r, self.run.rng)
        s['frame'] = s['player'].cur
        if new:
            self.set_draw_rect(r)
            self.case.fix_rects(True)                            # 0x0052219F: the host's FixRects(1)
        self.fix_rects(False)

    def draw_ops(self):
        """Sprite_Door::Draw 0x005626A0: the pets inside (vslot 0x70; GetHostList(Match()) 0x00562708: not one
        flagged by SetShouldIBeDeleted, the mother of a grown-up baby), the door frame, then the
        lock frame at +0x3C80 when shut with an empty frame stack."""
        ops = [('pet', b.pet.s) for b in self.inside if not b.pet.s.get('vars', {}).get('delete')]
        ops.append(('frame', self.strip, self.s['frame'], self.s['rect'][:2]))
        if self.state == 0 and self.s['player'].empty():
            ops.append(('frame', self.strip, self.lock_cur, self.lock_rect[:2]))
        return ops


# ============================================================================================ case
class Case:
    """Sprite_Case (0x3D8C bytes, g_Case_ptr 0x00643E2C).  Its Host (+0x3430) is
    InitHost(2, true, 10): EOpen 2, so Host::RunUpdate never runs its children (the door is
    updated explicitly by RunUpdate)."""

    def __init__(self, run, size=1, spot=None, travel=False, strip=None, door_strip=None):
        self.run = run
        self.travel = travel       # the parent area's GetIsTravelEnv (DownloadArea vslot 0x120)
        self.strip = strip or S.Strip(REZ, 'CASE')
        self._ctor(run.rng)
        self.init_case(size, spot, travel, door_strip)

    # -- ctor 0x0055C150 ------------------------------------------------------------------------
    def _ctor(self, rng):
        """+0x3668 = +0x366A = +0x3BB0 = 0; Case Size +0x3C68 = 1; the 5 button rects / states and
        2 icon rects zeroed; +0x3D2C = -1; door +0x3D40 = NULL; grid +0x3D54 cols 3, +0x3D58 rows
        3, +0x3D5C slots 9; then 9 slot points (+0x3D74) = ((rand()>>2) % 6 - 3, -6): 9 draws."""
        self.size = 1
        self.buttons = [[0, 0, 0, 0] for _ in BUTTONS]     # +0x3C6C + 0x10 i
        self.bstate = [0] * 5                              # +0x3CBC + 4 i (0 up, 1 held, 2 released on it)
        self.press = [0] * 5                               # +0x3CD0 + 4 i (frame offset: 1 = drawn pressed)
        self.out = [0] * 5                                 # +0x3CE4 + i (held, cursor off the button)
        self.icons = [[0, 0, 0, 0], [0, 0, 0, 0]]          # +0x3CEC, +0x3CFC
        self.pick_slots = [None, None]                     # +0x3D0C smart pointers (+0x3D18, +0x3D28)
        self.pick = -1                                     # +0x3D2C
        self.icon_strips = None                            # +0x3D30..+0x3D3C
        self.breed_icons = {}                              # (breed, name) -> the breed DLL's icon strip
        self.door = None                                   # +0x3D40
        self.toyz = [0, 0, 0, 0]                           # +0x3D44
        self.cols, self.rows, self.nslots = 3, 3, 9        # +0x3D54, +0x3D58, +0x3D5C
        self.slot_w = self.slot_h = 0                      # +0x3D60, +0x3D64
        self.slot_rects = [[0, 0, 0, 0] for _ in range(9)] # +0x3D68
        self.slot_points = []                              # +0x3D74
        for _ in range(9):
            self.slot_points.append((crand(rng, 6) - 3, -6))
        self.ledge = None                                  # +0x3678
        self.host_state = 0                                # +0x353C (EOpen)
        self.toys = []                                     # shelf toys (none in the port)

    # -- InitCase 0x0055C6C0 --------------------------------------------------------------------
    def size_group(self, travel):
        return (SIZE_GROUPS_TRAVEL if travel else SIZE_GROUPS)[self.size]

    def init_case(self, size, spot, travel, door_strip):
        """InitCase(GetNewSessionID(1000)) from Oberon::InitOberon 0x00549150, at start-up.
        size, spot: the "Case Size" / "Case Spot" GetInstData values (0x0055C76E, 0x0055C8B8), written
        only by ~Sprite_Case (`save`; tools/oberon.py reads and writes them); a fresh install has
        none: size 1 and the default spot.  `travel` is the
        parent's DownloadArea +0x534 bit 6 (GetIsTravelEnv 0x00528970); the parent is NULL here
        (the case is created before any area), so InitCase itself always uses 0x006303E4."""
        self.size = size
        self.adj = dict(CASE_ADJ)
        st = self.strip
        name = self.size_group(False)          # parent +0x3B68 is NULL at start-up
        idx = st.comment_index(name)
        b = st.bounds(idx)
        self.s = _sprite('case', st, idx, b)
        if idx >= 0:
            self.s['player'].jump_cut(idx)
        if spot is None:
            spot = (cdiv(b[0] + b[2], 2) + SPOT_OFFSET[0], cdiv(b[1] + b[3], 2) + SPOT_OFFSET[1])
        self.spot = tuple(spot)
        cx, cy = centre(b)
        self.set_draw_rect(offset(b, spot[0] - cx, spot[1] - cy), clip=False)
        r = self.s['rect']
        self.ledge = [r[0], r[1], r[2], r[1] + 1]          # Ledge(.., false, true) SetLedge
        t = st.bounds(st.comment_index('ToyzA'))
        self.slot_w = cdiv(t[2] - t[0], self.cols)
        self.slot_h = cdiv(t[3] - t[1], self.rows)
        self.icon_strips = [S.Strip(REZ, n) for n in CASE_ICONS]
        self.s['sounds'] = sound_bank('SOUNDS_CASE')
        self.run.crib.append(self.s)                        # Oberon::AddAlpo: the Crib host
        self.fix_rects(True)
        # InitHost(2, true, 10): 10 slots, EOpen 2, then InitFillOnce (the shelf toys in 0..8,
        # tools/caseshelf.py); a playscene on its own (no session): PORT, an empty shelf
        self.shelf = getattr(self.run, 'crib_run', None) is not None
        if self.shelf:
            import caseshelf as CS
            CS.init_case_host(self)
        else:
            self.s['vars']['hosted'] = [None] * 10
            self.s['vars']['eopen'] = 2
            self.s['vars']['slotted'] = True
        self.door = Door(self.run, self, door_strip)        # new Sprite_Door(1)
        self.door.init_door()
        # Oberon::MoveAlpoToHost(door, case host, 9): the door is the case host's child
        self.s['vars']['hosted'][9] = self.door.s
        # InitAlpoSprite(LoadInfo(id, "Case"), EType 4) (0x0055C6E7..0x0055C6FD), then SetAdjValue
        from sceneanim import init_alpo
        init_alpo(self.s, {'name': 'Case', 'etype': 4, 'adj': CASE_ADJ})
        # the AlpoSprite ctor's fields: grabable (+0x3667) and physical (+0x3669) stay 1, caseable (+0x365D)
        # 0; the case's ctor clears saveable (+0x366A) and +0x3663 (no ledges)
        import toyphys as TP
        TP.init_vars(self.s)
        self.s['vars'].update(f3667=True, physical=True, caseable=False, saveable=False, s3663=False)
        self.ledge = list(t)                                # QUIRK: ToyzA's raw bounds, no offset [ORIG-BUG OB-37]
        self.host_state = 2 if self.size != 0 else 0        # (+ PostMessage 0x85D if it changed)
        self.s['player'].push_group(name)
        self.update_filmstrip_and_rect()
        if self.shelf:                                      # Host vslot 0xC LoadToyz
            import caseshelf as CS
            CS.load_toyz_case(self)

    def set_draw_rect(self, r, clip=True):
        """AlpoSprite::SetDrawRect 0x005221C0.  ClipToPlaypen 0x00522540 (the case is clipable):
        only with an Area parent, and for the case into the screen rect g_ShlGlobals+0x2AC."""
        self.s['rect'] = list(r)
        self.s['vars']['moved'] = True
        self.s['vars']['s3BB4'] = [0, 0, 0, 0]
        host_dirty(self.run, self.s)
        if clip:
            self.clip_to_playpen()

    def clip_to_playpen(self):
        """ClipToPlaypen (vslot 0x20C) alone: nothing at all unless the rect is outside."""
        from toybeh._foley import clip_to_playpen
        clip_to_playpen(self.run, self.s, self.run.playpen)

    def get_draw_point(self):
        """XSprite::GetDrawPoint 0x0045D180 (vslot 0x34): the rect's centre (C division)."""
        return get_draw_point(self.s)

    def set_draw_point(self, x, y):
        """AlpoSprite::SetDrawPoint 0x00522220 (vslot 0x38): +0x3BD0 = 1, the grab rect
        +0x3BB4..+0x3BC0 cleared, the rect shifted so its centre (C division) is (x, y), SetDirty
        (vslot 0x4C), ClipToPlaypen (vslot 0x20C; the case is clipable, an Area parent only).
        PetSprite::HandleCaseZSort's push calls it, then FixRects(0)."""
        cx, cy = get_draw_point(self.s)
        self.set_draw_rect(offset(self.s['rect'], x - cx, y - cy), clip=self.in_area())

    def set_velocity(self, x, y):
        """AlpoSprite::SetVelocity 0x00522B70 (vslot 0x29C) (XTPoint<int>): +0x3BD8 speed =
        sqrt(x*x + y*y) (x87), +0x3BE0 heading = atan2(y, x) (fpatan; (0, 0) -> 0.0f
        [0x00598318]; y goes through a float), +0x3BE8..+0x3BF4 (two doubles) = 0; returns
        XTPoint<double>(x, y).  The physics (update) moves the case by them."""
        v = self.s['vars']
        v['s3BD8'] = math.sqrt(float(x * x + y * y))
        v['s3BE0'] = 0.0 if x == 0 and y == 0 else x87.atan2(float(y), float(x))
        v['s3BE8'] = v['s3BF0'] = 0.0
        return float(x), float(y)

    def update_filmstrip_and_rect(self):
        """AlpoSprite::UpdateFilmstripAndRect 0x005220F0 then FixRects(0)."""
        s = self.s
        if not s['armed']:
            return
        s['armed'] = False
        r = list(s['rect'])
        if s['player'].update(r, self.run.rng):
            # (the Crib, its first parent, is an Area for ClipToPlaypen too: a saved spot off the screen)
            self.set_draw_rect(r, clip=self.in_area() or any(q is s for q in self.run.crib))
        s['frame'] = s['player'].cur
        self.fix_rects(False)

    def in_area(self):
        return any(q is self.s for q in self.run.area)

    # -- FixRects 0x0055D9F0 --------------------------------------------------------------------
    def fix_rects(self, force):
        v = self.s['vars']
        st = self.strip
        r = self.s['rect']
        if v.get('moved') or force:
            v['moved'] = False
            b = st.bounds(self.s['player'].cur)
            dx, dy = r[0] - b[0], r[1] - b[1]
            for i, name in enumerate(BUTTONS):
                f = st.comment_index(name) + self.press[i] + (2 if i == 4 and self.size == 1 else 0)
                self.buttons[i] = offset(st.bounds(f), dx, dy)
            self.icons[0] = offset(st.bounds(st.comment_index('IconA')), dx, dy)
            self.icons[1] = offset(st.bounds(st.comment_index('IconB')), dx, dy)
            if self.door is not None:
                d = self.door
                d.set_draw_rect(offset(d.strip.bounds(d.s['player'].cur), dx, dy))
                d.fix_rects(False)
            self.toyz = offset(st.bounds(st.comment_index('ToyzA')), dx, dy)
            for i in range(self.nslots):
                c, row = i % self.cols, i // self.cols
                x0 = self.toyz[0] + c * self.slot_w
                y0 = self.toyz[1] + row * self.slot_h
                self.slot_rects[i] = [x0, y0, x0 + self.slot_w, y0 + self.slot_h]
            if 'hosted' in v:                               # host +8: each shelf toy's MoveAwayFrameTo
                import caseshelf as CS
                CS.fix_shelf(self)
            if self.ledge is not None:
                self.ledge = [r[0], r[1] + 25, r[2], r[1] + 50]
        w = r[2] - r[0]
        m = cdiv(w - 80, 2)
        v['s3BB4'] = [r[0] + m, r[1], r[2] - m, r[1] + 25]    # the grab rect (the handle)

    # -- AreaMoveCode 0x0055E4B0 (Oberon::MoveCase 0x0054A650) ------------------------------------
    def area_move_code(self, travel=False):
        """Door SetDone; JumpCut(size group by the new parent's GetIsTravelEnv); SetDrawRect(the
        frame's bounds centred on the old rect's centre) (now clipped: Area parent); FixRects(1)."""
        self.door.set_done()
        self.travel = travel                         # (CleanUpPlaypen, a click ask the parent of the day: 0x0055E312)
        idx = self.strip.comment_index(self.size_group(travel))
        self.s['player'].jump_cut(idx)
        cx, cy = centre(self.s['rect'])
        b = self.strip.bounds(idx)
        bx, by = centre(b)
        self.set_draw_rect(offset(b, cx - bx, cy - by), clip=True)
        self.s['frame'] = idx
        self.fix_rects(True)

    # -- per tick ---------------------------------------------------------------------------------
    def click(self, run, s):
        """Sprite_Case::RunClicks 0x0055CE30 (Host vslot 0), from the area's Host::RunClicks.
        The door first: directly when the case host's state (+0x353C) is 0, else through
        AlpoSprite::RunClicks -> Host::RunClicks.  Then the five buttons (+0x3C6C rects): a press
        on one holds it (+0x3CBC = 1, drawn pressed: +0x3CD0 = 1); while held the drawn frame
        follows the cursor on / off it (+0x3CE4); the release on it (+0x3CBC = 2) runs its action
        in the same call.  Every press on a button sets g_ShlGlobals+0x49C = 10.  A new drawn frame:
        SetDirty(the button's rect, true) (vslot 0x48).  Only ButtE (the size toggle) draws rand().  A release that the case did not see
        (in a TransitionArea) leaves +0x3CBC 1: the next press makes it 2 [ORIG-BUG OB-642]"""
        if self.host_state == 0:                           # 0x0055CE39: Host::RunClicks would skip it
            self.door.run_clicks(run)
        self.alpo_run_clicks(run)
        stop = user_stop_sprite(run)
        if user_grab(run) or (stop is not None and stop is not self.s):
            self._release_all()                            # 0x0055D29B
            return
        if button_down(run):
            if not button_prev(run):                       # a press: 0x0055CEB7
                for i in range(5):
                    if cursor_in(run, self.buttons[i]):
                        run_shl(run).f49C = 10
                        self.bstate[i] += 1
                        self.press_by(i, 1)
                    elif self.bstate[i] == 1:
                        self.bstate[i] = 0
                        if self.out[i]:
                            self.out[i] = 0
                        else:
                            self.press_by(i, -1)
        elif button_prev(run):                             # a release: 0x0055CF6B
            for i in range(5):
                if self.bstate[i] == 1:
                    self.bstate[i] = 2 if cursor_in(run, self.buttons[i]) else 0
                    if self.out[i]:
                        self.out[i] = 0
                    else:
                        self.press_by(i, -1)
        for i in range(5):                                 # held: follow the cursor (0x0055CFE2)
            if self.bstate[i] != 1:
                continue
            if cursor_in(run, self.buttons[i]):
                if self.out[i]:
                    self.out[i] = 0
                    self.press_by(i, 1)
            elif not self.out[i]:
                self.out[i] = 1
                self.press_by(i, -1)
        for i in range(5):                                 # released on it: the action (0x0055D071)
            if self.bstate[i] == 2:
                self.bstate[i] = 0
                self.button_action(run, i)

    def press_by(self, i, d):
        self.press[i] += d
        host_dirty(self.run, self.s, self.buttons[i])

    def _release_all(self):
        """0x0055D29B (the user grabs something, or another sprite claimed s_UserStop): every held
        button lets go without its action."""
        for i in range(5):
            if self.bstate[i] == 1:
                self.bstate[i] = 0
                if self.out[i]:
                    self.out[i] = 0
                else:
                    self.press_by(i, -1)

    def alpo_run_clicks(self, run):
        """AlpoSprite::RunClicks 0x00521210 for the case: Host::RunClicks 0x0053D0E0 (host +8 set,
        state >= 1: the children in reverse slot order, i.e. the door in slot 9, then the shelf toys
        8..0, tools/caseshelf.py run_clicks), then the rest as for a toy (tools/toybeh/_grab.py run_clicks),
        the case being grabable (+0x3667 = 1 from the AlpoSprite ctor): the cursor in its draw rect claims
        s_UserStop; a left press in the grab rect (the handle +0x3BB4) picks it up; let go below speed 30
        (0x0059C4D0) every other sprite of the area is asked its GetDropTest(the case): none takes it (it is
        neither caseable nor saveable, and too large for the others), but the White Pillow is used and
        the Xmas Tree throws it off; then RunClicksGrabbed / RunClicksDropped (CaseSlots)."""
        if self.host_state >= 1:
            self.door.run_clicks(run)
            if self.shelf:                                 # the shelf toys (tools/caseshelf.py)
                import caseshelf as CS
                CS.run_clicks(self, run)
        from toybeh import _grab
        _grab.run_clicks(run, CaseSlots(self), self.s)

    def run_update_grabbed(self, run):
        """AlpoSprite::RunUpdateGrabbed 0x00521910 (vslot 0x1A4), +0x3BB0 = 0 (the ctor 0x0055C150): the first
        time +0x3BC8 / +0x3BCC = GetDrawPoint, +0x3BC4 = 1 (so the case first moves the frame after); then
        += the cursor's step since the last frame.  SetDrawPoint(OffsetPointALittle(that)) (the offset table
        is all zero).  The sum is not clipped, only the rect is: pushed past the playpen's edge
        the case waits there until the cursor is back over the same place of the handle."""
        v = self.s['vars']
        if v.get('f3BC4'):
            (x0, y0), (x1, y1) = run.chist[0], run.chist[1]
            x, y = v['f3BC8']
            v['f3BC8'] = (x + x0 - x1, y + y0 - y1)
        else:
            v['f3BC8'] = self.get_draw_point()
            v['f3BC4'] = 1
        self.set_draw_point(*v['f3BC8'])

    def do_default_physics(self, run, s, param, flat=False):
        """AlpoSprite::DoDefaultPhysics(param) 0x00523C50 (vslot 0x2C4) on the case (tools/toyphys.py; its own
        branches: thrown at 15 at most, on no sprite and no ledge, falling whenever its bottom is above the
        lowest horizon + 20); `flat`: Do2DPhysics (vslot 0x2C8) instead."""
        import toyphys as TP
        svc = run.toy_services(self)
        svc.case = self.s
        svc.set_draw_rect = lambda p, r: self.set_draw_rect(r)
        if flat:
            TP.do_2d_physics(self.s, svc)
        else:
            TP.do_default_physics(self.s, svc, param)

    def foley(self, run, s, kind, flavor):
        """AlpoSprite::PlayFoleySound 0x00522EC0 (vslot 0x2AC): kind 4 when it comes down."""
        from toybeh._foley import play_foley_sound
        play_foley_sound(run, s, kind, flavor)

    def get_adj(self, s, i):
        """GetAdjValue (vslot 0x18C) 0x00520730."""
        return s['vars']['adj'][i]

    def save(self, reg):
        """~Sprite_Case 0x0055C4C0: CDataFile::SetInstData "Case Size" (+0x3C68) and "Case Spot" (the draw
        rect's centre, 8 bytes), read back by InitCase."""
        r = self.s['rect']
        reg.set('Case Size', self.size)
        reg.set('Case Spot', [cdiv(r[0] + r[2], 2), cdiv(r[1] + r[3], 2)])

    def button_action(self, run, i):
        """The jump table at 0x0055D2F4.
        ButtA / ButtB (0, 1; the pet buttons): with adopted pets (PetzInfo::s_AdoptedPetCount),
        PickPetz(i) (vslot 0x2DC 0x0055E650: +0x3D2C = i, then a popup menu of the adopted pets not
        out, pushed as a shell request: PORT, an event) when the button has no pet (+0x3D18 +
        0x10 i), else WarnErr::WarningMessageWithShutoff(0x13, 0x1586, 0x1589, ..); with none,
        Oberon_GoToAreaByName("Adoption Center").  Then sound 0.
        ButtC (2): PetzApp::CommandList::Push(5): the camera (PetzApp::HandleShlRequest_Photo
        0x00475A90 -> DoPhotoDialog, tools/oberon.py).
        ButtD (3): Oberon::PickArea(ButtD's (right, top)) 0x0054B050: the Go To menu (shell request
        9, tools/gotomenu.py pick_area).
        Then sound 0 (not for the camera).
        ButtE (4): the size toggle (below).
        Without a session (a playscene on its own) ButtC / ButtD are events."""
        if i in (0, 1):
            adopted = getattr(run, 'adopted', None)
            if getattr(run, 'session', None) is not None:
                adopted = run.session.adopted
            n = len(adopted) if adopted is not None else len(getattr(run, 'brains', []))
            if n:
                if self.pick_slots[i] is not None:
                    warning_with_shutoff(run, self.s, 0x13, 0x1586, 0x1589, 'f167')
                else:
                    self.pick_petz(run, i)
            else:
                run.event(None, 'goToArea', 'Adoption Center')
            self.play_sound(run, 0)
        elif i == 2:
            if getattr(run, 'session', None) is not None:
                run.session.push_request(5)
            else:
                run.event(self.s, 'shellRequest', 5)
        elif i == 3:
            b = self.buttons[3]
            if getattr(run, 'session', None) is not None:
                import gotomenu
                gotomenu.pick_area(run.session, (b[2], b[1]))
            else:
                run.event(self.s, 'pickArea', b[2], b[1])
            self.play_sound(run, 0)                      # 0x0055D16C
        else:
            self.toggle_size(run)

    def pick_petz(self, run, i):
        """Sprite_Case::PickPetz 0x0055E650 (vslot 0x2DC): +0x3D2C = i; the menu (the adopted pets
        that are not out, with breed text and icon; CreatePopupMenu, InsertMenuItemA) goes to the
        shell as a TrackPopupMenu request; the pick comes back as a menu command and loads the pet
        (Sprite_Case::LoadPetz).  In a session: tools/petmodule.py case_pick_petz; else (PORT) an
        event."""
        if getattr(run, 'session', None) is not None:
            import petmodule
            petmodule.case_pick_petz(run.session, self, i)
            return
        self.pick = i
        run.event(self.s, 'pickPetz', i)

    def toggle_size(self, run):
        """ButtE, 0x0055D177: Case Size +0x3C68 = (size == 0); the host's state +0x353C = size ? 2 :
        0 (PostMessage 0x85D to the shell dialog when it changed and there is one); PushGroup(the
        size group, the travel set when the parent is a DownloadArea with GetIsTravelEnv) and
        UpdateFilmstripAndRect (vslot 0x1FC); then g_Case_ptr->PlaySoundIndex((size == 1 ? 1 : 3)
        + (rand() >> 2) % 2, 0, 100, 0, 0): one draw."""
        self.size = int(self.size == 0)
        st = 2 if self.size else 0
        if st != self.host_state:
            run.event(self.s, 'postMessage', 0x85D)
            post_photo(run)
        self.host_state = st
        self.s['vars']['eopen'] = st
        self.s['player'].push_group(self.size_group(self.travel))
        self.update_filmstrip_and_rect()
        idx = (1 if self.size == 1 else 3) + (run.rng.rand() >> 2) % 2
        self.play_sound(run, idx)

    def play_sound(self, run, idx):
        """AlpoSprite::PlaySoundIndex (vslot 0x2A8) (idx, 0, 100, 0, 0): no rand()."""
        run.sound(self.s, idx, 0, 100, 0, 0)

    def run_always(self, run, s):
        """AlpoSprite::RunAlways 0x00521680: Host::RunAlways (the door, and its pets) first."""
        self.door.run_always()
        if self.shelf:
            import caseshelf as CS
            CS.run_always(self, run)
        alpo_run_always(s)

    def update(self, run, s):
        """Sprite_Case::RunUpdate 0x0055D310: AlpoSprite::RunUpdate 0x005217F0 (Host::RunUpdate does nothing:
        EOpen 2; held by the cursor -> RunUpdateGrabbed; not held, in an Area -> DoPhysics
        0x005235E0 -> DoDefaultPhysics(0): the case is physical, nothing clears its +0x3669), the door's
        RunUpdate (Host slot 8), then FixRects(0).  The case never updates its own filmstrip here."""
        g = self.s['vars'].get('s3C40')
        if g == 'cursor':
            self.run_update_grabbed(run)
        elif g is None and self.in_area():
            import toyphys as TP
            self.do_default_physics(run, self.s, False, TP.area_2d(run))
        self.door.run_update(run)
        self.fix_rects(False)

    def case_icon_strip(self, b):
        """PetSprite::GetCaseIcon 0x0051BAA0 (vslot 0x454): the case's CatF / CatM / DogF / DogM
        (+0x3D30..+0x3D3C); the Bunny's 0x10001720 and the Pig's: their own F / M."""
        return pet_icon_strip(b, 'case', self.icon_strips, self.breed_icons)

    # -- Draw 0x0055F200 ------------------------------------------------------------------------
    def draw_ops(self):
        """The case frame, buttons 0..4, the two pet buttons' icon (GetCaseIcon, frame = the press)
        + name (or "Pick A Pet": tools/textdraw.py button_text), the shelf toys (size 1), then the
        door (vslot 0x70)."""
        st = self.strip
        ops = [('frame', st, self.s['frame'], self.s['rect'][:2])]
        for i, name in enumerate(BUTTONS):
            f = st.comment_index(name) + self.press[i] + (2 if i == 4 and self.size == 1 else 0)
            ops.append(('frame', st, f, self.buttons[i][:2]))
            if i < 2:
                pet = self.pick_slots[i]
                if pet is not None:
                    ops.append(('frame', self.case_icon_strip(pet), self.press[i], self.icons[i][:2]))
                ops.append(('text', TD.button_text(None if pet is None else TD.pet_name(pet), self.buttons[i],
                                                   self.icons[i], self.press[i])))
        if self.shelf:                                     # size 1: DrawAwayFrameTo per slot
            import caseshelf as CS
            ops.extend(CS.draw_ops(self))
        ops.extend(self.door.draw_ops())
        return ops

    def hosted_ids(self):
        """Who is on the shelf: Host::AddAlpo / RemAlpo's AddAlpoExtraCode 0x00521F90 / RemAlpoExtraCode
        0x00522000 make the case dirty as a whole (tools/xstage.py `own_dirty`)."""
        return tuple(None if q is None else q['id'] for q in self.s['vars']['hosted'])

    # -- PickLoadPetz 0x0055E620 -----------------------------------------------------------------
    def pick_load_petz(self):
        """The first empty pet button slot (+0x3D18 / +0x3D28) -> +0x3D2C; false when both full."""
        for i in range(2):
            if self.pick_slots[i] is None:
                self.pick = i
                return True
        return False


class CaseSlots:
    """The vslots AlpoSprite::RunClicks calls on the case (tools/toybeh/_grab.py's `beh`)."""

    def __init__(self, case):
        self.case = case

    def run_clicks_clicked(self, run, s):
        """RunClicksClicked (vslot 0x198) AlpoSprite 0x00521870: empty."""

    def get_grab_curs(self, s):
        """GetGrabCurs (vslot 0x180): +0x366C, the ctor's 4."""
        return 4

    def get_adj(self, s, i):
        return self.case.get_adj(s, i)

    def set_velocity(self, s, x, y):
        self.case.set_velocity(x, y)

    def run_clicks_grabbed(self, run, s, group):
        """Sprite_Case::RunClicksGrabbed 0x0055D350: PushEventToAllPetz(2, this, +0x3C40, 0), no sound."""
        run.event(s, 'petEventFrom', 2, s['vars'].get('s3C40'))

    def run_clicks_dropped(self, run, s, dropped, resting):
        """Sprite_Case::RunClicksDropped 0x0055D370: the event 3 below speed 30.0 (0x005A16A0), else 5, from
        +0x3C50; no sound (and no draw)."""
        v = s['vars']
        run.event(s, 'petEventFrom', 3 if v['s3BD8'] < 30.0 else 5, v.get('f3C50'))


def pet_icon_strip(b, kind, strips, cache):
    """GetCaseIcon / GetAdptIcon (`kind` 'case' / 'adpt'): GetIsCatz (vslot 0x14) ? female ? CatF :
    CatM : DogF / DogM; the Bunny's and the Pig's: female (PetzInfo+0x5BBA0) ? its F : its M strip,
    loaded by its InitPet from the breed DLL (faithful/breedinit.js icons; `cache`)."""
    import draw_pet as DP
    fem = getattr(getattr(b, 'petzinfo', None), 'f5BBA0', 0)     # (a harness pet's stand-in has none: male)
    breed = getattr(b.pet.drawer, 'breed', None)
    e = DP.breed_entry(breed) or {}
    if e.get('icons'):
        name = e['icons'][kind][0 if fem else 1]
        key = (breed, name)
        if key not in cache:
            cache[key] = S.Strip(os.path.join(S.ROOT, 'res', breed), name)
        return cache[key]
    return strips[(0 if fem else 1) + (0 if b.pet.is_catz else 2)]


def add_case(run, size=1, spot=None, travel=False):
    """The case as a playscene has it at its start: created in Oberon::InitOberon (start-up,
    into the Crib), then Area::RealGoToArea 0x005280D0 -> GetMoveCase (Area 0x00527040: true;
    Adoption Center false) -> Oberon::MoveCase 0x0054A650: appended to the area host, then
    AreaMoveCode; RealGoToArea's FixZOrder(true) follows (the caller's step does it).
    PORT: the ctor's 9 draws come out of the run's stream here, not at start-up."""
    case = Case(run, size, spot, travel)
    run.crib[:] = [q for q in run.crib if q is not case.s]
    run.area.append(case.s)
    case.area_move_code(travel)
    run.props[case.s['id']] = case.s
    run.beh[case.s['id']] = case
    case.s['case_draw'] = case.draw_ops
    case.s['own_dirty'] = case.hosted_ids
    run.case = case
    return case




# ========================================================================= shell globals
# g_ShlGlobals: tools/shell.py ShlGlobals (re-exported here for the old importers)
from shell import ShlGlobals, post_photo  # noqa: E402


def run_shl(run):
    if not hasattr(run, 'shl'):
        run.shl = ShlGlobals()
    return run.shl


# ================================================================================ the mouse
# What the RunClicks code reads (sceneanim.SceneRun.prepare_draw_frame samples it as
# PetzApp::PrepareDrawFrame 0x00472BC0 does): g_ShlGlobals+0x2DA / +0x2DB the left button this
# frame / the last, +0x2F8 / +0x2FC the cursor.  AlpoSprite::s_UserStop (0x00643208, its sprite at
# +0xC = 0x00643214) is claimed by the first grabable sprite under the cursor whose parent is an
# Area and cleared by Oberon::Run 0x0054A260 after DrawSprites: run.vars['sUserStop'] == run.tick
# (the scenebeh convention) plus run.vars['sUserStopSprite'].  AlpoSprite::s_UserGrab (0x006431F8,
# the sprite the user holds): run.vars['sUserGrab'] (tools/pethand.py, the pet picked up).
def button_down(run):
    return bool(getattr(run, 'button', False))


def button_prev(run):
    return bool(getattr(run, 'button_prev', False))


def press_frame(run):
    """+0x2DA and not +0x2DB: the button went down this frame."""
    return button_down(run) and not button_prev(run)


def cursor_in(run, r):
    """The cursor (+0x2F8, +0x2FC) in [l, r) x [t, b)."""
    c = getattr(run, 'cursor', None)
    return c is not None and r[0] <= c[0] < r[2] and r[1] <= c[1] < r[3]


def user_stopped(run):
    return run.vars.get('sUserStop') == run.tick if hasattr(run, 'vars') else False


def user_stop_sprite(run):
    return run.vars.get('sUserStopSprite') if user_stopped(run) else None


def set_user_stop(run, s):
    run.vars['sUserStop'] = run.tick
    run.vars['sUserStopSprite'] = s


def user_grab(run):
    """AlpoSprite::s_UserGrab_ptr 0x00643204 set: the sprite the user holds (tools/pethand.py
    SetGrabbing: run.vars['sUserGrab'], the held pet's scene dict)."""
    return run.vars.get('sUserGrab') is not None if hasattr(run, 'vars') else False


# ============================================================================== brain additions
class CaseMixin:
    """What the door states need from the pet that petbrain.Brain does not have (yet).
    Attributes (PetSprite offsets): f4912 (InitPetSprite param 6 = !was_out), f4913, f491B,
    f491C (ctor 1), f4B7C, f4B99, f4B9A, f3E10, f3B70, f3B80, f3B90, clip (+0x32A0 on,
    +0x32A4, +0x32B8, rect +0x32A8..+0x32B4), host (the Host the pet is in)."""

    def case_init_fields(self):
        """PetSprite ctor 0x0054BC50 (+0x491C = 1 at 0x0054C160) and the fields' zero state."""
        self.f4912 = 1
        self.f4913 = 0
        self.f491B = 0
        self.f491C = 1
        self.f4B7C = 0
        self.f4B99 = 0
        self.f4B9A = 0
        self.f3E10 = 0
        self.f3B70 = 0
        self.f3B80 = None
        self.f3B90 = -1
        self.clip_on = 0
        self.clip_top = 0           # +0x32A4
        self.clip_bottom = 0        # +0x32B8
        self.clip_rect = [0, 0, 0, 0]
        self.host = None
        self.deleted = False

    # -- the doors: DoorMatch (adj 0 == 2, Test 0x004A21E0) over g_Oberon+0x10 ----------------
    def collect_doors(self):
        """0x004A8130(area, &list, DoorMatch, 2, 0): Host::GetHostList recursive (the door is a
        child of the case's host).  PORT: run.case's door when the case is in the area, then
        Sprite_Adpt's (run.adpt, tools/adoption.py) when it is."""
        run = self.pet.run
        out = []
        for h in (getattr(run, 'case', None), getattr(run, 'adpt', None)):
            if h is not None and any(q is h.s for q in run.area):
                out.append(h.door)
        return out

    def pick_door(self):
        """The states' preamble: collect, then list[(rand()>>2) % count] when count > 0."""
        doors = self.collect_doors()
        if not doors:
            return None
        return doors[crand(self.rng, len(doors))]

    # -- hosts ------------------------------------------------------------------------------------
    def leave_host(self):
        """Host::RemAlpo 0x0053E760 from whichever host holds the pet (a toy host, the Wicker
        Basket: its Host::RemAlpo, tools/toybeh/_toy_host.py host_remove)."""
        run = self.pet.run
        import hold
        if hold.holder_of(run, self.pet.s) is not None:           # a pet that carries it
            hold.rem_alpo(run, self.pet.s)
        if isinstance(self.host, Door):
            self.host.inside[:] = [q for q in self.host.inside if q is not self]
            h = self.host.s['vars']['hosted']
            h[:] = [q for q in h if q is not self.pet.s]
            self.host.hosted_changed()
        t = self.pet.s.get('vars', {}).get('host_toy')
        if t is not None:
            # the pet's SetDirty of this tick (its PopScript's SetDrawRect, before the move) reached
            # the host (AlpoSprite::SetDirty 0x00521E90): the basket erases where it was drawn
            import xstage
            if xstage.nonzero(self.pet.s['rect']):
                xstage.set_dirty_rect(t, self.pet.s['rect'])
            run.beh[t['id']].host_remove(run, t, self.pet.s)
        run.area[:] = [q for q in run.area if q is not self.pet.s]
        run.crib[:] = [q for q in run.crib if q is not self.pet.s]
        self.host = None

    def move_alpo_to_here(self):
        """Oberon::MoveAlpoToHere 0x0054A5D0: appended to the current area."""
        self.leave_host()
        self.pet.run.area.append(self.pet.s)
        self.host = 'area'
        self.pet.run.renumber()

    def move_alpo_to_crib(self):
        """Oberon::MoveAlpoToHost(pet, GetArea("Crib"), -1)."""
        self.leave_host()
        self.pet.run.crib.append(self.pet.s)
        self.host = 'crib'
        self.pet.run.renumber()

    def enter_backyard(self):
        """CharacterSprite::EnterBackyard 0x00530390 (vslot 0x3A8): g_ShlGlobals+0x2C8 moves to
        GetOtherSuitablePet when it was this pet; the carried pet enters too; then
        SetShouldIBeDeleted(1) (vslot 0x6C)."""
        shl = self.shl
        if _is_pet(shl.f2C8, self):
            sp = _brain(self.get_other_suitable_pet())
            shl.f2C8 = sp
        if self.f4904 != -1:
            x = self.find_pet_by_id(self.f4904)
            if x is not None:
                x.enter_backyard()
        self.ev('setShouldIBeDeleted', 1)
        self.set_should_i_be_deleted()

    def reset_pet(self):
        """PetSprite::ResetPet 0x0051B5F0 (VERIFIED): ResetStack(2, 5) (vslot 0x84),
        SupressNextAutoTransition (0xBC), ResetLayeredAction(0), (1), (2) (0xB4), the GoalManager's
        DeleteAllGoalsBeyondIndex(-1, 1) (vslot 0x34), the smart pointer +0x3CD8 (+0x3CE4) emptied,
        StopAnySocialDiversion (0x5E4), DetachSprites(-1, 0x29A) (0x3A4), the EmotionManager's
        InitEmotions(this) (vslot 4), LookForward (0x3B0), +0x4924 = 1, +0x4930 = 0, the event list
        +0x4B4C emptied and +0x4B58 = 0, the clip +0x32A0 = 0, Oberon::MoveAlpoToHere(this, -1)."""
        self.reset_stack(2, 5)
        self.supress_next_auto_transition()
        for i in range(3):
            self.vm.reset_layered_action(i)
        if self.gm is not None:
            self.gm.delete_all_goals_beyond_index(-1, True)
        self.f3CE4 = None
        self.stop_any_social_diversion()
        self.detach_sprites(-1, 0x29A)
        self.emotions.init_emotions(self)
        self.look_forward()
        self.f4924 = 1
        self.f4930 = 0
        self.events_q = []
        self.f4B58 = 0
        self.clip_on = 0
        self.move_alpo_to_here()

    def set_should_i_be_deleted(self):
        """PetSprite::SetShouldIBeDeleted(1) 0x0054F750 (vslot 0x6C): GetIsFullyInitialized
        (vslot 0x44C) -> ResetPet (vslot 0x914) and DetachSprites(-1, 0x29A) (vslot 0x3A4); then,
        outside the screen saver, AlpoSprite::SetShouldIBeDeleted 0x00522760: an AddAlpo'd sprite
        (+0x3B6C: every pet) goes to the Crib (Oberon::MoveAlpoToHost(GetArea("Crib"), -1)) and
        +0x1C8 = 1.  Out of the door's host the pet is no longer updated or drawn.  In the screen
        saver (+0x2B) a pet that is not the saver's own (+0x39AC & 0x200) only waits in the Crib."""
        self.reset_pet()
        self.detach_sprites(-1, 0x29A)
        self.move_alpo_to_crib()
        if getattr(self.shl, 'f2B', 0) and not getattr(self, 'no_save', False):
            return
        self.pet.s.setdefault('vars', {})['delete'] = True     # +0x1C8 (Oberon frees it: SceneRun)
        self.deleted = True                                    # (vslot 0x68: Match::ScreenAlpo 0x00545980 passes it over)

    # -- position ---------------------------------------------------------------------------------
    def set_draw_point(self, x, y):
        """AlpoSprite::SetDrawPoint 0x00522220: rect centred on (x, y), +0x3BD0, grab rect
        cleared, ClipToPlaypen (only with an Area parent: not inside the door)."""
        s = self.pet.s
        cx, cy = get_draw_point(s)
        r = s['rect']
        s['rect'] = [r[0] + x - cx, r[1] + y - cy, r[2] + x - cx, r[3] + y - cy]
        s.setdefault('vars', {})['moved'] = True
        s['vars']['s3BB4'] = [0, 0, 0, 0]
        self.set_dirty()
        if self.host == 'area' and not s['vars'].get('host_pet') and not s['vars'].get('host_toy'):    # 0x00522580: the host an Area
            from toybeh._foley import clip_to_playpen
            clip_to_playpen(self.pet.run, s)

    def set_dirty(self):
        """AlpoSprite::SetDirty(true) 0x00521E90 of the pet: behind a door to that, and from it to the case, as its rect
        when its own +0x13C is set (no DrawSprites clears it there); a pet another one carries: to that one, its region
        too."""
        s = self.pet.s
        if (s.get('vars') or {}).get('host_pet') is not None:
            s.setdefault('xs_whole', True)
            import hold
            hold.hosted_set_dirty(self.pet.run, s, True)
        elif not isinstance(self.host, Door):
            s['xs_dirty'] = s['xs_whole'] = True
        elif s.get('xs_whole', True):
            self.host.set_dirty(s['rect'])

    def get_sprite_location1(self, sp):
        """CharacterSprite::GetSpriteLocation1 0x0052E630: GetDrawPoint (NULL: this pet).
        Self-test only: the shelf branch (vslot 0x34C / 0x350) is not taken."""
        return get_draw_point(self.pet.s if sp is None else sp)

    def set_clip(self, rect, top, bottom):
        self.clip_on = 1
        self.clip_top = top
        self.clip_bottom = bottom
        self.clip_rect = list(rect)

    # -- other pets ----------------------------------------------------------------------------
    # Stand-ins for the self-test; in the port petbrain.Brain's own versions (tools/spritesearch.py)
    # win.  Other pets are sprites (scene dicts); _brain(sp) is a sprite's brain.
    def other_pets(self):
        """The pets in the area, this one included (sprites).  Self-test: run.brains."""
        return [b.pet.s for b in getattr(self.pet.run, 'brains', []) if not getattr(b, 'deleted', False)]

    def get_other_pet_sprites(self, kind=-1):
        """CharacterSprite::GetOtherPetSprites 0x00531C50 (vslot 0x424): the other pets' sprites."""
        return [sp for sp in self.other_pets() if sp is not self.sprite]

    def get_other_suitable_pet(self):
        """CharacterSprite::GetOtherSuitablePet 0x00531EA0 (vslot 0x428): a sprite or None."""
        o = self.get_other_pet_sprites(-1)
        return o[0] if o else None

    def find_pet_by_id(self, i):
        """The inlined g_PetSpriteList scan on +0x3698 -> that pet's brain."""
        for sp in self.other_pets():
            b = _brain(sp)
            if getattr(b, 'pet_id', None) == i:
                return b
        return None

    def map_trait_to_range(self, trait, a, c):
        """CharacterSprite::MapTraitToRange 0x00531A50 (vslot 0x414): ftol(personality
        attitude scaled) + min(a, c).  PORT: personality not ported -> the middle."""
        lo, hi = min(a, c), max(a, c)
        return lo + (hi - lo) // 2

    def make_vocal_sound(self, sp, *, null=False):
        self.ev('unported', 'MakeVocalSound', sp)   # PORT: vslot 0x818 0x0050B260 (draws rand())

    def supress_next_auto_transition(self):
        self.vm.suppress = 1                        # vslot 0xBC

    def set_fudger_now(self, off, v):
        self.ev('fudger.setNow', off, v)            # PORT: Fudger::SetFudgerNow 0x00443F50

    def get_sprite_draw_rect1(self, sp):
        """vslot 0x32C.  Self-test only (the Brain's is tools/petsensors.py's)."""
        return list(sp['rect'])

    def pets_in_area(self):
        """The pets that are children of the current area itself, in its order (PetzMatch, GetHostList
        flags 0: 0x0048B340 / 0x0048B060), this one too: not those held, in a basket or behind the door."""
        import spritesearch as SS
        out = []
        SS.get_host_list(SS.area_host(self.pet.run), out, SS.PetzMatch(), 0, self.pet.run)
        return out

    def set_control_sprite(self, sp, ball, free):
        """ScriptSprite::SetControlSprite(sp, 0, 0, ball, free) 0x00459DB0 (vslot 0xFC)."""
        self._hold(sp, ball, 0, 0, free)

    def host_carried(self, x):
        """Oberon::MoveAlpoToHost(x, this pet's Host, 0) 0x0054A610."""
        import hold
        x.leave_host()
        hold.move_alpo_to_host(self.pet.run, x.sprite, self.sprite, 0)
        x.host = 'area'                              # as AttachSprite leaves it: vars['host_pet'] is the host

    def pet_rect(self):
        return list(self.pet.s['rect'])             # vslot 0x32C GetSpriteDrawRect1


# ======================================================================================= states
def state_pre_exit_pet_door(b, enter, exit_):
    """StatePreExitPetDoor::Execute 0x004A15B0 (0xE)."""
    door = b.pick_door()
    if door is None:
        return
    bvar2 = False
    if enter:
        b.f4B78 = 0
    if exit_:
        return
    b.f4B78 += 1
    if b.f4B78 == 2:
        d = b.pick_door()
        if d is not None:
            d.move_alpo_inside(b)
    if b.newborn or b.infant:                       # vslot 0x45C / 0x460
        b.move_alpo_to_crib()
        b.reset_stack(2, 5)
        b.supress_next_auto_transition()
        return
    if b.f4904 != -1:
        x = b.find_pet_by_id(b.f4904)               # QUIRK: NULL deref when not found [ORIG-BUG OB-38]
        if not x.f491C:
            bvar2 = True
            d = b.pick_door()
            if d is not None:
                d.move_alpo_inside(b)
        elif not x.f491B:
            x.f491B = 1
            b.f491B = 0
    elif not b.f491C:
        bvar2 = True
        d = b.pick_door()
        if d is not None:
            d.move_alpo_inside(b)
    if not b.f491B:
        if _pre_exit_setup(b, door, bvar2):
            return
    # tail: follow the door
    cx, cy = centre(door.rect)
    if (cx, cy) != tuple(b.f4B80):
        lx, ly = b.get_sprite_location1(b.sprite)
        b.set_draw_point(lx + cx - b.f4B80[0], ly + cy - b.f4B80[1])
        b.clip_rect = list(door.rect)
        b.f4B80 = (cx, cy)
    popped, r = b.pop_script()
    if popped:
        return
    if b.f4B98 and b.cued(3) and not bvar2:
        door.set_open(1, 1)
    if r & 1:
        if bvar2:
            b.push_uaction(0x89)
        elif b.f4B98:
            b.new_state(ST_EXIT_PET_DOOR)
        else:
            b.new_state(ST_WAIT_BEHIND_PET_DOOR)


def _pre_exit_setup(b, door, bvar2):
    """0x004A1A07..0x004A1F4D, once (+0x491B).  -> True when it returns early."""
    shl = b.shl
    b.f3E10 = 1
    others = [_brain(p) for p in b.get_other_pet_sprites(-1)]
    ok = bool(others)
    if ok:
        for p in others:
            if b.f4904 == -1:
                continue
            if p is b.find_pet_by_id(b.f4904):
                continue
            if p.sm.cur in ST_DOOR_STATES:
                b.f491C = 0
                return True
    if not bvar2 and b.f4904 != -1:
        b.f491C = 1
    b.f491B = 1
    locked = door.locked
    if not shl.f30:
        wait = bool(b.get_other_pet_sprites(-1))
    elif shl.f274 == 0:
        wait = bool(locked and b.f4912)
    elif locked and b.f4912:
        wait = True
    elif b.f4912:
        wait = False
        if b.get_pet_biorhythm2(7) < b.petzinfo.f1C:
            if crand(b.rng, 100) < (75 if shl.f360 >= 0x4EC else 95):
                wait = True
        if not wait and b.get_pet_biorhythm2(7) >= b.petzinfo.f1C:
            if crand(b.rng, 100) < 75:
                wait = True
    else:
        wait = False
    b.f4B98 = int(not wait)
    b.f3B70 = 50
    b.pet.s['z'] = 50
    b.set_clip(door.rect, -32000, 0)
    if b.f4904 != -1:
        b.find_pet_by_id(b.f4904).set_clip(door.rect, -32000, 0)
    b.set_fudger_now(0x1E0, 0x40)
    cx, cy = centre(door.rect)
    b.set_draw_point(cx + 50, cy - 20)
    b.reset_stack(2, 5)
    b.supress_next_auto_transition()
    if b.f4B98 and not bvar2:
        ball = b.map_from_uball(7)
        x, y = door.rect[0] + (40 if shl.f274 == 0 else 10), door.rect[3] - 10
    else:
        ball = b.map_from_uball(10)
        x, y = cx, cy + 5
    # setFudgerRate(0, 2000), setFudgerTarget(0, 0), alignBallToPtSetup(ball, x, y)
    b.vm.push_script_elements(0x40000039, 0, 2000, 0x4000003A, 0, 0, 0x40000004, ball, x, y, END)
    b.f4B80 = (cx, cy)
    b.set_head_tracking(1, b.sprite, 0, 0x9C4, 0)
    b.look_at_user()
    b.push_uaction(0x89 if bvar2 else 0x189)
    return False


def state_wait_behind_pet_door(b, enter, exit_):
    """StateWaitBehindPetDoor::Execute 0x004A22E0 (0xF)."""
    shl = b.shl
    door = b.pick_door()
    if door is None:
        return
    if enter:
        b.f4B7C = 0
        b.f4B80 = centre(door.rect)
        if not shl.f30:
            b.f4B99 = 1
        elif shl.f274 == 0:
            b.f4B99 = 0
        else:
            b.f4B99 = int(bool(b.f4912 and not door.locked))
        g = shl.f2C8                                         # 0x004A2441
        if _is_pet(g, b) or (b.f4904 != -1 and _is_pet(g, b.find_pet_by_id(b.f4904))):
            shl.f2C8 = None
        if not shl.f30:
            b.f4B30 = b.get_other_suitable_pet()             # +0x4B24 smart pointer
            b.push_uaction(0x261)
            if b.f4B30 is not None:
                _brain(b.f4B30).push_event(0x2E, None, b.sprite)     # vslot 0x77C on the other pet
        else:
            bl = b.get_pet_biorhythm2(7) >= b.petzinfo.f1C
            b.push_uaction(0x87 if bl else 0x88)
            sp = _brain(b.get_other_suitable_pet())
            if sp is not None:
                sp.push_event(0x2E, None, b.sprite)
            if bl:
                ev = 0x10 if (b.rng.rand() >> 2) % 2 == 0 else 0x11   # PickFrom2(0x10, 0x11)
                b.ev('banner.BEvent', ev)
                BN.global_event(b.pet.run, ev)
        b.f4B9A = 0
    snd = getattr(getattr(b, 'pet', None), 'snd', None)     # XSound +8, the volume its scripts play with: softer behind the door
    if exit_:
        if snd:
            snd[0] = 0x64                            # 0x004A2674
        return
    if snd:
        snd[0] = 0x56                                # 0x004A268A
    popped, r = b.pop_script()
    if popped:
        return
    if b.cued(5) and b.f4B30 is not None:
        b.set_head_tracking(1, b.f4B30, 1, 0x9C4, 0)
    shut = door.state == 0
    locked = door.locked
    sp = _brain(b.get_other_suitable_pet())
    other = sp is not None and sp.f3E10
    go = None
    if b.f4B7C:
        pass
    elif b.f4B99 or (locked and shut):
        if other:
            go = 'open'
        elif b.f4B99 and not shut:                  # 0x004A27C0: the door open (a user click)
            go = 'gamble'
    elif locked:
        go = 'go'
    else:
        go = 'open'
    if go == 'open':
        if shut:
            door.set_open(1, 1)
        go = 'go'
    elif go == 'gamble':
        b.reset_stack(0, 5)
        t = b.map_trait_to_range(3, 100, 0)
        if crand(b.rng, 100) < t:
            b.f4B9A = 1
        elif not shl.f30 and b.get_other_pet_sprites(-1):
            b.f4B9A = 1
        else:
            go = 'go'
    if go == 'go':
        b.reset_stack(1, 5)
        b.new_state(ST_EXIT_PET_DOOR)
        return
    if b.cued(7) and shl.f274:
        if crand(b.rng, 100) < 75:
            snd = crand(b.rng, 4) + 0x10                    # DoorSwat01..04
        else:
            snd = crand(b.rng, 8)                           # DoorBump01..08
        door.play_sound(snd)
    if b.cued(5):
        b.look_at(b.f4B30)
    if b.cued(4) and b.vm_sprite_330C() != b.f4B20:
        b.set_head_tracking(1, b.f4B20, 0, 0x9C4, 0)
    if b.f4B7C and not intersects(b.get_sprite_draw_rect1(b.sprite), door.rect):
        b.f3B80 = None
        b.f3B90 = -1
        b.enter_backyard()
        return
    if r & 1:
        if b.f4B7C:
            b.vm.push_script_elements(0x40000039, 0, 2000, 0x4000003A, 0, 0x20, END)
            b.push_uaction(0x8C)
        elif crand(b.rng, 100) >= 60 and not b.f4B9A:
            if not shl.f30:
                b.push_uaction(0x261)
                if b.f4B30 is not None:
                    _brain(b.f4B30).push_event(0x2E, None, b.sprite)
                    b.set_head_tracking(1, b.f4B30, 1, 0x9C4, 0)
            else:
                b.push_uaction(0x88 if b.get_pet_biorhythm2(7) < b.petzinfo.f1C else 0x87)
                sp = _brain(b.get_other_suitable_pet())
                if sp is not None:
                    sp.push_event(0x2E, None, b.sprite)
        else:
            b.f4B7C = 1
            if crand(b.rng, 100) >= 25 and not b.f4B9A and shl.f30:
                b.push_uaction(0x8A)
            else:
                b.push_uaction(0x8B)
                b.vm.push_script_elements(0x40000039, 0, 2000, 0x4000003A, 0, 0x20, END)
                b.push_uaction(0x8C)
        b.pop_script()


def state_exit_pet_door(b, enter, exit_):
    """StateExitPetDoor::Execute 0x004A2DC0 (0x10)."""
    shl = b.shl
    door = b.pick_door()
    if door is None:
        return
    if enter:
        shl.f2C8 = b.sprite
        b.f4913 = 1
        events = BN.pet_events(b)                    # PetSprite +0x3650, the count +0x3654
        ev = 0 if BN.is_pure(b) else crand(b.rng, len(events))   # PetzInfo+0x5BBA4 -> +0x30
        b.ev('banner.BEvent', ev)
        BN.own_event(b.pet.run, events, ev)
        if b.f4904 != -1:                            # 0x004A2F0D: two mothers with their babies out
            for p in b.pets_in_area():
                o = _brain(p)
                if o.f4904 != -1 and o.pet_id != b.pet_id:
                    warning_with_shutoff(b.pet.run, b.pet.s, 0x3A, 0x15A7, 0x15A8, 'f171')
                    break
        b.f4B7C = 0
        b.f4B78 = 0
        if shl.f274 == 0:
            b.push_uaction(0x18B)
        else:
            r = b.pet_rect()                         # vslot 0x28 GetDrawRect
            if r[3] - r[1] > 0x82 and shl.f30:
                if b.adj_species == 0 and b.get_pet_biorhythm2(0) > 50 \
                        and crand(b.rng, 100) < 50:
                    b.push_uaction(0x18A)
                else:
                    b.push_uaction(0x18D)
            elif b.get_pet_biorhythm2(0) > 50 and crand(b.rng, 100) < 50:
                b.push_uaction(0x18A)
            elif b.get_pet_biorhythm2(0) > 20 and crand(b.rng, 100) < 75:
                b.push_uaction(0x18B)
            else:
                b.push_uaction(0x18C)
    if exit_:
        door.set_open(0, 1)                          # releases the hold: the door shuts next tick
        b.f3B80 = None
        b.f3B90 = -1
        b.clip_on = 0
        if b.f4904 != -1:
            b.find_pet_by_id(b.f4904).clip_on = 0    # QUIRK: NULL deref when not found [ORIG-BUG OB-38]
        return
    old = b.f4B78
    b.f4B78 += 1
    if old > 5 and crand(b.rng, 100) < 10:
        b.make_vocal_sound(None, null=True)
    popped, r = b.pop_script()
    if popped:
        return
    if b.cued(0):
        b.f4B7C = 1
        b.f4B80 = centre(door.rect)
        b.set_clip(door.rect, -20, 0)
        x = None
        if b.f4904 != -1:
            x = b.find_pet_by_id(b.f4904)
            x.set_clip(door.rect, 0, -20)
        b.f3E10 = 0
        b.move_alpo_to_here()
        b.ev('postMessage', 0x85D)                   # to the dialog g_DlgGlobals+0x24, if any
        post_photo(b.pet.run)
        if b.f4904 != -1:
            x.f3E10 = 0
            b.set_control_sprite(x.sprite, b.map_from_uball(3), 0x24 if x.adj_species == 0 else 0x36)
            b.host_carried(x)
        if b.get_pet_biorhythm2(7) < b.petzinfo.f1C:
            b.push_event(0, None, b.sprite)
        for p in b.pets_in_area():                   # 0x004A345A: not those held, in a basket, behind the door
            if p is not b.sprite:
                b.push_event(0, None, p)
    cx, cy = centre(door.rect)
    if b.f4B7C and (cx, cy) != tuple(b.f4B80):
        lx, ly = b.get_sprite_location1(b.sprite)
        b.set_draw_point(lx + cx - b.f4B80[0], ly + cy - b.f4B80[1])
        b.clip_rect = list(door.rect)
        b.f4B80 = (cx, cy)
    if r & 1:
        b.gm.set_goal_processing(True)               # [+0x3D54] vslot 0x2C


STATES = {ST_PRE_EXIT_PET_DOOR: state_pre_exit_pet_door,
          ST_WAIT_BEHIND_PET_DOOR: state_wait_behind_pet_door,
          ST_EXIT_PET_DOOR: state_exit_pet_door}


# ============================================================================ coming out
def init_pet_sprite_tail(b, was_out=False):
    """The end of PetSprite::InitPetSprite 0x0054CF90: +0x491B = 0, +0x4912 = param 6 (= !LoadPetz
    param 2), Oberon::MoveAlpoToHere(pet, -1), GoalManager+0x20 = 0, NewState(0xE).  In the screen saver
    (0x0054DF2C) instead: GoalManager+0x20 = 1, a point far outside one of the edges, UAction 1 and the goal
    SSIdle; draws: percentChance(50) -> rand2(0, R - L) and percentChance(95) (above, else below), or
    percentChance(50) (left, else right) and rand2(0, B - T).
    PORT: the rest of InitPetSprite (and its rand() draws) is the pet's creation."""
    if not getattr(b.shl, 'f2B', 0):                 # 0x0054DAD7
        b.f3E10 = 1
    b.sprite['z'] = b.f3B70                          # (the ctor's: seen where no door sets it, in a Trn)
    b.f491B = 0
    b.f4912 = int(not was_out)
    if hasattr(b.pet.run, 'stamp'):
        b.pet.run.stamp(b.sprite)                    # 0x0054DF02 Oberon::AddAlpo: a baby born in LoadPetzInfo is before her
    b.move_alpo_to_here()
    if getattr(b.shl, 'f2B', 0):
        import goalmanager as GM
        L, T, R, B = b.pet.run.playpen
        b.gm.processing = True
        if GM.percent_chance(b, 0x32):
            x = GM.rand2(b, 0, R - L)
            y = -10000 if GM.percent_chance(b, 0x5F) else B - T + 10000
        else:
            x = -10000 if GM.percent_chance(b, 0x32) else R - L + 10000
            y = GM.rand2(b, 0, B - T)
        b.set_draw_point(x, y)
        b.push_uaction(1)
        b.gm.add_goal(GM.GoalToken(0x60, 0x63, GM.EMPTY_SPRITE, GM.EMPTY_SPRITE, -1, -1, -1))
        return
    if b.gm is not None:
        b.gm.processing = False
    b.new_state(ST_PRE_EXIT_PET_DOOR)


def load_petz(case, shl, adopted, pet_id, was_out, make_pet, pets=None, errors=False):
    """Sprite_Case::LoadPetz 0x0055E9E0 (vslot 0x2E0)(id, was_out, errors, _).  `errors`: say
    why a pet cannot come (true from the menu, false from CheckForPetToComeOut 0x0056F212).
    `adopted`: PetzInfo::s_AdoptedPetLoadInfo entries {'id', 'species', 'f314', 'brain'};
    `make_pet(entry)` stands for DLLNew + breed vslot 0x444 (InitPetSprite) and returns a Brain
    (PORT).  `pets`: the g_PetSpriteList brains the id is checked against (default the case
    run's `brains`).  A brain whose start was deferred (no GoalManager yet: tools/oberon.py)
    is started here, its start running InitPetSprite's tail; else the tail is run here.
    -> the brain, or None."""
    run = case.run
    slot = case.pick
    for b in (getattr(run, 'brains', []) if pets is None else pets):
        if getattr(b, 'pet_id', None) == pet_id:
            case.pick = -1
            return None
    shl.f368 = (crand(run.rng, 30) + 15) * 14
    shl.f364 = shl.f360
    case.pick = -1
    host_dirty(case.run, case.s)                         # 0x0055EA91
    for e in adopted:
        if e['id'] != pet_id:
            continue
        if (e['species'] == 1 and shl.f278 == 0) or (e['species'] == 0 and shl.f278 == 1):
            ses = getattr(run, 'session', None)          # 0x0055EAFE: the breed is of the product not installed
            if errors and ses is not None:
                ses.warn_err_message(0x39, 0x159A, 0x1589, ('Dogz', 'Dogz II') if e['species'] == 1 else ('Catz', 'Catz II'))
            return None
        if e.get('f314', 0) & 0xC00:                     # DIALOG 167, ImportConfirmDlgProc 0x00541E00
            ses = getattr(run, 'session', None)
            if ses is None:
                run.event(None, 'importConfirmDlg', pet_id)
            else:                                        # PORT: a task; the pet is made after its answer
                import petimport
                ses.start_task(petimport.confirm_and_load(ses, e, lambda: _load_entry(
                    case, e, slot, was_out, make_pet, errors)))
                return None
        return _load_entry(case, e, slot, was_out, make_pet, errors)
    return None


def _load_entry(case, e, slot, was_out, make_pet, errors=False):
    """LoadPetz from DLLNew on.  No such breed DLL (FindLoadInfo): NULL, and with `errors` (0x0055EE9A)
    WarnErr_MessageStr2(0x2D for a breed of the product, LoadInfo+0x314 bit 0, else 0x2E; the DLL's path
    (PORT: without the game's folder), the pet's name)."""
    if e.get('module') == '':
        if slot >= 0:
            case.pick_slots[slot] = None                 # 0x0055EC79: the slot gets DLLNew's NULL, whoever was in it
        ses = getattr(case.run, 'session', None)
        if errors and ses is not None:
            from adoption import cstr
            li = e['loadinfo']
            ses.warn_err_message(0x2E - (li['flags'] & 1), 0x159A, 0x159B, (cstr(li['path']), e['name']))
        return None
    b = make_pet(e)
    if b is None:
        if slot >= 0:
            case.pick_slots[slot] = None
        return None
    if slot >= 0:
        # the slot's XTSmartPtr gets DLLNew's pet before InitPetSprite (0x0055EC79), whose
        # FixIconList (tools/born.py: a grown-up baby) may re-point it (+icon_fixed_to)
        case.pick_slots[slot] = getattr(b, 'icon_fixed_to', None) or b
    if b.gm is None:
        b.start(was_out=was_out)                 # GoalManager, then the tail (petbrain)
    else:
        init_pet_sprite_tail(b, was_out)
    if was_out:                                  # on the slot's pet, re-read (0x0055ED76)
        (case.pick_slots[slot] if slot >= 0 else b).push_layered_uaction(0x265, 1, 2)
    return b


def _out_now(run, e):
    """0x0056EE0D: PetzInfo+0x44 = time(NULL), before he is made: he finds no day gone by, and does not run off (the
    emotion's test of +0x44, tools/petsensors.py)"""
    e['days_since_out'] = 0
    ses = getattr(run, 'session', None)
    if ses is None or e.get('petzinfo') is None:
        return
    b = e.get('brain')
    if b is not None and not getattr(b, 'freed', False):
        b.petzinfo.f44 = ses.time_now()
    e['petzinfo']['pod']['time_44'] = ses.time_now()


def check_for_pet_to_come_out(run, shl, adopted, make_pet, case=None, pets=None, all_pets=None):
    """PetModule::CheckForPetToComeOut 0x0056EC60, once per frame from the shell.  `case`: g_Case_ptr
    (default run.case); `pets`: GetNonDependentPetsArray's pets out in the current area (default
    run.brains); `all_pets`: g_PetSpriteList for LoadPetz (tools/oberon.py passes all three).  In the
    screen saver a pet that is out in the game comes itself, else a copy (_come_into_saver).
    It runs in a TransitionArea too, where a pet that comes out is lost [ORIG-BUG OB-640]"""
    rng = run.rng
    case = run.case if case is None else case
    shl.f360 = run.tick
    idx = -1
    if shl.f348[0] != 0 and shl.f274 and shl.f360 in (1, 0x38):
        for i in range(2):
            if shl.f348[i] != 0:
                idx = i
    shl.f368 -= 1
    if shl.f368 > 0 and idx == -1:
        if not (shl.f1C and shl.f360 == 0xE):
            return None
    # GetNonDependentPetsArray 0x0056E600: the pets out (PetzMatch, vslot 0x138 false)
    pets = [b for b in (getattr(run, 'brains', []) if pets is None else pets)
            if not getattr(b, 'deleted', False)]
    flag = False
    for b in pets:
        if idx != -1 and getattr(b, 'pet_id', None) == shl.f348[idx]:
            flag = True
            shl.f348[idx] = 0
            idx = -1
    out = None
    if _free_to_take_out(shl, case, pets, getattr(run, "adpt", None), len(adopted)) and not flag:
        chosen = neglected = -1
        best = -1
        notout = []
        if shl.f274:
            # GetPetsNotOut 0x0056E830
            ids_out = {adopted_id(b) for b in pets}
            for i, e in enumerate(adopted):
                if idx != -1 and shl.f348[idx] == e['id']:
                    chosen = i
                if e['id'] not in ids_out and not e.get('runaway') and not e.get('dependent') \
                        and not (shl.f2B and e.get('with_young')):
                    notout.append(i)
            if idx != -1:                                    # 0x0056E9CB: asked for once, whoever comes
                shl.f348[idx] = 0
            if notout and not shl.f2B:
                # GetMostNeglectedPet 0x0056EA00
                for i in notout:
                    e = adopted[i]
                    if e.get('days_since_out', 0) > 0:
                        v = e.get('bio7', 0x32)
                        if (best < v or crand(rng, 100) < 50) and e.get('f1C', 0) <= v:
                            neglected = i
                            best = v
        if neglected >= 0 and chosen == -1:
            if crand(rng, 100) < 30:
                _out_now(run, adopted[neglected])
            chosen = neglected
        if chosen == -1:
            chosen = _random_pet_to_come_out(rng, shl, notout, pets)
        if chosen >= 0 and shl.f274 == 0:
            # an s_DownloadedPetz index, not an adopted one: Sprite_Adpt::LoadPetz(idx + 3000,
            # local_1c != -1, false) (0x0056F1C7; tools/adoption.py); without one (PORT) an event
            adpt = getattr(run, 'adpt', None)
            if adpt is not None:
                out = adpt.load_petz(chosen + 3000, idx != -1, False)
            else:
                run.event(None, 'Sprite_Adpt::LoadPetz', chosen + 3000)
        elif chosen >= 0:
            e = adopted[chosen]
            if any(adopted_id(b) == e['id'] and (getattr(b, 'deleted', False) or b.pet.s.get('vars', {}).get('delete'))
                   for b in (pets if all_pets is None else all_pets)):
                pass                                         # 0x0056EE46: one with its PetzInfo is on its way out (vslot 0x68)
            elif shl.f2B:
                out = _come_into_saver(run, shl, e, pets if all_pets is None else all_pets)
            elif not (e.get('f314', 0) & 0xC00) and not e.get('dependent'):
                out = load_petz(case, shl, adopted, e['id'], idx != -1, make_pet, all_pets)
    if shl.f274 and not shl.f2B:
        shl.f368 = (crand(rng, 30) + 30) * 14
    else:
        shl.f368 = (crand(rng, 8) + 2) * 14
    return out


def adopted_id(b):
    """+0x3E1A, the id of the adopted pet this one is: its own +0x3698 but for the screen saver's copies
    (SetLoadInfo 0x00521010 gives them a new one)."""
    e = getattr(b, 'ssv_entry', None)
    return e['id'] if e is not None else getattr(b, 'pet_id', None)


def _come_into_saver(run, shl, e, all_pets):
    """0x0056EEA2 in the screen saver: not a pet with young or on the way to any, nor a baby; "No Pets in
    SSV" (shl+0xF) -> nobody.  Exactly one live sprite of that adopted pet (LiveMatch 0x00546C70 over
    g_PetSpriteList) -> behind the pet door it is let go of first (+0x3E10, the clip +0x32A0, +0x4913 = 1, the
    two scale Fudgers at 0); its goals run, MoveAlpoToHere, SwitchToNewEnvironment.  Else a second sprite of
    it is made with the very same PetzInfo (InitPetSprite(.., 1), then +0x39AC |= 0x200: never saved)."""
    if e.get('with_young') or e.get('dependent') or shl.fF:
        return None
    live = [b for b in all_pets if adopted_id(b) == e['id']]
    ses = run.session
    if len(live) != 1:
        return ses.make_saver_pet(run, e)
    b = live[0]
    if b.f3E10:
        b.f3E10 = 0
        b.clip_on = 0
        b.f4913 = 1
        for f in (17, 18):
            b.pet.vm.fudgers[f].aim_off = 1
            b.pet.vm.fudgers[f].set_fudger_now(0)
    b.gm.processing = True
    b.leave_host()
    ses.transfer_pet(b, run)
    b.move_alpo_to_here()
    import hostchar as HC
    HC.switch_to_new_environment(b)
    return b


def _free_to_take_out(shl, case, pets, adpt=None, n_adopted=1):
    """PetModule::GetIsFreeToTakeOutPet 0x0056E790: in the screen saver fewer than 2 pets out and one
    adopted; else fewer than 2 pets
    out, +0x4DC / +0x4D8 clear, a free slot: the case's PickLoadPetz in a playscene,
    Sprite_Adpt::PickLoadPetz 0x005597D0 (g_Adpt, `adpt`: the first empty of its 2 slots,
    tools/adoption.py) in the adoption centre (none outside a session: free); then false while the first pet out still
    has +0x3E10 (coming out of the door)."""
    ok = False
    if shl.f2B:
        return len(pets) < 2 and n_adopted > 0
    if len(pets) < 2 and not shl.f4DC and not shl.f4D8:
        if shl.f274:
            ok = case.pick_load_petz()
        else:
            ok = adpt.pick_load_petz() if adpt is not None else True
    if pets and pets[0].f3E10 == 1:
        ok = False
    return ok


def downloaded_petz_count(shl):
    """DownloadInfo::s_DownloadedPetzCount 0x0064380C (LoadAll 0x005375E0): the installed .dog
    files unless Catz-only (g_ShlGlobals+0x278 == 0), the .cat files unless Dogz-only (1).
    PORT: the installed breeds are the 11 + 11 of the two CDs (faithful/breedinit.js)."""
    import petinit
    keys = petinit.breed_table()
    cats = sum(1 for k in keys if k.startswith('Catz/'))
    dogs = sum(1 for k in keys if k.startswith('Dogz/'))
    p = getattr(shl, 'f278', 2)
    return (cats if p != 1 else 0) + (dogs if p != 0 else 0)


def _random_pet_to_come_out(rng, shl, notout, pets):
    """PetModule::GetRandomPetToComeOut 0x0056EAE0.  The screen saver: a pet to choose from and
    (rand() >> 2) % 100 < (pets out ? 50 : 100) -> any of them.  The adoption centre
    (shl+0x274 == 0, 0x0056EB4E): draw A (rand() >> 2) % 100 < (pets out ? 5 : 50), then with
    s_DownloadedPetzCount > 0 draw B rand2(0, count - 1) (no draw for one breed) -> the
    s_DownloadedPetz index.  A playscene (+0x274 != 0, 0x0056EBA8): below."""
    if shl.f2B:
        if not notout or crand(rng, 100) >= (0x32 if pets else 100):
            return -1
        return notout[crand(rng, len(notout))]
    if not shl.f274:
        if crand(rng, 100) >= (5 if pets else 0x32):
            return -1
        n = downloaded_petz_count(shl)
        if n <= 0:
            return -1
        return 0 if n - 1 <= 0 else crand(rng, n)
    if not notout:
        return -1
    long_alone = not pets and shl.f360 - shl.f364 > 0x690
    first = bool(shl.f1C) and shl.f360 == 0xE
    if crand(rng, 100) < (5 if pets else 20) or long_alone or first:
        if pets and not shl.f360 > 0x348:
            return -1
        return notout[crand(rng, len(notout))]
    return -1


# ============================================================================== self-test
class _Rng:
    def __init__(self, seed=1):
        from render_ballz import MsvcRand
        self.r = MsvcRand(seed)
        self.n = 0

    def rand(self):
        self.n += 1
        return self.r.rand()


class _Run:
    def __init__(self):
        from scenebeh._engine import PLAYPEN
        self.rng = _Rng(1)
        self.tick = 0
        self.area, self.crib, self.props, self.beh, self.brains = [], [], {}, {}, []
        self.playpen = PLAYPEN
        self.mouse = None
        self.events = []
        self.name = 'test'

    def sound(self, p, idx, *a):
        self.events.append((self.tick, p['id'] if p else None, 'sound', (idx,) + a))

    def event(self, p, what, *a):
        self.events.append((self.tick, p['id'] if p else None, what, a))

    def renumber(self):
        pass

    def toy_services(self, beh):
        import toyphys as TP
        return TP.Services(self.rng, self.playpen)


class _VM:
    """A script stack stand-in: each pushed UAction plays `frames` frames; cue n fires on the
    frame listed in `cues`."""

    def __init__(self):
        self.queue = []
        self.cue_main = 0
        self.suppress = 0

    def push_script_elements(self, *e):
        self.queue.append(('elems', 1, {}))

    def reset_stack(self, kind, keep):
        self.queue = []


class _GM:
    processing = True

    def set_goal_processing(self, on):
        self.processing = bool(on)


class _Pet:
    def __init__(self, run):
        self.run = run
        self.s = {'id': 'pet:0', 'pet': self, 'rect': [0, 0, 60, 50], 'z': 0, 'vars': {}, 'armed': True}

    def update(self, run, s):
        self.brain.tick()


class FakeBrain(CaseMixin):
    """A Brain-shaped fake: UActions are scripted as (frames, {frame: cue})."""
    SCRIPTS = {0x189: (6, {3: 3}), 0x18A: (8, {4: 0}), 0x18B: (8, {4: 0}), 0x18C: (8, {4: 0}),
               0x18D: (8, {4: 0}), 0x87: (5, {}), 0x88: (5, {}), 0x8A: (4, {}), 0x8B: (4, {}),
               0x8C: (4, {})}

    def __init__(self, run):
        from petbrain import StateMachine
        self.pet = _Pet(run)
        self.bevents = [BN.NOTHING]                  # (no breed DLL here)
        self.pet.brain = self
        self.rng = run.rng
        self.vm = _VM()
        self.sm = StateMachine(self._dispatch)
        self.sm.clock = lambda: run.tick
        self.gm = _GM()
        self.shl = run_shl(run)
        self.petzinfo = type('P', (), {'f1C': 0})()
        self.sprite = self.pet.s
        self.f4904 = -1
        self.f4B78 = 0
        self.f4B80 = (0, 0)
        self.f4B98 = 0
        self.f4B30 = None
        self.f4B20 = None
        self.newborn = self.infant = False
        self.adj_species = 0
        self.pet_id = 7
        self.case_init_fields()
        self.cur = None
        self.trace = []

    def _dispatch(self, enter, exit_):
        fn = STATES.get(self.sm.cur)
        if fn:
            fn(self, enter, exit_)

    def tick(self):
        self.sm.update_state()

    def ev(self, *a):
        self.trace.append((self.pet.run.tick,) + a)

    def new_state(self, s):
        self.ev('newState', s)
        self.sm.base_new_state(s)

    def reset_stack(self, kind, keep):
        self.ev('resetStack', kind, keep)
        self.vm.reset_stack(kind, keep)

    def push_uaction(self, ua):
        self.ev('pushUAction', hex(ua))
        n, cues = self.SCRIPTS.get(ua, (3, {}))
        self.vm.queue.append((ua, n, dict(cues)))

    def push_layered_uaction(self, ua, rep, layer):
        self.ev('pushLayeredUAction', hex(ua), rep, layer)

    def pop_script(self):
        """One frame of the head script; bit 0 when the stack runs out.  At most once per tick
        (PetSprite::PopScript 0x0054F090; a run that empties the stack does not count)."""
        t = self.pet.run.tick
        if getattr(self, '_popped', None) == t:
            return True, 0
        self.vm.cue_main = 0
        while self.vm.queue and self.vm.queue[0][1] <= 0:
            self.vm.queue.pop(0)
        if not self.vm.queue:
            return False, 1
        ua, n, cues = self.vm.queue[0]
        played = self.SCRIPTS.get(ua, (3, {}))[0] - n if ua != 'elems' else 0
        if played in cues:
            self.vm.cue_main |= 1 << cues[played]
        self.vm.queue[0] = (ua, n - 1, cues)
        last = n - 1 <= 0 and len(self.vm.queue) == 1
        if not last:
            self._popped = t
        return False, 1 if last else 0

    def cued(self, n):
        return (self.vm.cue_main >> n) & 1 != 0

    def map_from_uball(self, n):
        return {3: 3, 7: 7, 10: 10}[n]

    def get_pet_biorhythm2(self, n):
        return 0x32

    def set_head_tracking(self, *a):
        self.ev('setHeadTracking', *[x if not isinstance(x, dict) else x['id'] for x in a])

    def look_at_user(self):
        self.ev('lookAtUser')

    def look_at(self, sp):
        self.ev('lookAt', sp)

    def push_event(self, e, a, c):
        self.ev('pushEvent', e)

    def vm_sprite_330C(self):
        return None


def scenario(seed, verbose):
    run = _Run()
    run.rng = _Rng(seed)
    case = add_case(run)
    d = case.door
    if verbose:
        print_case(run, case)
    b = FakeBrain(run)
    run.brains.append(b)
    n0 = run.rng.n
    init_pet_sprite_tail(b)
    for t in range(1, 120):
        run.tick = t
        run.shl.f360 = t
        case.run_always(run, case.s)
        for p in list(reversed(run.area)):
            bh = run.beh.get(p['id'])
            if bh is case:
                case.update(run, p)
            elif p is b.pet.s and b.host == 'area':
                b.tick()
        if b.gm.processing:
            break
    print('seed %d:' % seed)
    for e in b.trace:
        print('  t%-3d %s' % (e[0], ' '.join(str(x) for x in e[1:])))
    print('  door events: %s' % [(e[0], e[2], e[3]) for e in run.events])
    print('  door state %d hold %d frame %d' % (d.state, d.hold, d.s['frame']))
    print('  pet rect %s host %s z %d clip %s/%s/%s  goal processing %s at tick %d; %d draws' % (
        b.pet.s['rect'], b.host, b.pet.s['z'], b.clip_on, b.clip_top, b.clip_rect,
        b.gm.processing, run.tick, run.rng.n - n0))
    return b


def print_case(run, case):
    d = case.door
    print('rand draws after the case ctor + placement: %d' % run.rng.n)
    print('case rect %s frame %d  spot %s  grab %s' % (case.s['rect'], case.s['frame'], case.spot,
                                                       case.s['vars']['s3BB4']))
    print('ledge %s  toyz %s  slot %dx%d  slot points %s' % (case.ledge, case.toyz, case.slot_w,
                                                             case.slot_h, case.slot_points))
    for n, r in zip(BUTTONS, case.buttons):
        print('  %s %s' % (n, r))
    print('icons %s' % case.icons)
    print('door rect %s  draw rect %s  centre %s  lock %s frames %d..%d' % (
        d.rect, d.s['rect'], centre(d.rect), d.lock_rect, d.lock_lo, d.lock_hi))


def main():
    b = scenario(1, True)
    seed = 2
    while b.f4B98 == 0 and seed < 50:           # also show a pet that does not wait
        b = scenario(seed, False) if seed > 1 else b
        seed += 1
    return 0


if __name__ == '__main__':
    sys.exit(main())
