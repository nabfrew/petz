#!/usr/bin/env python3
"""BannerSprite, the tips bar at the bottom of the screen (g_BannerSprite 0x00643420; mirror:
faithful/banner.js; docs/reverse-engineering/notes/banner.md).

One per session: Oberon::InitOberon 0x00549357 makes it (ctor 0x0052D220, InitBannerSprite
0x0052D430: the "Banner" LoadInfo, EType 4, the lists \\Art\\AutoBuild\\BCycle_Global.txt (static
s_BCycle 0x006433D0) and BEvent_Global.txt (its own +0x3650), AddAlpo: the Crib).  No draws.

  Area::RunUpdate 0x005272C0 (`area_run_update`), after the area's children: the option "Want Banner
    Help" (g_ShlGlobals+0x385, General Options' box 1021, on by default) set and the bar's host not
    this area -> MoveAlpoToHere, SetDirty; clear and the bar here -> to the Crib.  A TransitionArea's
    RunUpdate 0x0052A210 has no such part.
  RunAlways 0x0052D7F0: BannerAble::s_BEvent 0x0062CFC0 (what a pet, a toy, the cursor .. put there;
    only the last one stays) is taken once the tip shown has run 28 frames of its duration, when
    GetCanIShowThis; else the timer counts down (a new tip blinks: hidden, shown, shown, hidden) and
    at 0 the next tip of the cycle that may be shown and wins a 1-in-n draw is taken.  The cycle is
    shuffled (2n draws) each time its index is 0.
  RunUpdate 0x0052DB40: z 30000, the re-sort byte, the rect = the playpen's bottom 35 rows.
  Draw 0x0052E0B0: the rect in the border colour, under its top 3 rows the caption colour, the tip
    centred on that in the largest of the sizes 12..24 that fits.
  It is not grabable: a click does nothing (AlpoSprite::RunClicks).  No sounds.

s_BEvent is written by `global_event` (an index into BEVENT_GLOBAL) and `own_event` (the writer's own
list: a toy's, a pet's breed's or host's); neither tests the option.  PORT: a static in the original, a field
of the session's banner here; a run without a session has no bar and the writes go nowhere.

PORT: the colours are GetSysColor's of COLOR_ACTIVEBORDER / COLOR_ACTIVECAPTION / COLOR_CAPTIONTEXT:
the user's Windows; SYS_COLORS below are Windows 98's defaults.  GetNewFilmstrip 0x0052DF40 (a bitmap
tip, type 1) is not ported: no line of the game's data has that type.
"""
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
if HERE not in sys.path:
    sys.path.insert(0, HERE)
import scene as S  # noqa: E402
import textdraw as TD  # noqa: E402
from scenebeh._engine import alpo_run_always  # noqa: E402

