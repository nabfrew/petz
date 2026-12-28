#!/usr/bin/env python3
"""Fixtures for tests/petsprite.test.mjs: a pet in a playscene (tools/petsprite.py).

  python tools/gen_petsprite_fixtures.py     -> fixtures/petsprite/cases.json

Each case puts one breed into a scene at a point with SCP action(s), or with its brain
(tools/petbrain.py; actions None), and runs N ticks.  Per tick:
the area order, the pet's frame and rect, the rand() state, the pet's VM events and its sounds, the md5
of the screen after XStage::DrawSprites (stage='dirty', tools/xstage.py: the pet is drawn each frame,
its whiskers drawing rand()); at the end the md5 of the composed port (background, props, toys and the pet drawn through the ballz
renderer).  A case with `case` True runs SceneRun(case=True): the carrying case is in the area and
the brain pet comes out of its door (tools/petcase.py); per tick also 'case': the brain state, the
pet's z-fix, the case's rect and frame, the door's state / hold / frame / rect / lock frame / pets
inside, the case's button states / press offsets, and the case's and the door's own events
(sounds).  A case may script mouse clicks: {tick: (x, y)} (SceneRun.click before that tick: the
button down for that frame, up from the next).  A case with a `hand` (kind, t0) scripts the user's
hand on the pet (tools/pethand.py hand_script, from the pet's ball MapFromUBall(2) at tick t0):
'grab' picks it up with the right button, carries and drops it, 'pet' rubs it with the left,
'door' / 'ledge' (kind, t0, (x, y)) carries it to the case door / to (x, y) over a ledge and lets
go; the resolved press / move / release events go to the fixture as `input` {tick: [verb, x, y(,
button)]}, and per tick also 'hand': the brain state, the pet's z bias and whether s_UserGrab is
set.  A case with a `goal` (tick, goal, sprite id, a28, a2c, a30[, sp2 id]) adds that goal at
priority 100 with the scene sprite as sp1 (None: none) and sp2 before that tick (PORT test setup: a
goal the port's free brain does not reach, as tools/goalledge.py's self-test adds it).  A case with
a `pet2` (lnz, (x, y)) adds a second brain pet ('pet:1') after the first; per tick also 'pet2': its
state, frame and rect (tools/goalsocial.py: two pets).  A case with `dress` (item names) puts those
clothing items on the pet before the first tick (tools/clothes.py dress_for_test: AddTo +
ClothesAddBallzChanged, PORT test setup) and records per tick the pet's ball count.  A case with
`paint` ([group, colour] pairs) paints those colour groups before the first tick (tools/paint.py
SetGroupColor, as Sprite_PBru::Paint does: PORT test setup), after the clothes.  A case with an
`event` (tick, id, sp1, sp2, adj) pushes that event on the pet before that tick (PetSprite::PushEvent,
as a toy's hit does: PORT test setup): sp1 a scene sprite id, None (Empty) or ['make', toy, [x, y],
class index] (SceneRun.make_toy at that tick), sp2 'cursor' or None, adj {index: value} set on sp1
first.  A case with `climbable` answers g_CurrentArea's GetHasClimbableWalls true (PORT test setup:
Area_Playpen's walls, tools/goalevent.py JumpToCeiling).  The element
after `climbable` may be a dict of options: `lovers` (tick: the two pets made lovers, tools/goallove.py
make_lovers, PORT test setup) and `hart_click` (the user clicks g_Hart's button once it shows;
per tick also 'hart': in the area, frame, rect, countdown, button state, press, button rect) and
`toys` ([name, [x, y]]: made before the pets) and `both` (the `goal` on the other pet too, these its
a28.. arguments), both PORT test setup, and
`dirt` (per tick also 'dirt': each hole / dirt sprite's id, frame and rect, the dirt's ballz frame
and GetNumFramesRemainingInCurAction).
"""
import hashlib
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.append(HERE)
import scene as S  # noqa: E402
import sceneanim as SA  # noqa: E402
import pethand as PH  # noqa: E402
import goalmanager as GM  # noqa: E402
from locomote import PointSprite  # noqa: E402

OUT = os.path.join(S.ROOT, 'fixtures', 'petsprite', 'cases.json')

