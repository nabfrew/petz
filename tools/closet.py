"""The Toy Closet and the Clothes Closet: Sprite_TClo / Sprite_CClo (docs/reverse-engineering/shell.md §3.3, docs/reverse-engineering/notes/closet.md;
mirror: faithful/closet.js).

Both closets are areas whose DLL only makes the shelf sprite (Area_ToyCloset::RealInitArea
ToyCloset!0x100012C0 / Area_ClothesCloset ClothesCloset!0x100012B0: tools/scenebeh/Toy_Closet.py,
Clothes_Closet.py).  The two exe classes are the same code line for line (compared instruction by
instruction); they differ in the list filter, the registry names and the Draw inset table:

                     Sprite_TClo                    Sprite_CClo
  ctor / Init        0x005650C0 / 0x00565550        0x0055F790 / 0x0055FC20
  RunClicks          0x00565840                     0x0055FF10
  RunAlways          0x00565730                     0x0055FE00
  RunUpdate          0x00565E10                     0x005604E0
  FixRects           0x00565E30                     0x00560500
  Draw               0x005669E0                     0x00561140
  GetDropTest        0x00566080                     0x00560750
  MoveAlpoInside     0x00566180                     0x00560850
  LoadData           LoadToyzData 0x005662E0        LoadClotData 0x005609B0
  Nuke               NukeToyz 0x00566890            NukeClot 0x00560F60
  list filter        flags & 2, !IsClothingSpec     flags & 2, IsClothingSpec (LoadInfo id >= 15000, 0x00545760)
  row inset          0x005A2C18 {7, 8, 10, 10, 10}  0x005A1A80 {10, 10, 10, 11, 12}

Fields (sprite offsets; RunClicks / RunAlways run on the Host part, -0x3430): +0x3C68 / +0x3C78 the
scroll buttons ButtA / ButtB, +0x3C88[2] their state (0 up, 1 held, 2 released on it), +0x3C90[2]
the pressed-frame offset, +0x3C98[2] held off the button, +0x3C9C the auto-repeat tick, +0x3CAC /
+0x3CB0 the LoadInfo list, +0x3CB8 the "new" badges, +0x3CC4 the entries' _Away filmstrips, +0x3CD0
the reload request (ctor 1), +0x3CD4 the scroll column, +0x3CD8 the shelf rect (ToysA), +0x3CE8 the
shelf's dirty rect (bottom + 20), +0x3CF8 cols 8, +0x3CFC rows 5, +0x3D00 / +0x3D04 cell width /
height, +0x3D08 the 40 cell rects, +0x3D14 the 40 "just taken" countdowns, +0x3D20 the session ids
of the toys put back.  The ctor clears +0x3665 (clip), +0x3667 (grabable), +0x3668, +0x3669
(physical), +0x366A (saveable): its own AlpoSprite::RunClicks never claims s_UserStop.

- init: InitTClo 0x00565550: LoadInfo(id, name) + InitAlpoSprite(EType 4), z -50000, stacked,
  SetAdjValue (6, 9) (7, 12) (8, 100) (9, 100) (10, 100) (the scene JSON's alpo), the strip,
  JumpCut SizeA, SetDrawRect(bounds), Sounds_Case.txt, Oberon::AddAlpo, InitHost(0, false, 0),
  FixRects(false).  The DLL's InitTClo(GetNewSessionID(1000), ..).
- run_always: RunAlways: AlpoSprite::RunAlways; the reload flag -> countdowns 0, the lists
  emptied, LoadData, SetDirty(true); each countdown == 1 -> PlaySoundIndex(1, 0, 100, 0, 0),
  SetDirty(true); every countdown = max(it - 1, 0).
- load_data: LoadToyzData (VERIFIED 0x00566425..0x00566781): the wait cursor; "<closet>'s
  ListSize" / "NameInfo" (the DLL paths, LoadInfo+0x202); the qualifying s_DownloadedToyz entries
  (id descending) split into known (path saved) and new; the list = the first (known + 1) / 2
  known (badge 0), each new one (its path appended to the names; badge = !(flags & 1)), the other
  known (badge 0); the names saved (none: both values deleted); DLLNew(3, path, index) per entry
  (the _Away strip); scroll = (n / rows) / 2 - cols / 2; g_ShlGlobals+0x2C4 = 1.
- click: RunClicks (VERIFIED 0x00565840..0x00565E0B), see `click`.
- take: 0x0056593F..0x00565A75: DLLNew(2, path, index) + dynamic_cast<ToySprite>, InitToy(1, NULL)
  (vslot 0x2DC), the banner event (+0x3650) copied to BannerAble::s_BEvent, SetGrabbing(cursor, 0),
  PlayFoleySound(0, -1), XCursor::JumpCutToCursor, PushTransitionToNeutral(GetGrabCurs),
  Oberon::MoveAlpoToHost(toy, closet, -1), Oberon::MoveAlpoToHere(toy, -1), g_ShlGlobals+0x49C =
  10, the cell's countdown 14, the entry's badge 0, SetDirty(true).
- draw_ops: Draw (VERIFIED 0x005669E0..0x00566DC3): no SizeA frame (the shelf is the background
  bitmap); per cell i with entry e = scroll * rows + i in range, its strip and countdown 0: frame
  AwayA + i % rows, its bounds centred on the cell (XTRect_Centre 0x004A7ED0, C division), the
  bottom moved to cell.bottom - inset[i % rows], DrawFilmstripImage(.., where, clip = +0x3CE8)
  when `where` overlaps Draw's clip; the badges (NewsA + i % rows, interior columns only: rows <= i <
  40 - rows; their TOP moved to cell.bottom - inset); ButtA / ButtB + their offset at their rects,
  clipped to themselves.
- get_drop_test / move_alpo_inside / nuke: see each.

rand() draws: none of the closet's own.  Taking an item: the toy's ctor and InitToyExtraCode(first =
true) draws (its tools/toybeh module) and PlayFoleySound(0, -1) (toybeh/_foley.py: one draw when its
flavor's group has kind 0).  Deleting one dropped on the shelf: PlayFoleySound(1, -1) here (by the
cursor), then its RunClicksDropped's (toybeh/_grab.py).

PORT: the registry's NameInfo is a list of path strings (not 0x104-byte records); a LoadInfo's
path (+0x202) is "\\Resource\\Toyz\\<name>.toy" / "\\Resource\\Clothes\\<name>.clo"; the toys taken
out get AlpoSprite::RunClicks and the grab defaults they lack (make_grabbable: toybeh/_grab.py
GrabToy's); a toy's session id (+0x3698) is t['sid'] (0 when never set)."""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import banner as BN  # noqa: E402
import scene as S  # noqa: E402
from scenebeh._engine import cdiv, get_draw_point, alpo_run_always  # noqa: E402

