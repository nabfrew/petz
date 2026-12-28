"""South Seas Island.env: the pirate ship (Sprite_Ship, vtable 0x10005640, Host RunUpdate
0x10001360) and the area's RunUpdate 0x100018D0: every 14th tick, the host visit (SpawnHost
0x10002380) and the ambient sounds (0x10001710).

The ship never sails in normal play: Init 0x10001260 leaves it in the Crib and nothing in the DLL
calls its Launch (vslot +0x2E0, 0x100014A0); only exe callers of that slot on area sprites do
(e.g. the screen-saver prop picker CharacterSprite::GetNewSSProp 0x0053156D).  PORT: the
test-only flag 'shipLaunch' launches it at scene entry so the RunUpdate below is exercised.

Area fields (run.vars): h918 host (the smart pointer +0x90C's object), h924 a host has appeared;
RealInitArea 0x10001BA0 clears both (no rand()).
"""
from scenebeh._engine import PLAYPEN, area_sound, choice, cmod, intersects, pct
from scenebeh.Beach import toy_rect
import hostchar as HC
import spritesearch as SS

SHIP_GROUPS = ['OnscreenA', 'WaitA', 'OffscreenA']   # table 0x10007144

BEACH_TOYS = ['Purple Feather', 'Red Feather', 'Blue Feather', 'DoubloonA', 'DoubloonB', 'DoubloonC',   # 0x10007150
              'Coconut', 'Pirate Skull', 'Treasure Chest', 'Mosquito', 'Beetle', 'Blue Butterfly',
              'Red Butterfly', 'Green Message Bottle', 'Clear Message Bottle', 'Brown Message Bottle']
# 0x10007190.  The fifth string is "\\Resource\\Toyz\\Pirate Skull" without ".toy": DLLNew finds no such file and
# the hole stays empty  [ORIG-BUG OB-251]
TREASURE = ['DoubloonA', 'DoubloonB', 'DoubloonC', 'Coconut', None]
MAKES_TOYS = BEACH_TOYS + ['Ruby', 'Diamond', 'Emerald', 'Sapphire']   # + the host's gifts (GIFTS)
GIFTS = ['Ruby', 'Diamond', 'Emerald', 'Sapphire', 'DoubloonA', 'DoubloonB', 'DoubloonC']   # 0x100071A4
ODDS = [50, 10]  # of 100: the host passes through, with a gift (0x10002466, 0x1000247C; a test raises them)


class Ship:
    """ctor 0x10001120: state (h838 = s3C68) 0, not clipable; z 0 (AlpoSprite ctor).  Init
    0x10001260: LoadInfo "PirateShip", PirateShip.flm, Oberon::AddAlpo: in the Crib, no rect."""

    def __init__(self, run, p):
        p['vars']['h838'] = 0

    @staticmethod
    def launch(run, p):
        """Launch 0x100014A0: unless already in the current area: state 0, sort flag, Reset(0),
        JumpCut(OnscreenA) (when the group exists), PushGroup(OnscreenA), MoveAlpoToHere(-1).
        The rect is never set: the first frame is centred on (0, 0) (its bounds are 0,0,0,0)."""
        if run.in_area(p):
            return
        fp, st = p['player'], p['strip']
        p['vars']['h838'] = 0
        p['flag'] = True
        fp.reset(False)
        i = st.comment_index(SHIP_GROUPS[0])
        if i >= 0:
            fp.jump_cut(i)
        fp.push_group(SHIP_GROUPS[0])
        p['frame'] = fp.cur                     # the drawn frame is the filmstrip's +0x1A
        run.move_to_area(p)

    def update(self, run, p):
        """RunUpdate 0x10001360 (after AlpoSprite::RunUpdate): when the group ends, state 0 ->
        1 WaitA; 1: percentChance(15) (vslot +0x2BC) -> 2 OffscreenA, else WaitA again; 2: once
        the rect misses the playpen, back to the Crib.  UpdateFilmstripAndRect on even ticks."""
        v, fp = p['vars'], p['player']
        if fp.empty():
            s = v['h838']
            if s == 0:
                v['h838'] = 1
                fp.push_group(SHIP_GROUPS[1])
            elif s == 1:
                if run.percent_chance(15):
                    v['h838'] = 2
                fp.push_group(SHIP_GROUPS[v['h838']])
            elif s == 2:
                if not intersects(p['rect'], PLAYPEN):
                    run.move_to_crib(p)
        if run.tick % 2 == 0:
            run.update_filmstrip_and_rect(p)