RES = os.path.join(S.ROOT, 'res')
ID = 'banner'
SESSION_ID0 = 0x3E8                  # GetNewSessionID(0x3E8) at InitOberon
E_TYPE = 4
Z = 30000                            # +0x3B70
HEIGHT = 0x23
SIZE_MIN, SIZE_MAX = 0xC, 0x18
LEAST = 0x1C                         # the frames a tip is shown before an event replaces it
BLINKS = 4
NO_ITEM = 0x24                       # the text area's right margin in shell modes 0 and 1
# XDrawPort::GetSysColorIndex 0x00415470 (i = 0, 1, 8): _c_WindowsSysColorTable 0x00597898[i] = COLOR_ACTIVEBORDER,
# ACTIVECAPTION, CAPTIONTEXT -> sITable[the colour's top 4 bits each].  (White gives the cream 0xF6: the static
# colours are forced onto their keys and 0xF6 shares white's.)
SYS_COLORS = ((0xC0, 0xC0, 0xC0), (0, 0, 0x80), (0xFF, 0xFF, 0xFF))
BORDER, CAPTION, TEXT = 0x07, 0xF3, 0xF6
# the banner file of a toy DLL's other classes (InitToyResources; index = LoadInfo's); absent: none loaded
CLASS_BASE = {
    'Beef Treat Box': {1: 'TREA_B1'}, 'Bone Treat Box': {1: 'TREA_O1'}, 'Candy Hearts': {1: 'TREA_H1'},
    'Carnation Seeds': {1: 'SEED_C2'}, 'Carrot Seeds': {1: 'SEED_C1'}, 'Cheese': {1: 'CRUM_C1'},
    'Chicken Treat Box': {1: 'TREA_C1'}, 'Coal Bag': {1: 'COAL_X1'}, 'Cotton Candy Treat Box': {1: 'TREA_C2'},
    'Daisy Seeds': {1: 'SEED_D1'}, 'Fish Treat Box': {1: 'TREA_F1'}, 'Healthy Treat Box': {1: 'TREA_L1'},
    'Olive Treat Dish': {1: 'TREA_O2'}, 'Paint Can': {1: 'PBRU_X1'}, 'Popcorn Treat Box': {1: 'TREA_P1'},
    'Rose Seeds': {1: 'SEED_R1'}, 'Surprise': {1: 'PLID_W1', 2: 'BUBL_B1'}, 'Tulip Seeds': {1: 'SEED_T1'},
    'Violet Seeds': {1: 'SEED_V1'}, 'Xmas Light Box': {1: 'XMAS_L1'}, 'Xmas Ornament Box': {1: 'XMAS_B1'},
    'Yellow Cat Dancer': {1: 'PPOM_Y1'}}


# ------------------------------------------------------------------------------------ the data
def parse_line(line, prev):
    """AddBannerDataToBArray's sscanf("%[^\\t]\\t%[^\\t]\\t%d..", 14 ints) of one line into the one stack
    Banner all the lines share: what is not scanned stays `prev`'s (PORT: the first one's is 0)."""
    b = {'text': prev['text'], 'lib': prev['lib'], 'n': list(prev['n'])}
    m = re.match(r'[^\t]+', line)
    if m is None:
        return b
    b['text'] = m.group()
    rest = line[m.end():].lstrip(' \t\r\n\v\f')
    m = re.match(r'[^\t]+', rest)
    if m is None:
        return b
    b['lib'] = m.group()
    rest = rest[m.end():]
    for i in range(14):
        m = re.match(r'[ \t\r\n\v\f]*([+-]?[0-9]+)', rest)
        if m is None:
            break
        b['n'][i] = int(m.group(1))
        rest = rest[m.end():]
    return b


def parse_events(text):
    """BannerSprite::AddBannerDataToBArray 0x0052D5F0 on a file's text -> [{text, lib, n: 14 ints}].  A line is
    added when a newline follows it: a last line without one is lost.  [ORIG-BUG OB-230]
    n: 0 type (0 text, 1 bitmap), 1 retail, 2 product, 3 where, 11 one in, 12 duration."""
    out, prev = [], {'text': '', 'lib': '', 'n': [0] * 14}
    lines = re.split(r'[\r\n]+', text)
    for line in lines[:-1]:                      # (the last piece has no newline after it)
        if line:
            prev = parse_line(line, prev)
            out.append(prev)
    return out


_FILES = {}


def load_events(module, name):
    """The BEVENT / BCYCLE resource `name` of res/<module>."""
    key = (module, name)
    if key not in _FILES:
        with open(os.path.join(RES, module, 'TXT', name.upper() + '.txt'), 'rb') as f:
            _FILES[key] = parse_events(f.read().decode('latin-1'))
    return _FILES[key]


def toy_events(t):
    """A toy's own +0x3650 list (its class's InitToyResources; a clothing item's too)."""
    name, cls = t['toy'], t.get('cls', 0)
    base = CLASS_BASE.get(name, {}).get(cls) if cls else S.toy_base(name).upper()
    if base is None:
        return []
    return load_events(os.path.relpath(S.toy_dir(name), RES).replace('\\', '/'), 'BEvent_' + base)


