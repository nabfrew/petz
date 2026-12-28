#!/usr/bin/env python3
"""What a pet does with a voice command (docs/reverse-engineering/voice.md "Phrases to pets"): the phrase tokens'
interpretation and the goals it adds.  Transcribed from the disassembly of `Petz 4.exe`:

  pet     HandleVoiceRecognition 0x0056C3D0 (vslot 0x610), ReactToVoiceInterpretation 0x0056C510
          (vslot 0x614, jump table 0x0056D7AC on concept + 2), GetRandomNewTrickForThisGesture
          0x00517200 (vslot 0x894), LookAtUserEarCock 0x0048F170 (vslot 0x6B0)
  goals   0x4C GoalReactToSound::Execute 0x004E59C0, 0x4D GoalReactToYesNo::Execute 0x004E5B90,
          7 GoalBringSpriteToSprite::Execute 0x004D55B0
  plans   0x48 PlanReactToSound::Execute 0x00502B60 (byte table 0x00502DBC, dword table 0x00502DA8)

The phrase reaches the pets as event 0x35 (tools/voice.py frame_events): HandleEvents queues a
VoicePhraseToken(g_VoiceRec+0xC, frame) at +0x4B5C (tools/petsensors.py); HandleVoiceRecognition
turns each new token into a concept (CustomDictionary::GetConceptForPhrase 0x00535780) and
ReactToVoiceInterpretation acts on it.  The voice focus (XTSmartPtr<PetSprite> 0x006434B4, its
pointer 0x006434C0) is the pet last called by name: while another pet has it, only its name
reaches this one.

Not reached by voice and not here: GoalTrainTricks 0x004ED5A0 (EventTreat 0x0049F740 adds it,
a treat event: tools/goaltricks.py), GoalVoiceBringSprite 0x004EE300 (no GoalToken(0x69) is
built anywhere: dead code).

rand() draws (each one MSVCRT rand()):
  ReactToVoiceInterpretation: rollover percentChance(50); up / down / hide
    GetRandomNewTrickForThisGesture(1) (dogPlus's percentChance when it applies, then rand2(0,
    n - 1) when n > 1), up falling through to the down call; comeHere percentChance(50 / 80)
    then percentChance(40); a toy: GenericFindToyMatch's draws then percentChance(MapTraitToRange
    (10, 0x1E, 0x55)).
  GoalReactToSound status 0 mode 0: rand2(5, 10) (DetachSprites), crand(100), then mode 0 again
    rand2(5, 10).  GoalReactToYesNo status 0 "no": rand2(10, 0x14).
  PlanReactToSound status 0: rand2(5, 0xC), then |rotation| > 0x5F: crand(100); step 0.0
    LookAtUserEarCock: percentChance(50), rand2(10, 20), rand2(0, 15), percentChance(50),
    rand2(5, 0x16); step 1.0 HandleRewarded (percentChance(0x5F) when sp1 is not Empty); step 2.0
    crand(100), then < 50: rand2(-0x40, 0) or rand2(0, 0x40).

    python tools/goalvoice.py [name ...] [seed ...]    self-test: phrases to a brain pet -> OK
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import goalmanager as GM  # noqa: E402
import goalexec as GE  # noqa: E402
import goallove as GLO  # noqa: E402
import petsensors as PS  # noqa: E402
import voice as VO  # noqa: E402
from goalexec import crand, EMPTY, _plan_tail, _reward_and_succeed, norm_angle  # noqa: E402

GOAL_BRING_SPRITE_TO_SPRITE = 7
GOAL_REACT_TO_SOUND = 0x4C
GOAL_REACT_TO_YES_NO = 0x4D
PLAN_REACT_TO_SOUND = 0x48
PLAN_EMOTIONAL = 0x1A
PLAN_METASCRIPT = 0x36
PLAN_SPRAYED = 0x59
PLAN_BRING_SPRITE_TO_SPRITE = 6
PLAN_PICK_UP_SPRITE = 0x41
PLAN_SNAG_HANG_FROM_SPRITE = 0x54
PLAN_SWAT_SPRITE = 0x61
DETACH_ALL = 0x29A

UA_HEARD = 0x190               # ReactToSound's action for a sound / a name / yes-no
UA_TOY_HEARD = 0x192           # the toy words' (mode 1 makes it a plan: out of range, a bug) [ORIG-BUG OB-50]
UA_REACT_DEFAULT = 0x191       # PlanReactToSound's action when the goal's a2c is set
UA_YES = 0x193                 # ReactToYesNo "yes": Metascript
UA_NO = 0x1FE                  # ReactToYesNo "no": Sprayed
# the tricks (concept -> UAction; up / down / hide through the trick memory)
TRICK_UA = {VO.C_SIT: 0x1B, VO.C_PLAY_DEAD: 0x227, VO.C_HOLD: 0x185, VO.C_SPEAK: 0x1CF,
            VO.C_BEG: 0x20D}
UA_ROLL = (0x228, 0x229)
UA_TRICK_0x69 = 0x213
TOY_CONCEPTS = (VO.C_BALL, VO.C_STICK, VO.C_MILK_BOTTLE, VO.C_TOSS_TOY, VO.C_FOOD_BOWL, VO.C_BRUSH,
                VO.C_CLOTHES, VO.C_SHELL)


def _focus(b):
    """The voice focus, NULL once its pet is gone (XTSmartPtr; PORT: gone = not among the pets of
    the pet's run)."""
    vr = VO.voice_of(b.pet.run)
    f = vr.focus
    if f is not None and f not in PS.pet_brains(b.pet.run):
        vr.focus = f = None
    return f


class VoiceMixin:
    """PetSprite members for the voice."""

    def voice_phrase_0x35(self):
        """HandleEvents' event 0x35: g_VoiceRec+0xC, the phrase of this frame."""
        return VO.voice_of(self.pet.run).phrase

    def voice_pet_name(self):
        """The pet's name, +0x369A (InitAlpoSprite copies its LoadInfo's): the adopted entry's, found
        by the LoadInfo id (+0x3698) when the pet has no entry (a fixture's LNZ pet)."""
        e = getattr(self, 'entry', None)
        if e is None:
            ses = getattr(self.pet.run, 'session', None)
            sid = self.pet.s.get('sid')
            for x in (ses.adopted if ses is not None else ()):
                if x.get('id') == sid:
                    e = x
                    break
        return e.get('name', '') if e else ''

    def handle_voice_recognition(self):
        """PetSprite::HandleVoiceRecognition 0x0056C3D0 (vslot 0x610): the tokens last to first:
        GetSecondsSinceFrame (vslot 0x348) >= 20 and index >= 3 -> removed; else an unhandled one
        -> ReactToVoiceInterpretation(g_Voice.GetConceptForPhrase(phrase, this)) (vslot 0x614),
        marked handled.  None reacted and +0x4917 (event 0x34 this tick) -> React(-2)."""
        reacted = False
        i = len(self.voice) - 1
        while i >= 0:
            v = self.voice[i]
            if GM.c_div(self.frame() - v.frame, 14) >= 0x14 and i >= 3:
                del self.voice[i]
            elif not v.handled:
                vr = VO.voice_of(self.pet.run)
                c = vr.dict.concept_for_phrase(v.phrase, self.voice_pet_name(), vr.adopted())
                self.ev('voiceConcept', v.phrase, c)
                self.react_to_voice_interpretation(c)
                v.handled = 1
                reacted = True
            i -= 1
        if not reacted and self.f4917:
            self.react_to_voice_interpretation(-2)

    def react_to_voice_interpretation(self, c):
        """PetSprite::ReactToVoiceInterpretation 0x0056C510 (vslot 0x614)(concept).  flag = the
        active goal's +0x139 (gm vslot 0xC); concept > 0x12 not in g_Voice (GetConcept 0x005355F0)
        -> nothing.  The focus is this pet and the concept is not -2 / 0 / 2 -> it is set again
        (0x006434C4 = frame); a concept other than myName while another pet has the focus ->
        nothing.  Then by concept (else no-ops: the vslot 0x42C GetFreeToAutoLook calls and the
        Word token getter are not made):
          1 myName: the focus = this; flag -> ReactToSound(0x190).
          -2 / 2 noise / otherName: DramaManager 0x00538000(1) on +0x4BD0 (no frame list is ever
            written: 100, no draw, unused); flag and +0x3EA4 -> ReactToSound(0x190).
          0 generalSound: flag -> ReactToSound(0x190).
          3 / 4 yes / no: 4 -> DeleteAllGoalsBeyondIndex(-1, 0); flag -> GoalToken(0x4D, 100,
            Empty, Empty, 0x190, concept == 3, 0).
          9..0x11 tricks: sit 0x1B, rollover percentChance(50) ? 0x228 : 0x229, playDead 0x227,
            hold 0x185, speak 0x1CF, up / down / hide the trick memory (below), beg 0x20D; flag ->
            ReactToSound(UAction).
          toys (ball, stick, milkBottle, tossToy, foodBowl, brush, clothes, shell): flag -> t =
            GenericFindToyMatch(AdjMatch(adj 2 == 0x1A), 0) (the concept is not used: every toy
            word looks for a shell / doubloon / diamond); t and percentChance(MapTraitToRange(10,
            0x1E, 0x55)) and adj 8 < 100 and !GetRooted and nothing holds it -> GoalToken(7,
            100, t, cursor, 0, -1, -1); t -> ReactToSound(t, 0x192); none -> ReactToSound(0x190).
          7 comeHere: flag -> a30 = percentChance(adj 1 == 0 ? 50 : 80) ? 1 : 0x1B, a28 =
            percentChance(40) ? 0x1E : 2, GoalToken(0x4C, 100, cursor, cursor, a28, +0x3E08 / 2,
            a30).
          -1 / 5 / 6 / 8 / 0x12 / 0x19 chewMan / future: nothing ("doll" does nothing)."""
        gm = self.gm
        flag = gm.active_goal_token().f139
        vr = VO.voice_of(self.pet.run)
        if c > 0x12 and not vr.dict.get_concept(c):
            return
        focus = _focus(self)
        if focus is self and c not in (-2, 0, 2):
            vr.focus = self
            vr.focus_frame = self.frame()
        if c != 1 and focus is not None and focus is not self:
            return

        def sound(ua, sp1=EMPTY, sp2=EMPTY, a2c=0, a30=0):
            gm.add_goal(GM.GoalToken(GOAL_REACT_TO_SOUND, 100, sp1, sp2, ua, a2c, a30))

        if c == VO.C_MY_NAME:
            vr.focus = self
            vr.focus_frame = self.frame()
            if flag:
                sound(UA_HEARD)
        elif c in (-2, VO.C_OTHER_NAME):
            if flag and self.f3EA4:
                sound(UA_HEARD)
        elif c == VO.C_GENERAL_SOUND:
            if flag:
                sound(UA_HEARD)
        elif c in (VO.C_POSITIVE, VO.C_NEGATIVE):
            if c == VO.C_NEGATIVE:
                gm.delete_all_goals_beyond_index(-1, False)
            if flag:
                gm.add_goal(GM.GoalToken(GOAL_REACT_TO_YES_NO, 100, EMPTY, EMPTY, UA_HEARD,
                                         int(c == VO.C_POSITIVE), 0))
        elif VO.C_SIT <= c <= VO.C_BEG:
            if c == VO.C_ROLLOVER:
                ua = UA_ROLL[0] if self.percent_chance(0x32) else UA_ROLL[1]
            elif c in (VO.C_UP, VO.C_DOWN, VO.C_HIDE):
                ua = None
                if c == VO.C_UP:
                    r = self.get_random_new_trick_for_this_gesture(1)
                    if r[0] == 0x69:
                        ua = UA_TRICK_0x69
                    elif r[1] != -1:
                        ua = r[1]
                if ua is None:
                    r = self.get_random_new_trick_for_this_gesture(1)
                    ua = UA_TRICK_0x69 if r[0] == 0x69 else (r[1] if r[1] != -1 else 0x20D)
            else:
                ua = TRICK_UA[c]
            if flag:
                sound(ua)
        elif c in TOY_CONCEPTS:
            if flag:
                from goalfilters import _adj_match
                t = self.generic_find_toy_match(_adj_match((2, 0, 0x1A)), False)  # [ORIG-BUG OB-57]
                if t is not None:
                    if (self.percent_chance(self.map_trait_to_range(10, 0x1E, 0x55))
                            and self.get_adj_value_of(t, 8) < 100 and not self.get_rooted_of(t)
                            and self.get_sprite_holding_sprite1(t) is None):
                        gm.add_goal(GM.GoalToken(GOAL_BRING_SPRITE_TO_SPRITE, 100, t, self.cursor_sprite,
                                                 0, -1, -1))
                    else:
                        sound(UA_TOY_HEARD, t)
                else:
                    sound(UA_HEARD)
        elif c == VO.C_COME_HERE:
            if flag:
                a30 = 1 if self.percent_chance(0x32 if self.get_adj_value(1) == 0 else 0x50) else 0x1B
                a28 = 0x1E if self.percent_chance(0x28) else 2
                cur = self.cursor_sprite
                sound(a28, cur, cur, GM.c_div(self.f3E08, 2), a30)

    def get_random_new_trick_for_this_gesture(self, g):
        """PetSprite::GetRandomNewTrickForThisGesture 0x00517200 (vslot 0x894)(gesture 0..4) -> a
        20-byte row (5 dwords): plus = g_ShlGlobals+0x274 and !AmIHostChar (vslot 0x92C) and
        GetIsAdult (vslot 0x468) and percentChance(MapTraitToRange(5, 0x19, 0x4B)); a dog
        (GetAdjValue(1) == 1): the `dogPlus` table when plus, else `dog`; a cat: `cat` (plus is
        still evaluated first); row rand2(0, n - 1) (faithful/breedinit.js TRICK_TABLES)."""
        import petinit as PI
        plus = False
        if getattr(self.shl, 'f274', 0) and not self.am_i_host_char() and self.get_is_adult():
            plus = self.percent_chance(self.map_trait_to_range(5, 0x19, 0x4B))
        t = PI.trick_tables()[g]
        rows = (t['dogPlus'] if plus else t['dog']) if self.get_adj_value(1) == 1 else t['cat']
        return rows[GM.rand2(self, 0, len(rows) - 1)]

    def look_at_user_ear_cock(self):
        """PetSprite::LookAtUserEarCock 0x0048F170 (vslot 0x6B0): +0x303C = 4; SetHeadTracking(0,
        NULL, 0, 0x9C4, 0); rot = (percentChance(50) ? 1 : -1) * rand2(10, 20); tilt = rand2(0,
        15); cock = (percentChance(50) ? 1 : -1) * rand2(5, 0x16); head rotation fudger (+0x408)
        aim NormalizeAngle(rot - +0x31F8), tilt (+0x4C0) tilt, cock (+0x578) cock; +0x3240 = 2,
        +0x3230 = 0."""
        self.vm.head_track_acuteness = 4                        # +0x303C
        self.set_head_tracking(0, EMPTY, 0, 0x9C4, 0)
        s = 1 if self.percent_chance(0x32) else -1
        rot = s * GM.rand2(self, 10, 0x14)
        tilt = GM.rand2(self, 0, 0xF)
        s = 1 if self.percent_chance(0x32) else -1
        cock = s * GM.rand2(self, 5, 0x16)
        self.ev('fudger.setAimTarget', 0x408, norm_angle(rot - getattr(self, 'f31F8', 0)))
        self.ev('fudger.setAimTarget', 0x4C0, tilt)
        self.ev('fudger.setAimTarget', 0x578, cock)
        self.vm.look_mode = 2                                  # [0x3240]
        self.vm.f3230 = 0                                      # [0x3230]


OVERRIDES = ('voice_phrase_0x35', 'handle_voice_recognition')


# --------------------------------------------------------------------------------------------
# goals

def goal_react_to_sound_execute(b, g):
    """GoalReactToSound::Execute 0x004E59C0 (goal 0x4C; mode +0x3C): +0x139 = 0.  Status 0: mode 0
    -> DetachSprites(rand2(5, 10), 0x29A) (vslot 0x3A4), p = MapTraitToRange(10, 10, 0x32),
    crand(100) < p and sp1 not Empty -> mode 1.  Then mode 0: DetachSprites(rand2(5, 10), 0x29A)
    again, plan 0x48 ReactToSound with a28 = goal a2c ? 0x191 : goal a28; mode 1: LookAtSprite1(sp1)
    (vslot 0x6AC), plan = goal a28, plan a28 = goal a2c, plan a2c = goal a30 (the toy words' 0x192
    is out of the plan range: a bug kept); mode >= 2: as status 3.  Status 3: a2c and mode < 1
    and sp1 not Empty -> mode + 1, the active goal's status 0 + UpdateGoals (gm vslot 0x14); else
    5.  Status 4: the active goal's status = 5."""
    g.f139 = 0
    if g.status == 0:
        if g.f3C == 0:
            b.detach_sprites(GM.rand2(b, 5, 0xA), DETACH_ALL)
            p = b.map_trait_to_range(10, 10, 0x32)
            if crand(b.rng, 100) < p and g.sp1 is not EMPTY:
                g.f3C += 1
        if g.f3C == 0:
            b.detach_sprites(GM.rand2(b, 5, 0xA), DETACH_ALL)
            g.pt.plan = PLAN_REACT_TO_SOUND
            g.pt.a28 = UA_REACT_DEFAULT if g.a2c else g.a28
            return
        if g.f3C == 1:
            b.look_at_sprite1(g.sp1)
            g.pt.plan = g.a28
            g.pt.a28 = g.a2c
            g.pt.a2c = g.a30
            return
        _react_to_sound_status3(b, g)
        return
    if g.status == 3:
        _react_to_sound_status3(b, g)
    elif g.status == 4:
        b.gm.active_goal_token().status = 5


def _react_to_sound_status3(b, g):
    if g.a2c and g.f3C < 1 and g.sp1 is not EMPTY:
        g.f3C += 1
        b.gm.active_goal_token().status = 0
        b.gm.update_goals()
    else:
        g.status = 5


def goal_react_to_yes_no_execute(b, g):
    """GoalReactToYesNo::Execute 0x004E5B90 (goal 0x4D; a28 1 yes / 0 no): +0x139 = 0.  Status 0:
    mode 0: yes -> plan 0x36 Metascript, a28 0x193; no -> DetachSprites(rand2(10, 0x14), 0x29A),
    plan 0x59 Sprayed, a28 0x1FE, a2c 0; mode 1: plan 0x1A Emotional, a28 1 (UAction 1: it only
    stands), a2c 0, a30 stays -1 (no eyes) [ORIG-BUG OB-630]; mode >= 2: as status 3.  Status 3: yes and mode 0 -> mode 1, the active goal's status 0 + UpdateGoals; else
    5.  Status 4: the active goal's status = 5."""
    g.f139 = 0
    if g.status == 0:
        if g.f3C == 0:
            if g.a28:
                g.pt.plan = PLAN_METASCRIPT
                g.pt.a28 = UA_YES
            else:
                b.detach_sprites(GM.rand2(b, 0xA, 0x14), DETACH_ALL)
                g.pt.plan = PLAN_SPRAYED
                g.pt.a28 = UA_NO
                g.pt.a2c = 0
            return
        if g.f3C == 1:
            g.pt.plan = PLAN_EMOTIONAL
            g.pt.a28 = 1
            g.pt.a2c = 0
            return
    if g.status in (0, 3):
        if g.a28 and g.f3C == 0:
            g.f3C = 1
            b.gm.active_goal_token().status = 0
            b.gm.update_goals()
        else:
            g.status = 5
    elif g.status == 4:
        b.gm.active_goal_token().status = 5


def goal_bring_sprite_to_sprite_execute(b, g):
    """GoalBringSpriteToSprite::Execute 0x004D55B0 (goal 7; sp1 the toy, sp2 who gets it):
    +0x139 = 1.  Status 0: sp1 in a strong container (vslot 0x360) -> 5; mode = 0 in a container
    (vslot 0x35C) / 2 already held (+0x330C == sp1) / 1; 0 -> plan 0x61 SwatSprite; 1 -> plan
    0x54 SnagHangFromSprite when CanISnagHang (vslot 0x3A0) and sp1 is held by the cursor (vslot
    0x334) and g_ShlGlobals+0x30, else 0x41 PickUpSprite, a28 = a2c = 0; 2 -> plan 6
    BringSpriteToSprite.  Status 3: mode < 2 -> the active goal's status 0 + UpdateGoals; else 5.
    Status 4: 5."""
    g.f139 = 1
    if g.status == 0:
        if b.is_sprite_in_strong_container1(g.sp1):
            g.status = 5
            return
        if b.is_sprite_in_container1(g.sp1):
            g.f3C = 0
        else:
            g.f3C = 2 if b.vm_sprite_330C() is g.sp1 else 1
        if g.f3C == 0:
            g.pt.plan = PLAN_SWAT_SPRITE
        elif g.f3C == 1:
            if b.can_i_snag_hang() and b.is_sprite_being_held_by_cursor1(g.sp1) and b.vm.env.shl_30:
                g.pt.plan = PLAN_SNAG_HANG_FROM_SPRITE
            else:
                g.pt.plan = PLAN_PICK_UP_SPRITE
            g.pt.a28 = 0
            g.pt.a2c = 0
        else:
            g.pt.plan = PLAN_BRING_SPRITE_TO_SPRITE
        return
    if g.status == 3:
        if g.f3C < 2:
            b.gm.active_goal_token().status = 0
            b.gm.update_goals()
        else:
            g.status = 5
    elif g.status == 4:
        g.status = 5


# --------------------------------------------------------------------------------------------
# plans

def plan_react_to_sound(b, pt):
    """PlanReactToSound::Execute 0x00502B60 (plan 0x48; a28 the UAction).  Status 0: status 1,
    +0x50 = rand2(5, 0xC), EyesWideOpen (vslot 0x3C4); |GetSpriteRotation1(self)| > 0x5F and
    crand(100) < 70 -> SetupGoToStep(pt, 8) (gm vslot 0x68), done.  Then: n = ticks / 14 + 1, or,
    with a phrase token queued (+0x4B5C, 0x0056C310(0)), GetSecondsSinceFrame(the first's = the
    newest's frame, petsensors.push_phrase);
    +0x58 -= 1; by step: 0.0 LookAtUserEarCock, PlayUAction4(a28, 1, sp1, sp2, 1); 1.0
    HandleRewarded(the active goal's sp1, Empty, 1, 0) + PlanSuccess; 2.0 LookAtUser, crand(100)
    < 50 -> BounceToRotation1(rotation < 0 ? rand2(-0x40, 0) : rand2(0, 0x40)), else
    PlayUAction4(0x23, 1, sp1, sp2, 1); 2.2 SetupGoToStep(pt, 0), done.  The plan unchanged: phase
    1 and n > 7 -> PlanFailure; phase 2 -> status 5 + UpdatePlan; phase 3 -> PlanFailure."""
    before = pt.plan
    if pt.status == 0:
        pt.status = 1
        pt.f50 = GM.rand2(b, 5, 0xC)
        b.eyes_wide_open()
        r = b.get_sprite_rotation1(b.sprite)
        if abs(r) > 0x5F and crand(b.rng, 100) < 0x46:
            b.gm.setup_go_to_step(pt, 8)
            return
    n = pt.ticks14 + 1
    if b.voice:
        n = GM.c_div(b.frame() - b.voice[0].frame, 14)
    pt.f58 -= 1
    s = pt.step
    if s == 0:
        b.look_at_user_ear_cock()
        b.play_uaction4(pt.a28, 1, pt.sp1, pt.sp2, 1)
    elif s == 4:
        _reward_and_succeed(b)
        return
    elif s == 8:
        b.look_at_user()
        if crand(b.rng, 100) < 0x32:
            if b.get_sprite_rotation1(b.sprite) < 0:
                rot = GM.rand2(b, -0x40, 0)
            else:
                rot = GM.rand2(b, 0, 0x40)
            b.bounce_to_rotation1(rot)
        else:
            b.play_uaction4(0x23, 1, pt.sp1, pt.sp2, 1)
    elif s == 10:
        b.gm.setup_go_to_step(pt, 0)
        return
    if before != pt.plan:
        return
    ph = GM.c_rem(pt.step, 4)
    if ph == 1 and n > 7:
        b.gm.plan_failure()
        return
    _plan_tail(b, pt, before)


STATES = {}
PLANS = {PLAN_REACT_TO_SOUND: plan_react_to_sound}
GOAL_EXECUTES = {GOAL_REACT_TO_SOUND: goal_react_to_sound_execute,
                 GOAL_REACT_TO_YES_NO: goal_react_to_yes_no_execute,
                 GOAL_BRING_SPRITE_TO_SPRITE: goal_bring_sprite_to_sprite_execute}


def merge_into(PB):
    """goallove.merge_into(PB) unless already done, then this module's mixin (OVERRIDES and what
    Brain lacks) and dicts."""
    if not all(k in PB.GOAL_EXECUTES for k in GLO.GOAL_EXECUTES):
        GLO.merge_into(PB)
    for k, v in vars(VoiceMixin).items():
        if not k.startswith('__') and (k in OVERRIDES or not hasattr(PB.Brain, k)):
            setattr(PB.Brain, k, v)
    PB.STATES.update(STATES)
    PB.PLANS.update(PLANS)
    PB.GOAL_EXECUTES.update(GOAL_EXECUTES)


# --------------------------------------------------------------------------------------------
# self-test

CALICO = GE.CALICO
BULLDOG = GE.BULLDOG
# name: (lnz, [(tick, utterance or audio level)], scene)
VOICE_CASES = {
    'sit': (CALICO, [(5, 'sit')], 'Family_Room'),
    'name': (BULLDOG, [(5, 'Rex')], 'Family_Room'),
    'good': (CALICO, [(5, 'good')], 'Family_Room'),
    'no': (BULLDOG, [(5, 'no')], 'Family_Room'),
    'come-here': (BULLDOG, [(5, 'come')], 'Family_Room'),
    'roll-over': (BULLDOG, [(5, 'roll over')], 'Family_Room'),
    'up': (BULLDOG, [(5, 'up')], 'Family_Room'),
    'fetch-ball': (BULLDOG, [(5, 'fetch the'), (6, 'ball')], 'Family_Room'),
    'noise': (CALICO, [(5, 'xyzzy')], 'Family_Room'),
    'doll': (BULLDOG, [(5, 'doll')], 'Family_Room'),
}
VOICE_SEEDS = {}


def selftest(name, seed=1, ticks=1500, verbose=True):
    """A brain pet named Rex (the only adopted name) in a bare SceneRun; the utterances heard by a
    stand-in engine (its VoiceRec kept on the run); each frame: the DoDrawFrame events
    (tools/voice.py frame_events' logic), run.step(), the phrase reset.  Ends when the voice
    goals are over."""
    import scene as S
    import sceneanim as SA
    import petbrain as PB
    merge_into(PB)
    lnz, says, scene = VOICE_CASES[name]
    run = SA.SceneRun(scene, None, seed)
    p = run.add_pet(os.path.join(S.ROOT, 'res', lnz), [], (480, 600), brain=True)
    b = p.brain
    b.init_goalexec()
    b.know_run_toys()
    b.entry = {'name': 'Rex'}
    vr = VO.voice_of(run)
    vr.adopted_names = ['Rex']
    eng = VO.StandInEngine()
    vr.engine = eng
    eng.vr = vr
    eng.connected = True
    eng.vocabs = {'BaseVocab': list(vr.words), VO.PET_NAME_VOCAB: ['Rex']}
    eng.enabled = {'BaseVocab', VO.PET_NAME_VOCAB}
    vr.mic_on()
    for _ in range(3):
        run.step()
    draws = []
    GLO._trace_draws(b.rng, draws)
    out = {'name': name, 'goals': [], 'plans': [], 'concepts': [], 'end': None, 'unported': set()}
    if verbose:
        print('== %s (%s) seed %d' % (name, lnz.split('/')[1], seed))
    last = None
    nrun = len(run.events)
    seen = False
    for _t in range(ticks):
        for tk, u in says:
            if tk == _t:
                eng.hear(u) if isinstance(u, str) else eng.audio_level(u)
        if vr.phrase != VO.PHRASE_NONE:
            PS.push_event_to_all_petz(run, 0x35, PS.EMPTY, PS.EMPTY, None)
        d0 = len(draws)
        run.step()
        vr.phrase = VO.PHRASE_NONE
        for (_tk, _i, what, a) in run.events[nrun:]:
            if what == 'pet' and a and a[0] == 'brain':
                e = a[1:]
                if e[0] == 'voiceConcept':
                    out['concepts'].append(e[2])
                elif e[0] in ('unported', 'goal.unported', 'plan.unported', 'state.unported'):
                    out['unported'].add(tuple(e[:2]))
        nrun = len(run.events)
        g = b.gm.goals[0]
        if g.goal in GOAL_EXECUTES and g.goal not in out['goals']:
            out['goals'].append(g.goal)
        if g.goal in GOAL_EXECUTES and g.pt.plan not in out['plans']:
            out['plans'].append(g.pt.plan)
        key = (g.goal, g.status, g.f3C, g.pt.plan, g.pt.step, b.sm.cur)
        own = any(w is not None for w, v in draws[d0:])
        if verbose and (key != last or own):
            print('  t%-4d g%3d st%d m%d p%3d %2d.%d | state %02X | draws %s' % (
                run.tick, g.goal, g.status, g.f3C, g.pt.plan, GM.c_div(g.pt.step, 4),
                GM.c_rem(g.pt.step, 4), b.sm.cur, GE._fmt_draws(draws[d0:])))
        last = key
        busy = g.goal in GOAL_EXECUTES or any(t.goal in GOAL_EXECUTES for t in b.gm.goals)
        seen = seen or busy
        if seen and not busy:
            out['end'] = run.tick
            break
    return out


# what each case must show: (concept(s) seen, the first voice goal or None)
EXPECT = {'sit': ([VO.C_SIT], GOAL_REACT_TO_SOUND), 'name': ([VO.C_MY_NAME], GOAL_REACT_TO_SOUND),
          'good': ([VO.C_POSITIVE], GOAL_REACT_TO_YES_NO), 'no': ([VO.C_NEGATIVE], GOAL_REACT_TO_YES_NO),
          'come-here': ([VO.C_COME_HERE], GOAL_REACT_TO_SOUND),
          'roll-over': ([VO.C_ROLLOVER], GOAL_REACT_TO_SOUND), 'up': ([VO.C_UP], GOAL_REACT_TO_SOUND),
          'fetch-ball': ([VO.C_FETCH_PREFIX, VO.C_BALL], GOAL_REACT_TO_SOUND),
          'noise': ([VO.C_GENERAL_SOUND], GOAL_REACT_TO_SOUND), 'doll': ([VO.C_CHEW_MAN], None)}


def main(argv):
    seeds = [int(a) for a in argv if a.isdigit()]
    names = [a for a in argv if not a.isdigit()]
    ok = True
    for name in names or list(VOICE_CASES):
        for seed in seeds or VOICE_SEEDS.get(name, (1, 2)):
            r = selftest(name, seed, 200 if EXPECT[name][1] is None else 1500)
            want_c, want_g = EXPECT[name]
            bad = [u for u in r['unported'] if (u[0] == 'goal.unported' and u[1] in GOAL_EXECUTES)
                   or (u[0] == 'plan.unported' and u[1] in PLANS)]
            print('  -> concepts %s goals %s plans %s, ended %s, unported %s' % (
                r['concepts'], r['goals'], r['plans'], r['end'], sorted(r['unported'])))
            good = r['concepts'] == want_c and not bad
            if want_g is None:
                good = good and not r['goals']
            else:
                good = good and r['goals'][:1] == [want_g] and r['end'] is not None
            if not good:
                print('  !! %s seed %d' % (name, seed))
                ok = False
    print('OK' if ok else 'FAIL')
    return 0 if ok else 1


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
