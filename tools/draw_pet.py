#!/usr/bin/env python3
"""Draw a Petz 4 pet (breed LNZ) exactly as the game does: Python reference chain.

  python tools/draw_pet.py LNZ --frame N [N ...] [--rot R] [--tilt T] [--roll L] [--seed S]
                            [--rand-seed R] [--out PNG] [--scale K]
  e.g. python tools/draw_pet.py res/Catz/Calico/LNZ/CA.lnz --frame 0 --rot 64 --out gfx/debug/ca.png

Chain (one XBallz + one draw state per pet; both persist across the frames given, like the game):
  1. LNZ        tools/lnz.py       LinezCache::SetupCache 0x0040F820 / Linez::ReallyLoadLinezFile 0x0044B0F0
                (seed = the per-pet LNZ seed: picks the coat variants).  The species ([Species])
                picks the ballz library: 1 -> Catz_4_Rez/CAT, 2 -> Dogz_4_Rez/DOG (InitPetSprite
                0x0054D0B0: InitScriptSprite("\\PtzFiles\\Cat\\", Linez, "CAT") -> InitBallz).  A
                breed whose InitPet chains an extension library (faithful/breedinit.js breedFrames: the
                Bunny's BN.bhd, frames 16040..16627, InitPet 0x10001330 -> XBallzDataBase::
                LoadBreedFrames 0x00428B80) gets it loaded after (ballz_pose load_breed_frames).
  2. pose       tools/ballz_pose.py XBallz::GetCartesianCoordinates 0x0042BBF0 + ZOrder 0x0042D9C0
                (XBallz.display, called with the sprite rect's left/top as origin).
  3. render     tools/render_ballz.py XBallz::DisplayBallzFrame 0x0042E810 from the per-ball screen
                data on, with the ZOrder result of step 2 (scene 'order'/'zshade').

Field map Linez -> render scene (DisplayBallzFrame 0x0042E810 and callees, docs/reverse-engineering/render.md §2.3):
  ball b colour     Linez+0xD7D4[b]  (LNZ colours are already FixColor'ed: scene colors_fixed)
       outline col  +0xE7D4[b];  fuzz +0x1CA70[b] (+ extra fuzz +0x1DA70[b]: L.extraFuzz,
                    set_extra_fuzz / clear_extra_fuzz below)
       type         +0xEFD4[b];  texture +0x8DC+20b (index into [Texture List] +0x8CC)
       tex rotate   +0x8E0+20b ([No Texture Rotate]);  area +0x74[b];  omit +0x35CC[b]
       x, y, z, rot BallFrameEx+0x544 rec + origin;  r = BallFrameEx+0x144[b]
       active       b < numBallz || XBallz+0x9CC[b-nb] > 0;  head = isHead(area) && active
                    (RotateBallPoint 0x0042BB60 / DrawPaintBallz head-rotation guard)
  lines             [Linez] records +0x37D4 (after = +0x24, outline mode = +0x20)
  whiskers          +0x10014 records, colour = record +8 (the end ball's colour at parse time),
                    listed on the START ball (+0x100D4 + 12*start; parse 0x0044B0F0)
  paint balls       +0x8E4+20b PaintBallInfo (direction normalised at parse, front = +0x44)
  eyes / irises     +0x8A0/+0x8A4 / +0x8A8/+0x8AC;  eyelid colour +0x35C0
  BallState         +0x40..+0x4C rotation (after-tilt from CalcAfterTilt), +0x54 head, +0x60/+0x64
                    lid tilt, +0x70/+0x74 lid height, +0x78 eye grow, +0x80/+0x84 look, +0x88 mode

Port: an 8-bit port of W x H (default: the padded bbox + 2*margin), sprite rect left/top = margin.
RNG: one MsvcRand seeded with --rand-seed; the static circle tables take the first 58695 rand()
calls (as on the first circle-enabled XInitPort), then line fuzz tables and whisker twitches.
BallState+4 (whisker tick) counts AdvanceToNextBallState(true) 0x00459210 calls since
BallState::Clear (0 at start); a lone frame has no VM, so --tick (default 0) gives it.
"""
import argparse
import glob
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, HERE)
import lnz as lnzmod  # noqa: E402
import render_ballz as rb  # noqa: E402
from ballz_pose import XBallz, ball_state, HEAD_AREAS  # noqa: E402
import paint as PAINT  # noqa: E402  (not `paint`: a local list in _static_scene)

