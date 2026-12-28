"""Sprite_Stol (the Short / Tall Stool DLLs' exe class; mirror: faithful/toybeh/_sprite_stol.js).

A stool is two Ledges of its host Area that follow its top while it rests (tools/ledges.py):

  ctor 0x00581160 (after ToySprite::ToySprite 0x005679D0): +0x365D = 1, +0x365C / +0x365E /
    +0x3660 = 0, +0x366A = 1, +0x366C (grab cursor) = 5, +0x3C70 / +0x3C74 (the two Ledge *) =
    NULL, +0x3C78 (the ledges were up) = 0.  The DLL ctor (0x10001120) adds nothing.
  AddInHostExtraCode(host) 0x00581310 (vslot 0x200): ToySprite's, then the host
    dynamic_cast<Area *> (0x00584FA2: Host -> Area): an Area (a playscene or the Crib) -> rect =
    (pp.r - 1, pp.b - 1, pp.r, pp.b) of the playpen g_ShlGlobals+0x2AC; +0x3C70 = new Ledge(rect,
    false, false), Area::AddLedge; +0x3C74 = new Ledge(rect, false, true) (the one the pets'
    GetLedgeList(.., false, ..) sees), AddLedge.  The old pointers are not looked at.
  RemInHostExtraCode(host, a, b) 0x00581430 (vslot 0x204): ToySprite's(a, b), then the host an
    Area and +0x3C70 set -> Area::RemoveLedge(+0x3C70), delete it, +0x3C70 = NULL,
    RemoveLedge(+0x3C74), delete it (when set), +0x3C74 = NULL.
  RunUpdate 0x00581790 (Host +8): ToySprite::RunUpdate 0x00567DE0, then the main strip's current
    group comment (+0x3C2C, +0x1C) strcmp "RestingA" (0x0062C730):
      resting: +0x3667 (grabbable) = +0x365D = (+0x3C74 NULL or its +0x2C pets count 0); the
        z-fixes 0x00581600 (below); r = DLL vslot 0x2F0(GetDrawRect) (both DLLs 0x10001340:
        (l + 5, t, r - 5, t + 12)): Ledge::SetBounds(+0x3C70, r), SetBounds(+0x3C74, r with l + 15,
        r - 15); +0x3C78 = 1.
      else (grabbed, dropped): r = (pp.l - 1, pp.b - 1, pp.r, pp.b): SetBounds of both (a strip
        one pixel high along the whole bottom of the playpen, not AddInHostExtraCode's corner
        pixel: a candidate original bug); +0x3C78 set -> the knock-off 0x005814D0 (below), +0x3C78
        = 0.
  0x00581600 (the z-fixes; no rand()): Area_CollectHosts(g_CurrentArea, Match(0), 8 = F_AREAS);
    each sprite whose +0x367C (the ledge it stands on) is one of the two: its z-fix +0x3B80
    (XTSmartPtr, target +0x3B8C) NULL or this -> set to this, +0x3B90 = 3 (drawn just after the
    stool: Host::FixZFixes), +0x3B7C = 1 (re-sort); one on neither whose target is this ->
    target NULL, +0x3B90 = -1, +0x3B7C = 1.
  0x005814D0 (the knock-off): the same host list; each sprite whose +0x367C is one of the two ->
    DoDefaultPhysics(true) (vslot 0x2C4; AlpoSprite 0x00523C50 for toys and pets alike).
The DLLs (Short Stool.toy, Tall Stool.toy: the same code, `tools/dllvtbl.py "game/catz4/Toyz/Short
Stool.toy" --find 0x005AC1E0 189 --host`) override InitToyExtraCode 0x100012B0 (vslot 0x2E8:
`first` -> the adj table, 2 rand()) and vslot 0x2F0 0x10001340 (the ledge rect).  adj 2 = 40 =
0x28, the hoops' kind (GoalJumpThroughHoop's Filter looks for it too).

PORT: the Crib's ledge list is not modelled (nothing reads it: the stool's ledges made there are
kept on the stool only); the original dereferences NULL if RunUpdate runs with no ledges (never in an
Area: the port logs `nullLedge` and skips the ledge part)."""
import ledges as LG
import spritesearch as SS
from toybeh._grab import GrabToy
from toybeh._toy import Toy
from toybeh.White_Pillow import init_adj

