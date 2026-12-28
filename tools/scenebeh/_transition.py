"""The transition scenes (`*Trn.env`, exe class TransitionArea): no props; the DLL's RunUpdate
0x10001240 is TransitionArea::RunUpdate 0x0052A210 and then a one-shot ambient sound.

- RealGoToArea 0x0052A2A0: counter +0x910 = 0; duration +0x91C = +0x914 (56, the first visit
  after the area object was made: firstVisit +0x90C, set by the ctor only, then cleared) or
  +0x918 (28).
- RunUpdate 0x0052A210: Host::RunUpdate (no children here), then ++counter; while counter >
  duration, Oberon_GoToAreaByName 0x0054AF90 (the area's own name minus "Trn", 0x0062296C), on
  every update until the switch happens.
- The DLL tail (0x1000124C): if soundPlayed +0x920 is clear, PlaySoundIndexMaybe(base +
  (rand()>>2) % n, false, 100, 0, 0) (vslot +0x12C) and set it; RealExitArea 0x100012A0 clears it.

Area fields: a910 counter, a91C duration, a920 soundPlayed.  st flag `firstVisit`
(default true) stands for +0x90C.  Oberon::LoadArea 0x0054AD90 makes each area DLL's object once, at
InitOberon, so the first visit is the first of the program run; nothing saves the flag.
"""
from scenebeh._engine import area_sound


def real_exit_area(run):
    """The DLL's RealExitArea (0x100012A0 in ArabiaTrn): soundPlayed +0x920 = 0, then
    TransitionArea::RealExitArea 0x0052A3B0 (KillTempAlpo, g_Hart to the Crib)."""
    run.vars['a920'] = False


def make(next_scene, base, n):
    """-> (init, update) for a transition scene whose sounds are base .. base + n - 1.  init is
    TransitionArea::RealGoToArea's part (the module's real_go_to_area in a session)."""

    def init(run):
        first = run.st['flags'].get('firstVisit', True)
        run.vars['a910'] = 0
        run.vars['a91C'] = 56 if first else 28
        run.st['flags']['firstVisit'] = False
        run.vars['a920'] = False

    def update(run):
        v = run.vars
        v['a910'] += 1
        if v['a910'] > v['a91C']:
            run.event(None, 'goToArea', next_scene)
        if not v['a920']:
            area_sound(run, base + (run.rand() >> 2) % n, False, 100, 0, 0)
            v['a920'] = True

    return init, update
