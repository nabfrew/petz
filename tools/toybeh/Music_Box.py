"""Music Box (Toyz/Music Box.toy, Sprite_MBox_H1, base MBox_H1; a shelf toy of every case):
mirror faithful/toybeh/Music_Box.js.

The DLL's own class (GetSprite 0x10004050 case 1: PetzNew(0x3CEC), ctor 0x10001120; main vtable
0x100065A8, Host vtable 0x10006574).  Its fields (the Host sub-object is at +0x3430, so the Host
slots' +0x848.. are +0x3C78..):
  +0x3C70 / +0x3C74  the Plan / State ids SBehaviorRegistry gave the DLL's MusicBox plan and state
  +0x3C78 'want'     toggle the lid (a click on the lid strip, a pet's SetUsed)
  +0x3C79 'open'     the lid is open
  +0x3C7A 'playing'  a song plays (GetLove's first half; RunUpdate keeps it going)
  +0x3C7B 'love'     the song's file name starts with "LOVE" (vslot 0x2F4 0x10002350)
  +0x3C7C 'snd'      the song's sound is started (XSoundStopMine clears it)
  +0x3C80 'lid'      the lid strip (the click rect that toggles the lid)
  +0x3C90 'push'     the PushA button's rect (FixRects), +0x3CA0 'push_on' / +0x3CA8 'push_f'
                     the button's press animation (drawn over the box by Draw), +0x3CA4 'push_i'
                     = GetCommentIndex("PushA"), +0x3CAC 'push_n' = its frame count
  +0x3CB0 'song'     the current song, +0x3CB4 'timer' the play countdown, +0x3CB8 the song count,
                     +0x3CBC the song names (256 bytes each, `songs`)
  +0x3CC8 'dl_time'  per pet slot (0..3), timeGetTime()/17 of its last script download
  +0x3CD8 / +0x3CDC  'dl_pet' / 'dl_idx' the last pet given the scripts

  ctor 0x10001120: ToySprite::ToySprite; +0x365C/D/E, +0x3660, +0x366A (saveable) = 1, +0x366C = 5;
    the fields above 0.
  InitToyExtraCode 0x10001420 (vslot 0x2E8, `first`): when first, the adj values (2 = 0x11,
    6 = 0, 7 = 0xD, then 7 rand(): 8 = r%11+50, 9 = r%11+50, 10 = r%5+32, 0x13 = r%11+20,
    0x1A = r%11+20, 0x1B = r%11+75; r = rand()>>2); then always: push_i / push_n; FindFiles
    "<install>\\Resource\\Songz\\*.wav" (the names kept in order); with any, song = (rand()>>2) %
    count (ONE more rand()); XSoundInit("\\Art\\Sprites\\Toyz\\MBox_H1\\Sounds_MBox_H1.txt"),
    dl_time zeroed (0x10004420), dl_pet / dl_idx = 0; then Plan(0x71, "MusicBox_plan", 'DEF ')
    (vtable 0x100068E0) -> RegisterPlan 0x004A88C0 -> +0x3C70; State(0x61FD, 'DEF ') (vtable
    0x100068D0, RTTI "StateMusicMetascript") -> RegisterState 0x004A8990 -> +0x3C74;
    Goal(0x4E95, "MusicBox_behavior", 1, 'DEF ') with byte +0x18 = 1 (bytes +0x14..+0x1B = 0, 0,
    1, 0, 1, 0, 0, 0; vtable 0x100068B4) -> RegisterGoal 0x004A87F0 (the index not kept).  So 8
    rand() at creation.
  Host RunClicks 0x10001A20: not grabbed (vslot 0x220), s_UserGrab and s_UserStop empty, its host
    an Area (__RTDynamicCast(+0x3B68, Host, Area)), a fresh left press (g_ShlGlobals+0x2DA set,
    +0x2DB clear): the cursor (+0x2F8) in `lid` -> want = 1, g_ShlGlobals+0x49C = 10; the cursor
    in `push` with the lid open -> s_UserStop = this, playing = count != 0, snd = playing and
    sound on (g_ShlGlobals+0x380), push_on = 1, push_f = 0, XSoundStopMine; playing and snd ->
    song = (song + 1) % count, the song played (XSoundPlay(path, {100, 0, 0, loop}) 0x00467AF0),
    vslot 0x2F4(path), PushEventToAllPetz(0x11, this, g_EmptySprite, 0); then timer = (rand()>>2)
    % 0xE1 + 0x2A3, XSoundPlay((rand()>>2) & 1 C-style (the lid sounds LID1 / LID2), {100, 0, 0,
    0}) 0x00467510, +0x49C = 10, PushEventToAllPetz(0xD, this, ..).  Then AlpoSprite::RunClicks.
  Host RunUpdate 0x10001D00: AlpoSprite::RunUpdate; snd and sound off -> snd = 0, StopMine; not snd,
    playing and sound on -> snd = 1, the song played again, vslot 0x2F4, event 0x11.  want: unless
    the strip's stack is busy with anything but SpinA: want = 0; open -> close (open = playing =
    snd = 0, StopMine); else open = 1, playing = count != 0, snd = playing and sound on, both ->
    the song, 0x2F4, event 0x11; timer = (rand()>>2) % 0xE1 + 0x2A3.  Spinning -> Reset(true);
    PushGroup(open ? OpenA : ShutA); the lid sound ((rand()>>2) & 1).  Then playing: timer > 0 ->
    timer -= 1, timer % 0x2A == 0 -> event 0xD; an empty stack -> PushGroup("SpinA"); timer 0 ->
    Reset(true), playing = snd = 0, StopMine.  Then UpdateFilmstripAndRect (vslot 0x1FC) and,
    push_on or push_f, SetDirty(push, true) (vslot 0x48).
  RunClicksGrabbed 0x100020D0: ToySprite's with GrabbedB (open) / GrabbedA.
  RunClicksDropped 0x100020F0: ToySprite's with DroppedB / RestingB (open) or DroppedA / RestingA;
    then SetDrawPoint(GetDrawPoint + (0, 5)).
  FixRects 0x10002150: GetMoved or the flag -> SetMoved(0), push = bounds(push_i + push_f) moved
    by the draw rect's top-left - bounds(+0x1A)'s; then an Area host: the grab rect +0x3BB4 = the
    draw rect with its top + (open ? 40 : 30), lid = the draw rect with its bottom = top + (open ?
    40 : 30); else both emptied.
  FixSound 0x100012A0 (vslot 0x1B4): snd -> snd = 0, XSoundStopMine.
  GetLove 0x100012D0 (vslot 0x26C): playing and love.
  0x100012C0 (vslot 0x2F0): playing.
  SetUsed 0x10002320 (vslot 0x278): want = 1; with songs, song = (rand()>>2) % count (ONE rand()).
  vslot 0x2F4 0x10002350(path): love = the file name (after the last '\\') starts with "LOVE"
    (any case).
  AddInHostExtraCode 0x100023D0: ToySprite's; then the host an AlpoSprite (the case, a closet, a
    pet, a toy): snd -> StopMine; the host's EOpen 3 (a pet holding it) -> Reset(true), PushGroup
    ("ShutA"); want = open = playing = snd = 0.
  Draw 0x10002460: AlpoSprite::Draw; then push_on or push_f -> DrawFilmstripImage(push_i + push_f,
    port, push, clip = push, 0xFD, 0), push_on = 0, push_f = (push_f + 1) % push_n.
  PatchDownloadedScripts 0x100024E0 (vslot 0x1F0)(pet, name, loadFrames): the pet's index among
    the current area's sprites (GetHostList wrapper 0x10004520, PetzMatch, flags 0: the last
    match's index; not 0..3 -> 0); +0x338C <= 0, no remove request (pet vslot 0x134), +0x3E10
    clear, the GoalManager's +0x20 set and dl_time[i] + 0xB4 < timeGetTime()/17 (unsigned) ->
    dl_time[i] = timeGetTime()/17 (a second call), ScriptSprite::LoadDownloadedScripts(pet, name,
    loadFrames, the DLL's library list +4) 0x00457EA0 (tools/scriptvm.py); loaded -> dl_pet =
    pet, dl_idx = i, true; else false.

The pets' side (the goal, plan and state the DLL registers; see each function):
  the goal MusicBox_behavior: Filter 0x10002700, Execute 0x10002B20 (its vslots 0x10
    0x10002C60 and 0x14 0x10002D30); the plan MusicBox_plan: Execute 0x100035E0 (vslots 0xC
    0x10003AE0, 0x10 0x10003BE0, 0x14 0x10003CE0); the state StateMusicMetascript: Execute
    0x10003E20.  A pet that hears the box (events 0x11 / 0xD, context 0) may take the goal; its
    Execute gives it the downloaded scripts (the cat's _CAT_MBOX_H1.scp: 13 actions 100000..,
    the dances, and replacements of 776 / 825; the dog's _DOG_MBOX_H1.scp with frames) and the
    plan walks it to the box and dances (a cat / dog action 100003..100015 by its biorhythm 0
    and traits).  UpdateGoals asks for the scripts' removal once another goal is active (+0x3CE8);
    actionDone unloads them after two safe actions (tools/scriptvm.py).
  The dog never dances: its loadFrames is true and _DOG_MBOX_H1.bhd is a version 14 file
    (_LoadBallzHeader 0x00427070 wants 15: "###ERROR!  File %s is corrupt." and XApex error 9;
    LoadAdditionalFrames' catch logs "#### WARNING: LoadAdditionalFrames failed:" and rethrows;
    LoadDownloadedScripts' catch unloads and returns false), so its Execute ends the goal at
    status 5 (after the dl_time stamp).  [ORIG-BUG OB-69]
"""
import os