KINDS = {
    'Toy_Closet': {'name': 'Toy Closet', 'clothing': False, 'inset': (7, 8, 10, 10, 10)},
    'Clothes_Closet': {'name': 'Clothes Closet', 'clothing': True, 'inset': (10, 10, 10, 11, 12)},
}
COLS, ROWS = 8, 5                     # ctor +0x3CF8 / +0x3CFC
TAKEN = 14                            # the cell's countdown after a take (0x00565A54)
SID_START = 1000                      # the DLL's InitTClo(GetNewSessionID(1000), ..)
BUTTS = ('ButtA', 'ButtB')            # Sprite_TClo_ButtonNames 0x0063096C


def is_clothing_spec(e):
    """LoadInfo::IsClothingSpec 0x00545760: the short id >= 15000."""
    return e['id'] >= 15000


def load_info_path(e):
    """LoadInfo+0x202, the DLL's path (PORT: relative)."""
    folder = e['module'].split('/')[0]
    return '\\Resource\\%s\\%s.%s' % (folder, e['name'], 'clo' if folder == 'Clothes' else 'toy')


def overlaps(w, c):
    """Draw's test before each DrawFilmstripImage: w.l < c.r, w.t < c.b, c.l < w.r, c.t < w.b."""
    return w[0] < c[2] and w[1] < c[3] and c[0] < w[2] and c[1] < w[3]


