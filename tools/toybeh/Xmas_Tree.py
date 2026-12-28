"""Xmas Tree (Toyz/Xmas Tree.toy, Sprite_Xmas_T1): the lights and ornaments hang on it.  Mirror:
faithful/toybeh/Xmas_Tree.js.  The lights and ornaments: tools/toybeh/_sprite_xmas.py.

What hangs on it stays a sprite of the area; the tree keeps a list of 0x18-byte records (+0x3C70, count
+0x3C74): +0 1 = a light, +2 its session id, +4 its kind, +8 a light's speed, +0xC the sprite, +0x10 the
tree's draw point less its own.  +0x3C7C "away" and +0x3C7D "put away": both set on the case's shelf, where
the sprites are deleted and only the records stay.  +0x3C7E the name of the area it was last picked up in.

  dtor 0x10001280 (save)            Restore 0x100015A0 (0x2F0)       ClearDoubles 0x10001970 (0x2F4)
  ThrowOff 0x10002310 (0x2F8)       Add 0x10002040 (0x2FC)           Known 0x10001E20 (0x300)
  Remove 0x10001F50 (0x304)         Make 0x10001C10 (0x308)          Inside 0x10002240 (the tree's outline)
  InitToyExtraCode 0x100018A0       GetDropTest 0x100023E0           RunClicksGrabbed 0x10002620
  RunClicksDropped 0x100027B0       FixRects 0x100028C0              PutStuffInShelf 0x10002CB0
  PlayFoleySound 0x10002D40
It looks a sprite up by its session id in g_Oberon+0x4C (every sprite: ids are unique): the port keeps the
sprite.

Saved: the "Tree IDTotal Key" counter numbers the trees written at a shutdown ("Tree %d's
OrnamentListSizeKey" / TreeInfoKey (+0x3C7D and the name) / OrnamentInfoKey), "Tree IDCurrent Key" the trees
read back at the next start: by their order alone.  A tree with nothing on it writes nothing and takes
no number, so with two trees the bare one gets the other's ornaments  [ORIG-BUG OB-176].
The items it makes again while the area's list is being read (LoadToyz) take the free session ids from 100
on, also the ones the toys further down the list were saved with: those get another id, and what
was kept under the old one is lost (a wall light's three keys: it falls down; a toy box's list)
[ORIG-BUG OB-177].

rand(): InitToyExtraCode 4 (first); Make: the item's own (its ctor, InitToy(1)), then percentChance(50) for a
light; RunClicksDropped 3 percentChance per item; foley 1 with something on it: rand() % 6, PickFrom2(-90, 90),
then AlpoSprite's."""
import math

from scenebeh._engine import cdiv, get_draw_point, set_draw_point
from toybeh import _foley as F
from toybeh import _grab as G
from toybeh._grab import GrabToy, cursor_in, get_grabbing
from toybeh._sprite_stol import set_zfix
from toybeh._sprite_xmas import LIGHT, ORNAMENT, chance, code_of, overlap, pick_from2, with_codes
from toybeh._toy_host import delete_child, registry
from toybeh.White_Pillow import init_adj

ADJ = [(2, 0x2C), (6, 3), (7, 0xC), (8, 0x64), (9, 5, 11), (10, 30, 5)]
BOXES = {1: 'Xmas Light Box', 0: 'Xmas Ornament Box'}
CUR, TOTAL = 'Tree IDCurrent Key', 'Tree IDTotal Key'
SIZE, INFO, LIST = "Tree %d's OrnamentListSizeKey", "Tree %d's TreeInfoKey", "Tree %d's OrnamentInfoKey"
SAVED = ('light', 'sid', 'kind', 'speed', 'dx', 'dy')


def area_name(run):
    """An Area's Host name +0x322 ("Family Room")."""
    return run.name.replace('_', ' ')


def area_run(run, name):
    """Oberon::GetArea(name) 0x0054B160: the area of that name, or None.  (An area being loaded is already in
    the table: AddArea 0x00529031 comes before LoadToyz.)"""
    if name == area_name(run) and name != 'Crib':
        return run
    ob = getattr(run, 'session', None)
    a = ob.find(name) if ob is not None else None
    return a.run if a is not None else None


