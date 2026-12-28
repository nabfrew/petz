"""AlpoSprite::PlayFoleySound and the other exe sound / surface helpers the toy DLL code calls
(mirror: faithful/toybeh/_foley.js).

PlayFoleySound(EFoleySound kind, EFlavor flavor) (vslot 0x2AC) 0x00522EC0 plays from the global
sound bank AlpoSprite::s_Sound 0x006430B0 (`\\Art\\AutoBuild\\Sounds_Global.txt`, loaded on the
first call; s_SoundInit 0x00643238).  Toys call it from DoDefaultPhysics (kind 4, flavor -1) and
from their own PlayFoleySound overrides.  A toy's own sounds (its Sounds_<base>.txt) go through
PlaySoundIndex (vslot 0x2A8) instead.

Logging: a toy-bank sound is run.sound(t, idx, loop, vol, a, b) (PlaySoundIndex's arguments); a
global-bank sound (s_Sound.XSoundPlay) is run.event(t, 'sound_global', idx); XSoundStopAll is
run.event(t, 'sound_stop_all').
"""
import os
import sys

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if HERE not in sys.path:
    sys.path.append(HERE)
from scenebeh._engine import cdiv, cmod, get_draw_point  # noqa: E402


# ----------------------------------------------------------------------------- sounds
def play_sound_index(run, t, idx, loop=False, vol=100, a=0, b=0):
    """AlpoSprite::PlaySoundIndex(int, bool, int, int, int) (vslot 0x2A8) 0x00522E60: the toy's
    own XSound bank (+0, loaded by InitToyResources from Sounds_<base>.txt).  No rand()."""
    run.sound(t, idx, loop, vol, a, b)


def _global(run, t, idx):
    """s_Sound.XSoundPlay(idx, this+8, 0) (PlayFoleySound_play 0x00523426)."""
    run.event(t, 'sound_global', idx)


def _sound_init(run):
    """`if (!s_SoundInit) s_SoundInit = s_Sound.XSoundInit("...Sounds_Global.txt")` at the top
    of PlayFoleySound.  s_SoundInit is process-global: the first default PlayFoleySound of the
    session, any toy's in any area, sets it and nothing clears it (its 3 references are here and in
    PlaySurfaceContactSound); a run on its own is its own process.  XSoundInit is assumed to succeed."""
    (getattr(run, 'session', None) or run).alpo_sound_init = True


# ----------------------------------------------------------------------------- area queries
# DownloadArea ctor 0x00528800: the ESurface -> surface-adjective table at +0x8CC (16 ints).  No
# area DLL writes it (searched for [reg+0x8CC..0x908] stores in every Area/*.env).
SURFACE_TABLE = (0, 1, 2, 0, 0, 0, 5, 0, 0, 0, 0, 1, 3, 0, 0, 0)


def _clamp_point(run, x, y):
    """The clamp DownloadArea::GetSurfaceAt 0x00528980 applies: x into [pp.l, pp.r], y into
    [pp.t, pp.b], then the right / bottom edge moved in by one."""
    L, T, R, B = run.surface.pp
    x = min(max(x, L), R)
    y = min(max(y, T), B)
    if x == R:
        x -= 1
    if y == B:
        y -= 1
    return x, y


def surface_at(run, x, y):
    """area vslot 0x64 GetSurfaceAt: DownloadArea 0x00528980 the SurfaceMap cell (+0x8C8);
    Area 0x00526F00 returns 0."""
    if run.surface is None:
        return 0
    x, y = _clamp_point(run, x, y)
    srf = run.surface.srf
    c = srf['cellSize']
    return srf['map'][cdiv(y, c) * srf['cols'] + cdiv(x, c)]


def surface_adj_at(run, x, y):
    """area vslot 0x68 GetSurfaceAdjAt: DownloadArea 0x005291A0 maps GetSurfaceAt through the
    +0x8CC table: 3 -> 0, 1/2/4 -> 1, 5 -> 2, else 3.  Area 0x00526F10 returns 3."""
    if run.surface is None:
        return 3
    k = SURFACE_TABLE[surface_at(run, x, y)]
    if k == 3:
        return 0
    if k in (1, 2, 4):
        return 1
    return 2 if k == 5 else 3


def horizon_at(run, x, y):
    """area vslot 0x6C GetHorizonAt: DownloadArea 0x00528A30 x clamped into [pp.l, pp.r] (r ->
    r - 1), the SurfaceMap horizon of its column; Area 0x00526F20 returns 0."""
    if run.surface is None:
        return 0
    L, _, R, _ = run.surface.pp
    x = min(max(x, L), R)
    if x == R:
        x -= 1
    return run.surface.srf['horizon'][cdiv(x, run.surface.srf['cellSize'])]