def pet_module(b):
    """The breed module ('Catz/Calico') of a pet's DLL.  PORT: a harness pet's from its LNZ path."""
    return getattr(b, 'module', None) or b.pet.drawer.breed


def is_pure(b):
    """AncestryInfo +0x30 (PetzInfo+0x5BBA4): set by every ctor call but Mate's for a mixed litter.
    A live pet without a saved one is new: pure (tools/breeding.py new_ancestry)."""
    sv = getattr(getattr(b, 'petzinfo', None), 'saved', None)
    a = sv.get('ancestry') if sv else None
    return True if not a else bool(a['flags'] & 1)


def pet_events(b):
    """A pet's own +0x3650 list: a host character's (tools/hostchar.py `bevents`), else the breed DLL's InitPet
    (vslot 0x444): BEvent_cat_ca.txt, or a mixed pet's BEvent_cat_Mixed.txt."""
    own = getattr(b, 'bevents', None)
    if own is not None:
        return own
    m = pet_module(b)
    cat = m.startswith('Catz')
    if not is_pure(b):
        return load_events('Catz_4_Rez', 'BEvent_cat_Mixed') if cat else load_events('Dogz_4_Rez', 'BEvent_dog_Mixed')
    d = os.path.join(RES, m, 'TXT')
    name = next(f for f in sorted(os.listdir(d)) if f.startswith('BEVENT_'))
    return load_events(m, name[:-4])


# --------------------------------------------------------------------------------- the writers
def banner_of(o):
    """g_BannerSprite, from a run or the session; None for a run without a session."""
    return getattr(getattr(o, 'session', None) or o, 'banner', None)


def global_event(run, i):
    """s_BEvent = g_BannerSprite's BEvent_Global line i (+0x3650 + i * 0x240)."""
    g = banner_of(run)
    if g is not None:
        g.s_bevent = g.events[i]


def own_event(run, events, i=0):
    """s_BEvent = line i of a sprite's own list."""
    g = banner_of(run)
    if g is not None:
        g.s_bevent = events[i]


def toy_event(run, t, i=0):
    """own_event of a toy's list, when it has one (ToySprite::RunClicksGrabbed's count test)."""
    if banner_of(run) is not None:
        ev = toy_events(t)
        if ev:
            own_event(run, ev, i)


# ---------------------------------------------------------------------------------- the sprite
NOTHING = {'text': '', 'lib': '', 'n': [-1] * 11 + [0, 0, 0]}       # the ctor's Banner