class T(GrabToy):
    GRAB_CURS = 5

    def __init__(self, run, t):
        super().__init__(run, t)
        t['vars'].update({'hung': [], 's3C7C': False, 's3C7D': False, 's3C7E': '',
                          's3663': False})  # ctor 0x100011FF: never lands on ledges
        t['drop_test'] = lambda r, d: self.get_drop_test(r, t, d)

    def init_extra(self, run, t, first):
        """InitToyExtraCode 0x100018A0, then Restore (vslot 0x2F0)."""
        if first:
            init_adj(self, run, t, ADJ)
            self.set_adj(t, 0x1C, ((run.rand() >> 2) - 3) & 5)
            self.set_adj(t, 0x1A, 15 + (run.rand() >> 2) % 11)
        self.restore(run, t)

    # -- across a quit ---------------------------------------------------------------------
    def restore(self, run, t):
        """0x100015A0.  [ORIG-BUG OB-176]  PORT: without the counters the original reads its records under
        a number off the stack: none."""
        reg = registry(run)
        if reg is None:
            return
        cur, total = reg.get(CUR, None), reg.get(TOTAL, None)
        if cur is None or total is None:
            return
        if cur == total - 1:
            total = -1
        n = reg.get(SIZE % cur, None)
        if n is None:
            return
        v = t['vars']
        v['hung'] = [dict(x, q=None) for x in reg.get(LIST % cur, [])[:n]]
        v['s3C7D'], v['s3C7E'] = reg.get(INFO % cur, [False, ''])
        for i, x in enumerate(v['hung']):
            if v['s3C7D']:
                break
            self.make(run, t, x)
            q = x['q']
            q['player'].reset(True)
            q['player'].push_group('HangingA')
            self.put(run, t, x)
            q['flag'] = True
        reg.set(CUR, cur + 1)
        reg.set(TOTAL, total)

    def destroy(self, ob, run, t):
        """The dtor's own part 0x100012E1..0x100014C5: saveable (and the conditions of the other toys' dtors),
        shutting down and something on it -> the records, Current = 0, Total + 1.  Freed in play: what hangs
        on it is deleted too.  [ORIG-BUG OB-176]"""
        v, reg = t['vars'], ob.reg
        if ob.shl.f2C and ob.shl.f30 and v.get('saveable', True) and ob.shl.f2D and v['hung']:
            i = max(reg.get(TOTAL, -1), 0)
            reg.set(SIZE % i, len(v['hung']))
            reg.set(INFO % i, [bool(v['s3C7D']), v['s3C7E']])
            reg.set(LIST % i, [{k: x[k] for k in SAVED} for x in v['hung']])
            reg.set(CUR, 0)
            reg.set(TOTAL, i + 1)

    def freed(self, ob, run, t):
        """The dtor with g_ShlGlobals+0x2D clear."""
        self.free_own(run, t)

    def free_own(self, run, t):
        for x in t['vars']['hung']:
            if x['q'] is not None:
                self.delete(run, x['q'])

    @staticmethod
    def delete(run, q):
        delete_child(run, q)

    # -- the records -----------------------------------------------------------------------
    def make(self, run, t, x):
        """0x10001C10: DLLNew class 1 of the box's DLL, its kind (a light: its speed), InitToy(1, NULL), hung;
        a light: percentChance(50) -> its count 0, else -1; its new id; MoveAlpoToHost(the area of the name
        +0x3C7E, -1) if there is one; SetPhysical(0), adj 0x1C = 0, 8 = 100, 4 = 100."""
        to = area_run(run, t['vars']['s3C7E'])
        r = to if to is not None else run
        q = r.dll_new(BOXES[x['light']], 1)
        w = q['vars']
        w['s3C70'] = x['kind']
        if x['light']:
            w['s3C7C'] = x['speed']
        r.init_toy(q, True)
        w['s3C74'] = True
        if x['light']:
            w['s3C78'] = 0 if chance(run, 50) else -1
        x['sid'], x['q'] = q['sid'], q
        if to is not None:
            r.move_to_area(q)
            r.number_sprites()
        w['physical'] = False
        for a, n in ((0x1C, 0), (8, 100), (4, 100)):
            w['adj'][a] = n

    @staticmethod
    def bind(t, q):
        """The three things that keep a hung sprite off the floor and off the pets' minds."""
        q['vars']['physical'] = q['vars']['saveable'] = False
        for a, n in ((4, 100), (8, 100), (0x1C, 0)):
            q['vars']['adj'][a] = n

    def add(self, run, t, q):
        """0x10002040: known (0x10001E20: its place read again) or a new record."""
        (x0, y0), (x1, y1) = get_draw_point(t), get_draw_point(q)
        for x in t['vars']['hung']:
            if x['sid'] == q['sid']:
                x['dx'], x['dy'] = x0 - x1, y0 - y1
                self.bind(t, q)
                return
        self.bind(t, q)
        light = code_of(q) == LIGHT
        t['vars']['hung'].append({'light': int(light), 'sid': q['sid'], 'kind': q['vars']['s3C70'],
                                  'speed': q['vars']['s3C7C'] if light else 0, 'q': q, 'dx': x0 - x1, 'dy': y0 - y1})

    def remove(self, run, t, sid):
        """0x10001F50: SetPhysical(1), SetSaveable(0), adj 8 = 15, 4 = -1, 0x1C = 100, the record out."""
        L = t['vars']['hung']
        i = 0
        while i < len(L):                            # the record after a removed one is stepped over
            if L[i]['sid'] == sid:
                w = L[i]['q']['vars']
                w['physical'], w['saveable'] = True, False
                w['adj'][8], w['adj'][4], w['adj'][0x1C] = 0xF, -1, 100
                del L[i]
            i += 1

    def throw_off(self, run, t, q):
        """0x10002310: SetSpeed 50 above the middle of the tree's rect, 30 below it; SetAngle(PI / 2),
        DoDefaultPhysics(true)."""
        r = t['rect']
        v = q['vars']
        v['s3BD8'] = 50.0 if get_draw_point(q)[1] < cdiv(r[3] + r[1], 2) else 30.0
        v['s3BE0'] = math.pi * 0.5
        run.beh[q['id']].do_default_physics(run, q, True)

    def clear_doubles(self, run, t, x):
        """0x10001970: another light / ornament of the same sort at the very same draw point -> deleted."""
        p = get_draw_point(x['q'])
        for q in with_codes(run, (LIGHT, ORNAMENT)):
            if get_draw_point(q) == p and q['sid'] != x['sid'] and code_of(q) == code_of(x['q']):
                self.delete(run, q)

    def put(self, run, t, x):
        """SetDrawPoint(the tree's less the record's), +0x3B80 = the tree, +0x3B90 = 2."""
        X, Y = get_draw_point(t)
        set_draw_point(x['q'], X - x['dx'], Y - x['dy'])
        flag = x['q']['flag']
        set_zfix(x['q'], t, 2)
        x['q']['flag'] = flag

    @staticmethod
    def inside(t, p):
        """0x10002240: the tree's outline, three steps wide on each side."""
        l, top, r, b = t['rect']
        x, y = p
        b -= 0x14
        if y >= b:
            return False
        if l + 0x32 <= x < r - 0x32 and y >= top + 0x36:
            return True
        if (l + 0x1D <= x < l + 0x32 or r - 0x32 <= x < r - 0x1D) and y >= top + 0x73:
            return True
        return (l + 5 <= x < l + 0x1D or r - 0x1D <= x < r - 5) and y >= top + 0x96

    # -- clicks ----------------------------------------------------------------------------
    def get_drop_test(self, run, t, d):
        """GetDropTest 0x100023E0 (it does the hanging itself; vslot 0x20 of d: a toy).  Put away: 0.  The
        cursor over the tree: d no light or ornament -> thrown off, 0; else d over another hung one ->
        out of the list if it was in it, thrown off, 0; else Add, 1.  The cursor elsewhere: d known and
        its place in the list no more over the tree -> out of the list; 0."""
        v = t['vars']
        if v['s3C7D']:
            return 0
        hangs = code_of(d) in (LIGHT, ORNAMENT)
        if run.cursor is not None and self.inside(t, run.cursor):
            if not hangs:
                self.throw_off(run, t, d)            # (d a toy or the case; a pet let go is never asked)
                return 0
            hit = known = False
            for x in v['hung']:
                if overlap(x['q']['rect'], d['rect']):
                    if x['sid'] == d['sid']:
                        known = True
                    else:
                        hit = True
            if hit:
                if known:
                    self.remove(run, t, d['sid'])
                self.throw_off(run, t, d)
                return 0
            self.add(run, t, d)
            return 1
        if hangs:
            for x in list(v['hung']):
                if x['sid'] == d['sid'] and not self.inside(t, get_draw_point(x['q'])):
                    self.remove(run, t, x['sid'])
        return 0

    def run_clicks_grabbed(self, run, t, group):
        """RunClicksGrabbed 0x10002620: the area's name; out of the case's shelf: +0x3C7D cleared at the first
        tick, the items made again at the next one."""
        v = t['vars']
        v['s3C7E'] = area_name(run)
        if v['s3C7C']:
            if not v['s3C7D']:
                for x in v['hung']:
                    self.make(run, t, x)
                    self.clear_doubles(run, t, x)
                    self.put(run, t, x)
                    x['q']['flag'] = True
                v['s3C7C'] = False
            else:
                v['s3C7D'] = False
        super().run_clicks_grabbed(run, t, group)

    def run_clicks_dropped(self, run, t, dropped, resting):
        """RunClicksDropped 0x100027B0: what hangs swings: HangingA 0..3 times (75, 60, 50 percent), HungA,
        HangingA."""
        for x in t['vars']['hung']:
            p = x['q']['player']
            p.reset(True)
            for n in (75, 60, 50):
                if chance(run, n):
                    p.push_group('HangingA')
            p.push_group('HungA')
            p.push_group('HangingA')
        super().run_clicks_dropped(run, t, dropped, resting)

    def fix_rects(self, run, t, flag):
        """FixRects 0x100028C0: just out of the case (+0x3C7C, no more put away) -> the items made again;
        then, not put away: moved or `flag` -> every item put in its place (HungA if its script is over and the
        tree is not held); else each one the cursor is not over: outside the tree -> out of the list, not
        in its place -> put there."""
        v = t['vars']
        if v['s3C7C'] and not v['s3C7D']:
            for x in v['hung']:
                self.make(run, t, x)
                self.clear_doubles(run, t, x)
                x['q']['player'].push_group('HangingA')
                self.put(run, t, x)
                x['q']['flag'] = flag = True
            v['s3C7C'] = False
        if v['s3C7C'] or v['s3C7D']:
            return
        if v.get('moved') or flag:
            v['moved'] = False
            for x in v['hung']:
                if x['q'] is None:
                    continue
                self.put(run, t, x)
                t['flag'] = True
                if get_grabbing(t) is None and x['q']['player'].empty():
                    x['q']['player'].push_group('HungA')
            return
        i = 0
        while i < len(v['hung']):
            x = v['hung'][i]
            i += 1
            if x['q'] is None or cursor_in(run, x['q']['rect']):
                continue
            if not self.inside(t, get_draw_point(x['q'])):
                self.remove(run, t, x['sid'])
                continue
            X, Y = get_draw_point(t)
            if get_draw_point(x['q']) != (X - x['dx'], Y - x['dy']):
                self.put(run, t, x)
                t['flag'] = True

    def put_stuff_in_shelf(self, run, t, case):
        """PutStuffInShelf 0x10002CB0: the sprites deleted, the records kept; the area's name "null"."""
        v = t['vars']
        if v['s3C7C']:
            return
        for x in v['hung']:
            if x['q'] is not None:
                self.delete(run, x['q'])
                x['q'] = None
        v['s3C7C'] = v['s3C7D'] = True
        v['s3C7E'] = 'null'

    def foley(self, run, t, kind, flavor):
        """PlayFoleySound 0x10002D40."""
        if kind == 1 and t['vars']['hung']:
            i = (run.rand() >> 2) % 6
            F.play_sound_index(run, t, i, False, 100, pick_from2(run, -90, 90), 0)
        F.play_foley_sound(run, t, kind, flavor)


