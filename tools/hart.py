#!/usr/bin/env python3
"""Sprite_Hart, the heart a conception shows (g_Hart 0x00643F48; mirror: faithful/hart.js).

A plain filmstrip AlpoSprite (no ballz, no XSound of its own), made once at start-up and kept in
the Crib between conceptions:

  Oberon::InitOberon 0x00549150 (0x005492A6, right after Sprite_Case::InitCase): new Sprite_Hart(1)
    (ctor 0x00562CD0: bytes +0x3665 (clipable), +0x3667 (grabable), +0x3668..+0x366A = 0; the
    button rect +0x3C68..+0x3C74, the button state +0x3C78, the press counter +0x3C7C = 0, byte
    +0x3C80 = 0), g_Hart = it, InitHart(GetNewSessionID(0x3E8)).
  InitHart(id) 0x00562E20: InitAlpoSprite(LoadInfo(id, "Heart"), 4) (vslot 0x1F8: EType 4);
    +0x3B70 z = 30000, +0x3B7C = 1; adj 6 = 2, 7 = 0x16, 8 = 9 = 10 = 100; new Filmstrip
    "\\Art\\Sprites\\Hart\\Hart.flm" (+0x3C2C; the port: res/Petz_4_Rez HART, 13 frames: HartA
    0..10, ButtA 11..12), its +0x1A = 0; SetDrawRect(GetBounds(HartA)) (vslot 0x2C);
    Oberon::AddAlpo (the Crib); FixRects(0) (vslot 0x1B0).  No rand().
  Start(pt, name1, name2, word) 0x00563420 (StateConceive, the initiator's conception): Oberon::
    MoveAlpoToHere(this, -1) (into the current area); JumpCut(HartA) when the group exists;
    PushGroup("HartA"); SetDrawRect(GetBounds(HartA)); SetDrawPoint(pt) (vslot 0x38); +0x3B7C = 1;
    +0x3C84 = 0x46 (the countdown); the three strings strcpy'd to +0x3C88 / +0x3D88 / +0x3E88;
    when strlen(name1) + strlen(name2) > 24 the longer one (name1 on a tie: name2) is cut to 12
    characters + "...", then the other too when it is longer than 12.  No rand().
  RunClicks 0x00562F90 (Host vslot 0): AlpoSprite::RunClicks (no children; not grabable: nothing);
    s_UserGrab set, or s_UserStop another sprite's -> a held button (+0x3C78 == 1) lets go (state
    0; +0x3C80 set -> cleared, else +0x3C7C -= 1), SetDirty(the button rect, 1) (vslot 0x48),
    return.  The cursor (g_ShlGlobals+0x2F8 / +0x2FC) in the draw rect -> it claims s_UserStop.
    Then, the countdown over (+0x3C84 == 0), the one button as Sprite_Case's five: a press
    (+0x2DA, not +0x2DB) on it: g_ShlGlobals+0x49C = 10, state += 1, +0x3C7C += 1, SetDirty; a press
    off it with the button held: state 0 (+0x3C80 set -> cleared, else +0x3C7C -= 1 and SetDirty);
    a release (+0x2DB, not +0x2DA) with it held: state 2 on it, else 0 (+0x3C80 / +0x3C7C as
    above); held (state 1): the cursor off it -> +0x3C80 = 1, +0x3C7C -= 1, on it again ->
    +0x3C80 = 0, +0x3C7C += 1 (each with SetDirty).  XSystem::NonTestingKeyIsPressed(VK_RETURN)
    -> state 2.  State 2 -> state 0, Oberon::MoveAlpoToHost(this, Oberon::GetArea("Crib"), -1):
    the heart goes away.
  RunUpdate 0x005632A0: AlpoSprite::RunUpdate (no children, not physical: nothing); +0x3C84 == 0
    -> SetDirty(the button rect, 1); else +0x3C84 = max(+0x3C84 - 1, 0) and at 0x37 g_CursorSprite
    PlayFoleySound(0x11, -1) (vslot 0x2AC); UpdateFilmstripAndRect (vslot 0x1FC) on every path.
  FixRects(flag) 0x00563340: GetMoved (vslot 0x23C) or flag -> SetMoved(0); the button rect =
    GetBounds(ButtA) moved by the draw rect's top-left minus GetBounds(+0x1A, the current frame)'s.
  Draw 0x00563670: AlpoSprite::Draw (the current frame at the rect); the frame stack played out
    (count +0x90 <= cursor +0x98) -> sprintf("%s and %s", +0x3C88, +0x3D88) and "%s" (+0x3E88), each
    XDrawText'd (colour 0xF5) centred on the rect, the first 0x3C above, font size 3 (2 when it is
    wider than the rect); +0x3C84 == 0 -> DrawFilmstripImage(ButtA + +0x3C7C, at and clipped to
    the button rect, transparent 0xFD).
  GetButtIndex(i) 0x00563640: GetCommentIndex(ButtA) + +0x3C7C (no caller found).
  Area::RealExitArea 0x005282D0 (0x005283DC) and TransitionArea::RealExitArea 0x0052A3B0
    (0x0052A3FE): g_Hart -> Oberon::MoveAlpoToHost(g_Hart, GetArea("Crib"), -1).

StateConceive (tools/goallove.py) ends the initiator's plan step once g_Hart's host (+0x3B68,
dynamic_cast to Area) is not g_CurrentArea: before Start (the Crib) and after the heart went away.

The two text lines are tools/textdraw.py line_text's.  PORT: the keyboard
(NonTestingKeyIsPressed) is the run's `keys_down` (JS `keysDown`: a set of virtual-key codes, empty
unless a harness sets it); a SceneRun without a session (a playscene on its own) makes its own heart at the first use
(InitOberon's, id 1000).  GetButtIndex is not ported (no caller).
"""
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
if HERE not in sys.path:
    sys.path.insert(0, HERE)