ADJ = ((2, 40), (6, 4), (7, 12), (8, 100), (9, 40, 11), (10, 28, 5))   # both DLLs' 0x100012B0
ZMODE_AFTER = 3                 # +0x3B90: Host::FixZFixes mode 3 (directly after the target)


def area_of_host(run, t):
    """dynamic_cast<Area *>(the host) 0x00584FA2: the run's area (a playscene) -> 'area', the
    Crib -> 'crib', any other host (the case, a closet, a pet, a toy) -> None.  The port asks
    where t is (the callers run it after the add / before the removal is undone)."""
    if run.in_area(t):
        return 'area'
    if any(q is t for q in run.crib):
        return 'crib'
    return None


def ledge_of(run, s):
    """s+0x367C: the ledge s stands on, as an id (a toy's toyphys vars['s367C']; a pet's f367C
    Ledge -> its idx)."""
    if not isinstance(s, dict):
        return None
    if s.get('pet') is not None:
        L = getattr(getattr(s['pet'], 'brain', None), 'f367C', None)
        return getattr(L, 'idx', None) if L is not None else None
    return s.get('vars', {}).get('s367C')


class _PetFoley:
    def foley(self, run, s, kind, flavor):
        """PetSprite::PlayFoleySound 0x0054C2B0 (vslot 0x2AC): empty."""


def pet_physics(run, s):
    """AlpoSprite::DoDefaultPhysics(true) 0x00523C50 (vslot 0x2C4) on a pet: neither it nor SetDrawRect is overridden, so
    the one step of a toy's fall.  The pet keeps its state (StateBeOnLedge); its own DoPhysics is empty, so it falls no
    further.  +0x367C ends NULL or on the ledge under it; the ledge's count +0x2C stays."""
    import toyphys as TP
    b, v = getattr(s['pet'], 'brain', None), s['vars']
    if b is None:
        return
    v['adj'] = SS.pet_adj(s) if v.get('adj') is None else v['adj']
    v['s367C'] = b.f367C.idx if b.f367C is not None else None
    TP.do_default_physics(s, run.toy_services(_PetFoley()), True)
    b.f367C = LG.ledge_by_id(run, v.pop('s367C'))


def zfix_target(s):
    """s+0x3B8C (the XTSmartPtr +0x3B80's target): a pet's brain f3B8C, else the sprite's
    'zfix' (an id, as tools/scene.py fix_zorder reads it)."""
    if s.get('pet') is not None:
        t = getattr(getattr(s['pet'], 'brain', None), 'f3B8C', None)
        return t['id'] if isinstance(t, dict) else None
    return s.get('zfix')


def set_zfix(s, target, mode):
    """+0x3B80 = target (XTSmartPtr), +0x3B90 = mode, +0x3B7C = 1: the pet's brain fields
    (petsensors mirrors them into the sprite each tick) and the sprite's zfix / zmode / flag."""
    if s.get('pet') is not None:
        b = getattr(s['pet'], 'brain', None)
        if b is not None:
            b.f3B80 = b.f3B8C = target
            b.f3B90 = mode
            b.f3B7C = 1
    else:
        v = s.setdefault('vars', {})
        v['s3B8C'] = target
        v['s3B90'] = mode
    s['zfix'] = target['id'] if target is not None else None
    s['zmode'] = mode if target is not None else None
    s['flag'] = True