# (name, scene, lnz relative to res/ and data/, actions, at, ticks, seed[, case[, clicks[, hand]]])
CAMERA_SEED = 1          # a seed whose draw lets EventCamera's Emotional 0x202 in (2 and 3 do not)
CEILING_SEED = 2         # a seed whose GoalRunAwayFromSprite draw picks JumpToCeiling (3 and 7 too; 1, 4..6, 8..12 do not)
GIFT_SEED = 14           # a seed whose 13.2 goes on to a second gift and tells of that one
CASES = [
    ('calico walks toward the viewer', 'Family_Room', 'Catz/Calico/LNZ/CA.lnz', [9], (300, 450), 60, 1),
    ('calico action 5 at the rug', 'Family_Room', 'Catz/Calico/LNZ/CA.lnz', [5], (512, 600), 40, 3),
    ('siamese action 78 in the kitchen', 'Kitchen', 'Catz/Siamese/LNZ/SI.lnz', [78], (600, 500), 50, 2),
    ('bulldog action 9 in the back yard', 'Back_Yard', 'Dogz/Bulldog/LNZ/BD.lnz', [9], (500, 500), 50, 4),
    ('calico above the horizon (clipping)', 'Family_Room', 'Catz/Calico/LNZ/CA.lnz', [33], (200, 250), 40, 5),
    ('calico at the right edge (playpen)', 'Family_Room', 'Catz/Calico/LNZ/CA.lnz', [53], (1000, 700), 40, 6),
    # the brain: Pause / Idle (Metascript, CatMoment) / LookAroundAtToys
    ('calico brain in the family room', 'Family_Room', 'Catz/Calico/LNZ/CA.lnz', None, (512, 600), 300, 1),
    ('bulldog brain in the back yard', 'Back_Yard', 'Dogz/Bulldog/LNZ/BD.lnz', None, (500, 500), 200, 4),
    # LookAroundAtToys with GetAllToys' list (tools/spritesearch.py) from tick 50
    ('calico brain looks at the toys', 'Family_Room', 'Catz/Calico/LNZ/CA.lnz', None, (512, 600), 200, 17),
    # the carrying case (tools/petcase.py): the pet comes out of the pet door (states 0xE / 0xF / 0x10),
    # z-fixed to the case (HandleCaseZSort).  Seed 1 waits behind the shut door (0xF; nobody clicks
    # it), gives up and goes to the backyard (the Crib); seed 6 walks out past the screen's bottom
    # (0x10) and is brought back by IfOffscreenThenAnimateOnscreen; seed 25 pushes the case
    ('calico brain behind the case door (goes back)', 'Family_Room', 'Catz/Calico/LNZ/CA.lnz', None, (512, 600), 400, 1, True),
    ('calico brain out of the case (walks off the bottom)', 'Family_Room', 'Catz/Calico/LNZ/CA.lnz', None, (512, 600), 400, 6, True),
    ('bulldog brain out of the case (door opens)', 'Family_Room', 'Dogz/Bulldog/LNZ/BD.lnz', None, (512, 600), 400, 7, True),
    ('bulldog brain out of the case (pushes it)', 'Family_Room', 'Dogz/Bulldog/LNZ/BD.lnz', None, (512, 600), 400, 25, True),
    # the user clicks the shut door while seed 1 waits behind it (0xF from tick 11): Sprite_Door::RunClicks
    # 0x00561DA0 -> SetOpen(2, 0), the wait gamble runs with the door open and the pet comes out (0x10);
    # then a click on the lock (toggles "Want Door Locked") and one on ButtE (the size toggle, one draw)
    ('calico brain behind the case door (the user opens it)', 'Family_Room', 'Catz/Calico/LNZ/CA.lnz', None, (512, 600), 300, 1, True,
     {20: (110, 560), 120: (60, 600), 200: (126, 460), 260: (126, 460)}),
    # the user's hand (tools/pethand.py): picked up with the right button at tick 30 (RunClicks ->
    # SetGrabbing, StateHeld 9), carried up and to the right, released at 60 (StateDropped 0xA: a
    # throw, then StateGimmeSpace 0xB and the goals again); and petted with the left button held
    # and rubbed from tick 30 (HandlePetting -> StatePetting 0x34 / 0x35..0x37)
    ('calico picked up, carried and dropped', 'Family_Room', 'Catz/Calico/LNZ/CA.lnz', None, (512, 600), 120, 1,
     False, None, ('grab', 30)),
    ('bulldog picked up, carried and dropped', 'Family_Room', 'Dogz/Bulldog/LNZ/BD.lnz', None, (512, 600), 120, 1,
     False, None, ('grab', 30)),
    ('calico petted', 'Family_Room', 'Catz/Calico/LNZ/CA.lnz', None, (512, 600), 200, 1, False, None, ('pet', 30)),
    ('bulldog petted', 'Family_Room', 'Dogz/Bulldog/LNZ/BD.lnz', None, (512, 600), 200, 1, False, None, ('pet', 30)),
    # dropped at the pet door: seed 6 is out of the case (0xE, 0x10) and walking; picked up at 150 and
    # carried onto the door (hand_target), released at 180 -> StateDropped's AreWeNearPetDoor ->
    # StateEnterPetDoor 0xD: the door opens backwards held, the pet goes into the door's host,
    # leaves the door rect and EnterBackyard (to the Crib)
    ('calico dropped at the case door', 'Family_Room', 'Catz/Calico/LNZ/CA.lnz', None, (512, 600), 240, 6, True,
     None, ('door', 150)),
    # tugging: the dog has the flying disk in its mouth (PORT test setup at 39: AttachSprite at
    # MapFromUBall(3)); a left press on it at 40 (HandleUserTugging, its two draws) -> StateTuggee
    # 0x3B until a script end lets go (the user has it: AttachedToGrabbing); the button is still held
    # (HandlePetting next), released at 120
    ('bulldog tugged at the flying disk it holds', 'Beach', 'Dogz/Bulldog/LNZ/BD.lnz', None, (512, 600), 160, 1,
     False, None, ('tug', 40), (39, 'toy:Green Flying Disk:0', 3)),
    # dropped onto a ledge (tools/goalledge.py): picked up at 30, carried to (527, 0) over the long
    # shelf and let go at 60 -> StateDropped's GetLedgeNearby -> StateDroppedOntoLedge 0x31 (the
    # pet lands on the shelf top), its script end adds BeOnLedge (a28 1) -> StateBeOnLedge 0x30
    ('calico dropped onto a family room shelf', 'Family_Room', 'Catz/Calico/LNZ/CA.lnz', None, (512, 600), 160, 2,
     False, None, ('ledge', 30, (527, 0))),
    # the sink (tools/goalledge.py): the user turns the warm tap on (a click in KnobA at 5), the
    # sink's PushEventToAllPetz(0x11, sink) reaches the pet (tools/petsensors.py deliver_scene_event)
    # and GoalSinkDrink's Filter adds the goal at 6; the cat jumps onto the counter, hops to the
    # sink, drinks (0x665) and jumps down (re-timed 440 -> 600 ticks: the White Water Bowl it carried
    # up and let go of at 342 now runs its RunClicksDropped at 343 (toybeh/_grab.py: DroppedA, its
    # PushEventToAllPetz(3)); the cat jumps down at ~500 instead of ~400)
    ('calico jumps onto the sink and drinks', 'Kitchen', 'Catz/Calico/LNZ/CA.lnz', None, (512, 600), 600, 1,
     False, {5: (476, 130)}),
    # the event goals (tools/goalevent.py), added as the handlers add them: Sprayed as
    # EventWateringCan's (the fuzz of StateSprayed 0x40, a2c 1), RunAwayFromSprite as EventLoudNoise's
    ('bulldog is sprayed by the watering can', 'Back_Yard', 'Dogz/Bulldog/LNZ/BD.lnz', None, (512, 600), 60, 1,
     False, None, None, None, (5, 0x5D, 'toy:Watering Can:0', 0x1D9, 1, -1)),
    ('calico runs away from the watering can', 'Back_Yard', 'Catz/Calico/LNZ/CA.lnz', None, (512, 600), 200, 2,
     False, None, None, None, (5, 0x52, 'toy:Watering Can:0', 0, -1, -1)),
    # two brain pets (tools/goalsocial.py): WrestlePet 0x6C forced on the calico with the tabby as sp2
    # at tick 4 (a28 1): PlanAmbushPet walks to it and docks (StateBounceContactDock 0x15), then
    # PlanWrestlePet: StateWrestler 0x49 on the calico, event 0x28 puts the tabby in StateWrestlee 0x4A
    ('calico wrestles the tabby', 'Family_Room', 'Catz/Calico/LNZ/CA.lnz', None, (430, 600), 240, 2,
     False, None, None, None, (4, 0x6C, None, 1, -1, -1, 'pet:1'), ('Catz/Tabby/LNZ/TA.lnz', (640, 610))),
    # and left alone together (the pets' goals see each other: GetSpriteRelationship's affinity,
    # the other pet's traits)
    ('bulldog and calico in the family room', 'Family_Room', 'Dogz/Bulldog/LNZ/BD.lnz', None, (430, 600), 300, 3,
     False, None, None, None, None, ('Catz/Calico/LNZ/CA.lnz', (640, 610))),
    # dressed (tools/clothes.py): the Argyle Sweater (Flat: the body balls recoloured and textured,
    # sizeDiff +1) and the Admiral Hat (Add: 40 balls and 87 lines on the head) on a walking calico
    # and on a bulldog
    ('calico in a sweater and a hat walks', 'Family_Room', 'Catz/Calico/LNZ/CA.lnz', [9], (300, 450), 40, 1,
     False, None, None, None, None, None, ['Argyle Sweater', 'Admiral Hat SouthHost']),
    ('bulldog in a sweater and a hat', 'Back_Yard', 'Dogz/Bulldog/LNZ/BD.lnz', [9], (500, 500), 30, 4,
     False, None, None, None, None, None, ['Argyle Sweater', 'Admiral Hat SouthHost']),
    # painted (tools/paint.py: the Paint Can's brush): colour groups recoloured (the recoloured
    # textures, the eyelids with the head group); a walking calico, and a dressed bulldog (the
    # clothes stay on top)
    ('painted calico walks', 'Family_Room', 'Catz/Calico/LNZ/CA.lnz', [9], (300, 450), 40, 1,
     False, None, None, None, None, None, None, [[0, 3], [1, 9], [2, 12], [3, 0]]),
    ('painted bulldog in a sweater', 'Back_Yard', 'Dogz/Bulldog/LNZ/BD.lnz', [9], (500, 500), 30, 4,
     False, None, None, None, None, None, ['Argyle Sweater'], [[0, 5], [1, 2], [2, 13]]),
    # the event handlers (tools/goalevent.py) with a pushed event: the Flea Spray Bottle's hit (0xE,
    # bottle, cursor) -> EventMedicine ('MFLE', biorhythm 5 = 0, Emotional 0x198)
    ('calico sprayed with the flea spray', 'Family_Room', 'Catz/Calico/LNZ/CA.lnz', None, (512, 600), 90, 1,
     False, None, None, None, None, None, None, None, (5, 0xE, ['make', 'Flea Spray Bottle', [600, 640], 0], 'cursor', None)),
    # the love potion's hit (sp1 adj 0x11 > 0: the brush given the Love Potion Bottle's 0x41, its DLL
    # not ported) -> EventAphrodisiac (biorhythm 6, Emotional 0x199); < -1 -> HandleDisciplined, Sprayed
    ('calico given the love potion', 'Family_Room', 'Catz/Calico/LNZ/CA.lnz', None, (512, 600), 90, 1,
     False, None, None, None, None, None, None, None, (5, 0xE, 'toy:Blue Dog Brush:0', 'cursor', {0x11: 0x41})),
    ('bulldog given a bad love potion', 'Family_Room', 'Dogz/Bulldog/LNZ/BD.lnz', None, (512, 600), 90, 1,
     False, None, None, None, None, None, None, None, (5, 0xE, 'toy:Blue Dog Brush:0', 'cursor', {0x11: -5})),
    # the Petz Photo's camera (0x30, Empty, cursor) -> EventCamera's Emotional 0x202
    ('calico photographed', 'Family_Room', 'Catz/Calico/LNZ/CA.lnz', None, (512, 600), 90, CAMERA_SEED,
     False, None, None, None, None, None, None, None, (5, 0x30, None, 'cursor', None)),
    # a Candy Heart eaten (IngestSprite's (0xA, treat, Empty)) -> EventIngested: the treat deleted
    ('calico ingests a candy heart', 'Family_Room', 'Catz/Calico/LNZ/CA.lnz', None, (512, 600), 20, 1,
     False, None, None, None, None, None, None, None, (5, 0xA, ['make', 'Candy Hearts', [600, 640], 1], None, None)),
    # climbable walls (test setup): RunAwayFromSprite from the brush picks 0x2D JumpToCeiling,
    # StateCatJumpToCeiling 0x32 climbs to the screen's top
    ('calico jumps to the ceiling', 'Family_Room', 'Catz/Calico/LNZ/CA.lnz', None, (512, 600), 160, CEILING_SEED,
     False, None, None, None, (4, 0x52, 'toy:Blue Dog Brush:0', 0, -1, -1), None, None, None, None, True),
    # courtship (tools/goallove.py, tools/hart.py): the two made lovers and Mate forced on the
    # bulldog at tick 4 (PORT test setup, as goallove.py's self-test); StateConceive starts g_Hart
    # (the run's own: no session) with HartA, its foley at countdown 0x37, the button once the
    # countdown is over; the user clicks it (hart_click), the heart goes to the Crib and the
    # initiator's step ends
    # (seed 10: the heart from tick 558; no heart in 800 ticks at seeds 1, 2, 3, 5, 9, 11, 12, 14)
    ('bulldog and poodle mate, the heart is clicked away', 'Family_Room', 'Dogz/Bulldog/LNZ/BD.lnz', None, (430, 600), 800, 10,
     False, None, None, None, (4, 0x39, None, 1, -1, -1, 'pet:1'), ('Dogz/Poodle/LNZ/PD.lnz', (640, 610)), None, None, None, False,
     {'lovers': 4, 'hart_click': True}),
    # digging (tools/goalmisc.py PlanDig, tools/digsprites.py): BurySprite on the Stick forced at
    # tick 4 (PORT test setup); the hole, then from tick 243 the Sprite_Dirt (DIRT) ballz
    # (tools/toyballz.py) playing DIRT.scp's actions 0 / 1 at the dog's paws (380 ticks, was 300: the
    # Stick's own lines move the stream, tools/toyballz.py, and the dog is 76 ticks later)
    ('bulldog buries the stick, the dirt flies', 'Back_Yard', 'Dogz/Bulldog/LNZ/BD.lnz', None, (512, 600), 380, 1,
     False, None, None, None, (4, 9, 'toy:Stick:0', -1, -1, -1), None, None, None, None, False, {'dirt': True}),
    # presents (tools/goalmore.py PlanGivingGifts): two cats made lovers and GivingGiftsTogether forced on
    # both at tick 4 (PORT test setup, as goalmore.py's self-test, with its two toys): each gives one, and
    # 13.2 tells the receiver of the second (event 0x15)
    ('calico and tabby give each other presents', 'Kitchen', 'Catz/Calico/LNZ/CA.lnz', None, (430, 600), 620, GIFT_SEED,
     False, None, None, None, (4, 0x1F, None, 1, -1, -1, 'pet:1'), ('Catz/Tabby/LNZ/TA.lnz', (640, 610)), None, None, None, False,
     {'lovers': 4, 'both': [0, -1, -1], 'toys': [['Bone', [300, 650]], ['Chewy Sneaker', [450, 650]]]}),
]


