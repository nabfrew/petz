"""The behaviour tests of tools/emu_tests.py: PetSprite methods run on a fake pet whose vtable is
the real one (0x0059EFC8) with the slots that read the scene replaced by stubs, against the Python
reference and its JS twin.
  arrive     PetSprite::IsLocomotionTargetReached 0x004C5B70 (does a walk end)
  catch      PetSprite::ComputeCatchToyStuff 0x004C66B0 (the fetching dog's leap; rand() draws too)
  carrydock  StateCarryPetDock::Execute 0x00498010 over the ticks of a dock (+0x3DC tolerance 15)
  shelfdock  StateBounceDock::Execute 0x004975E0 with the real IsSpriteJuxtaposedWithShelf1 0x0052EDA0: from in
             front of the case onto a toy on its shelf (the endless PlanNaughtyMakeAMess, OB-270)
  walkend    StatePerformLocomote::Execute 0x004C26A0 when a gait's script has ended: SetPlanStepStatus(3),
             StateWaitBelowHorizon or the next gait; and PlanSniffSprite 0x00506720 step 2's walk, which never ends (OB-320)
  hopturn    Fudger::InternalUpdate 0x004448E0 over the aimed frames of StateBounceToRotation's hop: which turns are cut
             short, so that the step fails (OB-321)
  goaltail   every ported Goal::Execute at a status other than 0 (1 running .. 5 finished) and modes +0x3C 0..5"""
import random
import struct

from emu import Emu

PET_VT = 0x0059EFC8
SHL_PTR = 0x00640A40
UNEUTRAL, UBALL = 1000, 2000              # the stubs: MapFromUNeutral(n) = 1000 + n, MapFromUBall 2000 + n


class FakePet:
    """`this` with a copy of PetSprite's vtable; slot(off, fn, nargs) replaces one."""
    def __init__(self):
        self.e = e = Emu()
        e.init_math()
        self.pet, self.vt, self.shl = e.alloc(0x5000), e.alloc(0x990), e.alloc(0x400)
        e.write(self.vt, e.read(PET_VT, 0x98C))
        e.w32(self.pet, self.vt)
        e.w32(SHL_PTR, self.shl)

    def slot(self, off, fn, nargs):
        self.e.w32(self.vt + off, self.e.stub(fn, nargs, 'thiscall'))

    def out(self, p, vals):
        self.e.write(p, struct.pack('<%di' % len(vals), *vals))
        return p


def s32(v):
    return v - (1 << 32) if v & 0x80000000 else v


class _Stub:
    """A bare pet for the Python side: attributes and the class's own methods."""
    def __init__(self, **kw):
        self.__dict__.update(kw)


# ------------------------------------------------------------------------------------ arrive
def _arrive_cases(rng, n):
    out = []
    for i in range(n):
        near = i % 3
        me = [rng.randrange(0, 1024), rng.randrange(0, 768)]
        k = (12, 160, 900)[near]
        t = [me[0] + rng.randint(-k, k), me[1] + rng.randint(-k, k)]
        c = {'me': me, 't': t, 'dd8': t if rng.random() < 0.7 else [rng.randrange(1024), rng.randrange(768)],
             'rt': [0, 0, rng.randint(0, 160), 9], 'rs': [0, 0, rng.randint(0, 160), 9],
             'rot': rng.randint(-0x80, 0x80), 'dc8': int(rng.random() < 0.2), 'f3E08': rng.randint(20, 150),
             'f3D60': rng.choice([0, 5, 50, 150, -20]), 'f3D64': rng.choice([-0x80, -0x20, 0x60]),
             'f3D68': rng.choice([0x80, 0x20, -0x60]), 'f3D6C': rng.choice([0x80, 0x20, 0x18, 8]),
             'f3D80': int(rng.random() < 0.3), 'shelf': int(rng.random() < 0.15), 'above': int(rng.random() < 0.15)}
        if rng.random() < 0.05:
            c['t'] = c['dd8'] = list(me)
        out.append(c)
    return out


def test_arrive(args, Result, run_js):
    import locomote as LM
    r = Result('PetSprite::IsLocomotionTargetReached')
    f = FakePet()
    e, pet = f.e, f.pet
    T, D = e.alloc(16), e.alloc(16)
    st = {}

    def pick(sp, a, b, c):
        return a if sp == pet else (b if sp == T else c)
    f.slot(0x31C, lambda em, a: f.out(a[0], pick(a[1], st['me'], st['t'], st['dd8'])), 2)
    f.slot(0x32C, lambda em, a: f.out(a[0], st['rs'] if a[1] == pet else st['rt']), 2)
    f.slot(0x34C, lambda em, a: st['shelf'], 1)
    f.slot(0x368, lambda em, a: st['above'], 1)
    f.slot(0x378, lambda em, a: st['rot'], 1)
    cases = _arrive_cases(random.Random(31), args.n)
    js = run_js([{'kind': 'arrive', 'cases': cases}])[0] if args.js else None
    yes = 0
    for i, c in enumerate(cases):
        st.clear()
        st.update(c)
        e.w8(pet + 0x3DC8, c['dc8'])
        e.w8(pet + 0x3D80, c['f3D80'])
        for k in ('f3E08', 'f3D60', 'f3D64', 'f3D68', 'f3D6C'):
            e.w32(pet + int(k[1:], 16), c[k] & 0xFFFFFFFF)
        e.w32(pet + 0x3DD8, D)
        want = e.call(0x004C5B70, T, this=pet) & 0xFF
        yes += want
        b = _Stub(sprite='me', f3DD8='dd8', f3DC8=c['dc8'], **{k: c[k] for k in ('f3E08', 'f3D60', 'f3D64',
                                                                                'f3D68', 'f3D6C', 'f3D80')})
        b.get_sprite_location1 = lambda sp: tuple(c[sp])
        b.get_sprite_draw_rect1 = lambda sp: c['rs'] if sp == 'me' else c['rt']
        b.is_sprite_in_shelf1 = lambda sp: bool(c['shelf'])
        b.is_sprite_above_horizon1 = lambda sp: bool(c['above'])
        b.get_sprite_rotation1 = lambda sp: c['rot']
        got = int(LM.LocomoteMixin.is_locomotion_target_reached(b, 't'))
        r.check(got == want, 'arrive %d %r: emu %d py %d' % (i, c, want, got))
        if js is not None:
            r.check(js[i] == want, 'arrive %d %r: emu %d js %d' % (i, c, want, js[i]))
    r.notes.append('reached in %d of %d' % (yes, len(cases)))
    return r