PROPS = {'pirateShip': Ship}


# CreateHostCharacter's entries (0x100023CB..0x100023F8; both flags esi = 0): (breed, LNZ, BEvent,
# info key, flag)
FOLDER = '\\Art\\Sprites\\Area\\SouthSeas\\'
DOG = (0x3F2, 'bd-southhost.lnz', 'BEvent_Dog_bd_southhost.txt', 'SouthSeas DogHostInfo Key', 0)
CAT = (0x3EE, 'ta-southhost.lnz', 'BEvent_Cat_Ta_southhost.txt', 'SouthSeas CatHostInfo Key', 0)


def spawn_host(run):
    """SpawnHost 0x10002380 (vslot +0x134): once a host has appeared (h924), (rand()>>2) % 100 < 80
    skips the try (0x100023B1); CreateHostCharacter (+0x130, tools/hostchar.py: its own draws) into
    the smart pointer +0x90C (h918); none -> return.  h924 = 1; (rand()>>2) % 100 >= 50 (0x10002459)
    -> return.  Else (rand()>>2) % 100 < 10 (0x1000246F) -> a gift GIFTS[(rand()>>2) % 7]
    (unsigned, 0x10002485) made and given to the host (hostchar.give_gift);
    DeleteAllGoalsBeyondIndex(-1, 0) and AddGoal(HostPassThrough 0x2B, 0x63, gift or
    g_EmptySprite, the cursor) (0x1000250C..0x10002612)."""
    v = run.vars
    if v['h924'] and pct(run) < 80:
        return
    b = HC.create_host_character(run, 'South_Seas_Island', FOLDER, DOG, CAT)
    v['h918'] = b
    if b is None:
        return
    HC.dismiss_on_delete(run, b)
    v['h924'] = True
    if pct(run) >= ODDS[0]:
        return
    gift = None
    if pct(run) < ODDS[1]:
        gift = HC.give_gift(run, b, GIFTS[(run.rand() >> 2) % 7])
    HC.add_host_goal(b, gift, HC.CURSOR)


def ambient(run):
    """0x10001710: every 14th tick, 25%: one of four sounds, each tried in turn."""
    if run.tick % 14:
        return
    if pct(run) >= 25:
        return
    if pct(run) < 20:
        area_sound(run, (run.rand() >> 2) % 8 + 0xF2, 0, 100, 0, 0)
        return
    if pct(run) < 6 and pct(run) < 10:
        area_sound(run, (run.rand() >> 2) % 2 + 0xF0, 0, 100, 0, 0)
        return
    for b, base in ((7, 0xFC), (5, 0xFA)):
        if pct(run) < 6 and pct(run) < b:
            r = run.rand() >> 2
            area_sound(run, r % 2 + base, 0, 100, run.rand2(-100, 100), 0)
            return


def update(run):
    """RunUpdate 0x100018D0, after Area::RunUpdate."""
    v = run.vars
    if run.tick % 14 == 0 and not v['h918'] and run.tick > 50:
        spawn_host(run)
    ambient(run)


def init_area(run):
    """RealInitArea 0x10001BA0 (no rand())."""
    run.vars['h918'] = None
    run.vars['h924'] = False


def init(run):
    """A first visit on its own (no session)."""
    init_area(run)
    init_temp_alpo(run)


def init_temp_alpo(run):
    """InitTempAlpo 0x10001C10, every visit: the ship (no rand()), the beach toy (0x10001D17: gate
    (rand()>>2) % 100 < 100, index (rand()>>2) & 15, _engine.choice; DLLNew + InitToy(1, NULL)
    0x10001DAD, then its position: one rand() when GetAdjValue(2) == 0x42, else x then y), kept in
    the smart pointer +0x930 (h93C), then the buried treasure 0x10001E80."""
    v = run.vars
    pct(run)                                                          # gate < 100 (0x10001D24)
    name = choice(run, 'beachToy', BEACH_TOYS[(run.rand() >> 2) & 15])    # 0x10001D2C
    t = run.make_toy(name or 'Purple Feather')
    R = toy_rect(run)
    if t['vars']['adj'][2] == 0x42:                                   # 0x10001DC3
        x, y = R[0] + cmod(run.rand() >> 2, 100), R[3] - R[1] - 50    # a height as y: original bug [ORIG-BUG OB-48]
    else:
        x = R[0] + cmod(run.rand() >> 2, R[2] - R[0])
        y = R[1] + cmod(run.rand() >> 2, R[3] - R[1])
    run.place_toy(t, x, y)
    v['h93C'] = t

    def gone():
        if v.get('h93C') is t:
            v['h93C'] = None
    t.setdefault('dlinks', []).append(gone)
    bury_treasure(run)
    p = run.props.get('pirateShip')
    if p is not None and run.st['flags'].get('shipLaunch'):           # PORT: test hook
        Ship.launch(run, p)


