#!/usr/bin/env python3
"""The goals the pet events start, and the event handlers a lone pet in a playscene can get
(docs/reverse-engineering/notes/goalevent.md): 82 RunAwayFromSprite, 93 Sprayed, 25 Emotional, 47 Insanity, 48
InvestigateSprite, 26 EnterPetDoor.
Transcribed from the disassembly of `Petz 4.exe`:

  goals   0x52 GoalRunAwayFromSprite::Execute 0x004E7650, 0x5D GoalSprayed::Execute 0x004EA7A0,
          0x19 GoalEmotional::Execute 0x004DA5B0, 0x2F GoalInsanity::Execute 0x004DF270, 0x30
          GoalInvestigateSprite::Execute 0x004DF710, 0x1A GoalEnterPetDoor::Execute 0x004DA8C0
  plans   0x4D PlanRunAwayFromSprite::Execute 0x00503E00 (table 0x005041D8), 0x27
          PlanHideBehindSprite::Execute 0x004FA0B0 (table 0x004FA394), 0x59 PlanSprayed::Execute
          0x00507380, 0x1A PlanEmotional::Execute 0x004F6D50 (table 0x004F7078), 0x2A
          PlanInsanity::Execute 0x004FA8F0 (byte table 0x004FACF4, dword table 0x004FACD0), 8
          PlanBounceOffShelf::Execute 0x004F20F0 (table 0x004F25F0), 0x1B PlanEnterPetDoor::Execute
          0x004F70E0 (byte table 0x004F75BC, dword table 0x004F7594), 0x45 PlanPotatoBug::Execute
          0x00501ED0 (byte table 0x005020CC, dword table 0x005020B4), 0x2B
          PlanInvestigateSprite::Execute 0x004FAD60 (byte table 0x004FB56C, dword table 0x004FB514),
          0x2D PlanJumpToCeiling::Execute 0x004FBAF0
  states  0x40 StateSprayed::Execute 0x00512B60, 0x41 StatePotatoBug::Execute 0x00512F50, 0x32
          StateCatJumpToCeiling::Execute 0x00512710
  pet     BeSprayedBySprite3 0x0048E260 (vslot 0x634), HandleOnLedge 0x0049CB60 (vslot 0x788),
          GetPetCurrentState1 0x00490380 (vslot 0x714), PotatoBug2 0x00490870 (vslot 0x73C),
          PushCatLayeredAction 0x0051A630 (vslot 0x8C8), Personality::LearnAboutSprite 0x004CD730,
          JumpToCeiling1 0x0048EA90 (vslot 0x688); Linez::SetExtraFuzz 0x00448AD0 (tools/draw_pet.py)
  events  EventCursor 0x0049D5F0 cases 0x2F / 0x31 / 0x32 (table 0x0049DF10; 0x30 does nothing,
          0x33 is petsensors'), EventIngested 0x0049E0B0, EventLedgesRemoved 0x0049E0D0,
          EventOverDisciplined 0x0049E840, EventUnfamiliarSprite 0x0049F990, EventWateringCan
          0x0049FCF0, EventDisciplineToy 0x0049DF40, EventAphrodisiac 0x0049CBD0, EventMedicine
          0x0049E590, EventCamera 0x0049D1D0 (EventLoudNoise 0x0049E170 and EmotionFear are
          tools/petsensors.py's)

The other Event* handlers are elsewhere: EventClothed / EventBackgroundChange tools/goalsolo2.py,
EventPaint tools/goalpaint.py, EventPet tools/goalsocial.py, EventTreat tools/goaltricks.py;
IsPetInAnAlignmentGoal 0x0051B430 (vslot 0x7D4) is tools/goalsocial.py's.  HandleDisciplined
0x00517990 (vslot 0x8A8) is here (its LearnByReinforcement feeds the AssociationMatrix,
tools/personality.py).  RunAwayFromSprite's 0x2D JumpToCeiling needs climbable walls (only
Area_Playpen, tools/exeareas.py).
76 ReactToSound is not event driven: only PetSprite::ReactToVoiceInterpretation 0x0056C510 adds it.
The snowball's DLL goal (snowball_hitBySnowball, Snowballz.toy 0x10002600) is in
tools/toybeh/Snowballz.py.

Same conventions as tools/goalexec.py / goalsolo.py / goalledge.py (their helpers reused, never
redefined): states `state_x(b, enter, exit_)`, plans `plan_x(b, pt)`, goals
`goal_x_execute(b, g)`; registries STATES, PLANS, GOAL_EXECUTES; GoalEventMixin holds the
PetSprite members Brain lacks, and OVERRIDES the petsensors stand-ins it replaces (event_handler,
event_cursor).  merge_into(petbrain) first runs goalledge.merge_into.  Every rand() draw is made
in the original's order.

Self-test: `python tools/goalevent.py [variant ...] [seed ...]`: EVENT_GOALS (forced goals, run
until slot 0 changes) and EVENT_CASES (an event pushed, run until the goal it starts is done).
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import goalmanager as GM  # noqa: E402
import goalexec as GE  # noqa: E402
import goalledge as GL  # noqa: E402
import draw_pet as DP  # noqa: E402
import petsensors as PS  # noqa: E402
import spritesearch as SS  # noqa: E402
from goalexec import crand, EMPTY, _plan_tail, _reward_and_succeed, _goal_restart  # noqa: E402
import banner as BN  # noqa: E402
from locomote import pick_from3  # noqa: E402
from render_ballz import normalize_angle  # noqa: E402

# PetState
ST_SPRAYED = 0x40
ST_ENTER_PET_DOOR = 0xD         # StateEnterPetDoor 0x004A3720 (tools/pethand.py)
ST_POTATO_BUG = 0x41
ST_HELD = 0xA                   # EventLedgesRemoved's NewState(0xA) (tools/pethand.py)
ST_BE_ON_LEDGE = 0x30
ST_CAT_JUMP_TO_CEILING = 0x32
# PetPlanName
PLAN_BOUNCE_OFF_SHELF = 8       # TBD
PLAN_EMOTIONAL = 0x1A
PLAN_ENTER_PET_DOOR = 0x1B
PLAN_HIDE_BEHIND_SPRITE = 0x27
PLAN_INSANITY = 0x2A
PLAN_JUMP_TO_CEILING = 0x2D     # climbable walls only (Area_Playpen)
PLAN_POTATO_BUG = 0x45
PLAN_RUN_AWAY_FROM_SPRITE = 0x4D
PLAN_SPRAYED = 0x59
PLAN_INVESTIGATE_SPRITE = 0x2B
# PetGoalName
GOAL_BE_ON_LEDGE = 5
GOAL_CHASE_SPRITE = 0xE
GOAL_EMOTIONAL = 0x19
GOAL_ENTER_PET_DOOR = 0x1A
GOAL_FOLLOW_SPRITE = 0x1D
GOAL_INSANITY = 0x2F
GOAL_INVESTIGATE_SPRITE = 0x30
GOAL_LONELY = 0x33
GOAL_PAUSE = 0x45
GOAL_RUN_AWAY_FROM_SPRITE = 0x52
GOAL_SPRAYED = 0x5D

Z_HIDDEN = -30000               # +0x3B70 while hiding behind the case (HandleMiscEnvironment undoes it)


def _brain(sp):
    return PS.brain_of(sp)


def _active_goal_id(b, sp):
    """sp's GoalManager vslot 0xC (GetActiveGoal)->+4, sp a pet; -1 otherwise (never read then)."""
    if sp is b.sprite:
        return b.gm.active_goal_token().goal
    br = _brain(sp)
    return br.gm.active_goal_token().goal if br is not None and br.gm is not None else -1


def _z_bias(b, sp):
    """sp +0x3B70 (AlpoSprite z bias).  PORT: a pet's f3B70; 0 for the other sprites."""
    if sp is b.sprite:
        return b.f3B70
    br = _brain(sp)
    return getattr(br, 'f3B70', 0) if br is not None else 0


def _screen_walk(b):
    """PlanInsanity's walk (steps 4.0 / 6.0 / 7.0): the screen S = g_ShlGlobals+0x2AC; y =
    rand2(T + h/2 - 100, T + h/2 + 100) first, then x = rand2(L + w/2 - 100, L + w/2 + 100)
    (C division); LocomoteToPoint2(x, y)."""
    L, T, R, B = b.screen()
    cy = T + GM.c_div(B - T, 2)
    y = GM.rand2(b, cy - 100, cy + 100)
    cx = L + GM.c_div(R - L, 2)
    x = GM.rand2(b, cx - 100, cx + 100)
    b.locomote_to_point2(x, y)


# --------------------------------------------------------------------------------------------
class GoalEventMixin:
    """PetSprite members the goals and handlers here need that petbrain.Brain lacks."""

    def be_sprayed_by_sprite3(self, sp, ua, flag):
        """PetSprite::BeSprayedBySprite3 0x0048E260 (vslot 0x634)(sp, UAction, bool): +0x4B20
        (XTSmartPtr +0x4B14) = sp, +0x4B34 = ua, byte +0x4B98 = flag, NewState(0x40)."""
        self.f4B20 = sp
        self.f4B34 = ua
        self.f4B98 = int(bool(flag))
        self.new_state(ST_SPRAYED)

    def eyes_sad(self):
        """CharacterSprite::EyesSad (vslot 0x3C8) (petfudge 'sad')."""
        self.ev('eyes', 'sad')

    def eyes_wide_open(self):
        """CharacterSprite::EyesWideOpen 0x00530740 (vslot 0x3C4) (petfudge 'wide_open')."""
        self.ev('eyes', 'wide_open')

    def are_we_asleep(self):
        """PetSprite::AreWeAsleep 0x0051B4B0 (vslot 0x314) (goalmanager.are_we_asleep)."""
        return GM.are_we_asleep(self)

    def get_pet_current_state1(self, sp):
        """PetSprite::GetPetCurrentState1 0x00490380 (vslot 0x714)(sp): sp +0x3D0C."""
        if sp is self.sprite:
            return self.sm.cur
        br = _brain(sp)
        return br.sm.cur if br is not None else -1

    def get_pet_biorhythm_of(self, sp, n):
        """GetPetBiorhythm2(sp, n) (vslot 0x718) of another pet."""
        if sp is self.sprite:
            return self.get_pet_biorhythm2(n)
        br = _brain(sp)
        return br.get_pet_biorhythm2(n) if br is not None else 0

    def handle_disciplined(self, sp1, sp2, flag):
        """PetSprite::HandleDisciplined(sp1, sp2, flag) 0x00517990 (vslot 0x8A8).  flag and
        percentChance(0x5F) -> nothing.  tok = the active goal (GoalManager vslot 0xC), or the
        GoalManager's saved goal (+0x24) when the active one's sp1 is sp1 and ftol(difftime(now,
        +0x164)) <= 5.  LearnByReinforcement(tok, 0, flag, 1); LearnByReinforcement(GoalToken()
        with sp1 / sp2, 0, flag, 1); flag -> return.  VeterinaryHistory::Record('DISC',
        GetTraitValue2(4), 0x3C); DecrementTraitValue3(3, 3) (no-op); biorhythm 4 -= 0x14, 6 -= 0x32
        (PetzInfo+0x9B0 +0xB0 / +0x108, vslot 0x18).  f = !percentChance(MapTraitToRange(1, 0x46,
        0xA)) && !AmINeverAfraid (vslot 0x748) ? 1 : GetTraitValue2(0xD) > 0x14.  tok's goal 0x3E
        (Naughty), or a dog with !f and percentChance(0x19) -> a cat returns; a dog AddEmotion(0xA,
        100, plan sp1, plan sp2).  Else f -> AddEmotion(6, percentChance(0x4B) ? MapTraitToRange(3,
        100, 0x5F) : 0x61, sp1, sp2') and then (6, 0x63, control sprite, plan sp2) when there is a
        control sprite (vslot 0x100), else (6, 0x63, plan sp1, plan sp2) unless plan sp1 is this;
        !f -> AddEmotion(4, 100, sp1, sp2') (sp2' = sp2, the cursor for this).  Then
        PushEventToAllPetz(0x2C, Empty, this, this); +0x3E50..+0x3E74 shifted up one, +0x3E50 =
        g_ShlGlobals+0x360; +0x3E64 set and within 0x1A4 frames -> +0x4918 = 1 (PushEvent(0x17)).
        sp2 the cursor, not dependent (vslot 0x138) and +0x4904 == -1: whole days since PetzInfo+0x40
        > 0 -> biorhythm 7 += PetzInfo+0x14, and biorhythm 7 >= PetzInfo+0x1C -> PetzInfo+0x44 = 0.
        +0x3E74 set and within 0x9D8 frames -> the ten cleared, +0x3E78 += 1, >= 3 -> PetzInfo+0x40
        = time(NULL).  The plan sprites are read from tok's PlanToken (+0x54 / +0x64)."""
        if flag and self.percent_chance(0x5F):
            return
        gm = self.gm
        tok = gm.active_goal_token()
        if tok.p1 is sp1 and PS.ftol(float(self.time_now() - gm.saved_time)) <= 5:
            tok = gm.saved
        self.learn_by_reinforcement(tok, False, flag, True)
        t = GM.GoalToken()
        t.sp1 = sp1
        t.sp2 = sp2
        self.learn_by_reinforcement(t, False, flag, True)
        if flag:
            return
        self.vet_record('DISC', self.get_trait_value2(self.sprite, 4), 0x3C)
        self.decrement_trait_value3(self.sprite, 3, 3)
        self.bio[4].decrement(0x14)
        self.bio[6].decrement(0x32)
        psp1, psp2 = tok.pt.sp1, tok.pt.sp2
        null1, null2 = tok.pt.sp1_null, tok.pt.sp2_null  # NULL, not g_EmptySprite: AddEmotion refuses (0x0049B49D)
        ctl = self.get_control_sprite()
        if not self.percent_chance(self.map_trait_to_range(1, 0x46, 0xA)) and not self.am_i_never_afraid():
            f = True
        else:
            f = self.get_trait_value2(self.sprite, 0xD) > 0x14
        dog = self.get_adj_value(1) == 1
        s2 = self.cursor_sprite if sp2 is self.sprite else sp2
        if tok.goal == 0x3E or (dog and not f and self.percent_chance(0x19)):
            if self.get_adj_value(1) == 0:
                return
            if not null1 and not null2:
                self.emotions.add_emotion(PS.EmotionToken(0xA, psp1, psp2, 0, 100))
        elif f:
            v = self.map_trait_to_range(3, 0x64, 0x5F) if self.percent_chance(0x4B) else 0x61
            self.emotions.add_emotion(PS.EmotionToken(6, sp1, s2, 0, v))
            if ctl is not None:
                if not null2:
                    self.emotions.add_emotion(PS.EmotionToken(6, ctl, psp2, 0, 0x63))
            elif psp1 is not self.sprite and not null1 and not null2:
                self.emotions.add_emotion(PS.EmotionToken(6, psp1, psp2, 0, 0x63))
        else:
            self.emotions.add_emotion(PS.EmotionToken(4, sp1, s2, 0, 100))
        self.push_event_to_all_petz(0x2C, EMPTY, self.sprite, self.sprite)
        h = [self.frame()] + list(getattr(self, 'f3E50', [0] * 10))[:9]
        self.f3E50 = h
        if h[5] != 0 and h[0] - h[5] < 0x1A4:
            self.f4918 = 1
        pi = self.petzinfo
        if sp2 is self.cursor_sprite and not self.get_is_dependent() and self.f4904 == -1:
            days = PS.ftol(float(self.time_now() - getattr(pi, 'f40', 0)) * GM.SECONDS_TO_DAYS)
            if days > 0:
                self.bio[7].increment(getattr(pi, 'f14', 0))
                if self.get_pet_biorhythm2(7) >= getattr(pi, 'f1C', 0):
                    pi.f44 = 0
        if h[9] != 0 and h[0] - h[9] < 0x9D8:
            self.f3E50 = [0] * 10
            self.f3E78 = getattr(self, 'f3E78', 0) + 1
            if self.f3E78 >= 3:
                pi.f40 = self.time_now()

    def push_cat_layered_action(self, a, rep, layer):
        """PetSprite::PushCatLayeredAction 0x0051A630 (vslot 0x8C8)(action, repeat, layer): a cat
        (GetAdjValue(1) == 0) -> PushLayeredAction(action, -1, repeat, layer, -1) (vslot 0xB8,
        the raw action, no UAction mapping); a dog nothing.  (Replaces goalfilters' no-op.)"""
        if self.get_adj_value(1) == 0:
            self.vm.push_layered_action(a, -1, rep, layer, -1)

    def learn_about_sprite(self, sp):
        """Personality::LearnAboutSprite 0x004CD730 (on vslot 0x2F0 GetPersonality): sp NULL,
        Empty or known (DoIKnowOfSprite 0x004CD690) -> nothing; else ReinforceAssociation(sp,
        goal 0x4E20, 0) (AssociationMatrix 0x004CE710: adds the sprite key, which makes it known)."""
        if sp is None or sp is EMPTY or sp is GM.NULL or self.do_i_know_of_sprite(sp):
            return
        self.ev('reinforceAssociation', 0x4E20, sp, None, 0, 0)
        self.matrix_reinforce(sp, 0x4E20, 0)

    def potato_bug2(self, ua, n):
        """PetSprite::PotatoBug2 0x00490870 (vslot 0x73C)(ua, n): s = |sin(GetSpriteRotation1(this)
        * pi * (1/128) + pi/2)| (x87 fsin; [0x00642590] = pi and [0x00642580] = pi/2 are set by
        static initializers 0x0048DF40 / 0x0048DF60); +0x4B9C = ftol(MapBiorhythmToRange(8, 90,
        100) * (n / (s + 0.75)) * 0.01) (the roll speed); +0x4B34 = ua; NewState(0x41).  PORT:
        fdlibm sin."""
        import fdlibm
        rot = self.get_sprite_rotation1(self.sprite)
        sv = fdlibm.sin(float(rot) * (3.141592653589793 * 0.0078125) + 1.5707963267948966)
        if sv < 0.0:
            sv = -sv
        m = self.map_biorhythm_to_range(8, 0x5A, 0x64)
        self.f4B9C = int(float(m) * (float(n) / (sv + 0.75)) * 0.01)
        self.f4B34 = ua
        self.new_state(ST_POTATO_BUG)

    def set_extra_fuzz(self, n):
        """StateSprayed 0x00512C60..0x00512C94: Linez::SetExtraFuzz(ball, n) 0x00448AD0 on every
        ball of the pet's Linez (+0x3080 ->+0xC ->+0x184), from numBallz (+8) + the add balls it
        loaded with (+0x10: not the clothes' ones) - 1 down to 0 (tools/draw_pet.py; drawn as fuzz
        + n; DefuzzPet clears it)."""
        self.ev('linez.setExtraFuzz', n)
        L = DP.linez_of(self)
        if L is None:
            return
        for ball in range(L.numBallz + getattr(L, 'nAddOrig', L.numAddBallz) - 1, -1, -1):
            DP.set_extra_fuzz(L, ball, n)

    def jump_to_ceiling1(self, sp):
        """PetSprite::JumpToCeiling1 0x0048EA90 (vslot 0x688)(sp): +0x4B20 (XTSmartPtr +0x4B14) =
        sp, ResetStack(0, 5), NewState(0x32)."""
        self.f4B20 = sp
        self.reset_stack(0, 5)
        self.new_state(ST_CAT_JUMP_TO_CEILING)

    def handle_on_ledge(self, t):
        """PetSprite::HandleOnLedge 0x0049CB60 (vslot 0x788)(EventToken &) -> bool: within 5 s of
        +0x3ED0 (ftol(difftime(time(NULL), +0x3ED0)) < 5) -> true; on a ledge (GetPetCurrentState1
        (this) == 0x30): +0x3EA8 = the event (goalledge's f3EAC id / f3EBC sp1), +0x3ED0 =
        time(NULL), true; else false.  No draws."""
        now = self._now()
        if PS.ftol(float(now - self.f3ED0)) < 5:
            return True
        if self.get_pet_current_state1(self.sprite) == ST_BE_ON_LEDGE:
            self.f3EAC = t.id
            self.f3EBC = t.sp1
            self.f3ED0 = self._now()
            return True
        return False

    # -- the event handlers ---------------------------------------------------------------------
    def event_handler(self, name, t):
        """The Event* vslots 0x78C..0x7CC (not EventCursor / EventLoudNoise): the transcribed ones
        here, the others logged as before (petsensors' stand-in)."""
        f = EVENT_HANDLERS.get(name)
        if f is None:
            self.ev('unported', name, t.id)
            return
        f(self, t)

    def event_cursor(self, t, n):
        """PetSprite::EventCursor 0x0049D5F0 (vslot 0x79C): switch on id - 0x2F (table
        0x0049DF10): 0x2F ClickNothing, 0x31 the wiggled cursor, 0x32 the area changed (here);
        0x30 nothing; 0x33 petsensors' (InBasket)."""
        e = t.id
        if e == 0x2F:
            _event_cursor_click_nothing(self, t)
        elif e == 0x31:
            _event_cursor_wiggle(self, t)
        elif e == 0x32:
            _event_cursor_area_changed(self, t)
        else:
            PS.SensorsMixin.event_cursor(self, t, n)


