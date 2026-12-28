#!/usr/bin/env python3
"""Session fixtures for ported behaviour no other case runs, for
tools/gen_sceneanim_fixtures.py (as tools/fixtures_toys9.py).

The pets come from a prepared "\\Adopted Petz\\" store: 'cover', pets ((module, name, seed, age[, bio]), ...),
adopted females with ids 3000, 3001, ..; `seed` is their genome's (tools/fixtures_born.py _mother), so it
chooses the traits a case needs (trait 5 == 0: clumsy; trait 10 >= 95: naughty; ...).  With `bio`
{n: value} the pet was saved ten minutes ago with those biorhythms (0 energy, 1 fullness, 4 catnip ...):
LoadPetBiorhythms 0x0051AB40 keeps them up to half an hour."""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import fixtures_basket as FBK  # noqa: E402
import fixtures_born as FB  # noqa: E402
import fixtures_follow as FW  # noqa: E402
import oberon as OB  # noqa: E402

NOW = 946684800


def cover_store(now, pets):
    import petinit
    out = {}
    for i, (module, name, seed, age, *bio) in enumerate(pets):
        dl, _dog, pet, _father, _sv = FB._mother(now, module, name, seed, 10)
        pet.bio[8].val = age
        if bio:
            for k, v in bio[0].items():
                pet.bio[int(k)].val = v
            pet.petzinfo.f48 = now - 600
        out['%s.pet' % name] = FB._pet_bytes(dl, 3000 + i, name, petinit.to_petzinfo(pet))
    return out


FB.STORES['cover'] = cover_store


def _merge(*ms):
    out = {}
    for m in ms:
        for k, v in m.items():
            out.setdefault(str(k), []).extend(v)
    return out


def _path(f0, pts, every=1):
    """A 'move' every `every` frames along pts."""
    return {str(f0 + every * k): [['move', x, y]] for k, (x, y) in enumerate(pts)}


