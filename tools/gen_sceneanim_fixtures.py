#!/usr/bin/env python3
"""Fixtures for tests/sceneanim_cases.mjs: animated scene runs from tools/sceneanim.py.

  python tools/gen_sceneanim_fixtures.py      -> fixtures/sceneanim/cases.json

Each case runs one scene from a state, seed and tick0 for N ticks (with optional clicks, and
optional `mouse` operations {tick: [[op, x, y], ...]} with op press / release / move, applied
after that tick's click and before its step: drags) and
records per tick the area's draw order with every animated sprite's frame and rect, the events
(sounds, pet events), the rand() state and the md5 of the screen after XStage::DrawSprites
(stage='dirty', tools/xstage.py); the last tick's whole composition as an md5.  Cases come
from each behaviour module's FIXTURES list (tools/scenebeh/<Scene>.py), else one default run, and
from the toy modules' FIXTURES (tools/toybeh/<Name>.py, each case naming its `scene`).  Per tick
the toys' physics state is recorded too (`toys`: id, state +0x3C18, speed, angle, depth, adj).
Event arguments that are sprites (a travel scene's host pet's brain events) are recorded as their
ids, the pet's point sprites as 'pt:<name>'.  A case's `gift` [tick, var, toy] (harness only: the
original's 1 in 10000 gift) gives the host in run.vars[var] that toy before that tick's step, as
SpawnHost's tail does (tools/hostchar.py give_gift, add_host_goal with the cursor).

Session cases (`session` true; tools/oberon.py FIXTURES): a whole session (tools/oberon.py Oberon:
every area built at start-up) from a seed, a registry (`registry`: value name -> value) and the
adopted pets (`adopted`, each with its `lnz`), with `goto` {frame: area name} (Go To before that
frame's DoDrawFrame; frames count the switch frames too).  Per frame: the current area, whether it
ran (false: a switch frame), the g_ShlGlobals frame counter, the area's order / animated sprites,
the events, the rand() state, the screen md5, and the pets (id, area, rect, brain state).  The
last frame's current area composed as an md5.  With `timer` the frames are PetzApp_TimerFrame (skipped
timer messages: `ran` null) and the case may have `now` (time(NULL) at start-up), `reseed` (Oberon's:
each InitMouseSprite's Randomize; default tools/mice.py SAME_STREAM), `mouse` {frame:
[[press|release|move, x, y(, button)]]} and `answers` {frame: the answer to the dialog / menu / box up}
before that frame, `follow` (more of `mouse`, waiting for the pets: class Follow; written out as plain `mouse`), `keys` {frame: [Ctrl+letter control codes]} (Oberon.accelerator, after the
answers), `commands` {frame: [menu ids]} (Oberon.command: a menu item picked, after the keys), `work_h` (the work area's height: the Go To menu's caps), `knows_toys` (test setup: the pets have
lived with every toy, tools/oberon.py let_pets_know_toys; else a pet first looks at each), `expect`
(what the session is for: not_shown; a case that does not show it prints NOT SHOWN and the exit code
is 1: re-time it, --seek N tries `reseed` 1..N), and `quit_reload` {frame, seed, now, reseed}: PetzApp quits there and a new session
starts on the same registry and Adopted Petz store; per frame also the UI request up (ob.ui), and
at the end the store's md5s, the adopted pets, Pets in Playpen and the LNZ of each pet new_pet made.

The tips bar (tools/banner.py) is on by default and draws from every session's random stream.  So that the cases
made before it was ported keep their streams, a session case runs with the option off ("Want Banner Help" 0,
written into the case's `registry`, where the JS reads it too) unless it has `banner` True (tools/
fixtures_banner.py) or sets the value itself.

  --only TEXT    only the cases whose name contains TEXT (repeatable: any of them)
  --list         print the case names and stop
  --out PATH     write there instead (tests/sceneanim_cases.mjs reads $SCENEANIM_FIX if set)
"""
import collections
import hashlib
import importlib
import json
import os
import re
import sys
import types
import warnings

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.append(HERE)
import scene as S  # noqa: E402
import sceneanim as SA  # noqa: E402
import textdraw as TD  # noqa: E402

OUT = os.path.join(S.ROOT, 'fixtures', 'sceneanim', 'cases.json')


def ids(ev):
    """An event's arguments with sprites (scene dicts) as their ids and point sprites (they have a
    `name` and a `place`: tools/locomote.py PointSprite) as 'pt:<name>', a brain or PetSprite as
    its sprite's id, for JSON."""
    return [ids(a) if isinstance(a, (list, tuple)) else a['id'] if isinstance(a, dict)
            else 'pt:' + a.name if hasattr(a, 'place') and hasattr(a, 'name')
            else a.pet.s['id'] if hasattr(a, 'pet') and hasattr(a.pet, 's')
            else a.s['id'] if hasattr(a, 's') and isinstance(a.s, dict) else a for a in ev]


MISSING = {}                                      # case name -> what its `expect` did not get


