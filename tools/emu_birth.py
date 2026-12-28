"""birthlive of tools/emu_tests.py: whole pets from mating to birth (docs/reverse-engineering/notes/birth.md).  Two pets of the original's own files are
loaded, live in a scene, mate by their own goals; days later the mother comes out and gives birth, and mother and
newborn live on.  The world is tools/emu_pet.py's (whole pets, nothing between their parts replaced) with the files,
windows and pictures of tools/emu_family.py; the port's side is a session (tools/oberon.py) whose scene is emptied the
same way.  Compared after every tick: what livingpet compares, the heart, the messages posted and the files.

    python tools/emu_birth.py [BREED BREED] [--seed0 N] [--n N] [--ticks N] [--trace] [-v] [--js]
"""
import base64
import json
import os
import random
import struct
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
if HERE not in sys.path:
    sys.path.insert(0, HERE)
import emu_family as EF  # noqa: E402                    (first: it sets the heap's size)
import emu_pet as EP  # noqa: E402
import emu_toys as T  # noqa: E402
import lnz as LZ  # noqa: E402
import petfile as PF  # noqa: E402
import petfudge  # noqa: E402
from emu import EmuError  # noqa: E402

FW = EF.FamilyWorld


def copy(x):
    return json.loads(json.dumps(x))


BIRTH_DIALOG, GROWING_DIALOG, TO_HOST, CARRY_BABY = 0x00481800, 0x00480BC0, 0x0054A610, 0x0051DDF0
HART_CTOR, HART_INIT = 0x00562CD0, 0x00562E20
START = 900000000
VK_RETURN = 13