OVERRIDES = ('event_handler', 'event_cursor', 'push_cat_layered_action')


# --------------------------------------------------------------------------------------------
# Event handlers

def _event_cursor_click_nothing(b, t):
    """EventCursor case 0x2F (CursorSprite::RunUpdate_ClickNothing 0x0053362B pushes it to every
    pet, sp2 = the cursor): GotPlayedWith (vslot 0x7DC); byte +0x3EA4 -> LookAtSprite1(sp2); the
    cursor point (GetSpriteLocation1(g_CursorSprite)); f = percentChance(MapTraitToRange(2, 0,
    0x32)) (one draw).  A cat, not f, +0x4904 == -1 and the cursor above the horizon (y <
    g_CurrentArea vslot 0x6C GetHorizonAt(&pt)) -> AddGoal(BeOnLedge 5, 0x63, Empty, Empty, 0, -1,
    -1).  Else sp2 is +0x4B20 or +0x4B30 -> nothing; else priority = 0x4B when no FollowSprite
    goal on the cursor (GetCurrentGoalOf(0x1D, cursor, NULL, 0)) and f, else 0x62;
    AddGoal(FollowSprite 0x1D, priority, Empty, cursor, +0x3E08, percentChance(cat ? 50 : 80)
    (a second draw) ? 1 : 0x1B, 0)."""
    gm = b.gm
    b.got_played_with()
    if b.f3EA4:
        b.look_at_sprite1(t.sp2)
    x, y = b.get_sprite_location1(b.cursor_sprite)
    f = b.percent_chance(b.map_trait_to_range(2, 0, 0x32))
    if b.get_adj_value(1) == 0 and not f and getattr(b, 'f4904', -1) == -1 \
            and y < b.area_horizon_at(x, y):
        gm.add_goal(GM.GoalToken(GOAL_BE_ON_LEDGE, 0x63, EMPTY, EMPTY, 0, -1, -1))
        return
    sp2 = t.sp2
    if b.f4B20 is sp2 or b.f4B30 is sp2:
        return
    found = gm.get_current_goal_of(GOAL_FOLLOW_SPRITE, sp2, None, 0) is not None
    pri = 0x4B if not found and f else 0x62
    a2c = 1 if b.percent_chance(0x32 if b.get_adj_value(1) == 0 else 0x50) else 0x1B
    gm.add_goal(GM.GoalToken(GOAL_FOLLOW_SPRITE, pri, EMPTY, sp2, b.f3E08, a2c, 0))


def _event_cursor_wiggle(b, t):
    """EventCursor case 0x31 (CursorSprite::HandleCursorWiggling 0x00533C96): +0x4904 != -1 ->
    nothing.  Unless g_ShlGlobals+0x2B, or (+0x274 and +0x30), or +0x4D8: AddGoal(EnterPetDoor
    0x1A, 0x63, Empty, Empty, -1, -1, -1) (the adoption centre).  Else n = MapTraitToRange(2, 2,
    0xF) (<= 0 -> 1), m = 840 n; the cursor's still-frames count +0x3CC4 < m or not a multiple of m ->
    nothing; shl+0x2B or not shl+0x30 -> nothing; GetOtherSuitablePet (vslot 0x428) found and its
    active goal is Lonely 0x33 -> nothing; else percentChance(25) (one draw) -> EnterPetDoor, else
    Lonely (0x33, 0x63, Empty, Empty, -1, -1, -1).  The cursor's +0x3CC4 is mirrored
    into run.vars['cursorWiggles'] by tools/cursorsprite.py (HandleCursorWiggling 0x00533800)."""
    if getattr(b, 'f4904', -1) != -1:
        return
    shl = b.shl
    gm = b.gm
    b2b = b.shl_byte('b2B')
    if not (b2b or (getattr(shl, 'f274', 0) and b.shl_30()) or getattr(shl, 'f4D8', 0)):
        gm.add_goal(GM.GoalToken(GOAL_ENTER_PET_DOOR, 0x63, EMPTY, EMPTY, -1, -1, -1))
        return
    n = b.map_trait_to_range(2, 2, 0xF)
    if n <= 0:
        n = 1
    m = n * 0x348
    w = b.pet.run.vars.get('cursorWiggles', 0)
    if w < m or w % m != 0:
        return
    if b.shl_byte('b2B') or not b.shl_30():
        return
    other = b.get_other_suitable_pet()
    if other is not None and _active_goal_id(b, other) == GOAL_LONELY:
        return
    if b.percent_chance(0x19):
        gm.add_goal(GM.GoalToken(GOAL_ENTER_PET_DOOR, 0x63, EMPTY, EMPTY, -1, -1, -1))
    else:
        gm.add_goal(GM.GoalToken(GOAL_LONELY, 0x63, EMPTY, EMPTY, -1, -1, -1))


def _event_cursor_area_changed(b, t):
    """EventCursor case 0x32 (Area_Fullscreen::RealGoToArea 0x0052B0F2): ResetStack(0, 5),
    AddGoal(Emotional 0x19, 0x63, Empty, Empty, 0x203, 0, -1).  No draws here."""
    b.reset_stack(0, 5)
    b.gm.add_goal(GM.GoalToken(GOAL_EMOTIONAL, 0x63, EMPTY, EMPTY, 0x203, 0, -1))


def event_ingested(b, t):
    """PetSprite::EventIngested 0x0049E0B0 (vslot 0x7A4; IngestSprite pushes 0xA): DetachSprites(-1,
    0x29A), then sp1's SetShouldIBeDeleted(1) (vslot 0x6C: a toy's own, AlpoSprite's 0x00522760
    moves it to the Crib).  A sprite with no behaviour in the run (not a scene toy): an event."""
    b.detach_sprites(-1, 0x29A)
    sp = t.sp1
    run = b.pet.run
    beh = run.beh.get(sp.get('id')) if isinstance(sp, dict) else None
    if beh is not None:
        beh.set_should_i_be_deleted(run, sp)
    else:
        b.ev('ingested.setShouldIBeDeleted', 1)


def event_ledges_removed(b, t):
    """PetSprite::EventLedgesRemoved 0x0049E0D0 (vslot 0x7A8; event 0x3F): +0x496C (the ledge it
    is going to / on) set -> DeleteAllGoalsBeyondIndex(-1, 0), ResetStack(2, 5),
    SetGoalProcessing(0), DetachSprites(0x14, 0x29A), SupressNextAutoTransition, NewState(0xA).
    Else every slot i = 0..9 whose goal is BeOnLedge (5): DeleteGoal(i, 1) (slots move up while i
    goes on: the one after a deleted one is skipped)."""
    gm = b.gm
    if b.f496C is not None:
        gm.delete_all_goals_beyond_index(-1, False)
        b.reset_stack(2, 5)
        gm.set_goal_processing(False)
        b.detach_sprites(0x14, 0x29A)
        b.supress_next_auto_transition()
        b.new_state(ST_HELD)
        return
    for i in range(10):
        if gm.goals[i].goal == GOAL_BE_ON_LEDGE:
            gm.delete_goal(i, True)


def event_over_disciplined(b, t):
    """PetSprite::EventOverDisciplined 0x0049E840 (vslot 0x7B4; event 0x17): HandleOnLedge(t) ->
    nothing; else DeleteAllGoalsBeyondIndex(-1, 0), AddGoal(Emotional 0x19, 0x63, Empty, Empty,
    0x1F7, 0, 0).  No draws here."""
    if b.handle_on_ledge(t):
        return
    b.gm.delete_all_goals_beyond_index(-1, False)
    b.gm.add_goal(GM.GoalToken(GOAL_EMOTIONAL, 0x63, EMPTY, EMPTY, 0x1F7, 0, 0))


def _scary_adj(b, sp):
    """sp adj 0x24 > 0x32 or sp adj 2 == 3 (EventUnfamiliarSprite)."""
    return b.get_adj_value_of(sp, 0x24) > 0x32 or b.get_adj_value_of(sp, 2) == 3


def event_unfamiliar_sprite(b, t):
    """PetSprite::EventUnfamiliarSprite 0x0049F990 (vslot 0x7C4): g_ShlGlobals+0x30 == 0 ->
    nothing.  GetTraitValue2(this, 3) < 0x1E and percentChance(MapTraitToRange(3, 0x14, 0)) (the
    draw only then) and +0x4904 == -1 -> AddGoal(RunAwayFromSprite 0x52, sp2 the cursor ? 0x62 :
    0x4B, sp1, Empty, 0, -1, -1).  Else priority = sp1 adj 1 == 2 ? 0x63 : (sp2 the cursor ? 0x62 :
    0x4B); g = GetCurrentGoalOf(InvestigateSprite 0x30, NULL, NULL, priority); s = g and g's sp1
    and its adj 0x24 > 0x32 or adj 2 == 3; a = sp1 and the same of sp1; g and id != 0x14 and (not
    a or s) -> nothing; else AddGoal(InvestigateSprite 0x30, priority, sp1, Empty, -1, -1, -1)."""
    gm = b.gm
    if not b.shl_30():
        return
    cur = b.cursor_sprite
    if b.get_trait_value2(b.sprite, 3) < 0x1E \
            and b.percent_chance(b.map_trait_to_range(3, 0x14, 0)) \
            and getattr(b, 'f4904', -1) == -1:
        gm.add_goal(GM.GoalToken(GOAL_RUN_AWAY_FROM_SPRITE, 0x62 if t.sp2 is cur else 0x4B,
                                 t.sp1, EMPTY, 0, -1, -1))
        return
    if b.get_adj_value_of(t.sp1, 1) == 2:
        pri = 0x63
    else:
        pri = 0x62 if t.sp2 is cur else 0x4B
    g = gm.get_current_goal_of(GOAL_INVESTIGATE_SPRITE, None, None, pri)
    s = g is not None and g.sp1 is not None and _scary_adj(b, g.sp1)
    a = t.sp1 is not None and _scary_adj(b, t.sp1)
    if g is not None and t.id != 0x14 and (not a or s):
        return
    gm.add_goal(GM.GoalToken(GOAL_INVESTIGATE_SPRITE, pri, t.sp1, EMPTY, -1, -1, -1))