class Banner:
    """g_BannerSprite.  `owner`: the session (tools/oberon.py Oberon)."""

    def __init__(self, owner, sid):
        self.owner = owner
        self.run = None                              # the run whose area holds it (None: the Crib)
        s = self.s = {'id': ID, 'strip': None, 'away': None, 'frame': -1, 'rect': [0, 0, 0, 0],
                      'z': 0, 'flag': False, 'draw': None, 'zfix': None, 'zmode': None,
                      'stacked': False, 'armed': True, 'vars': {}, 'player': None}
        s['case_draw'] = self.draw_ops
        self.cur = NOTHING                           # +0x3C68
        self.s_bevent = NOTHING                      # BannerAble::s_BEvent
        self.index = 0                               # +0x3EAC the cycle's index
        self.timer = 0                               # +0x3EB0
        self.blink = 0                               # +0x3EB4
        self.size = SIZE_MAX                         # +0x3EB8
        v = s['vars']
        v['adj'] = [-1] * 21 + [50, 0] + [-1] * 14    # the AlpoSprite ctor's (sceneanim.init_alpo)
        v['adj'][0] = E_TYPE                         # InitAlpoSprite(LoadInfo(id, "Banner"), 4)
        v['name'] = 'Banner'
        v['sid'] = sid
        self.cycle = list(load_events('Petz_4_Rez', 'BCycle_Global'))
        self.events = load_events('Petz_4_Rez', 'BEvent_Global')
        owner.crib.append(s)                         # Oberon::AddAlpo: the Crib

    # -- where it is ---------------------------------------------------------------------------
    def in_area(self, run):
        return self.run is run

    def _leave(self, stage):
        """Host::RemAlpo from the area it is in; Area::RemAlpoExtraCode's FixStage only for the current area."""
        r = self.run
        if r is None:
            self.owner.crib[:] = [q for q in self.owner.crib if q is not self.s]
            return
        if stage and r.xstage is not None:
            r.xstage.fix_stage(self.s)
        r.area_remove(self.s)
        r.beh.pop(ID, None)
        r.props.pop(ID, None)
        self.run = None

    def area_run_update(self, run):
        """Area::RunUpdate 0x005272C0's part (`run` is g_CurrentArea)."""
        on = self.owner.shl.f385
        if on and self.run is not run:
            self._leave(False)
            self.s['vars']['s3B78'] = len(run.area)
            run.area.append(self.s)                  # Oberon::MoveAlpoToHere(this, -1)
            run.beh[ID] = self
            run.props[ID] = self.s
            self.run = run
            run.number_sprites()
            self.set_dirty()
        elif not on and self.run is run:
            self._leave(True)                        # MoveAlpoToHost(this, GetArea("Crib"), -1)
            self.owner.crib.append(self.s)
            run.number_sprites()

    def set_dirty(self):
        self.s['xs_dirty'] = self.s['xs_whole'] = True

    # -- the tick ------------------------------------------------------------------------------
    def can_show(self, b):
        """GetCanIShowThis 0x0052DC80."""
        shl, n = self.owner.shl, b['n']
        if n[0] == -1 or n[1] == -1:
            return False
        if n[1] == 1 and not shl.f30 or n[1] == 2 and shl.f30:
            return False
        if n[2] == -1 or n[2] == 1 and not shl.f278 or n[2] == 2 and shl.f278 == 1:
            return False
        if n[3] == -1:                               # the Glasses' line, a tab short [ORIG-BUG OB-231]
            return False
        want = {1: 2, 2: 0, 3: 1}.get(n[3])          # a playscene, the Adoption Center, the Toy Closet
        return want is None or shl.f274 == want

    def take(self, b):
        self.cur = b
        self.timer = b['n'][12]
        self.blink = 0
        if b['n'][0] == 0:
            self.new_point_size()
        elif b['n'][0] == 1:
            raise NotImplementedError('BannerSprite::GetNewFilmstrip: no bitmap tip in the data')
        self.set_dirty()

    def run_always(self, run, s):
        """BannerSprite::RunAlways 0x0052D7F0."""
        alpo_run_always(s)
        if self.timer < max(1, self.cur['n'][12] - LEAST) and self.can_show(self.s_bevent):
            self.take(self.s_bevent)
            self.s_bevent = dict(self.s_bevent, n=[-1] + self.s_bevent['n'][1:])
        if self.timer != 0:
            self.timer = max(0, self.timer - 1)
            if self.blink < BLINKS:
                self.blink += 1
                self.set_dirty()
            return
        c, i, looking = self.cycle, 0, True
        n = len(c)
        while looking:
            if self.index == 0:
                for _ in range(n):
                    a = (run.rand() >> 2) % n
                    b = (run.rand() >> 2) % n
                    c[a], c[b] = c[b], c[a]
            self.index = (self.index + 1) % n
            t = c[self.index]
            if self.can_show(t) and (run.rand() >> 2) % t['n'][11] == 0:
                self.take(t)
                looking = False
            if i > 4 * n:                            # "We've been looking for a banner waaaaay to long!"
                self.take(c[0])
                looking = False
            i += 1

    def update(self, run, s):
        """BannerSprite::RunUpdate 0x0052DB40."""
        s['z'] = Z
        s['flag'] = True
        l, _t, r, b = self.owner.shl.r2AC
        rect = [l, b - HEIGHT, r, b]
        if rect != s['rect']:
            s['vars']['moved'] = True                # SetDrawRect (AlpoSprite's; not clipable)
            s['vars']['s3BB4'] = [0, 0, 0, 0]
            s['rect'] = rect
            self.new_point_size()
            self.set_dirty()

    def new_point_size(self):
        """GetNewPointSize 0x0052DD60: +0x3EB8, from the last tip's on."""
        if self.cur['n'][0] != 0:
            return
        text = self.cur['text']

        def measure():
            return TD.text_extent(text, TD.get_hfont(0, -self.size))
        cx, cy = measure()
        l, t, r, b = self.s['rect']
        w, h = r - 4 - (l + 4), b - 4 - (t + 3 + 4)
        if self.owner.shl.f274 in (0, 1):
            w -= NO_ITEM
        shrunk = False
        if cx > w or cy > h:
            while True:
                self.size -= 1
                if self.size < SIZE_MIN:
                    self.size += 1
                    break
                cx, cy = measure()
                if cx < w and cy < h:
                    break
            shrunk = True
        if cx < w and cy < h and not shrunk:
            while True:
                self.size += 1
                if self.size > SIZE_MAX:
                    break
                cx, cy = measure()
                if cx > w or cy > h:
                    break
            self.size -= 1

    # -- Draw ----------------------------------------------------------------------------------
    def draw_ops(self):
        """BannerSprite::Draw 0x0052E0B0: the whole bar whatever the clip."""
        r = self.s['rect']
        if r[2] <= r[0] or r[3] <= r[1]:
            return []
        out = [('fill', list(r), BORDER)]
        if self.cur['n'][0] == 0:
            area = [r[0], r[1] + 3, r[2], r[3]]
            out.append(('fill', area, CAPTION))
            if self.blink >= BLINKS or ((self.blink + 1) >> 1) % 2:
                text = self.cur['text']
                at = TD.centre_on(TD.get_text_rect(text, 0, -self.size), area)
                out.append(('text', TD.x_draw_text(text, at, TEXT, CAPTION, 0, -self.size, 0)))
        return out