def ids(ev):
    """An event's arguments with sprites (scene dicts) as their ids and the pet's point sprites
    (locomote.PointSprite) as 'pt:<name>', for JSON."""
    return [ids(a) if isinstance(a, (list, tuple)) else a['id'] if isinstance(a, dict)
            else 'pt:' + a.name if isinstance(a, PointSprite) else a for a in ev]


def case_state(run, pet, n_ev):
    """A case run's extra per-tick record (see the docstring)."""
    c, d = run.case, run.case.door
    return {'state': pet.brain.sm.cur, 'zfix': [pet.s.get('zfix'), pet.s.get('zmode')],
            'rect': list(c.s['rect']), 'frame': c.s['frame'],
            'door': [d.state, d.hold, d.s['frame'], list(d.s['rect']), d.lock_cur, len(d.inside)],
            'buttons': [list(c.bstate), list(c.press), list(c.out), c.size, run.shl.f386],
            'events': [[e[1], e[2]] + ids(e[3]) for e in run.events[n_ev:] if e[1] in ('case', 'case:door')]}


def hand_target(run, pet):
    """A 'door' hand's end point: the cursor where the pet's location (its draw point) lands on the
    case door's centre, keeping the hand's offset from the location at the start."""
    hx, hy = PH.hand_point(pet)
    lx, ly = pet.brain.get_sprite_location1(pet.brain.sprite)
    r = run.case.door.rect
    return (r[0] + r[2]) // 2 + hx - lx, (r[1] + r[3]) // 2 + hy - ly