def event_discipline_toy(b, t):
    """PetSprite::EventDisciplineToy 0x0049DF40 (vslot 0x7A0; sp1 adj 0x12 == 100: the Water Spray
    Bottle, whose Sprite_Mist pushes (0xE, bottle, sprayer) on the pets it hits,
    tools/toybeh/Water_Spray_Bottle.py).  Only id 0xE: DetachSprites(0x32, 0x29A) (vslot 0x3A4),
    HandleDisciplined(sp1, sp2, 0) (vslot 0x8A8), HandleOnLedge(t) (vslot 0x788) -> nothing;
    AddGoal(Sprayed 0x5D, 0x64, sp1, sp2, 0x1D9, 1, -1); then g_BannerSprite's BEvent 15 (+0x21C0)
    copied to BannerAble::s_BEvent (tools/banner.py).  No draws of its own.
    The Pig overrides it (Pig.dog 0x10002570): no HandleDisciplined, no HandleOnLedge, and BEvent 14
    (+0x1F80)."""
    if t.id != 0xE:
        return
    pig = getattr(getattr(b.pet, 'drawer', None), 'breed', None) == 'Dogz/Pig'
    b.detach_sprites(0x32, 0x29A)
    if not pig:
        b.handle_disciplined(t.sp1, t.sp2, 0)
        if b.handle_on_ledge(t):
            return
    b.gm.add_goal(GM.GoalToken(GOAL_SPRAYED, 0x64, t.sp1, t.sp2, 0x1D9, 1, -1))
    BN.global_event(b.pet.run, 14 if pig else 15)


def event_watering_can(b, t):
    """PetSprite::EventWateringCan 0x0049FCF0 (vslot 0x7CC; sp1 adj 2 == 0x25, or a cat and 0x24):
    f = GetTraitValue2(this, 3) < 0x32 and percentChance(MapTraitToRange(3, 0x14, 0)) (the draw
    only then) - made for every event of such a sprite; only id 0xE (sprayed) goes on.  A cat, or
    f: the active goal Sprayed -> nothing; HandleDisciplined(sp1, sp2, 0), SetPetBiorhythm3(this,
    6, 0) (vslot 0x71C), DetachSprites(0x32, 0x29A), HandleOnLedge -> nothing; AddGoal(Sprayed
    0x5D, 0x64, sp1, sp2, 0x1D9, 1, -1).  A dog and not f: HandleOnLedge -> nothing; asleep
    (AreWeAsleep) -> EyesWideOpen, MakeVocalSound(0), DeleteGoal(0, 1); the active goal (read
    before) Emotional at 0x63, or its priority >= 0x64 -> nothing; a dog and percentChance(50) ->
    MapAndPlayPetSound(PickFrom5(0x34, 0x1D, 0x2D, 0x34, 0xF)); ua = percentChance(50) ?
    PickFrom5(0xB4, 0xAF, 0xB0, 0xB2, 0xB3) : percentChance(50) ? PickFrom5(0xBC, 0xB5, 0xB6,
    0xB7, 0xB8) : PickFrom5(0xBB, 0xAC, 0xC2, 0xC5, 0xC8); ResetStack(0, 5); AddGoal(Emotional
    0x19, 0x63, Empty, Empty, ua, 0, 0)."""
    gm = b.gm
    f = b.get_trait_value2(b.sprite, 3) < 0x32 and b.percent_chance(b.map_trait_to_range(3, 0x14, 0))
    act = gm.active_goal_token()
    if t.id != 0xE:
        return
    if b.get_adj_value(1) == 0 or f:
        if act.goal == GOAL_SPRAYED:
            return
        b.handle_disciplined(t.sp1, t.sp2, 0)
        b.set_pet_biorhythm3(6, 0)
        b.detach_sprites(0x32, 0x29A)
        if b.handle_on_ledge(t):
            return
        gm.add_goal(GM.GoalToken(GOAL_SPRAYED, 0x64, t.sp1, t.sp2, 0x1D9, 1, -1))
        return
    if b.handle_on_ledge(t):
        return
    if b.are_we_asleep():
        b.eyes_wide_open()
        b.make_vocal_sound(None, null=True)
        gm.delete_goal(0, True)
    if act.goal == GOAL_EMOTIONAL and act.priority == 0x63:
        return
    if act.priority >= 0x64:
        return
    if b.get_adj_value(1) == 1 and b.percent_chance(0x32):
        b.map_and_play_pet_sound(b.pick_from(0x34, 0x1D, 0x2D, 0x34, 0xF))
    if b.percent_chance(0x32):
        ua = b.pick_from(0xB4, 0xAF, 0xB0, 0xB2, 0xB3)
    elif b.percent_chance(0x32):
        ua = b.pick_from(0xBC, 0xB5, 0xB6, 0xB7, 0xB8)
    else:
        ua = b.pick_from(0xBB, 0xAC, 0xC2, 0xC5, 0xC8)
    b.reset_stack(0, 5)
    gm.add_goal(GM.GoalToken(GOAL_EMOTIONAL, 0x63, EMPTY, EMPTY, ua, 0, 0))


def event_aphrodisiac(b, t):
    """PetSprite::EventAphrodisiac 0x0049CBD0 (vslot 0x78C; HandleEvents calls it when sp1's adj
    0x11 (love) is set): n = sp1 GetAdjValue(0x11) (read first).  Id 0x11: GetIsAtBreedableAge
    (vslot 0x46C) -> SetPetBiorhythm3(this, 6, min(GetPetBiorhythm2(6) + 20, 50)),
    MapAndPlayPetSound(1).  Id 0xE: not of breedable age, or +0x4904 != -1 -> DetachSprites(-1,
    0x29A), HandleOnLedge(t) -> nothing, AddGoal(Emotional 0x19, 0x63, Empty, Empty, 0x198, 0, 0).
    Else n > 0: SetPetBiorhythm3(this, 6, max(GetPetBiorhythm2(6), n)), DetachSprites(0x32,
    0x29A), HandleOnLedge -> nothing, ResetStack(2, 5), AddGoal(Emotional, 0x63, Empty, Empty,
    0x199, 0, 0); n in (-2, 0] -> nothing; n <= -2: SetPetBiorhythm3(this, 6, 0),
    HandleDisciplined(sp1, sp2, 0), HandleOnLedge -> nothing, DetachSprites(0x32, 0x29A),
    AddGoal(Sprayed 0x5D, 100, sp1, sp2, 0x1D9, 1, -1).  Other ids: nothing.  No draws of its own."""
    n = b.get_adj_value_of(t.sp1, 0x11)
    gm = b.gm
    if t.id == 0x11:
        if not b.get_is_at_breedable_age():
            return
        b.set_pet_biorhythm3(6, min(b.get_pet_biorhythm2(6) + 0x14, 0x32))
        b.map_and_play_pet_sound(1)
        return
    if t.id != 0xE:
        return
    if not b.get_is_at_breedable_age() or getattr(b, 'f4904', -1) != -1:
        b.detach_sprites(-1, 0x29A)
        if b.handle_on_ledge(t):
            return
        gm.add_goal(GM.GoalToken(GOAL_EMOTIONAL, 0x63, EMPTY, EMPTY, 0x198, 0, 0))
        return
    if n > 0:
        b.set_pet_biorhythm3(6, max(b.get_pet_biorhythm2(6), n))
        b.detach_sprites(0x32, 0x29A)
        if b.handle_on_ledge(t):
            return
        b.reset_stack(2, 5)
        gm.add_goal(GM.GoalToken(GOAL_EMOTIONAL, 0x63, EMPTY, EMPTY, 0x199, 0, 0))
        return
    if n >= -1:
        return
    b.set_pet_biorhythm3(6, 0)
    b.handle_disciplined(t.sp1, t.sp2, 0)
    if b.handle_on_ledge(t):
        return
    b.detach_sprites(0x32, 0x29A)
    gm.add_goal(GM.GoalToken(GOAL_SPRAYED, 0x64, t.sp1, t.sp2, 0x1D9, 1, -1))


def event_medicine(b, t):
    """PetSprite::EventMedicine 0x0049E590 (vslot 0x7B0; sp1 adj 0x10 == 100: the Flea Spray
    Bottle, tools/toybeh/Flea_Spray_Bottle.py).  Only id 0xE.  sp1 adj 7 == 0x1A (flea medicine):
    VeterinaryHistory::Record('MFLE', GetPetBiorhythm2(5), 0x3C), SetPetBiorhythm3(this, 5, 0),
    biorhythm 3 += 0x14 (PetzInfo+0x9B0 +0x84, vslot 0x14); GetPetBiorhythm2(3) > 0x50 ->
    AddGoal(Sprayed 0x5D, 100, sp1, sp2, 0x1D9, 1, -1); then DetachSprites(-1, 0x29A) and
    AddGoal(Emotional 0x19, 0x63, Empty, Empty, 0x198, 0, 0).  Else adj 7 == 0x19: Record('MSCK',
    GetPetBiorhythm2(3), 0x3C), SetPetBiorhythm3(this, 3, 0).  No draws."""
    if t.id != 0xE:
        return
    k = b.get_adj_value_of(t.sp1, 7)
    gm = b.gm
    if k == 0x1A:
        b.vet_record('MFLE', b.get_pet_biorhythm2(5), 0x3C)
        b.set_pet_biorhythm3(5, 0)
        b.bio[3].increment(0x14)
        if b.get_pet_biorhythm2(3) > 0x50:
            gm.add_goal(GM.GoalToken(GOAL_SPRAYED, 0x64, t.sp1, t.sp2, 0x1D9, 1, -1))
        b.detach_sprites(-1, 0x29A)
        gm.add_goal(GM.GoalToken(GOAL_EMOTIONAL, 0x63, EMPTY, EMPTY, 0x198, 0, 0))
    elif k == 0x19:
        b.vet_record('MSCK', b.get_pet_biorhythm2(3), 0x3C)
        b.set_pet_biorhythm3(3, 0)


def event_camera(b, t):
    """PetSprite::EventCamera 0x0049D1D0 (vslot 0x794; HandleEvents id 0x30: the Petz Photo's
    PushEventToAllPetz(0x30, Empty, cursor)): big = GetTraitValue2(this, 9) > 0x32;
    percentChance(MapTraitToRange(2, 0x4B, 5)) (one draw), or else big and percentChance(80) (a
    second draw, only then) -> the active goal's priority (+0x38) <= 0x62 -> AddGoal(Emotional
    0x19, 0x62, Empty, Empty, 0x202, 0, -1)."""
    big = b.get_trait_value2(b.sprite, 9) > 0x32
    if not b.percent_chance(b.map_trait_to_range(2, 0x4B, 5)):
        if not big or not b.percent_chance(0x50):
            return
    if b.gm.active_goal_token().priority > 0x62:
        return
    b.gm.add_goal(GM.GoalToken(GOAL_EMOTIONAL, 0x62, EMPTY, EMPTY, 0x202, 0, -1))


EVENT_HANDLERS = {
    'EventAphrodisiac': event_aphrodisiac,
    'EventCamera': event_camera,
    'EventMedicine': event_medicine,
    'EventDisciplineToy': event_discipline_toy,
    'EventIngested': event_ingested,
    'EventLedgesRemoved': event_ledges_removed,
    'EventOverDisciplined': event_over_disciplined,
    'EventUnfamiliarSprite': event_unfamiliar_sprite,
    'EventWateringCan': event_watering_can,
}


# --------------------------------------------------------------------------------------------
# States

def state_sprayed(b, enter, exit_):
    """StateSprayed::Execute 0x00512B60 (state 0x40).  Enter: SetGoalProcessing(0), ResetStack(2,
    5), SupressNextAutoTransition, +0x4B78 = 0, SetHeadTracking(1, +0x4B20, 0, 0x9C4, 0),
    PushUAction(+0x4B34); then on as a tick.  Exit: the GoalManager's processing flag (+0x20) off
    -> SetGoalProcessing(1); DefuzzPet; return.  Tick: byte +0x4B98: n = +0x4B78 < 9 -> fuzz = n <=
    3 ? ftol(n * 3.3333333f) : 10 - ftol((n - 3) * 1.6666666f) (0 3 6 9 9 7 6 4 2) on every line
    (SetExtraFuzz), +0x4B78 += 1; n == 9 -> DefuzzPet (every tick from then).  +0x4B78 == 5 ->
    DetachSprites(100, 0x29A).  PopScript: not popped and its result & 1 -> SetGoalProcessing(1)
    (GoalSprayed's +0x138 = 1: the goal is deleted).  No draws."""
    if enter:
        b.gm.set_goal_processing(False)
        b.reset_stack(2, 5)
        b.supress_next_auto_transition()
        b.f4B78 = 0
        b.set_head_tracking(1, b.f4B20, 0, 0x9C4, 0)
        b.push_uaction(b.f4B34)
    if exit_:
        if not b.gm.processing:
            b.gm.set_goal_processing(True)
        b.defuzz_pet()
        return
    if b.f4B98:
        n = b.f4B78
        if n < 9:
            if n <= 3:
                fz = PS.ftol(float(n) * 3.3333332538604736)
            else:
                fz = 10 - PS.ftol(float(n - 3) * 1.6666666269302368)
            b.set_extra_fuzz(fz)
            b.f4B78 = n + 1
        elif n == 9:
            b.defuzz_pet()
    if b.f4B78 == 5:
        b.detach_sprites(100, 0x29A)
    popped, r = b.pop_script()
    if not popped and r & 1:
        b.gm.set_goal_processing(True)


def _map_0_to_100_to_range(v, a, c):
    """CharacterSprite::Map0To100ToRange 0x00531B20 (static cdecl)(v, a, c): c > a -> a +
    ftol((c - a) * (v * 0.01)); else c + ftol((a - c) * (1 - v * 0.01))."""
    if c > a:
        return int(float(c - a) * (v * 0.01)) + a
    return int(float(a - c) * (1.0 - v * 0.01)) + c


def _potato_grab_release(b, shl):
    """StatePotatoBug 0x0051316F..0x00513363: the user lets go of the rolled-up pet (GetGrabbing ==
    the cursor, neither button down): SetGrabbing(NULL, 0); +0x4B9C = (rounded |cursor move|) / 2
    (C division; the move = g_ShlGlobals +0x2F8/+0x2FC - +0x300/+0x304); +0x4BA0 =
    PtToPtAngle(+0x300, +0x2F8) (0x7FFF -> 0).  Thrown above the horizon (the old draw rect's top
    < GetHorizonAt((L, T))): byte +0x4B9A = 1, +0x4B9C = max(+0x4B9C, 50), +0x4BA0 =
    Map0To100ToRange(|a % 100|, 0, 30) * sign(a) (a < 0 -> -1, else 1).  Then ResetStack(2, 5),
    SupressNextAutoTransition, PushCatLayeredAction(0x414, 1, 0), (0x583, 1, 2), PushUAction(0x1E4).
    -> the old draw rect's (L, T) (the horizon point)."""
    import locomote
    r = b.sprite_rect(b.sprite)
    pt0 = (r[0], r[1])
    if b.get_grabbing() == b.cursor_sprite and not shl.b2DA and not shl.b2D0:
        b.set_grabbing(None, 0)
        dx, dy = shl.f2F8 - shl.f300, shl.f2FC - shl.f304
        d = locomote.round_dist(dx, dy)
        b.f4B9C = GM.c_div(abs(d), 2)
        a = locomote.pt_to_pt_angle((shl.f300, shl.f304), (shl.f2F8, shl.f2FC))
        b.f4BA0 = 0 if a == 0x7FFF else a
        if pt0[1] < b.area_horizon_at(*pt0):
            b.f4B9A = 1
            if b.f4B9C < 0x32:
                b.f4B9C = 0x32
            a = b.f4BA0
            sign = -1 if a < 0 else 1
            b.f4BA0 = _map_0_to_100_to_range(abs(GM.c_rem(a, 100)), 0, 0x1E) * sign
        b.reset_stack(2, 5)
        b.supress_next_auto_transition()
        b.push_cat_layered_action(0x414, 1, 0)
        b.push_cat_layered_action(0x583, 1, 2)
        b.push_uaction(0x1E4)
    return pt0


