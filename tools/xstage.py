#!/usr/bin/env python3
"""XStage (g_Stage 0x00640E30): the original's dirty-rect compositor (faithful/xstage.js).

The frame (docs/reverse-engineering/architecture_exe.md "Per-frame tick"): Oberon::Run 0x0054A260 ends with
Host::FixZOrder, GetHostList(area, Match(), 0x10) into Oberon+0x58 (0x0054B930: the area's own
children in host order, the port's run.area) and XStage::DrawSprites 0x00469830 on that list.

Ports (XDrawPort, 8-bit, the shell rect; XStage::InitStage 0x004691F0):
  +4   tile port: the area's background (XStage::LoadTilePort 0x004693D0, which sets +0x10)
  +8   save port: the background plus the stacked sprites (XSprite +0x136)
  +0xC the stage's draw port: the save port plus the other sprites, the frame being composed
  XDrawPort::theirScreenDrawPort 0x0063B428: the window; it gets only the dirty rects (+0x48)
Regions (XRegion, tools/xregion.py, RealAppend's merging):
  +0x14 dirty in the save port, +0x48 dirty on screen (redrawn and blitted), +0x7C the rects
  restored from the port underneath (tile -> save, then save -> draw port)
Flags: +0x10 full redraw requested (ctor 0x00468F50, LoadTilePort), +0x11 full redraw of the
screen pass (ctor, FillStage 0x004693A0, set from +0x10), +0xB0 fill colour 0xF4 and +0xB4 fill
instead of copy (the screen saver without a wallpaper: tools/exeareas.py).  Then the draw port gets the colour
and never the save port, so a stacked sprite is not to be seen there [ORIG-BUG OB-461].  In mode 3 (the Desktop) the save port is a
picture of the screen (fill_stage) and there is no tile: what a stacked sprite has drawn into it is never taken
out again [ORIG-BUG OB-460].

A sprite's stage fields (XSprite ctor 0x00468080), kept on the sprite dict:
  +0x136 'stacked'     drawn into the save port, behind everything else
  +0x137 'xs_dirty'    SetDirty(true): its regions go into the stage's
  +0x138 'xs_always'   drawn whole whenever any of it is redrawn (ScriptSprite::LoadScripts
                       0x004584C0 sets it: every pet; Yarn Ball's InitToyExtraCode)
  +0x13C 'xs_whole'    SetDirty(any): its rect goes into its new region and it is drawn whole
  +0x13D 'xs_erase'    1 (ctor): its regions are restored from the port underneath before the
                       redraw; Sprite_Prop::InitProp 0x00563E10 clears it (Beach's wave sets it
                       again, Sprite_Wave::Start 0x10001B91): a prop whose new frame leaves
                       pixels of the old one uncovered keeps them on screen
  +0x140 rect, +0x150 the rect last drawn ('xs'['old']), +0x160 new region, +0x194 old region
XSprite::SetDirty(bool) 0x0045D300: +0x137 = b, +0x13C = 1.  Every writer of +0x140 in the exe and
the DLLs calls it (XSprite / AlpoSprite SetDrawRect 0x0045D140 / 0x005221C0, SetDrawPoint
0x0045D1C0 / 0x00522220, SetHoldPoint, Gypsy Circus 0x10003F0F), so the port marks a sprite whose
rect changed dirty (`set_dirty`, also called where the original calls SetDrawRect without a rect
change: UpdateFilmstripAndRect, a pet's SetDrawRect every frame).  A sprite whose image changes
without one (Filmstrip::JumpCut alone) is not redrawn until something dirty overlaps it: the port
logs those in `XStage.undirtied` and leaves them, as the original does.

    python tools/xstage.py SCENE [--ticks N] [--seed S]   frames whose screen differs from the
                                                           whole composition, per tick
    python tools/xstage.py --fixtures [--only TEXT]       the same for every sceneanim / petsprite
                                                           fixture case (screen md5s, rand() states)
"""
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.append(HERE)
import scene as S  # noqa: E402
import textdraw as TD  # noqa: E402
from xregion import XRegion  # noqa: E402

ZERO = (0, 0, 0, 0)
FILL = 0xF4                              # +0xB0


def nonzero(r):
    """XTRect's emptiness test in XStage::Draw / 0x00455FD0: any coordinate non-zero."""
    return bool(r[0] or r[1] or r[2] or r[3])