def event_labels(e):
    """The names `expect` counts an event [tick, actor, what, args] by: a pet's or a mouse's brain event
    `what` and `what:first argument`, any other `actor.what` and `actor.what:first argument`."""
    who, what, a = str(e[1]).split(':')[0], e[2], e[3]
    if what in ('pet', 'mouse') and isinstance(a, list) and a and a[0] == 'brain':
        name, a = a[1], a[2:]
    else:
        name = who + '.' + what
    return (name, '%s:%s' % (name, a[0])) if isinstance(a, list) and a else (name,)


CALL = re.compile(r'([\w-]+):(\w+)(?:\((.*)\))?(?:=(.*))?$')


def _through(f, hook):
    """f's code swapped for one that calls hook(f as it was, args, kwargs): every reference to f goes through
    it.  -> its own code (to put back)."""
    old = f.__code__
    assert not old.co_freevars, f
    own = types.FunctionType(old, f.__globals__, f.__name__, f.__defaults__)
    own.__kwdefaults__ = f.__kwdefaults__
    with warnings.catch_warnings():                     # ('str' object is not callable: HOOK is filled in below)
        warnings.simplefilter('ignore')
        src = compile("def via(*a, **k):\n return 'HOOK'('OWN', a, k)\n", '<calls>', 'exec', dont_inherit=True)
    code = next(x for x in src.co_consts if isinstance(x, types.CodeType))
    f.__code__ = code.replace(co_consts=tuple({'HOOK': hook, 'OWN': own}.get(x, x) for x in code.co_consts))
    return old


class CallCount:
    """The calls `expect`'s `calls` {spec: at least so many} asks for, counted while the session runs (the
    functions' code is swapped meanwhile; nothing of the run changes).  A spec: 'module:function' of the
    reference (the module's file name), with '(x)' its first argument after self / the brain as repr, '=x' what
    it returned; 'a > b': b called while a runs."""

    def __init__(self, specs):
        self.n = collections.Counter()
        self.old = []
        inner = {}
        for s in specs:
            *outer, last = [CALL.match(x.strip()).groups() for x in s.split('>')]
            inner.setdefault(last[:2], []).append((s, outer, last))
        for (mod, name), want in inner.items():
            path = next(x for x in ('%s', 'toybeh.%s', 'scenebeh.%s')
                        if os.path.exists(os.path.join(HERE, *(x % mod).split('.')) + '.py'))
            m = importlib.import_module(path % mod)
            n = len(self.old)
            for f in [getattr(k, '__dict__', {}).get(name) for k in [m] + [v for v in vars(m).values() if isinstance(v, type)
                                                                      and v.__module__ == m.__name__]]:
                if isinstance(f, types.FunctionType) and f.__module__ == m.__name__:
                    self.old.append((f, _through(f, self.hook(want))))
            assert len(self.old) > n, 'expect: no function %s:%s' % (mod, name)

    def hook(self, want):
        def called(own, a, k):
            code = own.__code__
            names = code.co_varnames[:code.co_argcount]
            first = a[1] if len(a) > 1 and names[0] in ('self', 'b') else a[0] if a else None
            hits = [w for w in want if (w[2][2] is None or repr(first) == w[2][2]) and self.within(w[1])]
            r = own(*a, **k)
            for s, _outer, last in hits:
                if last[3] is None or repr(r) == last[3]:
                    self.n[s] += 1
            return r
        return called

    @staticmethod
    def within(outer):
        """The functions of `outer` are running, the last innermost."""
        f = sys._getframe(2)
        for mod, name, _arg, _ret in reversed(outer):
            while f is not None and (f.f_code.co_name, os.path.splitext(os.path.basename(f.f_code.co_filename))[0]) != (name, mod):
                f = f.f_back
        return f is not None

    def stop(self):
        for f, code in self.old:
            f.__code__ = code


def not_shown(c, frames, goals, calls=None):
    """What the case's `expect` names that the run did not show: `states` (a pet's brain states), `goals`
    (a pet's active goals), `events` {event_labels name: at least so many}, `calls` {CallCount spec: at least so
    many}, `sprites` (a part of an id the area's order had, or an event's: a toy held is not in the order)."""
    exp = c.get('expect', {})
    seen = {i for f in frames for i in f['order'] + [e[1] for e in f['events']]}
    states = {p[3] for f in frames for p in f['pets']}
    n = collections.Counter(x for f in frames for e in f['events'] for x in event_labels(e))
    return (['state 0x%X' % s for s in exp.get('states', ()) if s not in states]
            + ['goal 0x%X' % g for g in exp.get('goals', ()) if g not in goals]
            + ['%s %d < %d' % (k, n[k], v) for k, v in exp.get('events', {}).items() if n[k] < v]
            + ['%s %d < %d' % (k, calls.n[k], v) for k, v in exp.get('calls', {}).items() if calls.n[k] < v]
            + ['no sprite %s' % x for x in exp.get('sprites', ()) if not any(x in str(i) for i in seen)])


