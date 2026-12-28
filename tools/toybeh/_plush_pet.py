"""The pets' side of the three Plush toys (Catz Plush, Dogz Plush, Parrot Plush): the goal, plan and
(Catz only) state each DLL registers with SBehaviorRegistry in InitToyExtraCode 0x100012C0, and its
PatchDownloadedScripts (vslot 0x1F0).  Mirror: faithful/toybeh/_plush_pet.js.  Notes: docs/reverse-engineering/notes/plush.md.
The toys themselves: tools/toybeh/_plush.py (Catz / Dogz), tools/toybeh/Parrot_Plush.py.

The three DLLs share this code, instruction for instruction, apart from the constants in PLUSH
(tools/dlldis.py of each, normalised, compared: the Catz Plush and Music Box goal Filter / Execute /
vslot 0x10 too).  The goal is the Music Box's (tools/toybeh/Music_Box.py goal_filter) with:

                      Catz Plush           Dogz Plush           Parrot Plush
  Goal (vtable)       0x4E91 (0x1000587C)  0x4E92 (0x1000485C)  0x4E97 (0x1000485C)
    RTTI / name       GoalCatPlushToy      GoalDogPlushToy      GoalParrotPlushToy
                      catPlushToy_behavior dogPlushToy_behavior parrotPlushToy_behavior
    Filter / Execute  0x10001CA0 /         0x10001B70 /         0x10001B90 /
                      0x100020D0           0x10001FA0           0x10001FC0
    vslot 0x10 / 0x14 0x100021F0 /         0x100020C0 /         0x100020E0 /
                      0x100022C0           0x10002190           0x100021B0
  Plan                0x6F catPlushToy_    0x70 DogPlushToy_    0x73 parrotPlushToy_
                      plan 0x10002B10      plan 0x100029E0      plan 0x10002A00
    vslot 0xC         0x10002DF0           -                    -
  State               0x61FE 0x10002ED0    -                    -
                      (StateCatPlushToy-
                      DropSprite)
  PatchDownloaded-    0x10001A80           0x10001950           0x10001970
    Scripts
  the toy's adj 2     0x26                 0x27                 0x47
  dl_time / dl_pet /  +0x3C84 / +0x3C94 /  +0x3C80 / +0x3C90 /  +0x3C80 / +0x3C90 /
    dl_idx            +0x3C98              +0x3C94              +0x3C94
  3.0's low dance     100000               100000               100002

  Goal Filter: as the Music Box's but the toy's adj 2 (above); priority: events 0x14 / 5 / 6 /
    0x15 / 4 / 0xD -> 0x62 with sp2 the cursor, else 0x4B (sbb / and 0xE9 / add 0x62); other
    events 0x19; the history test: ftol(difftime(now, last) * (1 / 60.0) (the double 0x100058B8))
    < 1, i.e. less than a minute (the box: 30 s), -> 95 % (one draw) 0.
  Goal Execute: as the Music Box's with r < 50 (the box 30) and loadFrames always 0 (push 0: no
    frames for either species; so no OB-69 here), the cat / dog \\ptzfiles\\..\\_cat_chew_X1.scp.
  Goal vslot 0x10: the Music Box's (byte for byte).  vslot 0x14: below (goal_slot14).
  PatchDownloadedScripts: the Music Box's 0x100024E0, its fields at the offsets above.

The scripts: Toyz/<Plush>/SCP/_CAT_CHEW_X1.scp / _DOG_CHEW_X1.scp: two actions 100000 / 100001
(the Parrot's three: 100000 an empty script, 100001 and 100002), no ext poses, no frames.
"""
import os

import petbrain  # noqa: F401  (first: petbrain loads goalfilters / goalexec)
import goalmanager as GM
import goalexec as GE
import scp as scpmod
import spritesearch as SS
from ballz import find_resource
from goalfilters import _adj04_or_05, is_empty, DataValue, EMPTY, MID_DATA_VALUE
from petinit import time_get_time
from toybeh.Music_Box import goal_slot10, _toy_beh, _trait, _r100

GOAL_BYTES = (0, 0, 1, 0, 1, 0, 0, 0)     # +0x14..+0x1B (Goal::Goal(.., 1, ..) then +0x18 = 1)