LIBRARY = {1: ('Catz_4_Rez', 'CAT'), 2: ('Dogz_4_Rez', 'DOG')}


def lnz_breed_key(lnz_path):
    """res/Catz/Bunny/LNZ/BN.lnz -> 'Catz/Bunny' (None outside a breed module)."""
    parts = os.path.abspath(lnz_path).replace('\\', '/').split('/')
    if 'LNZ' not in parts:
        return None
    i = len(parts) - 1 - parts[::-1].index('LNZ')
    return parts[i - 2] + '/' + parts[i - 1]


_BREEDS = None


def breed_entry(breed):
    """The breed's faithful/breedinit.js BREED_INIT entry (tools/breedinit.py), or None."""
    global _BREEDS
    if _BREEDS is None:
        import breedinit
        _BREEDS = breedinit.load_table()
    return _BREEDS.get(breed) if breed else None


def breed_is_catz_dogz(breed, species):
    """vslots 0x14 GetIsCatz / 0x18 GetIsDogz: CatSprite::GetIsCatz 0x0054F7E0 / DogSprite::
    GetIsDogz 0x0054F900 true for the species (LNZ 1 cat, 2 dog), unless the breed DLL overrides
    them (Bunny 0x10001210 / 0x10001200, Pig: `xor al, al; ret`)."""
    e = breed_entry(breed) or {}
    c, d = e.get('isCatz'), e.get('isDogz')
    return (species == 1 if c is None else c), (species == 2 if d is None else d)


def breed_frames(breed):
    """The breed DLL's InitPet LoadBreedFrames name (faithful/breedinit.js breedFrames), or None."""
    e = breed_entry(breed)
    return e.get('breedFrames') if e else None


