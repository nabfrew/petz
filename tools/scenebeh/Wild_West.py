"""Wild West.env: the pump (Sprite_Pump vtable 0x10006DC8) with its handle (Sprite_PumpHandle
0x10007450), trough (Sprite_Trough 0x10006A64) and water flow (Sprite_WaterFlow 0x1000710C), the
saloon door (Sprite_DoorWW 0x10007794), and the area's RunUpdate 0x100033E0 (host spawn) +
0x10003060 (ambient sounds).

The wanted poster (Sprite_WantedPoster 0x10007AD8, a Sprite_Pict toy: tools/sprite_pict.py):
class WantedPoster below; its picture is drawn by tools/scene.py's `picture` item.

The DLL's click test (0x10001430, 0x10002870): AlpoSprite::RunClicks first (no effect on these
props: +0x3667 is cleared by the ctors), then GetGrabbing (+0x220) false, s_UserGrab and
s_UserStop empty, g_ShlGlobals+0x2DA set and +0x2DB clear, cursor in GetDrawRect (half-open).
None of these set s_UserStop.
"""
from scenebeh._engine import choice, clicked, cmod, inst_load, inst_save, r4
import sprite_pict as SP
from scenebeh.Beach import keep_toy, make_beach_toy, pc, toy_rect
import hostchar as HC

MAKES_TOYS = ['Longhorn Skull', 'Arrowhead', 'Fossil', 'Rattlesnake Tail', 'Desert Tortoise', 'Tumbleweedz']

GIFTS = ['Arrowhead', 'Rattlesnake Tail']                                   # table 0x1000A154
REFILL = {1: 'Refill1to2', 2: 'Refill2to3', 3: 'Refill3to3'}               # else Refill0to1


class LocalProp:
    """Sprite_LocalProp (Init 0x10001270: LoadFilmstrip, Reset(0), PushFrame(group), AddAlpo, z,
    MoveAlpoToHere; the callers then SetDrawRect/SetDrawPoint and UpdateFilmstripAndRect, so
    the first frame is shown).  RunUpdate 0x10001250: advance only (the water flow)."""

    def __init__(self, run, p):
        p['player'].shown = True

    def update(self, run, p):
        run.update_filmstrip_and_rect(p)


class Pump(LocalProp):
    """Sprite_Pump (Init 0x10001E60): h838 = handle, h83C = trough, h840 = water flow
    (+0x3C68..+0x3C70, set by Init), h844 = strokes (ctor 0x10001D2C: 0)."""

    def __init__(self, run, p):
        super().__init__(run, p)
        p['vars'].update({'h838': 'pumpHandle', 'h83C': 'trough', 'h840': 'waterFlow', 'h844': 0})

    def update(self, run, p):
        """RunUpdate 0x10002500 (no UpdateFilmstripAndRect: the pump never advances): every 14th
        tick, while the water flow is idle, 2% a drip: a sound (rand()>>2)%5 and Drops."""
        if run.tick % 14 != 0:
            return
        wf = run.props[p['vars']['h840']]['player']
        if wf.empty() and r4(run) % 50 == 0:
            run.sound(p, r4(run) % 5, 0, 100, 0, 0)
            if wf.empty():
                wf.push_group('Drops')

    def pumped(self, run, p):
        """0x10002370 (the handle's stroke): nothing while the trough is busy (+0x3C78 =
        trough h848); else PushEventToAllPetz(0x11); every third stroke the water flow (Reset(0)
        if still running) plays Pumped and the trough a Refill group by level (level 3 plays
        Refill3to3 and stays 3), level + 1, a sound 5 + (rand()>>2)%3; on the first stroke 50%
        a sound (rand()>>2)%5 and Drops if the flow is idle."""
        v = p['vars']
        tr, wf = run.props[v['h83C']], run.props[v['h840']]['player']
        if tr['vars']['h848']:
            return
        run.event(p, 'petEvent', 0x11)
        v['h844'] += 1
        if v['h844'] >= 3:
            if not wf.empty():
                wf.reset(False)
            wf.push_group('Pumped')
            tv = tr['vars']
            group = REFILL.get(tv['h840'], 'Refill0to1')
            if tv['h840'] == 3:
                tv['h840'] = 2
            tr['player'].push_group(group)
            tv['h840'] += 1
            run.st['flags']['troughLevel'] = tv['h840']
            v['h844'] = 0
            run.sound(p, 5 + r4(run) % 3, 0, 100, 0, 0)
        elif v['h844'] < 2:
            if r4(run) % 2 == 0:
                run.sound(p, r4(run) % 5, 0, 100, 0, 0)
                if wf.empty():
                    wf.push_group('Drops')