FIXTURES = [
    # two lights and an ornament hung, an ornament thrown off the one it was put on, the tree carried off
    # with what hangs on it, a light pulled off
    {'name': 'Family Room: Xmas Tree, lights and ornaments', 'scene': 'Family_Room', 'seed': 3, 'product': 2, 'ticks': 420,
     'place': [['Xmas Tree', [680, 520]], ['Xmas Light Box', [300, 560]], ['Xmas Ornament Box', [460, 560]]],
     'mouse': {'10': [['press', 275, 555]], '14': [['move', 500, 500]], '18': [['move', 680, 510]], '26': [['release', 680, 510]],
               '50': [['press', 316, 552]], '54': [['move', 500, 500]], '58': [['move', 690, 570]], '66': [['release', 690, 570]],
               '90': [['press', 430, 552]], '94': [['move', 560, 520]], '98': [['move', 650, 580]], '106': [['release', 650, 580]],
               '130': [['press', 485, 552]], '134': [['move', 560, 520]], '138': [['move', 684, 514]], '146': [['release', 684, 514]],
               '220': [['press', 660, 540]], '224': [['move', 560, 530]], '228': [['move', 520, 480]], '236': [['release', 520, 480]],
               '320': [['press', 521, 530]], '324': [['move', 400, 470]], '328': [['move', 340, 460]], '336': [['release', 340, 460]]}},
]