class PlushCfg:
    def __init__(self, own, adj2, stem, goal, goal_name, plan, plan_name, state, dl, lo):
        self.own = (own,)                 # the DLL's library list (+4): its own resources
        self.adj2 = adj2
        self.dl_cat = '\\ptzfiles\\cat\\_cat_%s\\_cat_%s.scp' % (stem, stem)
        self.dl_dog = '\\ptzfiles\\dog\\_dog_%s\\_dog_%s.scp' % (stem, stem)
        self.goal_key = ('DEF ', goal)
        self.goal_name = goal_name        # the Goal's name (Catz [0x10007150], Dogz [0x10006150],
        self.plan = plan                  # Parrot [0x10006170])
        self.plan_name = plan_name
        self.state = state                # the State class id (None: no State, DropSprite2)
        self.dl = dl                      # the field names: dl_time, dl_pet, dl_idx
        self.lo = lo                      # plan 3.0's action when not `hi`


CATZ = PlushCfg('Toyz/Catz_Plush', 0x26, 'chew_c1', 0x4E91, 'catPlushToy_behavior', 0x6F,
                'catPlushToy_plan', 0x61FE, (0x3C84, 0x3C94, 0x3C98), 100000)
DOGZ = PlushCfg('Toyz/Dogz_Plush', 0x27, 'chew_d1', 0x4E92, 'dogPlushToy_behavior', 0x70,
                'DogPlushToy_plan', None, (0x3C80, 0x3C90, 0x3C94), 100000)
PARROT = PlushCfg('Toyz/Parrot_Plush', 0x47, 'chew_p1', 0x4E97, 'parrotPlushToy_behavior', 0x73,
                  'parrotPlushToy_plan', None, (0x3C80, 0x3C90, 0x3C94), 100002)
PLUSH = {'catz': CATZ, 'dogz': DOGZ, 'parrot': PARROT}

_SCP = {}


def load_dl_scp(cfg, name):
    """The .scp resource of `name` in the DLL's library list (None: not found), parsed once."""
    k = (cfg.own, name)
    if k not in _SCP:
        path = find_resource('SCP', name, cfg.own)
        _SCP[k] = None if path is None else scpmod.ScpFile(open(path, 'rb').read(), os.path.basename(path))
    return _SCP[k]


def _goal_index(b, cfg):
    """The goal's +0x20: its registry index (RegisterGoal's (fourcc, class) entry in the run)."""
    for i, e in enumerate(GM.reg_list(b.pet.run, 'dll_goals')):
        if e[0] == cfg.goal_key:
            return GM.N_EXE_GOALS + i
    return -1


# -- the goal -------------------------------------------------------------------------------------
def goal_filter(cfg, b, context, event, sp1, sp2):
    """Goal Filter (Catz 0x10001CA0): the Music Box's (tools/toybeh/Music_Box.py goal_filter) with
    the toy's adj 2, the priority 0x62 / 0x4B / 0x19 and the one-minute history (module docstring)."""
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
    if b.get_adj_value_of(sp1, 2) != cfg.adj2:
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
    if event in (0x14, 5, 6, 0x15, 4, 0xD):
        prio = 0x62 if sp2 is b.cursor_sprite else 0x4B
    else:
        prio = 0x19
    if sp2 is not b.cursor_sprite or event == 0x13:
        t = b.gm.get_goal_from_history(_goal_index(b, cfg))
        if t is not None and int(float(b.gm.clock() - t) * (1.0 / 60)) < 1:
            if _r100(b) < 0x5F:
                return None
    return GM.c_div(att, 3) + 1000, prio, sp1, sp2, -1, -1, -1