def _potato_roll(b):
    """StatePotatoBug's rolling tick (byte +0x4B98 set; 0x00513076..0x005137E2), not counting the
    script-end part.  Draws: a bounce with layer 0 idle -> crand(100) < 40 -> PickFrom2; every
    third tick BumpAnyToys' own."""
    import locomote
    import fdlibm
    shl = b.shl
    cur = b.cursor_sprite
    # the user grabs it: a new left or right press on the pet's draw rect, the cursor holding nothing
    if (shl.b2DA and not shl.b2DB) or (shl.b2D0 and not shl.b2D1):
        if b.get_what_this_sprite_is_holding1(cur) is None:
            if locomote.pt_in_rect(b.get_sprite_location1(cur), b.sprite_rect(b.sprite)):
                b.set_grabbing(cur, 0)
                b.f4B9C = 0
                b.reset_stack(2, 5)
                b.supress_next_auto_transition()
                b.push_uaction(0x1E4)
                b.push_cat_layered_action(0x583, 1, 2)
                b.push_cat_layered_action(0x414, 1, 0)
    pt0 = _potato_grab_release(b, shl)
    # 0x00513363: move along +0x4BA0 by +0x4B9C, bounce off the screen edges and the horizon
    lx, ly = b.get_sprite_location1(b.sprite)
    L, T, R, B = b.sprite_rect(b.sprite)
    lx, ly = locomote.project_point((lx, ly), b.f4BA0, b.f4B9C)
    b.alpo_set_draw_point(lx, ly)                               # vslot 0x38
    stop = False
    bounce = False
    sL, sT, sR, sB = b.screen()                                 # g_ShlGlobals+0x2AC
    if L < sL:
        lx += 2 * (sL - L)
        a = b.f4BA0
        b.f4BA0 = a if a <= 0 else -a
        if b.f4B9C <= 0:
            stop = True
        bounce = True
    elif R > sR:
        lx += 2 * (sR - R)
        a = b.f4BA0
        b.f4BA0 = a if a >= 0 else -a
        if b.f4B9C <= 0:
            stop = True
        bounce = True
    else:
        h = b.area_horizon_at(*pt0)
        if T < h and not b.f4B9A and b.get_grabbing() is None:
            ly += 2 * (b.area_horizon_at(*pt0) - T)
            a = b.f4BA0
            if a > 0x40 or a < -0x40:
                b.f4BA0 = normalize_angle(0x80 - a)
                bounce = True
            if b.f4B9C <= 0:
                stop = True
        elif B > sB:
            a = b.f4BA0
            if -0x40 < a < 0x40:
                b.f4BA0 = normalize_angle(0x80 - a)
                bounce = True
            if b.f4B9C <= 0:
                stop = True
    if b.f4B9A and T > b.area_horizon_at(*pt0):
        b.f4B9A = 0
    if bounce:
        v = b.f4B9C
        if v > 0:
            b.f4B9C = v - abs(GM.c_div(0x32 - v, 3))
        b.push_cat_layered_action(0x5B9, 1, 2)
        if not b.vm.layered_frames_remaining(0) and crand(b.rng, 100) < 0x28:
            b.push_cat_layered_action(b.pick_from2(0x5B0, 0x412), 1, 0)
    b.alpo_set_draw_point(lx, ly)
    v = b.f4B9C
    if v > 0:
        if v < 0x23:
            v -= 3
        b.f4B9C = v - 1
        if stop:
            b.f4B9C = 1
    # every third tick, still rolling and not held: bump toys and the other pet
    if GM.c_rem(b.f3E20, 3) == 0 and b.get_grabbing() != cur and b.f4B9C > 0:
        b.bump_any_toys()                                       # vslot 0x530
        other = b.get_other_suitable_pet()                      # vslot 0x428 (&sp, -1)
        if other is not None:
            bpt = b.get_ball_point(b.sprite, b.map_from_uball(0xF))   # vslots 0xE8, 0xF8
            if not b.am_i_a_child_to_you(other) and locomote.pt_in_rect(bpt, b.sprite_rect(other)):
                b.push_event_to(other, 0x26, EMPTY, b.sprite)   # other vslot 0x77C
    # the roll's tilt: drift targets from the heading ([0x00642E28] = pi, [0x00642E18] = pi/2,
    # static initializers 0x00512570 / 0x00512590)
    ang = 3.141592653589793 * 0.0078125 * b.f4BA0 + 1.5707963267948966
    c = -fdlibm.cos(ang)
    sn = fdlibm.sin(ang)
    sp = b.f4B9C
    if 0x14 < sp < 0x4B:
        sp = 0x4B
    b.ev('fudger.setDriftTarget', 0x1E0, int(float(sp) * c * 0.5))
    b.ev('fudger.setDriftTarget', 0x350, int(float(sp) * sn * 0.5))


def _potato_curled(b):
    """StatePotatoBug's tick before it rolls (0x005137E7..0x005138C6): the draw rect kept inside the
    screen (g_ShlGlobals+0x2AC..+0x2B8) and below the horizon, +0x4B9C = 0 whenever it is moved,
    SetDrawRect (vslot 0x2C).  PORT: the horizon point is an uninitialised local in the original
    ([esp+0x18]); the draw rect's (L, T) here (what the rolling tick passes)."""
    sL, sT, sR, sB = b.screen()                                 # g_ShlGlobals+0x2AC
    L, T, R, B = b.sprite_rect(b.sprite)
    if L < sL:
        d = sL - L
        b.f4B9C = 0
        L += d
        R += d
    if R > sR:
        d = sR - R
        b.f4B9C = 0
        L += d
        R += d
    pt = (L, T)
    if T < b.area_horizon_at(*pt):
        d = b.area_horizon_at(*pt) - T
        b.f4B9C = 0
        T += d
        B += d
    if B > sB:
        d = sB - B
        T += d
        B += d
        b.f4B9C = 0
    b.set_draw_rect([L, T, R, B])


def state_potato_bug(b, enter, exit_):
    """StatePotatoBug::Execute 0x00512F50 (state 0x41; PotatoBug2 sets +0x4B34 the UAction, +0x4B9C
    the speed).  Enter: +0x4BA0 = GetSpriteRotation1(this) (the heading), bytes +0x4B98 (rolling)
    = +0x4B99 = +0x4B9A (thrown up) = 0, byte +0x214 (Fudger +0x1E0's +0x34) = 0, byte +0x384
    (Fudger +0x350's) = 0, EyesClosed, PushCatLayeredAction(PickFrom2(0x5B1, 0x412), 1, 0) (one
    draw), PushUAction(+0x4B34), DecrementTraitValue3(this, 3, 60) (vslot 0x420, CharacterSprite's
    `ret 0xC`: nothing); then on as a tick.  Exit: byte +0x214 = 1, Fudger +0x1E0
    SetDriftTarget(0), +0x350 SetDriftTarget(0) and SetAimTarget(0), SetGrabbing(NULL, 0).
    Tick: PopScript (popped -> return); rolling: _potato_roll, else _potato_curled.  Script end:
    crand(100) < 3 -> SetPlanStepStatus(3) (vslot 0x5C) and return; else +0x4B98 = 1; +0x4B9C <=
    0 -> +0x4B9C = 0, PushUAction(0x1E3); else PushCatLayeredAction(0x583, 1, 2),
    PushUAction(0x1E4); PopScript (its result unused)."""
    if enter:
        b.f4BA0 = b.get_sprite_rotation1(b.sprite)
        b.f4B98 = 0
        b.f4B99 = 0
        b.f4B9A = 0
        b.vm.f214 = 0                                           # byte +0x214
        b.ev('fudger.setAimOff', 0x350, 0)                      # byte +0x384
        b.ev('eyes', 'closed')                                  # vslot 0x3C0 EyesClosed
        b.push_cat_layered_action(b.pick_from2(0x5B1, 0x412), 1, 0)
        b.push_uaction(b.f4B34)
    if exit_:
        b.vm.f214 = 1
        b.ev('fudger.setDriftTarget', 0x1E0, 0)
        b.ev('fudger.setDriftTarget', 0x350, 0)
        b.ev('fudger.setAimTarget', 0x350, 0)
        b.set_grabbing(None, 0)
        return
    popped, res = b.pop_script()
    if popped:
        return
    if b.f4B98:
        _potato_roll(b)
    else:
        _potato_curled(b)
    if not res & 1:
        return
    if crand(b.rng, 100) < 3:
        b.gm.set_plan_step_status(3)
        return
    b.f4B98 = 1
    if b.f4B9C <= 0:
        b.f4B9C = 0
        b.push_uaction(0x1E3)
    else:
        b.push_cat_layered_action(0x583, 1, 2)
        b.push_uaction(0x1E4)
    b.pop_script()


def state_cat_jump_to_ceiling(b, enter, exit_):
    """StateCatJumpToCeiling::Execute 0x00512710 (state 0x32; JumpToCeiling1).  Enter: byte +0x4B7C
    = 0, +0x4B78 = 0, ResetStack(1, 5), SetHeadTracking(0, +0x4B20, 0, 0x7D0, 0), byte +0x3048 = 1
    (the reverse head track), EyesSad (vslot 0x3C8), ResetStack(2, 5), SupressNextAutoTransition;
    x = GetSpriteLocation1(this).x, top = g_ShlGlobals+0x2B0 (the screen's top); +0x3CD4 = the
    rotation (vslot 0x378) <= 0 ? -0x40 : 0x40; PushScriptElements(AlignFudgeBallToPtSetup 0,
    +0x3CD4; AlignBallToPtSetup MapFromUBall(6), x, top); PushUAction(0x96); then on as a tick.
    Exit: +0x3048 = 0, LookForward; return.  Tick: +0x4B7C (up) and +0x4B20 set: the rounded
    distance from it (GetSpriteLocation1 both) < +0x3E08 -> SetPlanStepStatus(4) and return.
    PopScript: popped, or the result's bit 0 clear -> return.  The script ended: not up yet ->
    h = GetBallPoint(MapFromUBall(6)).y - top; h > 0 -> SetDrawPoint(GetDrawPoint() - (0, h))
    (the paw put on the ceiling).  +0x4B78 += 1, +0x4B7C = 1; +0x4B78 > 3 and crand(100) < 20 ->
    SetPlanStepStatus(3) and return.  crand(100) < 30 -> MapAndPlayPetSound(0x16); rotation ==
    0x40 and crand(100) < 20 (the draw only then) -> PushUAction(0x97), else PushUAction(0x98);
    PopScript again (its result unread).  Draws: 1 to 3 a script end."""
    vm = b.vm
    if enter:
        b.f4B7C = 0
        b.f4B78 = 0
        b.reset_stack(1, 5)
        b.set_head_tracking(0, b.f4B20, 0, 0x7D0, 0)
        vm.reverse_head_track = 1
        b.eyes_sad()
        b.reset_stack(2, 5)
        b.supress_next_auto_transition()
        x = b.get_sprite_location1(b.sprite)[0]
        top = b.screen()[1]
        b.f3CD4 = -0x40 if b.get_sprite_rotation1(b.sprite) <= 0 else 0x40
        vm.push_script_elements(GL.V_ALIGN_FUDGE_BALL_TO_PT_SETUP, 0, b.f3CD4, GE.END)
        vm.push_script_elements(GE.V_ALIGN_BALL_TO_PT_SETUP, b.map_from_uball(6), x, top, GE.END)
        b.push_uaction(0x96)
    if exit_:
        vm.reverse_head_track = 0
        b.look_forward()
        return
    if b.f4B7C and b.f4B20 is not None:
        x0, y0 = b.get_sprite_location1(b.sprite)
        x1, y1 = b.get_sprite_location1(b.f4B20)
        if GE.round_dist(x0 - x1, y0 - y1) < b.f3E08:
            b.set_plan_step_status(4)
            return
    popped, r = b.pop_script()
    if popped or not r & 1:
        return
    if not b.f4B7C:
        top = b.screen()[1]
        bx, by = b.get_ball_point(b.sprite, b.map_from_uball(6))
        h = by - top
        if h > 0:
            dx, dy = b.get_draw_point()
            b.alpo_set_draw_point(dx, dy - h)
    b.f4B78 += 1
    b.f4B7C = 1
    if b.f4B78 > 3 and crand(b.rng, 100) < 0x14:
        b.set_plan_step_status(3)
        return
    if crand(b.rng, 100) < 0x1E:
        b.map_and_play_pet_sound(0x16)
    if b.get_sprite_rotation1(b.sprite) == 0x40 and crand(b.rng, 100) < 0x14:
        b.push_uaction(0x97)
    else:
        b.push_uaction(0x98)
    b.pop_script()


STATES = {ST_SPRAYED: state_sprayed, ST_POTATO_BUG: state_potato_bug,
          ST_CAT_JUMP_TO_CEILING: state_cat_jump_to_ceiling}


# --------------------------------------------------------------------------------------------
# Plans

def plan_run_away_from_sprite(b, pt):
    """PlanRunAwayFromSprite::Execute 0x00503E00 (plan 0x4D, table 0x005041D8).  Status 0: status
    1; sp1 held by this pet (GetSpriteHoldingSprite1) -> DetachSprites(-1, 0x29A).  0.0: +0xB8 =
    a dog ? 1 : PickFrom3(0x1D, 0x1C, 1); within 2 x +0x3E08 of sp1 -> step 1; crand(100) < 70 ->
    step 1; else PlayUAction4(0x1DC, 0, sp1, sp2, 1).  0.1: within 2 x +0x3E08 -> ResetStack(1,
    5), step 1.  1.0: ResetLocomoteVariables0, p = TargetACornerToAvoidSprite(sp1), +0x3DE8 = sp1,
    +0x3D88 = 8, +0x3D84 = a28 and a dog ? 0x21 : 0x16, ResetStack(0, 5), LocomoteToPoint2(p),
    PushUAction(0x60).  1.1: +0x40 > 1 and +0x3D84 == 0x21 -> +0x3D84 = 0x16, a28 = 0.  2.0: a28 =
    0, WaitAndWatchSprite3(sp1, +0xB8, 0).  2.1: within 2 x +0x3E08 -> ResetStack(0, 5), step 0.
    2.2: step 2.  Tail (plan unchanged): phase 1: sp1 in a container -> reward + success; +0x3C >
    10 and not (sp1 a pet whose active goal is ChaseSprite 0xE) -> reward + success; phase 2 ->
    status 5 + UpdatePlan; 3 -> PlanFailure."""
    rng = b.rng
    gm = b.gm
    before = pt.plan
    dog = b.get_adj_value(1) == 1
    if pt.status == 0:
        pt.status = 1
        if b.get_sprite_holding_sprite1(pt.sp1) is b.sprite:
            b.detach_sprites(-1, 0x29A)
    s = pt.step
    if s == 0:
        pt.fB8 = 1 if dog else pick_from3(b, 0x1D, 0x1C, 1)
        if b.get_distance_to_sprite1(pt.sp1) < 2 * b.f3E08:
            gm.setup_go_to_step(pt, 4)
            return
        if crand(rng, 100) < 0x46:
            gm.setup_go_to_step(pt, 4)
            return
        b.play_uaction4(0x1DC, 0, pt.sp1, pt.sp2, True)
    elif s == 1:
        if b.get_distance_to_sprite1(pt.sp1) < 2 * b.f3E08:
            b.reset_stack(1, 5)
            gm.setup_go_to_step(pt, 4)
            return
    elif s == 4:
        b.reset_locomote_variables0()
        x, y = b.target_a_corner_to_avoid_sprite(pt.sp1)
        b.f3DE8 = pt.sp1                                   # XTSmartPtr +0x3DDC
        b.f3D88 = 8
        b.f3D84 = 0x21 if pt.a28 != 0 and dog else 0x16
        b.reset_stack(0, 5)
        b.locomote_to_point2(x, y)
        b.push_uaction(0x60)
    elif s == 5:
        if pt.step_ticks14 > 1 and b.f3D84 == 0x21:
            b.f3D84 = 0x16
            pt.a28 = 0
    elif s == 8:
        pt.a28 = 0
        b.wait_and_watch_sprite3(pt.sp1, pt.fB8, 0)
    elif s == 9:
        if b.get_distance_to_sprite1(pt.sp1) < 2 * b.f3E08:
            b.reset_stack(0, 5)
            gm.setup_go_to_step(pt, 0)
            return
    elif s == 0xA:
        gm.setup_go_to_step(pt, 8)
        return
    if before != pt.plan:
        return
    if GM.c_rem(pt.step, 4) == 1:
        if b.is_sprite_in_container1(pt.sp1):
            _reward_and_succeed(b)
            return
        if pt.ticks14 > 10:
            if not (b.is_this_a_pet(pt.sp1) and _active_goal_id(b, pt.sp1) == GOAL_CHASE_SPRITE):
                _reward_and_succeed(b)
                return
    _plan_tail(b, pt, before)