import scene as S  # noqa: E402
import textdraw as TD  # noqa: E402

REZ = os.path.join(S.ROOT, 'res', 'Petz_4_Rez')
ID = 'hart'
SESSION_ID0 = 0x3E8               # GetNewSessionID(0x3E8) at InitOberon
E_TYPE = 4
Z = 30000                         # +0x3B70
ADJ = ((6, 2), (7, 0x16), (8, 100), (9, 100), (10, 100))
COUNTDOWN = 0x46                  # +0x3C84 at Start
FOLEY_AT = 0x37                   # RunUpdate: g_CursorSprite PlayFoleySound(0x11, -1)
FOLEY = 0x11
VK_RETURN = 0xD
NAME_CUT = 12                     # Start: name[12:] = "..."
NAMES_MAX = 0x18


def cdiv(a, b):
    q = abs(a) // abs(b)
    return q if (a < 0) == (b < 0) else -q


def _cut(name):
    """Start's "..." at +0xC (four bytes: '.', '.', '.', 0)."""
    return name[:NAME_CUT] + b'...'


def start_names(n1, n2):
    """Sprite_Hart::Start's strcpy + cut of the two names (bytes)."""
    if len(n1) + len(n2) > NAMES_MAX:
        if len(n2) < len(n1):
            n1 = _cut(n1)
            if len(n2) > NAME_CUT:
                n2 = _cut(n2)
        else:
            n2 = _cut(n2)
            if len(n1) > NAME_CUT:
                n1 = _cut(n1)
    return n1, n2