# ------------------------------------------------------------------------------------- catch
def test_catch(args, Result, run_js):
    import locomote as LM
    from goalmanager import MsvcRand
    r = Result('PetSprite::ComputeCatchToyStuff')
    f = FakePet()
    e, pet = f.e, f.pet
    st = {}
    f.slot(0x31C, lambda em, a: f.out(a[0], st['loc']), 2)
    f.slot(0x378, lambda em, a: st['rot'], 1)
    f.slot(0x718, lambda em, a: st['age'], 2)
    f.slot(0x8B0, lambda em, a: UNEUTRAL + a[0], 1)
    # MapTraitToRange(trait, at0, at100): the case's trait value
    f.slot(0x414, lambda em, a: s32(a[1]) + (s32(a[2]) - s32(a[1])) * st['trait'] // 100, 3)
    rng = random.Random(32)
    cases = []
    for i in range(args.n):
        loc = [rng.randrange(1024), rng.randrange(768)]
        k = rng.choice([20, 120, 420])
        toy = [loc[0] + rng.randint(-k // 2, k // 2), loc[1] + (-rng.randint(1, k) if i % 2 else rng.randint(-k, k))]
        c = {'loc': loc, 'my': [loc[0] + rng.randint(-30, 30), loc[1] + rng.randint(-30, 30)], 'toy': toy,
             'rot': rng.randint(-0x80, 0x80), 'age': rng.choice([0, 3, 12, 25, 26, 60]), 'trait': 10 * rng.randrange(11),
             'pose': UNEUTRAL + rng.choice([9, 10, 10, 9, 1]), 'shl30': int(rng.random() < 0.7),
             'prev': rng.choice([0, 0, 0, 0x31, 0x33, 0x3B, 0x3C, 0x3D]), 'seed': rng.randrange(1 << 31)}
        if i % 4 == 0:                                   # face the toy: the skid
            a = LM.pt_to_pt_angle(loc, toy)
            c['rot'] = 0 if a == 0x7FFF else LM.norm_angle(a + rng.randint(-0x24, 0x24))
        cases.append(c)
    js = run_js([{'kind': 'catchToy', 'cases': cases}])[0] if args.js else None
    ua_p, pt_p = e.alloc(4), e.alloc(8)
    seen = {}
    for i, c in enumerate(cases):
        st.clear()
        st.update(c)
        e.w32(pet + 0x302C, c['pose'])
        e.w8(f.shl + 0x30, c['shl30'])
        e.w32(ua_p, 0)
        e.holdrand, e.rand_calls = c['seed'], 0
        ok = e.call(0x004C66B0, c['my'][0], c['my'][1], c['toy'][0], c['toy'][1], ua_p, pt_p, c['prev'], this=pet) & 0xFF
        want = [ok, e.s32(ua_p) if ok else None, e.s32s(pt_p, 2) if ok else None, e.rand_calls]
        seen[want[1]] = seen.get(want[1], 0) + 1
        rr = MsvcRand(c['seed'])
        n0 = [0]
        real = rr.rand

        def rand():
            n0[0] += 1
            return real()
        rr.rand = rand
        env = _Stub(shl_30=bool(c['shl30']))
        b = _Stub(sprite='me', rng=rr, vm=_Stub(start_pose=c['pose'], env=env))
        b.get_sprite_location1 = lambda sp: tuple(c['loc'])
        b.get_sprite_rotation1 = lambda sp: c['rot']
        b.get_pet_biorhythm2 = lambda k: c['age']
        b.map_from_uneutral = lambda n: UNEUTRAL + n
        b.map_trait_to_range = lambda t, lo, hi: lo + (hi - lo) * c['trait'] // 100
        b.get_num_frames_in_jump_or_skid = lambda ua: LM.LocomoteMixin.get_num_frames_in_jump_or_skid(b, ua)
        ok, ua, pt = LM.LocomoteMixin.compute_catch_toy_stuff(b, c['my'], c['toy'], c['prev'])
        got = [int(ok), ua if ok else None, list(pt) if ok else None, n0[0]]
        r.check(got == want, 'catch %d %r: emu %r py %r' % (i, c, want, got))
        if js is not None:
            r.check(js[i] == want, 'catch %d %r: emu %r js %r' % (i, c, want, js[i]))
    r.notes.append('UActions %s' % ', '.join('%s x%d' % ('none' if k is None else hex(k), v)
                                             for k, v in sorted(seen.items(), key=str)))
    return r


# --------------------------------------------------------------------------------- carrydock
def test_carrydock(args, Result, run_js):
    """Whole docks: the baby's ball and the mother's mouth follow recorded-like random walks; every
    Execute's effects (SetPlanStepStatus, the ball target, SetDrawRect) must agree."""
    import goalinfant as GI
    r = Result('StateCarryPetDock::Execute')
    f = FakePet()
    e, pet = f.e, f.pet
    baby, bvt, gm, gvt = e.alloc(0x5000), e.alloc(0x990), e.alloc(16), e.alloc(0x100)
    e.w32(baby, bvt)
    e.w32(gm, gvt)
    e.w32(pet + 0x3D54, gm)
    e.w32(pet + 0x4B20, baby)
    st, log = {}, []

    def do(what, ret=0):
        def h(em, a):
            log.append([what] + [s32(x) for x in a])
            return ret
        return h

    def cdecl_push(em, a):                               # (this, v, ball, x, y, end): cdecl vararg
        log.append(['align', a[2], s32(a[3]), s32(a[4])])
        return 0

    def setrect(em, a):
        log.append(['rect'] + em.s32s(a[0], 4))
        return 0

    def pop(em, a):
        em.w32(a[0], st['r'])
        return st['popped']
    f.slot(0xE8, lambda em, a: UBALL + a[0], 1)
    f.slot(0xF8, lambda em, a: f.out(a[0], st['mouth']), 2)
    f.slot(0x354, lambda em, a: st['shelf'], 0)
    f.slot(0x358, lambda em, a: st['jux'][0 if a[0] == baby else 1], 2)
    f.slot(0x8B4, do('ua'), 1)
    f.slot(0x484, pop, 1)
    f.slot(0x32C, lambda em, a: f.out(a[0], [10, 20, 110, 220]), 2)
    f.slot(0x2C, setrect, 1)
    e.w32(f.vt + 0x90, e.stub(cdecl_push, 6))
    e.w32(bvt + 0xE8, e.stub(lambda em, a: UBALL + a[0], 1, 'thiscall'))
    e.w32(bvt + 0xF8, e.stub(lambda em, a: f.out(a[0], st['b2']), 2, 'thiscall'))
    e.w32(gvt + 0x5C, e.stub(do('status'), 1, 'thiscall'))
    _jmp(e, 0x00584FA2, e.stub(lambda em, a: a[0], 5))   # __RTDynamicCast: the pet itself
    _jmp(e, 0x004591B0, e.stub(lambda em, a: st['cue'], 1, 'thiscall'))      # ScriptSprite::IsCued
    rng = random.Random(33)
    cases = []
    for _ in range(max(1, args.n // 8)):
        x, y = rng.randrange(1024), rng.randrange(768)
        k = rng.choice([1, 4, 8])
        ticks = []
        for t in range(12):
            if t:
                x, y = x + rng.randint(-k, k), y + rng.randint(-k, k)
            ticks.append({'b2': [x, y], 'mouth': [x + rng.randint(-40, 40), y + rng.randint(-40, 40)],
                          'r': int(t == 11), 'popped': int(rng.random() < 0.1), 'cue': int(rng.random() < 0.15)})
        cases.append({'shelf': int(rng.random() < 0.3), 'jux': [rng.randrange(2), rng.randrange(2)], 'ticks': ticks})
    js = run_js([{'kind': 'carryDock', 'cases': cases}])[0] if args.js else None
    ends = {}
    for i, c in enumerate(cases):
        want, got = [], []
        b = _Stub(sprite='me', f4B20='baby', f4B80=(0, 0))
        e.w32(pet + 0x4B80, 0)
        e.w32(pet + 0x4B84, 0)
        plog = []
        b.map_from_uball = lambda n: UBALL + n
        b.is_shelf_here = lambda: bool(c['shelf'])
        b.is_sprite_juxtaposed_with_shelf1 = lambda sp, k: c['jux'][0 if sp == 'baby' else 1]
        b.vm = _Stub(push_script_elements=lambda v, ball, px, py, end: plog.append(['align', ball, px, py]))
        b.push_uaction = lambda ua: plog.append(['ua', ua])
        b.set_plan_step_status = lambda n: plog.append(['status', n])
        b.set_draw_rect = lambda q: plog.append(['rect'] + list(q))
        b.get_sprite_draw_rect1 = lambda sp: [10, 20, 110, 220]
        keep, GI._brain = GI._brain, lambda sp: b
        try:
            for t, tk in enumerate(c['ticks']):
                st.clear()
                st.update(c)
                st.update(tk)
                del log[:]
                e.call(0x00498010, pet, int(t == 0), 0, this=0)
                want.append(list(log))
                del plog[:]
                b.get_ball_point = lambda sp, idx, tk=tk: tuple(tk['b2'] if sp == 'baby' else tk['mouth'])
                b.pop_script = lambda tk=tk: (bool(tk['popped']), tk['r'])
                b.cued = lambda n, tk=tk: bool(tk['cue'])
                GI.state_carry_pet_dock(b, t == 0, False)
                got.append(list(plog))
        finally:
            GI._brain = keep
        s = [ev[1] for tk in want for ev in tk if ev[0] == 'status']
        ends[s[0] if s else None] = ends.get(s[0] if s else None, 0) + 1
        r.check(got == want, 'dock %d: emu %r py %r' % (i, want, got))
        if js is not None:
            r.check(js[i] == want, 'dock %d: emu %r js %r' % (i, want, js[i]))
    r.notes.append('first SetPlanStepStatus: %s' % ends)
    return r


# --------------------------------------------------------------------------------- shelfdock
def test_shelfdock(args, Result, run_js):
    """The state's first tick, then one with the script ended and ball 6 where it was to be: the UAction pushed
    and the SetPlanStepStatus, for draw rects about the case's (the first two: the ones the goalmisc self-test
    `mess-case-toys*` is stuck at, seeds 7 and 6)."""
    import goalexec as GX
    import petsensors as PSE
    r = Result('StateBounceDock::Execute at the case')
    f = FakePet()
    e, pet = f.e, f.pet
    toy, case, gm, area = (e.alloc(0x5000) for _ in range(4))
    vts = [e.alloc(0x990) for _ in range(4)]
    for o, v in zip((toy, case, gm, area), vts):
        e.w32(o, v)
    tvt, cvt, gvt, avt = vts
    e.w32(0x00643E2C, case)                              # g_Case_ptr
    e.w32(0x00643AD0, area)                              # g_CurrentArea
    e.w32(f.shl + 0x30, 1)
    e.w32(pet + 0x3D54, gm)
    e.w32(pet + 0x4B20, toy)
    buf = e.alloc(16)
    st, log = {}, []

    def mid(q):
        return [(q[0] + q[2]) // 2, (q[1] + q[3]) // 2]

    def this(vt, off, fn, nargs):
        e.w32(vt + off, e.stub(fn, nargs, 'thiscall'))

    for vt, k in ((f.vt, 'me'), (tvt, 'toy'), (cvt, 'case')):
        this(vt, 0x28, lambda em, a, k=k: f.out(buf, st[k]), 0)              # GetDrawRect
        this(vt, 0x34, lambda em, a, k=k: f.out(a[0], mid(st[k])), 1)        # GetDrawPoint
    f.slot(0x468, lambda em, a: 1, 0)                                        # GetIsAdult
    f.slot(0x4B0, lambda em, a: f.out(a[0], mid(st['toy'])), 3)              # GetBounceDockPoint
    f.slot(0x354, lambda em, a: 1, 0)                                        # IsShelfHere0
    f.slot(0x36C, lambda em, a: 0, 2)                                        # IsPointAboveHorizon1
    f.slot(0x270, lambda em, a: 0, 1)                                        # IsThisAPet
    f.slot(0x8B8, lambda em, a: a[0], 1)                                     # MapFromUAction
    f.slot(0xE8, lambda em, a: UBALL + a[0], 1)
    f.slot(0x8F4, lambda em, a: f.out(a[0], [500, 500]), 8)                  # GetBallPointAfterSimulation
    f.slot(0xF8, lambda em, a: f.out(a[0], [500, 500]), 2)                   # GetBallPoint
    f.slot(0x8B4, lambda em, a: log.append(['ua', a[0]]) or 0, 1)
    e.w32(f.vt + 0x90, e.stub(lambda em, a: 0, 12))                          # PushScriptElements, cdecl
    this(gvt, 0x5C, lambda em, a: log.append(['status', a[0]]) or 0, 1)

    def pop(em, a):
        em.w32(a[0], st['r'])
        return 0
    f.slot(0x484, pop, 1)
    _jmp(e, 0x00584FA2, e.stub(lambda em, a: a[0], 5))
    _jmp(e, 0x004591B0, e.stub(lambda em, a: 0, 1, 'thiscall'))
    rng = random.Random(41)
    cases = [{'me': [90, 535, 210, 646], 'toy': [150, 489, 183, 503], 'case': [41, 412, 297, 634]},
             {'me': [82, 541, 200, 644], 'toy': [140, 489, 186, 508], 'case': [41, 412, 297, 634]}]
    for _ in range(args.n):
        c = [rng.randrange(0, 700), rng.randrange(250, 450)]
        c += [c[0] + 256, c[1] + 222]

        def near():
            w, h = rng.randint(8, 160), rng.randint(8, 160)
            x, bot = rng.randint(c[0] - 40 - w, c[2] + 40), rng.choice([c[1] - h // 2, c[3], rng.randint(c[1] - 90, c[3] + 60)])
            return [x, bot + rng.randint(-1, 1) - h, x + w, 0]
        me, ty = near(), near()
        for q in (me, ty):
            q[3] = q[1] + rng.randint(8, 160)
        cases.append({'me': me, 'toy': ty, 'case': c})
    js = run_js([{'kind': 'shelfDock', 'cases': cases}])[0] if args.js else None
    stuck = 0
    for i, c in enumerate(cases):
        st.clear()
        st.update(c)
        del log[:]
        for k, v in ((0x3C84, -1), (0x3C8C, 0), (0x3C90, 0), (0x3C88, 0), (0x3C78, 2), (0x3C74, 0x4A), (0x3CB8, 0)):
            e.w32(pet + k, v & 0xFFFFFFFF)
        for t in (0, 1):
            st['r'] = t
            e.call(0x004975E0, pet, int(t == 0), 0, this=0)
        want = [list(x) for x in log]
        got = []
        b = _Stub(sprite='me', f4B20='toy', f4B30=None, f4B80=(0, 0), f3C84=-1, f3C8C=0, f3C90=0, f3C88=0, f3C78=2, f3C74=0x4A, f3CB8=0,
                  rng=_Stub(rand=lambda: 0))
        b.vm = _Stub(env=_Stub(shl_30=True), push_script_elements=lambda *a: None)
        b.get_is_adult = b.is_shelf_here = lambda: True
        b.sprite_rect = lambda sp, c=c: c[sp]
        b._case_obj = lambda c=c: _Stub(s={'rect': c['case']})
        b.get_bounce_dock_point = lambda sp, k, c=c: tuple(mid(c['toy']))
        b.is_sprite_juxtaposed_with_shelf1 = lambda sp, k, b=b: PSE.SensorsMixin.is_sprite_juxtaposed_with_shelf1(b, sp, k)
        b.is_point_above_horizon1 = lambda x, y: False
        b.is_this_a_pet = b.cued = lambda x: False
        b.map_from_uball = b.map_from_uaction = lambda n: n
        b.get_ball_point_after_simulation = lambda *a: (500, 500)
        b.get_ball_point = lambda *a: (500, 500)
        b.push_uaction = lambda ua: got.append(['ua', ua])
        b.set_plan_step_status = lambda n: got.append(['status', n])
        for t in (0, 1):
            b.pop_script = lambda t=t: (False, t)
            GX.state_bounce_dock(b, t == 0, False)
        stuck += want == [['ua', 1], ['status', 4]]
        r.check(got == want, 'case %d %r: emu %r py %r' % (i, c, want, got))
        if i < 2:
            r.check(want == [['ua', 1], ['status', 4]], 'case %d: the original docks: %r' % (i, want))
        if js is not None:
            r.check(js[i] == want, 'case %d %r: emu %r js %r' % (i, c, want, js[i]))
    r.notes.append('refused (UAction 1, step status 4): %d of %d' % (stuck, len(cases)))
    return r


# ----------------------------------------------------------------------------------- walkend
_WALK = ('f3D60', 'f3D64', 'f3D68', 'f3D6C', 'f3D70', 'f3D7C', 'f3DC4', 'f3E24', 'f4B78')
_WALK_B = ('f3D78', 'f3D79', 'f3D80', 'f3D81', 'f3DA4', 'f3DC8')


def _walk_cases(rng, n):
    out = []
    for i in range(n):
        near = i % 4 != 0
        me = [rng.randrange(60, 960), rng.randrange(60, 700)] if i % 11 else [-300, 500]
        k = 90 if near else 600
        t = [me[0] + rng.randint(-k, k), me[1] + rng.randint(-k // 3, k // 3)]
        w, tw = rng.randint(40, 80), rng.randint(5, 40)
        speed = rng.choice([0.0, 0.0, 0.25, 4.0, 12.5])
        out.append({'me': me, 't': t, 'rs': [me[0] - w, me[1] - 50, me[0] + w, me[1] + 50],
                    'rt': [t[0] - tw, t[1] - 15, t[0] + tw, t[1] + 15], 'pt': [0, 0], 'rot': rng.randint(-0x80, 0x80),
                    'horizon': rng.choice([0, 0, 0, t[1] + 40]), 'area': rng.choice([1, 1, 2, 3]), 'speed': speed,
                    'overlap': int(rng.random() < 0.5), 'shelf': int(rng.random() < 0.1), 'mode': rng.choice([0, 0, 4, 5]),
                    'f3E08': 130, 'f3D60': rng.choice([130, 130, 50, 0]), 'f3D64': -0x80, 'f3D68': 0x80,
                    'f3D6C': rng.choice([0x80, 0x80, 0x20]), 'f3D70': rng.choice([0, 1, 1, 2]),
                    'f3D7C': rng.choice([10000, 10000, 10000, 4, 0, -1]), 'f3DC4': 0, 'f3E24': rng.choice([0, 5, 60]),
                    'f4B78': rng.choice([0, 1, 7]), 'f3D78': int(rng.random() < 0.3), 'f3D79': int(rng.random() < 0.2),
                    'f3D80': int(rng.random() < 0.2), 'f3D81': int(rng.random() < 0.3), 'f3DA4': int(rng.random() < 0.85),
                    'f3DC8': int(rng.random() < 0.1)})
    return out


def _walk_py(c):
    import locomote as LM
    out = []
    pts = {'me': c['me'], 't': c['t'], 'case': [0, 0]}
    b = _Stub(sprite='me', f3DD8='t', f3E08=c['f3E08'], f3D88=c['mode'], f3D84=0x21, f3DAC=0, f3DB0=0, f3DB4=0, f4928=0,
              f3D94=0, f3D98=0, **{k: c[k] for k in _WALK + _WALK_B})
    b.f4AE0 = b.f4B00 = _Stub(rect=None)
    b.f4AE0.place = lambda x, y: pts.__setitem__(b.f4AE0, [x, y])
    pts[b.f4AE0] = c['pt']
    b.shl = _Stub(b2B=0)
    b.rng = _Stub(rand=lambda: 0)
    b.vm = _Stub(start_pose=0, nbs={})
    tok = _Stub(goal=1, sp1=None, sp2=None, pt=_Stub(plan=0x56, step=9))
    b.gm = _Stub(active_goal_token=lambda: tok)
    b.get_sprite_screen_area = lambda sp: c['area']
    b.screen = lambda: (0, 0, 1024, 768)
    b.get_sprite_location1 = lambda sp: tuple(pts[sp])
    b.get_sprite_draw_rect1 = lambda sp: c['rs'] if sp == 'me' else c['rt']
    b.area_horizon_at = lambda x, y: c['horizon']
    b.is_this_a_pet = lambda sp: False
    b.map_from_uball = lambda n: n
    b.is_sprite_in_shelf1 = lambda sp: bool(c['shelf'])
    b.is_shelf_here = lambda: False
    b.is_sprite_above_horizon1 = lambda sp: False
    b.get_sprite_rotation1 = lambda sp: c['rot']
    b.sprite_speed = lambda sp: c['speed']
    b.am_i_overlapping_with_sprite1 = lambda sp: bool(c['overlap'])
    b.check_for_custom_locomote_conditions = b.check_for_blend_align = lambda: False
    b.map_and_play_pet_sound = lambda t: None
    b.pop_script = lambda: (False, 1)
    b.ev = lambda *a: None
    b.is_locomotion_target_reached = lambda sp: LM.LocomoteMixin.is_locomotion_target_reached(b, sp)
    b.new_state = lambda n: out.append(['state', n])
    b.set_plan_step_status = lambda n: out.append(['status', n])
    keep, LM._choose_gait = LM._choose_gait, lambda *a: out.append(['gait'])
    try:
        LM.state_perform_locomote(b, False, False)
    finally:
        LM._choose_gait = keep
    return out


def test_walkend(args, Result, run_js):
    r = Result('StatePerformLocomote::Execute: does the walk end')
    f = FakePet()
    e, pet = f.e, f.pet
    toy, pts, gm, area = (e.alloc(0x5000) for _ in range(4))
    tvt, pvt, gvt, avt = (e.alloc(0x990) for _ in range(4))
    for o, v in ((toy, tvt), (pts, pvt), (gm, gvt), (area, avt)):
        e.w32(o, v)
    e.w32(0x00643AD0, area)                              # g_CurrentArea
    e.write(f.shl + 0x2AC, struct.pack('<4i', 0, 0, 1024, 768))
    e.w32(pet + 0x3D54, gm)
    e.w32(pet + 0x4AE0, pts)
    e.w32(pet + 0x4B00, pts)
    tok, spd = e.alloc(0x200), e.alloc(16)
    st, log = {}, []

    def this(vt, off, fn, nargs):
        e.w32(vt + off, e.stub(fn, nargs, 'thiscall'))

    def say(what, ret=0):
        return lambda em, a: log.append([what] + [s32(x) for x in a]) or ret

    def pop(em, a):
        em.w32(a[0], 1)
        return 0

    def place(em, a):
        st['pt'] = [s32(a[1]), s32(a[2])]
        return a[0]
    f.slot(0x520, lambda em, a: st['area'], 1)                               # GetSpriteScreenArea
    f.slot(0x31C, lambda em, a: f.out(a[0], st['me' if a[1] == pet else 't' if a[1] == toy else 'pt']), 2)
    f.slot(0x32C, lambda em, a: f.out(a[0], st['rs'] if a[1] == pet else st['rt']), 2)
    f.slot(0x270, lambda em, a: 0, 1)                                        # IsThisAPet
    f.slot(0xE8, lambda em, a: a[0], 1)                                      # MapFromUBall
    f.slot(0x34C, lambda em, a: st['shelf'], 1)
    f.slot(0x354, lambda em, a: 0, 0)
    f.slot(0x368, lambda em, a: 0, 1)
    f.slot(0x378, lambda em, a: st['rot'], 1)
    f.slot(0x374, lambda em, a: st['overlap'], 1)
    f.slot(0x534, lambda em, a: 0, 0)                                        # CheckForCustomLocomoteConditions
    f.slot(0x540, lambda em, a: 0, 0)                                        # CheckForBlendAlign
    f.slot(0x81C, lambda em, a: 0, 1)                                        # MapAndPlayPetSound
    f.slot(0x484, pop, 1)                                                    # PopScript: the script has ended
    f.slot(0x818, lambda em, a: 0, 1)                                        # MakeVocalSound
    this(pvt, 0x38, place, 3)                                                # SetDrawPoint
    this(avt, 0x6C, lambda em, a: st['horizon'], 1)                          # GetHorizonAt
    this(gvt, 0xC, lambda em, a: tok, 0)
    this(gvt, 0x5C, say('status'), 1)
    get_speed = e.alloc(16)                              # AlpoSprite::GetSpeed: fld qword [spd]; ret
    e.write(get_speed, b'\xDD\x05' + struct.pack('<I', spd) + b'\xC3')
    e.w32(tvt + 0x280, get_speed)
    _jmp(e, 0x00584FA2, e.stub(lambda em, a: a[0], 5))
    _jmp(e, 0x0054ED90, e.stub(say('state'), 1, 'thiscall'))                 # PetSprite::NewState
    gait = e.stub(say('gait'), 0)                        # 0x004C3252 the gait choice: note it and leave
    e.write(0x004C3252, b'\xE8' + struct.pack('<i', gait - 0x004C3257))
    _jmp(e, 0x004C3257, 0x004C4683)

    def tick(c):
        st.clear()
        st.update(c)
        del log[:]
        e.write(spd, struct.pack('<d', c['speed']))
        e.call(0x004C26A0, pet, 0, 0, this=0)
        return [list(x) for x in log]

    e.w32(pet + 0x3DD8, toy)
    e.w32(pet + 0x3D84, 0x21)
    cases = _walk_cases(random.Random(51), args.n)
    js = run_js([{'kind': 'walkEnd', 'cases': cases}])[0] if args.js else None
    seen = {}
    for i, c in enumerate(cases):
        for k in _WALK + ('f3E08',):
            e.w32(pet + int(k[1:], 16), c[k] & 0xFFFFFFFF)
        for k in _WALK_B:
            e.w8(pet + int(k[1:], 16), c[k])
        e.w32(pet + 0x3D88, c['mode'])
        want = tick(c)
        seen[str(want)] = seen.get(str(want), 0) + 1
        got = _walk_py(c)
        r.check(got == want, 'walk %d %r: emu %r py %r' % (i, c, want, got))
        if js is not None:
            r.check(js[i] == want, 'walk %d %r: emu %r js %r' % (i, c, want, js[i]))
    # PlanSniffSprite: its own step 2.0 sets the walk up on this pet, then the dog on top of the toy, facing it
    pt = e.alloc(0x200)
    for off, name, n in ((0x50, 'UpdatePlan', 1), (0x54, 'PlanSuccess', 0), (0x58, 'PlanFailure', 0), (0x68, 'goto', 2)):
        this(gvt, off, say(name), n)
    f.slot(0x3B0, lambda em, a: 0, 0)                                        # LookForward
    f.slot(0x6A4, say('walk'), 1)                                            # LocomoteToSprite1
    f.slot(0x340, lambda em, a: 0, 1)                                        # GetSpriteHoldingSprite1
    f.slot(0x35C, lambda em, a: 0, 1)                                        # IsSpriteInContainer1
    e.w32(pet + 0x3E08, 130)
    e.w32(pt + 4, 0x56)
    e.w32(pt + 0x14, toy)
    e.w32(pt + 0x34, 1)
    e.w32(pt + 0x38, 8)
    del log[:]
    e.call(0x00506720, pet, pt, this=0)
    r.check(log == [['walk', toy]] and e.s32(pet + 0x3D7C) == -1, 'PlanSniffSprite 2.0: %r +0x3D7C %d' % (
        log, e.s32(pet + 0x3D7C)))
    e.w8(pet + 0x3DA4, 1)
    e.w8(pet + 0x3DC8, 0)
    on = dict(cases[0], me=[500, 500], t=[500, 500], rs=[450, 450, 550, 550], rt=[480, 490, 520, 510], rot=0, horizon=0,
              area=1, shelf=0, overlap=1)
    for n in range(300):
        e.w32(pet + 0x4B78, n)                           # gaits pushed so far
        w = tick(dict(on, speed=(0.0, 1.0, 20.0)[n % 3]))
        r.check(w == [['gait']], 'PlanSniffSprite step 2, gait %d: %r' % (n, w))
    e.w32(pt + 0x38, 9)                                  # its phase 1, at any age: no way out
    for age in (0, 14, 15, 100, 100000):
        e.w32(pt + 0x3C, age)
        e.w32(pt + 0x40, age)
        del log[:]
        e.call(0x00506720, pet, pt, this=0)
        r.check(log == [], 'PlanSniffSprite 2.1 at ticks/14 %d: %r' % (age, log))
    r.notes.append('outcomes %s' % seen)
    return r


# ----------------------------------------------------------------------------------- hopturn
HOP_FRAMES = (10, 7, 15)     # DOG.scp action 288 (UAction 0x45), scripts 0, 1, 2: the frames between
#                              enableFudgeAim(0) and disableFudgeAim(0)


def test_hopturn(args, Result, run_js):
    import fudger as FG
    r = Result("Fudger::InternalUpdate over a hop's turn")
    e = Emu()
    p = e.alloc(0xB8)
    turns = list(range(-128, 129))
    js = run_js([{'kind': 'hopTurn', 'turns': turns, 'frames': HOP_FRAMES}])[0] if args.js else None
    for j, frames in enumerate(HOP_FRAMES):
        short = []
        for i, d in enumerate(turns):
            f = FG.make_fudgers('pet')[0]
            f.set_aim_rate(2000)
            f.set_aim_target(d)
            f.aim_off = 0
            e.write(p, f.to_bytes())
            want = got = 0
            for _ in range(frames):
                want = s32(e.call(0x004448E0, want & 0xFFFFFFFF, this=p))
                got = f.internal_update(got)
            r.check(got == want, 'turn %d, %d frames: emu %d py %d' % (d, frames, want, got))
            if js is not None:
                r.check(js[j][i] == want, 'turn %d, %d frames: emu %d js %d' % (d, frames, want, js[j][i]))
            if want != d:
                short.append(d)
        r.notes.append('%d frames: turns not finished %s' % (frames, short))
        r.check(147 - 256 in short or frames != 10, 'the turn of the nursing Bulldog ends')
    return r


# ---------------------------------------------------------------------------------- goaltail
def _all_goal_executes():
    """{goal: (function, VA from its docstring)} of every module that has GOAL_EXECUTES."""
    import glob
    import importlib
    import inspect
    import os
    import re
    import sceneanim  # noqa: F401  (first: the toy modules import each other in a circle)
    out = {}
    here = os.path.dirname(os.path.abspath(__file__))
    for path in sorted(glob.glob(os.path.join(here, '*.py'))):
        with open(path, encoding='utf-8') as fh:
            if not re.search(r'^GOAL_EXECUTES = ', fh.read(), re.M):
                continue
        for g, fn in importlib.import_module(os.path.basename(path)[:-3]).GOAL_EXECUTES.items():
            m = re.search(r'Execute\s+0x(00[0-9A-F]{6})', inspect.getdoc(fn) or '')
            if m:
                out[g] = (fn, int(m.group(1), 16))
    return out


class _Trap(Exception):
    """The body calls something the test does not have: the case is left out."""


def test_goaltail(args, Result, run_js):
    import re
    import goalmanager as GM
    r = Result('Goal::Execute at status 1..5')
    e = Emu()
    pet, vt, gm, gvt, g, sp, shl = (e.alloc(n) for n in (0x5000, 0x1000, 0x100, 0x200, 0x400, 0x5000, 0x600))
    for o in range(0, 0x1000, 4):                        # any virtual call but the four below ends the case
        e.w32(vt + o, 0x6F000000 + o)
    for o in range(0, 0x200, 4):
        e.w32(gvt + o, 0x6E000000 + o)
    for o, v in ((pet, vt), (sp, vt), (gm, gvt), (pet + 0x3D54, gm), (gm + 0x14, g), (SHL_PTR, shl)):
        e.w32(o, v)
    log = []
    e.w32(gvt + 0xC, e.stub(lambda em, a: g, 0, 'thiscall'))
    e.w32(gvt + 0x14, e.stub(lambda em, a: log.append('update') or 0, 0, 'thiscall'))
    e.w32(gvt + 0x18, e.stub(lambda em, a: em.w32(g + 0x34, a[0]) or 0, 1, 'thiscall'))
    _jmp(e, 0x00584FA2, e.stub(lambda em, a: a[0], 5))

    class B:
        def __init__(self, t):
            self.sprite, self.rng, self.shl = 'me', GM.MsvcRand(5), _Stub(b2B=0)
            self.vm, self.log = _Stub(env=_Stub(shl_30=0)), []
            self.gm = _Stub(goals=[t], active_goal_token=lambda: t, update_goals=lambda: self.log.append('update'),
                            set_active_goal_status=lambda v: setattr(t, 'status', v))

        def __getattr__(self, k):
            if re.match(r'f[0-9A-F]{4}$', k):
                return 0
            raise _Trap(k)
    goals = _all_goal_executes()
    jobs = [(gid, st, mode) for gid in sorted(goals) for st in (1, 2, 3, 4, 5) for mode in range(6)]
    js = run_js([{'kind': 'goalTail', 'cases': jobs}])[0] if args.js else None
    seen, jseen, left = 0, 0, set()
    for i, (gid, st, mode) in enumerate(jobs):
        fn, va = goals[gid]
        e.write(g, bytes(0x140))
        for o, v in ((4, gid), (0x14, sp), (0x24, sp), (0x34, st), (0x3C, mode)):
            e.w32(g + o, v)
        del log[:]
        e.holdrand = 5
        try:
            e.call(va, pet, g, this=0)
        except Exception:                                # noqa: BLE001  (a virtual call into the trap)
            left.add(gid)
            continue
        want = [e.s32(g + 0x34), e.s32(g + 0x3C), len(log)]
        t = GM.GoalToken(gid, 0, 'sp', 'sp', 0, 0, 0)
        t.status, t.f3C, t.pt.a28, t.pt.a2c, t.pt.a30 = st, mode, 0, 0, 0
        b = B(t)
        try:
            fn(b, t)
        except (_Trap, AttributeError):                  # AttributeError: a GoalManager call the stub lacks
            left.add(gid)
            continue
        seen += 1
        got = [t.status, t.f3C, len(b.log)]
        r.check(got == want, 'goal 0x%X status %d mode %d: emu %r py %r' % (gid, st, mode, want, got))
        if js is not None and js[i] == 'none':
            r.check(False, 'goal 0x%X has no JS twin' % gid)
        elif js is not None and js[i] is not None:
            jseen += 1
            r.check(js[i] == want, 'goal 0x%X status %d mode %d: emu %r js %r' % (gid, st, mode, want, js[i]))
    r.notes.append('%d goals, %d cases of %d compared (js %d); goals with a case left out: %s' % (
        len(goals), seen, len(jobs), jseen, ' '.join('%X' % x for x in sorted(left))))
    return r


def _jmp(e, va, to):
    e.write(va, b'\xE9' + struct.pack('<i', to - va - 5))


TESTS = {'arrive': test_arrive, 'catch': test_catch, 'carrydock': test_carrydock,
         'shelfdock': test_shelfdock, 'walkend': test_walkend, 'hopturn': test_hopturn, 'goaltail': test_goaltail}
