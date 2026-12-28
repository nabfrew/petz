"""Flea Circus (Toyz/Flea Circus.toy, byte-identical on both CDs; a closet toy): mirror
faithful/toybeh/Flea_Circus.js.

GetSprite 0x10001540: PetzNew(0x3C7C) + the DLL ctor 0x10001120: ToySprite::ToySprite 0x005679D0,
then +0x365D = 1, +0x365C / +0x365E / +0x3660 = 0, +0x366A = +0x3667 = 1, +0x366C = 5.  DLL
vtable 0x100024A0; its code:
  InitToyExtraCode 0x100012E0 (`first`): adj 2 = 0x3B, 6 = 4, 7 = 8, 8 = 100, 9 = 40+r%11, 10 =
    28+r%5 -> 2 rand().
  Host RunUpdate 0x10001370: ToySprite::RunUpdate 0x00567DE0; c = the main strip's current group
    name (+0x1C); +0x3667 (grabbable) = c is "RestingA" or "GrabbedA"; c == "RestingA" and
    g_ShlGlobals+0x360 (the frame counter) % 14 == 0 -> (rand()>>2) % 100 < 1 [draw] ->
    PlaySoundIndex((rand()>>2) % 3, 0, 100, 0, 0) [draw], PushGroup("AnimatingA") twice,
    PushGroup("RestingA").
PORT: g_ShlGlobals+0x360 is the run's tick when the run has no shell globals (a scene run).
"""
from toybeh._toy import Toy
from toybeh.White_Pillow import init_adj

FIXTURES = [{'scene': 'Family_Room', 'name': 'Flea Circus on the floor', 'ticks': 600, 'seed': 3,
             'place': [['Flea Circus', [450, 430]]]}]

ADJ = [(2, 0x3B), (6, 4), (7, 8), (8, 100), (9, 40, 11), (10, 28, 5)]


def frame_counter(run):
    """g_ShlGlobals+0x360.  PORT: the run's tick without shell globals."""
    shl = getattr(run, 'shl', None)
    n = getattr(shl, 'f360', None) if shl is not None else None
    return run.tick if n is None else n


class T(Toy):
    GRAB_CURS = 5           # +0x366C (0x100011EE)

    def __init__(self, run, t):
        super().__init__(run, t)
        t['vars'].update({'f365C': False, 'f365D': True, 'f365E': False, 'f3660': False,
                          'f366A': True, 'f3667': True})

    def init_extra(self, run, t, first):
        """InitToyExtraCode 0x100012E0."""
        if first:
            init_adj(self, run, t, ADJ)

    def update(self, run, t):
        """Host RunUpdate 0x10001370."""
        Toy.update(self, run, t)
        p = t['player']
        c = p.comment
        t['vars']['f3667'] = c in ('RestingA', 'GrabbedA')
        if c != 'RestingA' or frame_counter(run) % 14:
            return
        if (run.rand() >> 2) % 100 >= 1:
            return
        run.sound(t, (run.rand() >> 2) % 3, 0, 100, 0, 0)
        p.push_group('AnimatingA')
        p.push_group('AnimatingA')
        p.push_group('RestingA')