def goal_execute(cfg, b, g):
    """Goal Execute (Catz 0x100020D0).  Status 3..4 -> 5; 1, 2, > 4 -> nothing.  Status 0: r =
    rand % 100 < 50, slot 0x10(pet) and priority 0x62 -> +0x138 = 1, slot 0x14(pet, sp1, 0x62),
    status 5; else +0x338C > 0 -> 5; else sp1->PatchDownloadedScripts(pet, the cat / dog .scp (adj
    1), 0) (vslot 0x1F0) false -> 5; else +0x3CE8 = the active goal's id (GM vslot 0xC), +0x138 =
    1, sp1's adj 2 not the toy's -> 5, else the plan = sp1's +0x3C70."""
    st = g.status
    if st != 0:
        if 2 < st <= 4:
            g.status = 5
        return
    if _r100(b) < 0x32 and goal_slot10(b) and g.priority == 0x62:
        g.f138 = 1
        goal_slot14(b, g.sp1, 0x62)
        g.status = 5
        return
    if b.f338C > 0:
        g.status = 5
        return
    name = cfg.dl_dog if b.get_adj_value(1) == 1 else cfg.dl_cat
    beh = _toy_beh(b, g.sp1)
    patch = getattr(beh, 'patch_downloaded_scripts', None)
    # PORT: a toy without the vslot (ToySprite's own) answers false
    if patch is None or not patch(b.pet.run, g.sp1, b, name, False):
        g.status = 5
        return
    b.f3CE8 = b.gm.active_goal_token().goal
    g.f138 = 1
    if b.get_adj_value_of(g.sp1, 2) != cfg.adj2:
        g.status = 5
        return
    g.pt.plan = g.sp1['vars']['s3C70']


def find_a_food_prop(b):
    """PetSprite::FindAFoodProp 0x0050E7E0 (vslot 0x830): MyGet1AlpoByAdj (vslot 0x384; one draw
    when something matches) over the area for adj 0xC == 100; found -> it.  Not IsShelfHere0 ->
    NULL.  The case (g_Case_ptr) for 0xC == 100: found and not IsSpriteInStrongContainer1 -> it.
    The area for adj 0xC >= 50 (op 1): found -> it.  The case for 0xC >= 50: in a strong
    container -> NULL, else it (NULL included)."""
    case = SS.CASE if getattr(b.pet.run, 'case', None) is not None else None
    s = b.my_get1_alpo_by_adj(False, None, 0xC, 0, 0x64, -1)
    if s is not None:
        return s
    if not b.is_shelf_here():
        return None
    s = b.my_get1_alpo_by_adj(False, case, 0xC, 0, 0x64, -1)
    if not b.is_sprite_in_strong_container1(s) and s is not None:
        return s
    s = b.my_get1_alpo_by_adj(False, None, 0xC, 1, 0x32, -1)
    if s is not None:
        return s
    s = b.my_get1_alpo_by_adj(False, case, 0xC, 1, 0x32, -1)
    if b.is_sprite_in_strong_container1(s):
        return None
    return s


def goal_slot14(b, sp, prio):
    """Goal vslot 0x14 (Catz 0x100022C0)(pet, sp, prio): a = trait 2 >= 50 and rand % 100 < 90;
    run = trait 3 < 50 and rand < 90 (each draw only when its trait passes; the Music Box's snub
    draw is not here).  AddGoal (GM vslot 0x10) GoalToken(id, prio, sp, g_EmptySprite, ..): run ->
    0x52 RunAwayFromSprite (0, -1, -1); a -> a cat (adj 1 == 0): rand < 50 -> 0x5C SnubSprite,
    else 0x61 StalkAttackSprite; a dog: rand < 20 -> 9 BurySprite, else 0xE ChaseSprite (-1, -1,
    -1); neither: food = FindAFoodProp (vslot 0x830), food and rand < 50 -> 7 BringSpriteToSprite
    GoalToken(7, prio, food, sp, 0, -1, -1) (the food brought to the plush), else 0x47
    PlayWithSprite (-1, -1, -1)."""
    f13 = _trait(b, 2) >= 0x32 and _r100(b) < 0x5A

    def add(gid, a=-1, b2=-1, c=-1, s1=sp, s2=EMPTY):
        b.gm.add_goal(GM.GoalToken(gid, prio, s1, s2, a, b2, c))

    if _trait(b, 3) < 0x32 and _r100(b) < 0x5A:
        add(0x52, 0, -1, -1)
    elif f13:
        if b.get_adj_value(1) == 0:
            add(0x5C if _r100(b) < 0x32 else 0x61)
        elif _r100(b) < 0x14:
            add(9)
        else:
            add(0xE)
    else:
        food = find_a_food_prop(b)
        if food is not None and _r100(b) < 0x32:
            add(7, 0, -1, -1, food, sp)
        else:
            add(0x47)


