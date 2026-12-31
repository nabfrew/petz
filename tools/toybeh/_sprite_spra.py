"""Sprite_Spra and Sprite_Mist: the exe's spray bottle and its mist (mirror: faithful/toybeh/_sprite_spra.js).
The DLLs (Water / Flea / Perfume Spray Bottle, Love Potion Bottle) have two classes (RCDATA 1003):
LoadInfo 0 the bottle (Sprite_Spra) and 1 its mist (Sprite_Mist); their own code is the two
InitToyExtraCode (adj values; the mist's offset), the mist's InitToyResources (its strip), the
bottle's PlayFoleySound and GetNew (vslot 0x2F0).

Sprite_Spra (main vtable 0x005ABA98, Host 0x005ABA64):
  ctor 0x005808B0: +0x365C/D/E/+0x3660 = 1, +0x366C = 5, the mist +0x3C70 = NULL.  No rand().
  InitToyHostStuff 0x00580A60: Host::InitHost(0, false, 0) (tools/toybeh/_toy_host.py: the host
    name, InitFillOnce; EOpen 0: Host::RunClicks never visits a child), then vslot 0x2F0 (the DLL:
    DLLNew(2, its own path, 1) as ToySprite) -> mist +0x3C70; the mist's InitToy(1, NULL) (vslot
    0x2DC: its ctor / InitToyExtraCode draws; it stays in the Crib) and mist +0x3C70 = this.  The
    mist is not hosted by the bottle.
  RunClicksDropped(a, b) 0x00580AB0 (vslot 0x1A0): ToySprite::RunClicksDropped(a, b); then with a
    mist: GetSpeed (vslot 0x280) >= 30.0 (0x005AB6E0; fcomp / jne on C0) -> PlayFoleySound(1, -1)
    (AlpoSprite's plays it below 30.0: one foley 1 either way); who = +0x3C50 (last frame's
    grabber); dp = GetDrawPoint (vslot 0x34); Oberon::MoveAlpoToHere(mist, -1) 0x0054A5D0 (out of
    the Crib, appended to the area, Oberon_NumberSprites); the mist's strip Reset(false),
    PushGroup("UsedA"); SetDrawRect(GetBounds(GetCommentIndex("UsedA"))) (vslot 0x2C);
    SetDrawPoint(dp + the mist's offset +0x3C78 / +0x3C7C) (vslot 0x38); mist +0x3C74 = who.
    (The spray: every let-go of the bottle in an area; a drop into the case or a closet takes the
    drop-test path and never reaches RunClicksDropped.)
  SetShouldIBeDeleted(f) 0x00580BC0 (vslot 0x6C): the mist's first, then AlpoSprite's.
  GetDontBringToScreenSaver 0x00580990: true (tools/goalssv.py).

Sprite_Mist (main vtable 0x005AB740, Host 0x005AB70C):
  ctor 0x005800E0: +0x3665 clipable, +0x3667 grabbable, +0x3669 physical, +0x366A saveable = 0;
    +0x3C70 (the bottle) .. +0x3C7C = 0.  No rand().
  RunUpdate 0x00580280 (Host +8; `this` = the Host part, +0x840 / +0x844 = the sprite's +0x3C70 /
    +0x3C74): AlpoSprite::RunUpdate (not grabbable, not physical: nothing); the frame stack empty
    (+0x90 <= +0x98) -> +0x3C74 = NULL, Oberon::MoveAlpoToHost(this, GetArea("Crib"), -1)
    0x0054A610 (Oberon_NumberSprites too).  Then the current frame +0x1A == 2 (UsedA's third
    frame): r = GetDrawRect with right - 30; Area_CollectHosts(g_CurrentArea, Match(), 0, 0) and
    each q first to last:
      a pet (vslot 0x10 GetIsPetz): near = 1; GetIsBehind(g_Case, true) (vslot 0x1BC, below) ->
        A = q's draw rect, B = A & g_Case's draw rect (XTRect_SetEmpty when they do not overlap):
        width(A) - width(B) < 50 and height(A) - height(B) < 50 (the pet all but hidden by the
        case) -> near = 0.  q's draw rect overlaps r (half-open) and near -> q's PushEvent(0xE,
        the bottle, +0x3C74 or g_CursorSprite) (vslot 0x77C); else PushEvent(0xD, same).
      else a mouse (vslot 0x1C GetIsMice; tools/mice.py): overlapping r and its +0x3D08 vslot 8
        != 1 -> DetachSprites(-1, 0x29A), +0x3D54's +0x2C vslot 0x10(100), the bottle's adj 7 ==
        0x1A -> byte +0x3DAC = 1.
      else a toy (vslot 0x20 GetIsToyz) overlapping r: adj 0xE == 0 -> SetAdjValue(0xE, 1) (wet);
        adj 2 == 5 (a plant bowl: the Catnip Plant) and adj 7 != 4 -> this mist's adj 7 == 0x17 ?
        (q adj 7 == 6 -> adj 0x11 = min(adj 0x11 + 20, 100)) : q's vslot 0x2F4(3)
        (Sprite_Bowl::SetRush 0x00571B30); adj 2 == 0x1F (a seed) -> the same with vslot 0x2FC(3)
        (Sprite_Seed::SetRush 0x0057F450).  (The Water Spray Bottle's mist has adj 7 = 0xE.)
    Then UpdateFilmstripAndRect (vslot 0x1FC).

GetIsBehind(q, true) 0x00521C00: GetHostList(g_CurrentArea, Match(), 2) (depth first) and true
  when q comes after this sprite in it (the `false` form compares +0x3B98, not used here).

rand() draws: none here (the mist's ctor and the bottle's draw none; the DLLs' InitToyExtraCode
and the plants' SetRush draw: see the DLL module and _sprite_bowl / _sprite_seed).

"""
import spritesearch as SS
from scenebeh._engine import get_draw_point, set_draw_point
from toybeh._foley import set_draw_rect
from toybeh._grab import GrabToy, toy_run_clicks_dropped, speed_of
from toybeh._toy_host import ToyHost, delete_child, init_host

