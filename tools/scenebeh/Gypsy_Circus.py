"""Gypsy Circus.env: the balloon machine (pump handle Sprite_BalloonPumpHandle vtable 0x10006D10,
dials Sprite_LocalCircusProp 0x10006998, machine Sprite_CircusArtPart 0x1000705C) or the band
(eight Sprite_CircusArtPart), and the area's RunUpdate 0x10003170 (host spawn, ambient sounds).

Sprite_WagonShelves (0x10006650): WagonShelves below.

Shared click test of the DLL's RunClicks overrides (0x10002840, 0x10002AF0): GetGrabbing (vslot
+0x220) false, AlpoSprite::s_UserGrab and s_UserStop empty (+0xC), g_ShlGlobals+0x2DA set and
+0x2DB clear, cursor (+0x2F8, +0x2FC) in GetDrawRect (vslot +0x28) half-open; a hit attaches
s_UserStop to the sprite (XDLink at 0x006431F8 / 0x00643208) and sets g_ShlGlobals+0x49C = 10.
s_UserStop makes every RunClicks after it in the same frame bail (_engine.armed).
"""
from scenebeh._engine import choice, clicked, r4
from scenebeh._shelf import ShelfProp
from toybeh._grab import set_49c, set_user_stop
import hostchar as HC

BALLOONS = ['Red Balloon', 'Green Balloon', 'Blue Balloon']             # table 0x10009144
# table 0x10009150; its second string says "Red and Yellow", the file is "Red And Yellow Circus Ball.toy": Windows opens
# it whatever the case, the lookups here (modules, assets) want the file's own spelling
GIFTS = ['Striped Circus Ball', 'Red And Yellow Circus Ball']


def sprite_json(run, sid):
    return next(s for s in run.sc['sprites'] if s['id'] == sid)


class ArtPart:
    """Sprite_CircusArtPart (ctor 0x100029A0, Init 0x10002CA0): the balloon machine, the band and
    its seven instruments.  Init(z, libs, file, group, &pt, soundFile, arg7, arg8): h838 = group
    name, h83C = arg7 (sound delay after a click; -1 = not clickable), h840 = arg8 (number of
    sounds), h844 = 0 (ctor: countdown).  Init ends with PushFrame(GetCommentIndex(group)) +
    SetDrawPoint + UpdateFilmstripAndRect (0x10002DC8): the first frame is shown."""

    def __init__(self, run, p):
        sp = sprite_json(run, p['id'])
        v = p['vars']
        v['h838'] = sp['frame']['group']
        v['h83C'], v['h840'] = sp.get('args', [-1, 0])
        v['h844'] = 0
        p['player'].shown = True

    def update(self, run, p):
        """RunUpdate 0x10002C30: advance; when the click countdown h844 runs out, a sound."""
        run.update_filmstrip_and_rect(p)
        v = p['vars']
        if v['h844'] > 0:
            v['h844'] -= 1
            if v['h844'] == 0:
                run.sound(p, r4(run) % v['h840'], 0, 100, 0, 0)

    def click(self, run, p):
        """RunClicks 0x10002AF0: only with h83C >= 0 (the instruments); play the group once."""
        v = p['vars']
        if v['h83C'] < 0 or not clicked(run, p['rect']):
            return
        set_user_stop(run, p)
        set_49c(run)                                 # 0x10002BE9
        if p['player'].empty():
            p['player'].push_group(v['h838'])
            v['h844'] = v['h83C']


class Dial:
    """Sprite_LocalCircusProp (Init 0x100022D0, as ArtPart's without sound): RunUpdate 0x100022B0
    only advances; the pump handle pushes its Turn group."""

    def __init__(self, run, p):
        p['player'].shown = True

    def update(self, run, p):
        run.update_filmstrip_and_rect(p)


