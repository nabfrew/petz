"""Arabia.env: no animated props (InitTempAlpo 0x10001A60 / KillTempAlpo 0x10001A70 are empty);
only the area's RunUpdate 0x10001520: every 14th tick, the host visit (SpawnHost 0x10001B30) and
the ambient sounds (0x10001290).  RealInitArea 0x10001780 (ledges, no rand()) clears the host
(h918, the smart pointer +0x90C's object) and h924 (a host has appeared)."""
from scenebeh._engine import area_sound, pct
import hostchar as HC


GEMS = ['Ruby', 'Diamond', 'Emerald', 'Sapphire', 'ScarabA', 'ScarabB']   # table 0x10004154


# CreateHostCharacter's entries (0x10001B7B..0x10001BAE): (breed, LNZ, BEvent, info key, flag)
FOLDER = '\\Art\\Sprites\\Area\\Arabia\\'
DOG = (0x3F5, 'mt-arabhost.lnz', 'BEvent_Dog_Mt_arabhost.txt', 'Arabia DogHostInfo Key', 0)
CAT = (0x3EC, 'si-arabhost.lnz', 'BEvent_Cat_Si_arabhost.txt', 'Arabia CatHostInfo Key', 1)


ODDS = [1, 1]  # of 100: the host passes through, with a gift (0x10001C17, 0x10001C2D; a test raises them)


def spawn_host(run):
    """SpawnHost 0x10001B30 (vslot +0x134): once a host has appeared (h924), (rand()>>2) % 100 < 80
    skips the try (0x10001B61); CreateHostCharacter (+0x130, tools/hostchar.py: its own draws) into
    the smart pointer +0x90C (h918); none -> return.  h924 = 1; (rand()>>2) % 100 >= 1 (0x10001C0A)
    -> return (the host just visits).  Else (rand()>>2) % 100 < 1 (0x10001C20) -> a gem
    GEMS[(rand()>>2) % 6] (unsigned, 0x10001C36) is made and given to the host (hostchar.give_gift);
    DeleteAllGoalsBeyondIndex(-1, 0) and AddGoal(HostPassThrough 0x2B, 0x63, gem or g_EmptySprite,
    the cursor) (0x10001CBD..0x10001DC3)."""
    v = run.vars
    if v['h924'] and pct(run) < 80:
        return
    b = HC.create_host_character(run, 'Arabia', FOLDER, DOG, CAT)
    v['h918'] = b
    if b is None:
        return
    HC.dismiss_on_delete(run, b)
    v['h924'] = True
    if pct(run) >= ODDS[0]:
        return
    gem = None
    if pct(run) < ODDS[1]:
        gem = HC.give_gift(run, b, GEMS[(run.rand() >> 2) % 6])
    HC.add_host_goal(b, gem, HC.CURSOR)


def ambient(run):
    """0x10001290: every 14th tick, 25%: one of six sounds, each tried in turn."""
    if run.tick % 14:
        return
    if pct(run) >= 25:
        return
    if pct(run) < 8:
        area_sound(run, (run.rand() >> 2) % 3 + 0xF7, 0, 100, 0, 0)
        return
    for a, b, n, base in ((6, 10, 4, 0x105), (6, 1, 3, 0xFA), (6, 10, 5, 0xFD),
                          (6, 10, 2, 0x102), (6, 1, 2, 0x104)):
        if pct(run) < a and pct(run) < b:
            r = run.rand() >> 2
            area_sound(run, r % n + base, 0, 100, run.rand2(-100, 100), 0)
            return


def update(run):
    """RunUpdate 0x10001520, after Area::RunUpdate."""
    v = run.vars
    if run.tick % 14 == 0 and not v['h918'] and run.tick > 50:
        spawn_host(run)
    ambient(run)


PROPS = {}


def init_area(run):
    """RealInitArea 0x10001780: no rand()."""
    run.vars['h918'] = None
    run.vars['h924'] = False


def init(run):
    """A first visit on its own (no session)."""
    init_area(run)


def real_exit_area(run):
    """RealExitArea 0x10001A40: DismissHost 0x10001FC0 (vslot 0x138)."""
    HC.dismiss_host(run)


FIXTURES = [
    {'name': 'default', 'ticks': 500},
    {'name': 'host at tick 56', 'ticks': 600, 'seed': 29, 'tick0': 40},
    {'name': 'host with a gift (forced)', 'ticks': 400, 'seed': 29, 'tick0': 40, 'gift': [60, 'h918', 'Ruby']},
]