class PetDrawer:
    """One pet: Linez + XBallz (pose state) + BallzDrawState (render state) + RNG + circle tables."""

    def __init__(self, lnz_path, seed=1, variation=None, rand_seed=1, texture_dirs=(), breed=None, child=None):
        # child: the LNZ of the pet as a kitten / puppy (load_growth; None: the LNZ's own [Little one])
        # breed: the breed DLL's key ('Catz/Bunny'; default: the LNZ's module) for its InitPet's
        # extension library (faithful/breedinit.js breedFrames)
        cache = lnzmod.load_cache(lnz_path, seed, variation)
        species = lnzmod.atoi(cache.first_line('[Species]') or '0')
        if species not in LIBRARY:
            raise ValueError('%s: species %d has no ballz library here' % (lnz_path, species))
        mod, prefix = LIBRARY[species]
        self.library = (mod, prefix)
        self.xb = XBallz(os.path.join(ROOT, 'res', mod), prefix, lnz_path, seed, variation, cache=cache)
        self.breed = breed or lnz_breed_key(lnz_path)
        frames = breed_frames(self.breed)
        if frames:                     # the breed DLL's InitPet: LoadBreedFrames on the pet's XBallz
            self.xb.load_breed_frames(frames, [self.breed])
        self.L = self.xb.L
        self.lnz_path, self.lnz_args, self.child_path = lnz_path, (seed, variation), child
        self.adult = self.child = None                   # LnzInfo +0x1E274 / +0x3C4E8 (load_growth)
        self.saved_colors = None                         # PetzInfo+0x9C0 (tools/paint.py)
        self.pal = rb.load_game_palette()
        self.itable = rb.build_itable(self.pal)
        self.translate = rb.build_translate_table(self.pal, self.itable)
        self.rng = rb.MsvcRand(rand_seed)
        self.tables = rb.CircleTables(self.rng)          # 58695 rand() calls
        self.dstate = rb.BallzDrawState(512)
        sc = self._static_scene()
        # the pet's own module (res/Catz/<Breed>) is searched first for textures, then texture_dirs
        # (a travel scene's host: its LNZ is the area DLL's, its textures the breed DLL's)
        # A mixed pet's own Linez (genetics.newborn_lnz): LnzInfo's library list 0x005432E0 is the breed DLLs of
        # its ancestors.  All breeds are searched instead: no BMP name is in two of them
        if os.path.basename(lnz_path).upper() in lnzmod.MEM_LNZ:
            texture_dirs = list(texture_dirs) + sorted(glob.glob(os.path.join(ROOT, 'res', '[CD][ao][tg]z', '*', '')))
        sc['texture_dirs'] = [os.path.dirname(os.path.dirname(os.path.abspath(lnz_path)))] + list(texture_dirs)
        self.scene = rb.load_scene(sc, self.pal, self.itable)

    # ------------------------------------------------------------------ growing up
    def load_growth(self):
        """LnzInfo::Load 0x00543B30's other two Linez: the adult's (+0x1E274: L as loaded, never worn or
        painted; L, the working one, is LnzInfo+0) and the child's (+0x3C4E8: GetKittenLnzFileName
        0x00448A20 = the adult's directory + its [Little one], the same seed).  PORT: a file name that
        is not found (no breed's): the adult again."""
        if self.adult is None:
            L = self.L
            self.adult = lnzmod.Linez(L.c, L.numBallz, L.warn)
            self.adult.copy(L)
            for q in self.adult.paintBallz:
                for p in q:
                    p.pop('mem', None)
                    p.pop('scroll', None)                    # (as loaded: never drawn)
            res = lnzmod.Resolver.shared()
            path = self.child_path or (L.littleOne and res.find(L.littleOne, self.lnz_path)[0])
            self.child = self.adult
            if path:
                cache = lnzmod.load_cache(path, *self.lnz_args, resolver=res)
                self.child = lnzmod.Linez(cache, L.numBallz).load()
        return self

    def average(self, w):
        """Linez::Average of the working Linez (w percent child)."""
        self.load_growth()
        self.L.average(self.adult, self.child, w)

    def reload_linez_file(self):
        """XBallz::ReloadLinezFile 0x00429BF0: the pose side (tools/ballz_pose.py), the PORT's render
        scene, and with a Clothing its PutOnAll(xb, true)."""
        import clothes
        self.xb.reload_linez_file()
        clothes.rebuild_scene(self)
        cl = getattr(self.L, 'clothing', None)
        if cl is not None:
            clothes.put_on_all(cl, self, True)

    # ------------------------------------------------------------------ Linez -> scene
    def _static_scene(self):
        L, xb = self.L, self.xb
        nball = xb.nb + xb.nadd
        balls = []
        rc = getattr(xb, 'recolored', None)           # XBallz +0x78E9 (tools/paint.py: painted)
        for b in range(nball):
            painted = bool(rc is not None and rc[b])
            balls.append({'x': 0, 'y': 0, 'z': 0, 'r': 0,
                          'color': L.color[b], 'outline': L.outlineColor[b], 'fuzz': L.fuzz[b],
                          'type': L.outlineType[b],
                          'texture': PAINT.ball_texture(L, xb, b),
                          'extra_fuzz': 0, 'recoloured': painted,
                          'area': L.bodyArea[b], 'omit': bool(L.omit[b]), 'active': False,
                          'rot': [0, 0, 0], 'tex_rotate': 1 if L.textureRotate[b] else 0, 'head': False})
        lines = [{'start': s['start'], 'end': s['end'], 'fuzz': s['fuzz'], 'color': s['color'],
                  'left': s['leftColor'], 'right': s['rightColor'], 'thick1': s['startThick'],
                  'thick2': s['endThick'], 'outline': s['field20'], 'after': 1 if s['field24'] else 0}
                 for s in L.lineSpecs if s['start'] >= 0]       # FixupLines skips freed specs
        whiskers = []
        for (s, e, col) in L.whiskers:
            # Only parsed records are on a per-ball list (+0x100D4); unused records are zeroed (start ==
            # end).  A start == end whisker draws nothing and takes no rand() (XDrawWhiskerLine 0x0043D170
            # returns on p1 == p2 first), so dropping every start == end record is equivalent.
            if s != e:
                whiskers.append({'start': s, 'end': e, 'color': col})
        paint = []
        for b in range(nball):
            for p in L.paintBallz[b]:
                paint.append({'ball': b, 'pct': p['diameter'], 'dir': p['dir'], 'color': p['color'],
                              'outline': p['outlineColor'], 'fuzz': p['fuzz'], 'type': p['outline'],
                              'group': p['group'], 'texture': p['texture'], 'front': 1 if p['flag44'] else 0,
                              # the texture scroll lives in the PaintBallInfo (+0x3C / +0x40, 0 from Parse
                              # 0x0044EDC1): it outlasts a new scene, and goes with the record's copies
                              # (a clothing item saves the ball's list and gives it back)
                              'scroll': p.setdefault('scroll', [0, 0]),
                              # ... and so do its last diameter and rect (+0x1C, +0x6C)
                              'mem': p.setdefault('mem', rb.new_paint_mem())})
        kb = L.keyBalls
        return {
            'colors_fixed': True,
            'options': {'z_shade_slope': L.zShadeSlope, 'circle_render_mode': L.circleRenderMode,
                        'line_render_mode': L.lineRenderMode,
                        'draw_linez_before_ballz': L.drawLinezBeforeBallz,
                        'default_linez_thickness': L.defaultLinezThickness, 'very_fast_render': False,
                        'chain_on': bool(L.hasJaw and L.hasChin)},
            'key_balls': [kb[k] for k in lnzmod.KEY_BALLS],
            'eyes': [L.eyes['rightEye'], L.eyes['leftEye']],
            'irises': [L.eyes['rightIris'], L.eyes['leftIris']],
            'eyelid_color': L.eyelidColor[0],
            'group_color': list(getattr(xb, 'group_color', None) or [-1] * 15),   # XBallz +0x7AEC
            # a clothing item's textures carry their DLL's dir; a NULL entry stays NULL (tools/clothes.py)
            'textures': [None if t is None else {'file': t['file'], 't': t['flag'], 'w': t['p1'], 'h': t['p2'],
                                                 'dirs': t.get('dirs')} for t in L.textureList],
            'balls': balls, 'lines': lines, 'whiskers': whiskers, 'paint': paint,
        }

    # ------------------------------------------------------------------ one frame
    def draw(self, st, rstate=None, size=None, margin=8, background=246, tick=0):
        """Pose BallState st, render into a fresh port; returns (top-down uint8 image, info)."""
        fx = self.xb.get_cartesian(st)
        if size is None:
            size = (fx['bbox'][3] - fx['bbox'][0] + 2 * margin, fx['bbox'][4] - fx['bbox'][1] + 2 * margin)
        port = rb.Port(int(size[0]), int(size[1]), background)
        fx, ox, oy = self.draw_into(port, st, (margin, margin), rstate, tick)
        info = {'size': list(size), 'bbox': fx['bbox'], 'origin': [ox, oy], 'after_tilt': st['after_tilt']}
        return port.image(), info

    def draw_into(self, port, st, origin, rstate=None, tick=0, stacked=None, clip=None):
        """XBallz::DisplayBallzFrame 0x0042E810 into an existing port, the sprite rect's left/top
        at origin (ScriptSprite::Draw 0x0045C730 passes the draw rect +0x140).  `stacked`: the
        BallState +0xE4 sprites (tools/hold.py stacked_hook); `clip`: the BallState +0xE8 clip
        (render_ballz.render's scene['clip'], None: off).  -> (fx, ox, oy)."""
        xb = self.xb
        fx, _recs = xb.display(st, origin)                 # GetCartesianCoordinates + ZOrder
        ox, oy = origin[0] - fx['bbox'][0], origin[1] - fx['bbox'][1]
        sc = self.scene
        total = fx['total']
        for i, b in enumerate(sc['balls']):
            if i < total:
                rec = fx['balls'][i]
                b['x'], b['y'], b['z'] = rec[0] + ox, rec[1] + oy, rec[2]
                b['r'] = fx['radii'][i]
                b['rot'] = [rec[3], rec[4], rec[5]]
                b['active'] = i < xb.nb or xb.add_active[i - xb.nb] > 0
            else:
                b['x'], b['y'], b['z'], b['r'], b['rot'], b['active'] = 0x5000, 0x5000, 0, 0, [0, 0, 0], False
            b['head'] = b['active'] and xb.area(i) in HEAD_AREAS
        ef = getattr(self.L, 'extraFuzz', None)          # Linez+0x1DA70 (petting, spraying)
        if ef is not None:
            for i, b in enumerate(sc['balls']):
                b['extra_fuzz'] = ef[i] if i < len(ef) else 0
        for i, b in enumerate(sc['balls']):
            b['omit'] = bool(self.L.omit[i])             # Linez+0x35CC (ShowOrHideBall)
        r = dict(rstate or {})
        state = {'rot': [st['rot'], st['tilt'], st['roll'], st['after_tilt']], 'head': list(st['head']),
                 'lid0': r.get('lid0', 0), 'lid1': r.get('lid1', 0), 'lidoff0': r.get('lidoff0', 0),
                 'lidoff1': r.get('lidoff1', 0), 'look': list(r.get('look', [0, 0])),
                 'look_mode': r.get('look_mode', 0), 'eye_grow': st['eye_grow']}
        sc['state'] = state
        sc['tick'] = tick
        sc['stacked'] = stacked
        sc['clip'] = clip
        sc['order'] = xb.order[:total]
        sc['zshade'] = list(xb.shade)
        port.translate = self.translate
        if port.off is None:
            port.init_circle_lookup(self.tables)
        rb.render(sc, port, self.rng, self.dstate)
        return fx, ox, oy

    def default_state(self, frame, **kw):
        L = self.L
        s = ball_state(frame=frame, pet_scale=L.defaultScales[0], ball_scale=L.defaultScales[1])
        s.update(kw)
        return s