class PumpHandle:
    """Sprite_BalloonPumpHandle (ctor 0x10002410: h838 = BalloonPumper interface vtable
    0x10006CC4, h83C/h840 = 0, h844 = 0 (the balloon), h848 = 14).  SetupBalloonMachine sets
    h83C = dial1 (0x10003743), h840 = dial2 (0x10003749).  Init 0x10002610 -> 0x100022D0."""

    def __init__(self, run, p):
        v = p['vars']
        v['h83C'], v['h840'] = 'dial1', 'dial2'
        v['h844'] = None
        v['h848'] = 14
        p['player'].shown = True

    def update(self, run, p):
        """RunUpdate 0x10002650: with no balloon (h844), count h848 down; at 0 make one: DLLNew(2,
        BALLOONS[rand()%3], 0) + dynamic_cast to ToySprite and to BalloonInterface (both succeed);
        InitToy (vslot 0x2DC)(1, 0) (the balloon's 3 rand()), Oberon::MoveAlpoToHere(balloon, -1),
        BalloonInterface slot +4 AttachToMachineAt(&(0x19D, 0x98), &h838); h844 = the balloon.
        Then AlpoSprite::RunUpdate (nothing for the handle) and UpdateFilmstripAndRect.  The
        balloon calls back through h838 slot 0 (balloon_released) when it is grabbed off the
        machine or bursts.  (0x10002780 is an unreferenced copy of the spawn.)"""
        v = p['vars']
        if v['h844'] is None and v['h848'] > 0:
            v['h848'] -= 1
            if v['h848'] <= 0:
                name = BALLOONS[r4(run) % 3]
                t = run.dll_new(name)
                run.init_toy(t, True)
                run.move_to_area(t)
                run.beh[t['id']].attach_to_machine_at(run, t, 0x19D, 0x98, p['id'])
                v['h844'] = t
        run.update_filmstrip_and_rect(p)

    def balloon_released(self, run, p, balloon, code):
        """BalloonPumper slot 0 0x10002760 (this = h838): h844 = 0, h848 = 14, whatever the code
        (2 burst, 3 grabbed off)."""
        p['vars']['h844'] = None
        p['vars']['h848'] = 14

    def click(self, run, p):
        """RunClicks 0x10002840: pump (no empty-stack test): Pump on the handle, Turn once on
        dial1 and three times on dial2, then BalloonInterface slot 0 DoInflate on the balloon."""
        if not clicked(run, p['rect']):
            return
        set_user_stop(run, p)
        set_49c(run)                                 # 0x1000292A
        v = p['vars']
        p['player'].push_group('Pump')
        for sid, n in ((v['h83C'], 1), (v['h840'], 3)):
            d = run.props.get(sid)
            for _ in range(n):
                if d is not None:
                    d['player'].push_group('Turn')
        b = v['h844']
        if b is not None:
            run.beh[b['id']].do_inflate(run, b)


PROPS = {'balloonMachine': ArtPart, 'band': ArtPart, 'bell': ArtPart, 'cymbal': ArtPart,
         'drum': ArtPart, 'horns': ArtPart, 'snareDrum': ArtPart, 'tuba': ArtPart,
         'xylophone': ArtPart, 'dial1': Dial, 'dial2': Dial, 'pumpHandle': PumpHandle}


# RealFillOnce 0x10001FA0 (refill false): InitFillToyz(name, 0, slot) through Host vslot +0x24, in
# this order (not slot order)
SHELF_FILL = [('Gold Hoop', 2), ('Short Stool', 5), ('Red And Yellow Circus Ball', 6),
              ('Confetti Ball', 3), ('Confetti Ball', 4)]


class WagonShelves(ShelfProp):
    """Sprite_WagonShelves (AlpoSprite + Host; vtable 0x10006650, Host vtable 0x1000661C): a shelf of 4 x 2 slots
    with real toys, as the carrying case's (tools/caseshelf.py; the DLL's code is Sprite_Case's line for line).
    What it has in common with the Kitchen's cabinets is scenebeh/_shelf.py.

      Init 0x10001380           z -50000; jitter[i] = ((rand()>>2) % 6 - 3, -5), 8 draws; AddAlpo; the cells
                                (row major, C division); InitHost(2, true, 8) -> RealFillOnce; +0x353A = 1 (its list
                                is saved whenever it is deleted); LoadToyz; MoveAlpoToHere
      RunUpdate 0x10001770      AlpoSprite::RunUpdate (EOpen 2: not the toys'), FixRects(0)
      GetDropTest 0x10001790    CS.get_drop_test (the inside +0x3C68 is the draw rect)
      MoveAlpoInside 0x10001900 CS.move_alpo_inside
      FixRects 0x10001E40       moved or flag: every toy's MoveAwayFrameTo
      RealFillOnce 0x10001FA0   SHELF_FILL, the first fill only
      AddAlpoExtraCode 0x10002000  cleanup order 1 -> 0, adj 0xE 1 -> 0 (caseshelf.put_away)
      Draw 0x10002050           DrawAwayFrameTo per slot
    The ctor 0x10001120 clears +0x3665, +0x3667..+0x366A: its own AlpoSprite::RunClicks is only Host::RunClicks
    0x0053D0E0 over the toys, last slot first.

    KillTempAlpo 0x10003E70 deletes the shelves when the area is left: Host::~Host 0x0053CB20 saves the toys,
    then SetShouldIBeDeleted(1) each; the next visit makes and loads them again (one rand() each).  The host's
    name has the session id GetNewSessionID(3000) gives, the first one no pet has: with a pet adopted or gone
    since, it is another host, with a first fill of its own  [ORIG-BUG OB-178]."""

    def __init__(self, run, p):
        super().__init__(run, p, 4, 2, p['rect'], 2)               # the jitter 0x1000156B
        run.st['choices']['shelfJitter'] = [q[0] for q in self.slot_points]
        name = None
        if run.session is not None:
            name = 'Circus_Shelves A %d' % p['sid']                # 0x100033EE (sceneanim.give_sid)  [ORIG-BUG OB-178]
        self.init_host(name)

    def fill(self, mode, refill):
        """RealFillOnce: the toys' own draws: Gold Hoop 2, Short Stool 2, Red And Yellow Circus Ball 9, Confetti
        Ball 5 + 5 = 23."""
        for name, slot in () if refill else SHELF_FILL:
            self.fill_toy(name, slot)