def in_rect(pt, r):
    return pt is not None and r[0] <= pt[0] < r[2] and r[1] <= pt[1] < r[3]


GRAB_METHODS = ('click', 'run_update_grabbed', 'run_clicks_clicked', 'run_clicks_grabbed',
                'run_clicks_dropped')
_GRAB_CLASSES = {}


def make_grabbable(run, t):
    """PORT: the item taken out gets AlpoSprite::RunClicks and the AlpoSprite / ToySprite defaults
    it needs while the cursor holds it (toybeh/_grab.py GrabToy): a toy without a ported class
    through caseshelf.grabbable; a ported class lacking them gets GrabToy's for the ones it lacks
    (its own overrides stay)."""
    import caseshelf as CS
    from toybeh._grab import GrabToy
    from toybeh._toy import Toy
    b = run.beh[t['id']]
    cls = type(b)
    if cls is Toy:
        CS.grabbable(run, t)
        return
    if isinstance(b, GrabToy):
        return
    if cls not in _GRAB_CLASSES:
        extra = {k: GrabToy.__dict__[k] for k in GRAB_METHODS if not hasattr(cls, k)}
        _GRAB_CLASSES[cls] = type(cls.__name__, (cls,), extra) if extra else cls
    b.__class__ = _GRAB_CLASSES[cls]