def plan_hide_behind_sprite(b, pt):
    """PlanHideBehindSprite::Execute 0x004FA0B0 (plan 0x27, table 0x004FA394; sp1 the scary sprite,
    the case is what it hides behind).  Status 0: status 1, +0x60 = rand2(15, 30).  0.0:
    ResetLocomoteVariables0; +0xB8 = a dog ? 1 : PickFrom3(0x1D, 0x1B, 1); +0x3DE8 = sp1; +0x3D88
    = 8; +0x3D84 = a28 == 1 and a dog ? 0x21 : 0x16; byte +0x3D79 = 1; +0x3F08 (XTSmartPtr
    +0x3EFC) = g_Case; +0x3B70 = -30000; +0x3D70 = 2; LocomoteToSprite1(+0x3F08); ResetStack(1, 5);
    PushUAction(0x60).  0.1: as RunAwayFromSprite's 1.1.  1.0: goto (+0x4C) = 0,
    WaitAndWatchSprite3(sp1, +0xB8, 0).  1.1: not overlapping +0x3F08 -> step 0.  2.0: +0x3C >=
    +0x60 -> reward + success; else step 1.  Tail: phase 1: sp1 in a container -> reward +
    success; sp1's +0x3B70 == -30000 -> PlanFailure; phase 2 / 3 as usual."""
    gm = b.gm
    before = pt.plan
    dog = b.get_adj_value(1) == 1
    if pt.status == 0:
        pt.status = 1
        pt.f60 = GM.rand2(b, 0xF, 0x1E)
    s = pt.step
    if s == 0:
        b.reset_locomote_variables0()
        pt.fB8 = 1 if dog else pick_from3(b, 0x1D, 0x1B, 1)
        b.f3DE8 = pt.sp1
        b.f3D88 = 8
        b.f3D84 = 0x21 if pt.a28 == 1 and dog else 0x16
        b.f3D79 = 1
        b.f3F08 = b.case_sprite()
        b.set_z(Z_HIDDEN)
        b.f3D70 = 2
        b.locomote_to_sprite1(b.f3F08)
        b.reset_stack(1, 5)
        b.push_uaction(0x60)
    elif s == 1:
        if pt.step_ticks14 > 1 and b.f3D84 == 0x21:
            b.f3D84 = 0x16
            pt.a28 = 0
    elif s == 4:
        pt.goto = 0
        b.wait_and_watch_sprite3(pt.sp1, pt.fB8, 0)
    elif s == 5:
        if not b.am_i_overlapping_with_sprite1(b.f3F08):
            gm.setup_go_to_step(pt, 0)
            return
    elif s == 8:
        if pt.ticks14 >= pt.f60:
            _reward_and_succeed(b)
            return
        gm.setup_go_to_step(pt, 4)
        return
    if before != pt.plan:
        return
    if GM.c_rem(pt.step, 4) == 1:
        if b.is_sprite_in_container1(pt.sp1):
            _reward_and_succeed(b)
            return
        if _z_bias(b, pt.sp1) == Z_HIDDEN:
            gm.plan_failure()
            return
    _plan_tail(b, pt, before)


def plan_sprayed(b, pt):
    """PlanSprayed::Execute 0x00507380 (plan 0x59).  Status 0: status 1; byte +0x3E39 = 0, = 1 when
    PickState(GetSpriteAttitude(0x25)) == 2.  0.0: BeSprayedBySprite3(sp1, a28, a2c != 0).  1.0:
    reward + success.  Standard tail."""
    before = pt.plan
    if pt.status == 0:
        pt.status = 1
        b.f3E39 = 0
        if b.pick_sprite_attitude_state(0x25) == 2:
            b.f3E39 = 1
    s = pt.step
    if s == 0:
        b.be_sprayed_by_sprite3(pt.sp1, pt.a28, pt.a2c != 0)
    elif s == 4:
        _reward_and_succeed(b)
        return
    _plan_tail(b, pt, before)


def plan_emotional(b, pt):
    """PlanEmotional::Execute 0x004F6D50 (plan 0x1A, table 0x004F7078; a28 the UAction, a2c turn
    first, a30 the eyes).  Status 0: status 1; a30 == 1 -> EyesMean, a30 == 0 -> EyesSad.  0.0:
    target = sp1 Empty ? rand2(-10, 10) : NormalizeAngle(GetAngleBetweenSprites2(this, sp1) +
    0x80) (away from it); |target - rotation| < 25 or a2c == 0 -> step 1; else
    BounceToRotation1(target) and, sp1 not Empty and the plan unchanged, LookAtSprite1(sp1).  0.3:
    +0x40 > 10 -> PlanFailure, else step 0.  1.0: ua = a28; 0x1F1: sp1 a pet -> the active goal's
    a28 = a cat, sp1 a cat and crand(100) < 80 ? (GetPetBiorhythm2(sp1, 8) > 20 ? 0xB : 0x6C) :
    0x6C, a2c = 1; sp1 not a pet -> t = MapTraitToRange(1, 0x50, 0xA), crand(100) < t, a dog and
    sp1 not the cursor -> its a28 = 9.  0x1F4: sp1 not a pet and crand(100) < 75 -> its a28 = 8.
    PlayUAction4(ua, 0, sp1, sp2, 1).  2.0: reward + success.  Standard tail."""
    rng = b.rng
    gm = b.gm
    before = pt.plan
    if pt.status == 0:
        pt.status = 1
        if pt.a30 == 1:
            b.eyes_mean()
        elif pt.a30 == 0:
            b.eyes_sad()
    s = pt.step
    if s == 0:
        if pt.sp1 is EMPTY:
            target = GM.rand2(b, -10, 10)
        else:
            target = normalize_angle(b.get_angle_between_sprites2(b.sprite, pt.sp1) + 0x80)
        if abs(target - b.get_sprite_rotation1(b.sprite)) < 0x19 or pt.a2c == 0:
            gm.setup_go_to_step(pt, 4)
            return
        b.bounce_to_rotation1(target)
        if pt.sp1 is not EMPTY:
            if before != pt.plan:
                return
            b.look_at_sprite1(pt.sp1)
    elif s == 3:
        if pt.step_ticks14 > 10:
            gm.plan_failure()
            return
        gm.setup_go_to_step(pt, 0)
        return
    elif s == 4:
        ua = pt.a28
        sp1 = pt.sp1
        if ua == 0x1F1:
            if b.is_this_a_pet(sp1):
                act = gm.active_goal_token()
                if b.get_adj_value(1) == 0 and b.get_adj_value_of(sp1, 1) == 0 \
                        and crand(rng, 100) < 0x50:
                    act.a28 = 0xB if b.get_pet_biorhythm_of(sp1, 8) > 0x14 else 0x6C
                else:
                    act.a28 = 0x6C
                act.a2c = 1
            else:
                t = b.map_trait_to_range(1, 0x50, 0xA)
                if crand(rng, 100) < t and b.get_adj_value(1) == 1 and sp1 is not b.cursor_sprite:
                    gm.active_goal_token().a28 = 9
        elif ua == 0x1F4:
            if not b.is_this_a_pet(sp1) and crand(rng, 100) < 0x4B:
                gm.active_goal_token().a28 = 8                   # (+ a DebugLog line)
        b.play_uaction4(ua, 0, sp1, pt.sp2, True)
    elif s == 8:
        _reward_and_succeed(b)
        return
    _plan_tail(b, pt, before)


def plan_insanity(b, pt):
    """PlanInsanity::Execute 0x004FA8F0 (plan 0x2A; byte table 0x004FACF4, dword table 0x004FACD0;
    a30 1 = the second round).  Status 0: +0x6C = 0, status 1; a30 == 1 -> step 8; crand(100) < 50
    -> +0x6C = 1, step 4.  0.0: PlayUAction4(0x1E6, 0, sp1, sp2, 1).  1.0: reward + success.  4.0:
    crand(100) < 20 -> +0x6C = 0; the screen walk.  4.1: +0x40 > 7 -> reward + success.  5.0:
    PlayUAction4(0x1F7, ...).  6.0: crand(100) < 40 -> +0x6C = 0; the walk.  7.0: +0x6C = 0; the
    walk.  8.0: PlayUAction4(0x1E5, ...).  Tail (plan unchanged): phase 2: step > 0x10, +0x6C == 0
    and a30 == 0 -> step 1; step < 0x1C -> status 5 + UpdatePlan; else reward + success.  Phase 3 ->
    PlanFailure."""
    rng = b.rng
    gm = b.gm
    before = pt.plan
    if pt.status == 0:
        pt.f6C = 0
        pt.status = 1
        if pt.a30 == 1:
            gm.setup_go_to_step(pt, 0x20)
            return
        if crand(rng, 100) < 0x32:
            pt.f6C = 1
            gm.setup_go_to_step(pt, 0x10)
            return
    s = pt.step
    if s == 0:
        b.play_uaction4(0x1E6, 0, pt.sp1, pt.sp2, True)
    elif s == 4:
        _reward_and_succeed(b)
        return
    elif s == 0x10:
        if crand(rng, 100) < 0x14:
            pt.f6C = 0
        _screen_walk(b)
    elif s == 0x11:
        if pt.step_ticks14 > 7:
            _reward_and_succeed(b)
            return
    elif s == 0x14:
        b.play_uaction4(0x1F7, 0, pt.sp1, pt.sp2, True)
    elif s == 0x18:
        if crand(rng, 100) < 0x28:
            pt.f6C = 0
        _screen_walk(b)
    elif s == 0x1C:
        pt.f6C = 0
        _screen_walk(b)
    elif s == 0x20:
        b.play_uaction4(0x1E5, 0, pt.sp1, pt.sp2, True)
    if before != pt.plan:
        return
    ph = GM.c_rem(pt.step, 4)
    if ph == 2:
        if pt.step > 0x10 and pt.f6C == 0 and pt.a30 == 0:
            gm.setup_go_to_step(pt, 4)
            return
        if pt.step < 0x1C:
            pt.status = 5
            gm.update_plan(pt)
        else:
            _reward_and_succeed(b)
    elif ph == 3:
        gm.plan_failure()


def _knock_toy_out_of_case(b):
    """PlanBounceOffShelf 15.0's shelf part (0x004F22FC..0x004F24BF): only when the active goal is
    Insanity (0x2F) and not IsShelfMinimized0: knock_case_toy."""
    if b.gm.active_goal_token().goal == GOAL_INSANITY and not b.is_shelf_minimized():
        knock_case_toy(b)


def knock_case_toy(b):
    """The loop of PlanBounceOffShelf 15.0 (0x004F22FC) and of KnockRandomToyOffShelf (0x0051D5A2;
    there the 90 is vslot 0x2BC percentChance's, the same draw).  GetAllToys(1, NULL, list, 1, 0) (vslot 0x388); for
    each entry while none was knocked out: crand(100) < 90 (a draw per toy until one passes both
    tests) and its host (dynamic_cast<AlpoSprite>(+0x3B68)) is g_Case and still not minimized ->
    Oberon::MoveAlpoToHere(toy, -1); vx = PickFrom2(rand2(-50, -35), rand2(35, 50)), vy the same
    (each: rand2(35, 50) drawn first, then rand2(-50, -35), then PickFrom2's draw); toy vslot 0x29C
    SetVelocity(vx, vy) and vslot 0x278 SetUsed(this pet) (tools/goalexec.py set_sprite_velocity /
    set_used)."""
    import locomote
    case = b.case_sprite()
    for t in b.get_all_toys(None, True, True):
        if crand(b.rng, 100) >= 0x5A:
            continue
        if case is None or b.host_alpo_of(t) is not case or b.is_shelf_minimized():
            continue
        b.move_sprite_to_here(t)
        hi = GM.rand2(b, 0x23, 0x32)
        lo = GM.rand2(b, -0x32, -0x23)
        vx = locomote.pick_from2(b, lo, hi)
        hi = GM.rand2(b, 0x23, 0x32)
        lo = GM.rand2(b, -0x32, -0x23)
        vy = locomote.pick_from2(b, lo, hi)
        b.set_sprite_velocity(t, vx, vy)                       # toy vslot 0x29C
        b.set_used(t)                                           # toy vslot 0x278 SetUsed(pet)
        return


def plan_jump_to_ceiling(b, pt):
    """PlanJumpToCeiling::Execute 0x004FBAF0 (plan 0x2D): status 0 -> 1.  0.0: JumpToCeiling1(sp1)
    (vslot 0x688).  1.0: HandleRewarded(the active goal's sp1, Empty, 1, 0) + PlanSuccess, return.
    Then the plan tail (2: status 5 + UpdatePlan; 3: PlanFailure).  No draws."""
    before = pt.plan
    if pt.status == 0:
        pt.status = 1
    if pt.step == 0:
        b.jump_to_ceiling1(pt.sp1)
    elif pt.step == 4:
        _reward_and_succeed(b)
        return
    _plan_tail(b, pt, before)