def sprite_xs(p):
    """The XSprite ctor 0x00468080's stage fields: +0x150 = 0, the regions +0x160 / +0x194 (merge
    threshold 2000), +0x137 / +0x13C = 0, +0x13D = 1 (keys absent = the ctor's values)."""
    xs = p.get('xs')
    if xs is None:
        xs = p['xs'] = {'old': ZERO, 'newreg': XRegion(), 'oldreg': XRegion(), 'sig': None}
    return xs


def set_dirty_rect(p, rect, b=True):
    """AlpoSprite::SetDirty(rect, b) 0x00520890 (vslot 0x48; a hosted sprite forwards it to its host:
    not modelled) = XSprite::SetDirty(rect, b) 0x0045D330: b -> +0x137 = 1; the rect into the new
    region +0x160 (redrawn with the sprite at the next DrawSprites)."""
    if b:
        p['xs_dirty'] = True
    sprite_xs(p)['newreg'].real_append(list(rect))


def set_dirty(p, b=True):
    """XSprite::SetDirty(bool) 0x0045D300 (vslot 0x4C): b -> +0x137 = 1; +0x13C = 1 either way.
    (AlpoSprite::SetDirty 0x00521E90 passes it to the host sprite instead when the sprite is hosted
    by another sprite: the case's door and the pets inside it, see XStage.draw_sprites.)"""
    if b:
        p['xs_dirty'] = True
    p['xs_whole'] = True


def appearance(p):
    """What the sprite's Draw would show besides its rect (for the undirtied-change log and the
    case stand-in): the filmstrip and frame, a toy Draw override's items, the case's draw ops."""
    if p.get('pet_draw'):
        return None
    if p.get('case_draw'):
        out = []
        for op in p['case_draw']():
            if op[0] == 'frame':
                out.append(('frame', id(op[1]), op[2], tuple(op[3])))
            elif op[0] == 'clipframe':
                out.append(('clipframe', id(op[1]), op[2], tuple(op[3])))
            elif op[0] == 'pet':
                out.append(('pet', op[1]['id'], tuple(op[1]['rect']), op[1]['frame'],
                            op[1]['pet'].vm.nbs['frame'] if op[1].get('pet') else None))
            elif op[0] == 'text':
                out.append(('text', op[1]['text'], tuple(op[1]['rect'])))
            elif op[0] == 'fill':
                out.append(('fill', tuple(op[1]), op[2]))
        return tuple(out)
    if p.get('toy_draw') and p.get('strip') is not None and p['frame'] >= 0:
        # the items' strips can be made per draw (the clock's turned hands): by content
        # (a ('pet', sprite) item: the Wicker Basket's pet, by its rect and frame)
        return tuple(('pet', it[1]['id'], tuple(it[1]['rect']), it[1]['frame']) if it[0] == 'pet' else
                     tuple(it[:4]) if it[0] == 'curve' else
                     ('thread', tuple(map(tuple, it[1]['pts'])), it[1]['phase']) if it[0] == 'thread' else
                     ('text', it[1]['text'], tuple(it[1]['rect'])) if it[0] == 'text' else
                     (hash(tuple(bytes(r) for r in it[0].rows(it[1])[2])), it[2], it[3]) for it in p['toy_draw']())
    return (id(p.get('strip')), p['frame'])


def script_vm(p):
    """The ScriptSprite VM of a sprite drawn from ballz (a pet, a mouse, a ToySprite3D), else None."""
    for k in ('pet', 'ballz', 'mouse_obj'):
        vm = getattr(p.get(k), 'vm', None)
        if vm is not None:
            return vm
    return None


def set_clean(p):
    """XSprite::SetClean 0x00468460 (vslot 0x50, the end of every XStage::Draw): +0x137 = +0x13C
    = 0, +0x150 = the rect, the new region copied into the old one and emptied.  A ScriptSprite's
    (0x00459260) then calls AdvanceToNextBallState(true) (vslot 0x120): the current BallState is the one
    just drawn before the next frame's states touch the next one, and PopScript's own advance is skipped
    (+0x2D49).  A pet drawn by its host (the door, DrawStacked) is not SetClean'd."""
    xs = sprite_xs(p)
    p['xs_dirty'] = p['xs_whole'] = False
    xs['old'] = tuple(p['rect'])
    xs['oldreg'].copy_from(xs['newreg'])
    xs['newreg'].clear()
    xs['sig'] = appearance(p)
    vm = script_vm(p)
    if vm is not None:
        vm.advance_to_next_ball_state(True)