# SetupBalloonMachine 0x10003460 / SetupBand 0x10003770, made once by the first visit
LATE = ['balloonMachine', 'dial1', 'dial2', 'pumpHandle', 'band', 'bell', 'cymbal', 'drum', 'horns',
        'snareDrum', 'tuba', 'xylophone']


def init_area(run):
    """RealInitArea 0x100032F0: the host link +0x918 empty, +0x924 (a host has appeared) false."""
    run.vars.update({'h918': None, 'h924': False})


def init_temp_alpo(run):
    """InitTempAlpo 0x10003360: the wagon shelves; then, with neither attraction made yet (the first visit),
    circusAttraction (0x1000341B) and for the band SetupBand's two rand() (X 0x1000379E, Y 0x100037A5).
    KillTempAlpo leaves the attraction where it is."""
    p = run.props['wagonShelves']
    run.beh[p['id']] = WagonShelves(run, p)
    if run.session is not None and run.visits > 1:
        return
    if choice(run, 'circusAttraction', 'band' if r4(run) % 100 < 50 else 'balloonMachine') == 'band':
        x = r4(run) % 200 + 220
        choice(run, 'bandOrigin', [x, r4(run) % 50 + 550])
    if run.session is not None:
        run.make_temp(LATE)
        run._make_props(LATE)


def real_exit_area(run):
    """RealExitArea 0x10003340: DismissHost 0x100043C0 (vslot 0x138)."""
    HC.dismiss_host(run)


def init(run):
    """A first visit on its own (tools/sceneanim.py without a session)."""
    init_area(run)
    init_temp_alpo(run)


# CreateHostCharacter's entries (0x10003F8B..0x10003FBA; both hosts are female: push 1 at 0x10003FA4 too): (breed, LNZ, BEvent, info key, flag)
FOLDER = '\\Art\\Sprites\\Area\\Circus\\'
DOG = (0x3FA, 'dh-circhost.lnz', 'BEvent_Dog_Dh_circhost.txt', 'Circus DogHostInfo Key', 1)
CAT = (0x3F1, 'rb-circhost.lnz', 'BEvent_Cat_Rb_circhost.txt', 'Circus CatHostInfo Key', 1)


def spawn_host(run):
    """SpawnHost 0x10003F40 (vslot +0x134): once a host has appeared (h924), (rand()>>2) % 100 < 80
    skips the try; CreateHostCharacter (+0x130, tools/hostchar.py: its own draws) into the smart
    pointer +0x90C (h918); none -> return.  h924 = 1; (rand()>>2) % 100 >= 30 (0x1000401B) -> return.
    Else (rand()>>2) % 100 < 20 -> a gift GIFTS[(rand()>>2) & 1] (table 0x10009150) made and given to
    the host (hostchar.give_gift); DeleteAllGoalsBeyondIndex(-1, 0) and AddGoal(HostPassThrough
    0x2B, 0x63, gift or g_EmptySprite, the cursor)."""
    v = run.vars
    if v['h924'] and r4(run) % 100 < 80:
        return
    b = HC.create_host_character(run, 'Gypsy_Circus', FOLDER, DOG, CAT)
    v['h918'] = b
    if b is None:
        return
    HC.dismiss_on_delete(run, b)
    v['h924'] = True
    if r4(run) % 100 >= 30:
        return
    gift = None
    if r4(run) % 100 < 20:
        gift = HC.give_gift(run, b, GIFTS[r4(run) & 1])
    HC.add_host_goal(b, gift, HC.CURSOR)