def _hold_at(f0, a, pts, every, steps=8):
    """Press at a on f0; from f0 + 1 on, every `every` frames, `steps` moves to the next of pts (not let go)."""
    out, p = [{str(f0): [['press', *a]]}], a
    for k, q in enumerate(pts):
        out.append(_path(f0 + 2 + every * k, [(p[0] + (q[0] - p[0]) * j // steps, p[1] + (q[1] - p[1]) * j // steps)
                                              for j in range(1, steps + 1)]))
        p = q
    return _merge(*out)


def _throw(f0, a, via, wait, b, n):
    """Press at a on f0, 6 moves to via, held there; at f0 + wait n steps to b, let go on the last one: the toy
    keeps the hand's speed."""
    m = _merge({str(f0): [['press', *a]]},
               _path(f0 + 1, [(a[0] + (via[0] - a[0]) * k // 6, a[1] + (via[1] - a[1]) * k // 6) for k in range(1, 7)]),
               _path(f0 + wait + 1, [(via[0] + (b[0] - via[0]) * k // n, via[1] + (b[1] - via[1]) * k // n) for k in range(1, n)]))
    m[str(f0 + wait + n)] = [['release', *b]]
    return m


def _click(f, x, y):
    return {str(f): [['press', x, y]], str(f + 1): [['release', x, y]]}


def _reg(area, *infos):
    """The first pet out, and the area's toys as the last session left them (Host::SaveToyz's values)."""
    return {**_REG, "Host %s's OnceOnly" % area: 2, "Host %s's ListSize" % area: len(infos),
            "Host %s's AlpoInfo" % area: list(infos)}


_REG = {'First Time Run': 0, 'Pets in Playpen': [3000, 0]}
_BALL = (259, 545)                                # the Jingle Ball's place on the case shelf
_CATNIP = {0: 6, 2: 5, 6: 3, 7: 6, 8: 80, 9: 60, 10: 28, 11: 80, 12: 80, 15: 95, 21: 50, 22: 0}
_BASKET = {0: 6, 2: 2, 6: 9, 7: 12, 8: 100, 9: 40, 10: 30, 19: 20, 21: 50, 22: 0, 26: 20}
_POTION = {2: 27, 6: 7, 8: 40, 9: 40, 10: 30, 14: 15, 15: 20, 17: 80, 26: 20, 32: 20}
_ROLLER = {2: 1, 6: 3, 7: 9, 8: 45, 9: 45, 10: 30, 19: 55, 23: 25, 25: 95, 26: 95, 27: 95, 32: 35, 35: 95, 36: 100}
_BOOMERANG = {2: 34, 6: 2, 7: 12, 8: 45, 9: 80, 10: 20, 19: 60, 25: 25, 26: 40, 34: 95}


def _case(name, pets, frames, reseed, mouse, expect, **k):
    """A session in the Family Room with the pets of a 'cover' store, the first one out."""
    return {'name': 'cover: ' + name, 'seed': 1, 'reseed': reseed, 'now': NOW, 'timer': True, 'frames': frames,
            'knows_toys': True, 'store': ['cover', {'now': NOW, 'pets': pets}], 'registry': _REG,
            'mouse': mouse, 'expect': expect, **k}


# Most of what these cases show leaves no event of its own: `expect`'s `calls` (tools/gen_sceneanim_fixtures.py
# not_shown) counts the calls of the ported function itself.
FIXTURES = [
    # the Jingle Ball held below and above the case by turns: the clumsy (trait 5 == 0) Pig runs after it
    # past the case, its head in the case's rect -> KnockRandomToyOffShelf 0x004C7B20 -> a toy falls
    _case('a clumsy Pig runs past the case and knocks a toy off its shelf', [('Dogz/Pig', 'Bella', 1, 30, {0: 100, 7: 0})], 300, 1, {},
          {'calls': {'locomote:knock_random_toy_off_shelf > locomote:pick_from2': 2}},
          follow=[{'from': 20, 'mouse': {int(k): v for k, v in _hold_at(0, _BALL, [(170, 820), (170, 180)] * 3, 90).items()}}]),
    # a clumsy Sheepdog (at its first goal, 0x2C, from frame 26 on, below the pet door whatever the `reseed`: see
    # docs/reverse-engineering/notes/cover.md) let go with the right button in the air: it lands upset (UAction 0x7E), at cue 6 the
    # Jingle Ball beside it jumps (BumpNearbyToys 0x004A673D)
    _case('a clumsy Sheepdog is dropped, its landing bumps the ball beside it', [('Dogz/Sheepdog', 'Bella', 1, 30)], 140, 1,
          _merge(OB._drag(2, _BALL, (740, 530), 5), FBK._rdrag(90, (81, 765), (740, 380), 10, 4)),
          {'states': (0xA,), 'calls': {'pethand:bump_nearby_toys': 1}}),
    # two Catnip Plants, a hungry cat with catnip in it (biorhythm 4) that likes it (attitude 0x26): she eats,
    # and on her next walks HandleCatnipped(true) 0x004BC4D0
    _case('a cat eats the Catnip Plant and is catnipped on her walk', [('Catz/Orange_Shorthair', 'Bella', 1, 30, {0: 80, 1: 5, 7: 0})],
          290, 2, {}, {'calls': {'petsensors:handle_catnipped(True)': 1}},
          registry=_reg('Family Room', OB._info('Catnip Plant', 150, [400, 600, 460, 660], _CATNIP),
                        OB._info('Catnip Plant', 151, [600, 600, 660, 660], _CATNIP))),
    # left alone: an Alley Cat (trait 11 == 100) coughs up a Hair Ball, or half the time a Fish Bone
    # (StateMetascript cue 3 of UAction 0x19B, 0x004A0ACD).  Set up: the goal itself, GoalHairball 0x29, given at 136
    # (`add_goal`), at the priority 99 its filter gives it: it takes over from goal 0x26's 75.  She walks to
    # a point of the plan's choice and gags (UAction 0x19A), then the cue comes; which of the two is the `reseed`'s
    _case('an Alley Cat coughs up a hairball', [('Catz/Alley_Cat', 'Bella', 3, 30, {0: 100, 7: 0})], 620, 9, {},
          {'calls': {'petbrain:_hairball_cue': 1}, 'sprites': ('Hair Ball',)}, add_goal={'136': [0x29, 99, None]}),
    _case('an Alley Cat coughs up a Fish Bone', [('Catz/Alley_Cat', 'Bella', 3, 30, {0: 100, 7: 0})], 620, 6, {},
          {'calls': {'petbrain:_hairball_cue': 1}, 'sprites': ('Fish Bone',)}, add_goal={'136': [0x29, 99, None]}),
    # a naughty Labrador (trait 10 >= 95) carries off a toy it does not like and comes back with a Bone
    # (GoalSwitchSprite 0x65, PlanSwitchSprite::GetNewToy 0x00509960).  Set up: the goal given with the toy at 45 (`add_goal`),
    # at 100: over the 99 of her goal at the door
    _case('a Labrador takes a toy away and comes back with a Bone', [('Dogz/Labrador', 'Bella', 2, 30, {0: 100})], 780, 5,
          OB._drag(2, (210, 593), (560, 640), 5),
          {'calls': {'goalcarry:switch_get_new_toy': 1}, 'sprites': ('Bone',)}, add_goal={'45': [0x65, 100, 'toy:Wool Chew Doll:0']}),
    # the ball thrown hard across the room: the dog running after it (GoalPlayFetch, +0x3D88 == 2) leaps where
    # it will be (CheckForCustomLocomoteConditions 0x004C6460, ComputeCatchToyStuff 0x004C66B0: UAction 0x32)
    _case('a Labrador leaps for the ball thrown', [('Dogz/Labrador', 'Bella', 1, 30, {0: 100, 7: 0})], 400, 2, {},
          {'states': (0x14,), 'calls': {'locomote:check_for_custom_locomote_conditions=True': 1}},
          follow=[{'from': 20, 'mouse': {0: [['press', *_BALL]], 3: [['move', 254, 572]], 6: [['move', 250, 600]]}},
                  FW.fling((250, 600), (80, -80), when={'below': 98}, after=10)]
          + [x for _ in range(8) for x in (FW.take('toy:Jingle Ball:0', (250, 600), 35), FW.fling((250, 600), (80, -80), after=14))]),
    # no pet: the shelf filled again by two toys from outside; the basket put on top of them: the brush does
    # not fit any more (Case::MoveAlpoInside 0x0055D9CA -> SpurtFromShelf)
    _case('a toy too many on the case shelf spurts off', [], 90, 1,
          _merge(OB._drag(10, _BALL, (600, 625), 5), OB._drag(24, (213, 549), (590, 625), 5),
                 OB._drag(50, (600, 580), (259, 590), 6)),
          {'calls': {'caseshelf:move_alpo_inside > caseshelf:spurt_from_shelf': 1}},
          registry={k: v for k, v in _reg('Family Room', OB._info('Wicker Basket', 150, [519, 554, 671, 698], _BASKET)).items()
                    if k != 'Pets in Playpen'}, goto={'5': 'Family Room'}),
    # Arabia's host picked up with the right button and let go at the case's pet door: it takes its leave
    # (StateDropped 0x004A524D: GoToSprite to a point off the edge)
    _case("Arabia's host is dropped at the pet door and leaves", [], 230, 12,
          {},
          {'calls': {'pethand:_dropped_enter > hostchar:get_any_off_edge_point': 1}},
          registry={'First Time Run': 0}, goto={'5': 'Arabia'}, knows_toys=False,
          follow=[{'from': 140, 'mouse': {0: [['press', ('pet', 0, 0), 'right']], **{k: [['move', 388 - 42 * k, 579 + 2 * k]] for k in range(1, 7)},
                                          9: [['release', 136, 590, 'right']]}}]),
    # the Adoption Center: two pets taken out (its two buttons' menus), and once they have met the first is
    # dropped at the door: the other gets event 1 and forgets it (Personality::ForgetAboutSprite 0x004CD050:
    # only there, g_ShlGlobals+0x274 == 0)
    {'name': 'cover: two pets meet at the Adoption Center, one goes home and is forgotten',
     'seed': 1, 'reseed': 1, 'now': NOW, 'timer': True, 'frames': 460, 'registry': {'First Time Run': 0},
     'mouse': _merge(_click(45, 231, 238), _click(90, 231, 260)),
     'follow': [{'from': 320, 'mouse': {0: [['press', ('pet', 0, 0), 'right']], 2: [['move', 372, 300]], 5: [['move', 372, 284]],
                                        8: [['release', 372, 284, 'right']]}}],
     'answers': {'47': 3000, '92': 3001},
     'expect': {'calls': {'personality:forget_about_sprite': 1}}},
    # a visit to the Adoption Center leaves the pets that were out in the room; the two adopted there send them home
    # (HidePetz 0x00528440): both saved, neither in g_PetSpriteList after it
    _case('a third and a fourth pet adopted at once, the first two sent home',
          [('Dogz/Bulldog', 'Bella', 1, 30, {}), ('Catz/Alley_Cat', 'Kitty', 1, 30, {})], 280, 1,
          _merge(_click(105, 231, 238), _click(130, 231, 260), _click(170, 498, 238)),
          {'calls': {'petmodule:pet_destroyed': 2}}, goto={'80': 'Kitchen', '90': 'Adoption Center'},
          registry={'First Time Run': 0, 'Pets in Playpen': [3000, 3001]},
          answers={'107': 3003, '132': 3012, '172': ['Cleo', 'Me'], '173': True, '174': True, '175': ['Dot', 'Me'], '176': True}),
    # two treats taken out of the Bone Treat Box and left on the floor: the hungry dog eats them
    # (StatePickUpSprite 0x00498840 with +0x4B98 -> IngestSprite -> event 0xA, EventIngested 0x0049E0B0)
    _case('a hungry Bulldog eats two treats', [('Dogz/Bulldog', 'Bella', 5, 30, {0: 90, 1: 5})], 260, 4,
          _merge(OB._drag(10, (260, 593), (500, 600), 6), OB._drag(40, (502, 575), (420, 660), 6),
                 OB._drag(60, (502, 575), (560, 680), 6)),
          {'states': (0x18,), 'calls': {'goalevent:event_ingested': 2}}),
    # the second cat taken out with the case's button; the Love Potion let go beside the first again and again:
    # its mist moves the one it hits on in her courtship of the other (0x100015AC, ModifyCourtshipStage)
    _case('the Love Potion hits a cat with another about', [('Catz/Orange_Shorthair', 'Bella', 1, 30, {0: 100, 7: 0}),
                                                             ('Catz/Alley_Cat', 'Kitty', 1, 30, {0: 100, 7: 0})],
          300, 2, _click(60, 90, 488),
          {'calls': {'Love_Potion_Bottle:pet_hit > goalsocial:modify_courtship_stage': 1}},
          answers={'62': 3000},
          registry={**_reg('Family Room', OB._info('Love Potion Bottle', 150, [600, 560, 640, 640], _POTION)),
                    'Pets in Playpen': [3000, 3001]},
          follow=[{'when': {'has': 'toy:Love Potion Bottle:0'}, 'from': 110, 'after': 16 if k else 0,
                   'mouse': {0: [['press', ('toy:Love Potion Bottle:0', 0, 0)]], 2: [['move', ('pet', 10, -20)]],
                             6: [['release', ('pet', 10, -20)]]}} for k in range(10)]),
    # the case's camera: the pet poses (EventCamera 0x0049D1D0: Emotional, UAction 0x202).  ({}: saved ten minutes
    # ago; after ten days away a pet is hungry, and its goal keeps 99)
    _case('a cat poses for the photo', [('Catz/Orange_Shorthair', 'Bella', 1, 30, {})], 60, 3, _click(35, 100, 460),
          {'goals': (0x19,), 'calls': {'goalevent:event_camera > goalmanager:add_goal': 1}}),
    # the toys of the other product's shelves, left on the floor by the last session.  The ball's goal is refused
    # while the cat's own has a priority above 0x62: whenever it is lower the ball is let go beside her again (`follow`)
    _case('the Auto-Rolling Ball rolls into a cat', [('Catz/Alley_Cat', 'Bella', 3, 30, {0: 100})], 450, 1, {},
          {'goals': (0x5D,), 'calls': {'Auto-Rolling_Ball:pet_goal > goalmanager:add_goal': 1}},
          registry=_reg('Family Room', OB._info('Auto-Rolling Ball', 150, [210, 660, 250, 700], _ROLLER)),
          follow=[FW.onto('toy:Auto-Rolling Ball:0', after=14 if k else 0, **{'from': 60}) for k in range(10)]),
    _case('the Red Boomerang is thrown for a Labrador', [('Dogz/Labrador', 'Bella', 1, 30)], 260, 1,
          _throw(20, (620, 620), (300, 680), 100, (700, 560), 3), {'calls': {'Red_Boomerang:update': 100}},
          registry=_reg('Family Room', OB._info('Red Boomerang', 150, [595, 600, 645, 640], _BOOMERANG))),
]