def intersect(b, R):
    """XStage::Draw's clip 0x0046ACA8..0x0046AD1C: b and R overlap (half-open) -> the
    intersection, else XTRect_SetEmpty (0, 0, 0, 0)."""
    if b[0] < R[2] and b[1] < R[3] and b[2] > R[0] and b[3] > R[1]:
        return (max(b[0], R[0]), max(b[1], R[1]), min(b[2], R[2]), min(b[3], R[3]))
    return ZERO


def copy_rect(src, dst, r):
    """XDrawPort::XCopyBits 0x004132E0 (same rect in both ports, no transparency), clipped to the
    ports."""
    l, t, rr, b = max(r[0], 0), max(r[1], 0), min(r[2], S.W), min(r[3], S.H)
    if l >= rr:
        return
    for y in range(t, b):
        o = y * S.W
        dst[o + l:o + rr] = src[o + l:o + rr]


def fill_rect(dst, r, c):
    """XDrawPort::XFillRect, clipped to the port."""
    l, t, rr, b = max(r[0], 0), max(r[1], 0), min(r[2], S.W), min(r[3], S.H)
    if l < rr:
        for y in range(t, b):
            dst[y * S.W + l:y * S.W + rr] = bytes([c]) * (rr - l)


class XStage:
    """The stage of one SceneRun (stage='dirty')."""

    def __init__(self, tile, playpen):
        self.tile = bytes(tile)              # +4 (None: XStage::KillTilePort)
        self.fB4 = False
        self.mode = 2                        # g_ShlGlobals+0x274
        self.save = bytearray(S.W * S.H)     # +8 (contents before the first full redraw: unused)
        self.port = bytearray(S.W * S.H)     # +0xC
        self.screen = bytearray(S.W * S.H)   # XDrawPort::theirScreenDrawPort
        self.r14 = XRegion()
        self.r48 = XRegion()
        self.r7C = XRegion()
        self.f10 = True                      # ctor 0x00468F50 +0x10 = 1; LoadTilePort +0x10 = 1
        self.f11 = True                      # ctor +0x11 = 1
        self.playpen = tuple(playpen)        # g_ShlGlobals+0x2AC
        self.last = []                       # the list the last DrawSprites drew
        self.fixed = []                      # sprites FixStage'd since (Area::RemAlpoExtraCode)
        self.undirtied = []                  # (tick, id): image changed without SetDirty
        self.tick = 0

    # -- the areas inside the exe (tools/exeareas.py) ----------------------------------------
    def resize(self, playpen):
        """The window has another size (CShlGlobals::SetShlRect 0x00453CE0: theirScreenDrawPort's; the other two ports are the
        screen's size and stay): all of it is drawn again."""
        self.playpen = tuple(playpen)
        self.save, self.port, self.screen = (bytearray(S.W * S.H) for _ in range(3))
        self.f10 = self.f11 = True

    def fill_stage(self, mode, picture=None):
        """XStage::FillStage 0x004693A0: the whole screen again; mode 3: the screen as it is (`picture`) into the
        save port."""
        self.f11 = True
        if mode == 3:
            self.save[:] = picture

    def kill_tile_port(self):
        """XStage::KillTilePort 0x00469560."""
        self.tile = None
        self.last = []
        self.fixed = []

    def fill_save_port(self, rc):
        """XStage::FillSavePort 0x00469760."""
        if self.tile is not None and not self.fB4:
            copy_rect(self.tile, self.save, rc)      # XStage::CopyTilePort 0x00469580
        elif self.mode != 3:
            fill_rect(self.save, rc, FILL)

    def copy_save_port(self, rc):
        """XStage::CopySavePort 0x00469710."""
        if self.fB4:
            fill_rect(self.port, rc, FILL)
        else:
            copy_rect(self.save, self.port, rc)

    # -- the sprite's side ------------------------------------------------------------------
    def fix_stage(self, p):
        """XSprite::FixStage 0x00468570, from Area::RemAlpoExtraCode 0x005286B0 (a sprite leaving
        the current area): its last-drawn rect +0x150 and old region go into the stage's +0x48
        (+0x14 when stacked); +0x150 and both regions are zeroed."""
        xs = sprite_xs(p)
        reg = self.r14 if p.get('stacked') else self.r48
        reg.real_append(xs['old'])
        for rc in xs['oldreg'].rect_list():
            reg.real_append(rc)
        xs['old'] = ZERO
        xs['oldreg'].clear()
        xs['newreg'].clear()
        self.fixed.append(p)

    def draw(self, p, port, region, st):
        """XStage::Draw 0x0046ABA0: the bounds are the rect (when non-zero) united with the new
        region's bound +0x17C.  +0x13C: drawn whole (clip = bounds).  Else per region rect that
        overlaps the bounds: whole when +0x138 is set or the overlap is the whole bounds (then
        done), else clipped to the overlap.  SetClean (vslot 0x50) last."""
        xs = sprite_xs(p)
        r = tuple(p['rect'])
        b = r if nonzero(r) else ZERO
        nb = xs['newreg'].bound
        if nonzero(nb):
            b = (min(b[0], nb[0]), min(b[1], nb[1]), max(b[2], nb[2]), max(b[3], nb[3])) if nonzero(b) else nb
        if p.get('xs_whole'):
            self.draw_clipped(port, p, b, st)
            set_clean(p)
            return
        for R in region.rect_list():
            c = intersect(b, R)
            if nonzero(c):
                if p.get('xs_always') or c == b:
                    self.draw_clipped(port, p, b, st)
                    break
                self.draw_clipped(port, p, c, st)
        set_clean(p)

    def draw_clipped(self, port, p, clip, st):
        """The sprite's Draw (vslot 0x74: AlpoSprite::Draw 0x00526550, ScriptSprite::Draw, the DLL
        overrides) with clip rect `clip`: the port's draw_sprite into a copy, then the clip copied
        back.  The draw always runs (a pet's renderer draws rand() for its whiskers).  A pet's
        Draw (PetSprite::Draw 0x0054EEB0 -> ScriptSprite::Draw 0x0045C730) ignores the clip: it
        draws at its rect, unclipped (XBallz::DisplayBallzFrame 0x0042E810)."""
        if p.get('pet_draw') or p.get('shelf'):
            # the Gypsy Circus wagon shelves' Draw 0x10002050 draws each hosted toy with
            # ToySprite::DrawAwayFrameTo 0x00568080: clip = its own draw rect
            S.draw_sprite(port, p, st)
            return
        if p.get('case_draw'):
            # Sprite_Case::Draw 0x0055F200 / Sprite_Adpt::Draw 0x0055A550 (`own_dirty`): only the first frame, their
            # own (AlpoSprite::Draw, 0x0055F265 / 0x0055A582), through the clip; the buttons, icons and shelf toys in
            # their own rects, the door (DrawStacked, 0x0055F57F / 0x0055A7E3) in its; the pets inside through their
            # own Draw (no clip): so a pet drawn again for another clip never comes to lie over the door
            for i, op in enumerate(p['case_draw']()):
                if op[0] == 'frame' and i and p.get('own_dirty'):
                    S.blit(port, op[1], op[2], op[3][0], op[3][1])
                elif op[0] == 'frame':
                    tmp = bytearray(port)
                    S.blit(tmp, op[1], op[2], op[3][0], op[3][1])
                    copy_rect(tmp, port, clip)
                elif op[0] == 'clipframe':
                    # Sprite_TClo / CClo::Draw 0x005669E0: drawn when `where` overlaps Draw's
                    # clip, clipped by its own rect (tools/closet.py)
                    w = op[3]
                    if w[0] < clip[2] and w[1] < clip[3] and clip[0] < w[2] and clip[1] < w[3]:
                        S.blit_clip(port, op[1], op[2], w[0], w[1], op[4])
                elif op[0] == 'pet':
                    S.draw_sprite(port, op[1], st)
                elif op[0] == 'text':                # XDrawText knows no clip but its rect
                    TD.draw_call(port, op[1])
                elif op[0] == 'fill':                # XFillRect (BannerSprite::Draw ignores the clip)
                    TD.fill_rect(port, op[1], op[2])
            return
        for strip, fi, x, y, own in S.sprite_items(p, st):
            if strip == 'pet':                       # the Wicker Basket's pet: its own Draw (no clip)
                S.draw_sprite(port, fi, st)
            elif strip == 'curve':                   # XDrawCurveHack 0x0043E2F0: no clip
                S.draw_curve(port, fi, x, y)
            elif strip == 'thread':                  # the Yarn Ball's: Draw's clip only gates it
                S.draw_thread(port, fi, clip)
            elif strip == 'text':                    # XDrawText 0x00414CF0: no clip but its rect
                TD.draw_call(port, fi)
            elif own:                                # DrawFilmstripImage(.., where, clip = where)
                S.blit(port, strip, fi, x, y)
            else:                                    # DrawFilmstripImage(.., rect, Draw's clip)
                tmp = bytearray(port)
                S.blit(tmp, strip, fi, x, y)
                copy_rect(tmp, port, clip)

    # -- DrawSprites ------------------------------------------------------------------------
    def draw_sprites(self, order, st, tick=0):
        """XStage::DrawSprites 0x00469830 on the area's list (after FixZOrder)."""
        self.tick = tick
        # the sprites that left the area since the last frame without the port's move_to_crib
        # (toys that delete themselves): Host::RemAlpo -> Area::RemAlpoExtraCode -> FixStage
        for p in self.last:
            if not any(q is p for q in order) and not any(q is p for q in self.fixed):
                self.fix_stage(p)
        self.fixed = []
        self.last = list(order)
        # 0x0046983E: the draw port's SetOrigin(128, 128): `port` is its window (render_ballz.StagePort)
        for p in order:                                          # 0x0046985D
            xs = sprite_xs(p)
            r = tuple(p['rect'])
            sig = appearance(p)
            if r != xs['old'] and not (p.get('xs_dirty') and p.get('xs_whole')):
                set_dirty(p)          # every +0x140 writer calls SetDirty(true) (see the docstring):
                #                       +0x13C too when only SetDirty(rect / region) set +0x137
            if p.get('case_draw'):
                own = p.get('own_dirty')
                if own is not None:       # the case, the adoption board: every SetDirty is made where the original's is,
                    own = own()           # but for a shelf slot filled or emptied (Host::AddAlpo / RemAlpo)
                    if own != xs.get('own', own):
                        set_dirty(p)
                    xs['own'] = own
                elif sig != xs['sig'] and not p.get('xs_whole'):   # PORT: the other `case_draw` sprites, as a whole
                    set_dirty(p)
            elif p.get('toy_draw'):
                # a pet a toy hosts (the Wicker Basket): its SetDirty forwarded the same way
                for q in p.get('vars', {}).get('hosted') or ():
                    if q is not None and 'pet' in q and nonzero(q['rect']):
                        set_dirty_rect(p, q['rect'])
            if not p.get('xs_dirty') and sig is not None and xs['sig'] is not None and sig != xs['sig']:
                self.undirtied.append((tick, p['id']))
            if r != xs['old']:
                xs['oldreg'].real_append(xs['old'])
            if p.get('xs_always') or p.get('xs_whole'):
                xs['newreg'].real_append(r)
        full_save = self.f10
        if self.f10:                                             # 0x004698E2
            self.f11 = True
            self.f10 = False
            for reg in (self.r14, self.r7C):
                reg.clear()
                reg.real_append((0, 0, S.W, S.H))                # the save port's GetBounds
        else:
            self.r7C.clear()
            for p in order:                                      # 0x0046998A
                if p.get('xs_dirty') and p.get('stacked'):
                    xs = p['xs']
                    for reg in (xs['oldreg'], xs['newreg']):
                        for rc in reg.rect_list():
                            self.r14.real_append(rc)
                    if p.get('xs_erase', True):
                        for reg in (xs['oldreg'], xs['newreg']):
                            for rc in reg.rect_list():
                                self.r7C.real_append(rc)
        if self.r14.count:                                       # 0x00469AAA
            for rc in self.r7C.rect_list():
                self.fill_save_port(rc)
            for p in order:
                if p.get('stacked'):
                    self.draw(p, self.save, self.r14, st)
        if self.f11:                                             # 0x00469BAA
            self.f11 = False
            for reg in (self.r48, self.r7C):
                reg.clear()
                reg.real_append(self.playpen)
        else:
            for rc in self.r14.rect_list():                      # 0x00469C1E
                self.r48.real_append(rc)
            self.r7C.clear()
            for rc in self.r48.rect_list():
                self.r7C.real_append(rc)
            for p in order:                                      # 0x00469CAB
                if p.get('xs_dirty'):
                    xs = p['xs']
                    for reg in (xs['oldreg'], xs['newreg']):
                        for rc in reg.rect_list():
                            self.r48.real_append(rc)
                    if p.get('xs_erase', True):
                        for reg in (xs['oldreg'], xs['newreg']):
                            for rc in reg.rect_list():
                                self.r7C.real_append(rc)
        if self.r48.count:                                       # 0x00469DCF
            for rc in self.r7C.rect_list():
                self.copy_save_port(rc)
            for p in order:
                if not p.get('stacked'):
                    self.draw(p, self.port, self.r48, st)
            for rc in self.r48.rect_list():                      # XCopyBits -> the screen
                copy_rect(self.port, self.screen, rc)
        self.r14.clear()                                         # 0x00469F36
        self.r48.clear()
        return full_save