def smooth_horizon_at(run):
    """area vslot 0x74 GetSmoothHorizonAt (the point is not read): DownloadArea 0x00528B50 = its
    SurfaceMap +4, computed once by SurfaceMap::ComputeSmoothHorizon 0x00567740: the sum of the
    `cols` (+0x10) column horizons divided by cols, both unsigned (a -1 column wraps the sum);
    Area 0x00526F40 returns 0."""
    if run.surface is None:
        return 0
    srf = run.surface.srf
    n = srf['cols']
    if n == 0:
        return 0
    tot = sum(srf['horizon'][:n]) & 0xFFFFFFFF
    v = tot // n
    return v - (1 << 32) if v & 0x80000000 else v


# Area DLL overrides of vslot 0xA4 GetWorldBoundary: Area::GetWorldBoundary, then (left, top,
# right) added: Beach 0x10002C90, South Seas Island 0x10001B80, Arabia 0x10001760, Snow Scene
# 0x10002FD0, Gypsy Circus 0x100032D0, Adoption Center 0x10001CC0 (vtable 0x100035A8), Back Yard
# 0x100023A0 (vtable 0x10005F68): top -= 1000; Wild West 0x10003720: left -= 200, top -= 1000,
# right += 200.  Family Room, Kitchen, the closets and the Trn scenes keep Area's.
WORLD_GROW = {'Beach': (0, -1000, 0), 'South_Seas_Island': (0, -1000, 0), 'Arabia': (0, -1000, 0),
              'Snow_Scene': (0, -1000, 0), 'Gypsy_Circus': (0, -1000, 0),
              'Adoption_Center': (0, -1000, 0), 'Back_Yard': (0, -1000, 0),
              'Wild_West': (-200, -1000, 200)}


def world_boundary(run):
    """area vslot 0xA4 GetWorldBoundary: Area 0x00527C50 = the playpen grown by 200 on each side,
    then the Area DLL's override (WORLD_GROW).  No current area yet (a session's start: the areas fill or load
    themselves in Oberon::InitOberon): g_ShlGlobals+0x2AC (0x005225A7), which is the whole screen then
    (tools/oberon.py `screen`)."""
    L, T, R, B = run.playpen
    ob = getattr(run, 'session', None)
    if ob is not None and ob.current is None:
        return list(ob.start_rect)
    dl, dt, dr = WORLD_GROW.get(run.name, (0, 0, 0))
    if getattr(run, 'user', None) is not None:       # Area_Editor's, or an area of the exe
        dl, dt, dr = run.user.grow
    return [L - 200 + dl, T - 200 + dt, R + 200 + dr, B + 200]


def clip_to_playpen(run, t, bounds=None):
    """AlpoSprite::ClipToPlaypen (vslot 0x20C) 0x00522540, the tail of SetDrawRect / SetDrawPoint:
    when GetClipable (+0x3665, ctor 1) and the host is an Area, shift (not resize) the draw rect
    into the current area's GetWorldBoundary: right, bottom, left, top in that order.  When it
    moved, the grab rect (GetGrabRect: +0x3BB4, else the draw rect as it was) is moved by the
    change of the rect's centre and stored with SetGrabRect (vslot 0x230 -> +0x3BB4).  A sprite a
    pet holds (its host is the pet: tools/hold.py) or a toy hosts (vars['host_toy']: a box, the
    Wicker Basket and the pet in it) is not clipped.
    `bounds`: the case (g_Case_ptr) is clipped into g_ShlGlobals+0x2AC instead.
    PORT: any other host is taken to be an Area (the scene or the Crib).
    A toy class overriding vslot 0x20C (the Auto-Rolling Ball) has a clip_override method: every
    caller (SetDrawRect, SetDrawPoint, RunClicksDropped, ...) goes through the vtable, so it runs
    instead."""
    ov = getattr(getattr(run, 'beh', {}).get(t.get('id')), 'clip_override', None)
    if ov is not None:
        ov(run, t)
        return
    v = t['vars']
    if not v.get('clipable', True) or v.get('host_pet') is not None or v.get('host_toy') is not None or v.get('in_case'):
        return                                                # 0x00522580: only with an Area for a host
    bl, bt, br, bb = bounds or world_boundary(run)
    r = list(t['rect'])
    g = v.get('s3BB4', [0, 0, 0, 0])
    grab = list(t['rect']) if not any(g) else list(g)
    cx0, cy0 = cdiv(r[0] + r[2], 2), cdiv(r[1] + r[3], 2)
    moved = False
    if r[2] > br:
        d = br - r[2]
        r[0] += d
        r[2] += d
        moved = True
    if r[3] > bb:
        d = bb - r[3]
        r[1] += d
        r[3] += d
        moved = True
    if r[0] < bl:
        d = bl - r[0]
        r[0] += d
        r[2] += d
        moved = True
    if r[1] < bt:
        d = bt - r[1]
        r[1] += d
        r[3] += d
        moved = True
    if not moved:
        return
    t['rect'] = r
    v['moved'] = True                                         # 0x005226C7, then SetDirty(true) 0x005226D9
    if v.get('host_pet') is None:
        t['xs_dirty'] = t['xs_whole'] = True
    if any(grab):
        dx = cdiv(r[0] + r[2], 2) - cx0
        dy = cdiv(r[1] + r[3], 2) - cy0
        v['s3BB4'] = [grab[0] + dx, grab[1] + dy, grab[2] + dx, grab[3] + dy]