class BirthWorld(EP.PetWorld):
    """PetWorld with a disk, windows and pictures: the pets come from files and go back to them."""
    _files, _windows, _pictures = FW._files, FW._windows, FW._pictures
    loadinfo, stream_out, mode, make, bring_out = FW.loadinfo, FW.stream_out, FW.mode, FW.make, FW.bring_out
    pet_info, adopted, adopted_loadinfo, load_files = FW.pet_info, FW.adopted, FW.adopted_loadinfo, FW.load_files

    def __init__(self, breeds=EF.ALL):
        self.epoch = START
        super().__init__()
        e, env = self.e, self.env
        e.max_insns = 0
        e.call(EF.CFLTCVT_INIT)
        self._files()
        self._windows()
        self._pictures()

        def clock(p):
            t = self.epoch + env.ticks * 30 // 1000
            if p:
                e.w32(p, t)
            return t
        env.imp('time', clock, 1, cdecl=True)
        self.answers = []
        vt = e.u32(e.u32(T.G_CASE))                      # the case is a plain AlpoSprite here: FixIconList has nothing to fix
        e.w32(vt + 0x2EC, e.stub(lambda em, a: 0, 2, 'thiscall'))
        env.imp('DialogBoxParamA', self._dialog, 5)
        self._patch(0x0047DB30, lambda em, a: em.reg('ecx'), 0)                     # AdoptFonts::Init
        if not e.u32(0x00640A48):
            e.w32(0x00640A48, e.alloc(0x200))            # g_DlgGlobals
        h = self._sprite('hart', HART_CTOR, T.G_HART)
        e.call(HART_INIT, 1000, this=h)
        self.hart = h
        e.w32(e.u32(0x00643420) + 0x3650, e.alloc(0x20000))
        e.w32(EF.G_SSV, e.alloc(0x40))
        e.w8(self.shl + 0x2C, 1)
        e.write(self.shl + 0x240, b'Me\0')
        self.mtime, self.found, self.real = {}, [], {}
        for b in breeds:
            m = env.module(b)
            if m not in env.dlls:
                env.map_dll(m, EF.breed_path(b))
        self.breeds = list(breeds)
        e.write(EF.PETZ, struct.pack('<3I', e.alloc(0x430 * len(breeds)), 0, len(breeds)))
        for b in breeds:
            path = env.cstr('\\Resource\\%s\\%s' % (b.split('/')[0], os.path.basename(EF.breed_path(b))))
            e.call('XDownload::GetLoadInfoFromDLL', EF.PETZ, int(b.startswith('Dogz')), path)
        assert e.u32(EF.PETZ + 4) == len(breeds)
        self.live = []

    def clock(self, tick, now):
        self.env.ticks, self.epoch = tick, now

    def _dialog(self, _inst, tid, _wnd, _proc, arg):
        """DialogBoxParamA: the player's answer (the pet's name, the player's), as the dialog's proc leaves it."""
        tid &= 0xFFFF
        a = self.answers.pop(0) if self.answers else None
        self.log.append(['dialog', tid, arg, self.e.rand_calls])
        if a:
            self.e.write(self.e.resolve('g_DlgPetName'), a[0].encode() + b'\0')
            self.e.write(self.shl + 0x240, a[1].encode() + b'\0')
        return int(bool(a))

    def start(self, c):
        """The case's pets out of their files, as Sprite_Case::LoadPetz makes them."""
        e = self.e
        self.reset()
        self.toy, self.names[self.hart] = '', 'hart'
        self.begin(c['seed'])
        self.clock(0, c['now'])
        self.mode(2)
        e.w32(self.shl + 0x30, 1)
        e.w32(self.shl + 0x35C, c['new_day'])
        self.fds.clear()
        self.load_files(c['files'])
        e.holdrand = c['seed']
        for k, at in c['out']:
            self.come_out(k, at)

    def found_pets(self):
        """The pets there are, in the order of g_PetSpriteList; new ones get their names."""
        for p in FW.pet_sprites(self):
            if p not in self.pets:
                self.named(p)

    def named(self, p):
        k = len(self.pets)
        self.pets.append(p)
        self.names[p] = 'pet%d' % k
        for off, n in ((0x4AE0, 'pt4AE0'), (0x4AF0, 'pt4AF0'), (0x4B00, 'pt4B00')):
            self.names[self.e.u32(p + off)] = n if not k else '%s.%d' % (n, k)

    def come_out(self, k, at):
        e = self.e
        p = self.bring_out(next(i for i, (li, _pi) in enumerate(self.adopted()) if li[2:].split(b'\0')[0].decode() == k))
        if e.u8(p + 0x1C8):                              # her baby has grown up: she goes, the child comes out alone
            e.call('Oberon::FixShouldIBeDeleted', this=T.G_OBERON)
            p = next(q for q in FW.pet_sprites(self) if q not in self.pets)
        self.named(p)
        gm = e.u32(p + 0x3D54)                           # then as PetWorld.new_pet
        self.v(gm, 0x2C, 0)
        e.w8(p + 0x3E10, 0)
        e.w32(p + 0x3B70, 50)
        e.w8(p + 0x32A0, 0)
        e.w8(p + 0x4913, 1)
        self.v(p, 0x918)
        e.w32(p + 0x492C, 0)
        self.v(p, 0x38, self.buf, *at)
        e.w8(gm + 0x20, 1)
        self.found_pets()
        dep = e.s16(p + 0x4904)
        if dep != -1:                                    # CarryBaby as in InitPetSprite 0x0054DEF7 (SwitchToNewEnvironment let go of it), then StateExitPetDoor's cue 0 (0x004A335A .. 0x004A3406): the baby in her mouth
            x = next(q for q in self.pets if e.s16(q + 0x3698) == dep)
            e.call(CARRY_BABY, this=p)
            e.w8(x + 0x3E10, 0)
            e.w8(x + 0x32A0, 0)
            ball = self.v(p, 0xE8, 3)
            self.v(p, 0xFC, x, 0, 0, ball, 0x24 if self.v(x, 0x18C, 1) == 0 else 0x36)
            e.call(TO_HOST, x, p + 0x3430, 0, this=T.G_OBERON)
        return p

    def dialog(self, kind, idx, answers):
        """WM_USER 0x864 / 0x865 come round: DoBirthDialog, DoGrowingUpDialog."""
        self.answers[:] = answers
        self.e.call(BIRTH_DIALOG if kind == 10 else GROWING_DIALOG, idx)

    def posts(self):
        return [[a[1] - 0x864 + 10, a[2]] for a in self.log if a[0] == 'post' and a[1] in (0x864, 0x865)]

    def lovers(self, stage):
        """The first two pets know each other and are at that stage of their courtship (ModifyCourtshipStage)."""
        e = self.e
        for a, b in ((0, 1), (1, 0)):
            p, q = self.pets[a], self.pets[b]
            self.v(p, 0x750, q)                          # SetFreshPetAffinity
            e.call('Personality::SetTemporaryAffinity', q + 0x39B8, e.alloc_words([2, stage]), this=self.personality(p))

    def personality(self, p):
        return self.e.u32(p + 0x4BDC)

    def list_of(self, host):
        return [x for x in super().list_of(host) if x is not None and x[:1] != '?']

    def state(self, like):
        d = super().state(like)
        e, h = self.e, self.hart
        d['hart'] = [e.s32s(h + 0x140, 4), e.s32(h + 0x3C84), e.s32(h + 0x3C78),
                     [e.read_cstr(h + o).decode('latin1') for o in (0x3C88, 0x3D88, 0x3E88)]]
        return d