def diff_count(a, b):
    """Pixels that differ between two ports."""
    import numpy as np
    return int(np.count_nonzero(np.frombuffer(bytes(a), np.uint8) != np.frombuffer(bytes(b), np.uint8)))


def check(make, ticks=200, verbose=True, before_step=None):
    """Run the same case twice in lockstep, stage='dirty' and stage='full' (make(stage) builds the
    SceneRun), and compare each frame's screen (the window after DrawSprites) with the whole
    composition of the same moment.  The two runs stay identical while the dirty path draws every
    pet once a frame, as the whole composition does (their whiskers draw rand()); the rand() states
    are compared too.  -> [(tick, differing pixels, rng equal)] for the frames that differ."""
    rd, rf = make('dirty'), make('full')
    out = []
    for _ in range(ticks):
        for r in (rd, rf):
            if before_step:
                before_step(r)
            r.step()
        same_rng = rd.rng.s == rf.rng.s
        if rd.screen != rf.screen or not same_rng:
            n = diff_count(rd.screen, rf.screen)
            out.append((rd.tick, n, same_rng))
            if verbose:
                print('tick %d: %d pixels differ%s' % (rd.tick, n, '' if same_rng else ', rand() state differs'))
    if verbose and rd.xstage.undirtied:
        print('undirtied image changes (tick, sprite):', rd.xstage.undirtied[:20],
              '...' if len(rd.xstage.undirtied) > 20 else '')
    return out