# -- the plan -------------------------------------------------------------------------------------
def plan_execute(cfg, b, pt):
    """Plan Execute (Catz 0x10002B10; jump table 0x10002DB8 / 0x10002DD4).  Status 0 -> status 1;
    GetSpriteHoldingSprite1(sp1) (vslot 0x340) not the pet -> SetupGoToStep(4), return; else the
    current step (0).
     0.0 (0): Catz: vslot 0xC(pet, sp1, 0x4E, NULL) (plan_slotC: UAction 0x4E in the State);
         Dogz / Parrot: DropSprite2(0x4E, NULL) (vslot 0x664, the exe's StateDropSprite).
     1.0 (4): ResetLocomoteVariables0 (vslot 0x72C); +0x3D60 = +0x3E08, +0x3D75 = 0, +0x3D6C =
         0x28; LocomoteToSprite1(sp1) (vslot 0x6A4); GetAttitudeTowardsSprite_Now(sp1) <=
         cMidDataValueValue -> EyesMean (vslot 0x3CC).
     1.2 (6): rand % 100 < 90 -> SetupGoToStep(0xC), return.
     2.0 (8): a dog (adj 1 == 1): PlayDogAction4(0x461, 0, sp1, sp2), a cat: PlayCatAction4(0x47D,
         0, sp1, sp2).
     3.0 (0xC): hi = trait 2 >= 50 and rand < 90; PlayDog / PlayCatAction4(hi ? 100001 : 100000
         (Parrot 100002), 0, sp1, sp1).
     4.0 (0x10): HandleRewarded(the active goal's sp1, g_EmptySprite, 1, 0) + PlanSuccess, return.
    Tail (the plan unchanged): phase 1 and GetSpriteHoldingSprite1(sp1) neither NULL nor the pet
    -> ResetStack(0, 5) (vslot 0x84), the reward + PlanSuccess, return; phase 2 -> status 5 +
    UpdatePlan; phase 3 -> PlanFailure."""
    before = pt.plan
    sp1 = pt.sp1
    if pt.status == 0:
        pt.status = 1
        if b.get_sprite_holding_sprite1(sp1) is not b.sprite:
            b.gm.setup_go_to_step(pt, 4)
            return
    s = pt.step
    if s == 0:
        if cfg.state is not None:
            plan_slotC(b, sp1, 0x4E, None)
        else:
            b.drop_sprite2(0x4E, None)
    elif s == 4:
        b.reset_locomote_variables0()
        b.f3D60 = b.f3E08
        b.f3D75 = 0
        b.f3D6C = 0x28
        b.locomote_to_sprite1(pt.p1)
        if b.attitude_towards_sprite(sp1) <= MID_DATA_VALUE:
            b.eyes_mean()
    elif s == 6:
        if _r100(b) < 0x5A:
            b.gm.setup_go_to_step(pt, 0xC)
            return
    elif s == 8:
        if b.get_adj_value(1) == 1:
            b.play_dog_action4_full(0x461, 0, sp1, pt.sp2)
        else:
            b.play_cat_action4(0x47D, 0, sp1, pt.sp2)
    elif s == 0xC:
        hi = _trait(b, 2) >= 0x32 and _r100(b) < 0x5A
        a = 100001 if hi else cfg.lo
        if b.get_adj_value(1) == 1:
            b.play_dog_action4_full(a, 0, sp1, sp1)
        else:
            b.play_cat_action4(a, 0, sp1, sp1)
    elif s == 0x10:
        GE._reward_and_succeed(b)
        return
    if before != pt.plan:
        return
    if GM.c_rem(pt.step, 4) == 1:
        h = b.get_sprite_holding_sprite1(sp1)
        if h is not None and h is not b.sprite:
            b.reset_stack(0, 5)
            GE._reward_and_succeed(b)
            return
    GE._plan_tail(b, pt, before)


def plan_slotC(b, toy, ua, sp):
    """Plan vslot 0xC 0x10002DF0 (Catz only)(pet, toy, ua, sp): ResetStack(0, 5), +0x4B34 = ua,
    +0x4B30 = sp, NewState(toy ? toy's +0x3C74 (the State) : 0x19 StateDropSprite)."""
    b.reset_stack(0, 5)
    b.f4B34 = ua
    b.f4B30 = sp
    b.new_state(toy['vars']['s3C74'] if isinstance(toy, dict) else GE.ST_DROP_SPRITE)