class PumpHandle(LocalProp):
    """Sprite_PumpHandle: h838 = the pump (0x1000202C).  RunUpdate 0x10001250."""

    def click(self, run, p):
        """RunClicks 0x10001430: when idle, a stroke (0x10002370 on the pump), a sound
        (rand()>>2)%9, and the Handle group."""
        if not (clicked(run, p['rect']) and p['player'].empty()):
            return
        pump = run.props['pump']
        run.beh['pump'].pumped(run, pump)
        run.sound(p, r4(run) % 9, 0, 100, 0, 0)
        p['player'].push_group('Handle')


class Trough(LocalProp):
    """Sprite_Trough (ctor 0x10001530: h840 level = 1 (0x10001652), h844 = time(), h848 busy = 0;
    Init 0x100019E0 loads both: 0x100016A0(false), "%s %d's Level", 8 bytes).  A day or more since the
    trough was last deleted: empty; more than 20 minutes: one level less.  h848 is the SpriteDrinkable
    busy byte: its drink slot 0x100018B0 pushes LowerA / B / C and sets it (no pet
    ever drinks here: an EType 5 prop, whose adj 2 is not a bowl's 5)."""

    def __init__(self, run, p):
        super().__init__(run, p)
        level = int(run.st['flags'].get('troughLevel', 1))
        if run.session is not None:
            now = run.session.time_now()
            level, then = inst_load(run, p, "%s %d's Level", [level, now])          # 0x10001729
            d = float(now - then)
            if int(d * (1 / 86400)) != 0:                                          # 0x10001747
                level = 0
            elif int(d * (1 / 60)) > 20 and level > 0:                             # 0x1000176A
                level -= 1
            run.st['flags']['troughLevel'] = level
        p['vars'].update({'h840': level, 'h848': False})

    def save_prop(self, ob, p):
        """The dtor 0x100017B0: 0x100016A0(true), the level with the time of now."""
        inst_save(ob, p, "%s %d's Level", [p['vars']['h840'], ob.time_now()])

    def update(self, run, p):
        """RunUpdate 0x100019A0: idle -> not busy; advance."""
        if p['player'].empty():
            p['vars']['h848'] = False
        run.update_filmstrip_and_rect(p)


class Door(LocalProp):
    """Sprite_DoorWW (ctor 0x10001120 + 0x10003C78): h838 pressed, h839 swung in, h83A swinging,
    all 0.  Init: PushFrame(In) + UpdateFilmstripAndRect (rests on frame 0)."""

    def __init__(self, run, p):
        super().__init__(run, p)
        p['vars'].update({'h838': False, 'h839': False, 'h83A': False})

    def update(self, run, p):
        """RunUpdate 0x100027A0: when the swing has played and the button is up, ClosingIn /
        ClosingOut, a sound (rand()>>2)%4, PushEventToAllPetz(0x11)."""
        v = p['vars']
        if p['player'].empty() and v['h83A'] and not v['h838']:
            p['player'].push_group('ClosingIn' if v['h839'] else 'ClosingOut')
            run.sound(p, r4(run) % 4, 0, 100, 0, 0)
            v['h83A'] = False
            run.event(p, 'petEvent', 0x11)
        run.update_filmstrip_and_rect(p)

    def click(self, run, p):
        """RunClicks 0x10002870: a hit sets h838 (cleared when the button is up: the door stays open while
        it is held); when idle,
        swing In or Out by (rand()>>2)%2 == 0, a sound 4 + (rand()>>2)%4, event 0x11."""
        v = p['vars']
        h = clicked(run, p['rect'])
        if h:
            v['h838'] = True
        if v['h838'] and not run.button:                 # +0x2DA, 0x10002911
            v['h838'] = False
        if p['player'].empty() and h:
            v['h839'] = r4(run) % 2 == 0
            p['player'].push_group('In' if v['h839'] else 'Out')
            run.sound(p, 4 + r4(run) % 4, 0, 100, 0, 0)
            run.event(p, 'petEvent', 0x11)
            v['h83A'] = True