def plan_bounce_off_shelf(b, pt):
    """PlanBounceOffShelf::Execute 0x004F20F0 (plan 8; table 0x004F25F0 over step - 0x38: 14.0 ..
    16.0; the dogs' Insanity plan in a playscene, and 20 % of the cats').  Status 0: status 1, byte
    +0x6C = GetOverallEmotionValue(6) > 50 (not read here), step 14.0 (no tail).
     14.0 not IsShelfHere0 -> PlanFailure.  ResetLocomoteVariables0, byte +0x3D75 = 0, +0x3D7C =
          -1, byte +0x3D76 = 1 (run), +0x3D84 = a dog ? 0x2E : 0x39, LocomoteToSprite1(g_Case),
          EyesClosed (vslot 0x3C0).
     14.1 r = g_Case GetDrawRect shrunk by 20 on every side; the ball MapFromUBall(10)'s
          GetBallPoint in r (half-open) and |GetSpriteRotation1(this)| > 75 -> step 15.0 (no tail);
          else +0x40 > 5 -> PlanFailure.
     15.0 g_Case SetVelocity(ProjectPoint((0, 0), rotation, 25)) (vslot 0x29C), g_Case
          PlaySoundIndex(crand(7) + 5, 0, 100, 0, 0) (vslot 0x2A8), the shelf part
          (_knock_toy_out_of_case), ResetStack(2, 5), SupressNextAutoTransition; r = rotation:
          0 < r < 75 -> SetFudgerNow(+0x1E0, rand2(90, 100)), -75 < r < 0 -> rand2(-100, -90);
          PlayUAction4(0x3E, 0, sp1, sp2, 1).
     15.2 crand(100) < 80 -> step 14.0 (no tail).
     16.0 reward + success.
    Tail (plan unchanged): phase 2 -> status 5 + UpdatePlan; phase 3 -> PlanFailure.
    Draws: 15.0 the sound, the toys', the fudger's; 15.2 one."""
    import locomote
    gm = b.gm
    before = pt.plan
    if pt.status == 0:
        pt.status = 1
        pt.f6C = int(b.get_overall_emotion_value(6) > 0x32)
        gm.setup_go_to_step(pt, 0x38)
        return
    s = pt.step
    if s == 0x38:
        if not b.is_shelf_here():
            gm.plan_failure()
            return
        b.reset_locomote_variables0()
        b.f3D75 = 0
        b.f3D7C = -1
        b.f3D76 = 1
        b.f3D84 = 0x2E if b.get_adj_value(1) == 1 else 0x39
        b.locomote_to_sprite1(b.case_sprite())
        b.ev('eyes', 'closed')                                  # vslot 0x3C0 EyesClosed
    elif s == 0x39:
        r = b.sprite_rect(b.case_sprite())                      # g_Case vslot 0x28 GetDrawRect
        L, T, R, B = r[0] + 0x14, r[1] + 0x14, r[2] - 0x14, r[3] - 0x14
        x, y = b.get_ball_point(b.sprite, b.map_from_uball(10))
        if L <= x < R and T <= y < B and abs(b.get_sprite_rotation1(b.sprite)) > 0x4B:
            gm.setup_go_to_step(pt, 0x3C)
            return
        if pt.step_ticks14 > 5:
            gm.plan_failure()
            return
    elif s == 0x3C:
        v = locomote.project_point((0, 0), b.get_sprite_rotation1(b.sprite), 0x19)
        case = SS.the_case(b.pet.run)
        case.set_velocity(v[0], v[1])                           # g_Case vslot 0x29C
        case.play_sound(b.pet.run, crand(b.rng, 7) + 5)         # g_Case vslot 0x2A8
        _knock_toy_out_of_case(b)
        b.reset_stack(2, 5)
        b.supress_next_auto_transition()
        rot = b.get_sprite_rotation1(b.sprite)
        if 0 < rot < 0x4B:
            b.ev('fudger.setNow', 0x1E0, GM.rand2(b, 0x5A, 0x64))      # Fudger::SetFudgerNow 0x00443F50
        elif -0x4B < rot < 0:
            b.ev('fudger.setNow', 0x1E0, GM.rand2(b, -0x64, -0x5A))
        b.play_uaction4(0x3E, 0, pt.sp1, pt.sp2, True)
    elif s == 0x3E:
        if crand(b.rng, 100) < 0x50:
            gm.setup_go_to_step(pt, 0x38)
            return
    elif s == 0x40:
        _reward_and_succeed(b)
        return
    _plan_tail(b, pt, before)


def _door_target(b, door, below):
    """The door rect's centre (C division) and the PlanEnterPetDoor walk target: below 0 -> step
    0's (g_ShlGlobals+0x274 clear: + (400, 150); set: + (0, 300)); else (0, below)."""
    L, T, R, B = door.rect
    cx, cy = GM.c_div(L + R, 2), GM.c_div(T + B, 2)
    if below:
        return cx, cy, cx, cy + below
    if not b.shl_byte('f274'):
        return cx, cy, cx + 0x190, cy + 0x96
    return cx, cy, cx, cy + 0x12C


def plan_enter_pet_door(b, pt):
    """PlanEnterPetDoor::Execute 0x004F70E0 (plan 0x1B; byte table 0x004F75BC, dword table
    0x004F7594).  The door: GetPetDoor 0x004F33E0 (petcase pick_door: (rand() >> 2) % n over the
    area's doors when there are any; every step that reads it draws).  Status 0: status 1, byte
    +0x6C = GetOverallEmotionValue(6) > 50; a carried pet (+0x4904 != -1): plan sp2 = the
    g_PetSpriteList pet with that id (NULL if none); not IsThisAPet(sp2) -> DebugLog "WARNING: for
    some reason, mom's baby isn't out", sp2 = g_EmptySprite; else byte +0x4B98 = 1.  Then on.
     0.0 no door -> PlanFailure (return).  ResetLocomoteVariables0; c = the door rect's centre;
         +0x4B98 -> DetermineDistance(GetSpriteLocation1(this), c) (0x0051CDB0, rounded) >= 4 x
         +0x3E08 -> byte +0x3D76 = 1 (run); +0x4AF0 SetDrawPoint(c + (400, 150), or c + (0, 300)
         in a playscene, g_ShlGlobals+0x274); +0x6C and not +0x4B98 -> +0x3D84 = 0x16, EyesSad
         (vslot 0x3C8); +0x3D70 = 2; LocomoteToSprite1(+0x4AF0).
     0.1 +0x4AF0 SetDrawPoint(the same point of the door now).
     1.0 ResetLocomoteVariables0, +0x3D6C = 0x20, +0x4AF0 = c + (0, 50); the EyesSad test; +0x3D70
         = 2, byte +0x3D81 = 1, LocomoteToSprite1(+0x4AF0).
     1.1 +0x4AF0 = c + (0, 50).
     2.0 EnterPetDoor0 (vslot 0x674: ResetStack(0, 5), NewState(0xD) StateEnterPetDoor).
     2.3 step 4.0 (return).   3.0 reward + success.
     4.0 PlayUAction4(0x1F5, 0, sp1, sp1, 1) (sp1 twice).   5.0 PlanFailure (return).
    Tail (plan unchanged): phase 2 -> status 5 + UpdatePlan; phase 3 -> PlanFailure.
    PORT: 0.1 / 1.0 / 1.1 read the door without a NULL check (the original would crash without
    one): here the step does nothing then."""
    gm = b.gm
    before = pt.plan
    if pt.status == 0:
        pt.status = 1
        pt.f6C = int(b.get_overall_emotion_value(6) > 0x32)
        if getattr(b, 'f4904', -1) != -1:
            carried = b.find_pet_by_id(b.f4904)
            pt.sp2 = carried.sprite if carried is not None else None
            if not b.is_this_a_pet(pt.sp2):
                b.ev('log', "WARNING: for some reason, mom's baby isn't out")
                pt.sp2 = EMPTY
            else:
                b.f4B98 = 1
    s = pt.step
    carrying = getattr(b, 'f4B98', 0)
    if s == 0:
        door = b.pick_door()
        if door is None:
            gm.plan_failure()
            return
        b.reset_locomote_variables0()
        cx, cy, x, y = _door_target(b, door, 0)
        if carrying:
            lx, ly = b.get_sprite_location1(b.sprite)
            if GE.round_dist(lx - cx, ly - cy) >= 4 * b.f3E08:     # DetermineDistance (vslot 0x940)
                b.f3D76 = 1
        b.f4AF0.place(x, y)
        if pt.f6C and not carrying:
            b.f3D84 = 0x16
            b.eyes_sad()
        b.f3D70 = 2
        b.locomote_to_sprite1(b.f4AF0)
    elif s == 1:
        door = b.pick_door()
        if door is not None:
            b.f4AF0.place(*_door_target(b, door, 0)[2:])
    elif s == 4:
        door = b.pick_door()
        b.reset_locomote_variables0()
        b.f3D6C = 0x20
        if door is not None:
            b.f4AF0.place(*_door_target(b, door, 0x32)[2:])
            if pt.f6C and not carrying:
                b.f3D84 = 0x16
                b.eyes_sad()
            b.f3D70 = 2
            b.f3D81 = 1
            b.locomote_to_sprite1(b.f4AF0)
    elif s == 5:
        door = b.pick_door()
        if door is not None:
            b.f4AF0.place(*_door_target(b, door, 0x32)[2:])
    elif s == 8:
        b.reset_stack(0, 5)                                    # EnterPetDoor0 0x0048E970 (vslot 0x674)
        b.new_state(ST_ENTER_PET_DOOR)
    elif s == 0xB:
        gm.setup_go_to_step(pt, 0x10)
        return
    elif s == 0xC:
        _reward_and_succeed(b)
        return
    elif s == 0x10:
        b.play_uaction4(0x1F5, 0, pt.sp1, pt.sp1, True)
    elif s == 0x14:
        gm.plan_failure()
        return
    _plan_tail(b, pt, before)


def plan_potato_bug(b, pt):
    """PlanPotatoBug::Execute 0x00501ED0 (plan 0x45; byte table 0x005020CC, dword table 0x005020B4).
    Status 0: status 1.
     0.0 PlayUAction4(0x1E2, 0, sp1, sp2, 1).
     1.0 p = ProjectPoint(GetSpriteLocation1(this), rotation, ftol(+0x3E08 * 2.2)); p inside the
         screen (g_ShlGlobals+0x2AC..+0x2B8, half-open) and crand(100) >= 20 (the draw only then)
         -> PotatoBug2(0x1E7, 50) (vslot 0x73C); else step 2.0 (return).
     1.2 step 3.0 (return).   2.0 PotatoBug2(0x1E8, 0).   3.0 reward + success.
    Tail (plan unchanged): phase 2 -> status 5 + UpdatePlan; phase 3 -> PlanFailure."""
    import locomote
    gm = b.gm
    before = pt.plan
    if pt.status == 0:
        pt.status = 1
    s = pt.step
    if s == 0:
        b.play_uaction4(0x1E2, 0, pt.sp1, pt.sp2, True)
    elif s == 4:
        loc = b.get_sprite_location1(b.sprite)
        d = int(float(b.f3E08) * 2.2)
        x, y = locomote.project_point(loc, b.get_sprite_rotation1(b.sprite), d)
        sL, sT, sR, sB = b.screen()                             # g_ShlGlobals+0x2AC
        if sL <= x < sR and sT <= y < sB and crand(b.rng, 100) >= 0x14:
            b.potato_bug2(0x1E7, 0x32)
        else:
            gm.setup_go_to_step(pt, 8)
            return
    elif s == 6:
        gm.setup_go_to_step(pt, 0xC)
        return
    elif s == 8:
        b.potato_bug2(0x1E8, 0)
    elif s == 0xC:
        _reward_and_succeed(b)
        return
    _plan_tail(b, pt, before)


def plan_investigate_sprite(b, pt):
    """PlanInvestigateSprite::Execute 0x004FAD60 (plan 0x2B; sp1 the sprite; byte table 0x004FB56C,
    dword table 0x004FB514).  Status 0: status 1; sp1 NULL -> PlanFailure; sp1 adj 2 in (0x12,
    0x23, 0xB) -> step 5 (learn at once); +0x58 = 0.
     0.0 ResetLocomoteVariables0, +0x3D6C = 0x20, +0x3D74 = 1, +0x3D60 = 2 * +0x3E08, +0x3D81 = 1,
         LocomoteToSprite1(sp1).
     0.1 / 2.1 step-ticks > 15 and sp1 a mouse -> step 5.   0.2 sp1 the cursor -> step 6.
     1.0 t = MapTraitToRange(3, 0, 50); crand(100) < t (the draw always), sp1 adj 8 < 100, not
         rooted and held by nobody -> step 2; else +0x4C = 0, WaitAndWatchSprite3(sp1, 0x1DD +
         (crand(100) < MapTraitToRange(3, 75, 25)), 1).
     1.1 locomotion target not reached -> ResetStack(0, 5), step 0.
     1.2 crand(100) < 50 (always drawn), held or rooted -> step 5.
     2.0 ResetLocomoteVariables0, +0x3DA8 = 1, +0x3D6C = 0x20, +0x3D75 = 0, LocomoteToSprite1(sp1).
     2.2 CanIPounce false or sp1 adj 8 == 100 -> step 5.
     3.0 +0x4C = 0; held -> step 0; else ResetDockingVariables0, PounceOnSprite1(sp1).
     3.3 step 2.   4.0 +0x4C = 0, PlayUAction4(0x9A, 0, sp1, sp2, 1).
     4.1 not attached to sp1 -> step 5.
     5.0 LearnAboutSprite(sp1), PushEvent(0x15, sp1, Empty), reward + success.
     6.0 sp1 = the cursor; ResetLocomoteVariables0, +0x3D6C = 0x40, LocomoteToSprite1(sp1).
     6.2 +0x70/+0x74 = sp1's location.
     7.0 +0x4C = 0x18, LookForward, EyeTrackSprite1(sp1), ResetDockingVariables0, +0x3CB8 =
         MapFromUBall(10), +0x3C88 = rotation clamped to +-0x40, BounceDockToSprite2(sp1, -1).
     7.1 sp1 moved -> step 5.   7.3 step-ticks > 10 -> PlanFailure; else step 7.
     8.0 ++(+0x58) > 1 -> step 5; else LookForward, EyeTrackSprite1(sp1), PlayUAction4(0x182, 0,
         sp1, sp1, 1).
     8.1 sp1 moved -> ResetStack(0, 5), step 6.
     8.2 step-ticks < 10 or crand(100) < 50 -> step 8; else step 5.
    Tail (plan unchanged): phase 1: sp1 not the cursor, in a container, not rooted -> PlanFailure;
    ticks >= 30 at step 0.0 / 6.0 -> PlanFailure (the step field is only ever 0 or 0x18 in a
    phase-0 step: never true in phase 1); phase 2 -> status 5 + UpdatePlan; phase 3 -> failure."""
    gm = b.gm
    before = pt.plan
    if pt.status == 0:
        pt.status = 1
        if pt.sp1_null:                                         # g_EmptySprite goes on (0x004FADB3)
            gm.plan_failure()
            return
        if b.get_adj_value_of(pt.sp1, 2) in (0x12, 0x23, 0xB):
            gm.setup_go_to_step(pt, 0x14)
            return
        pt.f58 = 0
    sp1 = pt.sp1
    s = pt.step
    if s == 0:
        b.reset_locomote_variables0()
        b.f3D6C = 0x20
        b.f3D74 = 1
        b.f3D60 = b.f3E08 * 2
        b.f3D81 = 1
        b.locomote_to_sprite1(pt.p1)
    elif s in (1, 9):
        if pt.step_ticks14 > 0xF and b.is_this_a_mouse(sp1):
            gm.setup_go_to_step(pt, 0x14)
            return
    elif s == 2:
        if sp1 is b.cursor_sprite:
            gm.setup_go_to_step(pt, 0x18)
            return
    elif s == 4:
        t = b.map_trait_to_range(3, 0, 0x32)
        if (crand(b.rng, 100) < t and b.get_adj_value_of(sp1, 8) < 100
                and not b.get_rooted_of(sp1) and b.get_sprite_holding_sprite1(sp1) is None):
            gm.setup_go_to_step(pt, 8)
            return
        pt.goto = 0
        t = b.map_trait_to_range(3, 0x4B, 0x19)
        b.wait_and_watch_sprite3(sp1, 0x1DD + (crand(b.rng, 100) < t), 1)
    elif s == 5:
        if b.is_locomotion_target_reached(sp1) != 1:
            b.reset_stack(0, 5)
            gm.setup_go_to_step(pt, 0)
            return
    elif s == 6:
        if (crand(b.rng, 100) < 0x32 or b.get_sprite_holding_sprite1(sp1) is not None
                or b.get_rooted_of(sp1)):
            gm.setup_go_to_step(pt, 0x14)
            return
    elif s == 8:
        b.reset_locomote_variables0()
        b.f3DA8 = 1
        b.f3D6C = 0x20
        b.f3D75 = 0
        b.locomote_to_sprite1(pt.p1)
    elif s == 0xA:
        if not b.can_i_pounce() or b.get_adj_value_of(sp1, 8) == 100:
            gm.setup_go_to_step(pt, 0x14)
            return
    elif s == 0xC:
        pt.goto = 0
        if b.get_sprite_holding_sprite1(sp1) is not None:
            gm.setup_go_to_step(pt, 0)
            return
        b.reset_docking_variables0()
        b.pounce_on_sprite1(sp1)
    elif s == 0xF:
        gm.setup_go_to_step(pt, 8)
        return
    elif s == 0x10:
        pt.goto = 0
        b.play_uaction4(0x9A, 0, sp1, pt.sp2, True)
    elif s == 0x11:
        if not b.am_i_attached_to_sprite1(sp1):
            gm.setup_go_to_step(pt, 0x14)
            return
    elif s == 0x14:
        b.learn_about_sprite(sp1)                               # GetPersonality (vslot 0x2F0)
        b.push_event(0x15, sp1, EMPTY)                          # vslot 0x77C
        _reward_and_succeed(b)
        return
    elif s == 0x18:
        if sp1 is not b.cursor_sprite:
            pt.sp1 = sp1 = b.cursor_sprite
        b.reset_locomote_variables0()
        b.f3D6C = 0x40
        b.locomote_to_sprite1(pt.p1)
    elif s == 0x1A:
        pt.f70, pt.f74 = b.get_sprite_location1(sp1)
    elif s == 0x1C:
        pt.goto = 0x18
        b.look_forward()
        b.eye_track_sprite1(sp1)
        b.reset_docking_variables0()
        b.f3CB8 = b.map_from_uball(10)
        r = b.get_sprite_rotation1(b.sprite)
        b.f3C88 = max(-0x40, min(0x40, r))
        b.bounce_dock_to_sprite2(sp1, -1)
    elif s == 0x1D:
        if b.get_sprite_location1(sp1) != (pt.f70, pt.f74):
            gm.setup_go_to_step(pt, 0x14)
            return
    elif s == 0x1F:
        if pt.step_ticks14 > 0xA:
            gm.plan_failure()
            return
        gm.setup_go_to_step(pt, 0x1C)
        return
    elif s == 0x20:
        pt.f58 += 1
        if pt.f58 > 1:
            gm.setup_go_to_step(pt, 0x14)
            return
        b.look_forward()
        b.eye_track_sprite1(sp1)
        b.play_uaction4(0x182, 0, sp1, sp1, True)
    elif s == 0x21:
        if b.get_sprite_location1(sp1) != (pt.f70, pt.f74):
            b.reset_stack(0, 5)
            gm.setup_go_to_step(pt, 0x18)
            return
    elif s == 0x22:
        if pt.step_ticks14 < 0xA or crand(b.rng, 100) < 0x32:
            gm.setup_go_to_step(pt, 0x20)
            return
        gm.setup_go_to_step(pt, 0x14)
        return
    if before != pt.plan:
        return
    if GM.c_rem(pt.step, 4) == 1:
        sp1 = pt.sp1
        if (sp1 is not b.cursor_sprite and b.is_sprite_in_container1(sp1)
                and not b.get_rooted_of(sp1)):
            gm.plan_failure()
            return
        if pt.ticks14 >= 0x1E and pt.step in (0, 0x18):
            gm.plan_failure()
            return
    _plan_tail(b, pt, before)