class BirthSide(EP.PetSide):
    """The port: a session of its own for each case."""

    def __init__(self):
        import born
        import oberon as OB
        import petbrain as PB
        import shell as SH
        born.merge_into(PB)
        born.install(OB.Oberon)
        reg = SH.Registry({'First Time Run': 0, 'Pets in Playpen': [0, 0], 'Want Banner Help': 0})
        self.ob = ob = OB.Oberon(1, reg, [], stage=None, now=START, only=['Family Room', 'Adoption Center'])
        self.run = r = ob.run
        r.mod = None
        r.sc = dict(r.sc, adjRegion=r.sc.get('adjRegion', []) + T.GARDEN)
        r.area, r.toys, r.props, r.beh, r.ledges, r.vars = [], [], {}, {}, [], {}
        r.crib[:] = [q for q in r.crib if q['id'] == ob.hart.s['id']]
        ob.mice = []

    def start(self, c):
        import goalmanager as GM
        import petmodule as PM
        ob, r = self.ob, self.run
        for k in ('dll_goals', 'dll_plans', 'dll_states'):              # the session's toys': the original's scene has none
            GM.reg_list(r, k).clear()
        r.case = None
        self.begin(c['seed'])
        for q in ob.runs():
            q.tick = 0
        ob.tick, ob.now, ob.shl.f274, ob.shl.f30, ob.shl.f2C = 0, c['now'], 2, 1, 1
        r.now = c['now']
        r.clock = ob.wall_clock
        ob.shl.f35C, ob.shl.f240 = c['new_day'], 'Me'
        ob.statics.pop('Vertex4List', None)
        ob.requests.clear()
        ob.posted.clear()
        ob.adopted, ob.made, ob.qpc_n = [], [], 0
        ob.store = {n: b for n, (b, _t) in c['files'].items()}
        PM.load_adopted_pets(ob)
        r.rng.s = c['seed']
        for k, at in c['out']:
            self.come_out(k, at)

    def come_out(self, k, at):
        import hostchar as HC
        ob = self.ob
        b = ob.make_adopted_pet(self.run, next(q for q in ob.adopted if q['name'] == k))
        ob.start_pet(b, True)
        if b.pet.s['vars'].get('delete'):
            self.run.fix_should_i_be_deleted()
            b = next(q for q in ob.all_pets() if q not in self.pets)
        self.pets.append(b)
        self.hook(b)
        b.gm.set_goal_processing(False)
        b.f3E10, b.f32A0, b.f4913 = 0, 0, 1
        b.set_z(50)
        HC.switch_to_new_environment(b)
        b.f492C = 0
        b.set_draw_point(*at)
        b.gm.processing = True
        self.found_pets()
        if b.f4904 != -1:
            x = b.find_pet_by_id(b.f4904)
            b.carry_baby()
            x.f3E10 = x.clip_on = 0
            b.set_control_sprite(x.sprite, b.map_from_uball(3), 0x24 if x.adj_species == 0 else 0x36)
            b.host_carried(x)

    def dialog(self, kind, idx, answers):
        import born
        self.ob.events.clear()
        g = (born.do_birth_dialog if kind == 10 else born.do_growing_up_dialog)(self.ob, idx)
        answers = list(answers)
        try:
            next(g)
            while True:
                g.send(answers.pop(0) if answers else None)
        except StopIteration:
            pass
        ob, r = self.ob, self.run
        r.events += [x for x in ob.events if x[2] in EP.SEEN]
        ob.events.clear()

    def found_pets(self):
        for b in self.ob.all_pets():
            if b not in self.pets:
                self.pets.append(b)
                self.hook(b)

    def lovers(self, stage):
        for a, b in ((0, 1), (1, 0)):
            p, q = self.pets[a], self.pets[b]
            p.set_fresh_pet_affinity(q.sprite)
            p.set_temporary_affinity(q.sprite, [2, stage])

    def state(self):
        d = super().state()
        d['crib'] = [x for x in d['crib'] if x[:3] in ('pet', 'toy', 'har')]
        h = self.ob.hart
        d['hart'] = [list(h.s['rect']), h.countdown, h.state, [bytes(n).decode('latin1') for n in h.names]]
        return d

    def tick(self):
        self.asked = []
        ob = self.ob
        ob.tick += 1
        for q in ob.runs():
            if q is not self.run:
                q.tick = ob.tick
        ob.shl.f360 = ob.tick
        T.PySide.tick(self)