# -- the Catz Plush's state -----------------------------------------------------------------------
def state_execute(b, enter, exit_):
    """State 0x61FE Execute 0x10002ED0 (Catz only): StateDropSprite::Execute 0x00498BF0 without
    the carried pet's sound.  Enter: carrying a dependent (word +0x4904 != -1): the g_Oberon+0x4C
    pet (= g_PetSpriteList) with that id (NULL if none) == GetPetIAmCarrying (vslot 0x728) ->
    +0x4B34 = 0x4F; PushUAction(+0x4B34) (vslot 0x8B4).  Exit: nothing.  Tick: PopScript (vslot
    0x484) popped -> return; cue 3: held = GetControlSprite (vslot 0x100); +0x3EF8 ->
    SetPetIAmCarrying(0) (vslot 0x724); DetachSprites(-1, 0x29A) (vslot 0x3A4); +0x4B30 and held
    -> (+0x4B30 +0x3430) Host vslot 0x14 MoveAlpoInside(held, 0); the script's bit 0 ->
    SetPlanStepStatus(3).  No draws."""
    if enter:
        if b.f4904 != -1:
            p = b.find_pet_by_dependent_id(b.f4904)
            if (b.f3EF8 or None) is p:                           # both NULL counts (+0x3EF8's 0 is NULL)
                b.f4B34 = 0x4F
        b.push_uaction(b.f4B34)
    if exit_:
        return
    popped, r = b.pop_script()
    if popped:
        return
    if b.cued(3):
        held = b.get_control_sprite()
        if b.f3EF8:
            b.set_pet_i_am_carrying(None)
        b.detach_sprites(-1, 0x29A)
        if b.f4B30 is not None and held is not None:
            b.ev('unported', 'Host vslot 0x14', b.f4B30, held, 0)    # PORT: never reached (+0x4B30 NULL)
    if r & 1:
        b.set_plan_step_status(3)


# -- the toy's side -------------------------------------------------------------------------------
def init_dl(cfg, t):
    """InitToyExtraCode's dl fields: dl_time[4] (Catz: helper 0x10003460(&+0x3C84, 4)), dl_pet,
    dl_idx = 0."""
    v = t['vars']
    v['dl_time'] = [0, 0, 0, 0]
    v['dl_pet'], v['dl_idx'] = None, 0


def register(cfg, run, t):
    """InitToyExtraCode 0x100012C0's SBehaviorRegistry calls, on every init: Plan(id, name, 'DEF ')
    -> RegisterPlan 0x004A88C0 -> +0x3C70; (Catz) State(0x61FE, 'DEF ') -> RegisterState 0x004A8990
    -> +0x3C74; Goal(id, name, 1, 'DEF ') with byte +0x18 = 1 -> RegisterGoal 0x004A87F0 (the
    index not kept).  No rand()."""
    v = t['vars']
    v['s3C70'] = GM.register_plan(run, 'DEF ', cfg.plan_name, lambda b, pt: plan_execute(cfg, b, pt))
    if cfg.state is not None:
        v['s3C74'] = GM.register_state(run, cfg.state, 'DEF ', 'StateCatPlushToyDropSprite', state_execute)
    GM.register_goal(run, cfg.goal_key[0], cfg.goal_key[1], cfg.goal_name, GOAL_BYTES,
                     lambda b, g: goal_execute(cfg, b, g),
                     lambda b, c, e, s1, s2: goal_filter(cfg, b, c, e, s1, s2))


def patch_downloaded_scripts(cfg, run, t, b, name, load_frames):
    """PatchDownloadedScripts (Catz 0x10001A80, vslot 0x1F0): the Music Box's 0x100024E0 (tools/
    toybeh/Music_Box.py) with the fields at the module docstring's offsets.  load_frames is 0 from
    the goal: only the .scp (ScriptSprite::LoadDownloadedScripts 0x00457EA0)."""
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
    if not b.vm.load_downloaded_scripts(load_dl_scp(cfg, name), None):
        return False
    v['dl_pet'] = b.sprite.get('id') if isinstance(b.sprite, dict) else None   # PORT: the pet's id
    v['dl_idx'] = i
    return True