def update(run):
    """Area RunUpdate 0x10003170 (after Area::RunUpdate): every 14th tick SpawnHost when no
    host and tick > 50; every 14th tick 1% an ambient sound 240 + (rand()>>2)%16 via
    DownloadArea::PlaySoundIndexMaybe (+0x12C, plays only with the ambient-sound option
    g_ShlGlobals+0x381)."""
    t = run.tick
    if t % 14 == 0 and not run.vars['h918'] and t > 50:
        spawn_host(run)
    if t % 14 == 0 and r4(run) % 100 < 1:
        run.sound(None, 240 + r4(run) % 16, 0, 100, 0, 0)


# Rects: handle [216,213,317,321]; band at origin (300, 570): bell [373,559,407,616], drum
# [271,525,380,669], tuba [323,446,397,549] (drum and bell overlap at x 373..379).
FIXTURES = [
    {'name': 'balloon machine', 'ticks': 1500},
    {'name': 'pumping', 'ticks': 400, 'seed': 4, 'tick0': 1000,
     'clicks': {'1005': [266, 267], '1007': [266, 267], '1030': [266, 267], '1100': [100, 100]}},
    # the balloon (tools/toybeh/_balloon.py): made at tick 1014, pumped up, burst; the next one.
    # Re-timed for the shelves' fill draws (fill_shelves): seed 4 -> 5 (seed 4 now makes a Blue
    # Balloon first, whose clicks do not burst it; seed 5 a Green one, burst at 1064, Green again)
    {'name': 'balloon inflated, burst, the next one', 'ticks': 100, 'seed': 5, 'tick0': 1000,
     'clicks': {'1020': [266, 267], '1060': [266, 267]}},
    # grabbed off the machine, let go above the horizon: floats (FloatA), falls, lands.
    # Re-timed for the shelves' fill draws: seed 4 -> 11 (a Green Balloon at the grab point again)
    {'name': 'balloon grabbed off the machine, let go', 'ticks': 160, 'seed': 11, 'tick0': 1000,
     'clicks': {'1020': [266, 267]},
     'mouse': {'1045': [['press', 418, 120]], '1046': [['move', 418, 112]], '1047': [['move', 420, 104]],
               '1048': [['move', 424, 96]], '1049': [['release', 428, 88]]}},
    # Blue: its grab rect is the left half (FixRects 0x10001240); dropped below the horizon.
    # Re-timed for the shelves' fill draws: seed 8 -> 1 (seed 8 made a Green Balloon before and
    # after; seed 1 makes the Blue one: the press at 1100 on its right half misses, 1105 grabs)
    {'name': 'blue balloon, left-half grab, dropped low', 'ticks': 160, 'seed': 1, 'tick0': 1000,
     'clicks': {'1020': [266, 267]},
     'mouse': {'1100': [['press', 540, 150]], '1101': [['release', 540, 150]], '1105': [['press', 440, 150]],
               '1106': [['move', 440, 200]], '1107': [['move', 440, 260]], '1108': [['move', 440, 320]],
               '1109': [['move', 440, 380]], '1110': [['move', 440, 420]], '1112': [['move', 442, 424]],
               '1113': [['release', 444, 426]]}},
    {'name': 'band, clicks', 'ticks': 600, 'seed': 5, 'tick0': 100,
     'choices': {'circusAttraction': 'band', 'bandOrigin': [300, 570]},
     'clicks': {'105': [390, 590], '110': [330, 600], '112': [330, 600], '150': [360, 500],
                '200': [376, 580], '260': [250, 650]}},
    # a host with a gift and HostPassThrough: banner at 196, to the open area, the gift (a Red And
    # Yellow Circus Ball) dropped, off the edge; freed at tick 244.  Re-timed for the shelves' fill
    # draws (fill_shelves): seed 31 -> 766 (seed 31 now brings no host in these ticks; before it the
    # host came but the gift ball was not made either, the old comment was stale)
    {'name': 'host brings a circus ball and leaves', 'ticks': 220, 'seed': 766, 'tick0': 60},
]