class WantedPoster:
    """Sprite_WantedPoster (DLL vtable 0x10007AD8 over Sprite_Pict::vftable 0x005A9B80: only the
    dtor, GetClassID and FixRects 0x10002D50 overridden; Host sub-object RunClicks 0x10002E30).
    Init 0x10002BE0 (from InitTempAlpo 0x10003EEA): LoadInfo "WantedA", SetAdjValue(0, 4); a new
    Filmstrip (ctor: +0x1A = -1) with Want_X1.flm; Reset(0); PushFrame(GetCommentIndex("Hanging"))
    = PushFrame(-1) (the strip's groups are HangingA and Mask: strcmp; never seen); AddAlpo (into the
    Crib), MoveAlpoToHere: out of the Crib again, ToySprite::RemInHostExtraCode 0x00568217 Reset(0)
    and PushGroup("HangingA") (+0x1A -1 -> 0, PushGroup 0x0043FAD0); SetDrawPoint(878, 80) (bounds(-1) reads frame 0: the rect of the JSON); then
    InitToyExtraCode(0, 0) = Sprite_Pict::InitToyExtraCode 0x0057C550: "WantedA <id>'s Physical"
    (the id InitTempAlpo hands on, GetNewSessionID(1000); never saved: 0) -> PushGroup("HangingA") once more, z
    -50000; "... PictFile" -> LoadPicture -> FixRects(1) at frame 0: the picture rect =
    Mask's bounds moved, (833, 36, 925, 111); CreateScaled (92 x 75: the 100 x 70 picture does not
    fit, so it is scaled, tools/sprite_pict.py).  Then XSoundInit, z -55000.  No rand().

    Its RunUpdate is ToySprite::RunUpdate 0x00567DE0 (not physical, never grabbed: only
    UpdateFilmstripAndRect -> FixRects(0)).  The stack is [0, 0]."""

    def __init__(self, run, p):
        pl = p['player']
        pl.reset(False)                              # Filmstrip::Reset(0)
        pl.cur = -1                                  # new Filmstrip: +0x1A = -1
        pl.push_frame(p['strip'].comment_index('Hanging'))
        pl.reset(False)                              # RemInHostExtraCode, out of the Crib
        pl.push_group('HangingA')
        p['vars'].update(name='WantedA', physical=False)
        p.setdefault('sid', -1)                      # (give_sid's in a session)
        SP.load_physical(run.session, p)             # Sprite_Pict::InitToyExtraCode
        if not p['vars']['physical']:
            pl.push_group('HangingA')
        SP.load_pict_file(run.session, p)
        p['frame'] = pl.cur
        p['vars']['moved'] = True                    # SetDrawPoint's SetDrawRect: +0x3BD0
        self.picture_loaded(run, p)

    def picture_loaded(self, run, p):
        """LoadPicture's tail: FixRects(1), CreateScaled (the canvas: scene.picture_item)."""
        self.prop_fix_rects(run, p, True)

    def save_prop(self, ob, p):
        """Its own dtor 0x10002AF0, as the area is left (KillTempAlpo) and at shutdown alike: the picture's
        name saved, an empty one too [ORIG-BUG OB-212]; +0x366A (saveable) = 0 (0x10002BA9), so ~Sprite_Pict 0x0057C340
        neither saves nor deletes anything.  The next visit's poster has the picture again."""
        ob.reg.set(SP._key(SP.PICT_KEY, p), p['vars']['pict_name'])

    def update(self, run, p):
        """ToySprite::RunUpdate 0x00567DE0."""
        run.update_filmstrip_and_rect(p)

    def prop_fix_rects(self, run, p, flag):
        """FixRects 0x10002D50 (vslot 0x1B0): GetMoved (vslot 0x23C) or flag -> SetMoved(0)
        (vslot 0x240), the picture rect +0x3C70 = bounds(+0x1A + 1) moved by the draw rect's
        top-left - bounds(+0x1A)'s."""
        v = p['vars']
        if not (v.get('moved') or flag):
            return
        v['moved'] = False
        v['face'] = SP.picture_rect(p['strip'], p['player'].cur, p['rect'], 1)

    def click(self, run, p):
        """RunClicks 0x10002E30: the click test above (no AlpoSprite::RunClicks first) ->
        Sprite_Pict::RunClicksClicked (vslot 0x198) 0x0057C620: AlpoSprite::RunClicksClicked
        (empty), PetzApp::CommandList::Push({0xC, this}): the "choose a picture" dialog
        (sprite_pict.load_picture_dialog; PORT: without a session a `shellRequest` event)."""
        if not clicked(run, p['rect']):
            return
        if run.session is not None:
            run.session.push_request(0xC, p)
        else:
            run.event(p, 'shellRequest', 0xC)