def diff(emu, port):
    out = EP.diff(emu, port)
    if emu['hart'] != port['hart']:
        out.append(('hart', emu['hart'], port['hart']))
    return out


def flat(p):
    return dict(EP.flat(p), hart=p['hart'])


def js_case(c, py):
    """The case with what the JS side needs to know."""
    import fudger
    fields = {'f.': set(), 'pi.': set()}
    for b in py.pets:
        for k in py.pet_state(b):
            for pre in fields:
                if k.startswith(pre):
                    fields[pre].add(k[len(pre):])
    made = list(py.ob.made)
    mem = {n: LZ.MEM_LNZ[n.rsplit('/', 1)[1].upper()] for k in made for n in k.split('|') if n.rsplit('/', 1)[1].upper() in LZ.MEM_LNZ}
    return dict(c, files={n: base64.b64encode(b).decode() for n, (b, _t) in c['files'].items()}, made=made, mem_lnz=mem, garden=T.GARDEN,
                posts=c.get('posts', []), dialog=c.get('dialog', []), tok=[n for n, _ in EP.GP.TOK], pt=[n for n, _ in EP.GP.PT],
                vm=[n for n, _o, _c in EP.VM], ball=[[n, k if isinstance(k, int) else 0] for n, _o, k in EP.BALL],
                fud=[n for _o, n, _c in fudger._LAYOUT], fields={k: sorted(v) for k, v in fields.items()})


def js_report(js, c, frames, files):
    """The first tick where the two ports part, and the files."""
    out = []
    for t, d in EP.js_diff([(flat(p), copy(pe)) for p, pe in frames], js['frames']):
        out.append('  JS tick %s' % t)
        out += ['     ' + ' | '.join(str(y)[:300] for y in x) for x in d[:40]]
    if js['names'] != c['names']:
        out.append('  JS names %s | %s' % (c['names'], js['names']))
    a = {n: PF.read_pet(b) for n, b in files.items()}
    b = {n: PF.read_pet(base64.b64decode(x)) for n, x in js['files'].items()}
    x, y = (EF.canonical([{'adopted': [], 'files': q}])[0]['files'] for q in (a, b))
    return out + ['  JS files ' + q for q in names(a, b) + EF.differences(x, y)[:20]]