class Closet:
    """Sprite_TClo / Sprite_CClo for the scene's 'closet' sprite `s` (see the module docstring)."""

    def __init__(self, run, s, scene):
        k = KINDS[scene]
        self.run = run
        self.s = s
        self.kind = k
        self.name = k['name']
        self.clothing = k['clothing']
        self.inset = k['inset']
        self.strip = s['strip']
        self.cols, self.rows = COLS, ROWS
        self.entries = []                 # +0x3CAC
        self.badges = []                  # +0x3CB8
        self.aways = []                   # +0x3CC4
        self.reload = True                # +0x3CD0
        self.scroll = 0                   # +0x3CD4
        self.area = [0, 0, 0, 0]          # +0x3CD8
        self.dirty_rect = [0, 0, 0, 0]    # +0x3CE8
        self.cw = self.ch = 0             # +0x3D00 / +0x3D04
        self.cells = [[0, 0, 0, 0] for _ in range(COLS * ROWS)]    # +0x3D08
        self.countdown = [0] * (COLS * ROWS)                        # +0x3D14
        self.put_back = []                # +0x3D20
        self.buttons = [[0, 0, 0, 0], [0, 0, 0, 0]]               # +0x3C68 / +0x3C78
        self.bstate = [0, 0]              # +0x3C88
        self.press = [0, 0]               # +0x3C90
        self.out = [0, 0]                 # +0x3C98
        self.tick = 0                     # +0x3C9C
        self.init_closet()

    # -- Init ---------------------------------------------------------------------------------
    def init_closet(self):
        """InitTClo / InitCClo (the scene sprite carries the strip, z, stacked, adj; see the
        module docstring)."""
        s = self.s
        ob = getattr(self.run, 'session', None)
        self.sid = s.get('sid', SID_START)                        # GetNewSessionID(1000): SceneRun._prep
        s['sid'] = self.sid                                       # +0x3698
        v = s['vars']
        v['clipable'] = False             # ctor: +0x3665, +0x3667, +0x3668, +0x3669, +0x366A = 0
        v['f3667'] = False
        v['physical'] = False
        v['saveable'] = False
        v['hosted'] = []                  # InitHost(0, false, 0)
        v['eopen'] = 0
        v['moved'] = True                 # SetDrawRect's +0x3BD0
        s['case_draw'] = self.draw_ops   # Draw 0x005669E0 (the 'clipframe' ops: tools/scene.py, xstage.py)
        s['drop_test'] = self.get_drop_test
        s['move_inside'] = self.move_alpo_inside
        self.run.closet = self
        if ob is not None:
            # InitHost(0, false, 0) 0x0053CC90: name "<LoadInfo name> <sid>", then InitFillOnce
            # (vslot 0x18, Host's 0x0053CDE0: "Host Toy Closet 1000's OnceOnly" = the run mode;
            # Host::RealFillOnce 0x00520580 is empty)
            import caseshelf as CS
            CS.init_fill_once(ob.reg, ob.shl, '%s %d' % (self.name, self.sid), lambda m, r: None)
        self.fix_rects(False)

    def fix_rects(self, force):
        """FixRects (VERIFIED 0x00565E30): when moved (vslot 0x23C) or forced: SetMoved(0) (vslot
        0x240); (dx, dy) = the draw rect's tl - the current frame's bounds' tl; the shelf = ToysA's
        bounds + (dx, dy), its dirty rect the same with bottom + 20; cw = w / (cols - 1) + 1, ch = h
        / rows + 1; cell i: col i / rows, row i % rows, l = cw * col - cw / 2 - 2 + shelf.l, r = (col
        + 1) * cw - cw / 2 - 2 + shelf.l, t = ch * row + shelf.t, b = (row + 1) * ch + shelf.t;
        ButtA / ButtB = their bounds + (dx, dy)."""
        v = self.s['vars']
        if not (v.get('moved') or force):
            return
        v['moved'] = False
        st = self.strip
        b = st.bounds(self.s['frame'])
        dx, dy = self.s['rect'][0] - b[0], self.s['rect'][1] - b[1]
        a = st.bounds(st.comment_index('ToysA'))
        self.area = [a[0] + dx, a[1] + dy, a[2] + dx, a[3] + dy]
        self.dirty_rect = self.area[:3] + [self.area[3] + 20]
        self.cw = cdiv(self.area[2] - self.area[0], self.cols - 1) + 1
        self.ch = cdiv(self.area[3] - self.area[1], self.rows) + 1
        cw, ch = self.cw, self.ch
        for i in range(len(self.cells)):
            col, row = cdiv(i, self.rows), i % self.rows
            self.cells[i] = [cw * col - cdiv(cw, 2) - 2 + self.area[0], row * ch + self.area[1],
                             (col + 1) * cw - cdiv(cw, 2) - 2 + self.area[0], (row + 1) * ch + self.area[1]]
        for i, n in enumerate(BUTTS):
            r = st.bounds(st.comment_index(n))
            self.buttons[i] = [r[0] + dx, r[1] + dy, r[2] + dx, r[3] + dy]

    # -- services -------------------------------------------------------------------------------
    def shl(self):
        """g_ShlGlobals (the workbench without a session or case: a stand-in)."""
        shl = getattr(self.run, 'shl', None)
        if shl is None:
            if not hasattr(self, '_shl'):
                self._shl = type('Shl', (), {})()
            shl = self._shl
        return shl

    def reg(self):
        ob = getattr(self.run, 'session', None)
        if ob is not None:
            return ob.reg
        if not hasattr(self.run, 'registry'):
            import shell as SH
            self.run.registry = SH.Registry()
        return self.run.registry

    def downloads(self):
        ob = getattr(self.run, 'session', None)
        if ob is not None:
            return ob.downloads
        import shell as SH
        return SH.Downloads(self.run.st.get('product', 2))

    def set_dirty(self):
        """SetDirty(true) (vslot 0x4C, AlpoSprite::SetDirty 0x00521E90: the parent is an Area)."""
        from xstage import set_dirty
        set_dirty(self.s)

    def set_dirty_rect(self, r):
        """SetDirty(rect, true) (vslot 0x48, AlpoSprite::SetDirty 0x00520890)."""
        from xstage import set_dirty_rect
        set_dirty_rect(self.s, r)

    def play_sound(self, idx):
        """PlaySoundIndex (vslot 0x2A8) (idx, 0, 100, 0, 0): Sounds_Case.txt; no rand()."""
        self.run.sound(self.s, idx, 0, 100, 0, 0)

    # -- RunAlways ------------------------------------------------------------------------------
    def run_always(self, run, s):
        """RunAlways 0x00565730 (VERIFIED)."""
        alpo_run_always(s)                               # AlpoSprite::RunAlways 0x00521680
        if self.reload:
            self.reload = False
            self.countdown = [0] * len(self.countdown)
            self.entries, self.badges, self.aways = [], [], []
            self.load_data(run)
            self.set_dirty()
        for i in range(len(self.countdown)):
            if self.countdown[i] == 1:
                self.play_sound(1)
                self.set_dirty()
            self.countdown[i] = max(self.countdown[i] - 1, 0)

    def load_data(self, run):
        """LoadToyzData 0x005662E0 / LoadClotData 0x005609B0 (see the module docstring)."""
        run.event(self.s, 'cursor', 'JumpCutToCursor', -99)
        import cursorsprite as CU
        CU.xcursor(run).jump_cut_to_cursor(CU.WAIT, False)        # the hourglass, until cursor_reload
        reg = self.reg()
        key_n, key_names = "%s's ListSize" % self.name, "%s's NameInfo" % self.name
        n = reg.get(key_n, 0)
        names = list(reg.get(key_names, []))[:n] if n > 0 else []
        known, new = [], []
        for e in self.downloads().toyz:
            if e['flags'] & 2 and is_clothing_spec(e) == self.clothing:
                (known if load_info_path(e) in names else new).append(e)
        half = cdiv(len(known) + 1, 2)
        for e in known[:half]:
            self.entries.append(e)
            self.badges.append(0)
        for e in new:
            names.append(load_info_path(e))
            self.entries.append(e)
            self.badges.append(int(not e['flags'] & 1))
        for e in known[half:]:
            self.entries.append(e)
            self.badges.append(0)
        if names:
            reg.set(key_n, len(names))
            reg.set(key_names, names)
        else:
            reg.delete(key_n)
            reg.delete(key_names)
        for e in self.entries:
            self.aways.append(away_strip(run, e))                # DLLNew(3, path, index)
        self.scroll = cdiv(cdiv(len(self.entries), self.rows), 2) - cdiv(self.cols, 2)
        self.shl().f2C4 = 1

    # -- RunUpdate ------------------------------------------------------------------------------
    def update(self, run, s):
        """RunUpdate 0x00565E10: AlpoSprite::RunUpdate (no children, not grabbed, not physical:
        nothing), FixRects(0)."""
        self.fix_rects(False)

    # -- RunClicks ------------------------------------------------------------------------------
    def click(self, run, s):
        """RunClicks 0x00565840 (VERIFIED).  AlpoSprite::RunClicks first (no children; +0x3C50 =
        +0x3C40; +0x3667 clear: nothing else).  s_UserGrab set, or s_UserStop set to another sprite
        -> every held button lets go (0x00565DB4) and return.  A press (+0x2DA and not +0x2DB) in
        the shelf rect: the first cell holding the cursor whose countdown is 0 and whose entry is in
        range is taken (take).  Then on a press: a button under the cursor -> +0x49C = 10, state +1,
        offset +1, the tick 0, SetDirty(rect); a held one elsewhere lets go.  On a release (not
        +0x2DA, +0x2DB): a held button -> 2 when the cursor is on it, else 0, and pops up.  A held
        button follows the cursor on and off it (+0x3C98).  Held ButtA / ButtB: every 4th tick (from
        the press) scroll -1 (>= 2 - cols) / +1 (<= n / rows - 1); a change plays sound 0 and dirties
        the shelf; the countdowns are cleared either way.  A state 2 goes back to 0."""
        from toybeh._grab import user_grab
        import petcase as PC
        v = s['vars']
        v['f3C50'] = v.get('s3C40')
        stop = PC.user_stop_sprite(run)
        if user_grab(run) is not None or (stop is not None and stop is not s):
            for b in range(2):
                if self.bstate[b] == 1:
                    self.bstate[b] = 0
                    if self.out[b]:
                        self.out[b] = 0
                    else:
                        self.press[b] -= 1
                    self.set_dirty_rect(self.buttons[b])
            return
        c = run.cursor
        down, prev = bool(run.button), bool(run.button_prev)
        if down and not prev:
            if in_rect(c, self.area):
                for i in range(len(self.cells)):
                    if not in_rect(c, self.cells[i]) or self.countdown[i] != 0:
                        continue
                    e = self.scroll * self.rows + i
                    if e < 0 or e >= len(self.entries):
                        continue
                    if self.take(run, i, e) is not None:
                        break
            for b in range(2):
                if in_rect(c, self.buttons[b]):
                    self.shl().f49C = 10
                    self.bstate[b] += 1
                    self.press[b] += 1
                    self.tick = 0
                    self.set_dirty_rect(self.buttons[b])
                elif self.bstate[b] == 1:
                    self.bstate[b] = 0
                    if self.out[b]:
                        self.out[b] = 0
                    else:
                        self.press[b] -= 1
                        self.set_dirty_rect(self.buttons[b])
        elif not down and prev:
            for b in range(2):
                if self.bstate[b] == 1:
                    self.bstate[b] = 2 if in_rect(c, self.buttons[b]) else 0
                    if self.out[b]:
                        self.out[b] = 0
                    else:
                        self.press[b] -= 1
                        self.set_dirty_rect(self.buttons[b])
        for b in range(2):
            if self.bstate[b] != 1:
                continue
            if in_rect(c, self.buttons[b]):
                if self.out[b]:
                    self.out[b] = 0
                    self.press[b] += 1
                    self.set_dirty_rect(self.buttons[b])
            elif not self.out[b]:
                self.out[b] = 1
                self.press[b] -= 1
                self.set_dirty_rect(self.buttons[b])
        for b, step in ((0, -1), (1, 1)):
            if self.bstate[b] == 1:
                if self.tick % 4 == 0:
                    old = self.scroll
                    self.scroll += step
                    if step < 0 and self.scroll < 2 - self.cols:
                        self.scroll = 2 - self.cols
                    hi = cdiv(len(self.entries), self.rows) - 1
                    if step > 0 and self.scroll > hi:
                        self.scroll = hi
                    if old != self.scroll:
                        self.play_sound(0)
                        self.set_dirty_rect(self.dirty_rect)
                    self.countdown = [0] * len(self.countdown)
                self.tick += 1
            if self.bstate[b] == 2:
                self.bstate[b] = 0

    def take(self, run, i, e):
        """0x0056593F..0x00565A75 (see the module docstring) -> the toy."""
        from toybeh._grab import set_grabbing, grab_cursor, CURSOR
        ent = self.entries[e]
        t = run.dll_new(ent['name'], ent.get('extra') or 0)      # DLLNew(2, path, index)
        run.init_toy(t, True)                                     # vslot 0x2DC InitToy(1, NULL)
        make_grabbable(run, t)                                    # PORT (see make_grabbable)
        b = run.beh[t['id']]
        BN.toy_event(run, t)                                      # its first BEvent -> s_BEvent
        set_grabbing(run, t, CURSOR, None)                        # vslot 0x224 (cursor, 0)
        b.foley(run, t, 0, -1)                                    # vslot 0x2AC
        grab_cursor(run, b, t)                                    # XCursor (GetGrabCurs vslot 0x180)
        self.move_alpo_to_host(run, t)                            # Oberon::MoveAlpoToHost(t, closet, -1)
        self.move_alpo_to_here(run, t)                            # Oberon::MoveAlpoToHere(t, -1)
        self.shl().f49C = 10
        self.countdown[i] = TAKEN
        self.badges[e] = 0
        self.set_dirty()
        run.event(self.s, 'closetTake', ent['name'])
        return t

    def move_alpo_to_host(self, run, t):
        """Oberon::MoveAlpoToHost(t, the closet's Host, -1) 0x0054A610: Host::RemAlpo from the Crib
        (RemInHostExtraCode(NULL, NULL): grabbed by the cursor -> Reset, PushGroup GrabbedA),
        Host::AddAlpo into the closet (AddInHostExtraCode(EOpen 0): UpdateFilmstripAndRect)."""
        if any(q is t for q in run.crib):
            run.crib[:] = [q for q in run.crib if q is not t]
            run._rem_in_host(t)
        self.s['vars']['hosted'].append(t)
        t['vars']['add_host'] = 'closet'              # the host AddInHostExtraCode is passed
        run.beh[t['id']].add_in_host_extra(run, t, 0)
        t['vars'].pop('add_host', None)
        run.renumber()

    def move_alpo_to_here(self, run, t):
        """Oberon::MoveAlpoToHere(t, -1) 0x0054A5D0: Host::RemAlpo from the closet
        (RemInHostExtraCode: Reset, PushGroup GrabbedA), appended to the current area
        (AddInHostExtraCode(EOpen 3): nothing)."""
        h = self.s['vars']['hosted']
        h[:] = [q for q in h if q is not t]
        t['vars']['rem_host'] = 'closet'              # the host RemInHostExtraCode is passed
        run.beh[t['id']].rem_in_host_extra(run, t, None, None)
        t['vars'].pop('rem_host', None)
        run.area.append(t)
        run._add_in_host(t)
        run.renumber()

    # -- drops ----------------------------------------------------------------------------------
    def get_drop_test(self, run, t):
        """GetDropTest 0x00566080: t's draw point (vslot 0x34) or the cursor in the shelf rect,
        else 0; (GetCaseable (0x144) or !GetSaveable (0x178)) and !GetContainsPet (0x214) -> 2;
        else the closet's parent an Area -> 1, else 0."""
        import caseshelf as CS
        x, y = get_draw_point(t)
        if not in_rect((x, y), self.area) and not in_rect(run.cursor, self.area):
            return 0
        v = t['vars']
        if (v.get('caseable', True) or not v.get('saveable', True)) and not CS.contains_pet(t):
            return 2
        return 1 if run.in_area(self.s) else 0

    def move_alpo_inside(self, run, t, by):
        """MoveAlpoInside(t, by) 0x00566180 / the Clothes Closet's 0x00560850: not GetIsToyz (vslot 0x20) /
        not GetIsClot (vslot 0x24): any other toy let go there just stays -> false; t's
        session id +0x3698 appended to +0x3D20 when not there; SetShouldIBeDeleted(1) (vslot 0x6C);
        `by` -> PlayFoleySound(1, -1); true.  The shelf entry stays: the item is destroyed."""
        import spritesearch as SS
        if not (SS.is_clot if self.clothing else SS.is_toy)(t):
            return False
        sid = t.get('sid', 0)
        if sid not in self.put_back:
            self.put_back.append(sid)
        b = run.beh[t['id']]
        b.set_should_i_be_deleted(run, t)
        if by is not None:
            b.foley(run, t, 1, -1)
        return True

    def nuke(self, run):
        """NukeToyz 0x00566890 / NukeClot 0x00560F60 (WM_COMMAND 20045 / 20046, g_TClo / g_CClo):
        GetHostList(g_CurrentArea, ToyzMatch, 8) (into the hosts whose EOpen is 3); each with
        adj 4 == -1 (vslot 0x18C) and not GetContainsPet -> the closet's MoveAlpoInside(t, NULL).
        NukeClot: ClotMatch, and each of them without those two tests (0x00561027)."""
        import caseshelf as CS
        import spritesearch as SS
        lst = []
        SS.get_host_list(SS.area_host(run), lst, SS.ClotMatch() if self.clothing else SS.ToyzMatch(), SS.F_AREAS, run)
        for t in lst:
            if self.clothing or SS.get_adj(t, 4) == -1 and not CS.contains_pet(t):
                self.move_alpo_inside(run, t, None)

    # -- Draw -----------------------------------------------------------------------------------
    def draw_ops(self):
        """Draw 0x005669E0 (see the module docstring): [('clipframe', strip, frame, where, clip)]."""
        ops = []
        rows = self.rows
        n = len(self.entries)
        for i in range(len(self.cells)):
            e = self.scroll * rows + i
            if e < 0 or e >= n or self.aways[e] is None or self.countdown[i] != 0:
                continue
            st = self.aways[e]
            f = st.comment_index('AwayA') + i % rows
            b = list(st.bounds(f))
            c = self.cells[i]
            dx = cdiv(c[0] + c[2], 2) - cdiv(b[0] + b[2], 2)
            dy = cdiv(c[1] + c[3], 2) - cdiv(b[1] + b[3], 2)
            b = [b[0] + dx, b[1] + dy, b[2] + dx, b[3] + dy]
            d = c[3] - self.inset[i % rows] - b[3]
            b[1] += d
            b[3] += d
            ops.append(('clipframe', st, f, b, list(self.dirty_rect)))
        st = self.strip
        news = st.comment_index('NewsA')
        for i in range(len(self.cells)):
            if not rows <= i < len(self.cells) - rows:
                continue
            e = self.scroll * rows + i
            if e < 0 or e >= n or not self.badges[e]:
                continue
            f = news + i % rows
            b = list(st.bounds(f))
            c = self.cells[i]
            dx = cdiv(c[0] + c[2], 2) - cdiv(b[0] + b[2], 2)
            dy = cdiv(c[1] + c[3], 2) - cdiv(b[1] + b[3], 2)
            b = [b[0] + dx, b[1] + dy, b[2] + dx, b[3] + dy]
            d = c[3] - self.inset[i % rows] - b[1]
            b[1] += d
            b[3] += d
            ops.append(('clipframe', st, f, b, list(self.dirty_rect)))
        for i, name in enumerate(BUTTS):
            r = self.buttons[i]
            ops.append(('clipframe', st, st.comment_index(name) + self.press[i], list(r), list(r)))
        return ops