PLANS = {PLAN_RUN_AWAY_FROM_SPRITE: plan_run_away_from_sprite,
         PLAN_HIDE_BEHIND_SPRITE: plan_hide_behind_sprite,
         PLAN_SPRAYED: plan_sprayed,
         PLAN_EMOTIONAL: plan_emotional,
         PLAN_INSANITY: plan_insanity,
         PLAN_BOUNCE_OFF_SHELF: plan_bounce_off_shelf,
         PLAN_ENTER_PET_DOOR: plan_enter_pet_door,
         PLAN_POTATO_BUG: plan_potato_bug,
         PLAN_INVESTIGATE_SPRITE: plan_investigate_sprite,
         PLAN_JUMP_TO_CEILING: plan_jump_to_ceiling}


# --------------------------------------------------------------------------------------------
# Goals

def goal_run_away_from_sprite_execute(b, g):
    """GoalRunAwayFromSprite::Execute 0x004E7650: +0x139 = 1.  Status 0: sp1 is this pet -> 5.  sp2
    not Empty -> plan sp1 = goal sp1 = sp2.  A cat, g_CurrentArea's GetHasClimbableWalls (vslot
    0xA0), state != 0x32 and crand(100) < 25 -> plan 0x2D JumpToCeiling.  Else plan a28 = a28;
    IsShelfHere0, not overlapping g_Case and crand(100) < 25 (the draw only then) -> plan 0x27
    HideBehindSprite, else 0x4D RunAwayFromSprite.  3 -> 5.  4: sp1 in a container -> 5;
    ++(+0x134) > 3 -> 5; else restart."""
    rng = b.rng
    g.f139 = 1
    if g.status == 0:
        if g.sp1 is b.sprite:
            g.status = 5
            return
        if g.sp2 is not EMPTY:
            g.pt.sp1 = g.p2
            g.sp1 = g.sp2
        if b.get_adj_value(1) == 0 and b.area_get_has_climbable_walls() \
                and b.sm.cur != ST_CAT_JUMP_TO_CEILING and crand(rng, 100) < 0x19:
            g.pt.plan = PLAN_JUMP_TO_CEILING
            return
        g.pt.a28 = g.a28
        if b.is_shelf_here() and not b.am_i_overlapping_with_sprite1(b.case_sprite()) \
                and crand(rng, 100) < 0x19:
            g.pt.plan = PLAN_HIDE_BEHIND_SPRITE
        else:
            g.pt.plan = PLAN_RUN_AWAY_FROM_SPRITE
    elif g.status == 3:
        g.status = 5
    elif g.status == 4:
        if b.is_sprite_in_container1(g.sp1):
            g.status = 5
            return
        g.f134 += 1
        if g.f134 > 3:
            g.status = 5
            return
        _goal_restart(b)


def goal_sprayed_execute(b, g):
    """GoalSprayed::Execute 0x004EA7A0: +0x139 = 0.  Status 0: +0x138 = 1, plan 0x59, plan a28 /
    a2c = the goal's.  3 / 4 -> 5."""
    g.f139 = 0
    if g.status == 0:
        g.f138 = 1
        g.pt.plan = PLAN_SPRAYED
        g.pt.a28 = g.a28
        g.pt.a2c = g.a2c
    elif g.status in (3, 4):
        g.status = 5


def goal_emotional_execute(b, g):
    """GoalEmotional::Execute 0x004DA5B0: +0x139 = 1.  Status 0: +0x138 = 1; plan 0x1A; sp2 not
    Empty -> plan sp1 = goal sp1 = sp2; plan a28 / a2c / a30 = the goal's, the goal's = -1.
    Status 3: 5; goal a28 != -1 (PlanEmotional 1.0 set a follow-up goal) -> unless plan sp1 a pet
    and IsPetInAnAlignmentGoal(goal sp2): AddGoal(GoalToken(a28, priority, sp1, Empty, a2c, a30,
    -1)).  4 -> 5."""
    g.f139 = 1
    if g.status == 0:
        g.f138 = 1
        g.pt.plan = PLAN_EMOTIONAL
        if g.sp2 is not EMPTY:
            g.pt.sp1 = g.p2
            g.sp1 = g.sp2
        g.pt.a28, g.pt.a2c, g.pt.a30 = g.a28, g.a2c, g.a30
        g.a28 = g.a2c = g.a30 = -1
    elif g.status == 3:
        g.status = 5
        if g.a28 != -1:
            if b.is_this_a_pet(g.pt.sp1) and b.is_pet_in_an_alignment_goal(g.sp2):
                return
            b.gm.add_goal(GM.GoalToken(g.a28, g.priority, g.sp1, EMPTY, g.a2c, g.a30, -1))
    elif g.status == 4:
        g.status = 5


def _insanity_done(b, g):
    """GoalInsanity's end: the active goal's status 5, AddGoal(Pause 0x45, priority, Empty, Empty,
    -1, -1, -1), UpdateGoals."""
    b.gm.active_goal_token().status = 5
    b.gm.add_goal(GM.GoalToken(GOAL_PAUSE, g.priority, EMPTY, EMPTY, -1, -1, -1))
    b.gm.update_goals()


def goal_insanity_execute(b, g):
    """GoalInsanity::Execute 0x004DF270: +0x139 = 0.  Status 0: +0x138 = 1; mode +0x3C 0:
    crand(100) < 5 and not AmIHostChar -> plan 0x1B EnterPetDoor; else g_ShlGlobals+0x274 (the
    playscenes) and (a dog, or crand(100) < 20) -> plan 8 BounceOffShelf; else crand(100) < 35 ->
    plan 0x45 PotatoBug, else plan 0x2A Insanity (a28 / a2c the goal's, a30 0).  Mode 1: plan
    0x2A with a30 1.  Then the goal's a28 / a2c / a30 = -1.  Mode >= 2, and status 3: mode < 1 ->
    mode += 1, restart; else the end (Pause).  Status 4: the end."""
    rng = b.rng
    g.f139 = 0
    st = g.status
    if st == 0 and g.f3C in (0, 1):
        g.f138 = 1
        if g.f3C == 1:
            g.pt.plan = PLAN_INSANITY
            g.pt.a28 = g.a28
            g.pt.a2c = g.a2c
            g.pt.a30 = 1
        elif crand(rng, 100) < 5 and not b.am_i_host_char():
            g.pt.plan = PLAN_ENTER_PET_DOOR
        elif b.shl_byte('f274') and (b.get_adj_value(1) != 0 or crand(rng, 100) < 0x14):
            g.pt.plan = PLAN_BOUNCE_OFF_SHELF
        elif crand(rng, 100) < 0x23:
            g.pt.plan = PLAN_POTATO_BUG
        else:
            g.pt.plan = PLAN_INSANITY
            g.pt.a28 = g.a28
            g.pt.a2c = g.a2c
            g.pt.a30 = 0
        g.a28 = g.a2c = g.a30 = -1
        return
    if st == 0:
        g.f138 = 1
    if st in (0, 3):
        if g.f3C < 1:
            g.f3C += 1
            _goal_restart(b)
        else:
            _insanity_done(b, g)
    elif st == 4:
        _insanity_done(b, g)


def goal_enter_pet_door_execute(b, g):
    """GoalEnterPetDoor::Execute 0x004DA8C0: +0x139 = 0; AmIHostChar (vslot 0x92C) -> status 4.
    Status 0: +0x138 = 1, plan 0x1B EnterPetDoor.  3 / 4 -> 5."""
    g.f139 = 0
    if b.am_i_host_char():
        g.status = 4
    if g.status == 0:
        g.f138 = 1
        g.pt.plan = PLAN_ENTER_PET_DOOR
    elif g.status in (3, 4):
        g.status = 5


def goal_investigate_sprite_execute(b, g):
    """GoalInvestigateSprite::Execute 0x004DF710 (Filter 0x004DF700 returns 0: only events add it):
    +0x139 = 1.  Status 0: sp1 in a strong container (vslot 0x360) and not rooted -> status 5;
    +0x3C = 0 when sp1 is in a container (vslot 0x35C) and not rooted, else 1; 0 -> plan 0x61
    SwatSprite (knock it out first), 1 -> plan 0x2B InvestigateSprite.  Status 3: +0x3C >= 1 -> 5;
    else the active goal's status = 0 + UpdateGoals (the goal starts again).  Status 4 -> 5.  No
    draws."""
    g.f139 = 1
    if g.status == 0:
        if b.is_sprite_in_strong_container1(g.sp1) and not b.get_rooted_of(g.sp1):
            g.status = 5
            return
        g.f3C = 0 if (b.is_sprite_in_container1(g.sp1) and not b.get_rooted_of(g.sp1)) else 1
        if g.f3C == 0:
            g.pt.plan = GE.PLAN_SWAT_SPRITE
        elif g.f3C == 1:
            g.pt.plan = PLAN_INVESTIGATE_SPRITE
        return
    if g.status == 3:
        if g.f3C >= 1:
            g.status = 5
            return
        _goal_restart(b)
        return
    if g.status == 4:
        g.status = 5


GOAL_EXECUTES = {GOAL_RUN_AWAY_FROM_SPRITE: goal_run_away_from_sprite_execute,
                 GOAL_INVESTIGATE_SPRITE: goal_investigate_sprite_execute,
                 GOAL_ENTER_PET_DOOR: goal_enter_pet_door_execute,
                 GOAL_SPRAYED: goal_sprayed_execute,
                 GOAL_EMOTIONAL: goal_emotional_execute,
                 GOAL_INSANITY: goal_insanity_execute}


def merge_into(PB):
    """goalledge.merge_into(PB) (which runs goalsolo's and goalexec's) unless already done (petbrain
    merges pethand after it: running theirs again would put their OVERRIDES back over pethand's),
    then this module's mixin (what Brain lacks, and OVERRIDES) and dicts.  Call before any Brain is
    started."""
    if not all(k in PB.GOAL_EXECUTES for k in GL.GOAL_EXECUTES):
        GL.merge_into(PB)
    for k, v in vars(GoalEventMixin).items():
        if not k.startswith('__') and (k in OVERRIDES or not hasattr(PB.Brain, k)):
            setattr(PB.Brain, k, v)
    PB.STATES.update(STATES)
    PB.PLANS.update(PLANS)
    PB.GOAL_EXECUTES.update(GOAL_EXECUTES)


# --------------------------------------------------------------------------------------------
# self-test

TOY = 'toy:Blue Dog Brush@600,560'
# name: (goal, sp1, lnz, scene, (a28, a2c, a30) as the event handlers give them, mode +0x3C; AddGoal
# copies a new token's mode as 0, so only 0 is used: mode 1 comes from Insanity's own restart)
EVENT_GOALS = {
    'sprayed': (GOAL_SPRAYED, TOY, GE.CALICO, 'Family_Room', (0x1FE, 0, -1), 0),
    'sprayed-dog': (GOAL_SPRAYED, TOY, GE.BULLDOG, 'Family_Room', (0x1D9, 1, -1), 0),
    'emotional': (GOAL_EMOTIONAL, None, GE.BULLDOG, 'Family_Room', (0x1F6, 0, 0), 0),
    'emotional-turn': (GOAL_EMOTIONAL, TOY, GE.CALICO, 'Family_Room', (0x1F4, 1, 1), 0),
    'runaway': (GOAL_RUN_AWAY_FROM_SPRITE, TOY, GE.CALICO, 'Family_Room', (0, -1, -1), 0),
    'runaway-dog': (GOAL_RUN_AWAY_FROM_SPRITE, TOY, GE.BULLDOG, 'Family_Room', (1, -1, -1), 0),
    'insanity': (GOAL_INSANITY, None, GE.CALICO, 'Family_Room', (-1, -1, -1), 0),
    # a dog in a playscene: plan 8 BounceOffShelf; without the case it fails at 14.0
    'insanity-dog': (GOAL_INSANITY, None, GE.BULLDOG, 'Kitchen', (-1, -1, -1), 0),
    'insanity-dog-case': (GOAL_INSANITY, None, GE.BULLDOG, 'Family_Room', (-1, -1, -1), 0),
    'insanity-door': (GOAL_INSANITY, None, GE.CALICO, 'Family_Room', (-1, -1, -1), 0),
    'insanity-door-dog': (GOAL_INSANITY, None, GE.BULLDOG, 'Family_Room', (-1, -1, -1), 0),
    'enter-pet-door': (GOAL_ENTER_PET_DOOR, None, GE.CALICO, 'Family_Room', (-1, -1, -1), 0),
    'insanity-potato': (GOAL_INSANITY, None, GE.CALICO, 'Family_Room', (-1, -1, -1), 0),
    'insanity-potato-dog': (GOAL_INSANITY, None, GE.BULLDOG, 'Family_Room', (-1, -1, -1), 0),
    'investigate': (GOAL_INVESTIGATE_SPRITE, TOY, GE.CALICO, 'Family_Room', (-1, -1, -1), 0),
    'investigate-dog': (GOAL_INVESTIGATE_SPRITE, TOY, GE.BULLDOG, 'Family_Room', (-1, -1, -1), 0),
    # climbable walls (Area_Playpen's, test only: EVENT_CLIMBABLE): a cat picks 0x2D JumpToCeiling
    # one time in four (seeds 4, 9, 11 and 12 do), StateCatJumpToCeiling 0x32 jumps up the wall
    'runaway-ceiling': (GOAL_RUN_AWAY_FROM_SPRITE, TOY, GE.CALICO, 'Family_Room', (0, -1, -1), 0),
}
# variants whose area answers GetHasClimbableWalls true (PORT, test only: Area_Playpen's walls; the
# playscenes have none)
EVENT_CLIMBABLE = ('runaway-ceiling',)
# variants run with the carrying case in the area (SceneRun(case=True)), warmed up 300 ticks (the
# pet comes out of the case first: seeds 6, 7 and 25 do in Family_Room)
EVENT_WITH_CASE = ('insanity-dog-case', 'insanity-door', 'insanity-door-dog', 'enter-pet-door')
# variants whose Insanity plan is forced after the goal's own choice (its draws are made as usual):
# the plans a draw picks only now and then
EVENT_FORCE_PLAN = {'insanity-door': PLAN_ENTER_PET_DOOR, 'insanity-door-dog': PLAN_ENTER_PET_DOOR,
                    'insanity-potato': PLAN_POTATO_BUG, 'insanity-potato-dog': PLAN_POTATO_BUG}