_W = {}


def world():
    if 'w' not in _W:
        _W['w'] = BirthWorld()
    return _W['w']


def pair(seed):
    """Two breeds of one species (Bunny and Pig do not mate)."""
    rng = random.Random('pair %d' % seed)
    q = [b for b in EF.ALL if b.startswith(('Catz', 'Dogz')[seed % 2]) and b not in ('Catz/Bunny', 'Dogz/Pig')]
    return [rng.choice(q), rng.choice(q)]


def make_case(w, breeds, seed, ticks):
    """Two adult pets as files of the original's: Ann (female) and Bob."""
    rng = random.Random('birth %s %d' % (' '.join(breeds), seed))
    cs = EF.Cases(w, rng)
    w.asked = []
    files = dict([cs.file(breeds[0], 3000, 'Ann', female=1, neutered=0, age=60), cs.file(breeds[1], 3001, 'Bob', female=0, neutered=0, age=60)])
    out = [[k, [300 + 350 * k + rng.randrange(0, 200), rng.randrange(420, 660)]] for k in rng.choice(((0, 1), (1, 0)))]
    out = [[('Ann', 'Bob')[k], at] for k, at in out]
    return {'kind': 'birthLive', 'seed': rng.randrange(1 << 32), 'now': cs.now, 'new_day': 0, 'files': files, 'out': out, 'ticks': ticks,
            'stage': 4, 'ops': []}, rng, cs


def birth_case(w, breeds, seed, ticks, due=True):
    """Ann comes out two days after she and Bob mated (PetSprite::Mate alone), and gives birth; not `due`: a day after."""
    c, rng, cs = make_case(w, breeds, seed, ticks)
    w.start(dict(c, out=[['Ann', [300, 500]], ['Bob', [600, 500]]]))
    assert w.e.call(EF.PET_MATE, w.pets[0], w.pets[1]) & 0xFF
    assert w.v(w.pets[0], 0x910) & 0xFF

    def earlier(p):
        if p['pregnancy'] is not None:
            p['pregnancy']['conceived'] -= int(1.5 * 86400) if due else 0
    cs.now += int(1.1 * 86400)
    files = cs.saved(earlier)
    both = rng.random() < 0.5
    out = [['Ann', [rng.randrange(300, 700), rng.randrange(450, 650)]]] + ([['Bob', [rng.randrange(300, 700), rng.randrange(450, 650)]]] if both else [])
    return dict(c, files=files, now=cs.now, new_day=1, out=out, stage=None, seed=rng.randrange(1 << 32), dialog=[['Kit', 'Me']] if due else []), rng, cs


def baby_case(w, breeds, seed, ticks, age=3):
    """She comes out again with the baby, which is that old by now (12: grown up)."""
    c, rng, cs = birth_case(w, breeds, seed, ticks)
    w.start(dict(c, out=[['Ann', [300, 500]]]))
    for kind, idx in w.posts():
        w.dialog(kind, idx, c['dialog'])
    assert w.v(w.pets[0], 0x910) & 0xFF

    def older(p):
        if p['dependent_pet'] is not None:
            p['dependent_pet']['pod']['biorhythms'][8] = age
    cs.now += int(0.4 * 86400)
    files = cs.saved(older)
    c = dict(c, files=files, now=cs.now, new_day=0, seed=rng.randrange(1 << 32), dialog=[['Kit', 'Me']])
    if age >= 12 and len(c['out']) == 1:
        c['out'] = c['out'] + [['Bob', [650, 550]]]
    return c, rng, cs


