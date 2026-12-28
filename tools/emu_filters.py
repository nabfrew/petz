"""The goal *choice* under emulation (tools/emu_tests.py `filters`, `finders`, `goalpick`): the original's
Goal::Filter bodies, the pet functions they are made of and GoalManager's choice, against the Python
reference (tools/goalfilters.py, tools/goalmanager.py) and its JS twin (tools/emu_filters.mjs).

A case is a set of parameters (context, event, sprites, species, ages, pet fields) and a dictionary of
answers.  The original's body runs on fake sprites whose vtables hold stubs: every pet / world query is
logged with its arguments and the draws made so far, and answered from the dictionary, or with a new
random answer that is added to it.  The Python and JS bodies then run on a mock pet that answers from the
same dictionary: a question the original never asked is a mismatch, as is any difference in the result,
the log's order, the arguments or the number of draws.

Cases are found by coverage: per body, a case that reaches a new branch of the original's code is kept
and mutated (an answer or a parameter redrawn; the values come from the body's own immediates +- 1).
The note prints the instructions never reached.  See docs/reverse-engineering/emulation.md and docs/reverse-engineering/notes/filters.md."""
import csv
import json
import os
import random
import re
import struct

from emu import Emu, EmuError
from image import ROOT

PET_VT = 0x0059EFC8
SMART_VT = 0x0059A840                     # XTSmartPtr<AlpoSprite *>::vftable
STUBS = 0x7F300000
REG_GOALS, REG_COUNT = 0x00642888, 0x0064288C
REGISTER_DEFAULT_GOALS = 0x004A8CF0
SPRITES = ('empty', 'pet', 'pet2', 'pet3', 'toy1', 'toy2', 'toy3', 'cursor', 'point', 'case')
PETS = ('pet', 'pet2', 'pet3')
NODE = 0x4F00                             # where a fake sprite keeps its XDLink (via the table at +0x130)


def s32(v):
    v &= 0xFFFFFFFF
    return v - (1 << 32) if v & 0x80000000 else v


class Missing(Exception):
    """The port asked something the original did not."""


# ------------------------------------------------------------------------------------------ the questions
# vslot: (name of the port's method, argument kinds, return kind).  Arguments: S sprite pointer, P smart
# pointer (reference), i int, b bool, R RelationshipRange (9 dwords), M Match &, V pfvector of smart
# pointers &, x ignored.  Returns: b, i, S, v (void).  `recv` names whose vtable it is: only the pet unless
# RECV has the slot, where the receiver is the first argument of the port's `_of` form.
SLOTS = {
    0x328: ('get_sprite_speed1', 'S', 'i'),
    0x334: ('is_sprite_being_held_by_cursor1', 'S', 'b'),
    0x340: ('get_sprite_holding_sprite1', 'S', 'S'),
    0x344: ('get_what_this_sprite_is_holding1', 'S', 'S'),
    0x350: ('is_shelf_minimized', '', 'b'),
    0x354: ('is_shelf_here', '', 'b'),
    0x35C: ('is_sprite_in_container1', 'S', 'b'),
    0x360: ('is_sprite_in_strong_container1', 'S', 'b'),
    0x368: ('is_sprite_above_horizon1', 'S', 'b'),
    0x3F8: ('get_hole_to_dig_up', '', 'S'),
    0x414: ('map_trait_to_range', 'iii', 'i'),
    0x418: ('get_trait_value2', 'Si', 'i'),
    0x4C0: ('meet_food_finickiness_requirement', 'S', 'b'),
    0x4C4: ('find_something_to_eat', '', 'S'),
    0x6AC: ('look_at_sprite1', 'S', 'v'),
    0x754: ('get_favorite_toy', '', 'S'),
    0x784: ('is_this_a_trainable_treat', 'S', 'b'),
    0x7D0: ('already_involved_with', 'Sib', 'b'),
    0x7D8: ('am_i_ok_to_do_stuff', '', 'b'),
    0x7E0: ('i_feel_ok_about', 'S', 'b'),
    0x7E4: ('i_feel_finicky_about', 'S', 'b'),
    0x7E8: ('chance_of_interacting_with_nearby_pet', '', 'i'),
    0x810: ('match_relationships', 'PRb', 'b'),
    0x81C: ('map_and_play_pet_sound', 'i', 'v'),
    0x838: ('generic_find_toy_match', 'Mb', 'S'),
    0x83C: ('generic_find_desktop_toy_match', 'Mb', 'S'),
    0x840: ('find_bury_toy', '', 'S'),
    0x844: ('find_chew_toy', '', 'S'),
    0x848: ('find_play_toy', '', 'S'),
    0x84C: ('find_sweet_kind_toy', '', 'S'),
    0x850: ('find_groom_vanity_toy', '', 'S'),
    0x854: ('find_child_toy', '', 'S'),
    0x858: ('find_small_desktop_toy', '', 'S'),
    0x85C: ('find_romantic_toy', '', 'S'),
    0x860: ('find_fetch_toy', '', 'S'),
    0x864: ('find_rideable_toy', '', 'S'),
    0x868: ('find_sharpenable_toy', '', 'S'),
    0x86C: ('find_sniffable_toy', '', 'S'),
    0x870: ('find_attackable_toy', '', 'S'),
    0x874: ('find_toss_toy', '', 'S'),
    0x878: ('find_tug_toy', '', 'S'),
    0x87C: ('find_fetch_partner', '', 'S'),
    0x8C8: ('push_cat_layered_action', 'iii', 'v'),
    0x8DC: ('find_sleep_toy', 'V', 'S'),
    0x91C: ('am_i_an_adult_to_you', 'S', 'b'),
    0x92C: ('am_i_host_char', '', 'b'),
    0x954: ('get_close_toy', 'S', 'S'),
}
WORDS = {'S': 1, 'P': 1, 'i': 1, 'b': 1, 'R': 9, 'M': 1, 'V': 1}
# asked by the original outside SLOTS: (name, return kind)
OTHER = {
    'get_adj_value_of': 'i', 'get_is_mice_of': 'b', 'get_is_toyz_of': 'b', 'get_active_of': 'b',
    'is_basket_like_of': 'b', 'get_rooted_of': 'b', 'get_ppom_of': 'S', 'get_grabbing_of': 'S',
    'get_pet_biorhythm2_of': 'i', 'get_sprite_relationship_of': 'R', 'am_i_an_adult_to_you_of': 'b',
    'match_attitude': 'i', 'match_attitude_sprite': 'i', 'get_sprite_attitude': 'D', 'did_goal_recently': 'b',
    'area_collect_hosts': 'L', 'get_adj_region': 'G', 'area_get_has_climbable_walls': 'b',
    'get_current_goal_of': 'b', 'get_draw_point_of': 'T', 'get_draw_rect': 'T', 'target_sprite_vslot38': 'v',
    'get_all_toys': 'L', 'remove_sprites_we_dont_know_about': 'K', 'remove_rooted_sprites': 'K',
    'my_get1_alpo_by_adj': 'S', 'get_other_suitable_pet': 'S', 'emotion_of': 'i', 'screen_list': 'K',
    'get_all_toys_everywhere': 'L', 'host_is_area_of': 'b', 'get_distance_to_sprite1': 'i',
    'is_pet_in_an_alignment_goal': 'b',
}
RET = dict(OTHER, **{n: k for n, _, k in SLOTS.values()})
# the pet's own forms, asked as the `_of` ones with 'pet' first
OWN = {'get_adj_value': 'get_adj_value_of', 'get_pet_biorhythm2': 'get_pet_biorhythm2_of',
       'get_sprite_relationship': 'get_sprite_relationship_of', 'am_i_an_adult_to_you': 'am_i_an_adult_to_you_of'}