K_SPRAY_FOLEY = 30.0        # 0x005AB6E0


def move_alpo_to_here(run, q):
    """Oberon::MoveAlpoToHere(q, -1) 0x0054A5D0: Host::RemAlpo from where q is (the Crib, or the
    area itself: its slot goes NULL), Host::AddAlpo appended to the area (AddInHostExtraCode),
    Oberon_NumberSprites 0x0054A160."""
    ob = getattr(run, 'session', None)
    if ob is not None:                               # the port's per-area dicts
        import caseshelf as CS
        CS.rehome(ob, q, run)
    if any(x is q for x in run.crib):
        run.crib[:] = [x for x in run.crib if x is not q]
        run._rem_in_host(q)
    elif run.in_area(q):
        if run.xstage is not None:
            run.xstage.fix_stage(q)
        run.area_remove(q)
        run._rem_in_host(q)
    run.area.append(q)
    run._add_in_host(q)
    run.number_sprites()


def get_is_behind(run, p, q):
    """AlpoSprite::GetIsBehind(q, true) 0x00521C00 (vslot 0x1BC)."""
    lst = []
    SS.get_host_list(SS.area_host(run), lst, SS.Match(), SS.F_ALL, run)
    for i, x in enumerate(lst):
        if x is p:
            return any(y is q for y in lst[i + 1:])
    return False


def overlaps(a, b):
    """The inlined half-open test: a.l < b.r, a.t < b.b, a.r > b.l, a.b > b.t."""
    return a[0] < b[2] and a[1] < b[3] and a[2] > b[0] and a[3] > b[1]