def namesake_case(w, breeds, seed, ticks):
    """The baby grown up, and another pet has its name by now: DIALOG 187 asks for a new one."""
    c = baby_case(w, breeds, seed, ticks, 12)[0]
    k = next(n for n in c['files'] if 'bob' in n.lower())
    b, t = c['files'][k]
    p = PF.read_pet(b)
    p['loadinfo']['name'] = b'Kit' + bytes(253)
    files = {n: v for n, v in c['files'].items() if n != k}
    files[k[:k.lower().index('bob')] + 'Kit.pet'] = (PF.write_pet(PF.seal(p)), t)
    return dict(c, files=files, out=[q for q in c['out'] if q[0] != 'Bob'], dialog=[['Max', 'Me']])


def compare_files(w, py):
    """Every pet saved (SavePetToDisk): the files of both."""
    import petmodule as PM
    live = FW.pet_sprites(w)
    for p in live:
        if not w.e.u8(w.e.u32(p + 0x4B74) + 0x5BBA2):
            w.v(p, 0x910)
    for b in py.ob.all_pets():
        if not b.petzinfo.f5BBA2:
            PM.save_pet_to_disk(py.ob, b)
    a = {w.real.get(n, n).split('\\')[-1].lower(): PF.read_pet(b) for n, b in sorted(w.fs.items())}
    b = {n.lower(): PF.read_pet(x) for n, x in sorted(py.ob.store.items())}
    if sorted(a) != sorted(b):
        return ['%s | %s' % (sorted(a), sorted(b))]
    own = [(i, bytes(w.e.read_cstr(p + 0x369A))) for i, p in enumerate(w.pets)]
    mine = [(i, bytes(b.loadinfo['name']).split(b'\0')[0]) for i, b in enumerate(py.pets)]
    out = [] if [n for _, n in own] == [n for _, n in mine] else ["the pets' own names (+0x369A): %s | %s" % (own, mine)]
    # s_AdoptedPetLoadInfo: the names whole, what is behind the NUL too
    lst, n = w.e.u32(0x643CC8), w.e.u32(0x643CCC)
    theirs = [bytes(w.e.read(lst + 0x430 * i + 2, 0x100)) for i in range(n)]
    ours = [bytes(q['loadinfo']['name']) for q in py.ob.adopted]
    if theirs != ours:
        out.append('the names in the list: %s | %s' % tuple([x.rstrip(b'\0') for x in q] for q in (theirs, ours)))
    x, y = (EF.canonical([{'adopted': [], 'files': q}])[0]['files'] for q in (a, b))
    return out + names(a, b) + EF.differences(x, y)


def names(a, b):
    """The files' names whole: what is behind the NUL (tools/emu_family.py canonical leaves it out)."""
    x, y = ({n: bytes(q['loadinfo']['name']) for n, q in z.items()} for z in (a, b))
    return ['name of %s: %s | %s' % (n, x[n].rstrip(b'\0'), y[n].rstrip(b'\0')) for n in x if n in y and x[n] != y[n]]


def temporary(x):
    """Event 0xB (a sprite is gone) of a sprite without a name: LnzInfo::Mate's temporary pets, which the port does not make."""
    return x[0] == 'push' and x[2] == 11 and (str(x[1])[:1] == '?' or x[3] == 'new')