def compare_fixtures(only=None, pets=True):
    """Every fixture case of tools/gen_sceneanim_fixtures.py and tools/gen_petsprite_fixtures.py
    run with stage='dirty' and stage='full': the frames whose screens (md5) or rand() states differ.
    -> [(case name, [(tick, rand() equal)])]"""
    import importlib
    import gen_sceneanim_fixtures as GA
    import gen_petsprite_fixtures as GP
    pal = S.P.game_palette('8bpp')
    it = S.P.build_itable(pal)
    jobs = []
    for sub in ('scenebeh', 'toybeh'):
        for fn in sorted(os.listdir(os.path.join(HERE, sub))):
            if not fn.endswith('.py') or fn.startswith('_'):
                continue
            mod = importlib.import_module(sub + '.' + fn[:-3])
            if sub == 'scenebeh':
                for c in getattr(mod, 'FIXTURES', [{}]):
                    jobs.append(('anim', fn[:-3], c, '%s %s' % (fn[:-3], c.get('name', 'default'))))
            else:
                for c in getattr(mod, 'FIXTURES', []):
                    jobs.append(('anim', c['scene'], c, '%s toy %s: %s' % (c['scene'], fn[:-3], c.get('name', 'default'))))
    if pets:
        jobs += [('pet', None, c, c[0]) for c in GP.CASES]
    out = []
    for kind, scene, c, name in jobs:
        if only and only not in name:
            continue
        if kind == 'anim':
            d, f = (GA.run_case(scene, dict(c, fullname=name), pal, it, stage=st) for st in ('dirty', 'full'))
        else:
            d, f = (GP.run_case(*c, pal=pal, it=it, stage=st) for st in ('dirty', 'full'))
        bad = [(td.get('screen') and i + 1, td['rng'] == tf['rng'])
               for i, (td, tf) in enumerate(zip(d['ticks'], f['ticks']))
               if td['screen'] != tf['screen'] or td['rng'] != tf['rng']]
        print('%-60s %4d ticks: %s' % (name, len(d['ticks']), 'same' if not bad else
                                         '%d frames differ from tick %d' % (len(bad), bad[0][0])), flush=True)
        out.append((name, bad))
    return out


def main(argv):
    import argparse
    ap = argparse.ArgumentParser()
    ap.add_argument('scene', nargs='?')
    ap.add_argument('--ticks', type=int, default=200)
    ap.add_argument('--seed', type=int, default=1)
    ap.add_argument('--fixtures', action='store_true', help='compare every fixture case (both generators)')
    ap.add_argument('--only')
    a = ap.parse_args(argv)
    if a.fixtures:
        res = compare_fixtures(a.only)
        print('%d of %d cases differ' % (sum(1 for _, b in res if b), len(res)))
        return 0
    import sceneanim as SA
    d = check(lambda stage: SA.SceneRun(a.scene, None, a.seed, stage=stage), a.ticks)
    print('%d of %d frames differ' % (len(d), a.ticks))
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
