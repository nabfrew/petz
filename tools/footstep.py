"""The footsteps: a sound per step and the footprints on soft ground (mirror: faithful/footstep.js).

ScriptSprite::CheckForFootstepCues 0x00461280 (vslot 0xF0), PopScript's call at 0x004603F6 (between
DoLocationClipping and SetDrawRect, not in a dry run): the script's cues 0x13..0x1B as IsCued reads them (the main
stack's bits +0x3068; the layers' are not looked at).
  0x13 / 0x17, 0x14 / 0x18, 0x15 / 0x19, 0x16 / 0x1A: the paws, UBall 6, 7, 8, 9 (vslot 0xE8 MapFromUBall), at
    GetBallPoint (vslot 0xF8: the next BallState on the draw rect of before this frame) -> the current area's
    PlayFootstep(point, GetIsDogz, the cue 0x13..0x16 set ? 0 : 1, !GetShouldIDoFootprints)
  0x1B: (the draw point's x, the draw rect's bottom), foot 2: a sound only
GetShouldIDoFootprints (vslot 0x64): PetSprite 0x0051B020 false with the screen saver (g_ShlGlobals+0x2B), in the
  pet door (+0x3E10) and in the states 0x28, 0x29, 0x10, 0x0D; XSprite 0x0045D450 (the mice, the toys) false.

DownloadArea::PlayFootstep 0x005291F0 (area vslot 0x80; Area's 0x00526F70 is empty: the Crib)(pt, b, foot, none):
  the surface under pt (vslot 0x64); PlaySoundIndex(n = (rand()>>2) % 10 + 10 * (class + 4 * (foot + 3 * b)), 0,
  100, 0, 0) (vslot 0x128) with class the +0x8CC table's; then, foot not 2 and not `none`, on dirt / grass / carpet /
  sand / water (0x00529378) a new Sprite_Foot(1), InitFoot(GetNewSessionID(4000), pt, "D1" / "G1" / "C1" / "S1" /
  "W1"), Oberon::MoveAlpoToHost(foot, the area, -1).
Area_Editor's (0x1000EE60): one of the surface's own sounds, (rand()>>2) % their number, when it has any
  (0x1000EC00); the print by the surface's first number: "%c1" of "\\0CDSW".

Sprite_Foot (an AlpoSprite; ctor 0x005628E0: +0x3665, +0x3667..+0x366A = 0): InitFoot 0x00562A00: EType 4, "Foot",
  z = -40000 (+0x3B70), +0x3B7C = 1, \\Art\\Sprites\\Foot\\Foot_<type>.flm, PushGroup("FootA"), SetDrawRect(its bounds),
  SetDrawPoint(pt), Oberon::AddAlpo.  RunUpdate 0x00562B70: AlpoSprite::RunUpdate; the frames all shown (+0x90 <=
  +0x98) -> SetShouldIBeDeleted(1); UpdateFilmstripAndRect.
"""
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
if HERE not in sys.path:
    sys.path.append(HERE)
from toybeh import _foley as F  # noqa: E402

FOOT_TYPES = {1: 'D1', 2: 'G1', 5: 'C1', 11: 'S1', 12: 'W1'}     # 0x00529378 / 0x00529360
USER_FOOT_TYPES = {1: 'C1', 2: 'D1', 3: 'S1', 4: 'W1'}           # Editor!0x10023D2C
PAWS = ((0x13, 6), (0x14, 7), (0x15, 8), (0x16, 9))              # cue (or cue + 4), UBall
E_TYPE = 4
SID0 = 4000
Z = -40000


class Foot:
    """Sprite_Foot (see the module docstring)."""

    def __init__(self, run, pt, kind):
        from scenebeh._engine import set_draw_point
        import scene as S
        n = run.__dict__.setdefault('feet_made', 0)              # PORT (ids only)
        run.feet_made = n + 1
        key = 'Rez/FOOT_' + kind
        if key not in run.strips:
            run.strips[key] = S.Strip(os.path.join(S.ROOT, 'res', 'Petz_4_Rez'), 'FOOT_' + kind)
        st = run.strips[key]
        s = self.s = {'id': 'foot:%d' % n, 'strip': st, 'away': None, 'frame': -1, 'rect': [0, 0, 0, 0], 'z': Z,
                      'flag': True, 'draw': None, 'zfix': None, 'zmode': None, 'stacked': False}
        run._prep(s)
        run.props.pop(s['id'], None)
        s['player'].cur = -1                         # new Filmstrip: +0x1A = -1
        v = s['vars']
        v['adj'] = [-1] * 21 + [50, 0] + [-1] * 14   # the AlpoSprite ctor's (sceneanim.init_alpo)
        v['adj'][0] = E_TYPE
        v['name'] = 'Foot'
        v['sid'] = SID0                              # PORT: GetNewSessionID(4000), no pet's
        s['player'].push_group('FootA')
        s['frame'] = s['player'].cur
        s['rect'] = list(st.bounds(st.comment_index('FootA')))
        s['xs_dirty'] = s['xs_whole'] = True
        set_draw_point(s, pt[0], pt[1])
        run.beh[s['id']] = self
        run.crib.append(s)                           # Oberon::AddAlpo

    def update(self, run, s):
        """Sprite_Foot::RunUpdate 0x00562B70."""
        if s['player'].empty():
            s['vars']['delete'] = True               # SetShouldIBeDeleted(1) 0x00522760: into the Crib
            run.move_to_crib(s)
        run.update_filmstrip_and_rect(s)


def play_footstep(run, pt, dog, foot, none):
    """The current area's PlayFootstep (vslot 0x80)."""
    import hold
    user = getattr(run, 'user', None)
    if user is not None and not user.footsteps:      # the areas inside the exe (tools/exeareas.py)
        return
    if user is not None:                             # Area_Editor's 0x1000EE60
        q = user.below_at(pt[0], pt[1])
        if q['sounds']:
            user.play(run, q['sounds'][(run.rand() >> 2) % len(q['sounds'])])
        kind = USER_FOOT_TYPES.get(q['foot'])
    else:
        if run.surface is None:                      # Area's 0x00526F70
            return
        k = F.surface_at(run, pt[0], pt[1])
        n = (run.rand() >> 2) % 10 + 10 * (F.SURFACE_TABLE[k] + 4 * (foot + 3 * int(dog)))
        run.sound(None, n, False, 100, 0, 0)         # vslot 0x128 DownloadArea::PlaySoundIndex 0x005299D0
        kind = FOOT_TYPES.get(k)
    if foot == 2 or none or kind is None:
        return
    f = Foot(run, pt, kind)
    hold.move_alpo_to_here(run, f.s, -1)             # Oberon::MoveAlpoToHost(foot, area, -1)


def check_for_footstep_cues(run, sp, cue, dog=False, prints=False):
    """ScriptSprite::CheckForFootstepCues 0x00461280; cue: the main stack's (+0x3068); sp: the VM's sprite (xb, vm, s,
    map_from_uball)."""
    from petsprite import get_ball_point
    if not cue & 0x0FF80000:
        return
    r = sp.s['rect']
    for c, ub in PAWS:
        if cue >> c & 1 or cue >> (c + 4) & 1:
            play_footstep(run, get_ball_point(sp.xb, sp.vm.nbs, r, sp.map_from_uball(ub)), dog,
                          0 if cue >> c & 1 else 1, not prints)
    if cue >> 0x1B & 1:
        import scenebeh._engine as E
        play_footstep(run, (E.get_draw_point(sp.s)[0], r[3]), dog, 2, not prints)