def eyes_state(vm):
    """What XBallz::DrawEyeball 0x0042F2D0 reads of a ScriptSprite's next BallState (+0x31B8): lids
    +0x70 / +0x74, their tilts +0x60 (the eye at Linez+0x8A4) / +0x64, eye target +0x80 / +0x84, look
    mode +0x88 (ScriptSprite+0x3240, the VM's)."""
    bs = vm.nbs
    t = bs.get('lid_tilt', (0, 0))
    return {'lid0': bs['lids'][0], 'lid1': bs['lids'][1], 'lidoff1': t[0], 'lidoff0': t[1],
            'look': list(bs.get('eye_target', (0, 0))), 'look_mode': vm.look_mode}


# ------------------------------------------------------------------ Linez extra fuzz
EXTRA_FUZZ_SKIP_AREAS = (0x13, 0x14)     # [Extra Balls], [Extra Head Balls]


def extra_fuzz_of(L):
    """Linez+0x1DA70 int[512] (the Linez ctor zero-fills it): L.extraFuzz, made on first use."""
    ef = getattr(L, 'extraFuzz', None)
    if ef is None:
        ef = L.extraFuzz = [0] * 512
    return ef


def set_extra_fuzz(L, ball, n):
    """Linez::SetExtraFuzz(ball, n) 0x00448AD0: the ball's body area (+0x74) 0x13 / 0x14 -> nothing;
    the Clothing (+0x3218) set and its per-ball byte (+0x18, a Flat item covers it) -> nothing;
    else +0x1DA70[ball] = n (added to the ball's fuzz when it is drawn)."""
    if L.bodyArea[ball] in EXTRA_FUZZ_SKIP_AREAS:
        return
    cl = getattr(L, 'clothing', None)
    if cl is not None and cl.flags[ball]:
        return
    extra_fuzz_of(L)[ball] = n