PROPS = {'pump': Pump, 'pumpHandle': PumpHandle, 'trough': Trough, 'waterFlow': LocalProp,
         'door': Door, 'wantedPoster': WantedPoster}


TEMP = ['pumpHandle', 'trough', 'waterFlow']                # made by the pump's Init 0x10001E60
FLAGGED = ['wantedPoster']                                  # KillTempAlpo 0x10004044: vslot 0x6C, not the destructor
LATE = ['wantedPoster']                                     # made after the western toy (0x10003E07): freed after it, too
WESTERN = ['Longhorn Skull', 'Arrowhead', 'Fossil', 'Rattlesnake Tail']                       # 0x1000A144


def init(run):
    """A first visit on its own (no session)."""
    init_area(run)
    init_temp_alpo(run)


def init_area(run):
    """RealInitArea 0x10003760: the host link +0x918 emptied, +0x924 = 0 (no rand()).  +0x925 / +0x926
    (the ambient sounds' moods) are never initialised: PetzNew's 0 (calloc) at start-up, then what the last
    visit left; nothing saves them."""
    run.vars.update({'h918': None, 'h924': False, 'h925': False, 'h926': False})


def init_temp_alpo(run):
    """InitTempAlpo 0x10003A90, every visit: the pump group and door draw no rand(); then westernToy
    (0x10003D42) and, if made, its name and position (3 rand()), the poster, desertTortoise
    (0x10003EEF), tumbleweedz (0x10003F2A) and, if made, its position (2 rand()).
    The toys are made where the original makes them: the western toy DLLNew + InitToy(1, NULL)
    (0x10003D9E) before its x, y draws; the tortoise InitFillToyz at (600, 500) (0x10003F21);
    the tumbleweed InitFillToyz (0x10003F90) after its x, y draws.  R as Beach's toy_rect
    (0x10003AB6..0x10003B2F)."""
    if choice(run, 'westernToy', pc(run, 5)):
        name = choice(run, 'westernToyName', WESTERN[(run.rand() >> 2) % 4])                    # 0x10003D58
        keep_toy(run, 'h930', make_beach_toy(run, name or WESTERN[0]))
    if run.session is not None:
        run.make_temp(LATE)
        run._make_props(LATE)
    if choice(run, 'desertTortoise', pc(run, 10)):
        keep_toy(run, 'h938', run.make_toy('Desert Tortoise', (600, 500)))
    if choice(run, 'tumbleweedz', pc(run, 10)):
        R = toy_rect(run)
        x = R[0] + cmod(run.rand() >> 2, R[2] - R[0])
        y = R[1] + cmod(run.rand() >> 2, R[3] - R[1])
        run.vars['h93C'] = run.make_toy('Tumbleweedz', (x, y))


def kill_temp_alpo(run):
    """KillTempAlpo 0x10003FC0 after the pump group, the door and the poster: the western toy, when it is this
    area's child, SetShouldIBeDeleted(1); the tortoise's destructor, wherever it is, the carrying case
    included  [ORIG-BUG OB-250].  The tumbleweeds stay: one more may come at each visit."""
    v = run.vars
    t = v.get('h930')
    if t is not None and run.in_area(t):
        run.beh[t['id']].set_should_i_be_deleted(run, t)
        v['h930'] = None
    t = v.get('h938')
    if t is not None:
        run.delete_alpo(t)
        v['h938'] = None


def real_exit_area(run):
    """RealExitArea 0x10003040: DismissHost 0x100044F0 (vslot 0x138)."""
    HC.dismiss_host(run)


# CreateHostCharacter's entries (0x100040BB..0x100040E9): (breed, LNZ, BEvent, info key, flag)
FOLDER = '\\Art\\Sprites\\Area\\WildWest\\'
DOG = (0x3F3, 'ch-westhost.lnz', 'BEvent_Dog_Ch_westhost.txt', 'West DogHostInfo Key', 0)
CAT = (0x3F0, 'ac-westhost.lnz', 'BEvent_Cat_Ac_westhost.txt', 'West CatHostInfo Key', 1)


ODDS = [50, 20]  # of 100: the host passes through, with a gift (0x10004157, 0x1000416D; a test raises them)


