"""GoalManager under emulation (tools/emu_tests.py `goalpick`): a real GoalManager object with 10 random goals,
the pet's own GenerateNewGoal, MaybeAddPauseGoal, FilterGoal, DispatchGoals, AreWeAsleep... all the original's
code, against tools/goalmanager.py and faithful/goalmanager.js.  Asked (logged and answered from the case, as in
tools/emu_filters.py): each goal's Filter and Execute, each plan's Execute, the attitudes, the biorhythms, the
sprites' places.  Compared: the 10 slots, the saved goal, the to-do list, the history, the pet's fields."""
import os
import struct

import emu_filters as EF
from emu_filters import Explorer, Missing, Mock, World, _O, compare, func_ends, norm

GM_VT, TOKEN_VT, PLAN_VT = 0x0059BE24, 0x0059A980, 0x0059A974
REG_PLANS = 0x006428A0
NOW = 1000000000
# the goals that turn up: ids the code names (0x0A CarryPet, 0x18 Eat, 0x30 InvestigateSprite, 0x57 .. 0x59 the
# sleeps, 0x45 Pause, 0x34 LookAroundAtToys, ...), one of each kind of goal bytes, and a few plain ones
POOL = [0x00, 0x05, 0x07, 0x0A, 0x18, 0x1A, 0x23, 0x25, 0x2C, 0x30, 0x34, 0x37, 0x42, 0x45, 0x47, 0x52, 0x57, 0x58,
        0x59, 0x5F, 0x61, 0x63, 0x68]
PRIOS = [0x19, 0x19, 0x32, 0x32, 0x3C, 0x4B, 0x4B, 0x61, 0x62, 0x63, 100]
FIELDS = ('f3E20', 'f3E08', 'f3EF8', 'f3310', 'f338C', 'f3388', 'f3389', 'f3CE8', 'f1C', 'f44', 'f4D8')
# token fields: (name, offset, size); the PlanToken's from its own start (+0x40)
TOK = [('goal', 4), ('sp1', 0x14), ('sp2', 0x24), ('a28', 0x28), ('a2c', 0x2C), ('a30', 0x30), ('status', 0x34),
       ('priority', 0x38), ('f3C', 0x3C), ('f134', 0x134), ('f138', 0x138), ('f13C', 0x13C)]
PT = [('plan', 4), ('sp1', 0x14), ('sp2', 0x24), ('a28', 0x28), ('a2c', 0x2C), ('a30', 0x30), ('status', 0x34),
      ('step', 0x38), ('ticks14', 0x3C), ('step_ticks14', 0x40), ('ticks', 0x44), ('step_ticks', 0x48), ('goto', 0x4C)]
REQ = [('weight', 0x34), ('goal', 4), ('priority', 0x38), ('sp1', 0x14), ('sp2', 0x24), ('a28', 0x28), ('a2c', 0x2C),
       ('a30', 0x30)]
EF.RET.update({'filter': 'F', 'execute': 'X', 'plan_execute': 'i', 'attitude_towards_goal': 'i', 'do_i_know_of_sprite': 'b',
               'map_from_uball': 'i', 'detach_sprites': 'v', 'get_any_off_edge_point': 'T'})
EF.DRAWS = EF.re.compile(EF.DRAWS.pattern[:-1] + '|execute|plan_execute)')
# op -> (vtable slot of GoalManager, or a PetSprite one as ('pet', slot); argument kinds: T goal token, p the active plan, S sprite)
OPS = {
    'add_goal': (0x10, 'T'), 'search_goals': (0x40, 'iiSS'), 'search_and_add_goal': (0x3C, 'iiSSb'),
    'new_add_goal_from_to_do_list': (0x48, 'b'), 'new_already_doing_something_on_to_do_list': (0x44, ''),
    'get_current_goal_of': (8, 'gSSi'), 'update_goals': (0x14, ''), 'set_goal_processing': (0x2C, 'b'),
    'delete_all_goals_with_sprite': (0x30, 'Sb'), 'delete_all_goals_beyond_index': (0x34, 'ib'),
    'trim_goals': (0x38, 'qk'), 'plan_success': (0x54, ''), 'plan_failure': (0x58, ''),
    'set_plan_step_status': (0x5C, 's'), 'update_plan': (0x50, 'p'), 'setup_go_to_step': (0x68, 'pn'),
    'generate_new_goal': (('pet', 0x2DC), ''), 'maybe_add_pause_goal': (('pet', 0x2E0), 'g'),
}
RESULT = {'new_already_doing_something_on_to_do_list': 'b', 'maybe_add_pause_goal': 'b', 'get_current_goal_of': 'slot'}


