"""Adoption Center.env: no prop animates on its own.  The adoption UI sprites are exe classes
(Sprite_Adpt::RunUpdate 0x005595B0 runs the door, Sprite_Door::RunUpdate 0x00561F50) driven by
the adoption dialog state (g_ShlGlobals+0x386, Sprite_Door::SetDone 0x005624C0), not modelled
here.  The DLL class 0x10003718 overrides only dtor/Draw/FixRects; the Host vtable
0x100036E4 tools/dllvtbl.py --host lists is a false match.

What the area itself does per tick (RunUpdate 0x10001900): ambient birds and, every 1680 ticks,
a 10 % chance of a butterfly flying in when fewer than 2 are there (same spawn code as Back
Yard; tools/toybeh/Flowers.py).  The Milk Bottle / Bone (3D toys) reseed rand() from the clock
(Randomize) when made, so after RealInitArea the scene no longer depends on the seed but on tick0.

Area fields (run.vars): a90C birds chirping, a910 butterfly timer.
"""
from scenebeh._engine import area_sound, choice
from scenebeh.Back_Yard import pc, spawn_butterfly, butterflies


def init_area(run):
    """RealInitArea 0x10001320: in a session, new Sprite_Adpt + InitAdpt(GetNewSessionID(1000)) and
    MoveAlpoInside (tools/adoption.py Adpt: the scene's 'adpt' sprite; no draws); a90C =
    percentChance(25) (0x1000140B; without a session the scene state's birdsChirping is its outcome), a910 = tick + 0x690 (0x1000143D)."""
    if getattr(run, 'session', None) is not None:
        import adoption
        s = next((q for q in run.area if q.get('id') == 'adpt'), None)
        if s is not None:
            run.adpt = adoption.Adpt(run, s)
            run.beh['adpt'] = run.adpt
    v = run.vars
    drawn = pc(run, 25)
    v['a90C'] = bool(choice(run, 'birdsChirping', drawn)) if run.session is not None or 'birdsChirping' in run.st['choices'] else drawn
    v['a910'] = run.tick + 0x690


def real_go_to_area(run):
    """RealGoToArea 0x10001C20, before Sprite_Adpt::LoadPetzBMPs 0x00559E80, AreaGoToCode
    0x005597B0 and Area::RealGoToArea: CheckForPetToComeOut's countdown g_ShlGlobals+0x368 = 14
    (no draw) when +0x1C (First Time Run) is set and the frame counter +0x360 is 0 (the switch
    start-up asks for when no pet is adopted), else ((rand()>>2) % 5 + 15) * 14.  Without a
    session (no g_ShlGlobals) the drawn value goes to vars['door'] only.  Then g_Adpt's
    LoadPetzBMPs (PORT: no menu bitmaps) and AreaGoToCode (tools/adoption.py)."""
    shl = getattr(run, 'shl', None) if getattr(run, 'session', None) is not None else None
    if shl is not None and shl.f1C and shl.f360 == 0:
        shl.f368 = 14
    else:
        d = ((run.rand() >> 2) % 5 + 15) * 14
        run.vars['door'] = d
        if shl is not None:
            shl.f368 = d
    adpt = getattr(run, 'adpt', None)
    if adpt is not None:
        adpt.area_go_to_code()


def real_exit_area(run):
    """RealExitArea 0x10001CA0: Sprite_Adpt::KillPetz 0x00559C80 (tools/adoption.py), then
    Area::RealExitArea (skipping DownloadArea's)."""
    adpt = getattr(run, 'adpt', None)
    if adpt is not None:
        adpt.kill_petz()


def init(run):
    """A first visit on its own (tools/sceneanim.py without a session)."""
    init_area(run)
    real_go_to_area(run)


def update(run):
    """Area RunUpdate 0x10001900 (after Area::RunUpdate), every 14th tick."""
    if run.tick % 14:
        return
    v = run.vars
    if v['a90C']:
        if pc(run, 30):
            r = run.rand() >> 2
            area_sound(run, 0xF0 + r % 13, 0, 100, run.rand2(-100, 100), 0)
        v['a90C'] = pc(run, 90)
    else:
        v['a90C'] = pc(run, 3)
    if v['a910'] < run.tick:                                        # 0x10001A7E
        v['a910'] = run.tick + 0x690
        if pc(run, 10):
            # Host::GetHostSize(area, AdjMatch (adj 2 == 3), 0) < 2 (0x10001AA5): the
            # butterflies already here (Back_Yard.butterflies)
            if butterflies(run) < 2:
                spawn_butterfly(run)


MAKES_TOYS = ['Flowers']

FIXTURES = [
    {'name': 'default', 'ticks': 2000, 'seed': 1, 'tick0': 100},
    {'name': 'birds, seed 3', 'choices': {'birdsChirping': True}, 'ticks': 2000, 'seed': 3, 'tick0': 2000},
    # a butterfly flies in at tick 1683 (tick0 14 has none)
    {'name': 'seed 4 butterflies', 'ticks': 3500, 'seed': 4, 'tick0': 24},
]