class Follow:
    """A session's `follow`: input that waits for the first pet, so that a moved random stream moves the input with it.
    Steps ({'when': {..}, 'after': n, 'mouse': {offset: [[op, point (, button)], ..]}}, ..), one after the other: from
    the end of the last one (or `from`, a frame) on, once every condition of `when` holds as a frame begins, `mouse` runs from `after`
    frames later on.  Conditions: state, goal, step (the plan's), any of a tuple each; below: the active goal's priority is under it (no
    goal: it is); near: (id, d): that sprite's centre within d of the pet's; within: (id, rect): ditto in rect; has: a sprite with this in its id is in the area.
    A point: x, y or (id, dx, dy) from the centre of that sprite ('pet': the first
    pet) as the op's frame begins.  What was done is put into the case's `mouse`: the JS twin replays that."""

    def __init__(self, steps):
        self.steps, self.i, self.start, self.free, self.done = steps, 0, None, 0, {}

    @staticmethod
    def centre(ob, sid):
        b = next(iter(ob.all_pets()), None)
        s = (b.pet.s if b is not None else None) if sid == 'pet' else next((p for p in ob.run.area if p['id'] == sid), None)
        return None if s is None else ((s['rect'][0] + s['rect'][2]) // 2, (s['rect'][1] + s['rect'][3]) // 2)

    def holds(self, ob, w):
        b = next(iter(ob.all_pets()), None)
        if b is None:
            return False
        g = b.gm.active_goal_token() if hasattr(b, 'gm') else None
        any_of = lambda k, v: k not in w or v in (w[k] if isinstance(w[k], tuple) else (w[k],))
        if not (any_of('state', b.sm.cur) and any_of('goal', g.goal if g else None) and any_of('step', g.pt.step if g else None)):
            return False
        if 'below' in w and g is not None and g.priority >= w['below']:
            return False
        if 'has' in w and not any(w['has'] in str(p['id']) for p in ob.run.area):
            return False
        if 'within' in w:
            q, r = self.centre(ob, w['within'][0]), w['within'][1]
            if q is None or not (r[0] <= q[0] <= r[2] and r[1] <= q[1] <= r[3]):
                return False
        if 'near' in w:
            p, q = self.centre(ob, 'pet'), self.centre(ob, w['near'][0])
            if q is None or max(abs(p[0] - q[0]), abs(p[1] - q[1])) > w['near'][1]:
                return False
        return True

    def ops(self, ob, f):
        """The ops of frame f."""
        out = []
        while self.i < len(self.steps):
            st = self.steps[self.i]
            if self.start is None:
                if f < max(self.free, st.get('from', 0)) or not self.holds(ob, st.get('when', {})):
                    break
                self.start = f + st.get('after', 0)
            for op, *a in st['mouse'].get(f - self.start, []):
                if a and isinstance(a[0], (tuple, list)):
                    sid, dx, dy = a[0]
                    x, y = self.centre(ob, sid) or (0, 0)
                    a = [x + dx, y + dy] + a[1:]
                out.append([op] + list(a))
            if f - self.start < max(st['mouse']):
                break
            self.i, self.start, self.free = self.i + 1, None, f + 1
        if out:
            self.done[str(f)] = out
        return out


def FB_b64(files):
    import base64
    return {k: base64.b64encode(v).decode('ascii') for k, v in files.items()}


def PM_female(e):
    import petmodule as PM
    b = PM.live(e)
    return int(bool(b.petzinfo.f5BBA0 if b is not None else e['petzinfo']['female']))


# Test setup: the ids of "Pets in Playpen" put back into g_ShlGlobals+0x348 two frames after a start, so
# that CheckForPetToComeOut asks for the pet once more at frame 0x38 (a pet left behind at frame 1 comes
# out in the closet gone to).  The original clears them at frame 1 (GetPetsNotOut 0x0056E9CB), the port did
# not when these cases' seeds and mouse tracks were made.
PLAYPEN_AGAIN = (
    'voice: a dog hears come, roll over', 'suckle: a Calico drinks', 'tug of war: the Tug Toy held', 'Catz Plush: a Calico takes',
    'Dogz Plush: a Bulldog takes', 'basket: the user drops a Bulldog', 'basket: a Bulldog jumps into', 'mice: a Calico out in',
    'mice: the user takes a mouse', 'a sweater and a hat land on a Calico', 'will not go in the case with the Bulldog',
    'rides the Sled out of', 'a bubble pops while', 'shut in the Surprise', 'plays with the Yellow Cat Dancer',
    'a clumsy Pig runs past', 'a Labrador leaps for the ball', 'buries the Stick beside')


def run_session_case(c, pal, it):
    """A tools/oberon.py session (see the docstring)."""
    from mice import SAME_STREAM
    given = dict(c.get('add_goal') or {})
    c = dict(c)
    c.setdefault('reseed', SAME_STREAM)
    if c.get('quit_reload') is not None:
        c['quit_reload'] = dict(c['quit_reload'])
        c['quit_reload'].setdefault('reseed', SAME_STREAM)
    import oberon as OB
    import shell as SH
    adopted = [dict(e) for e in c.get('adopted', [])]
    mk = OB.make_lnz_pet(adopted[0]['lnz']) if adopted else None
    kits = {}                                          # the JS kits: one per pet make_pet makes (a new
    if mk is not None:                                 # XBallz each time, as a pet put away and made again)
        mk0 = mk

        def mk(session, run, e):
            lnz = e.get('lnz', adopted[0]['lnz'])
            kits[lnz] = kits.get(lnz, 0) + 1
            return mk0(session, run, e)
    # The tips bar (tools/banner.py): on by default as in the original, where it draws from every session's
    # random stream.  The cases without `banner` are run with the option off, written into their registry.
    registry = dict(c.get('registry', {}))
    if not c.get('banner'):
        registry.setdefault('Want Banner Help', 0)
    reg = SH.Registry(registry)
    store0 = None
    if c.get('store'):                                 # a prepared Adopted Petz store (tools/fixtures_born.py)
        import fixtures_born as FB
        store0 = FB.store(c)
    import fixtures_shellbits as FSB                   # the user's own files (tools/fixtures_shellbits.py)
    files = {'pictures': FSB.pictures(c), 'user_env': FSB.user_env(c)}
    if 'tz' in c:                                      # seconds ahead of UTC
        files['tz'] = lambda t: c['tz']
    ob = OB.Oberon(c.get('seed', 1), reg, adopted, stage='dirty', make_pet=mk, now=c.get('now', 0),
                   reseed=c.get('reseed'), work_h=c.get('work_h'), store=dict(store0) if store0 else None, **files)
    if 'fun_pack' in c:
        ob.fun_pack = c['fun_pack']
    if 'publisher' in c:
        ob.publisher = c['publisher']
    drop = {int(k): v for k, v in c.get('drop', {}).items()}   # the player's own files (tools/petimport.py)
    disk0 = {}
    if c.get('disk') is not None:
        import fixtures_menus
        disk0 = fixtures_menus.disk(c)
        ob.disk.update(disk0)
    if c.get('knows_toys'):                            # test setup: adopted pets that know every toy
        ob.let_pets_know_toys()
    if c.get('tick0'):                                 # test setup: the frame counter it starts at
        ob.tick = c['tick0']
    goto = {int(k): v for k, v in c.get('goto', {}).items()}
    mouse = {int(k): v for k, v in c.get('mouse', {}).items()}
    answers = {int(k): v for k, v in c.get('answers', {}).items()}
    keys = {int(k): v for k, v in c.get('keys', {}).items()}
    commands = {int(k): v for k, v in c.get('commands', {}).items()}
    dress = {int(k): v for k, v in c.get('dress', {}).items()}
    phrases = {int(k): v for k, v in c.get('phrases', {}).items()}   # VOICE: tools/voice.py
    if phrases:
        import voice as VO
        VO.start_session_voice(ob)
    follow = Follow(c.get('follow', ()))
    qr = c.get('quit_reload')
    made = []
    quit_reg = None                                    # the whole registry after the quit
    goals = set()
    frames = []
    texts = []                                         # a frame lists them when they change
    calls = CallCount(c.get('expect', {}).get('calls', {}))
    again = any(t in c['fullname'] for t in PLAYPEN_AGAIN)
    for f in range(c.get('frames', 100)):
        if again and (f == 2 or qr is not None and f == qr['frame'] + 2):
            ob.shl.f348 = list(reg.get('Pets in Playpen', [0, 0]))
        if qr is not None and f == qr['frame']:
            if not qr.get('crash'):                    # (crash: the program died, no PetzApp::Cleanup)
                ob.quit()
            quit_reg = json.loads(json.dumps(reg.values))
            made += ob.made
            diary = ob.diary_file
            ob = OB.Oberon(qr['seed'], reg, [], stage='dirty', now=qr['now'], store=ob.store,
                           reseed=qr.get('reseed'), work_h=c.get('work_h'), **files)
            ob.diary_file = diary
        if f in goto:
            ob.go_to_area_by_name(goto[f])
        if f in answers:
            ob.answer(answers[f])
        for k in keys.get(f, []):
            ob.accelerator(k)
        for k in commands.get(f, []):
            if k == ['wm_close']:                       # WM_CLOSE in a transition scene: refused
                if ob.wm_close():
                    raise ValueError('%s: WM_CLOSE not refused in %s' % (c['name'], ob.current.name))
            elif k[:1] == ['desktop'] if isinstance(k, list) else False:     # the screen and its work area
                import exeareas
                exeareas.set_desktop(ob, k[1], k[2], k[3])
            elif k[:1] == ['size'] if isinstance(k, list) else False:        # the Playpen's window
                import exeareas
                exeareas.resize_playpen(ob, k[1], k[2])
            elif k[:1] == ['space'] if isinstance(k, list) else False:       # the space bar down / up
                ob.space_bar(k[1])
            elif isinstance(k, list):                   # ['photo', button, 1051, 1055]
                ob.photo_command(*k[1:])
            else:
                ob.command(k)
        for op in mouse.get(f, []) + follow.ops(ob, f):
            getattr(ob.run, op[0])(*op[1:])
        if f in drop:                                  # files put into "\\Adopted Petz\\" or (null) removed by hand
            for k, v in drop[f].items():
                if v is None:
                    del ob.store[k]
                else:
                    ob.store[k] = disk0[v]
            ob.files_changed()
        home = c.get('mouse_home', {}).get(str(f))     # test setup: [a mouse, the lair it is put into]
        if home is not None:
            import mice as MI
            MI.move_into_lair(ob, ob.mice[home[0]], MI.lair_list(ob.run)[home[1]])
        goal = given.get(str(f))                       # test setup: [goal, priority, a sprite of the area or None] for the first pet
        if goal is not None:
            import goalmanager as GM
            import petbrain as PB
            sp = next((p for p in ob.run.area if p['id'] == goal[2]), None) if goal[2] else PB.EMPTY
            if sp is not None or not goal[2]:    # (EMPTY is None)
                ob.all_pets()[0].gm.add_goal(GM.GoalToken(goal[0], goal[1], sp, PB.EMPTY))
            else:                                      # not in the area (a mouse in its hole): once it is; the case gets that frame
                given.setdefault(str(f + 1), given.pop(str(f)))
        if f in dress:                     # PORT (test setup): clothes on the first pet (tools/clothes.py)
            import clothes
            clothes.dress_for_test(ob.all_pets()[0].pet, dress[f])
        if phrases:                                    # VOICE: the utterances / audio levels
            VO.apply_input(ob, phrases.get(f, []))
        n_ev = len(ob.events)
        ran = ob.timer_frame() if c.get('timer') else ob.step()
        run = ob.run
        t = TD.texts(run)                              # XDrawText's calls (the pictures hold no glyphs)
        frames.append({**({'texts': t} if t != texts else {}), 'area': ob.current.name, 'ran': ran, 'tick': ob.tick, 'ui': ob.ui,
                       'order': [p['id'] for p in run.area],
                       'sprites': [[p['id'], p['frame'], list(p['rect'])] for p in run.area if p['id'] in run.beh],
                       'events': [[e[0], e[1], e[2], ids(e[3])] for e in ob.events[n_ev:]],
                       'rng': ob.rng.s, 'screen': hashlib.md5(bytes(ob.screen)).hexdigest(),
                       'pets': [[b.pet.s['id'], b.pet.run.name, list(b.pet.s['rect']), b.sm.cur]
                                for b in ob.all_pets()]})
        for b in ob.all_pets():
            g = b.gm.active_goal_token() if hasattr(b, 'gm') else None
            if g is not None:
                goals.add(g.goal)
        texts = t
    calls.stop()
    if follow.done:
        c['mouse'] = {**c.get('mouse', {}), **{k: c.get('mouse', {}).get(k, []) + v for k, v in follow.done.items()}}
    port = ob.run.compose(pal, it)
    made += ob.made
    MISSING[c['fullname']] = not_shown(c, frames, goals, calls)
    out = {'name': c['fullname'], 'session': True, 'seed': c.get('seed', 1), 'reseed': c['reseed'],
           'registry': registry, 'adopted': adopted, 'goto': c.get('goto', {}),
           'has_texts': True, 'frames': frames, 'md5': hashlib.md5(bytes(port)).hexdigest(), 'adopted_kits': kits}
    if phrases:                                        # VOICE
        out['phrases'] = c['phrases']
    import lnz as LZ                                   # the in-memory Linez the session drew
    mem = {n: LZ.MEM_LNZ[n.rsplit('/', 1)[1].upper()] for k in made for n in k.split('|') if n.rsplit('/', 1)[1].upper() in LZ.MEM_LNZ}
    if mem:                                            # (tools/genetics.py newborn_lnz)
        out['mem_lnz'] = mem
    if ob.diary_file is not None:
        out['diary'] = ob.diary_file.hex()
    if c.get('pictures'):
        out['pictures'] = c['pictures']
    if c.get('user_env'):
        out['user_env'] = FSB.env_b64(c)
    if 'fun_pack' in c:
        out['fun_pack'] = c['fun_pack']
    if 'publisher' in c:
        out['publisher'] = c['publisher']
    if 'tz' in c:
        out['tz'] = c['tz']
    if given:
        out['add_goal'] = given
    if c.get('mouse_home'):
        out['mouse_home'] = c['mouse_home']
    if store0:
        out['store0'] = FB.store_b64(store0)
    if c.get('disk') is not None:
        out.update(disk0=FB_b64(disk0), drop=c.get('drop', {}),
                   disk={k: hashlib.md5(v).hexdigest() for k, v in sorted(ob.disk.items())},
                   dlg_flags=[ob.dlg.f16B, ob.dlg.f170], sexes=[PM_female(e) for e in ob.adopted])
    if c.get('knows_toys'):
        out['knows_toys'] = True
    if c.get('tick0'):
        out['tick0'] = c['tick0']
    if again:
        out['playpen_again'] = True
    if c.get('timer'):
        out.update(timer=True, now=c.get('now', 0), reseed=c.get('reseed'), mouse=c.get('mouse', {}), answers=c.get('answers', {}),
                   keys=c.get('keys', {}), commands=c.get('commands', {}), work_h=c.get('work_h'), dress=c.get('dress', {}),
                   quit_reload=qr, made=made, quit_reg=quit_reg,
                   store={k: hashlib.md5(v).hexdigest() for k, v in sorted(ob.store.items())},
                   adopted_end=[[e['id'], e.get('name'), e.get('module')] for e in ob.adopted],
                   reg=reg.get('Pets in Playpen', None))
    return out


def run_case(scene, c, pal, it, stage='dirty'):
    sc = S.load_scene(scene)
    st = S.default_state(sc, c.get('product', 2))
    st['flags'].update(c.get('flags', {}))
    st['choices'].update(c.get('choices', {}))
    start = json.loads(json.dumps(st))
    run = SA.SceneRun(scene, st, c.get('seed', 1), c.get('tick0', 0), stage=stage)
    for name, at, *more in c.get('place', []):         # harness: a toy put in (Host::InitFillToyz);
        t = run.make_toy(name, at, index=more[1] if more[1:] else 0)   # more: [vars set after, class index]
        t['vars'].update(more[0] if more else {})
    clicks = {int(k): v for k, v in c.get('clicks', {}).items()}
    mouse = {int(k): v for k, v in c.get('mouse', {}).items()}
    gift = c.get('gift')
    ticks = []
    for _ in range(c.get('ticks', 300)):
        if run.tick + 1 in clicks:
            run.click(*clicks[run.tick + 1])
        if gift and run.tick + 1 == gift[0] and run.vars.get(gift[1]) is not None:
            import hostchar as HC
            hb = run.vars[gift[1]]
            HC.add_host_goal(hb, HC.give_gift(run, hb, gift[2]), HC.CURSOR)
        for op in mouse.get(run.tick + 1, []):
            getattr(run, op[0])(*op[1:])
        n_ev = len(run.events)
        run.step()
        ticks.append({'order': [p['id'] for p in run.area],
                      'sprites': [[p['id'], p['frame'], list(p['rect'])] for p in run.area if p['id'] in run.beh],
                      'events': [[e[0], e[1], e[2], ids(e[3])] for e in run.events[n_ev:]],
                      'rng': run.rng.s,
                      'toys': [[t['id'], t['vars']['s3C18'], t['vars']['s3BD8'], t['vars']['s3BE0'],
                                t['vars']['s3BF8'], list(t['vars']['adj'])] for t in run.toys]})
        if stage is not None:
            ticks[-1]['screen'] = hashlib.md5(bytes(run.screen)).hexdigest()
    port = run.compose(pal, it)
    return {'name': c.get('fullname') or '%s %s' % (scene, c.get('name', 'default')), 'scene': scene, 'state': start,
            'seed': c.get('seed', 1), 'tick0': c.get('tick0', 0), 'clicks': c.get('clicks', {}),
            'mouse': c.get('mouse', {}), 'gift': c.get('gift'), 'place': c.get('place', []),
            'ticks': ticks, 'md5': hashlib.md5(bytes(port)).hexdigest()}


_PAL = []


def run_job(job):
    """One case of main's list -> (the case, its line of the log)."""
    try:
        return _run_job(job)
    except StopIteration as ex:                          # it would end main's loop over the cases as if they were done
        raise RuntimeError('StopIteration in ' + job[2]) from ex


def _run_job(job):
    if not _PAL:
        pal = S.P.game_palette('8bpp')
        _PAL.extend((pal, S.P.build_itable(pal)))
    scene, c, name = job
    if c.get('session'):
        import fixtures_carry, fixtures_cover, fixtures_leftovers, fixtures_menus, fixtures_petdialogs, fixtures_toys9    # noqa: E401,F401  their stores (fixtures_born.STORES): a worker has not run main
        r = run_session_case(dict(c, fullname=name), *_PAL)
        return r, '%-40s %d frames, %d events' % (name, len(r['frames']), sum(len(t['events']) for t in r['frames'])) + (
            '   NOT SHOWN: ' + ', '.join(MISSING[name]) if MISSING[name] else '')
    r = run_case(scene, dict(c, fullname=name), *_PAL)
    return r, '%-40s %d ticks, %d events' % (name, len(r['ticks']), sum(len(t['events']) for t in r['ticks']))


def seek_one(job):
    """--seek: the case with one `reseed`: (it, what its `expect` did not get)."""
    scene, c, name, s = job
    run_job((scene, dict(c, reseed=s) if s is not None else c, name))
    return s, MISSING[name]


def main(argv):
    import argparse
    ap = argparse.ArgumentParser()
    ap.add_argument('--only', action='append')
    ap.add_argument('--list', action='store_true')
    ap.add_argument('--out', default=OUT)
    ap.add_argument('--jobs', type=int, default=5)       # processes; 1: all in this one
    ap.add_argument('--seek', type=int)                  # seeds to try for each case's `expect`; writes nothing
    a = ap.parse_args(argv)
    jobs = []
    for fn in sorted(os.listdir(os.path.join(HERE, 'scenebeh'))):
        if not fn.endswith('.py') or fn.startswith('_'):
            continue
        scene = fn[:-3]
        mod = importlib.import_module('scenebeh.' + scene)
        for c in getattr(mod, 'FIXTURES', [{}]):
            jobs.append((scene, c, '%s %s' % (scene, c.get('name', 'default'))))
    for fn in sorted(os.listdir(os.path.join(HERE, 'toybeh'))):
        if not fn.endswith('.py') or fn.startswith('_'):
            continue
        mod = importlib.import_module('toybeh.' + fn[:-3])
        for c in getattr(mod, 'FIXTURES', []):
            jobs.append((c['scene'], c, '%s toy %s: %s' % (c['scene'], fn[:-3], c.get('name', 'default'))))
    import oberon as OB
    for c in OB.FIXTURES:
        jobs.append((None, dict(c, session=True), 'session: ' + c['name']))
    import voice as VO                                   # VOICE: the voice sessions (tools/voice.py)
    for c in VO.FIXTURES:
        jobs.append((None, dict(c, session=True), 'session: ' + c['name']))
    import fixtures_born as FB                           # births and growing up (tools/fixtures_born.py)
    for c in FB.FIXTURES:
        jobs.append((None, dict(c, session=True), 'session: ' + c['name']))
    import fixtures_solo2 as FS2                         # tools/goalsolo2.py's goals, the Tug Toy
    for c in FS2.FIXTURES:
        jobs.append((None, dict(c, session=True), 'session: ' + c['name']))
    import fixtures_carry as FC                          # trick training (tools/fixtures_carry.py)
    for c in FC.FIXTURES:
        jobs.append((None, dict(c, session=True), 'session: ' + c['name']))
    import fixtures_infant as FI                         # carrying a pet (tools/fixtures_infant.py)
    for c in FI.FIXTURES:
        jobs.append((None, dict(c, session=True), 'session: ' + c['name']))
    import fixtures_pet2 as FP2                          # the user's tug (tools/fixtures_pet2.py)
    for c in FP2.FIXTURES:
        jobs.append((None, dict(c, session=True), 'session: ' + c['name']))
    import fixtures_render as FR                         # the line fuzz tables (tools/fixtures_render.py)
    for c in FR.FIXTURES:
        jobs.append((None, dict(c, session=True), 'session: ' + c['name']))
    import fixtures_bunny as FBN                         # the Bunny's BN library (tools/fixtures_bunny.py)
    for c in FBN.FIXTURES:
        jobs.append((None, dict(c, session=True), 'session: ' + c['name']))
    import fixtures_mbox as FMB                          # the Music Box's pet side (tools/fixtures_mbox.py)
    for c in FMB.FIXTURES:
        jobs.append((None, dict(c, session=True), 'session: ' + c['name']))
    import fixtures_plush as FPL                         # the Plush toys' pet side (tools/fixtures_plush.py)
    for c in FPL.FIXTURES:
        jobs.append((None, dict(c, session=True), 'session: ' + c['name']))
    import fixtures_basket as FBK                        # a pet in the Wicker Basket (tools/fixtures_basket.py)
    for c in FBK.FIXTURES:
        jobs.append((None, dict(c, session=True), 'session: ' + c['name']))
    import fixtures_mice as FMC                          # the mice (tools/fixtures_mice.py)
    for c in FMC.FIXTURES:
        jobs.append((None, dict(c, session=True), 'session: ' + c['name']))
    import fixtures_clothes as FCL                       # dressing in the Clothes Closet (tools/fixtures_clothes.py)
    for c in FCL.FIXTURES:
        jobs.append((None, dict(c, session=True), 'session: ' + c['name']))
    import fixtures_toyflags as FTF                      # the toy classes' flags (tools/fixtures_toyflags.py)
    for c in FTF.FIXTURES:
        jobs.append((None, dict(c, session=True), 'session: ' + c['name']))
    import fixtures_toys9 as FT9                         # toys at pets and other hosts (tools/fixtures_toys9.py)
    for c in FT9.FIXTURES:
        jobs.append((None, dict(c, session=True), 'session: ' + c['name']))
    import fixtures_banner as FBN                        # the tips bar on (tools/fixtures_banner.py)
    for c in FBN.FIXTURES:
        jobs.append((None, dict(c, session=True), 'session: ' + c['name']))
    import fixtures_shellbits as FSB                     # pictures and custom scenes (tools/fixtures_shellbits.py)
    for c in FSB.FIXTURES:
        jobs.append((None, dict(c, session=True), 'session: ' + c['name']))
    import fixtures_diary as FDY                         # the Travel Diary (tools/fixtures_diary.py)
    for c in FDY.FIXTURES:
        jobs.append((None, dict(c, session=True), 'session: ' + c['name']))
    import fixtures_petdialogs as FPD                    # Spay, Profile, Family Tree (tools/fixtures_petdialogs.py)
    for c in FPD.FIXTURES:
        jobs.append((None, dict(c, session=True), 'session: ' + c['name']))
    import fixtures_input as FIN                         # the mouse, the case dragged (tools/fixtures_input.py)
    for c in FIN.FIXTURES:
        jobs.append((None, dict(c, session=True), 'session: ' + c['name']))
    import fixtures_menus as FMN                         # Copy, imports, custom scenes (tools/fixtures_menus.py)
    for c in FMN.FIXTURES:
        jobs.append((None, dict(c, session=True), 'session: ' + c['name']))
    import fixtures_cover as FCO                         # behaviour no other case runs (tools/fixtures_cover.py)
    for c in FCO.FIXTURES:
        jobs.append((None, dict(c, session=True), 'session: ' + c['name']))
    import fixtures_sceneleft as FSL                     # what the scenes keep between visits (tools/fixtures_sceneleft.py)
    for c in FSL.FIXTURES:
        jobs.append((None, dict(c, session=True), 'session: ' + c['name']))
    import fixtures_sceneinit as FSI                    # the scenes' set-up at each visit (tools/fixtures_sceneinit.py)
    for c in FSI.FIXTURES:
        jobs.append((None, dict(c, session=True), 'session: ' + c['name']))
    import fixtures_leftovers as FLO                     # digging in a session, a window not in front (tools/fixtures_leftovers.py)
    for c in FLO.FIXTURES:
        jobs.append((None, dict(c, session=True), 'session: ' + c['name']))
    import fixtures_quit as FQ                           # the way out and the next start (tools/fixtures_quit.py)
    for c in FQ.FIXTURES:
        jobs.append((None, dict(c, session=True), 'session: ' + c['name']))
    import fixtures_pets3 as FP3                         # a pet's body and removal (tools/fixtures_pets3.py)
    for c in FP3.FIXTURES:
        jobs.append((None, dict(c, session=True), 'session: ' + c['name']))
    import fixtures_playpen as FPP                       # the areas inside the exe (tools/fixtures_playpen.py)
    for c in FPP.FIXTURES:
        jobs.append((None, dict(c, session=True), 'session: ' + c['name']))
    cases = []
    names = [name for _, _, name in jobs]                # --only keeps the other cases by name
    twice = sorted({n for n in names if names.count(n) > 1})
    assert not twice, 'two cases with one name: %s' % twice
    jobs = [j for j in jobs if not a.only or any(x in j[2] for x in a.only)]
    if a.list:
        for _, _, name in jobs:
            print(name)
        return 0
    if a.seek:
        from multiprocessing import Pool
        for scene, c, name in jobs:
            if c.get('expect'):
                now = c.get('reseed')                    # the clock's: a session's stream starts anew with each
                seeds = [now] + [i for i in range(1, a.seek + 1) if i != now]    # mouse made, whatever its `seed`
                with Pool(max(1, a.jobs)) as pool:       # leaving it stops the runs after the first hit
                    for s, missing in pool.imap(seek_one, [(scene, c, name, s) for s in seeds]):
                        print('%s: reseed %s: %s' % (name, s, missing or 'SHOWN'), flush=True)
                        if not missing:
                            break
        return 0
    n = max(1, min(a.jobs, len(jobs)))
    if n == 1:
        done = map(run_job, jobs)
    else:                                                # each case is a run of its own: any process, same result
        from multiprocessing import Pool
        pool = Pool(n)
        done = pool.imap(run_job, jobs)                  # in the jobs' order
    bad = []
    for case, line in done:
        cases.append(case)
        print(line, flush=True)
        if 'NOT SHOWN' in line:
            bad.append(line)
    if n > 1:
        pool.close()
        pool.join()
    assert len(cases) == len(jobs), '%d of %d cases' % (len(cases), len(jobs))
    os.makedirs(os.path.dirname(os.path.abspath(a.out)), exist_ok=True)
    if a.only and os.path.exists(a.out):
        # --only: the other cases are kept from the existing file (in the full run's order)
        with open(a.out, encoding='utf-8') as f:
            old = {c['name']: c for c in json.load(f)}
        new = {c['name']: c for c in cases}
        cases = [new.get(n) or old[n] for n in names if n in new or n in old]
    with open(a.out, 'w', encoding='utf-8') as f:
        json.dump(cases, f, separators=(',', ':'))
    print('wrote', a.out, '(%d cases)' % len(cases))
    if bad:
        print('%d cases do not show what they are for (`expect`):' % len(bad), *bad, sep='\n  ')
    return 1 if bad else 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