def spawn_host(run):
    """SpawnHost 0x10004070 (vslot +0x134): once a host has appeared (h924), (rand()>>2) % 100 < 80
    skips the try; CreateHostCharacter (+0x130, tools/hostchar.py: its own draws) into the smart
    pointer +0x90C (h918); none -> return.  h924 = 1; (rand()>>2) % 100 >= 50 (0x1000414A) -> return.
    Else (rand()>>2) % 100 < 20 -> a gift GIFTS[(rand()>>2) & 1] (table 0x1000A154) made and given to
    the host (hostchar.give_gift); DeleteAllGoalsBeyondIndex(-1, 0) and AddGoal(HostPassThrough
    0x2B, 0x63, gift or g_EmptySprite, the cursor)."""
    v = run.vars
    if v['h924'] and r4(run) % 100 < 80:
        return
    b = HC.create_host_character(run, 'Wild_West', FOLDER, DOG, CAT)
    v['h918'] = b
    if b is None:
        return
    HC.dismiss_on_delete(run, b)
    v['h924'] = True
    if r4(run) % 100 >= ODDS[0]:
        return
    gift = None
    if r4(run) % 100 < ODDS[1]:
        gift = HC.give_gift(run, b, GIFTS[r4(run) & 1])
    HC.add_host_goal(b, gift, HC.CURSOR)


def pan(run):
    return run.rand2(-100, 100)


def ambient(run):
    """0x10003060 (every 14th tick; DownloadArea::PlaySoundIndexMaybe +0x12C).  Two 'moods'
    +0x925 / +0x926 that switch on rarely and off by chance, then single rare sounds.  For
    the panned sounds the index rand() is drawn before rand2(-100, 100)."""
    v = run.vars
    if v['h925']:
        if r4(run) % 100 < 30:
            i = r4(run) % 8
            run.sound(None, 245 + i, 0, 100, pan(run), 0)
        elif r4(run) % 100 < 30:
            i = r4(run) % 3
            run.sound(None, 253 + i, 0, 100, pan(run), 0)
        v['h925'] = r4(run) % 100 < 50
    else:
        v['h925'] = r4(run) % 100 < 2
    if v['h926']:
        if r4(run) % 100 < 30:
            i = r4(run) % 2
            run.sound(None, 240 + i, 0, 100, pan(run), 0)
        v['h926'] = r4(run) % 100 < 10
    else:
        v['h926'] = r4(run) % 100 < 1
    if r4(run) % 100 >= 20:
        return
    if r4(run) % 100 < 2:
        run.sound(None, 257 + r4(run) % 3, 0, 100, 0, 0)
        return
    if r4(run) % 100 < 1 and r4(run) % 100 < 10:
        run.sound(None, 256, 0, 100, pan(run), 0)
        return
    if r4(run) % 100 < 1 and r4(run) % 100 < 15:
        i = r4(run) % 3
        run.sound(None, 242 + i, 0, 100, pan(run), 0)
        return
    if r4(run) % 100 < 1 and r4(run) % 100 < 7:
        i = r4(run) % 2
        run.sound(None, 260 + i, 0, 100, pan(run), 0)
        return
    if r4(run) % 100 < 1 and r4(run) % 100 < 7:
        i = r4(run) % 3
        run.sound(None, 262 + i, 0, 100, pan(run), 0)


def update(run):
    """Area RunUpdate 0x100033E0: every 14th tick SpawnHost (no host, tick > 50), then the
    ambient sounds."""
    t = run.tick
    if t % 14 == 0:
        if not run.vars['h918'] and t > 50:
            spawn_host(run)
        ambient(run)


# Rects: handle [56,349,136,561] (overlaps the trough at y 551..560), door [541,64,636,225].
FIXTURES = [
    {'name': 'default', 'ticks': 2000},
    {'name': 'pumping, door', 'ticks': 600, 'seed': 2, 'tick0': 200,
     'clicks': {'205': [96, 455], '220': [96, 455], '226': [96, 455], '240': [96, 455],
                '255': [120, 555], '270': [96, 455], '285': [96, 455], '300': [588, 144],
                '305': [588, 144], '380': [588, 144], '450': [96, 455],
                '460': [880, 70]}},   # the wanted poster: ShellRequest 0xC
    {'name': 'full trough, toys', 'ticks': 800, 'seed': 3, 'flags': {'troughLevel': 3},
     'choices': {'westernToy': True, 'tumbleweedz': True},
     'clicks': {'10': [96, 455], '30': [96, 455], '50': [96, 455], '60': [600, 100]}},
    # a host (the Alley Cat, ac-westhost) with HostPassThrough, no gift: to the open area, then
    # straight off the edge (step 0 -> 3); freed at tick 154
    {'name': 'host visits and leaves', 'ticks': 110, 'seed': 38, 'tick0': 60},
]