from petbrain import _delete_dig_sprite          # (first: petbrain loads goalfilters / goalexec)
import goalmanager as GM
import goalexec as GE
import scp as scpmod
import spritesearch as SS
from ballz import find_resource
from goalfilters import _adj04_or_05, is_empty, DataValue, EMPTY
from petinit import time_get_time
from toybeh._grab import (GrabToy, toy_run_clicks_grabbed, toy_run_clicks_dropped, get_grabbing, user_grab,
                          user_stopped, set_user_stop, press_frame, cursor_in)
from toybeh.White_Pillow import init_adj
from scenebeh._engine import get_draw_point, set_draw_point
from xstage import set_dirty_rect

ADJ = [(2, 0x11), (6, 0), (7, 0xD), (8, 50, 11), (9, 50, 11), (10, 32, 5), (0x13, 20, 11), (0x1A, 20, 11),
       (0x1B, 75, 11)]
SONGZ_DIR = 'Songz'
# PORT: the FindFiles order (FindFirstFileA / FindNextFileA) is taken as sorted by name; the list
# is the Catz 4 / Dogz 4 Resource\Songz folder (the same 17 files on both CDs).
SONGZ = ['Blinky.wav', 'Calypso.wav', 'Circus.wav', 'Country.wav', 'Dance.wav', 'Happy.wav', 'Leopardy.wav',
         'LoveAccordian.wav', 'LovePiano.wav', 'LoveStrings.wav', 'Lullaby.wav', 'Patio.wav', 'Plinky.wav',
         'Pop.wav', 'Rap.wav', 'Rock.wav', 'Spy.wav']