def clear_extra_fuzz(L):
    """Linez::ClearExtraFuzz 0x00448B10: +0x1DA70[0 .. numBallz + numAddBallz (+0xC) - 1] = 0."""
    ef = getattr(L, 'extraFuzz', None)
    if ef is None:
        return
    for i in range(min(L.numBallz + L.numAddBallz, len(ef))):
        ef[i] = 0


def show_or_hide_ball(sp, ball, show):
    """XBallz::ShowOrHideBall(ball, show) 0x0042C730 on a scene sprite's ballz (+0x3080): its Linez
    (+0xC ->+0x184) +0x35CC[ball] = !show, the [Omissions] byte (not drawn, no lines, not in the
    bounds or hit tests).  A pet's Linez or a ToySprite3D's (tools/toyballz.py); a sprite without
    ballz (a self-test stand-in): nothing."""
    if not isinstance(sp, dict):
        return
    d = getattr(sp.get('pet') or sp.get('ballz'), 'drawer', None)
    L = getattr(d, 'L', None)
    if L is not None:
        L.omit[ball] = not show


def linez_of(brain):
    """The brain's pet's Linez (PetSprite+0x3080 ->+0xC ->+0x184): its drawer's L; None for a
    pet without one (a self-test stub)."""
    d = getattr(getattr(brain, 'pet', None), 'drawer', None)
    return getattr(d, 'L', None) if d is not None else None