def set_draw_rect(run, t, r, clip=True):
    """AlpoSprite::SetDrawRect (vslot 0x2C) 0x005221C0: clears the grab rect +0x3BB4, sets the
    rect, SetDirty, ClipToPlaypen."""
    t['vars']['moved'] = True                                 # +0x3BD0
    t['vars']['s3BB4'] = [0, 0, 0, 0]
    t['rect'] = list(r)
    import hold
    hold.hosted_set_dirty(run, t, True)                       # AlpoSprite::SetDirty 0x00521E90: to its host sprite
    if clip:                                                  # (not while it has no host yet)
        clip_to_playpen(run, t)


# ----------------------------------------------------------------------------- foley
def play_surface_contact_sound(run, t):
    """AlpoSprite::PlaySurfaceContactSound (vslot 0x2B0) 0x00523500: nothing before s_SoundInit;
    else by the current area's GetSurfaceAdjAt(GetDrawPoint()): 0 -> global 0x4F + rand()%7,
    1 or 2 -> 0x48 + rand()%7, else nothing (no draw)."""
    if not getattr(getattr(run, 'session', None) or run, 'alpo_sound_init', False):
        return
    x, y = get_draw_point(t)
    k = surface_adj_at(run, x, y)
    if k == 0:
        _global(run, t, cmod(run.rand() >> 2, 7) + 0x4F)
    elif 0 < k <= 2:
        _global(run, t, cmod(run.rand() >> 2, 7) + 0x48)


# (flavor group, kind) -> (modulus, base): one rand() per call, sound = base + (rand()>>2) % n.
# Flavor groups (byte table 0x00523450 over flavor - 8, targets 0x0052343C).
_F8 = {0: (3, 0x2A), 1: (3, 0x1D), 2: (6, 10), 3: (8, 0x32), 4: (3, 0x1D)}          # 0x00523460
_F10 = {0: (4, 0x23), 1: (7, 0x10), 2: (5, 0), 3: (2, 0x30), 4: (7, 0x10)}          # 0x00523474
_F11 = {0: (3, 0x2D), 1: (3, 0x20), 2: (6, 10), 3: (4, 0x3A), 4: (3, 0x20)}         # 0x00523488
_F13 = {0: (3, 0x27), 1: (3, 0x17), 2: (5, 5), 3: (2, 0x32), 4: (3, 0x17)}          # 0x0052349C
_GROUP = {8: _F8, 10: _F10, 17: _F10, 19: _F10, 21: _F10,
          11: _F11, 12: _F11, 23: _F11, 13: _F13}
# every other flavor (table 0x005234E4 / 0x005234B0): kinds 0..4 and 15..21
_FDEF = {0: (2, 0x1A), 1: (2, 0x1A), 2: (2, 0x1A), 3: (2, 0x30), 4: (2, 0x1A),
         15: (None, 0x3E), 16: (None, 0x3F), 17: (4, 0x41), 18: (None, 0x40),
         19: (None, 0x45), 20: (None, 0x46), 21: (None, 0x47)}


def play_foley_sound(run, t, kind, flavor):
    """AlpoSprite::PlayFoleySound(EFoleySound, EFlavor) (vslot 0x2AC) 0x00522EC0.
      - s_SoundInit (_sound_init);
      - kind 1: PlaySurfaceContactSound (vslot 0x2B0) first (it may draw a rand());
      - flavor -1 -> GetAdjValue(7) (vslot 0x18C);
      - the flavor group's kind entry: one rand() (except the fixed sounds), a global sound;
        kinds 17 and 18 of the default group stop every sound first (XSoundStopAll 0x00467D50);
        kinds without an entry play nothing and draw nothing."""
    _sound_init(run)
    if kind == 1:
        play_surface_contact_sound(run, t)                    # vslot 0x2B0
    if flavor == -1:
        flavor = t['vars']['adj'][7]                          # vslot 0x18C
    table = _GROUP.get(flavor, _FDEF)
    e = table.get(kind)
    if e is None:
        return
    n, base = e
    if table is _FDEF and kind in (17, 18):
        run.event(t, 'sound_stop_all')
    if n is None:
        _global(run, t, base)
    else:
        _global(run, t, cmod(run.rand() >> 2, n) + base)