FIXTURES = []

OWN_DIRS = ('Toyz/Music_Box',)            # the DLL's library list (+4): its own resources
DL_CAT = '\\ptzfiles\\cat\\_cat_mbox_h1\\_cat_mbox_h1.scp'
DL_DOG = '\\ptzfiles\\dog\\_dog_mbox_h1\\_dog_mbox_h1.scp'
GOAL_BYTES = (0, 0, 1, 0, 1, 0, 0, 0)     # +0x14..+0x1B (Goal::Goal(.., 1, ..) then +0x18 = 1)
CAT_UA = {'ua9': 100006, 'c1': 100003, 'c2': 100009, 'e': 100008, 'low': 100012}
DOG_UA = {'ua9': 100009, 'c1': 100006, 'c2': 100012, 'e': 100011, 'low': 100015}
_SCP = {}


def load_dl_scp(name):
    """The .scp resource of `name` in the DLL's library list (None: not found), parsed once."""
    if name not in _SCP:
        path = find_resource('SCP', name, OWN_DIRS)
        _SCP[name] = None if path is None else scpmod.ScpFile(open(path, 'rb').read(), os.path.basename(path))
    return _SCP[name]


def _toy_beh(b, sp):
    run = b.pet.run
    return run.beh.get(sp.get('id')) if isinstance(sp, dict) else None


def _trait(b, i):
    return b.get_trait_value2(b.sprite, i)                  # vslot 0x418


def _r100(b):
    return (b.rng.rand() >> 2) % 100


# -- the goal MusicBox_behavior ----------------------------------------------------------------
def goal_filter(b, context, event, sp1, sp2):
    """Goal Filter 0x10002700: the goal's own bytes +0x19 / +0x1A / +0x1B gate (all 0: no pet
    carrying a dependent, newborn or infant); context 0; g_ShlGlobals+0x30; AmIOKToDoStuff (vslot
    0x7D8, draws); not a newborn; sp1 not adj-0 type 4/5, not NULL / g_EmptySprite, not in a strong
    container (0x360), adj 2 == 0x11 (a music box), IFeelOKAbout (0x7E0) and not
    IFeelFinickyAbout (0x7E4) (draws); att = MatchAttitude(DataValue(100, 100), sp1); sp2 neither
    empty nor the cursor -> 0, empty -> g_EmptySprite; prio 0x62 for events 0x14 / 5 / 6 / 0x15 /
    4 / 0xD, else 0x19; sp2 not the cursor or event 0x13: the goal in the history less than 30 s
    ago (ftol(difftime)) -> 95 % (one draw) 0.  -> att / 3 + 1000."""
    if b.f4904 != -1 and not GOAL_BYTES[5]:
        return None
    if b.get_is_newborn() and not GOAL_BYTES[6]:
        return None
    if b.get_is_infant() and not GOAL_BYTES[7]:
        return None
    if context != 0 or b.shl_30() == 0:
        return None
    if not b.am_i_ok_to_do_stuff():
        return None
    if b.get_is_newborn():
        return None
    if _adj04_or_05(b, sp1):
        return None
    if sp1 is None or sp1 is EMPTY:
        return None
    if b.is_sprite_in_strong_container1(sp1):
        return None
    if b.get_adj_value_of(sp1, 2) != 0x11:
        return None
    if not b.i_feel_ok_about(sp1):
        return None
    if b.i_feel_finicky_about(sp1):
        return None
    att = 0 if sp1 is EMPTY else b.match_attitude_sprite(DataValue(100, 100), sp1)
    if not is_empty(sp2):
        if sp2 is not b.cursor_sprite:
            return None
    else:
        sp2 = EMPTY
    prio = 0x62 if event in (0x14, 5, 6, 0x15, 4, 0xD) else 0x19
    if sp2 is not b.cursor_sprite or event == 0x13:
        t = b.gm.get_goal_from_history(_goal_index(b))
        if t is not None and int(float(b.gm.clock() - t)) < 30:
            if _r100(b) < 0x5F:
                return None
    return GM.c_div(att, 3) + 1000, prio, sp1, sp2, -1, -1, -1


GOAL_KEY = ('DEF ', 0x4E95)


def _goal_index(b):
    """The goal's +0x20: its registry index (RegisterGoal's (fourcc, class) entry in the run)."""
    for i, e in enumerate(GM.reg_list(b.pet.run, 'dll_goals')):
        if e[0] == GOAL_KEY:
            return GM.N_EXE_GOALS + i
    return -1