# these draw or act in the original, so each call has its own answer; the others answer the same every time
DRAWS = re.compile(r'^(i_feel_|am_i_ok|find_|generic_|get_sprite_relationship|match_relationships|get_close_toy|my_get1)')
# plain getters: the port may ask them again or in another order (a missing or extra one that matters shows
# in the result, or as a question without an answer), so they are not compared
PURE = re.compile(r'^(is_|get_(adj_value|is_|active|rooted|ppom|grabbing|pet_biorhythm2|sprite_speed1|sprite_holding'
                  r'|what_this|trait_value2|adj_region|draw_)|map_trait|am_i_(an_adult|host)|area_get)')
JS_NAMES = {'am_i_ok_to_do_stuff': 'amIOkToDoStuff', 'i_feel_ok_about': 'iFeelOkAbout', 'map_from_uball': 'mapFromUBall'}
PARAMS = ('ctx', 'event', 'sp1', 'sp2', 'species', 'species2', 'species3', 'newborn', 'infant', 'adult', 'newborn2',
          'newborn3', 'f4904', 'shl30', 'shl2b', 'shl274', 'shl2b0', 'f3E20', 'f3E08', 'f3ED9', 'f3EA4', 'f3CC4',
          'f5BB8C', 'args', 'args', 'slots', 'tok', 'toksp1', 'gid2', 'gid3', 'sink', 'seed')


def js_name(n):
    return JS_NAMES.get(n) or re.sub(r'_([a-z0-9])', lambda m: m.group(1).upper(), n)