def run_case(w, c, verbose=False, tracing=False):
    """-> [(tick, differences)], the port's frames, the text about the first split of rand()"""
    py = BirthSide()
    w.start(c)
    py.start(c)
    bad, frames, text, was, c['goals'] = [], [], '', {}, {}
    if c.get('dialog'):
        want, got = w.posts(), [list(q) for q in py.ob.posted + py.ob.requests]
        if want != got:
            bad.append(('posts', [('posts', want, got)]))
        py.ob.requests.clear()
        py.ob.posted.clear()
        c['posts'] = want
        for kind, idx in want:
            w.dialog(kind, idx, c['dialog'])
            py.dialog(kind, idx, c['dialog'])
    if c.get('stage') is not None:
        w.lovers(c['stage'])
        py.lovers(c['stage'])
    w.e.call('Host::FixZOrder', 1, this=w.area)
    py.run.fix_zorder(True)

    def look(t):
        w.found_pets()
        py.found_pets()
        p = py.state()
        q = w.state(p)
        gone = [x for x in w.log if temporary(x)]
        w.log = [x for x in w.log if x not in gone]
        for k, a in q['pets'].items():
            b = p['pets'].get(k)
            if b is None:
                continue
            if gone:                                     # LnzInfo::Mate's own pets go: only PrintOutGoals' flag
                a['f.f4B58'] = b['f.f4B58']
            if a.get('pi.f9BC') and b.get('pi.f9BC'):    # QueryPerformanceCounter
                a['pi.f9BC'] = b['pi.f9BC']
            if a.get('pi.f5BC00') and b.get('pi.f5BC00'):                               # (a pointer | the entry's id)
                a['pi.f5BC00'] = b['pi.f5BC00']
        d = diff(q, p)
        ev = [x[:-1] for x in w.log if x[:2] != ['event', 11] and x[0] not in ('post', 'dialog', 'voiceRebuildPetNames')]
        w.log = []
        pe = [x for x in py.events() if not temporary(x)]
        for kind in ('pushes', 'steps', 'sounds'):
            a, b = ([x for x in q if EP.kind_of(x) == kind] for q in (ev, pe))
            if kind == 'sounds':
                a, b = (sorted(x, key=lambda y: str(y[1]) if y[0] == 'sound' else '') for x in (a, b))
            if a != b:
                d.append((kind, a, b))
        frames.append([p, pe])
        for b in py.pets:                                # what they came to do
            g = b.gm.goals[0].goal
            if g > 0:
                c['goals'][g] = c['goals'].get(g, 0) + 1
        if verbose:
            for i, b in enumerate(py.pets):
                g = b.gm.goals[0]
                now = (b.sm.cur, g.goal, g.pt.plan, g.pt.step)
                if verbose == 'steps' and was.get(i) == now and not d:
                    continue
                was[i] = now
                print(t, i, 'state %02X goal %02X plan %02X step %d' % (b.sm.cur, g.goal & 0xFF, g.pt.plan & 0xFF, g.pt.step),
                      p['pets']['pet%d' % i]['rect'], 'draws', len(py.asked), 'BAD %d' % len(d) if d else '')
        if d:
            bad.append((t, d))
        return d
    w.tracing = py.tracing = tracing
    look('made')
    mated = None
    for t in range(c['ticks']):
        ops = [['move', 3, 3]]
        h = py.ob.hart
        if h.run is not None and h.countdown == 0:       # the heart has been looked at: Enter
            ops.append(['keydown', VK_RETURN])
            mated = mated or t
        elif mated is not None:
            ops.append(['keyup', VK_RETURN])
        c['ops'].append(ops)
        for op in ops:
            py.input(op)
            w.input(op)
        py.tick()
        w.tick()
        d = look(t)
        if any(x[0] == 'rand' for x in d):
            text = EP.compare_asked(w, py) if tracing else ''
            break
    else:
        d = compare_files(w, py)
        if d:
            bad.append(('files', [('files', x, '') for x in d[:20]]))
    c['mated'] = mated
    c['names'] = [[bytes(q['loadinfo']['name']).decode('latin1') for q in py.ob.adopted],
                  [bytes(b.loadinfo['name']).split(b'\0')[0].decode('latin1') for b in py.pets]]
    c['end'] = {n.lower(): b for n, b in py.ob.store.items()}
    c['js'] = js_case({k: v for k, v in c.items() if k != 'end'}, py)
    return bad, frames, text


def report(bad, c, limit=40):
    seen, out = set(), []
    for t, d in bad:
        new = [x for x in d if x[0] not in seen or t == 'files']
        seen |= {x[0] for x in d}
        if new:
            out.append('  tick %s' % t)
            out += ['     ' + ' | '.join(str(y)[:300] for y in x) for x in new[:limit]]
    return out