def goal_execute(b, g):
    """Goal Execute 0x10002B20.  Status 3..4 -> 5; 1, 2, > 4 -> nothing.  Status 0: r = rand %
    100 < 30, slot 0x10(pet) and priority 0x62 -> +0x138 = 1, slot 0x14(pet, sp1, 0x62), status 5;
    else +0x338C > 0 -> 5; else sp1->PatchDownloadedScripts(pet, the cat / dog .scp (adj 1),
    adj 1 == 1) (vslot 0x1F0) false -> 5; else +0x3CE8 = the active goal's id (GM vslot 0xC), +0x138
    = 1, sp1's adj 2 != 0x11 -> 5, else the plan = sp1's +0x3C70."""
    st = g.status
    if st != 0:
        if 2 < st <= 4:
            g.status = 5
        return
    if _r100(b) < 0x1E and goal_slot10(b) and g.priority == 0x62:
        g.f138 = 1
        goal_slot14(b, g.sp1, 0x62)
        g.status = 5
        return
    if b.f338C > 0:
        g.status = 5
        return
    dog = b.get_adj_value(1) == 1
    name = DL_DOG if dog else DL_CAT
    beh = _toy_beh(b, g.sp1)
    patch = getattr(beh, 'patch_downloaded_scripts', None)
    # PORT: a toy without the vslot (ToySprite's own) answers false
    if patch is None or not patch(b.pet.run, g.sp1, b, name, b.get_adj_value(1) == 1):
        g.status = 5
        return
    b.f3CE8 = b.gm.active_goal_token().goal
    g.f138 = 1
    if b.get_adj_value_of(g.sp1, 2) != 0x11:
        g.status = 5
        return
    g.pt.plan = g.sp1['vars']['s3C70']


def goal_slot10(b):
    """Goal vslot 0x10 0x10002C60(pet): p = 10; traits 0 > 75, 1 < 25, 2 > 75 -> 100; trait 3 < 50
    -> 75; traits 0 < 25, 1 > 75, 2 < 25 -> 2; asleep (AreWeAsleep, vslot 0x314) -> rand % 100 < p
    (one draw), else true."""
    p = 10
    if _trait(b, 0) > 0x4B and _trait(b, 1) < 0x19 and _trait(b, 2) > 0x4B:
        p = 100
    if _trait(b, 3) < 0x32:
        p = 0x4B
    if _trait(b, 0) < 0x19 and _trait(b, 1) > 0x4B and _trait(b, 2) < 0x19:
        p = 2
    if GM.are_we_asleep(b):
        return _r100(b) < p
    return True


def goal_slot14(b, sp, prio):
    """Goal vslot 0x14 0x10002D30(pet, sp, prio): a = trait 2 >= 50 and rand % 100 < 90; run =
    trait 3 < 50 and rand < 90; snub = trait 9 > 50 and rand < 90 (each draw only when its trait
    passes).  Then AddGoal (GM vslot 0x10) GoalToken(id, prio, sp, g_EmptySprite, ..): run ->
    0x52 RunAwayFromSprite (0, -1, -1); a -> rand < (dog 30, cat 10) -> 0x19 Emotional (0x1F1, 1,
    -1), else a cat: snub -> 0x5C SnubSprite, else 0x61 StalkAttackSprite; a dog: rand < 20 -> 9
    BurySprite, else 0xE ChaseSprite (-1, -1, -1); neither -> 0x47 PlayWithSprite (-1, -1, -1)."""
    f13 = _trait(b, 2) >= 0x32 and _r100(b) < 0x5A
    run = _trait(b, 3) < 0x32 and _r100(b) < 0x5A
    snub = _trait(b, 9) > 0x32 and _r100(b) < 0x5A

    def add(gid, a=-1, b2=-1, c=-1):
        b.gm.add_goal(GM.GoalToken(gid, prio, sp, EMPTY, a, b2, c))

    if run:
        add(0x52, 0, -1, -1)
    elif f13:
        dog = b.get_adj_value(1) == 1
        if _r100(b) < (0x1E if dog else 0xA):
            add(0x19, 0x1F1, 1, -1)
        elif b.get_adj_value(1) == 0:
            add(0x5C if snub else 0x61)
        elif _r100(b) < 0x14:
            add(9)
        else:
            add(0xE)
    else:
        add(0x47)