class PickWorld(World):
    def __init__(self):
        super().__init__()
        e, vt = self.e, self.vt
        for off in (0x134, 0x2DC, 0x2E0, 0x2E4, 0x2E8, 0x2F8, 0x2FC, 0x314, 0x7F4, 0x7F8, 0x904):
            e.w32(vt + off, e.u32(EF.PET_VT + off))
        self.stub_at(vt + 0xE8, lambda t, a: self.ask('map_from_uball', self.args('i', a)), 1)
        self.stub_at(vt + 0x3A4, lambda t, a: self.ask('detach_sprites', self.args('ii', a)), 2)
        self.stub_at(vt + 0x980, lambda t, a: self._put(a[1], self.ask('get_any_off_edge_point', [self.sp(a[0])])), 2)
        self.jmp(0x004CD290, self.stub(lambda t, a: self.ask('attitude_towards_goal', [self.read(a[0], TOK)[:6]]), 1))
        self.jmp(0x004CD690, self.stub(
            lambda t, a: self.ret('b', self.ask('do_i_know_of_sprite', [self.sp(e.u32(a[0] + 12))])), 1))
        self.gvt2 = e.alloc_words([e.u32(GM_VT + 4 * i) for i in range(27)])
        self.stub_at(self.gvt2 + 0x28, lambda t, a: 0, 0)           # PrintOutGoals: a debug window
        # the registries, with a NULL before them: DispatchGoal / DispatchPlan(-1) read data[-1]
        ids = {g: i for i, g in enumerate(self.goals)}
        fl = self.stub(lambda t, a: self._filter(ids[t], a), 9)
        ex = self.stub(lambda t, a: self._execute(ids[t], a[1]), 2)
        for g in self.goals:
            gv = e.alloc_words([0, ex, 0, fl])
            e.w32(g, gv)
        e.w32(EF.REG_GOALS, e.alloc_words([0] + self.goals) + 4)
        self.plans = [e.alloc(0x20) for _ in range(111)]
        pids = {p: i for i, p in enumerate(self.plans)}
        pv = e.alloc_words([0, self.stub(lambda t, a: self._plan(pids[t], a[1]), 2), 0, 0])
        for i, p in enumerate(self.plans):
            e.w32(p, pv)
            e.w32(p + 0xC, i)
        e.w32(REG_PLANS, e.alloc_words([0] + self.plans) + 4)
        e.w32(REG_PLANS + 4, len(self.plans))
        e.handlers[e.slot_of['time']] = lambda: NOW
        e.uc.mem_write(self._next, b'\xDB\x44\x24\x04\xDB\x44\x24\x08\xDE\xE9\xC3')      # fild; fild; fsubp; ret
        e.w32(0x00597378, self._next)                               # difftime
        self._next += 16
        self.mark = e.heap_mark()

    def _filter(self, gid, a):
        if gid not in self.c['goals']:
            return 0
        r = self.ask('filter', [gid, EF.s32(a[1]), EF.s32(a[2]), self.sp(self.e.u32(a[4] + 12)), self.sp(self.e.u32(a[5] + 12))])
        if r[0] == 0:
            return 0
        e = self.e
        e.w32(a[3], r[1])
        e.w32(a[4] + 12, self.adr[r[2]])                 # the link stays where it is: nothing reads it here
        e.w32(a[5] + 12, self.adr[r[3]])
        for p, v in zip(a[6:], r[4:]):
            e.w32(p, v)
        return r[0]

    def _execute(self, gid, tok):
        st, plan = self.ask('execute', [gid, EF.s32(self.e.u32(tok + 0x34))])
        self.e.w32(tok + 0x34, st)
        self.e.w32(tok + 0x44, plan)

    def _plan(self, i, pt):
        self.e.w32(pt + 0x34, self.ask('plan_execute', [i, self.e.s32(pt + 0x34), self.e.s32(pt + 0x38)]))

    def invent(self, name, kind, args):
        r = self.rng
        if name == 'filter':
            if r.random() < 0.3:
                return [0]
            return [r.choice([1, 5, 20, 33, 60, 100, 600]), r.choice([0x19, 0x4B, 0x4B, 0x62, 0x63]),
                    r.choice(['empty', 'toy1', 'toy2', 'cursor']), r.choice(['empty', 'cursor', 'pet2']),
                    r.randrange(-1, 3), r.randrange(-1, 2), -1]
        if name == 'execute':
            return [r.choice([0, 0, 0, 1, 1, 3, 5]), r.choice([-1, 3, 0x36, 110])]
        if name == 'plan_execute':
            return r.choice([1, 1, 1, 0, 2, 3, 4, 5])
        if name == 'attitude_towards_goal':
            return r.choice([50, 50, 60, 49, 100, 99, 0])
        if name == 'map_from_uball':
            return r.choice([0, 7])
        if name == 'get_distance_to_sprite1':
            return r.choice([0, 50, 259, 260, 500])
        if name == 'get_what_this_sprite_is_holding1':
            return r.choice(['empty', 'toy1', 'toy2'])
        if name == 'my_get1_alpo_by_adj':
            return r.choice(['empty', 'toy1'])
        if name == 'get_pet_biorhythm2_of':
            return r.choice([0, 9, 50, 100])
        return super().invent(name, kind, args)

    def read(self, p, fields):
        out = []
        for n, o in fields:
            out.append(self.sp(self.e.u32(p + o)) if n[:2] == 'sp' else self.e.read(p + o, 1)[0] if n == 'f138' else self.e.s32(p + o))
        return out

    def write(self, p, fields, vals):
        for (n, o), v in zip(fields, vals):
            if n[:2] == 'sp':
                self.smart(p + o - 12, 0 if v == 'null' else self.adr[v])
            elif n == 'f138':
                self.e.w8(p + o, v)
            else:
                self.e.w32(p + o, v)

    def op(self, name, c, rng):
        """-> [result, slots, saved, saved_time, todo, history, the pet's fields], the log, the draws."""
        e, pet = self.e, self.adr['pet']
        self.setup(c, rng)
        gm = e.alloc(0x200)
        e.call(0x004B88A0, this=gm)
        e.w32(gm, self.gvt2)
        e.w32(gm + 0x10, pet)
        e.w8(gm + 0x20, c['processing'])
        e.w32(pet + 0x3D54, gm)
        slots = e.u32(gm + 0x14)
        for i, (t, p) in enumerate(c['stack']):
            self.write(slots + i * 0x140, TOK, t)
            self.write(slots + i * 0x140 + 0x40, PT, p)
        e.w32(gm + 0x164, 5)
        if c['todo']:
            d = e.alloc(0x3C * len(c['todo']))
            for i, q in enumerate(c['todo']):
                e.w32(d + 0x3C * i, 0x0059A9DC)
                self.write(d + 0x3C * i, REQ, q)
            self._put(gm + 4, [d, len(c['todo']), len(c['todo'])])
        for o in ('f3E20', 'f3E08', 'f3310', 'f338C', 'f3CE8'):
            e.w32(pet + int(o[1:], 16), c[o])
        for o in ('f3EF8', 'f3388', 'f3389'):
            e.w8(pet + int(o[1:], 16), c[o])
        e.w32(self.info + 0x1C, c['f1C'])
        e.w32(self.info + 0x44, NOW - c['f44'])
        e.w32(self.shl + 0x4D8, c['f4D8'])
        e.w32(0x00643204, self.ret('S', c['grab']))                 # AlpoSprite::s_UserGrab_ptr
        self.smart(pet + 0x3B80, self.adr['toy1'])
        self.smart(pet + 0x3EFC, self.adr['toy1'])
        e.w32(pet + 0x3B90, 5)
        e.w8(pet + 0x4B9A, 0)
        off, kinds = OPS[name]
        words = []
        for k, v in zip(kinds, c['args']):
            if k == 'S':
                words.append(self.adr[v])
            elif k == 'T':
                q = e.alloc(0x140)
                e.call(0x004B7980, this=q)
                self.write(q, TOK, v)
                words.append(q)
            elif k == 'p':
                words.append(slots + 0x40)
            else:
                words.append(0xCDCDCD00 | v if k == 'b' else v)
        e.holdrand, e.rand_calls = c['seed'], 0
        va = e.u32(self.gvt2 + off) if isinstance(off, int) else e.u32(self.vt + off[1])
        r = e.call(va, *words, this=gm if isinstance(off, int) else pet, max_insns=3000000)
        kind = RESULT.get(name)
        c['ans'] = self.used
        res = [r & 0xFF if kind == 'b' else -1 if kind == 'slot' and not r else (r - slots) // 0x140 if kind == 'slot' else 0]
        res.append([[self.read(slots + i * 0x140, TOK), self.read(slots + i * 0x140 + 0x40, PT)] for i in range(10)])
        res.append([self.read(gm + 0x24, TOK), self.read(gm + 0x64, PT)])
        res.append(e.s32(gm + 0x164))
        d, n = e.u32(gm + 4), e.s32(gm + 8)
        res.append([self.read(d + 0x3C * i, REQ) for i in range(n)])
        d, n = e.u32(gm + 0x168), e.s32(gm + 0x16C)
        res.append([list(e.s32s(d + 12 * i + 4, 2)) for i in range(n)])
        res.append([self.sp(e.u32(pet + 0x3B8C)), e.s32(pet + 0x3B90), self.sp(e.u32(pet + 0x3F08)), e.read(pet + 0x4B9A, 1)[0],
                    e.read(pet + 0x3388, 1)[0], e.read(pet + 0x3389, 1)[0], e.s32(pet + 0x3CE8)])
        return res, self.log, e.rand_calls


# ------------------------------------------------------------------------------------------------ the cases
def random_token(r, empty):
    pt = [r.choice([-1, 3, 0x36]), r.choice(['empty', 'toy1', 'cursor']), r.choice(['empty', 'toy2']), -1, r.randrange(-1, 3), -1,
          r.randrange(6), r.choice([-1, 0, 1, 2, 3, 4, 6, 9]), 0, 1, r.choice([5, 13, 27]), r.choice([0, 13, 20]), r.choice([-1, -1, 8])]
    if empty:
        return [[-1, 'null', 'null', -1, -1, -1, r.choice([0, 0, 0, 1]), 0, 0, 0, 0, 0],
                [-1, 'null', 'null', -1, -1, -1, 0, -1, 0, 0, 0, 0, -1]]
    return [[r.choice(POOL), r.choice(['empty', 'empty', 'toy1', 'toy1', 'toy2', 'cursor']), r.choice(['empty', 'empty', 'cursor', 'pet2']),
             r.choice([-1, 0, 1]), r.randrange(-1, 2), -1, r.choice([0, 1, 1, 1, 2, 3, 4, 5]), r.choice(PRIOS), 0, r.randrange(3),
             int(r.random() < 0.25), r.randrange(3)], pt]


def random_case(r, name):
    n = r.choice([0, 1, 1, 2, 3, 4, 6, 9, 10])
    stack = [random_token(r, False) for _ in range(n)]
    if r.random() < 0.8:
        stack.sort(key=lambda t: -t[0][7])
    for t in stack[1:]:
        t[0][6] = r.choice([0, 2])
    args = []
    for k in OPS[name][1]:
        if k == 'T':
            t = random_token(r, False)[0]
            if stack and r.random() < 0.4:
                t[0], t[1] = r.choice(stack)[0][:2]
            args.append(t[:6] + [0, r.choice(PRIOS + [0, 0x4B, 0x4B]), 0, 0, 0, 0])
        elif k == 'S':
            args.append(r.choice(['empty', 'empty', 'toy1', 'toy2', 'cursor', 'pet2', 'pet']))
        else:
            args.append({'b': r.randrange(2), 'g': r.choice(POOL + [-1]), 'q': r.choice(PRIOS), 's': r.randrange(6),
                         'n': r.randrange(12), 'p': 0, 'i': r.randrange(-1, 5), 'k': 2}[k])
    todo = []
    if name.startswith('new_'):
        for _ in range(r.randrange(6)):
            t = random_token(r, False)[0]
            if stack and r.random() < 0.5:
                t = r.choice(stack)[0]
            todo.append([r.choice([0, 1, 7, 50, 200]), t[0], r.choice([t[7], 0x19, 0x4B])] + t[1:6])
    return dict(EF.random_params(r, [0]), args=args, stack=stack + [random_token(r, True) for _ in range(10 - n)], todo=todo,
                goals=r.sample(POOL, r.randrange(7)), processing=int(r.random() < 0.8),
                shl2b=int(r.random() < 0.25), shl274=r.choice([0, 0, 1]), f3E20=r.choice([0, 0x45, 0x46, 0x8B, 0x8C, 500]),
                f3EF8=r.randrange(2), f3310=r.choice([0, 7]), f338C=r.choice([0, 0, 3]), f3388=1, f3389=r.randrange(2),
                f3CE8=r.choice(POOL), f1C=r.choice([0, 9, 10, 50]), f44=r.choice([0, 86399, 86400, 86401, 900000]), f4D8=r.randrange(2),
                f3E08=130, grab=r.choice(['empty', 'empty', 'toy1']))


# ------------------------------------------------------------------------------------------------- the port
def py_op(name, c):
    import goalmanager as GM
    b = Mock(c)
    b.pet, b.ev = None, lambda *a: None

    def execute(gid):
        def f(pet, tok):
            tok.status, tok.pt.plan = b.ask('execute', gid, tok.status)
        return f

    def plan(i):
        def f(pet, pt):
            pt.status = b.ask('plan_execute', i, pt.status, pt.step)
        return f

    def filt(gid):
        def f(pet, ctx, ev, s1, s2):
            r = b.ask('filter', gid, ctx, ev, s1, s2)
            return None if r[0] == 0 else (r[0], r[1], Mock.out(r[2]), Mock.out(r[3])) + tuple(r[4:])
        return f
    gm = b.gm = GM.GoalManager(GM.Registry([GM.GoalEntry(i, str(i), GM.GOAL_BYTES[i], filt(i) if i in c['goals'] else None, execute(i))
                                            for i in range(109)], [GM.PlanEntry(i, str(i), plan(i)) for i in range(111)]), lambda: NOW)
    gm.init_goal_manager(b)
    gm.saved_time, gm.processing = 5, bool(c['processing'])
    for s, (t, p) in zip(gm.goals, c['stack']):
        fill(s, TOK, t)
        fill(s.pt, PT, p)
    gm.todo = [fill(GM.GoalRequestToken(), REQ, q) for q in c['todo']]
    b.petzinfo = _O(f1C=c['f1C'], f44=NOW - c['f44'])
    b.shl.f4D8 = c['f4D8']
    for k in ('f3310', 'f338C', 'f3388', 'f3389', 'f3CE8', 'f3EF8'):
        setattr(b, k, c[k])
    b.user_grab_sprite, b.f3B8C, b.f3B90, b.f3F08, b.f4B9A = Mock.out(c['grab']), 'toy1', 5, 'toy1', 0
    b.attitude_towards_goal = lambda t: b.ask('attitude_towards_goal', [getattr(t, n) for n, _ in TOK[:6]])
    kinds = OPS[name][1]
    args = [Mock.out(v) if k == 'S' else fill(GM.GoalToken(), TOK, v) if k == 'T' else gm.goals[0].pt if k == 'p'
            else bool(v) if k == 'b' else v for k, v in zip(kinds, c['args'])]
    try:
        r = getattr(gm, name)(*args) if hasattr(gm, name) else getattr(GM, name)(b, *args)
    except Missing as ex:
        return ['asks ' + str(ex)], b.log, b.rng.draws
    kind = RESULT.get(name)
    dump = lambda s: [take(s, TOK), take(s.pt, PT)]                # noqa: E731
    return [int(r) if kind == 'b' else (-1 if r is None else [s is r for s in gm.goals].index(True)) if kind == 'slot' else 0,
            [dump(s) for s in gm.goals], dump(gm.saved), gm.saved_time, [take(q, REQ) for q in gm.todo],
            [list(h) for h in gm.history],
            [norm(b.f3B8C), b.f3B90, norm(b.f3F08), int(b.f4B9A), int(b.f3388), int(b.f3389), b.f3CE8]], b.log, b.rng.draws


def fill(o, fields, vals):
    for (n, _), v in zip(fields, vals):
        setattr(o, n, Mock.out(v) if n[:2] == 'sp' else v)
    return o


def take(o, fields):
    return [norm(getattr(o, n)) for n, _ in fields]


# where the two differ, for the message
def where(want, got):
    if len(got) != len(want):
        return repr(got)
    parts = ('result', 'slots', 'saved', 'saved_time', 'todo', 'history', 'pet')
    out = []
    for n, a, b in zip(parts, want, got):
        if a != b:
            if n == 'slots':
                out += ['slot %d emu %s port %s' % (i, x, y) for i, (x, y) in enumerate(zip(a, b)) if x != y][:2]
            else:
                out.append('%s emu %s port %s' % (n, a, b))
    return '; '.join(out)


def check(r, what, want, got):
    if want[0] != got[0]:
        r.check(False, '%s: %s; draws %d/%d; %s' % (what, where(want[0], got[0]), want[2], got[2], EF.logdiff(want[1], got[1])))
    else:
        compare(r, what, [0, want[1], want[2]], [0, got[1], got[2]])


def test_goalpick(args, Result, run_js):
    EF._port()
    r = Result('GoalManager')
    w, ends = PickWorld(), func_ends()
    e = w.e
    only = os.environ.get('FILTERS', '')
    jobs, want, total = [], [], 0
    for i, (name, (off, _)) in enumerate(OPS.items()):
        if only and not EF.re.search(only, name):
            continue
        va = e.u32(w.gvt2 + off) if isinstance(off, int) else e.u32(w.vt + off[1])
        spans = [(va, ends[va])]
        if name == 'add_goal':                           # and what it calls
            spans += [(a, ends[a]) for a in (e.u32(w.vt + 0x2E8), e.u32(w.vt + 0x314), e.u32(w.vt + 0x2E4))]
        x = Explorer(w, spans, 9000 + i)
        rng = x.rng
        x.make = lambda name=name, rng=rng: random_case(rng, name)
        cases, crashes = x.explore(max(100, args.n // 3), lambda c, name=name: w.op(name, c, x.rng))
        for c, res in cases:
            what = '%s%s' % (name, c['args'])
            check(r, what + ' py', res, py_op(name, c))
            jobs.append([name, c])
            want.append(res)
        total += len(cases)
        runs, hit, n = x.missed()
        if runs:
            r.notes.append('not reached: %s %d/%d: %s' % (name, hit, n, ' '.join('%06X-%06X' % tuple(q) for q in runs)))
        for k, v in crashes.items():
            r.notes.append('%s: the original faults in %d cases (left out): %s' % (name, v, k))
    if args.js:
        for i in range(0, len(jobs), 2000):
            js = run_js([{'kind': 'goalpick', 'names': EF.js_names(), 'now': NOW, 'ops': {k: v[1] for k, v in OPS.items()}, 'results': RESULT,
                          'tok': [n for n, _ in TOK], 'pt': [n for n, _ in PT], 'req': [n for n, _ in REQ], 'cases': jobs[i:i + 2000]}])[0]
            for (name, c), res, got in zip(jobs[i:], want[i:], js):
                check(r, '%s%s js' % (name, c['args']), res, got)
    r.notes.append('%d operations, %d cases' % (len(OPS), total))
    return r