def hidden_by_case(run, q):
    """The pet q all but hidden by the case (the mist's 0x005803B5.. and the watering can's
    0x005833B2.., the same code): GetIsBehind(g_Case, true) (vslot 0x1BC) and, with B = q's draw rect
    & the case's (XTRect_SetEmpty 0x004260E0 when they do not overlap), width(q) - width(B) < 50
    and height(q) - height(B) < 50."""
    case = getattr(run, 'case', None)
    if case is None or not get_is_behind(run, q, case.s):
        return False
    a, c = q['rect'], case.s['rect']
    bb = [0, 0, 0, 0]
    if overlaps(a, c):
        bb = [max(a[0], c[0]), max(a[1], c[1]), min(a[2], c[2]), min(a[3], c[3])]
    return (a[2] - a[0]) - (bb[2] - bb[0]) < 0x32 and (a[3] - a[1]) - (bb[3] - bb[1]) < 0x32


class SpriteSpra(ToyHost):
    """The bottle (the DLL module sets ADJ and its foley)."""
    GRAB_CURS = 5           # +0x366C: Sprite_Spra ctor 0x0058096C
    DONT_BRING_TO_SCREEN_SAVER = True   # vslot 0x2E0 0x00580990

    EOPEN = 0
    ADJ = ()

    def __init__(self, run, t):
        """Sprite_Spra::Sprite_Spra 0x005808B0."""
        super().__init__(run, t)
        v = t['vars']
        v.update(f365C=True, f365D=True, f365E=True, f3660=True, s366C=5)
        v['mist'] = None                                 # +0x3C70
        v['hosted'] = []
        v['eopen'] = 0

    def init_host_stuff(self, run, t):
        """Sprite_Spra::InitToyHostStuff 0x00580A60."""
        init_host(run, t, 0, lambda m, r: self.real_fill_once(run, t, m, r))
        q = self.new_child(run, t, 1)                    # vslot 0x2F0 + the mist's InitToy(1, NULL)
        t['vars']['mist'] = q
        if q is not None:
            q['vars']['bottle'] = t                      # mist +0x3C70

    def run_clicks_dropped(self, run, t, dropped, resting):
        """Sprite_Spra::RunClicksDropped 0x00580AB0 (the spray).  Cleanup Area may have deleted the
        mist: the pointer is never cleared [ORIG-BUG OB-641]"""
        toy_run_clicks_dropped(run, self, t, dropped, resting)
        q = t['vars'].get('mist')
        if q is None:
            return
        if not speed_of(t) < K_SPRAY_FOLEY:
            self.foley(run, t, 1, -1)
        who = t['vars'].get('f3C50')
        x, y = get_draw_point(t)
        move_alpo_to_here(run, q)
        p = q['player']
        p.reset(False)
        p.push_group('UsedA')
        st = q['strip']
        set_draw_rect(run, q, st.bounds(st.comment_index('UsedA')))
        v = q['vars']
        set_draw_point(q, x + v['off'][0], y + v['off'][1])
        v['who'] = who                                   # +0x3C74

    def set_should_i_be_deleted(self, run, t):
        """Sprite_Spra::SetShouldIBeDeleted 0x00580BC0: the mist's, then AlpoSprite's."""
        q = t['vars'].get('mist')
        if q is not None:
            delete_child(run, q)                             # (it may be in the Crib)
        super().set_should_i_be_deleted(run, t)