# -- the plan MusicBox_plan --------------------------------------------------------------------
def plan_execute(b, pt):
    """Plan Execute 0x100035E0.  Status 0 -> status 1, +0x6C = 0, SetupGoToStep(8).
     2.0 (8): ResetLocomoteVariables0; +0x3D60 = +0x3E08 * 2, +0x3D64 = -0x40, +0x3D68 = 0x40,
         +0x3D75 = 0, +0x3D81 = 1, +0x3D78 = +0x6C; LocomoteToSprite1(sp1).
     3.0 (0xC): the dance by biorhythm 0 (bio) and traits (the draws as listed): hi = trait 2 >= 50
         and r < 90; bio >= 0x5F and r < 50 -> SetPetBiorhythm3(0, 0x59) (bio kept); LOW when bio <
         0x1E, or bio < 0x32 and trait 0 < 0x19 and r < 20, or emotion 4 > 50, or emotion 6 > 50,
         or r < 5; else hi and (bio < 0x5F or r < 50) and r < 0x55 -> UA9; else r < 2 -> UA9;
         else bio > 0x3C, or bio > 0x1E and trait 0 > 0x4B, or r < 5 -> E; else r < 0x3C -> C1,
         else C2.  LOW: then bio >= 0x1E and r < 0x19 -> SetPetBiorhythm3(0, 0x1D).  +0x50 = the
         cat's / dog's action (CAT_UA / DOG_UA); then (a dog: vslot 0x10, a cat: 0xC)(pet, sp1,
         +0x50, 0, sp1, sp2).
     3.1 (0xD): sp1 a music box (adj 2 0x11) no longer playing (vslot 0x2F0) -> ResetStack(0, 5)
         (vslot 0x84), SetupGoToStep(0x10); else the pet's draw rect (vslot 0x28) clipped to the
         play pen (g_ShlGlobals+0x2AC) narrower or lower than 30 -> +0x6C = 1, SetupGoToStep(8).
     4.0 (0x10): vslot 0x14(pet, sp1, 1, 0, sp1, sp2, 1), LookAtSprite1(sp1) (vslot 0x6AC).
     5.0 (0x14): reward + success.
    Tail: phase 2 -> status 5 + UpdatePlan; phase 3 -> PlanFailure."""
    before = pt.plan
    if pt.status == 0:
        pt.status = 1
        pt.f6C = 0
        b.gm.setup_go_to_step(pt, 8)
        return
    s = pt.step
    sp1 = pt.sp1
    if s == 8:
        b.reset_locomote_variables0()
        b.f3D60 = b.f3E08 * 2
        b.f3D64 = -0x40
        b.f3D68 = 0x40
        b.f3D75 = 0
        b.f3D81 = 1
        b.f3D78 = pt.f6C
        b.locomote_to_sprite1(pt.p1)
    elif s == 0xC:
        hi = _trait(b, 2) >= 0x32 and _r100(b) < 0x5A
        bio = b.get_pet_biorhythm2(0)
        t0 = _trait(b, 0)
        if bio >= 0x5F and _r100(b) < 0x32:
            b.set_pet_biorhythm3(0, 0x59)
        low = (bio < 0x1E or (bio < 0x32 and t0 < 0x19 and _r100(b) < 0x14)
               or b.get_overall_emotion_value(4) > 0x32 or b.get_overall_emotion_value(6) > 0x32
               or _r100(b) < 5)
        if low:
            pt.f50 = (DOG_UA if b.get_adj_value(1) == 1 else CAT_UA)['low']
            if bio >= 0x1E and _r100(b) < 0x19:
                b.set_pet_biorhythm3(0, 0x1D)
        else:
            pick = None
            if hi and (bio < 0x5F or _r100(b) < 0x32) and _r100(b) < 0x55:
                pick = 'ua9'
            elif _r100(b) < 2:
                pick = 'ua9'
            elif bio > 0x3C or (bio > 0x1E and t0 > 0x4B) or _r100(b) < 5:
                pick = 'e'
            elif _r100(b) < 0x3C:
                pick = 'c1'
            else:
                pick = 'c2'
            pt.f50 = (DOG_UA if b.get_adj_value(1) == 1 else CAT_UA)[pick]
        if b.get_adj_value(1) == 1:
            plan_slot10(b, sp1, pt.f50, 0, sp1, pt.sp2)
        else:
            plan_slotC(b, sp1, pt.f50, 0, sp1, pt.sp2)
    elif s == 0xD:
        beh = _toy_beh(b, sp1)
        if b.get_adj_value_of(sp1, 2) == 0x11 and not (beh is not None and beh.get_playing(b.pet.run, sp1)):
            b.reset_stack(0, 5)
            b.gm.setup_go_to_step(pt, 0x10)
            return
        a = b.pet.run.playpen
        r = b.get_draw_rect()
        if a[0] < r[2] and a[1] < r[3] and a[2] > r[0] and a[3] > r[1]:
            w = min(a[2], r[2]) - max(a[0], r[0])
            h = min(a[3], r[3]) - max(a[1], r[1])
        else:
            w = h = 0
        if w < 0x1E or h < 0x1E:
            pt.f6C = 1
            b.gm.setup_go_to_step(pt, 8)
            return
    elif s == 0x10:
        plan_slot14(b, sp1, 1, 0, sp1, pt.sp2, 1)
        b.look_at_sprite1(sp1)
    elif s == 0x14:
        GE._reward_and_succeed(b)
        return
    GE._plan_tail(b, pt, before)


def _state_of(toy):
    """`toy ? toy->+0x3C74 : 1` (the StateMusicMetascript id, else StateMetascript)."""
    return toy['vars']['s3C74'] if isinstance(toy, dict) else 1


def plan_slotC(b, toy, ua, a2c, sp1, sp2):
    """Plan vslot 0xC 0x10003AE0 (a cat): +0x4B98 = a2c, ResetStack(0, 5), +0x4B34 = 0, +0x4B20 =
    sp1, +0x4B30 = sp2, PushCatAction(ua) (vslot 0x8BC), NewState(the box's state)."""
    b.f4B98 = a2c
    b.reset_stack(0, 5)
    b.f4B34 = 0
    b.f4B20 = sp1
    b.f4B30 = sp2
    b.push_cat_action(ua)
    b.new_state(_state_of(toy))