def init_oberon(ob):
    """InitOberon 0x00549357."""
    ob.banner = Banner(ob, ob.new_session_id(SESSION_ID0))


def self_test():
    import palette
    it = palette.build_itable(palette.game_palette('8bpp'))
    assert [it[(r >> 4) | (g & 0xF0) | ((b & 0xF0) << 4)] for r, g, b in SYS_COLORS] == [BORDER, CAPTION, TEXT]
    assert len(load_events('Petz_4_Rez', 'BCycle_Global')) == 24
    assert len(load_events('Toyz/Brown_Message_Bottle', 'BEvent_Bttl_B1')) == 5         # OB-230: 6 lines
    assert len(load_events('Toyz/Candy_Hearts', 'BEvent_Trea_H1')) == 86
    assert [e['text'] for e in parse_events('a\tX\t0\t1\r\n\r\nb\tY\t2\nc\tZ\t1')] == ['a', 'b']
    assert parse_events('a\tX\t0\t1\nb\tY\t2\n')[1]['n'][:3] == [2, 1, 0]
    count = 0
    for top in ('Toyz', 'Clothes'):
        for d in sorted(os.listdir(os.path.join(RES, top))):
            for f in os.listdir(os.path.join(RES, top, d, 'TXT')):
                if f.startswith('BEVENT'):
                    ev = load_events(top + '/' + d, f[:-4])
                    count += 1
                    assert ev, (d, f)
                    for e in ev:
                        assert e['n'][0] == 0 and e['n'][11] != 0 or e['n'][3] == -1, (d, f, e)
    for name, m in CLASS_BASE.items():
        for i in m:
            assert toy_events({'toy': name, 'cls': i})
    print('banner self-test OK (%d toy and clothes lists)' % count)


if __name__ == '__main__':
    self_test()