# (kind, breeds, seed, ticks): the mating (seed 1: at tick 1352), the pregnant mother, the birth, the baby at an age
LIVES = [('mating', ('Catz/Calico', 'Catz/Tabby'), 1, 1500), ('pregnant', None, 1, 300), ('birth', None, 1, 400), ('birth', None, 13, 500),
         ('birth', None, 12, 400), (3, None, 3, 300), (5, None, 23, 400), (12, None, 21, 300), ('namesake', None, 21, 60)]


def one(w, kind, breeds, seed, ticks):
    breeds = list(breeds or pair(seed))
    if kind == 'mating':
        return make_case(w, breeds, seed, ticks)[0]
    if kind == 'namesake':
        return namesake_case(w, breeds, seed, ticks)
    if isinstance(kind, int):
        return baby_case(w, breeds, seed, ticks, kind)[0]
    return birth_case(w, breeds, seed, ticks, kind == 'birth')[0]


def birthlive(args, Result, run_js):
    """Whole pets from mating to birth (LIVES), the original against tools/ and faithful/, tick by tick, and their files."""
    r = Result('mating, birth and newborns')
    w = world()
    for kind, breeds, seed, ticks in LIVES:
        c = one(w, kind, breeds, seed, ticks)
        bad, frames, _ = run_case(w, c)
        lines = report(bad, c) or js_report(run_js([c['js']])[0], c, frames, c['end'])
        for _ in frames:
            r.check(True, '')
        if kind == 'mating':
            r.check(c['mated'] is not None, 'mating seed %d: they did not mate' % seed)
        if lines:
            r.check(False, '%s seed %d: %s' % (kind, seed, ' '.join(x.strip() for x in lines[:6])))
    r.notes.append('%d lives, %d ticks' % (len(LIVES), sum(x[3] for x in LIVES)))
    return r


TESTS = {'birthlive': birthlive}

if __name__ == '__main__':
    import argparse
    import time
    ap = argparse.ArgumentParser()
    ap.add_argument('breeds', nargs='*')
    ap.add_argument('--seed0', type=int, default=1)
    ap.add_argument('--n', type=int, default=1)
    ap.add_argument('--ticks', type=int, default=300)
    ap.add_argument('--birth', action='store_true', help='the birth, not the mating')
    ap.add_argument('--pregnant', action='store_true', help='she comes out before her time')
    ap.add_argument('--baby', type=int, help='she comes out with the baby, this old (12: grown up)')
    ap.add_argument('--js', action='store_true', help='the JS port too, against the Python port')
    ap.add_argument('--trace', action='store_true')
    ap.add_argument('-v', action='store_true')
    ap.add_argument('--steps', action='store_true', help='-v, only where a goal, plan step or state changes')
    a = ap.parse_args()
    t0 = time.time()
    w = world()
    print('world %.0f s' % (time.time() - t0), flush=True)
    for sd in range(a.seed0, a.seed0 + a.n):
        t0, brs = time.time(), a.breeds or pair(sd)
        c, rng, cs = baby_case(w, brs, sd, a.ticks, a.baby) if a.baby is not None else birth_case(w, brs, sd, a.ticks, a.birth) if a.birth or a.pregnant else make_case(w, brs, sd, a.ticks)
        bad, frames, text = run_case(w, c, 'steps' if a.steps else a.v, a.trace)
        lines = report(bad, c)
        if a.js and not lines:
            from emu_tests import run_js
            lines = js_report(run_js([c['js']])[0], c, frames, c['end'])
        print('seed %d %s: %d ticks, mated %s, %s (%.0f s)' % (sd, brs, len(frames) - 1, c['mated'], 'DIFFER' if lines else 'equal', time.time() - t0))
        print('  goals (ticks): ' + ' '.join('%02X:%d' % q for q in sorted(c['goals'].items())))
        print('\n'.join(lines + ([text] if text else [])), flush=True)