def plan_slot10(b, toy, ua, a2c, sp1, sp2):
    """Plan vslot 0x10 0x10003BE0 (a dog): as vslot 0xC with PushDogAction (vslot 0x8C0)."""
    b.f4B98 = a2c
    b.reset_stack(0, 5)
    b.f4B34 = 0
    b.f4B20 = sp1
    b.f4B30 = sp2
    b.push_dog_action(ua)
    b.new_state(_state_of(toy))


def plan_slot14(b, toy, ua, a2c, sp1, sp2, reset):
    """Plan vslot 0x14 0x10003CE0: +0x4B34 = ua, +0x4B20 / +0x4B30 = sp1 / sp2, +0x4B98 = a2c;
    reset -> ResetStack(0, 5); NewState(the box's state) (its enter pushes UAction +0x4B34)."""
    b.f4B34 = ua
    b.f4B20 = sp1
    b.f4B30 = sp2
    b.f4B98 = a2c
    if reset:
        b.reset_stack(0, 5)
    b.new_state(_state_of(toy))


# -- the state StateMusicMetascript ------------------------------------------------------------
def state_execute(b, enter, exit_):
    """StateMusicMetascript Execute 0x10003E20 (StateMetascript 0x004A0490 cut down): enter:
    +0x4B7C = 0, +0x3EA4 = +0x4B98, +0x4B99 = 0, +0x4B34 -> PushUAction.  Exit: +0x4AD0 vslot
    0x6C(1) and cleared, StopAnySocialDiversion, the fudger +0x1E0 SetDriftTarget(0).  Else
    IfOffscreenThenAnimateOnscreen, PopScript (popped -> return); cue 5 -> the look at +0x4B30;
    cue 4 and +0x330C != +0x4B20 -> the look at +0x4B20; cue 6 with +0x4B9A: +0x4B20 SetSpeed
    (rand2(5, 0x14)) (vslot 0x284), SetAngle(NormalizeAngle(GetSpriteRotation1(pet) - 0x80))
    (vslot 0x28C), SetUsed(pet) (vslot 0x278); the script's bit 0 -> SetPlanStepStatus(3)."""
    import hold
    import locomote as LM
    if enter:
        b.f4B7C = 0
        b.f3EA4 = b.f4B98
        b.f4B99 = 0
        if b.f4B34 != 0:
            b.push_uaction(b.f4B34)
    if exit_:
        if b.f4AD0 is not None:
            _delete_dig_sprite(b)
            b.f4AD0 = None
        b.stop_any_social_diversion()
        b.ev('fudger.setDriftTarget', 0x1E0, 0)
        return
    b.if_offscreen_then_animate_onscreen()
    popped, r = b.pop_script()
    if popped:
        return
    if b.cued(5):
        b.look_at(b.f4B30)
    if b.cued(4) and b.vm_sprite_330C() != b.f4B20:
        b.look_at(b.f4B20)
    if b.cued(6) and b.f4B9A:
        t = b.f4B20
        v = GM.rand2(b, 5, 0x14)
        a = LM.norm_angle(b.get_sprite_rotation1(b.sprite) - 0x80)
        if isinstance(t, dict) and SS.is_toy(t):
            hold.set_speed(t, float(v))
            hold.set_angle(t, a)
        else:
            b.ev('sprite.setSpeed', t, v)
            b.ev('sprite.setAngle', t, a)
        b.set_used(t)
    if r & 1:
        b.set_plan_step_status(3)


def offset(b, dx, dy):
    return [b[0] + dx, b[1] + dy, b[2] + dx, b[3] + dy]


def sound_on(run):
    """g_ShlGlobals+0x380 (Play Sound Effects, default 1)."""
    shl = getattr(run, 'shl', None)
    return bool(getattr(shl, 'f380', 1)) if shl is not None else True


def set_cursor_49c(run):
    """g_ShlGlobals+0x49C = 10 (the cursor look after a press; PetCursor reads it)."""
    shl = getattr(run, 'shl', None)
    if shl is not None:
        shl.f49C = 10


def host_is_area(run, t):
    """__RTDynamicCast(+0x3B68, Host, Area): the current area or the Crib (an Area too)."""
    return run.in_area(t) or any(q is t for q in run.crib)