def away_strip(run, e):
    """XDownload::DLLNew(3, path, index) + dynamic_cast<Filmstrip>: the entry's <base>_Away.flm
    (None when the DLL has none); cached with the toy's strips as SceneRun.dll_new keeps them."""
    name = e['name']
    key = 'Toyz/' + name
    if key not in run.strips:
        d, base = S.toy_dir(name), S.toy_base(name).upper()
        main = os.path.exists(os.path.join(d, 'FLH', base + '.flh'))
        away = os.path.exists(os.path.join(d, 'FLH', base + '_AWAY.flh'))
        run.strips[key] = (S.Strip(d, base) if main else None, S.Strip(d, base + '_AWAY') if away else None)
    return run.strips[key][1]


def closet_of(ob, scene):
    """g_TClo / g_CClo: the closet sprite of the session's area (None when not built)."""
    a = ob.find(KINDS[scene]['name'])
    return getattr(a.run, 'closet', None) if a is not None and a.run is not None else None


def nuke(ob, scene):
    """WM_COMMAND 20045 (Toy Closet) / 20046 (Clothes Closet): g_TClo->NukeToyz() / g_CClo->
    NukeClot() on the current area (0x004744CE / 0x004744E3; the menu greys them outside the closet,
    PetzApp_OnInitMenuPopup 0x00473E70)."""
    c = closet_of(ob, scene)
    if c is not None:
        c.nuke(ob.run)