class Hart:
    """g_Hart (see the module docstring).  `owner`: the session (tools/oberon.py Oberon) or a
    SceneRun without one; its `crib` is the Crib's host list."""

    def __init__(self, owner, sid):
        from sceneanim import FilmPlayer
        self.owner = owner
        self.strip = S.Strip(REZ, 'HART')
        self.run = None                              # the run whose area holds it (None: the Crib)
        s = self.s = {'id': ID, 'strip': self.strip, 'away': None, 'frame': -1, 'rect': [0, 0, 0, 0],
                      'z': 0, 'flag': False, 'draw': None, 'zfix': None, 'zmode': None,
                      'stacked': False, 'armed': True, 'vars': {}}
        s['player'] = FilmPlayer(self.strip)         # new Filmstrip: +0x1A = -1
        s['toy_draw'] = self.draw_items
        v = s['vars']
        # ctor: +0x3C68.. the button rect, +0x3C78 state, +0x3C7C press counter, +0x3C80 byte
        self.button = [0, 0, 0, 0]
        self.state = 0
        self.press = 0
        self.out = 0
        self.countdown = 0                           # +0x3C84 (set by Start before any use)
        self.names = (b'', b'', b'')                 # +0x3C88 / +0x3D88 / +0x3E88
        self.init_hart(sid)
        _ = v

    # -- InitHart ------------------------------------------------------------------------------
    def init_hart(self, sid):
        """Sprite_Hart::InitHart 0x00562E20."""
        s = self.s
        v = s['vars']
        v['adj'] = [-1] * 21 + [50, 0] + [-1] * 14    # the AlpoSprite ctor's (sceneanim.init_alpo)
        v['adj'][0] = E_TYPE                         # InitAlpoSprite(LoadInfo(id, "Heart"), 4)
        v['name'] = 'Heart'
        v['sid'] = sid
        s['z'] = Z
        s['flag'] = True
        for k, a in ADJ:
            v['adj'][k] = a
        s['player'].cur = 0                          # the strip's +0x1A = 0
        s['frame'] = 0
        self.set_draw_rect(self.strip.bounds(self.strip.comment_index('HartA')))
        self.owner.crib.append(s)                    # Oberon::AddAlpo: the Crib
        self.fix_rects(None, s, False)

    def set_draw_rect(self, r):
        """AlpoSprite::SetDrawRect 0x005221C0: +0x3BD0, the rect, SetDirty(true); its ClipToPlaypen
        does nothing (+0x3665 = 0)."""
        s = self.s
        s['vars']['moved'] = True
        s['vars']['s3BB4'] = [0, 0, 0, 0]
        s['rect'] = list(r)
        s['xs_dirty'] = s['xs_whole'] = True

    def set_draw_point(self, x, y):
        """AlpoSprite::SetDrawPoint 0x00522220 (+0x3BD0 too)."""
        from scenebeh._engine import set_draw_point
        set_draw_point(self.s, x, y)
        self.s['vars']['moved'] = True

    # -- where it is ---------------------------------------------------------------------------
    def in_area(self, run):
        """g_Hart's host (+0x3B68) is `run`'s area (g_CurrentArea in StateConceive)."""
        return self.run is run and any(q is self.s for q in run.area)

    def move_to_here(self, run):
        """Oberon::MoveAlpoToHere(this, -1) 0x0054A5D0: Host::RemAlpo from its host, appended to
        the current area (the port's per-run dicts follow it)."""
        import hold
        if self.run is not None and self.run is not run:
            self._leave(self.run)
        hold.move_alpo_to_here(run, self.s, -1)
        run.beh[ID] = self
        run.props[ID] = self.s
        self.run = run

    def move_to_crib(self, run):
        """Oberon::MoveAlpoToHost(this, Oberon::GetArea("Crib"), -1) 0x0054A610."""
        import hold
        r = self.run if self.run is not None else run
        if any(q is self.s for q in r.area):
            hold.rem_alpo(r, self.s)
        if not any(q is self.s for q in self.owner.crib):
            self.owner.crib.append(self.s)
        self._leave(r)
        r.number_sprites()

    def _leave(self, r):
        if r.beh.get(ID) is self:
            r.beh.pop(ID, None)
        if r.props.get(ID) is self.s:
            r.props.pop(ID, None)
        self.run = None

    # -- Start ---------------------------------------------------------------------------------
    def start(self, run, pt, n1, n2, word):
        """Sprite_Hart::Start 0x00563420 (see the module docstring)."""
        self.move_to_here(run)
        st, p = self.strip, self.s['player']
        i = st.comment_index('HartA')
        if i >= 0:
            p.jump_cut(i)
        p.push_group('HartA')
        self.set_draw_rect(st.bounds(st.comment_index('HartA')))
        self.set_draw_point(pt[0], pt[1])
        self.s['flag'] = True                        # +0x3B7C = 1
        self.countdown = COUNTDOWN
        n1, n2 = start_names(bytes(n1), bytes(n2))
        self.names = (n1, n2, bytes(word))

    # -- the tick ------------------------------------------------------------------------------
    def set_dirty_button(self, run):
        import hold
        hold.set_dirty_rect(run, self.s, list(self.button), True)

    def click(self, run, s):
        """Sprite_Hart::RunClicks 0x00562F90 (see the module docstring)."""
        from petcase import (button_down, button_prev, cursor_in, run_shl, set_user_stop,
                             user_grab, user_stop_sprite)
        stop = user_stop_sprite(run)
        if user_grab(run) or (stop is not None and stop is not s):
            if self.state == 1:
                self.state = 0
                if self.out:
                    self.out = 0
                else:
                    self.press -= 1
                self.set_dirty_button(run)
            return
        if cursor_in(run, s['rect']) and stop is not s:
            set_user_stop(run, s)
        if self.countdown != 0:
            return
        b = self.button
        down, prev = button_down(run), button_prev(run)
        if down and not prev:                        # a press (0x00563081)
            if cursor_in(run, b):
                run_shl(run).f49C = 10
                self.state += 1
                self.press += 1
                self.set_dirty_button(run)
            elif self.state == 1:
                self.state = 0
                if self.out:
                    self.out = 0
                else:
                    self.press -= 1
                    self.set_dirty_button(run)
        held = True
        if not down and prev:                        # a release (0x00563117)
            if self.state != 1:
                held = False
            else:
                self.state = 2 if cursor_in(run, b) else 0
                if self.out:
                    self.out = 0
                else:
                    self.press -= 1
                    self.set_dirty_button(run)
        if held and self.state == 1:                 # held: follow the cursor (0x00563183)
            if cursor_in(run, b):
                if self.out:
                    self.out = 0
                    self.press += 1
                    self.set_dirty_button(run)
            elif not self.out:
                self.out = 1
                self.press -= 1
                self.set_dirty_button(run)
        if VK_RETURN in getattr(run, 'keys_down', ()):   # NonTestingKeyIsPressed(VK_RETURN) (PORT)
            self.state = 2
        if self.state == 2:                          # 0x00563206
            self.state = 0
            self.move_to_crib(run)

    def update(self, run, s):
        """Sprite_Hart::RunUpdate 0x005632A0."""
        if self.countdown == 0:
            self.set_dirty_button(run)
        else:
            self.countdown = max(self.countdown - 1, 0)
            if self.countdown == FOLEY_AT:
                import cursorsprite
                cursorsprite.cursor_foley(run, FOLEY)    # g_CursorSprite PlayFoleySound(0x11, -1)
        run.update_filmstrip_and_rect(s)

    def prop_fix_rects(self, run, s, flag):
        self.fix_rects(run, s, flag)

    def fix_rects(self, run, s, flag):
        """Sprite_Hart::FixRects 0x00563340."""
        v = s['vars']
        if not (v.get('moved') or flag):
            return
        v['moved'] = False                           # SetMoved(0)
        st = self.strip
        cb = st.bounds(s['player'].cur)              # GetBounds(+0x1A)
        r = s['rect']
        dx, dy = r[0] - cb[0], r[1] - cb[1]
        b = st.bounds(st.comment_index('ButtA'))
        self.button = [b[0] + dx, b[1] + dy, b[2] + dx, b[3] + dy]

    def text_lines(self):
        """Draw's two strings: "%s and %s" (+0x3C88, +0x3D88) and "%s" (+0x3E88)."""
        n1, n2, w = self.names
        return [n1 + b' and ' + n2, w]

    def draw_items(self):
        """Sprite_Hart::Draw 0x00563670: the current frame; the text lines, once the frame stack has
        played out (the first 0x3C above the centre); the button (ButtA + +0x3C7C, its own clip) once
        the countdown is over."""
        s = self.s
        out = [(self.strip, s['frame'], s['rect'][0], s['rect'][1], False)]
        if s['player'].empty():
            for text, up in zip(self.text_lines(), (0x3C, 0)):
                out.append(('text', TD.line_text(text.decode('latin1'), s['rect'], up), None, None, False))
        if self.countdown == 0:
            st = self.strip
            out.append((st, st.comment_index('ButtA') + self.press, self.button[0], self.button[1], True))
        return out