def bury_treasure(run):
    """0x10001E80: the holes in the area (ManyMatch(.., 2), adj 2 == 0x10) counted, then the draws
    gate < 25, x = (rand()>>2) % 1023, y = (rand()>>2) % 403 + 300.  Fewer than 2 holes, the gate and
    (x, y) in GetAdjRegion(0) (half-open: its bound +0x1C, then its rects) -> MakeHoleHere (area
    vslot 0x84; NULL off the sand), (rand()>>2) % 5 (unsigned) picks TREASURE, DLLNew + InitToy(1,
    NULL), Sprite_Hole::MoveAlpoInside (Host vslot 0x14), SetDrawPoint(x, y).  Nothing deletes the
    hole or its treasure when the area is left: they are there at the next visit."""
    import digsprites as DS
    from scenebeh._engine import set_draw_point
    from xregion import area_adj_xregion
    holes = SS.AdjMatch(SS.M_ALL, [(2, SS.T_EQ, 0x10)]).count_match(run.area)
    gate = pct(run) < 25                                              # 0x10001FA4
    x = (run.rand() >> 2) % 0x3FF                                     # 0x10001FB9
    y = (run.rand() >> 2) % 0x193 + 0x12C
    if not (choice(run, 'buriedTreasure', gate) and holes < 2):
        return

    def inside(r):
        return r[0] <= x < r[2] and r[1] <= y < r[3]
    reg = area_adj_xregion(run.sc, 0)
    if not (inside(reg.bound) and any(inside(r) for r in reg.rect_list())):
        return
    hole = DS.make_hole_here(run, x, y)
    if hole is None:
        return
    name = TREASURE[(run.rand() >> 2) % 5]                            # 0x10002040
    if name is None:
        return
    t = run.make_toy(name)
    run.beh[hole['id']].move_alpo_inside(run, hole, t, None)
    set_draw_point(t, x, y)


def kill_temp_alpo(run):
    """KillTempAlpo 0x100021F0 after the ship: the beach toy, when it is this area's child
    (dynamic_cast<Area *> of its host +0x3B68), SetShouldIBeDeleted(1); one carried away stays."""
    t = run.vars.get('h93C')
    if t is not None and run.in_area(t):
        run.beh[t['id']].set_should_i_be_deleted(run, t)
        run.vars['h93C'] = None


def real_exit_area(run):
    """RealExitArea 0x10001BF0: DismissHost 0x10002810 (vslot 0x138)."""
    HC.dismiss_host(run)


FIXTURES = [
    {'name': 'default', 'ticks': 500},
    {'name': 'butterfly + treasure, host', 'choices': {'beachToy': 'Red Butterfly', 'buriedTreasure': True},
     'ticks': 1500, 'seed': 3, 'tick0': 100},
    {'name': 'ship launched (test hook)', 'flags': {'shipLaunch': True}, 'ticks': 1200, 'seed': 2},
    # a host (the Admiral) with a gift (a Sapphire: the 1 in 140 draw of spawn_host) and
    # HostPassThrough: comes in at tick 196 carrying it, drops it at tick 220 (toy.setVelocity /
    # setUsed), tracks it, freed at tick 331 (re-timed from 315: the Sapphire's RunClicksDropped
    # foley draw at tick 253, toybeh/_grab.py); the Sapphire stays.  (Seed 24's Tabby and Ruby
    # moved with the feathers' Sprite_Fthr draws.)
    {'name': 'host brings a sapphire and leaves', 'ticks': 320, 'seed': 246, 'tick0': 100},
]