class SpriteMist(GrabToy):
    """The mist (the DLL module sets BASE, ADJ and OFF)."""

    BASE = None
    ADJ = ()
    OFF = (0, 0)
    ADJ7_4_TEST = True      # the plant test's `adj 7 != 4` (0x005806B4; the Love Potion's copy lacks it)

    @staticmethod
    def name_of(index):
        return 'Mist'

    def __init__(self, run, t):
        """Sprite_Mist::Sprite_Mist 0x005800E0."""
        super().__init__(run, t)
        v = t['vars']
        v.update(clipable=False, f3667=False, physical=False, saveable=False)
        v['bottle'] = None                               # +0x3C70
        v['who'] = None                                  # +0x3C74
        v['off'] = (0, 0)                                # +0x3C78 / +0x3C7C

    def init_resources(self, run, t):
        """The DLL's InitToyResources: \\Art\\Sprites\\Toyz\\<bottle dir>\\<BASE>.flm (+0x1A = 0);
        no _Away strip, no sound bank."""
        t['strip'] = run.toy_strip(t['toy'], self.BASE)
        t['away'] = None
        run.new_player(t)
        t['player'].cur = 0
        t['frame'] = 0

    def init_extra(self, run, t, first):
        """The DLL's InitToyExtraCode: adj values when `first`, then always the offset."""
        from toybeh.White_Pillow import init_adj
        if first:
            init_adj(self, run, t, self.ADJ)
        t['vars']['off'] = self.OFF

    def update(self, run, t):
        """Sprite_Mist::RunUpdate 0x00580280 (see the module docstring)."""
        self.alpo_run_update(run, t)
        v = t['vars']
        p = t['player']
        if p.empty():
            v['who'] = None
            run.move_to_crib(t)
            run.number_sprites()
        if p.cur == 2:
            self.hit(run, t)
        run.update_filmstrip_and_rect(t)

    def pet_hit(self, run, t, q, br):
        """After a pet's PushEvent(0xE): nothing in Sprite_Mist (the Love Potion's DLL copy adds
        its own: tools/toybeh/Love_Potion_Bottle.py)."""

    def hit(self, run, t):
        """The +0x1A == 2 frame of Sprite_Mist::RunUpdate (0x0058031C..0x005807B7)."""
        import petsensors as PS
        from toybeh._sprite_bowl import SpriteBowl
        from toybeh._sprite_seed import SpriteSeed
        v = t['vars']
        L, T, R, B = t['rect']
        r = (L, T, R - 0x1E, B)
        bottle = v.get('bottle')
        who = v.get('who') if v.get('who') is not None else SS.CURSOR
        lst = []
        SS.get_host_list(SS.area_host(run), lst, SS.Match(), 0, run)
        for q in lst:
            if SS.is_pet(q):
                near = not hidden_by_case(run, q)
                e = 0xE if overlaps(r, q['rect']) and near else 0xD
                br = PS.brain_of(q)
                if br is not None:
                    br.push_event(e, bottle, who)
                    if e == 0xE:
                        self.pet_hit(run, t, q, br)
            elif SS.is_mouse(q):
                mo = q.get('mouse_obj')
                if mo is not None and overlaps(r, q['rect']) and mo.state != 1:
                    mo.detach_sprites()                  # vslot 0x3A4 (-1, 0x29A)
                    mo.bio[1].set_val(100)
                    if isinstance(bottle, dict) and SS.get_adj(bottle, 7) == 0x1A:
                        mo.f3DAC = 1
            elif SS.is_toy(q):
                if not overlaps(r, q['rect']):
                    continue
                b = run.beh.get(q['id'])
                adj = q['vars']['adj']
                if adj[0xE] == 0:
                    adj[0xE] = 1
                if adj[2] == 5 and (adj[7] != 4 or not self.ADJ7_4_TEST):
                    if v['adj'][7] == 0x17:
                        if adj[7] == 6:
                            adj[0x11] = min(adj[0x11] + 0x14, 100)
                    elif isinstance(b, SpriteBowl):
                        b.set_rush(run, q, 3)            # vslot 0x2F4
                    else:
                        run.event(q, 'unported', 'vslot 0x2F4', 3)
                if adj[2] == 0x1F:
                    if v['adj'][7] == 0x17:
                        if adj[7] == 6:
                            adj[0x11] = min(adj[0x11] + 0x14, 100)
                    elif isinstance(b, SpriteSeed):
                        b.set_rush(run, q, 3)            # vslot 0x2FC
                    else:
                        run.event(q, 'unported', 'vslot 0x2FC', 3)