def run_case(name, scene, lnz, actions, at, ticks, seed, case=False, clicks=None, hand=None, attach=None,
             goal=None, pet2=None, dress=None, paint=None, event=None, climbable=False, opts=None, pal=None,
             it=None, stage='dirty'):
    opts = opts or {}
    lovers = opts.get('lovers')
    hart_click = opts.get('hart_click', False)
    run = SA.SceneRun(scene, None, seed, case=case, stage=stage)
    for n, xy in opts.get('toys', ()):                 # (test setup) more toys on the floor
        run.make_toy(n, tuple(xy))
    brain = actions is None
    pet = run.add_pet(os.path.join(S.ROOT, 'res', lnz), actions or [], at, brain=brain)
    other = run.add_pet(os.path.join(S.ROOT, 'res', pet2[0]), [], pet2[1], brain=True) if pet2 else None
    if goal is not None or event is not None or attach is not None:     # (test setup) toys the pets know
        for q in (pet, other):
            if q is not None:
                q.brain.know_run_toys()
    if dress:
        import clothes
        clothes.dress_for_test(pet, dress)
    if paint:
        import paint as PA
        for g, col in paint:
            PA.set_group_color(pet.drawer, g, col)
        PA.apply_to_scene(pet.drawer)
    if climbable:
        pet.brain.area_get_has_climbable_walls = lambda: True
    clicks = clicks or {}
    script = {}
    out = []
    for _ in range(ticks):
        if run.tick + 1 in clicks:
            run.click(*clicks[run.tick + 1])
        if attach is not None and run.tick + 1 == attach[0]:
            # PORT (test setup): the pet takes the toy in its mouth (CharacterSprite::AttachSprite,
            # no draws) - no playscene toy a dog carries has a draw rect in the port (ballz toys)
            toy = next(s for s in run.area if s['id'] == attach[1])
            pet.brain.attach_sprite(toy, pet.brain.map_from_uball(attach[2]))
        if lovers is not None and run.tick + 1 == lovers:
            # PORT (test setup): the two pets made lovers (tools/goallove.py make_lovers)
            import goallove as GL
            GL.make_lovers(pet.brain, other.brain)
        h = getattr(run, 'hart', None)
        if hart_click and h is not None and h.in_area(run) and h.countdown == 0 and h.state == 0 \
                and not run.button:
            import hart as HT                # the user clicks the heart's button once it shows
            run.click(*HT.button_point(run))
        if goal is not None and run.tick + 1 == goal[0]:
            sp1 = None if goal[2] is None else next(s for s in run.area if s['id'] == goal[2])
            sp2 = next(s for s in run.area if s['id'] == goal[6]) if len(goal) > 6 else None
            pet.brain.gm.add_goal(GM.GoalToken(goal[1], 100, sp1, sp2, *goal[3:6]))
            if opts.get('both'):            # PORT (test setup): the same goal on the other, toward the pet
                other.brain.gm.add_goal(GM.GoalToken(goal[1], 100, sp1, pet.brain.sprite, *opts['both']))
        if event is not None and run.tick + 1 == event[0]:
            e1 = event[2]
            if isinstance(e1, (list, tuple)):
                sp1 = run.make_toy(e1[1], at=tuple(e1[2]), index=e1[3])
            else:
                sp1 = None if e1 is None else next(s for s in run.area if s['id'] == e1)
            for k, v in (event[4] or {}).items():
                sp1['vars']['adj'][int(k)] = v
            sp2 = pet.brain.cursor_sprite if event[3] == 'cursor' else None
            pet.brain.push_event(event[1], sp1, sp2)
        if hand is not None and run.tick + 1 == hand[1]:
            to = hand_target(run, pet) if hand[0] == 'door' else hand[2] if len(hand) > 2 else None
            script = PH.hand_script(hand[0], *PH.hand_point(pet, hand[0]), hand[1], to)
        ev = script.get(run.tick + 1)
        if ev is not None:                  # SceneRun.press / move / release
            getattr(run, ev[0])(*ev[1:])
        n_ev = len(run.events)
        run.step()
        out.append({'order': [p['id'] for p in run.area],
                    'frame': pet.vm.nbs['frame'], 'rect': list(pet.s['rect']), 'rng': run.rng.s,
                    'events': [ids(e[3]) for e in run.events[n_ev:] if e[2] == 'pet'],
                    'sounds': [list(e[3]) for e in run.events[n_ev:]
                               if e[2] == 'sound' and e[1] == pet.s['id']]})
        if stage is not None:               # the window after XStage::DrawSprites (tools/xstage.py)
            out[-1]['screen'] = hashlib.md5(bytes(run.screen)).hexdigest()
        if case:
            out[-1]['case'] = case_state(run, pet, n_ev)
        if hand is not None:
            out[-1]['hand'] = [pet.brain.sm.cur, pet.s['z'], run.vars.get('sUserGrab') is not None]
        if other is not None:
            out[-1]['pet2'] = [other.brain.sm.cur, other.vm.nbs['frame'], list(other.s['rect'])]
        if dress:
            out[-1]['nballs'] = pet.xb.nb + pet.xb.nadd
        if opts.get('dirt'):                # the dig sprites: id, frame, rect (+ the dirt's frames left)
            out[-1]['dirt'] = [[p['id'], p['frame'], list(p['rect'])]
                               + ([p['ballz'].vm.nbs['frame'], p['ballz'].get_num_frames_remaining()] if 'ballz' in p else [])
                               for p in run.area if p['id'].startswith(('dirt:', 'hole:'))]
        if hart_click:                      # g_Hart (tools/hart.py): where, frame, rect, button state
            h = getattr(run, 'hart', None)
            out[-1]['hart'] = None if h is None else [h.in_area(run), h.s['frame'], list(h.s['rect']),
                                                      h.countdown, h.state, h.press, list(h.button)]
    port = run.compose(pal, it)
    r = {'name': name, 'scene': scene, 'lnz': lnz, 'actions': actions or [], 'brain': brain,
         'at': list(at), 'seed': seed}
    if case:
        r['case'] = True
    if clicks:
        r['clicks'] = {str(t): list(xy) for t, xy in clicks.items()}
    if hand is not None:
        r['hand'] = list(hand)
        r['input'] = {str(t): list(e) for t, e in script.items()}
    if attach is not None:
        r['attach'] = list(attach)
    if goal is not None:
        r['goal'] = list(goal)
    if pet2 is not None:
        r['pet2'] = [pet2[0], list(pet2[1])]
    if dress:
        r['dress'] = list(dress)
    if paint:
        r['paint'] = [list(x) for x in paint]
    if event is not None:
        r['event'] = [event[0], event[1], event[2], event[3], {str(k): v for k, v in (event[4] or {}).items()}]
    if climbable:
        r['climbable'] = True
    if lovers is not None:
        r['lovers'] = lovers
    if hart_click:
        r['hart_click'] = True
    if opts.get('dirt'):
        r['dirt'] = True
    if opts.get('toys'):
        r['toys'] = opts['toys']
    if opts.get('both'):
        r['both'] = opts['both']
    r.update({'ticks': out, 'md5': hashlib.md5(bytes(port)).hexdigest()})
    return r


def main(argv):
    import argparse
    ap = argparse.ArgumentParser()
    ap.add_argument('--only')
    ap.add_argument('--out', default=OUT)
    a = ap.parse_args(argv)
    pal = S.P.game_palette('8bpp')
    it = S.P.build_itable(pal)
    cases = []
    for c in CASES:
        if a.only and a.only not in c[0]:
            continue
        cases.append(run_case(*c, pal=pal, it=it))
        print('%-40s %d ticks, last rect %s' % (c[0], len(cases[-1]['ticks']), cases[-1]['ticks'][-1]['rect']))
    if a.only and os.path.exists(a.out):                  # the other cases stay
        new = {c['name']: c for c in cases}
        with open(a.out, encoding='utf-8') as f:
            old = json.load(f)
        cases = [new.pop(c['name'], c) for c in old] + list(new.values())
    os.makedirs(os.path.dirname(os.path.abspath(a.out)), exist_ok=True)
    with open(a.out, 'w', encoding='utf-8') as f:
        json.dump(cases, f, separators=(',', ':'))
    print('wrote', a.out, '(%d cases)' % len(cases))
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