# --------------------------------------------------------------------------------------- the original's side
class World:
    """The fake sprites, area, GoalManagers and shell in emulated memory."""
    def __init__(self):
        self.e = e = Emu()
        e.init_math()
        e.uc.mem_map(STUBS, 0x1000)
        self._next, self._stubs = STUBS, {}
        from unicorn import UC_HOOK_BLOCK, UC_HOOK_CODE
        self.UC_HOOK_BLOCK = UC_HOOK_BLOCK
        e.uc.hook_add(UC_HOOK_CODE, self._on_stub, begin=STUBS, end=STUBS + 0xFFF)
        self.c = self.rng = None
        self.log, self.used, self.count, self.dom = [], {}, {}, [0]
        self._registry()
        self.adr = {n: e.alloc(0x5000) for n in SPRITES}
        self.name = {a: n for n, a in self.adr.items()}
        self.name[0] = 'empty'
        link = e.alloc_words([0, NODE - 0x130])
        self.vt = e.alloc(0x1000)
        e.write(self.vt, b''.join(struct.pack('<I', 0x6F000000 + o) for o in range(0, 0x1000, 4)))
        for a in self.adr.values():
            e.w32(a, self.vt)
            e.w32(a + 0x130, link)
        self.shl, self.info, self.area, avt = e.alloc(0x600), e.alloc(0x5C000), e.alloc(0x1000), e.alloc(0x200)
        self.gm = {n: e.alloc(0x200) for n in PETS}
        self.tok = {n: e.alloc(0x200) for n in PETS}
        self.person = {n: e.alloc(0x40) for n in PETS}
        gvt = e.alloc(0x200)
        e.write(avt, b''.join(struct.pack('<I', 0x6D000000 + o) for o in range(0, 0x200, 4)))
        e.write(gvt, b''.join(struct.pack('<I', 0x6E000000 + o) for o in range(0, 0x200, 4)))
        e.w32(self.area, avt)
        for n in PETS:
            e.w32(self.gm[n], gvt)
            e.w32(self.adr[n] + 0x3D54, self.gm[n])
            e.w32(self.adr[n] + 0x4B74, self.info)
            e.w32(self.person[n] + 0x14, self.adr[n])
        e.w16(self.adr['pet'] + 0x3698, 3)
        e.w16(self.adr['pet2'] + 0x3698, 5)
        e.w16(self.adr['pet3'] + 0x3698, 7)
        e.w32(self.adr['pet'] + 0x4AF0, self.adr['point'])
        for g, v in ((0x00640A40, self.shl), (0x00643548, self.adr['cursor']), (0x00643AD0, self.area),
                     (0x00643E2C, self.adr['case']), (0x00644018, self.adr['empty']),
                     (0x00643B0C, e.alloc_words([self.adr[n] for n in PETS])), (0x00643B10, 3)):
            e.w32(g, v)
        self.scratch, self.ptr1, self.ptr2 = e.alloc(0x40), e.alloc(16), e.alloc(16)
        self.outs = e.alloc(16)
        bvt = e.alloc(0x40)
        # PetzInfo +0x9B0 -> XBrain[], 0x2C each: biorhythm n (GoalHairball and GoalChewOnSprite read it inline)
        brains = e.alloc(0x400)
        e.w32(self.info + 0x9B0, brains)
        for n in range(12):
            e.w32(brains + n * 0x2C, bvt)
        self.stub_at(bvt + 0xC, lambda t, a: self.ask('get_pet_biorhythm2_of', ['pet', (t - brains) // 0x2C]), 0)
        # the EmotionManager (+0x3D58; vslot 0x1C), the GoalManager's 10 slots, the toys' hosts (+0x3B68)
        emo, evt = e.alloc(0x40), e.alloc(0x40)
        e.w32(emo, evt)
        self.stub_at(evt + 0x1C, lambda t, a: self.ask('emotion_of', [s32(a[0]), self.sp(a[1])]), 2)
        e.w32(self.adr['pet'] + 0x3D58, emo)
        self.slots = e.alloc(10 * 0x140)
        e.w32(self.gm['pet'] + 0x14, self.slots)
        self.host = {e.alloc(16): n for n in SPRITES}
        for h, n in self.host.items():
            e.w32(self.adr[n] + 0x3B68, h)
        self.m1 = e.alloc_words([0, 0, 0, 0, e.alloc_words([8]), 1, 1, e.alloc_words([2]), 1, 1, e.alloc_words([0x28]), 1, 1])
        self._install(avt, gvt)
        self.mark = e.heap_mark()

    def _registry(self):
        """SBehaviorRegistry's goals as RegisterDefaultGoals builds them: the real constructors."""
        e = self.e
        for a in (REG_GOALS, REG_COUNT, REG_COUNT + 4):
            e.w32(a, 0)
        e.call(REGISTER_DEFAULT_GOALS)
        n, p = e.s32(REG_COUNT), e.u32(REG_GOALS)
        self.goals = [e.u32(p + 4 * i) for i in range(n)]

    # -- stubs
    def stub(self, fn, nargs, pops=True):
        a, self._next = self._next, self._next + 8
        n = 4 * nargs if pops else 0
        self.e.uc.mem_write(a, b'\xC2' + struct.pack('<H', n) if n else b'\xC3')
        self._stubs[a] = (fn, nargs)
        return a

    def stub_at(self, where, fn, nargs):
        self.e.w32(where, self.stub(fn, nargs))

    def jmp(self, va, to):
        self.e.write(va, b'\xE9' + struct.pack('<i', to - va - 5))

    def _on_stub(self, uc, addr, size, _):
        s = self._stubs.get(addr)
        if s is None:
            return
        e = self.e
        try:
            esp = e.reg('esp')
            a = [e.u32(esp + 4 + 4 * i) for i in range(s[1])]
            r = s[0](e.reg('ecx'), a)
            e.reg('eax', 0xCDCDCDCD if r is None else int(r) & 0xFFFFFFFF)
        except Exception as ex:                          # noqa: BLE001  (re-raised by Emu.call)
            e.error = ex
            uc.emu_stop()

    # -- decoding
    def sp(self, a):
        n = self.name.get(a)
        if n is None:
            raise EmuError('not a sprite: 0x%08X' % a)
        return n

    def dv(self, p):
        return self.e.s32s(p + 4, 2)

    def match(self, p):
        e = self.e
        n = e.s32(p + 0x14)
        return [e.s32(p + 0xC)] + [list(t) for t in zip(*(e.s32s(e.u32(p + o), n) for o in (0x10, 0x1C, 0x28)))]

    def vec(self, p):
        d, n = self.e.u32(p), self.e.s32(p + 4)
        return [self.sp(self.e.u32(d + 16 * i + 12)) for i in range(n)]

    def set_vec(self, p, names):
        """A pfvector of smart pointers: unlinked entries, each its own list."""
        d = self.e.alloc(16 * max(1, len(names)))
        for i, n in enumerate(names):
            q = d + 16 * i
            self.smart(q, self.adr[n])
        for o, v in ((0, d), (4, len(names)), (8, max(1, len(names)))):
            self.e.w32(p + o, v)

    def smart(self, q, a):
        self.e.write(q, struct.pack('<4I', SMART_VT, q, q, a))

    def args(self, kinds, a):
        out, i = [], 0
        for k in kinds:
            v = a[i]
            if k == 'S':
                out.append(self.sp(v))
            elif k == 'P':
                out.append(self.sp(self.e.u32(v + 12)))
            elif k == 'i':
                out.append(s32(v))
            elif k == 'b':
                out.append(v & 0xFF)
            elif k == 'R':
                out.append([s32(a[i + j]) for j in (2, 3, 6, 7, 8)])
            elif k == 'M':
                out.append(self.match(v))
            elif k == 'V':
                out.append(self.vec(v))
            i += WORDS[k]
        return out

    # -- questions and answers
    def ask(self, name, args):
        """Log the question; the case's answer, or a new random one."""
        kind = RET[name]
        self.log.append([self.e.rand_calls, name, args])
        key = name + json.dumps(args)
        i = self.count.get(key, 0)
        self.count[key] = i + 1
        if kind == 'v':
            return 0
        if name == 'get_adj_value_of' and args[0] == 'empty':
            return {21: 50, 22: 0}.get(args[1], -1)
        if name == 'get_adj_value_of' and args[1] == 1 and args[0] in PETS:
            return self.c['species' + args[0][3:]]
        if name == 'get_grabbing_of' and args[0] == 'empty':
            return 'empty'
        old = self.c['ans'].get(key, [])
        out = self.used.setdefault(key, [])
        if not DRAWS.match(name):
            i = 0
        if i >= len(out):
            out.append(old[i] if i < len(old) else self.invent(name, kind, args))
        return out[i]

    def invent(self, name, kind, args):
        r = self.rng
        if kind == 'b':
            return int(r.random() < 0.5)
        if kind == 'S':
            if name in ('get_other_suitable_pet',):
                return r.choice(['empty', 'pet2', 'pet3'])
            return r.choice(['empty', 'toy1', 'toy2', 'toy3', 'toy1', 'toy2', 'cursor', 'pet2'])
        if kind == 'L':
            return r.choice([[], ['toy1'], ['toy1', 'toy2'], ['toy3', 'toy1', 'toy2']])
        if kind == 'K':
            return [s for s in args[-1] if r.random() < 0.8]
        if kind == 'G':
            return [[r.randrange(900), r.randrange(700), r.randrange(900), r.randrange(700)] for _ in range(r.choice([0, 1, 2, 3]))]
        if kind == 'T':
            return [r.randrange(1000) for _ in range(4 if name == 'get_draw_rect' else 2)]
        if kind == 'R':
            return [r.choice([0, 10, 39, 40, 49, 50, 80, 100]), r.randrange(2), r.randrange(4), r.randrange(5)]
        if kind == 'D':
            return [r.choice([-1, 0, 16, 49, 50, 51, r.randrange(101)]), r.choice([0, 0, 0, 7, -7])]
        if name == 'chance_of_interacting_with_nearby_pet':
            return r.choice([90, 70, 40])
        if name.startswith('match_attitude') or (name == 'get_trait_value2' and r.random() < 0.3):
            return r.choice([0, 1, 100, r.randrange(101), r.randrange(101), r.randrange(101)])
        if name == 'map_trait_to_range':
            return r.randint(min(args[1:]), max(args[1:]))
        v = r.choice(self.dom)
        if name == 'get_adj_value_of' and args[1] == 2 and args[0] in PETS and v == 0xB:
            return 0                                     # 0xB says that vslot 0x2F0 is GetPPom, which a pet's isn't
        return v

    def _install(self, avt, gvt):
        e, vt = self.e, self.vt

        def slot(name, kinds, kind):
            def h(t, a):
                args = self.args(kinds, a)
                if t != self.adr['pet'] or name in OWN:
                    if name not in OWN:
                        raise EmuError('%s on %s' % (name, self.sp(t)))
                    r = self.ask(OWN[name], [self.sp(t)] + args)
                else:
                    r = self.ask(name, args)
                return self.ret(kind, r)
            return h
        for off, (name, kinds, kind) in SLOTS.items():
            self.stub_at(vt + off, slot(name, kinds, kind), sum(WORDS[k] for k in kinds))

        def recv(name, kinds='', kind='b'):
            return lambda t, a: self.ret(kind, self.ask(name, [self.sp(t)] + self.args(kinds, a)))
        for off, name, kinds, kind in ((0x1C, 'get_is_mice_of', '', 'b'), (0x20, 'get_is_toyz_of', '', 'b'),
                                       (0x18C, 'get_adj_value_of', 'i', 'i'), (0x1E8, 'get_active_of', '', 'b'),
                                       (0x220, 'get_grabbing_of', '', 'S'), (0x244, 'is_basket_like_of', '', 'b'),
                                       (0x264, 'get_rooted_of', '', 'b')):
            self.stub_at(vt + off, recv(name, kinds, kind), len(kinds))
        self.stub_at(vt + 0x318, lambda t, a: self.ask('get_distance_to_sprite1', self.args('S', a)), 1)
        self.stub_at(vt + 0x7D4, lambda t, a: self.ret('b', self.ask('is_pet_in_an_alignment_goal', self.args('S', a))), 1)
        own = {}
        for off, k in ((0x45C, 'newborn'), (0x460, 'infant'), (0x468, 'adult')):
            own[off] = lambda t, a, k=k: self.ret('b', self.c.get(k + self.sp(t)[3:], 0) if self.sp(t) in PETS else 0)
        own[0x10] = lambda t, a: self.ret('b', self.sp(t) in PETS)
        own[0x14] = lambda t, a: self.ret('b', self.sp(t) in PETS and self.c['species' + self.sp(t)[3:]] == 0)
        own[0x18] = lambda t, a: self.ret('b', self.sp(t) in PETS and self.c['species' + self.sp(t)[3:]] == 1)
        for off, fn in own.items():
            self.stub_at(vt + off, fn, 0)
        self.stub_at(vt + 0x270, lambda t, a: self.ret('b', self.sp(a[0]) in PETS), 1)      # IsThisAPet
        for off in (0x2BC, 0x80C, 0x814):                # percentChance, MCIFilter, MatchRelationshipRangeCheck
            e.w32(vt + off, e.u32(PET_VT + off))
        self.stub_at(vt + 0x2F0, self._personality, 0)
        self.stub_at(vt + 0x718, lambda t, a: self.ask('get_pet_biorhythm2_of', self.args('Si', a)), 2)
        self.stub_at(vt + 0x74C, self._relationship, 3)
        self.stub_at(vt + 0x28, lambda t, a: self._put(self.scratch, self.ask('get_draw_rect', [])), 0)
        self.stub_at(vt + 0x34, lambda t, a: self._put(a[0], self.ask('get_draw_point_of', [self.sp(t)])), 1)
        self.stub_at(vt + 0x38, self._place, 3)
        self.stub_at(vt + 0x388, self._toys, 5)
        self.stub_at(vt + 0x960, lambda t, a: self._keep('remove_sprites_we_dont_know_about', a[0]), 1)
        self.stub_at(vt + 0x964, lambda t, a: self._keep('remove_rooted_sprites', a[0]), 1)
        self.stub_at(vt + 0x428, self._other, 2)
        e.w32(vt + 0x384, self.stub(self._get1, 16, pops=False))
        # Area
        self.stub_at(avt + 0x48, self._region, 1)
        self.stub_at(avt + 0xA0, lambda t, a: self.ret('b', self.ask('area_get_has_climbable_walls', [])), 0)
        # GoalManager: GetActiveGoalToken, GetCurrentGoalOf
        self.stub_at(gvt + 0xC, lambda t, a: self.tok[{g: n for n, g in self.gm.items()}[t]], 0)
        self.stub_at(gvt + 8, self._current, 4)
        # direct calls
        self.jmp(0x00584FA2, self.stub(self._cast, 5, pops=False))                   # __RTDynamicCast
        self.jmp(0x004CE060, self.stub(lambda t, a: self.ask('match_attitude', [self.dv(a[0]), s32(a[1])]), 2))
        self.jmp(0x004CE0E0, self.stub(lambda t, a: self.ask('match_attitude_sprite',
                                                             [self.dv(a[0]), self.sp(e.u32(a[1] + 12))]), 2))
        self.jmp(0x004CD990, self.stub(self._attitude, 2))
        self.jmp(0x004B98D0, self.stub(lambda t, a: self.ret('b', self.ask('did_goal_recently', self.args('ii', a))), 2))
        self.jmp(0x00545B50, self.stub(self._screen, 2))
        self.jmp(0x0048B340, self.stub(self._hosts, 5, pops=False))

    def ret(self, kind, r):
        if kind == 'b':
            return 0xCDCDCD00 | int(bool(r))             # a bool is AL; the rest is garbage
        if kind == 'S':
            return 0 if r == 'empty' else self.adr[r]
        return r

    def _put(self, p, vals):
        self.e.write(p, struct.pack('<%di' % len(vals), *vals))
        return p

    def _personality(self, t, a):
        n = self.sp(t)
        if n in PETS:
            return self.person[n]
        return self.ret('S', self.ask('get_ppom_of', [n]))   # Sprite_Danc's vslot 0x2F0 is GetPPom

    def _relationship(self, t, a):
        self._put(a[1], self.ask('get_sprite_relationship_of', [self.sp(t), self.sp(a[0])]))

    def _attitude(self, t, a):
        v, off = self.ask('get_sprite_attitude', [s32(a[0])])
        self.e.w32(a[1] + 4, v)
        self.e.w32(a[1] + 0x14, off)

    def _place(self, t, a):
        if self.sp(t) != 'point':
            raise EmuError('SetDrawPoint on %s' % self.sp(t))
        self.ask('target_sprite_vslot38', [s32(a[1]), s32(a[2])])
        return a[0]

    def _toys(self, t, a):
        # (recurse, around, list, treats too, append)
        flags = a[0] & 0xFF, a[3] & 0xFF
        if flags not in ((0, 0), (1, 1)):
            raise EmuError('GetAllToys(%d, .., %d)' % flags)
        lst = self.ask('get_all_toys_everywhere' if flags[0] else 'get_all_toys', [self.sp(a[1])])
        lst = (self.vec(a[2]) if a[4] & 0xFF else []) + lst
        self.set_vec(a[2], lst)
        return len(lst)

    def _cast(self, t, a):
        n = self.host.get(a[0])                          # dynamic_cast<Area *>(a sprite's host), else itself
        return a[0] if n is None else a[0] * bool(self.ask('host_is_area_of', [n]))

    def _screen(self, t, a):
        # Match::ScreenList(pfvector &, bool)
        lst = self.ask('screen_list', [self.match(t), self.vec(a[0])])
        self.set_vec(a[0], lst)
        return len(lst)

    def _keep(self, name, p):
        lst = self.ask(name, [self.vec(p)])
        self.set_vec(p, lst)
        return len(lst)

    def _other(self, t, a):
        r = self.ask('get_other_suitable_pet', [])
        self.e.w32(a[0] + 12, self.ret('S', r))
        return self.ret('b', r != 'empty')

    def _get1(self, t, a):
        # cdecl (this, bool, around, adj, op, value, ..., -1)
        terms = [s32(v) for v in a[3:]]
        return self.ret('S', self.ask('my_get1_alpo_by_adj', [a[1] & 0xFF, self.sp(a[2])] + terms[:terms[::3].index(-1) * 3 + 1]))

    def _region(self, t, a):
        rects = self.ask('get_adj_region', [s32(a[0])])
        p = self.e.alloc(0x34)
        self.e.write(p, bytes(0x34))
        self.e.w32(p, self.e.alloc_words([v for q in rects for v in q] or [0]))
        self.e.w32(p + 4, len(rects))
        return p

    def _current(self, t, a):
        return self.tok['pet3'] if self.ask('get_current_goal_of', self.args('iSSi', a)) else 0

    def _hosts(self, t, a):
        lst = self.ask('area_collect_hosts', [self.match(a[2]), s32(a[3]), s32(a[4])])
        d = self.e.alloc_words([self.adr[n] for n in lst] or [0])
        for o, v in ((0, d), (4, len(lst)), (8, max(1, len(lst)))):
            self.e.w32(a[1] + o, v)
        return len(lst)

    def finder(self, name, va, kinds, c, rng):
        """One of the pet's own functions with c['args'] -> [result], the log, the draws."""
        e = self.e
        self.setup(c, rng)
        for i, (g, prio, a, b) in enumerate(c['slots']):
            q = self.slots + i * 0x140
            e.w32(q + 4, g)
            e.w32(q + 0x38, prio)
            e.w32(q + 0x14, self.ret('S', a))
            e.w32(q + 0x24, self.ret('S', b))
        words = []
        for k, v in zip(kinds, c['args']):
            if k == 'P':
                self.smart(self.ptr1, 0 if v == 'null' else self.adr[v])
                words.append(self.ptr1)
            elif k == 'S':
                words.append(0 if v == 'null' else self.adr[v])
            elif k == 'R':
                words += [0, 0, v[0], v[1], 0, 0, v[2], v[3], v[4]]
            elif k == 'M':
                words.append(self.m1)
            elif k == 'V':                               # pfvector<AlpoSprite *>: raw pointers
                self._put(self.ptr2, [e.alloc_words([self.adr[n] for n in v] or [0]), len(v), len(v)])
                words.append(self.ptr2)
            else:
                words.append(v if k == 'i' else 0xCDCDCD00 | v)
        r = e.call(va, *words, this=self.adr['pet'])
        c['ans'] = self.used
        kind = FINDERS[name][1]
        return [self.sp(r) if kind == 'S' else r & 0xFF if kind == 'b' else s32(r)], self.log, e.rand_calls

    # -- a case
    def setup(self, c, rng):
        e, pet = self.e, self.adr['pet']
        e.heap_release(self.mark)
        self.c, self.rng, self.log, self.used, self.count = c, rng, [], {}, {}
        for a in self.adr.values():
            q = a + NODE
            e.write(q, struct.pack('<4I', SMART_VT, q, q, 0))
        for n in SPRITES:
            e.write(self.adr[n] + 0x369A, b'Sink\0' if c['sink'] == n else b'\0\0\0\0\0')
        for o, v in ((0x4904, c['f4904']),):
            e.w16(pet + o, v)
        for o in ('f3E20', 'f3E08'):
            e.w32(pet + int(o[1:], 16), c[o])
        for o in ('f3ED9', 'f3EA4'):
            e.w8(pet + int(o[1:], 16), c[o])
        e.w32(self.adr['cursor'] + 0x3CC4, c['f3CC4'])
        e.w32(self.info + 0x5BB8C, c['f5BB8C'])
        e.w8(self.shl + 0x2B, c['shl2b'])
        for o, k in ((0x30, 'shl30'), (0x274, 'shl274'), (0x2B0, 'shl2b0')):
            e.w32(self.shl + o, c[k])
        for n, g in (('pet', c['tok']), ('pet2', c['gid2']), ('pet3', c['gid3'])):
            e.w32(self.tok[n] + 4, g)
        e.w32(self.tok['pet'] + 0x14, self.ret('S', c['toksp1']))
        self.set_vec(pet + 0x48E4, [])
        e.holdrand, e.rand_calls = c['seed'], 0

    def filter(self, gid, va, c, rng):
        """-> [w, prio, sp1, sp2, a, b, c] ([0] for weight 0), the log, the draws; c['ans'] = the answers used."""
        e = self.e
        self.setup(c, rng)
        for p, k in ((self.ptr1, 'sp1'), (self.ptr2, 'sp2')):
            self.smart(p, 0 if c[k] == 'null' else self.adr[c[k]])
            if c[k] != 'null':                           # into the sprite's list, after its XDLink
                q = self.adr[c[k]] + NODE
                nx = e.u32(q + 4)
                e.w32(p + 4, nx)
                e.w32(p + 8, q)
                e.w32(q + 4, p)
                e.w32(nx + 8, p)
        o = self.outs
        self._put(o, [0, -1, -1, -1])
        w = s32(e.call(va, self.adr['pet'], c['ctx'], c['event'], o, self.ptr1, self.ptr2, o + 4, o + 8, o + 12,
                       this=self.goals[gid]))
        c['ans'] = self.used
        if w == 0:
            return [0], self.log, e.rand_calls
        v = e.s32s(o, 4)
        out = [self.sp(a) if a or c[k] == 'null' else 'null'                 # NULL told from g_EmptySprite, but when it came in so
               for a, k in ((e.u32(self.ptr1 + 12), 'sp1'), (e.u32(self.ptr2 + 12), 'sp2'))]
        return [w, v[0]] + out + v[1:], self.log, e.rand_calls


# ------------------------------------------------------------------------------------------ the port's side
def norm(v):
    """An argument of the port's as the log has it."""
    import goalfilters as GF
    from spritesearch import Match
    if v is None:
        return 'empty'
    if isinstance(v, bool):
        return int(v)
    if isinstance(v, GF.DataValue):
        return [v.value, v.spread]
    if isinstance(v, GF.RelationshipRange):
        return [v.lo1, v.lo2, v.hi1, v.hi2, v.mode]
    if isinstance(v, Match):
        return [v.kind] + [list(t) for t in zip(v.adjs, v.tests, v.values)]
    if isinstance(v, (list, tuple)):
        return [norm(x) for x in v]
    return v


class _O:
    def __init__(self, **kw):
        self.__dict__.update(kw)


class Mock:
    """The port's pet: answers from the case; anything that is not a question is Brain's own method."""
    real = frozenset()                                   # the questions left to Brain (the finders test)

    def __init__(self, c):
        import goalfilters as GF
        import goalmanager as GM
        self.c, self.log, self.count = c, [], {}
        self.sprite, self.cursor_sprite, self.f4AF0 = 'pet', 'cursor', 'point'
        self.newborn, self.infant, self.adult = bool(c['newborn']), bool(c['infant']), bool(c['adult'])
        self.adj_species = c['species']
        for k in ('f4904', 'f3E20', 'f3E08', 'f3ED9', 'f3EA4'):
            setattr(self, k, c[k])
        self.shl = _O(b2B=c['shl2b'], f274=c['shl274'])
        self.rng, self.toys = GM.MsvcRand(c['seed']), []
        goals = [_O(index=i) for i in range(109)]
        self.gm = _O(active_goal_token=lambda: _O(goal=c['tok'], sp1=self.out(c['toksp1'])),
                     get_current_goal_of=lambda *a: self.ask('get_current_goal_of', *a) or None,
                     did_goal_recently=lambda *a: self.ask('did_goal_recently', *a),
                     registry=_O(goal_count=lambda: len(goals), goal=lambda i: goals[i]))
        self.GF = GF

    @staticmethod
    def out(n):
        return None if n in ('empty', 'null') else n

    def ask(self, name, *a):
        args = [norm(x) for x in a]
        if name == 'my_get1_alpo_by_adj' and args[1] == 0:
            args[1] = 'empty'                            # NULL, written 0 in tools/goalmanager.py
        self.log.append([self.rng.draws, name, args])
        key, kind = name + json.dumps(args), RET[name]
        i = self.count.get(key, 0)
        self.count[key] = i + 1
        if kind == 'v':
            return None
        if name == 'get_adj_value_of' and args[0] == 'empty':
            return {21: 50, 22: 0}.get(args[1], -1)
        if name == 'get_adj_value_of' and args[1] == 1 and args[0] in PETS:
            return self.c['species' + args[0][3:]]
        if name == 'get_grabbing_of' and args[0] == 'empty':
            return None
        lst = self.c['ans'].get(key, [])
        if not DRAWS.match(name):
            i = 0
        if i >= len(lst):
            raise Missing(key + (' (call %d)' % (i + 1) if i else ''))
        r = lst[i]
        if kind == 'b':
            return bool(r)
        if kind == 'S':
            return self.out(r)
        if kind == 'R':
            return self.GF.Relationship(*r)
        if kind == 'D':
            d = self.GF.DataValue(r[0], 0)
            d.offset = r[1]
            return d
        return tuple(r) if kind == 'T' else [tuple(q) for q in r] if kind == 'G' else list(r) if kind in 'LK' else r

    def __getattr__(self, k):
        if k.startswith('__'):
            raise AttributeError(k)
        if k not in self.real:
            if k in OWN:
                return lambda *a: self.ask(OWN[k], 'pet', *a)
            if k in RET:
                return lambda *a: self.ask(k, *a)
        import petbrain as PB
        f = getattr(PB.Brain, k, None)
        if f is None:
            raise Missing('attribute ' + k)
        return f.__get__(self) if callable(f) and not isinstance(vars(PB.Brain).get(k), staticmethod) else f

    def host_alpo_of(self, sp): return None if self.ask('host_is_area_of', sp) else 'case'
    def get_all_toys(self, sp=None, recurse=False, *_): return self.ask('get_all_toys_everywhere' if recurse else 'get_all_toys', sp)
    # the case's parameters
    def shl_30(self): return self.c['shl30']
    def shl_2b(self): return self.c['shl2b']
    def shl_2b0(self): return self.c['shl2b0']
    def cursor_f3cc4(self): return self.c['f3CC4']
    def petzinfo_f5bb8c(self): return self.c['f5BB8C']
    def get_is_newborn(self): return self.newborn
    def get_is_infant(self): return self.infant
    def get_is_adult(self): return self.adult
    def get_is_newborn_of(self, sp): return sp in PETS and bool(self.c.get('newborn' + sp[3:]))
    def get_is_petz_of(self, sp): return sp in PETS
    def is_this_a_pet(self, sp): return sp in PETS
    def get_is_catz(self): return self.c['species'] == 0
    def get_is_dogz(self): return self.c['species'] == 1
    def get_is_catz_of(self, sp): return sp in PETS and self.c['species' + sp[3:]] == 0
    def get_is_dogz_of(self, sp): return sp in PETS and self.c['species' + sp[3:]] == 1
    def get_name_of(self, sp): return 'Sink' if sp is not None and self.c['sink'] == sp else ''
    def active_goal_id_of(self, sp): return self.c[{'pet': 'tok', 'pet2': 'gid2', 'pet3': 'gid3'}[sp]]
    def find_pet_by_dependent_id(self, i): return {3: 'pet', 5: 'pet2', 7: 'pet3'}.get(i)
    def g_case_ptr(self): return 'case'


def py_finder(name, kinds, c):
    import goalfilters as GF
    b = Mock(c)
    b.real = {name}
    b.gm.goals = [_O(goal=g, priority=p, sp1=Mock.out(x), sp2=Mock.out(y)) for g, p, x, y in c['slots']]
    args = [Mock.out(v) if k in 'SP' else GF.RelationshipRange(*v) if k == 'R' else GF._adj_match(*map(tuple, v)) if k == 'M'
            else list(v) if k == 'V' else bool(v) if k == 'b' else v for k, v in zip(kinds, c['args'])]
    try:
        r = [norm(getattr(b, name)(*args))]
    except Missing as ex:
        r = ['asks ' + str(ex)]
    return r, b.log, b.rng.draws


def py_filter(fn, c):
    import goalmanager as GM
    b = Mock(c)
    sp = [Mock.out(c['sp1']), Mock.out(c['sp2'])]
    try:
        r = GM._call_filter(_O(filter=lambda *a: fn(*a)), b, c['ctx'], c['event'], *sp)
        r = ['null' if x is GM.NULL and c['sp%d' % (i - 1)] != 'null' else norm(None if x is GM.NULL else x) for i, x in enumerate(r)] if r[0] else [0]
    except Missing as ex:
        r = ['asks ' + str(ex)]
    return r, b.log, b.rng.draws


# ----------------------------------------------------------------------------------------- finding the cases
def _immediates(e, va, end):
    """The body's comparison constants +- 1, and its instruction addresses."""
    from capstone import Cs, CS_ARCH_X86, CS_MODE_32
    vals, insns = {-1, 0, 1, 50, 100}, {}
    for i in Cs(CS_ARCH_X86, CS_MODE_32).disasm(e.read(va, end - va), va):
        insns[i.address] = i
        m = re.search(r', (-?(?:0x[0-9a-f]+|\d+))$', i.op_str)
        if i.mnemonic == 'cmp' and m:
            v = s32(int(m.group(1), 0))
            if abs(v) < 0x10000:
                vals |= {v - 1, v, v + 1}
        elif i.mnemonic in ('mov', 'push') and re.search(r'(^|e[a-ds][xi], )(0x[0-9a-f]+|\d+)$', i.op_str):
            v = int(i.op_str.split(', ')[-1], 0)         # compared later from its register, perhaps
            if v <= 200:
                vals.add(v)
    while insns and insns[max(insns)].mnemonic == 'nop':
        del insns[max(insns)]
    return sorted(vals), insns


# the pet's own functions the Filters are made of: name -> (arguments, return kind)
FINDERS = {n: ('', 'S') for n in (
    'find_something_to_eat', 'find_bury_toy', 'find_chew_toy', 'find_play_toy', 'find_sweet_kind_toy',
    'find_groom_vanity_toy', 'find_child_toy', 'find_small_desktop_toy', 'find_romantic_toy', 'find_fetch_toy',
    'find_rideable_toy', 'find_sharpenable_toy', 'find_sniffable_toy', 'find_attackable_toy', 'find_toss_toy',
    'find_tug_toy', 'find_fetch_partner')}
FINDERS.update({
    'generic_find_toy_match': ('Mb', 'S'), 'generic_find_desktop_toy_match': ('Mb', 'S'),
    'find_sleep_toy': ('V', 'S'), 'get_close_toy': ('S', 'S'), 'am_i_ok_to_do_stuff': ('', 'b'),
    'i_feel_ok_about': ('S', 'b'), 'i_feel_finicky_about': ('S', 'b'), 'am_i_an_adult_to_you': ('S', 'b'),
    'chance_of_interacting_with_nearby_pet': ('', 'i'), 'match_relationships': ('PRb', 'b'),
    'is_this_a_trainable_treat': ('S', 'b'), 'already_involved_with': ('Sib', 'b'),
    'is_sprite_being_held_by_cursor1': ('S', 'b')})


KINDS = ['']                                             # the argument kinds of the function being explored


def finder_args(rng, kinds):
    out = []
    for k in kinds:
        out.append(rng.choice(['null', 'empty', 'pet', 'pet2', 'pet3', 'toy1', 'toy2', 'cursor', 'cursor']) if k in 'SP'
                   else [rng.randrange(-1, 4), rng.randrange(4), rng.randrange(4), rng.randrange(4), rng.randrange(3)] if k == 'R'
                   else [[8, 2, 0x28]] if k == 'M'
                   else rng.choice([[], ['toy1'], ['toy1', 'toy2'], ['toy3', 'toy1', 'toy2']]) if k == 'V'
                   else rng.randrange(-1, 0x2A) if k == 'i' else rng.randrange(2))
    return out


def random_slots(rng):
    return [[rng.choice([-1, 0x42, 7, 44]), rng.choice([0x61, 0x62, 0x63]),
             rng.choice(['empty', 'pet2', 'pet3', 'toy1']), rng.choice(['empty', 'pet2', 'pet3'])] for _ in range(10)]


def random_params(rng, dom):
    ev = [v for v in dom if 0x10 <= v < 0x42] or [0x13]
    sprites = ['toy1', 'toy1', 'toy2', 'cursor', 'pet2', 'pet3', 'pet', 'point']
    age = rng.random()
    return {'ctx': rng.choice([0, 0, 1, 2, 3, 3]), 'event': rng.choice(ev + [-1, rng.randrange(-1, 0x42), 0x13, 0x18 + rng.randrange(14)]),
            'sp1': rng.choice(['empty', 'empty', 'null'] + sprites[:rng.randrange(1, 9)]),
            'sp2': rng.choice(['empty', 'empty', 'empty', 'null', 'cursor', 'pet2', 'pet3', 'toy1', 'pet']),
            'species': rng.choice([0, 0, 0, 1, 1, 1, 2]), 'species2': rng.randrange(2), 'species3': rng.randrange(3),
            'newborn': int(age < 0.1), 'infant': int(0.1 <= age < 0.25), 'adult': int(age >= 0.4),
            'newborn2': rng.randrange(2), 'newborn3': rng.randrange(2), 'f4904': rng.choice([-1, -1, -1, 5, 7, 9]),
            'shl30': int(rng.random() < 0.9), 'shl2b': int(rng.random() < 0.1), 'shl274': rng.choice([0, 1, 2]),
            'shl2b0': rng.choice([0, 40]), 'f3E20': rng.choice([0, 0x1A3, 0x1A4, 0x347, 0x348, 5000]),
            'f3E08': rng.choice([0, 130]), 'f3ED9': rng.randrange(2), 'f3EA4': rng.randrange(2),
            'f3CC4': rng.choice([0, 0x20D0, 0x20D1]), 'f5BB8C': int(rng.random() < 0.1),
            'tok': rng.choice([-1, 7, 0xF, 0x68, 44]), 'toksp1': rng.choice(['empty', 'toy1', 'toy2']),
            'gid2': rng.randrange(-1, 109), 'gid3': rng.choice([-1, 0xF, 0x68]), 'sink': rng.choice(['toy1', 'toy1', 'toy2', 'cursor', 'pet2']),
            'seed': rng.randrange(1 << 31), 'ans': {}, 'args': finder_args(rng, KINDS[0]), 'slots': random_slots(rng) if KINDS[0] == 'Sib' else []}


def mutate(rng, c, make, gid):
    d = dict(c, ans={k: list(v) for k, v in c['ans'].items()})
    for _ in range(rng.choice([1, 1, 2, 4])):
        if rng.random() < 0.6 and d['ans']:
            k = rng.choice(list(d['ans']))
            if rng.random() < 0.5:
                del d['ans'][k]
            else:
                d['ans'][k] = d['ans'][k][:rng.randrange(len(d['ans'][k]) or 1)]
        else:
            k = 'seed' if rng.random() < 0.25 else rng.choice(PARAMS[:5] if rng.random() < 0.5 and 'stack' not in c
                                                                        else list(c)[:-1])
            d[k] = make()[k]
            if k in ('gid2', 'gid3') and gid >= 0:
                d[k] = gid
            elif k == 'sink' and rng.random() < 0.5:
                d[k] = d['sp1'] if d['sp1'] != 'null' else 'empty'
    return d


class Explorer:
    """Coverage-guided cases of one body: run(case) must run the original."""
    LONG = int(os.environ.get('LONG', 2))

    def __init__(self, world, spans, seed):
        self.w, self.spans = world, spans
        self.rng = random.Random(seed)
        self.dom, self.insns = set(), {}
        for va, end in spans:
            d, ins = _immediates(world.e, va, end)
            self.dom |= set(d)
            self.insns.update(ins)
        self.dom = sorted(self.dom)
        self.edges, self.done = set(), set()

    def explore(self, n, run, gid=-1, seeds=()):
        w, e, rng = self.w, self.w.e, self.rng
        w.dom = self.dom
        trace = []
        e.uc.ctl_flush_tb()                              # blocks translated before a hook don't call it
        hooks = [e.uc.hook_add(w.UC_HOOK_BLOCK, lambda uc, a, size, _: trace.append((a, size)), begin=va, end=end - 1)
                 for va, end in self.spans]
        corpus, out, crashes = [[c, 0] for c in seeds], [], {}
        # up to LONG n while instructions are missing (then only every 8th case is compared, and the new ones)
        make = getattr(self, 'make', None) or (lambda: random_params(rng, self.dom))
        for i in range(self.LONG * n):
            if i >= n and i % 100 == 0 and not self.missed()[0]:
                break
            if corpus and rng.random() < 0.85:
                # the least used of a few, mostly
                p = min(rng.sample(corpus, min(len(corpus), 6)), key=lambda q: q[1]) if rng.random() < 0.7 else rng.choice(corpus)
                p[1] += 1
                c = mutate(rng, p[0], make, gid)
            else:
                c = make()
            del trace[:]
            try:
                res = run(c)
            except EmuError as ex:
                k = re.sub(r'0x1[0-9A-F]{7}', 'heap', str(ex))
                crashes[k] = crashes.get(k, 0) + 1
                continue
            keep = i < n or i % 8 == 0
            new = set(zip([(0, 0)] + trace, trace)) - self.edges
            if new:
                self.edges |= new
                self.done |= set(trace)
                corpus.append([c, 0])
            if keep or new:
                out.append((c, res))
        for h in hooks:
            e.uc.hook_del(h)
        self.corpus = [c for c, _ in corpus]
        return out, crashes

    def missed(self):
        """The instructions no block covered, as [first, last] runs."""
        hit = set()
        for a, size in self.done:
            hit |= set(range(a, a + size))
        runs, prev = [], None
        for a in sorted(self.insns):
            if a in hit:
                prev = None
                continue
            if prev is None:
                runs.append([a, a])
            runs[-1][1] = prev = a
        return runs, len([a for a in self.insns if a in hit]), len(self.insns)


def func_ends():
    with open(os.path.join(ROOT, 'funcs.csv'), newline='') as f:
        return {int(r['addr'], 16): int(r['end'], 16) for r in csv.DictReader(f)}


def _port():
    import sceneanim  # noqa: F401  (first: the toy modules import each other in a circle)
    import petbrain as PB
    return PB


def compare(r, what, want, got):
    """Result, draws, then the calls that draw or act."""
    want, got = ([q[0], [x for x in q[1] if not PURE.match(x[1])], q[2]] for q in (want, got))
    ok = got[0] == want[0] and got[2] == want[2]
    if ok and got[1] == want[1]:
        return r.check(True, '')
    if not ok:
        return r.check(False, '%s: emu %r d%d, %r d%d; log %s' % (what, want[0], want[2], got[0], got[2], logdiff(want[1], got[1])))
    return r.check(False, '%s: %s' % (what, logdiff(want[1], got[1])))


def logdiff(a, b):
    for i in range(max(len(a), len(b))):
        x, y = a[i] if i < len(a) else None, b[i] if i < len(b) else None
        if x != y:
            return 'call %d: emu %s port %s' % (i, json.dumps(x), json.dumps(y))
    return 'the same'


def test_filters(args, Result, run_js):
    PB = _port()
    import goalmanager as GM
    r = Result('Goal::Filter bodies')
    w, ends = World(), func_ends()
    e = w.e
    r.check(len(w.goals) == 109, 'the registry has %d goals' % len(w.goals))
    only = os.environ.get('FILTERS')
    only = [int(x, 0) for x in only.split(',')] if only else range(109)
    jobs, want, short, stubs, counts, fired = [], [], [], 0, {}, {}
    n, seeds = max(100, args.n), []
    for gid in only:
        g = w.goals[gid]
        va = e.u32(e.u32(g) + 0xC)
        r.check(tuple(e.read(g + 0x14, 8)) == GM.GOAL_BYTES[gid] and e.s32(g + 0x20) == gid,
                'goal %d: bytes %s index %d' % (gid, list(e.read(g + 0x14, 8)), e.s32(g + 0x20)))
        fn = PB.GOAL_FILTERS.get(gid)
        if e.read(va, 5) == b'\x33\xC0\xC2\x24\x00':     # xor eax, eax; ret 0x24
            stubs += 1
            if fn is None:
                r.check(True, '')
                continue
        if fn is None:
            r.check(False, 'goal %d: Filter 0x%08X is not ported' % (gid, va))
            continue
        x = Explorer(w, [(va, ends[va])] + ([(0x004EF5A0, ends[0x004EF5A0])] if gid == 2 else []), 1000 + gid)
        # the MCIFilter wrappers start from the cases AdultAndChildTogether found (goal 2, whose span has MCIFilter)
        mci = any('0x80c]' in i.op_str for i in x.insns.values())
        cases, crashes = x.explore(n, lambda c: w.filter(gid, va, c, x.rng), gid,
                                   [dict(c, gid2=gid if c['gid2'] == 2 else c['gid2']) for c in seeds] if mci else ())
        if gid == 2:
            seeds = x.corpus
        for c, res in cases:
            compare(r, 'goal %d %s ctx %d ev %d %s %s py' % (gid, PB.GOAL_NAMES[gid], c['ctx'], c['event'], c['sp1'], c['sp2']),
                    res, py_filter(fn, c))
            jobs.append([gid, c])
            want.append(res)
        counts[gid] = len(cases)
        fired[gid] = sum(res[0][0] != 0 for _, res in cases)
        runs, hit, total = x.missed()
        if runs:
            short.append('%d %s %d/%d: %s' % (gid, PB.GOAL_NAMES[gid], hit, total,
                                             ' '.join('%06X-%06X' % tuple(q) for q in runs)))
        for k, v in crashes.items():
            r.notes.append('goal %d: the original faults in %d cases (left out): %s' % (gid, v, k))
    if args.js:
        for i in range(0, len(jobs), 4000):
            js = run_js([{'kind': 'filters', 'names': js_names(), 'cases': jobs[i:i + 4000]}])[0]
            r.check(isinstance(js, list), 'js: %s' % (js if not isinstance(js, list) else ''))
            for (gid, c), res, got in zip(jobs[i:], want[i:], js if isinstance(js, list) else []):
                compare(r, 'goal %d ctx %d ev %d %s %s js' % (gid, c['ctx'], c['event'], c['sp1'], c['sp2']), res, got)
    r.notes.append('%d Filters, %d cases (%d with a weight), %d empty Filters (xor eax, eax)' % (
        len(counts), sum(counts.values()), sum(fired.values()), stubs))
    never = [k for k, v in fired.items() if not v]
    if never:
        r.notes.append('never a weight: %s' % never)
    r.notes += ['not reached: ' + s for s in short]
    return r


def js_names():
    return {'ret': {js_name(k): [k, v] for k, v in RET.items()}, 'own': {js_name(k): v for k, v in OWN.items()},
            'draws': DRAWS.pattern}


def favorite_sprite(w, r):
    """Personality::GetFavoriteSprite 0x004CD3E0 over g_Oberon+0x4C (every AlpoSprite: here three pets and three
    toys) and the port's get_favorite_toy: the known toy of the best attitude, NULL when GetAllToys leaves it out."""
    import types
    from goalfilters import FilterMixin
    from personality import PersonalityMixin
    e, rng = w.e, random.Random(3)
    w.dom = [0, 2, 3, 5, 6]
    toys = ('toy1', 'toy2', 'toy3')
    data, count = e.u32(0x00643B0C), e.u32(0x00643B10)
    names = PETS + toys
    adr = {v: k for k, v in w.adr.items()}
    ids, adj, sim, assoc, last = {}, {}, {}, {}, [None]
    w.stub_at(w.vt + 0x188, lambda t, a: 0xCDCD0000 | ids[adr[t]], 0)
    old = e.u32(w.vt + 0x18C)
    w.stub_at(w.vt + 0x18C, lambda t, a: adj[adr[t], s32(a[0])] & 0xFFFFFFFF, 1)

    def descriptor(t, a):                                 # SpriteDescriptor(XTSmartPtr &): its +0xC = the sprite
        last[0] = adr[e.u32(a[0] + 0xC)]
        return t
    code = {va: bytes(e.uc.mem_read(va, 5)) for va in (0x004CFF00, 0x004CFA80, 0x004CED90, 0x004D0160)}
    w.jmp(0x004CFF00, w.stub(descriptor, 1))
    w.jmp(0x004CFA80, w.stub(lambda t, a: sim[last[0]] & 0xFFFFFFFF, 1))
    w.jmp(0x004CED90, w.stub(lambda t, a: assoc[adr[e.u32(a[0] + 0xC)]] & 0xFFFFFFFF, 2))
    w.jmp(0x004D0160, w.stub(lambda t, a: 0, 0))
    imp = e.u32(0x005973B8)
    e.w32(0x005973B8, w.stub(lambda t, a: 0, 1, pops=False))      # time(NULL)
    found = 0
    for i in range(400):
        w.setup(random_params(rng, w.dom), rng)
        e.w32(0x00643B0C, e.alloc_words([w.adr[n] for n in names]))
        e.w32(0x00643B10, len(names))
        for n, v in zip(names, rng.sample(range(1, 40), len(names))):
            ids[n] = v
            adj[n, 0], adj[n, 2] = rng.choice([6, 6, 6, 4]), rng.choice([1, 2, 9, 3, 5])
            sim[n], assoc[n] = rng.randrange(101), rng.randrange(-60, 61)
        keys = rng.sample(sorted(ids.values()) + [90, 91, 92], rng.randrange(1, 8))
        m, p = e.alloc(0x40), e.alloc(0x24 * len(keys))
        for k, v in enumerate(keys):
            e.w16(p + 0x24 * k + 0x20, v)
        e.w32(m + 0xC, p)
        e.w32(m + 0x10, len(keys))
        e.w32(w.info + 0x5BB7C, m)
        got = adr.get(e.call(0x004CD3E0, 6, this=w.person['pet']))
        here = [t for t in toys if rng.random() < 0.8]
        b = types.SimpleNamespace(
            get_all_toys=lambda *a: here, alpo_list=lambda: names, sprite_ident=lambda t: 'class|%d' % ids[t], is_this_a_pet=lambda t: t in PETS,
            personality=types.SimpleNamespace(matrix=types.SimpleNamespace(sprite_keys=[('class|%d' % k, 0) for k in keys])),
            get_adj_value_of=lambda t, n: adj[t, n], attitude_towards_sprite=lambda t: max(0, min(100, sim[t] + assoc[t])))
        b.get_favorite_sprite = lambda kind: PersonalityMixin.get_favorite_sprite(b, kind)
        want = got if got in here else None
        port = FilterMixin.get_favorite_toy(b)
        found += got is not None
        r.check(port == want, 'GetFavoriteSprite case %d: original %r, port %r' % (i, want, port))
    r.notes.append('GetFavoriteSprite: a favourite toy in %d of 400' % found)
    for va, c in code.items():
        e.write(va, c)
    e.w32(w.vt + 0x18C, old)
    e.w32(0x005973B8, imp)
    e.w32(0x00643B0C, data)
    e.w32(0x00643B10, count)


def test_finders(args, Result, run_js):
    """The pet's own functions the Filters call, each alone (the ones it calls in turn are asked)."""
    _port()
    r = Result('goal finders and moods')
    w, ends = World(), func_ends()
    slot = {n: o for o, (n, _, _) in SLOTS.items()}
    only = os.environ.get('FILTERS', '')
    jobs, want, total = [], [], {}
    for i, (name, (kinds, kind)) in enumerate(FINDERS.items()):
        if only and not re.search(only, name):
            continue
        va = w.e.u32(PET_VT + slot[name])
        KINDS[0] = kinds
        x = Explorer(w, [(va, ends[va])], 5000 + i)
        cases, crashes = x.explore(max(100, args.n), lambda c: w.finder(name, va, kinds, c, x.rng))
        for c, res in cases:
            # the port has one value for NULL and g_EmptySprite: IFeelFinickyAbout(NULL) goes g_EmptySprite's
            # way to false; no caller asks AlreadyInvolvedWith about no pet
            if name in ('i_feel_finicky_about', 'already_involved_with') and c['args'][0] in ('null', 'empty'):
                continue
            compare(r, '%s%s py' % (name, c['args']), res, py_finder(name, kinds, c))
            if name != 'get_close_toy':                  # its GetAllToys is a module function in JS: Python only
                jobs.append([name, kinds, c])
                want.append(res)
        total[name] = len(cases)
        runs, hit, n = x.missed()
        if runs:
            r.notes.append('not reached: %s %d/%d: %s' % (name, hit, n, ' '.join('%06X-%06X' % tuple(q) for q in runs)))
        for k, v in crashes.items():
            r.notes.append('%s: the original faults in %d cases (left out): %s' % (name, v, k))
    KINDS[0] = ''
    favorite_sprite(w, r)
    if args.js:
        for i in range(0, len(jobs), 4000):
            js = run_js([{'kind': 'finders', 'names': js_names(), 'cases': [[js_name(n), k, c] for n, k, c in jobs[i:i + 4000]]}])[0]
            for (name, _, c), res, got in zip(jobs[i:], want[i:], js):
                compare(r, '%s%s js' % (name, c['args']), res, got)
    r.notes.append('%d functions, %d cases' % (len(total), sum(total.values())))
    return r


def test_goalpick(args, Result, run_js):
    import emu_goalpick
    return emu_goalpick.test_goalpick(args, Result, run_js)


TESTS = {'filters': test_filters, 'finders': test_finders, 'goalpick': test_goalpick}