class SpriteStol(GrabToy):
    GRAB_CURS = 5               # +0x366C: ctor 0x0058121C
    ADJ = ADJ

    def __init__(self, run, t):
        """ctor 0x00581160."""
        super().__init__(run, t)
        t['vars'].update({'f365D': True, 'f365C': False, 'f365E': False, 'f3660': False,
                          'f366A': True, 's3C70': None, 's3C74': None, 'f3C78': False})

    def init_extra(self, run, t, first):
        """The DLLs' InitToyExtraCode 0x100012B0: the adj table when `first` (2 rand())."""
        if first:
            init_adj(self, run, t, self.ADJ)

    @staticmethod
    def ledge_rect(r):
        """DLL vslot 0x2F0 0x10001340 (XTRect by value): (l + 5, t, r - 5, t + 12)."""
        return [r[0] + 5, r[1], r[2] - 5, r[1] + 12]

    # -- hosts -------------------------------------------------------------------------------
    def add_in_host_extra(self, run, t, host_open):
        """AddInHostExtraCode 0x00581310."""
        Toy.add_in_host_extra(self, run, t, host_open)        # ToySprite 0x005680E0
        where = area_of_host(run, t)
        if where is None:
            return
        pp = run.playpen
        r = [pp[2] - 1, pp[3] - 1, pp[2], pp[3]]
        v = t['vars']
        for k, f29 in (('s3C70', 0), ('s3C74', 1)):
            L = LG.new_ledge(run, r, 0, f29)                    # OperatorNew(0x30) + Ledge::Ledge
            L.host = where
            L.run = run
            v[k] = L
            if where == 'area':                                 # Area::AddLedge 0x00527530
                LG.add_ledge(run, L)
        run.event(t, 'addLedges', where)

    def rem_in_host_extra(self, run, t, grabbed, resting):
        """RemInHostExtraCode 0x00581430.  [ORIG-BUG OB-65]"""
        Toy.rem_in_host_extra(self, run, t, grabbed, resting)  # ToySprite 0x00568140
        v = t['vars']
        if v.get('s3C70') is None:
            return
        for k in ('s3C70', 's3C74'):
            L = v.get(k)
            if L is not None:
                if L.host == 'area':                            # Area::RemoveLedge 0x00527610
                    LG.remove_ledge(L.run, L)
                LG.delete_ledge(L.run, L)                       # vslot 2 (scalar deleting dtor)
            v[k] = None
        run.event(t, 'remLedges')

    # -- per tick ----------------------------------------------------------------------------
    def update(self, run, t):
        """RunUpdate 0x00581790.  [ORIG-BUG OB-63]"""
        Toy.update(self, run, t)                                # ToySprite::RunUpdate 0x00567DE0
        v = t['vars']
        L1, L2 = v.get('s3C70'), v.get('s3C74')
        if L1 is None or L2 is None:
            run.event(t, 'nullLedge')                           # PORT: the original crashes
            return
        p = t.get('player')
        if (p.comment if p is not None else '') == 'RestingA':
            g = L2 is None or L2.f2C == 0
            v['f3667'] = g
            v['f365D'] = v['caseable'] = g
            self.fix_zfixes(run, t)                             # 0x00581600
            r = self.ledge_rect(list(t['rect']))                # vslot 0x28 GetDrawRect -> 0x2F0
            L1.set_bounds(r)
            L2.set_bounds([r[0] + 15, r[1], r[2] - 15, r[3]])
            v['f3C78'] = True
            return
        pp = run.playpen
        r = [pp[2] - 1, pp[3] - 1, pp[2], pp[3]]          # 0x005818FC
        L1.set_bounds(r)
        L2.set_bounds(r)
        if v['f3C78']:
            self.knock_off(run, t)                              # 0x005814D0
            v['f3C78'] = False

    def _on_us(self, run, t, s):
        v = t['vars']
        lid = ledge_of(run, s)
        return lid is not None and lid in (v['s3C70'].idx, v['s3C74'].idx)

    def fix_zfixes(self, run, t):
        """0x00581600 (see the module docstring)."""
        lst = []
        SS.get_host_list(SS.area_host(run), lst, SS.Match(SS.M_ALL), SS.F_AREAS, run)
        for s in lst:
            tg = zfix_target(s)
            if self._on_us(run, t, s):
                if tg is not None and tg != t['id']:
                    continue
                set_zfix(s, t, ZMODE_AFTER)
            elif tg == t['id']:
                set_zfix(s, None, -1)

    def knock_off(self, run, t):
        """0x005814D0 (see the module docstring)."""
        lst = []
        SS.get_host_list(SS.area_host(run), lst, SS.Match(SS.M_ALL), SS.F_AREAS, run)
        for s in lst:
            if not self._on_us(run, t, s):
                continue
            if s.get('pet') is not None:
                pet_physics(run, s)
                continue
            b = run.beh.get(s.get('id'))
            if b is not None:
                b.do_default_physics(run, s, True)               # vslot 0x2C4