# name: (lnz, scene, event id, sp1, sp2): pushed (PushEvent) after the warm-up (3 ticks for the loud
# noises, with the toy next to the pet; 200 for the others, past HandleOnLedge's first 5 seconds)
TOY_NEAR = 'toy:Blue Dog Brush@540,640'
EVENT_CASES = {
    'loud': (GE.CALICO, 'Family_Room', 9, TOY_NEAR, None),
    'loud-dog': (GE.BULLDOG, 'Family_Room', 9, TOY_NEAR, None),
    'loud-far': (GE.CALICO, 'Family_Room', 9, 'toy:Blue Dog Brush@60,300', None),
    'overdisciplined': (GE.BULLDOG, 'Family_Room', 0x17, None, None),
    'area-changed': (GE.CALICO, 'Back_Yard', 0x32, None, 'cursor'),
    'click-nothing': (GE.CALICO, 'Family_Room', 0x2F, None, 'cursor'),
    'unfamiliar': (GE.CALICO, 'Family_Room', 0x16, TOY_NEAR, None),
    'unfamiliar-dog': (GE.BULLDOG, 'Family_Room', 0x16, TOY_NEAR, None),
    # a snowball made next to the pet and its vslot 0x2F0 hit called (the throw itself is the
    # user's): the DLL goal snowball_hitBySnowball (registry index 109 in a fresh Snow Scene run)
    'snowball': (GE.CALICO, 'Snow_Scene', 'snowball', None, None),
    'snowball-dog': (GE.BULLDOG, 'Snow_Scene', 'snowball', None, None),
    # sprayed by a toy (PushEvent(0xE, bottle, cursor), as Sprite_Mist's hit): the Water Spray
    # Bottle (adj 0x12 = 100: EventDisciplineToy -> HandleDisciplined, Sprayed); the Flea Spray
    # Bottle (adj 0x10 = 100, adj 7 = 0x1A: EventMedicine -> 'MFLE', Emotional 0x198)
    'discipline': (GE.CALICO, 'Family_Room', 0xE, 'make:Water Spray Bottle@540,640', 'cursor'),
    'discipline-pig': ('Dogz/Pig/LNZ/PG.lnz', 'Family_Room', 0xE, 'make:Water Spray Bottle@540,640', 'cursor'),
    'medicine': (GE.CALICO, 'Family_Room', 0xE, 'make:Flea Spray Bottle@540,640', 'cursor'),
    'medicine-dog': (GE.BULLDOG, 'Family_Room', 0xE, 'make:Flea Spray Bottle@540,640', 'cursor'),
    # the love potion (EventAphrodisiac: sp1 adj 0x11; PORT, test only: the brush given the Love
    # Potion Bottle's adj 0x11 = 0x41.. as the bottle's DLL is not ported): > 0 -> Emotional 0x199
    # (breedable age), < -1 -> HandleDisciplined and Sprayed
    'aphrodisiac': (GE.CALICO, 'Family_Room', 0xE, TOY_NEAR, 'cursor', {0x11: 0x41}),
    'aphrodisiac-dog': (GE.BULLDOG, 'Family_Room', 0xE, TOY_NEAR, 'cursor', {0x11: 0x41}),
    'aphrodisiac-neg': (GE.CALICO, 'Family_Room', 0xE, TOY_NEAR, 'cursor', {0x11: -5}),
    # the real Love Potion Bottle (tools/toybeh/Love_Potion_Bottle.py: adj 0x11 = 65 + r%35)
    'aphrodisiac-potion': (GE.CALICO, 'Family_Room', 0xE, 'make:Love Potion Bottle@540,640', 'cursor'),
    # the Petz Photo's camera (PushEventToAllPetz(0x30, Empty, cursor)): EventCamera -> Emotional
    # 0x202 when percentChance(MapTraitToRange(2, 75, 5)) or (trait 9 > 50 and percentChance(80));
    # the bulldog's traits fail it on seeds 1..11
    'camera': (GE.CALICO, 'Family_Room', 0x30, None, 'cursor'),
    # a treat eaten (IngestSprite's PushEvent(0xA, treat, Empty)): EventIngested moves it to the
    # Crib (SetShouldIBeDeleted) and the run frees it; no goal (EVENT_CHECK)
    'ingested': (GE.CALICO, 'Family_Room', 0xA, 'make:Candy Hearts@540,640:1', None),
}
# variants checked by a function of (run, b, sp1) instead of a goal
EVENT_CHECK = {'ingested': lambda run, b, sp: sp['vars'].get('delete') is True and not run.in_area(sp)}
EVENT_EXPECT = {9: (GOAL_INSANITY, GOAL_SPRAYED, GOAL_EMOTIONAL, GOAL_RUN_AWAY_FROM_SPRITE),
                0x17: (GOAL_EMOTIONAL,), 0x32: (GOAL_EMOTIONAL,),
                0x2F: (GOAL_BE_ON_LEDGE, GOAL_FOLLOW_SPRITE),
                0x16: (GOAL_INVESTIGATE_SPRITE, GOAL_RUN_AWAY_FROM_SPRITE),
                'snowball': (GM.N_EXE_GOALS,),
                0xE: (GOAL_SPRAYED, GOAL_EMOTIONAL), 0x30: (GOAL_EMOTIONAL,)}
# variants whose goal may outlast the run (a cat on a ledge stays there)
EVENT_NO_END = ('click-nothing',
                # EnterPetDoor's walk target in a playscene is the door + (0, 300), off the bottom
                # of the screen: the pet walks there for good, or enters the door (state 0xD) and
                # leaves the scene; the goal never leaves slot 0
                'insanity-door', 'insanity-door-dog', 'enter-pet-door')
# default seeds where 1, 2, 3 don't show the goal: the case variants' pet stays in the case; the
# unfamiliar sprite's goal loses to the running one (seeds 1, 7) or outlasts the run (seed 3);
# seed 4 lost it too once the pet really carries the brush (tools/hold.py): 12 instead; the dog's
# seed 3 lost it once GoalNaughty really runs (tools/goalmisc.py): 4 instead
# (with the growth blend, tools/petsensors.py growth_of: the dog's seed 25 picks the endless walk to the
# door, plan 27; the snowball's goal 109 loses to the pet's own ones in seeds 3 / 2 and 3)
DEFAULT_SEEDS = {'insanity-dog-case': (6, 7, 8), 'snowball': (2, 3, 5), 'snowball-dog': (3, 5, 6),
                 'insanity-door': (6, 7, 25),
                 'insanity-door-dog': (6, 7, 25), 'enter-pet-door': (6, 7, 25),
                 'unfamiliar': (8, 9, 12), 'unfamiliar-dog': (2, 3, 6),
                 # the draws that pick JumpToCeiling / let the camera's goal in
                 'runaway-ceiling': (9, 11, 12), 'camera': (1, 5, 7)}
TBD_PLANS = ()
MINE = tuple(GOAL_EXECUTES)


def _trace_draws(rng, log):
    """goalledge._trace_draws with this module's functions counted as own draws."""
    orig = rng.rand

    def rand():
        v = orig()
        f = sys._getframe(1)
        while f is not None and f.f_code.co_name in ('crand', 'pick_from4', 'pick_from3', 'pick_from2',
                                                       'pick_from', 'rand', 'percent_chance', 'rand2'):
            f = f.f_back
        who = f.f_code.co_name if f is not None and os.path.basename(f.f_code.co_filename) == 'goalevent.py' \
            else None
        log.append((who, v))
        return v
    rng.rand = rand


def _sprite(b, sp):
    """'cursor'; 'make:NAME@x,y[:index]' -> run.make_toy (class index of the DLL); else goalexec's."""
    if sp == 'cursor':
        return b.cursor_sprite
    if isinstance(sp, str) and sp.startswith('make:'):
        name, _, rest = sp[5:].partition('@')
        at, _, idx = rest.partition(':')
        x, y = (int(v) for v in at.split(','))
        return b.pet.run.make_toy(name, at=(x, y), index=int(idx or 0))
    return GE._selftest_sprite(b, sp) if sp is not None else EMPTY


def force_plan(PB, goal, plan):
    """Self-test only: the next Brain's registry gets `goal`'s Execute with its first mode-0 status-0
    plan choice replaced by `plan` (the goal's own draws are still made).  PB.GOAL_EXECUTES is put
    back by the caller after the Brain is made (make_registry copies it)."""
    orig = GOAL_EXECUTES[goal]
    once = [True]

    def forced(b_, g_):
        st, mode_ = g_.status, g_.f3C
        orig(b_, g_)
        if once[0] and st == 0 and mode_ == 0:
            once[0] = False
            g_.pt.plan = plan
    PB.GOAL_EXECUTES[goal] = forced


def selftest(name, seed=1, ticks=2000, verbose=True):
    """EVENT_GOALS: force the goal and run until it leaves slot 0.  EVENT_CASES: push the event at
    tick 200 and run until the goal it started leaves slot 0."""
    import scene as S
    import sceneanim as SA
    import petbrain as PB
    merge_into(PB)
    if name in EVENT_GOALS:
        goal, sp1, lnz, scene, args, mode = EVENT_GOALS[name]
        ev = None
    else:
        lnz, scene, ev, sp1, sp2 = EVENT_CASES[name][:5]
        adj = EVENT_CASES[name][5] if len(EVENT_CASES[name]) > 5 else {}
        goal = None
    force = EVENT_FORCE_PLAN.get(name)
    if force is not None:
        force_plan(PB, goal, force)
    run = SA.SceneRun(scene, None, seed, case=name in EVENT_WITH_CASE)
    pet = run.add_pet(os.path.join(S.ROOT, 'res', lnz), [], (512, 600), brain=True)
    b = pet.brain
    PB.GOAL_EXECUTES.update(GOAL_EXECUTES)
    b.init_goalexec()
    b.know_run_toys()
    if name in EVENT_CLIMBABLE:
        b.area_get_has_climbable_walls = lambda: True
    for _ in range(300 if name in EVENT_WITH_CASE else 3 if ev in (None, 9) else 200):
        run.step()
    draws = []
    _trace_draws(b.rng, draws)
    out = {'name': name, 'seed': seed, 'goal': goal, 'plans': [], 'states': [], 'end': None,
           'unported': set(), 'events': []}
    if ev is None:
        sp1 = _sprite(b, sp1)
        tok = GM.GoalToken(goal, 100, sp1, EMPTY, *args)
        tok.f3C = mode
        b.gm.add_goal(tok)
    elif ev == 'snowball':
        t = run.make_toy('Snowballz', at=(512, 560))
        run.beh[t['id']].hit_pet(run, t, b.sprite)
    else:
        sp1 = _sprite(b, sp1)
        for k, v in adj.items():
            sp1['vars']['adj'][k] = v
        b.push_event(ev, sp1, _sprite(b, sp2))
    out['sp1'] = sp1
    g0 = b.gm.goals[0]
    if verbose:
        print('== %s (%s, %s) seed %d: %s | slot 0 = goal %d prio %d plan %d' % (
            name, lnz.split('/')[1], scene, seed,
            'goal %d args %s mode %d' % (goal, args, mode) if ev is None else
            'event %s' % (ev if isinstance(ev, str) else '0x%X' % ev),
            g0.goal, g0.priority, g0.pt.plan))
    last = None
    nrun = len(run.events)
    if name in EVENT_CHECK:
        ticks = 5
    for t in range(ticks):
        d0 = len(draws)
        run.step()
        g = b.gm.goals[0]
        raw = [a for (_tk, _id, what, a) in run.events[nrun:] if what == 'pet' and a and a[0] == 'brain']
        nrun = len(run.events)
        for e in raw:
            if e[1] == 'newState':
                out['states'].append(e[2])
            elif e[1] in ('unported', 'goal.unported', 'plan.unported'):
                out['unported'].add(tuple(e[1:3]))
        if out['goal'] is None and g.goal in EVENT_EXPECT.get(ev, ()):
            out['goal'] = g.goal
        if out['goal'] is not None and g.goal == out['goal'] and g.pt.plan not in out['plans']:
            out['plans'].append(g.pt.plan)
        key = (g.goal, g.status, g.f3C, g.pt.plan, g.pt.step, b.sm.cur)
        own = any(w is not None for w, v in draws[d0:])
        if verbose and (key != last or own):
            print('  t%-4d goal %3d st %d mode %d plan %3d step %2d.%d state %2d | %s | draws %s' % (
                run.tick, g.goal, g.status, g.f3C, g.pt.plan, GM.c_div(g.pt.step, 4),
                GM.c_rem(g.pt.step, 4), b.sm.cur,
                ' '.join(GE._fmt_ev(e) for e in raw if e[1] not in GE.QUIET_EVENTS and e[1] != 'newState'),
                GE._fmt_draws(draws[d0:])))
        last = key
        if out['goal'] is not None and g.goal != out['goal'] and t > 0:
            out['end'] = run.tick
            break
        if out['goal'] is not None and g.pt.plan in TBD_PLANS:
            out['end'] = 'tbd plan %d' % g.pt.plan
            break
    out['own_draws'] = [(w, v) for w, v in draws if w is not None]
    out['run'], out['brain'] = run, b
    return out


def main(argv):
    seeds = [int(a) for a in argv if a.isdigit()]
    names = [a for a in argv if not a.isdigit()]
    ok = True
    for name in names or list(EVENT_GOALS) + list(EVENT_CASES):
        for seed in seeds or DEFAULT_SEEDS.get(name, (1, 2, 3)):
            r = selftest(name, seed)
            if name in EVENT_CHECK:
                ok1 = EVENT_CHECK[name](r['run'], r['brain'], r['sp1'])
                print('  -> %s check %s, unported %s' % (name, 'ok' if ok1 else 'FAILED', sorted(r['unported'])))
                if not ok1:
                    print('  !! %s seed %d: check failed' % (name, seed))
                    ok = False
                continue
            bad = [u for u in r['unported'] if (u[0] == 'goal.unported' and u[1] in MINE)
                   or (u[0] == 'plan.unported' and u[1] not in TBD_PLANS)]
            print('  -> goal %s plans %s states %s, ended %s, own draws %d, unported %s' % (
                r['goal'], r['plans'], ' '.join('%X' % v for v in r['states']), r['end'],
                len(r['own_draws']), sorted(r['unported'])))
            if r['goal'] is None or (r['end'] is None and name not in EVENT_NO_END) or bad:
                print('  !! %s seed %d: %s' % (name, seed, 'no goal' if r['goal'] is None else
                                               'not ended' if r['end'] is None else bad))
                ok = False
    print('OK' if ok else 'FAIL')
    return 0 if ok else 1


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