class T(GrabToy):
    GRAB_CURS = 5           # +0x366C: the DLL ctor 0x10001214

    def __init__(self, run, t):
        super().__init__(run, t)
        t['vars'].update({'f365C': True, 'f365D': True, 'f365E': True, 'f3660': True, 'saveable': True,
                          's366C': 5, 'want': False, 'open': False, 'playing': False, 'love': False,
                          'snd': False, 'lid': [0, 0, 0, 0], 'push': [0, 0, 0, 0], 'push_on': False,
                          'push_i': 0, 'push_f': 0, 'push_n': 0, 'song': 0, 'timer': 0, 'songs': [],
                          'dl_time': [0, 0, 0, 0], 'dl_pet': None, 'dl_idx': 0, 'push_draw': None})

    # -- init ---------------------------------------------------------------------------------
    def init_extra(self, run, t, first):
        """InitToyExtraCode 0x10001420 (see the module docstring): 7 + 1 rand()."""
        if first:
            init_adj(self, run, t, ADJ)
        v, st = t['vars'], t['strip']
        v['push_i'] = st.comment_index('PushA')
        v['push_n'] = st.comment_count(v['push_i'])
        v['songs'] = list(SONGZ)
        if v['songs']:
            v['song'] = (run.rand() >> 2) % len(v['songs'])
        v['dl_time'] = [0, 0, 0, 0]
        v['dl_pet'], v['dl_idx'] = None, 0
        v['s3C70'] = GM.register_plan(run, 'DEF ', 'MusicBox_plan', plan_execute)
        v['s3C74'] = GM.register_state(run, 0x61FD, 'DEF ', 'StateMusicMetascript', state_execute)
        GM.register_goal(run, GOAL_KEY[0], GOAL_KEY[1], 'MusicBox_behavior', GOAL_BYTES, goal_execute,
                         goal_filter)                    # (the index is not kept)

    # -- the pets' downloaded scripts ---------------------------------------------------------------
    def patch_downloaded_scripts(self, run, t, b, name, load_frames):
        """PatchDownloadedScripts 0x100024E0 (vslot 0x1F0; see the module docstring).  `b`: the
        pet's brain.  The dog's frames: XBallzDataBase::LoadDownloadedFrames 0x00428B40 (its
        BHD is version 14: thrown, [ORIG-BUG OB-69])."""
        v = t['vars']
        lst = []
        SS.get_host_list(SS.area_host(run), lst, SS.PetzMatch(SS.M_ALL), 0, run)
        i = 0
        for k, q in enumerate(lst):
            if q is b.sprite:
                i = k
        if not 0 <= i < 4:
            i = 0
        if b.f338C > 0 or GM.get_has_remove_download_action_request(b) or b.f3E10 or not b.gm.processing:
            return False
        now = (time_get_time(run) // 17) & 0xFFFFFFFF
        if not ((v['dl_time'][i] + 0xB4) & 0xFFFFFFFF) < now:
            return False
        v['dl_time'][i] = time_get_time(run) // 17
        vm = b.vm
        frames = None
        if load_frames:
            def frames():
                log = []
                try:
                    vm.fd.xb.load_downloaded_frames(name, OWN_DIRS, log)
                finally:
                    for m in log:
                        vm.ev('log', m)
        if not vm.load_downloaded_scripts(load_dl_scp(name), frames):
            return False
        v['dl_pet'] = b.sprite.get('id') if isinstance(b.sprite, dict) else None   # PORT: the pet's id
        v['dl_idx'] = i
        return True

    # -- the song -------------------------------------------------------------------------------
    def song_path(self, t):
        v = t['vars']
        return '%s/%s' % (SONGZ_DIR, v['songs'][v['song']])

    def play_song(self, run, t):
        """XSoundPlay(+0x3CBC + song * 256, {100, 0, 0, loop}) 0x00467AF0, vslot 0x2F4(name),
        PushEventToAllPetz(0x11, this, g_EmptySprite, 0)."""
        path = self.song_path(t)
        run.event(t, 'sound_file', path, 1, 100, 0, 0)
        self.set_song_name(t, path)
        run.event(t, 'petEvent', 0x11)

    def stop_mine(self, run, t):
        """XSound::XSoundStopMine 0x00467D60: every sound of this sprite's."""
        run.event(t, 'sound_stop_mine')

    def lid_sound(self, run, t):
        """XSoundPlay((rand()>>2) & 1 as C's % 2, {100, 0, 0, 0}) 0x00467510: LID1 / LID2."""
        r = run.rand() >> 2
        run.sound(t, r & 1, 0, 100, 0, 0)

    def free_own(self, run, t):
        """The dtor 0x10001320: +0x3C7C (playing) -> XSoundStopMine."""
        if t['vars']['playing']:
            self.stop_mine(run, t)

    def freed(self, ob, run, t):
        self.free_own(run, t)

    destroy = freed

    def new_timer(self, run, t):
        t['vars']['timer'] = (run.rand() >> 2) % 0xE1 + 0x2A3

    def set_song_name(self, t, path):
        """vslot 0x2F4 0x10002350: love = the base name starts with "LOVE" (any case)."""
        base = path.replace('/', '\\').rsplit('\\', 1)[-1]
        t['vars']['love'] = base[:4].upper() == 'LOVE'

    def get_love(self, run, t):
        """GetLove (vslot 0x26C) 0x100012D0."""
        v = t['vars']
        return bool(v['playing'] and v['love'])

    def get_playing(self, run, t):
        """vslot 0x2F0 0x100012C0."""
        return bool(t['vars']['playing'])

    def set_used(self, run, t, who=None):
        """SetUsed (vslot 0x278) 0x10002320: ONE rand() with songs."""
        v = t['vars']
        v['want'] = True
        if v['songs']:
            v['song'] = (run.rand() >> 2) % len(v['songs'])

    def fix_sound(self, run, t):
        """FixSound (vslot 0x1B4) 0x100012A0."""
        v = t['vars']
        if v['snd']:
            v['snd'] = False
            self.stop_mine(run, t)

    # -- clicks ---------------------------------------------------------------------------------
    def click(self, run, t):
        """Host RunClicks 0x10001A20, then AlpoSprite::RunClicks."""
        v = t['vars']
        if (get_grabbing(t) is None and user_grab(run) is None and not user_stopped(run)
                and host_is_area(run, t) and press_frame(run)):
            if cursor_in(run, v['lid']):
                v['want'] = True
                set_cursor_49c(run)
            if cursor_in(run, v['push']) and v['open']:
                set_user_stop(run, t)
                n = len(v['songs'])
                v['playing'] = n != 0
                v['snd'] = bool(n) and sound_on(run)
                v['push_on'] = True
                v['push_f'] = 0
                self.stop_mine(run, t)
                if v['playing'] and v['snd']:
                    v['song'] = (v['song'] + 1) % n
                    self.play_song(run, t)
                self.new_timer(run, t)
                self.lid_sound(run, t)
                set_cursor_49c(run)
                run.event(t, 'petEvent', 0xD)
        super().click(run, t)

    def run_clicks_grabbed(self, run, t, group):
        """RunClicksGrabbed 0x100020D0."""
        toy_run_clicks_grabbed(run, self, t, 'GrabbedB' if t['vars']['open'] else 'GrabbedA')

    def run_clicks_dropped(self, run, t, dropped, resting):
        """RunClicksDropped 0x100020F0."""
        o = t['vars']['open']
        toy_run_clicks_dropped(run, self, t, 'DroppedB' if o else 'DroppedA', 'RestingB' if o else 'RestingA')
        x, y = get_draw_point(t)
        set_draw_point(t, x, y + 5)

    # -- per tick -------------------------------------------------------------------------------
    def update(self, run, t):
        """Host RunUpdate 0x10001D00 (see the module docstring)."""
        self.alpo_run_update(run, t)
        v, p = t['vars'], t['player']
        if v['snd']:
            if not sound_on(run):
                v['snd'] = False
                self.stop_mine(run, t)
        elif v['playing'] and sound_on(run):
            v['snd'] = True
            self.play_song(run, t)
        if v['want']:
            spinning = p.comment == 'SpinA'
            if p.empty() or spinning:
                v['want'] = False
                if v['open']:
                    v['open'] = v['playing'] = v['snd'] = False
                    self.stop_mine(run, t)
                else:
                    v['open'] = True
                    n = len(v['songs'])
                    v['playing'] = n != 0
                    v['snd'] = bool(n) and sound_on(run)
                    if v['playing'] and v['snd']:
                        self.play_song(run, t)
                    self.new_timer(run, t)
                if spinning:
                    p.reset(True)
                p.push_group('OpenA' if v['open'] else 'ShutA')
                self.lid_sound(run, t)
        if v['playing']:
            if v['timer'] != 0:
                v['timer'] -= 1
                if v['timer'] % 0x2A == 0:
                    run.event(t, 'petEvent', 0xD)
                if p.empty():
                    p.push_group('SpinA')
            else:
                p.reset(True)
                v['playing'] = v['snd'] = False
                self.stop_mine(run, t)
        run.update_filmstrip_and_rect(t)
        v['push_draw'] = None
        if v['push_on'] or v['push_f']:
            set_dirty_rect(t, v['push'])
            # Draw 0x10002460's button image and its step (PORT: taken here, once per tick: the
            # SetDirty above makes the next XStage::Draw redraw the box)
            v['push_draw'] = (v['push_i'] + v['push_f'], list(v['push']))
            v['push_on'] = False
            v['push_f'] = (v['push_f'] + 1) % v['push_n'] if v['push_n'] else 0

    def fix_rects(self, run, t, flag):
        """FixRects 0x10002150."""
        v = t['vars']
        if v.get('moved', True) or flag:
            v['moved'] = False
            st = t['strip']
            b = st.bounds(t['player'].cur)
            v['push'] = offset(st.bounds(v['push_i'] + v['push_f']), t['rect'][0] - b[0], t['rect'][1] - b[1])
        if host_is_area(run, t):
            r = list(t['rect'])
            h = 40 if v['open'] else 30
            v['s3BB4'] = [r[0], r[1] + h, r[2], r[3]]
            v['lid'] = [r[0], r[1], r[2], r[1] + h]
        else:
            v['s3BB4'] = [0, 0, 0, 0]
            v['lid'] = [0, 0, 0, 0]

    def add_in_host_extra(self, run, t, host_open):
        """AddInHostExtraCode 0x100023D0."""
        super().add_in_host_extra(run, t, host_open)
        v = t['vars']
        if not (v.get('add_host') in ('case', 'closet') or v.get('host_pet') is not None
                or v.get('host_toy') is not None):
            return                                   # an Area (the Crib, a playscene)
        if v['snd']:
            self.stop_mine(run, t)
        if host_open == 3:
            t['player'].reset(True)
            t['player'].push_group('ShutA')
        v['want'] = v['open'] = v['playing'] = v['snd'] = False

    def draw_items(self, run, t):
        """Draw 0x10002460: AlpoSprite::Draw, then the PushA image at `push` (clip = push)."""
        items = [(t['strip'], t['frame'], t['rect'][0], t['rect'][1])]
        d = t['vars'].get('push_draw')
        if d is not None:
            items.append((t['strip'], d[0], d[1][0], d[1][1], True))
        return items