def save_png(img, pal, out, scale=1):
    from PIL import Image
    os.makedirs(os.path.dirname(os.path.abspath(out)), exist_ok=True)
    im = Image.fromarray(img, 'P')
    im.putpalette([v for c in pal for v in c])
    im.save(out)
    if scale > 1:
        root, ext = os.path.splitext(out)
        im.resize((im.width * scale, im.height * scale), Image.NEAREST).save('%s_x%d%s' % (root, scale, ext))


def main(argv):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('lnz')
    ap.add_argument('--frame', type=int, nargs='+', default=[0])
    ap.add_argument('--rot', type=int, default=0)
    ap.add_argument('--tilt', type=int, default=0)
    ap.add_argument('--roll', type=int, default=0)
    ap.add_argument('--head', type=int, nargs=3, default=[0, 0, 0], help='head rotation, tilt, cock')
    ap.add_argument('--lids', type=int, nargs=2, default=[0, 0], help='eyelid height right, left (0..100)')
    ap.add_argument('--lid-tilt', type=int, nargs=2, default=[0, 0], help='BallState+0x60, +0x64')
    ap.add_argument('--look', type=int, nargs=2, default=None, help='look offset (look mode 1)')
    ap.add_argument('--seed', type=int, default=1, help='per-pet LNZ seed (coat variants)')
    ap.add_argument('--variation', type=int)
    ap.add_argument('--rand-seed', type=int, default=1, help='srand() seed of the drawing RNG')
    ap.add_argument('--tick', type=int, default=0, help='BallState+4 whisker tick (the VM frame count)')
    ap.add_argument('--size', type=int, nargs=2)
    ap.add_argument('--margin', type=int, default=8)
    ap.add_argument('--out', default=os.path.join(ROOT, 'gfx', 'debug', 'pet.png'))
    ap.add_argument('--scale', type=int, default=1)
    a = ap.parse_args(argv)
    pd = PetDrawer(a.lnz, a.seed, a.variation, a.rand_seed)
    rstate = {'lid0': a.lids[0], 'lid1': a.lids[1], 'lidoff1': a.lid_tilt[0], 'lidoff0': a.lid_tilt[1]}
    if a.look:
        rstate.update(look=a.look, look_mode=1)
    for f in a.frame:
        st = pd.default_state(f, rot=a.rot, tilt=a.tilt, roll=a.roll, head=list(a.head))
        img, info = pd.draw(st, rstate, a.size, a.margin, tick=a.tick)
        out = a.out
        if len(a.frame) > 1:
            root, ext = os.path.splitext(a.out)
            out = '%s_f%d%s' % (root, f, ext)
        save_png(img, pd.pal, out, a.scale)
        print('frame %d: %dx%d bbox %s after_tilt %d -> %s' % (f, info['size'][0], info['size'][1],
                                                               info['bbox'], info['after_tilt'], out))
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