def hart_of(run):
    """g_Hart: the session's (made at InitOberon, tools/oberon.py), else (PORT) the run's own,
    made at the first use."""
    ses = getattr(run, 'session', None)
    owner = ses if ses is not None else run
    h = getattr(owner, 'hart', None)
    if h is None:
        h = owner.hart = Hart(owner, SESSION_ID0)
    return h


def init_oberon(ob):
    """InitOberon's g_Hart (0x005492A6): GetNewSessionID(0x3E8), InitHart."""
    ob.hart = Hart(ob, ob.new_session_id(SESSION_ID0))
    return ob.hart


def exit_area(run):
    """Area::RealExitArea / TransitionArea::RealExitArea: g_Hart (if any) to the Crib."""
    ses = getattr(run, 'session', None)
    owner = ses if ses is not None else run
    h = getattr(owner, 'hart', None)
    if h is not None:
        h.move_to_crib(run)


def button_point(run):
    """Harness: the centre of the heart's button (where a click makes it go away)."""
    b = hart_of(run).button
    return cdiv(b[0] + b[2], 2), cdiv(b[1] + b[3], 2)


def _selftest():
    """Start in a playscene, the countdown and its foley, the button shown at 70, a click on it:
    the heart back in the Crib."""
    import sceneanim as SA
    run = SA.SceneRun('Family_Room', None, 1)
    h = hart_of(run)
    ok = True
    assert h.s in run.crib and not h.in_area(run)
    assert start_names(b'A' * 20, b'B' * 10) == (b'A' * 12 + b'...', b'B' * 10)
    assert start_names(b'A' * 13, b'B' * 13) == (b'A' * 12 + b'...', b'B' * 12 + b'...')
    assert start_names(b'Rex', b'Kitty') == (b'Rex', b'Kitty')
    h.start(run, (320, 300), b'Kitty', b'Rex', b'kitten')
    if not h.in_area(run) or h.s in run.crib:
        print('FAIL: not in the area after Start')
        ok = False
    rects = []
    for t in range(80):
        run.step()
        rects.append((h.s['frame'], list(h.s['rect'])))
    foley = [e for e in run.events if e[2] == 'cursorFoley']
    if len(foley) != 1 or rects[-1][0] != 10:
        print('FAIL: foley %r, last frame %r' % (foley, rects[-1]))
        ok = False
    items = h.draw_items()                    # the frame, the two lines, the button
    lines = [i[1]['text'] for i in items if i[0] == 'text']
    if [i[0] == 'text' for i in items] != [False, True, True, False] or not items[-1][4]:
        print('FAIL: no text lines and button after the countdown: %r' % (items,))
        ok = False
    if lines != [t.decode('latin1') for t in h.text_lines()]:
        print('FAIL: the text lines %r' % (lines,))
        ok = False
    x, y = button_point(run)
    run.click(x, y)
    run.step()
    run.step()
    if h.in_area(run) or h.s not in run.crib:
        print('FAIL: the click did not send the heart away (state %d, press %d)' % (h.state, h.press))
        ok = False
    print('heart: frames %s; rect at 80 %s; button %s' % ([f for f, _ in rects[:12]], rects[-1][1], h.button))
    print('OK' if ok else 'FAIL')
    return 0 if ok else 1


if __name__ == '__main__':
    sys.exit(_selftest())
