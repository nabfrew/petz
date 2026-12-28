#!/usr/bin/env python3
"""Two pets face to face (docs/reverse-engineering/notes/goalsocial.md "Face to face"): the goals that bring two pets nose
to nose and play a two-part Maltoscript (IdleWithPet, the most-reached unported goal of the two-pet
runs, and the other StandardFaceToFaceGoalLogic goals).  Transcribed from the disassembly of
`Petz 4.exe`:

  goals   0x2D GoalIdleWithPet::Execute 0x004DEC00, 0x14 GoalDealWithEnemy::Execute 0x004D93D0,
          0x22 GoalGreetPet::Execute 0x004DCDD0, 6 GoalBondWithBuddy::Execute 0x004D5510
  pet     StandardFaceToFaceGoalLogic 0x004EF3A0 (vslot 0x800), SetupFaceToFaceMaltoscript
          0x004EF450 (0x804), StartFaceToFaceMaltoscript 0x004EF4C0 (0x808), PlayMaltoUAction4
          0x0048F780 (0x6D0), BeContactedBySprite4 0x0048E020 (0x628), GetOnscreenIfNeeded
          0x004C5E20 (0x528), GetNosePointIfFacingForward 0x0051B060 (0x8F0), AmIAChildToYou
          0x0051C970 (0x920)
  plans   0x1F PlanGetFaceToFace::Execute 0x004F8040 (byte table 0x004F88C8, dword table
          0x004F888C), 0x33 PlanMaltoscript::Execute 0x004FCBA0
  states  2 StateMaltoscript::Execute 0x004A1020, 0x47 StateContactee::Execute 0x00496740

The chain: the initiator's goal (a28 != 0; MCIFilter's event 0x13) starts with
SetupFaceToFaceMaltoscript: plan 0x1F, a2c = the plan that ends the contact (0x33), a30 = the
distance, and event 0x1A to the other pet, whose own goal of the same kind (a28 0, MCIFilter's
event == ev2) runs plan 0x1F from step 10 (onscreen, near, turned, then BeContactedBySprite4:
StateContactee until the partner's plan becomes a2c).  The initiator walks up (0.0), waits for
the partner's state 0x47 (1.x), walks to its nose (5.0) and docks (6.0); both goals then switch
to mode 1, StartFaceToFaceMaltoscript: plan 0x33 PlayMaltoUAction4(ua1, ua2) -> StateMaltoscript,
each pet playing the half the other did not take, synchronised through the script VM's dialog
state ([0x1d8], tools/scriptvm.py: startBlockDialogSynch / startBlockListen / doneTalking /
StopWaitingForOtherPet).

Same conventions as tools/goalsocial.py; FaceMixin holds the PetSprite members.  Every rand()
draw is made in the original's order.

Self-test: `python tools/goalface.py [variant ...] [seed ...]`.
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import goalmanager as GM  # noqa: E402
import goalexec as GE  # noqa: E402
import goalsocial as GSO  # noqa: E402
import petsensors as PS  # noqa: E402
from goalexec import crand, cdiv, EMPTY, _plan_tail, _reward_and_succeed  # noqa: E402
from goalexec import norm_angle  # noqa: E402
from locomote import round_dist  # noqa: E402

ST_MALTOSCRIPT = 2
ST_CONTACTEE = 0x47

PLAN_GET_FACE_TO_FACE = 0x1F
PLAN_MALTOSCRIPT = 0x33
PLAN_NIP_AT_PET = 0x3D

ST_NIPPER = 0x4C
ST_NIPPEE = 0x4D
ST_NIP_TO_WRESTLE = GSO.ST_NIP_TO_WRESTLE   # 0x4E
ST_WRESTLER = GSO.ST_WRESTLER
ST_WRESTLEE = GSO.ST_WRESTLEE

GOAL_BOND_WITH_BUDDY = 6
GOAL_DEAL_WITH_ENEMY = 0x14
GOAL_GREET_PET = 0x22
GOAL_IDLE_WITH_PET = 0x2D
GOAL_NIP_AT_PET = 0x41

EV_FACE_TO_FACE = 0x1A               # SetupFaceToFaceMaltoscript's event to the partner
EV_NIP_AT_PET = 0x1B                 # GoalNipAtPet's (the same Setup, plan 0x3D)
UA_HISS = 0x61
UA_PLAY_BOW = 0x5D
UA_NIP_WALK = 0x47                   # GetNipperAction's walk-to-the-nose return
DETACH_ALL = 0x29A
FUDGER_ROTATION = 0x1E0


def _brain(sp):
    return PS.brain_of(sp)


class FaceMixin:
    """PetSprite members of the face-to-face chain."""

    # -- the goal side ---------------------------------------------------------------------------
    def standard_face_to_face_goal_logic(self, g, ua1, ua2, n):
        """PetSprite::StandardFaceToFaceGoalLogic 0x004EF3A0 (vslot 0x800)(goal, UAction ua1, ua2,
        int n).  Status 0: mode (+0x3C) 0 -> DetachSprites(-1, 0x29A) (vslot 0x3A4),
        SetupFaceToFaceMaltoscript(g, n, 0x1A, 0x33) (vslot 0x804); mode 1 ->
        StartFaceToFaceMaltoscript(g, ua1, ua2) (vslot 0x808).  Status 3: mode 0 -> the active
        goal's status = 0, mode = 1, UpdateGoals (GoalManager vslot 0x14); else 5.  Status 4 ->
        5.  No draws.  (Ghidra shows the second argument passed to 0x804: it is the fourth, n.)"""
        st = g.status
        if st == 0:
            if g.f3C == 0:
                self.detach_sprites(-1, DETACH_ALL)
                self.setup_face_to_face_maltoscript(g, n, EV_FACE_TO_FACE, PLAN_MALTOSCRIPT)
            elif g.f3C == 1:
                self.start_face_to_face_maltoscript(g, ua1, ua2)
        elif st == 3:
            if g.f3C != 0:
                g.status = 5
                return
            self.gm.active_goal_token().status = 0
            g.f3C = 1
            self.gm.update_goals()
        elif st == 4:
            g.status = 5

    def setup_face_to_face_maltoscript(self, g, n, ev, plan):
        """PetSprite::SetupFaceToFaceMaltoscript 0x004EF450 (vslot 0x804)(goal, int n, EventName
        ev, int plan): plan 0x1F GetFaceToFace; sp2's active goal (its GoalManager vslot 0xC) of
        this goal's kind with a28 != 0 (it started first) -> a28 = 0, a30 = -1; plan a28 = a28,
        a2c = plan; a28 != 0 -> plan a30 = n, sp2 PushEvent(ev, g_EmptySprite, this) (vslot
        0x77C).  No draws."""
        g.pt.plan = PLAN_GET_FACE_TO_FACE
        o = self.get_active_goal_of(g.sp2)
        if o is not None and o.goal == g.goal and o.a28 != 0:
            g.a28 = 0
            g.a30 = -1
        g.pt.a28 = g.a28
        g.pt.a2c = plan
        if g.a28 != 0:
            g.pt.a30 = n
            self.push_event_to(g.sp2, ev, EMPTY, self.sprite)

    def start_face_to_face_maltoscript(self, g, ua1, ua2):
        """PetSprite::StartFaceToFaceMaltoscript 0x004EF4C0 (vslot 0x808)(goal, UAction ua1, ua2):
        Personality::DoIKnowOfSprite(sp2) false -> SetFreshPetAffinity(sp2) (vslot 0x750);
        Personality::GetAffinity(sp2's GUID) not found -> SetFreshPetAffinity(sp2) (one rand2(1,
        16) draw each time it runs); plan 0x33 Maltoscript; a28 != 0 -> plan a28 / a2c = ua1 /
        ua2, else = those of sp2's active goal's plan (+0x68 / +0x6C); plan a30 = 0; +0x138 =
        1."""
        sp2 = g.sp2
        if not self.do_i_know_of_sprite(sp2):
            self.set_fresh_pet_affinity(sp2)
        found, _d = self.get_affinity(sp2)
        if not found:
            self.set_fresh_pet_affinity(sp2)
        g.pt.plan = PLAN_MALTOSCRIPT
        if g.a28 != 0:
            g.pt.a28 = ua1
            g.pt.a2c = ua2
        else:
            o = self.get_active_goal_of(sp2)
            g.pt.a28 = o.pt.a28
            g.pt.a2c = o.pt.a2c
        g.pt.a30 = 0
        g.f138 = 1

    # -- the pet side ----------------------------------------------------------------------------
    def play_malto_uaction4(self, ua1, ua2, flag, sp):
        """PetSprite::PlayMaltoUAction4 0x0048F780 (vslot 0x6D0)(UAction ua1, ua2, bool, sp):
        +0x3E7C = ua1, +0x3E80 = ua2, +0x4B30 = sp, +0x4B98 = flag, ResetStack(0, 5),
        NewState(2)."""
        self.f3E7C = ua1
        self.f3E80 = ua2
        self.f4B30 = sp
        self.f4B98 = int(bool(flag))
        self.reset_stack(0, 5)
        self.new_state(ST_MALTOSCRIPT)

    def be_contacted_by_sprite4(self, sp, a, ua, flag):
        """PetSprite::BeContactedBySprite4 0x0048E020 (vslot 0x628)(sp, int a, UAction ua, bool):
        +0x4B20 = sp, +0x3C94 = a (the plan, or with flag 0 the state, the contact waits for),
        +0x4B34 = ua, +0x3C98 = flag, ResetStack(0, 5), NewState(0x47)."""
        self.f4B20 = sp
        self.f3C94 = a
        self.f4B34 = ua
        self.f3C98 = int(bool(flag))
        self.reset_stack(0, 5)
        self.new_state(ST_CONTACTEE)

    def get_onscreen_if_needed(self):
        """PetSprite::GetOnscreenIfNeeded 0x004C5E20 (vslot 0x528)(XTPoint *): the own draw rect
        (vslot 0x32C) against g_ShlGlobals' playpen shrunk by 0x32: L > R', R < L', T > B', B <
        T'; none, or a newborn (vslot 0x45C) -> (False, None); else the log "### NOT ONSCREEN
        ENOUGH; LOCOMOTING ONSCREEN", the point = GetSpriteLocation1(this) with x = R' - +0x3E08
        (L > R'), x = L' + +0x3E08 (R < L'), y = B' - +0x3E0C (T > B'), y = T' + +0x3E0C (B <
        T'), in that order -> (True, point).  No draws."""
        L, T, R, B = self.get_sprite_draw_rect1(self.sprite)
        p0, p1, p2, p3 = self.pet.run.playpen
        l0, t0, r0, b0 = p0 + 0x32, p1 + 0x32, p2 - 0x32, p3 - 0x32
        a, bb, c, d = L > r0, R < l0, T > b0, B < t0
        if not (a or bb or c or d):
            return False, None
        if self.get_is_newborn():
            return False, None
        self.ev('log', '### NOT ONSCREEN ENOUGH; LOCOMOTING ONSCREEN')
        x, y = self.get_sprite_location1(self.sprite)
        if a:
            x = r0 - self.f3E08
        if bb:
            x = l0 + self.f3E08
        if c:
            y = b0 - self.f3E0C
        if d:
            y = t0 + self.f3E0C
        return True, (x, y)

    def get_nose_point_if_facing_forward(self):
        """PetSprite::GetNosePointIfFacingForward 0x0051B060 (vslot 0x8F0): SaveEnvironment(0);
        SetHeadTracking(0, NULL, 0, 0x9C4, 0); head angles +0x320C / +0x3210 / +0x3214 = 0;
        ResetStack(2, 5), SupressNextAutoTransition (vslot 0xBC), PushUAction(1) (the neutral
        pose); two ScriptSprite::PopScript (their rand() draws are real); GetBallPoint(
        MapFromUBall(10)) (the nose); RestoreEnvironment.  PORT: the environment copy of
        goalexec.save_environment."""
        saved = self.save_environment()
        vm = self.vm
        self.set_head_tracking(0, EMPTY, 0, 0x9C4, 0)
        vm.nbs['head'] = [0, 0, 0]
        self.reset_stack(2, 5)
        vm.suppress = 1
        self.push_uaction(1)
        vm.pop_script()
        vm.pop_script()
        x, y = self.get_ball_point(self.sprite, self.map_from_uball(10))
        self.restore_environment(saved)
        return (x, y)

    def am_i_a_child_to_you(self, sp):
        """PetSprite::AmIAChildToYou 0x0051C970 (vslot 0x920)(sp): sp a pet (vslot 0x270) and sp's
        AmIAnAdultToYou(this) (vslot 0x91C)."""
        return bool(self.is_this_a_pet(sp) and self.am_i_an_adult_to_you_of(sp, self.sprite))

    def get_script_dialog_state(self):
        """ScriptSprite::GetScriptDialogState (vslot 0x38C): [0x1d8]."""
        return self.vm.dialog

    # -- nipping ---------------------------------------------------------------------------------
    def nip_at_pet2(self, sp, flag):
        """PetSprite::NipAtPet2 0x0048F2B0 (vslot 0x6B8)(sp, bool): +0x4B20 = sp, +0x4B7C = 0,
        ResetStack(0, 5), NewState(flag ? 0x4C Nipper : 0x4D Nippee)."""
        self.f4B20 = sp
        self.f4B7C = 0
        self.reset_stack(0, 5)
        self.new_state(ST_NIPPER if flag else ST_NIPPEE)

    def clean_up_after_nipping(self, flag):
        """PetSprite::CleanUpAfterNipping 0x004CCA60 (vslot 0x598)(bool): +0x4990 (nipping) set ->
        +0x4990 = 0; +0x330C (the sprite held) a pet (its vslot 0x10) -> DetachSprites(-1, 0x29A);
        flag -> ResetStack(0, 5), GoalManager vslot 0x5C SetPlanStepStatus(3).  No draws."""
        if not getattr(self, 'f4990', 0):
            return
        self.f4990 = 0
        c = self.vm_sprite_330C()
        if c is not None and self.get_is_petz_of(c):
            self.detach_sprites(-1, DETACH_ALL)
        if flag:
            self.reset_stack(0, 5)
            self.set_plan_step_status(3)

    def get_nipper_action(self):
        """PetSprite::GetNipperAction 0x004CCAC0 (vslot 0x594): d = NormalizeAngle(-0x80 -
        GetSpriteRotation1(+0x4B20) + GetSpriteRotation1(this)); r = (rand() >> 2) % 101 [draw,
        always]; |d| <= 0x1E (facing each other) and +0x4B34 not 0x106 / 0x102 / 0x104: r < 10 ->
        0x106, < 20 -> 0x102, < 30 -> 0x104, < 0x41 -> 0xFE, else 0x100.  Otherwise: the
        partner's GetNosePointIfFacingForward (vslot 0x8F0 on it; its two PopScripts draw),
        +0x3CCC = ProjectPointGivenRotation(that, GetSpriteRotation1(+0x4B20), (0, 0x19), 0);
        a = NormalizeAngle(GetSpriteRotation1(+0x4B20) + rand2(0x78, 0x88) [draw]); script
        setFudgerRate(0, 2000) setFudgerTarget(0, a) alignBallToPtSetup(MapFromUBall(10),
        +0x3CCC, +0x3CD0); 0x47."""
        sp = self.f4B20
        d = norm_angle(-0x80 - self.get_sprite_rotation1(sp) + self.get_sprite_rotation1(self.sprite))
        r = crand(self.rng, 0x65)
        if abs(d) <= 0x1E and self.f4B34 not in (0x106, 0x102, 0x104):
            if r < 0xA:
                return 0x106
            if r < 0x14:
                return 0x102
            if r < 0x1E:
                return 0x104
            return 0x100 if r >= 0x41 else 0xFE
        p = _brain(sp)
        nose = p.get_nose_point_if_facing_forward() if p is not None else self.get_sprite_location1(sp)
        q = self.project_point_given_rotation(nose, self.get_sprite_rotation1(sp), 0, 0x19, 0)
        self.f3CCC = (q[0], q[1])
        a = norm_angle(self.get_sprite_rotation1(sp) + self.rand2(0x78, 0x88))
        self.vm.push_script_elements(GE.V_SET_FUDGER_RATE, 0, 0x7D0, GE.V_SET_FUDGER_TARGET, 0, a,
                                     GE.V_ALIGN_BALL_TO_PT_SETUP, self.map_from_uball(0xA),
                                     q[0], q[1], GE.END)
        return UA_NIP_WALK

    def map_nipper_master_to_slave(self, master):
        """PetSprite::MapNipperMasterToSlave 0x004CCC50 (vslot 0x59C)(master): its +0x4B9A == 0 ->
        1; else its +0x4B34 (byte table 0x004CCCFC, jump table 0x004CCCDC): 0x47 -> PickFrom2(1,
        0xFF) [draw], 0xFE -> 0xFF, 0x100 -> 0x101, 0x102 -> 0x103, 0x104 -> 0x105, 0x106 ->
        0x107, 0x108 -> 0x109; any other -> "## WARNING: Unknown nip master animation:
        MapWrestlerMasterToSlave" (sic) and 0.  The master's +0x4B9A is left set."""
        m = _brain(master)
        if m is None or not getattr(m, 'f4B9A', 0):
            return 1
        ua = getattr(m, 'f4B34', 0)
        if ua == UA_NIP_WALK:
            return self.pick_from2(1, 0xFF)
        v = NIP_MASTER_TO_SLAVE.get(ua)
        if v is None:
            self.ev('log', '## WARNING: Unknown nip master animation: MapWrestlerMasterToSlave')
            return 0
        return v


NIP_MASTER_TO_SLAVE = {0xFE: 0xFF, 0x100: 0x101, 0x102: 0x103, 0x104: 0x105, 0x106: 0x107,
                       0x108: 0x109}


def _ball_point_of(b, sp, ball):
    """sp's GetBallPoint(sp's MapFromUBall(ball)) (vslots 0xF8 / 0xE8 on sp)."""
    p = _brain(sp)
    if p is None:
        return b.get_ball_point(sp, ball)
    return p.get_ball_point(p.sprite, p.map_from_uball(ball))


# --------------------------------------------------------------------------------------------
# States

def state_maltoscript(b, enter, exit_):
    """StateMaltoscript::Execute 0x004A1020 (state 2): one half of a two-pet script.  Enter:
    +0x3EA4 = +0x4B98, +0x4B7C (in synch) = 0, +0x4911 (the partner ended it) = 0, +0x4B78 = 0;
    XTSmartPtr +0x3CD8 (pointer +0x3CE4, the VM's sprite token 3) = +0x4B30 (the partner);
    +0x4B34 = the partner's +0x4B34 == +0x3E7C ? +0x3E80 : +0x3E7C; non-zero -> PushUAction.
    Exit: StopAnySocialDiversion (vslot 0x5E4), +0x3CE4 = NULL, Fudger +0x1E0 SetDriftTarget(0).
    Tick (the enter tick too): IfOffscreenThenAnimateOnscreen (vslot 0x4CC); so = the partner's
    GetScriptDialogState (vslot 0x38C); not in synch: me = own dialog state, in synch = (me 1 and
    so 2) or (me 2 and so 1) -> +0x4B7C; not -> ++0x4B78 > 0x62 -> SetPlanStepStatus(4) and
    return.  In synch, +0x4911 == 0 and so not 1 / 2 -> SetPlanStepStatus(4) and return.
    PopScript (vslot 0x484) still playing -> return.  Cue 5: +0x4B30 the cursor -> LookAtUser,
    else SetHeadTracking(1, +0x4B30, |GetSpriteRotation1(this)| > 0x60, 0x9C4, 0).  Cue 0x11:
    XBrain 1 Increment(MapTraitToRange(0xF, 3, 6)), XBrain 2 Increment(MapTraitToRange(0xF, 1,
    4)), PetzInfo+0x38 = time(NULL).  Script end (bit 0): the partner's state (+0x3D08 vslot 8)
    2 -> its +0x4911 = 1; SetPlanStepStatus(3).  No draws of its own."""
    if enter:
        b.f3EA4 = b.f4B98
        b.f4B7C = 0
        b.f4911 = 0
        b.f4B78 = 0
        b.f3CE4 = b.f4B30
        p = _brain(b.f4B30)
        b.f4B34 = b.f3E80 if (p is not None and getattr(p, 'f4B34', 0) == b.f3E7C) else b.f3E7C
        # The partner copied its half from a goal that has none (start_face_to_face_maltoscript): a
        # dog plays the empty action 0, a cat faults in PushStoredAction (0x0045B443).  PORT: the
        # cat's plan fails.  [ORIG-BUG OB-610]
        if b.f4B34 == -1 and b.adj_species == 0:
            b.set_plan_step_status(4)
            return
        if b.f4B34 != 0:
            b.push_uaction(b.f4B34)
    if exit_:
        b.stop_any_social_diversion()
        b.f3CE4 = None
        b.ev('fudger.setDriftTarget', FUDGER_ROTATION, 0)
        return
    b.if_offscreen_then_animate_onscreen()
    p = _brain(b.f4B30)
    so = p.get_script_dialog_state() if p is not None else 0
    if not b.f4B7C:
        me = b.get_script_dialog_state()
        b.f4B7C = int((me == 1 and so == 2) or (me == 2 and so == 1))
        if not b.f4B7C:
            b.f4B78 += 1
            if b.f4B78 > 0x62:
                b.set_plan_step_status(4)
                return
    if b.f4B7C and not getattr(b, 'f4911', 0) and so not in (1, 2):
        b.set_plan_step_status(4)
        return
    popped, r = b.pop_script()
    if popped:
        return
    if b.cued(5):
        if b.f4B30 is b.cursor_sprite:
            b.look_at_user()
        else:
            b.set_head_tracking(1, b.f4B30, int(abs(b.get_sprite_rotation1(b.sprite)) > 0x60), 0x9C4, 0)
    if b.cued(0x11):
        b.bio[1].increment(b.map_trait_to_range(0xF, 3, 6))
        b.bio[2].increment(b.map_trait_to_range(0xF, 1, 4))
        b.petzinfo.f38 = b.time_now()
    if r & 1:
        if p is not None and p.sm.cur == ST_MALTOSCRIPT:
            p.f4911 = 1
        b.set_plan_step_status(3)


def state_contactee(b, enter, exit_):
    """StateContactee::Execute 0x00496740 (state 0x47): the pet being walked up to.  Enter: +0x3EA4
    = 0, +0x4B7C = 0, +0x4B78 = 0, +0x3C9C = +0x31F8 (its heading), SetHeadTracking(1, +0x4B20,
    1, 0x9C4, 0), PushUAction(+0x4B34).  Exit: StopAnySocialDiversion.
    Tick (the enter tick too): the own draw rect wholly outside g_ShlGlobals' playpen (L >= R0, T
    >= B0, R <= L0 or B <= T0), or +0x31F8 moved off +0x3C9C -> SetPlanStepStatus(4).  s = the
    contacter's (+0x4B20) state (+0x3D0C).  +0x3C98 set: p = its active goal's plan; not yet
    (+0x4B7C) and p == +0x3C94 -> +0x4B7C = 1; +0x4B7C and p != +0x3C94 -> status 4; s == 0x47 ->
    status 4; +0x4B7C and p != 0x38 -> SetPlanStepStatus(3) and return.  +0x3C98 clear: the same
    with s for p and no status 3.  PopScript still playing -> return.  +0x3C98 clear only:
    +0x3C94 == 0x46 -> d = round(|own ball 10 point - the contacter's ball 0x12 point|) < 0x1E ->
    +0x4AE0 at that point, SetHeadTracking(1, +0x4AE0, 1, 0x9C4, 0), +0x303C = 4, no layered
    frames left on layer 2 (vslot 0x94) -> PushLayeredUAction(0x20A, 2, 2) (vslot 0x8C4); else
    SetHeadTracking(1, +0x4B20, 1, 0x9C4, 0), +0x303C = 4; +0x3C94 == 0x4C -> +0x303C = 4.
    Script end: ++0x4B78 > 10 -> status 4; else PushUAction(+0x4B34), PopScript.  No draws."""
    if enter:
        b.f3EA4 = 0
        b.f4B7C = 0
        b.f4B78 = 0
        b.f3C9C = b.f31F8
        b.set_head_tracking(1, b.f4B20, 1, 0x9C4, 0)
        b.push_uaction(b.f4B34)
    if exit_:
        b.stop_any_social_diversion()
        return
    L, T, R, B = b.get_sprite_draw_rect1(b.sprite)
    p0, p1, p2, p3 = b.pet.run.playpen
    if L >= p2 or T >= p3 or R <= p0 or B <= p1 or b.f3C9C != b.f31F8:
        b.set_plan_step_status(4)
        return
    sp = b.f4B20
    o = _brain(sp)
    s = o.sm.cur if o is not None else -1
    if b.f3C98:
        g = b.get_active_goal_of(sp)
        p = g.pt.plan if g is not None else -1
        if not b.f4B7C and p == b.f3C94:
            b.f4B7C = 1
        if (b.f4B7C and p != b.f3C94) or s == ST_CONTACTEE:
            b.set_plan_step_status(4)
            return
        if b.f4B7C and p != 0x38:
            b.set_plan_step_status(3)
            return
    else:
        if not b.f4B7C and s == b.f3C94:
            b.f4B7C = 1
        if (b.f4B7C and s != b.f3C94) or s == ST_CONTACTEE:
            b.set_plan_step_status(4)
            return
    popped, r = b.pop_script()
    if popped:
        return
    if not b.f3C98:
        if b.f3C94 == 0x46:
            qx, qy = _ball_point_of(b, sp, 0x12)
            mx, my = b.get_ball_point(b.sprite, b.map_from_uball(10))
            if round_dist(mx - qx, my - qy) < 0x1E:
                b.f4AE0.place(qx, qy)
                b.set_head_tracking(1, b.f4AE0, 1, 0x9C4, 0)
                b.vm.head_track_acuteness = 4                          # +0x303C
                if b.vm.layered_frames_remaining(2) == 0:
                    b.push_layered_uaction(0x20A, 2, 2)
            else:
                b.set_head_tracking(1, b.f4B20, 1, 0x9C4, 0)
                b.vm.head_track_acuteness = 4
        if b.f3C94 == 0x4C:
            b.vm.head_track_acuteness = 4
    if r & 1:
        b.f4B78 += 1
        if b.f4B78 > 10:
            b.set_plan_step_status(4)
            return
        b.push_uaction(b.f4B34)
        b.pop_script()


# --------------------------------------------------------------------------------------------
# Plans

def plan_get_face_to_face(b, pt):
    """PlanGetFaceToFace::Execute 0x004F8040 (plan 0x1F; byte table 0x004F88C8: steps 0, 4, 5, 6,
    0x14, 0x18, 0x1B, 0x1C / 0x38, 0x28, 0x2C, 0x30, 0x33, 0x34, 0x35; a28 != 0 the pet that walks
    up, 0 the one walked up to; a2c the partner's plan that ends the contact; a30 the distance
    (-2: beside, 10), >= 100: done once the partner is in contact).  Status 0: status 1,
    ResetStack(0, 5), +0x58 = 0, byte +0x6C = a30 >= 100; a28 == 0 -> SetupGoToStep(0x28) and
    return.
      0.0  GetAffinity(sp2).+0 == 0 -> EyesMean (vslot 0x3CC); ResetLocomoteVariables0, +0x3D75 =
           0, +0x3D60 = +0x3E08, +0x3D6C = 0x20, LocomoteToSprite1(sp2).
      1.0  WaitAndWatchSprite3(sp2, 1, 0), +0x303C = 4.
      1.1  sp2's state 0x47 (contactee) -> ResetStack(1, 5), +0x6C ? reward + PlanSuccess :
           SetupGoToStep(0x14), return; else +0x58 > 3 -> PlanFailure.
      1.2  +0x58++, SetupGoToStep(4) and return.
      5.0  n = sp2's GetNosePointIfFacingForward (vslot 0x8F0); d = a30 (-2 -> 10); +0x4AF0 at
           ProjectPointGivenRotation(n, GetSpriteRotation1(sp2), (0, d), 0); ResetLocomote-
           Variables0, +0x3D6C = 0x20, +0x3D75 = 0, +0x3DDC = sp2, IsShelfHere0 and sp2 / self
           on different sides of the shelf edge -> +0x3D78 = 1; LocomoteToSprite1(+0x4AF0),
           +0x3D70 = 2, +0x303C = 4.
      6.0  goto 0; LookForward, EyeTrackSprite1(sp2), ResetDockingVariables0, +0x3CB8 = +0x3C80
           = MapFromUBall(10); a30 == -2: p = sp2's ball 0x10 point; sp2 rotation > 0 ->
           +0x3C88 = 0x28, p.x += 15, else -0x28, p.x -= 15; +0x4AF0 at p; +0x3B80 = sp2, +0x3B90
           = 3; else +0x3C88 = rand2(0x78, 0x88) [draw]; +0x3C78 = 0x14,
           BounceDockToSprite2(sp2, MapFromUBall(0x1D)).
      6.3  SetupGoToStep(0x14) and return.
      7.0 / 14.0  reward + PlanSuccess, return.
      10.0 GetOnscreenIfNeeded(&p) false -> SetupGoToStep(0x2C) and return; ResetLocomote-
           Variables0, +0x3DDC = sp2, LocomoteToPoint2(p).
      11.0 as 0.0 with +0x3D60 = 2 * +0x3E08 and +0x3DDC = sp2.
      12.0 r = own draw rect; a30 == -2: t = crand(100) [draw] < (r.L > the playpen's middle x)
           ? 0x20 : -0x20; else: playpen R - r.R < +0x3E08 and a2c != 2 -> 0x40; r.L - playpen
           L < +0x3E08 and a2c != 2 -> -0x40; else NormalizeAngle(GetAngleBetweenSprites2(this,
           sp2) + 0x80).  |t - GetSpriteRotation1(this)| < 0x19 -> SetupGoToStep(0x34) and
           return; BounceToRotation1(t); plan changed -> return; LookAtSprite1(sp2), +0x303C =
           4.
      12.3 step ticks / 14 (+0x40) <= 10 -> SetupGoToStep(0x30) and return; else PlanFailure.
      13.0 rel = GetSpriteRelationship(sp2, 0): not known -> ua 1, EyesSad (vslot 0x3C8); else ua
           = rel.+0 <= 25 ? 0x1D4 : 0x10A; +0x58 = 0; BeContactedBySprite4(sp2, a2c, ua, 1).
      13.1 sp2 a pet whose active goal's plan is not this plan -> +0x58++; +0x58 > 5 ->
           PlanFailure.
    Tail: goalsocial._pet_plan_tail.  Draws: 6.0 (a30 != -2) and 12.0 (a30 == -2) one each;
    5.0 the partner's two PopScript; 13.0 GetSpriteRelationship's (none for a known pet)."""
    gm = b.gm
    before = pt.plan
    sp2 = pt.sp2
    if pt.status == 0:
        pt.status = 1
        b.reset_stack(0, 5)
        pt.f58 = 0
        pt.f6C = int(pt.a30 >= 100)
        if pt.a28 == 0:
            gm.setup_go_to_step(pt, 0x28)
            return
    s = pt.step
    if s == 0 or s == 0x2C:
        _ok, d = b.get_affinity(sp2)
        if d[0] == 0:
            b.eyes_mean()
        b.reset_locomote_variables0()
        b.f3D75 = 0
        if s == 0:
            b.f3D60 = b.f3E08
            b.f3D6C = 0x20
        else:
            b.f3D60 = b.f3E08 * 2
            b.f3DE8 = sp2                                       # XTSmartPtr +0x3DDC
        b.locomote_to_sprite1(pt.p2)
    elif s == 4:
        b.wait_and_watch_sprite3(sp2, 1, 0)
        b.vm.head_track_acuteness = 4                            # +0x303C
    elif s == 5:
        if b.get_pet_current_state1(sp2) == ST_CONTACTEE:
            b.reset_stack(1, 5)
            if pt.f6C:
                _reward_and_succeed(b)
            else:
                gm.setup_go_to_step(pt, 0x14)
            return
        if pt.f58 > 3:
            gm.plan_failure()
            return
    elif s == 6:
        pt.f58 += 1
        gm.setup_go_to_step(pt, 4)
        return
    elif s == 0x14:
        p = _brain(sp2)
        nose = p.get_nose_point_if_facing_forward() if p is not None else b.get_sprite_location1(sp2)
        d = 10 if pt.a30 == -2 else pt.a30
        x, y = b.project_point_given_rotation(nose, b.get_sprite_rotation1(sp2), 0, d, 0)
        b.f4AF0.place(x, y)
        b.reset_locomote_variables0()
        b.f3D6C = 0x20
        b.f3D75 = 0
        b.f3DE8 = sp2                                           # XTSmartPtr +0x3DDC
        if b.is_shelf_here():
            if b.is_sprite_juxtaposed_with_shelf1(sp2, 1) != b.is_sprite_juxtaposed_with_shelf1(b.sprite, 1):
                b.f3D78 = 1
        b.locomote_to_sprite1(b.f4AF0)
        b.f3D70 = 2
        b.vm.head_track_acuteness = 4
    elif s == 0x18:
        pt.goto = 0
        b.look_forward()
        b.eye_track_sprite1(sp2)
        b.reset_docking_variables0()
        v = b.map_from_uball(10)
        b.f3CB8 = v
        b.f3C80 = v
        if pt.a30 == -2:
            bx, by = _ball_point_of(b, sp2, 0x10)
            if b.get_sprite_rotation1(sp2) > 0:
                b.f3C88 = 0x28
                bx += 15
            else:
                b.f3C88 = -0x28
                bx -= 15
            b.f4AF0.place(bx, by)
            b.f3B8C = sp2                                       # XTSmartPtr +0x3B80
            b.f3B80 = sp2
            b.f3B90 = 3 if sp2 is not None else -1
        else:
            b.f3C88 = b.rand2(0x78, 0x88)
        b.f3C78 = 0x14
        b.bounce_dock_to_sprite2(sp2, b.map_from_uball(0x1D))
    elif s == 0x1B:
        gm.setup_go_to_step(pt, 0x14)
        return
    elif s == 0x1C or s == 0x38:
        _reward_and_succeed(b)
        return
    elif s == 0x28:
        ok, q = b.get_onscreen_if_needed()
        if not ok:
            gm.setup_go_to_step(pt, 0x2C)
            return
        b.reset_locomote_variables0()
        b.f3DE8 = sp2                                           # XTSmartPtr +0x3DDC
        b.locomote_to_point2(q[0], q[1])
    elif s == 0x30:
        L, _T, R, _B = b.get_sprite_draw_rect1(b.sprite)
        p0, _p1, p2, _p3 = b.pet.run.playpen
        bl = pt.a2c == 2
        if pt.a30 == -2:
            mid = cdiv(p2 - p0, 2) + p0
            bl = int(L > mid)
            t = 0x20 if crand(b.rng, 100) < bl else -0x20
        elif p2 - R < b.f3E08 and not bl:
            t = 0x40
        elif L - p0 < b.f3E08 and not bl:
            t = -0x40
        else:
            t = norm_angle(b.get_angle_between_sprites2(b.sprite, sp2) + 0x80)
        if abs(t - b.get_sprite_rotation1(b.sprite)) < 0x19:
            gm.setup_go_to_step(pt, 0x34)
            return
        b.bounce_to_rotation1(t)
        if before != pt.plan:
            return
        b.look_at_sprite1(sp2)
        b.vm.head_track_acuteness = 4
    elif s == 0x33:
        if pt.step_ticks14 <= 10:
            gm.setup_go_to_step(pt, 0x30)
            return
        gm.plan_failure()
        return
    elif s == 0x34:
        rel = b.get_sprite_relationship(sp2)
        if not rel.f4:
            ua = 1
            b.eyes_sad()
        else:
            ua = 0x1D4 if rel.f0 <= 0x19 else 0x10A
        pt.f58 = 0
        b.be_contacted_by_sprite4(sp2, pt.a2c, ua, 1)
    elif s == 0x35:
        if b.is_this_a_pet(sp2):
            o = b.get_active_goal_of(sp2)
            if o is not None and o.pt.plan != pt.plan:
                pt.f58 += 1
        if pt.f58 > 5:
            gm.plan_failure()
            return
    GSO._pet_plan_tail(b, pt, before)


def plan_maltoscript(b, pt):
    """PlanMaltoscript::Execute 0x004FCBA0 (plan 0x33; a28 / a2c the two UActions, a30 the
    PlayMaltoUAction4 flag).  Status 0 -> 1.
      0.0  PlayMaltoUAction4(a28, a2c, a30 != 0, sp2) (vslot 0x6D0).
      1.0  reward + PlanSuccess, return.
    Tail: _plan_tail.  No draws."""
    before = pt.plan
    if pt.status == 0:
        pt.status = 1
    s = pt.step
    if s == 0:
        b.play_malto_uaction4(pt.a28, pt.a2c, pt.a30 != 0, pt.sp2)
    elif s == 4:
        _reward_and_succeed(b)
        return
    _plan_tail(b, pt, before)


# --------------------------------------------------------------------------------------------
# Goals

def goal_idle_with_pet_execute(b, g):
    """GoalIdleWithPet::Execute 0x004DEC00 (goal 0x2D): +0x139 = 1; rand2(1, 5) [draw, every call]
    picks the pair (jump table 0x004DEC9C): 1 (0x137, 0x138), 2 (0x139, 0x13A), 3 (0x141,
    0x142), 4 (0x143, 0x144), 5 (0x153, 0x154); StandardFaceToFaceGoalLogic(g, ua1, ua2,
    0x14)."""
    g.f139 = 1
    k = b.rand2(1, 5)
    ua = {1: (0x137, 0x138), 2: (0x139, 0x13A), 3: (0x141, 0x142), 4: (0x143, 0x144),
          5: (0x153, 0x154)}.get(k, (0x137, 0x138))
    b.standard_face_to_face_goal_logic(g, ua[0], ua[1], 0x14)


def goal_deal_with_enemy_execute(b, g):
    """GoalDealWithEnemy::Execute 0x004D93D0 (goal 0x14): +0x139 = 1; rand2(1, 3) [draw, every
    call]: 1 (0x13F, 0x140), 2 (0x13B, 0x13C), 3 (0x13D, 0x13E); StandardFaceToFaceGoalLogic(g,
    ua1, ua2, 0x32)."""
    g.f139 = 1
    k = b.rand2(1, 3)
    ua = {2: (0x13B, 0x13C), 3: (0x13D, 0x13E)}.get(k, (0x13F, 0x140))
    b.standard_face_to_face_goal_logic(g, ua[0], ua[1], 0x32)


def goal_greet_pet_execute(b, g):
    """GoalGreetPet::Execute 0x004DCDD0 (goal 0x22): +0x139 = 1; rel = GetSpriteRelationship(sp2,
    0) (vslot 0x74C); AmIAnAdultToYou(sp2) (vslot 0x91C) -> (0x15D, 0x15E); AmIAChildToYou(sp2)
    (vslot 0x920) -> (0x15E, 0x15D); rel.+8 == 0 (an enemy) -> crand(100) < 50 [draw] ? (0x13B,
    0x13C) : (0x13D, 0x13E); else (0x133, 0x134).  StandardFaceToFaceGoalLogic(g, ua1, ua2,
    0x32)."""
    g.f139 = 1
    sp2 = g.sp2
    enemy = b.get_sprite_relationship(sp2).f8 == 0
    if b.am_i_an_adult_to_you(sp2):
        ua = (0x15D, 0x15E)
    elif b.am_i_a_child_to_you(sp2):
        ua = (0x15E, 0x15D)
    elif enemy:
        ua = (0x13B, 0x13C) if crand(b.rng, 100) < 0x32 else (0x13D, 0x13E)
    else:
        ua = (0x133, 0x134)
    b.standard_face_to_face_goal_logic(g, ua[0], ua[1], 0x32)


def goal_bond_with_buddy_execute(b, g):
    """GoalBondWithBuddy::Execute 0x004D5510 (goal 6): +0x139 = 1; StandardFaceToFaceGoalLogic(g,
    0x16A, 0x16B, 0x14).  No draws."""
    g.f139 = 1
    b.standard_face_to_face_goal_logic(g, 0x16A, 0x16B, 0x14)


# --------------------------------------------------------------------------------------------
# Nipping (GoalNipAtPet: face to face, then plan 0x3D instead of the Maltoscript)

def _nip_rel_ua(b):
    """The nip states' greeting: GetSpriteRelationship(+0x4B20).+8 == 0 -> 0x61; else crand(100)
    < 50 [draw] ? 0x61 : 0x5D."""
    if b.get_sprite_relationship(b.f4B20).f8 == 0:
        return UA_HISS
    return UA_HISS if crand(b.rng, 100) < 0x32 else UA_PLAY_BOW


def _nip_zfix(b):
    """The nip states' enter, |GetSpriteRotation1(this)| > 0x40: the partner's XTSmartPtr +0x3B80
    = NULL, its +0x3B90 = -1; this pet's +0x3B80 = +0x4B20, +0x3B90 = it ? 2 : -1, +0x3B7C = 1."""
    sp = b.f4B20
    p = _brain(sp)
    if p is not None:
        p.f3B80 = p.f3B8C = None
        p.f3B90 = -1
    b.f3B80 = b.f3B8C = sp
    b.f3B90 = 2 if sp is not None else -1
    b.f3B7C = 1


def _nip_give_up(b):
    """Both nip states at a script end: (crand(100) < 5 [draw] and 2 <= +0x4B78 <= 4) or
    (crand(100) < 10 [draw] and +0x4B78 > 4) (the second draw only when the first test fails)."""
    n = b.f4B78
    return (crand(b.rng, 100) < 5 and 2 <= n <= 4) or (crand(b.rng, 100) < 0xA and n > 4)


def state_nipper(b, enter, exit_):
    """StateNipper::Execute 0x004CBE80 (state 0x4C): the pet nipping.  Enter: +0x3EA4 = 0,
    LookForward (vslot 0x3B0), EyeTrackSprite1(+0x4B20) (vslot 0x678); |GetSpriteRotation1(this)|
    > 0x40 -> _nip_zfix; +0x4B7C = 1; +0x4B34 = GetNipperAction() [draws]; PushUAction(
    _nip_rel_ua [draw]), PushUAction(+0x4B34); +0x4B9A = 0, +0x4B9C = +0x4B78 = 0.  Exit: the z-fix
    (+0x3B80) cleared, +0x3B90 = -1; the next state 0x4D / 0x4E -> nothing, else
    CleanUpAfterNipping(0).
    Tick (the enter tick too): s = the partner's state; not entering: s 0x4C -> ResetStack(2, 5),
    SupressNextAutoTransition, NewState(0x4D) (the roles swap); s not 0x4D -> CleanUpAfterNipping(1).
    PopScript; +0x4B9C++ (2 with +0x4B34 0xFE / 0x100, or 3 with 0x102 / 0x104 / 0x106 / 0x47 ->
    +0x4B9A = 1: the partner may answer).  Script end: _nip_give_up [draws] ->
    CleanUpAfterNipping(1); +0x4B34 = GetNipperAction() [draws]; crand(100) < 25 [draw] and not
    AmIAnAdultToYou(+0x4B20) (vslot 0x91C) nor AmIAChildToYou (0x920) and +0x4B78 > 1 and s !=
    0x4E -> +0x4B99 = 1, NewState(0x4E); else PushUAction(+0x4B34), PopScript not done -> +0x4B9C
    = 0, +0x4B78++."""
    rng = b.rng
    sp = b.f4B20
    if enter:
        b.f3EA4 = 0
        b.look_forward()
        b.eye_track_sprite1(sp)
        if abs(b.get_sprite_rotation1(b.sprite)) > 0x40:
            _nip_zfix(b)
        b.f4B7C = 1
        b.f4B34 = b.get_nipper_action()
        b.push_uaction(_nip_rel_ua(b))
        b.push_uaction(b.f4B34)
        b.f4B9A = 0
        b.f4B9C = 0
        b.f4B78 = 0
    if exit_:
        if b.f3B8C is not None:
            b.f3B80 = b.f3B8C = None
        b.f3B90 = -1
        if b.sm.next in (ST_NIPPEE, ST_NIP_TO_WRESTLE):
            return
        b.clean_up_after_nipping(0)
        return
    ps = GSO._partner_state(b)
    if not enter:
        if ps == ST_NIPPER:
            b.reset_stack(2, 5)
            b.supress_next_auto_transition()
            b.new_state(ST_NIPPEE)
            return
        if ps != ST_NIPPEE:
            b.clean_up_after_nipping(1)
            return
    popped, r = b.pop_script()
    if popped:
        return
    b.f4B9C += 1
    if b.f4B9C == 2:
        if b.f4B34 in (0xFE, 0x100):
            b.f4B9A = 1
    elif b.f4B9C == 3:
        if b.f4B34 in (0x102, 0x104, 0x106, UA_NIP_WALK):
            b.f4B9A = 1
    if not r & 1:
        return
    if _nip_give_up(b):
        b.clean_up_after_nipping(1)
        return
    b.f4B34 = b.get_nipper_action()
    if (crand(rng, 100) < 0x19 and not b.am_i_an_adult_to_you(sp) and not b.am_i_a_child_to_you(sp)
            and b.f4B78 > 1 and ps != ST_NIP_TO_WRESTLE):
        b.f4B99 = 1
        b.new_state(ST_NIP_TO_WRESTLE)
        return
    b.push_uaction(b.f4B34)
    popped, _r = b.pop_script()
    if not popped:
        b.f4B9C = 0
        b.f4B78 += 1


def state_nippee(b, enter, exit_):
    """StateNippee::Execute 0x004CC320 (state 0x4D): the pet nipped.  Enter: +0x3EA4 = 0,
    LookForward, EyeTrackSprite1(+0x4B20); |GetSpriteRotation1(this)| > 0x40 -> _nip_zfix;
    +0x4B7C = 1; +0x4B34 = MapNipperMasterToSlave(+0x4B20) [may draw]; non-zero -> PushUAction(it),
    PushUAction(_nip_rel_ua [draw]); +0x4B78 = 0.  Exit: the z-fix cleared, +0x3B90 = -1; the next
    state 0x4C / 0x4E -> nothing, else CleanUpAfterNipping(0).
    Tick (the enter tick too): s = the partner's state; +0x4B34 == 1 (waiting) and the partner's
    +0x4B9A -> ResetStack(2, 5), SupressNextAutoTransition; s 0x4E -> +0x4B99 = 0, NewState(0x4E)
    and done; else +0x4B34 = MapNipperMasterToSlave [may draw], PushUAction(it),
    PushUAction(_nip_rel_ua [draw]), the partner's +0x4B9A = 0.  s not 0x4C / 0x4E ->
    CleanUpAfterNipping(1).  PopScript; script end: _nip_give_up [draws] ->
    CleanUpAfterNipping(1); +0x4B34 = MapNipperMasterToSlave [may draw]; crand(100) < 25 [draw]
    and not AmIAnAdultToYou nor AmIAChildToYou and +0x4B34 != 0 and s != 0x4E -> the partner's
    DetachSprites(-1, 0x29A), NewState(0x4C) (the roles swap); +0x4B34 != 0 -> PushUAction,
    PopScript not done -> +0x4B78++; +0x4B34 == 0 -> +0x4B78++."""
    rng = b.rng
    sp = b.f4B20
    if enter:
        b.f3EA4 = 0
        b.look_forward()
        b.eye_track_sprite1(sp)
        if abs(b.get_sprite_rotation1(b.sprite)) > 0x40:
            _nip_zfix(b)
        b.f4B7C = 1
        b.f4B34 = b.map_nipper_master_to_slave(sp)
        if b.f4B34 != 0:
            b.push_uaction(b.f4B34)
            b.push_uaction(_nip_rel_ua(b))
        b.f4B78 = 0
    if exit_:
        b.f3B80 = b.f3B8C = None
        b.f3B90 = -1
        if b.sm.next in (ST_NIPPER, ST_NIP_TO_WRESTLE):
            return
        b.clean_up_after_nipping(0)
        return
    ps = GSO._partner_state(b)
    p = _brain(sp)
    if b.f4B34 == 1 and p is not None and getattr(p, 'f4B9A', 0):
        b.reset_stack(2, 5)
        b.supress_next_auto_transition()
        if ps == ST_NIP_TO_WRESTLE:
            b.f4B99 = 0
            b.new_state(ST_NIP_TO_WRESTLE)
            return
        b.f4B34 = b.map_nipper_master_to_slave(sp)
        b.push_uaction(b.f4B34)
        b.push_uaction(_nip_rel_ua(b))
        p.f4B9A = 0
    if ps not in (ST_NIPPER, ST_NIP_TO_WRESTLE):
        b.clean_up_after_nipping(1)
        return
    popped, r = b.pop_script()
    if popped or not r & 1:
        return
    if _nip_give_up(b):
        b.clean_up_after_nipping(1)
        return
    b.f4B34 = b.map_nipper_master_to_slave(sp)
    if (crand(rng, 100) < 0x19 and not b.am_i_an_adult_to_you(sp) and not b.am_i_a_child_to_you(sp)
            and b.f4B34 != 0 and ps != ST_NIP_TO_WRESTLE):
        if p is not None:
            p.detach_sprites(-1, DETACH_ALL)
        b.new_state(ST_NIPPER)
        return
    if b.f4B34 != 0:
        b.push_uaction(b.f4B34)
        popped, _r = b.pop_script()
        if popped:
            return
    b.f4B78 += 1


def state_nip_to_wrestle(b, enter, exit_):
    """StateNipToWrestle::Execute 0x004CC7B0 (state 0x4E): a nip turning into wrestling.  s = the
    partner's state when +0x4B20 is a pet (vslot 0x270), else 0.  Enter: +0x4989 (wrestling) = 1,
    +0x4990 (nipping) = 0, +0x498C = 0; +0x4B99 (this pet grabs) -> +0x4B9A = 0, +0x3CA0 =
    GetSpriteLocation1(+0x4B20), script alignBallToPtSetup(MapFromUBall(0x14), the partner's
    GetBallPoint(its MapFromUBall(0x10))), PushUAction(0x108); else PushUAction(0x109).  Exit:
    Fudger +0x1E0 Reset; the next state 0x49 / 0x4A -> nothing, else CleanUpAfterWrestling(0).
    Tick (the enter tick too): PopScript; +0x4B99 == 0: s 0x49 -> ResetStack(2, 5),
    SupressNextAutoTransition, NewState(0x4A) and done.  +0x4B99: +0x4B9A == 0 and
    ArePointsTooFarApart(GetSpriteLocation1(+0x4B20), +0x3CA0, 0x1E) -> CleanUpAfterWrestling(1)
    and done; IsCued(2) -> +0x4B9A = 1, the partner's Fudger +0x1E0 SetFudgerNow(NormalizeAngle(
    GetSpriteRotation1(this) - 0x80)), AttachSprite(+0x4B20, MapFromUBall(0x14), 0, its
    MapFromUBall(0x10), NULL, 1, 0).  Script end: +0x4B7C = 1, NewState(+0x4B99 ? 0x49 : 0x4A).
    No draws."""
    sp = b.f4B20
    ps = GSO._partner_state(b) if b.is_this_a_pet(sp) else 0
    if enter:
        b.f4989 = 1
        b.f4990 = 0
        b.f498C = 0
        if b.f4B99:
            b.f4B9A = 0
            b.f3CA0 = tuple(b.get_sprite_location1(sp))
            x, y = _ball_point_of(b, sp, 0x10)
            b.vm.push_script_elements(GE.V_ALIGN_BALL_TO_PT_SETUP, b.map_from_uball(0x14), x, y, GE.END)
            b.push_uaction(0x108)
        else:
            b.push_uaction(0x109)
    if exit_:
        b.ev('fudger.reset', FUDGER_ROTATION)
        if b.sm.next in (ST_WRESTLER, ST_WRESTLEE):
            return
        b.clean_up_after_wrestling(0)
        return
    popped, r = b.pop_script()
    if popped:
        return
    if not b.f4B99:
        if ps == ST_WRESTLER:
            b.reset_stack(2, 5)
            b.supress_next_auto_transition()
            b.new_state(ST_WRESTLEE)
            return
    else:
        if not b.f4B9A:
            lx, ly = b.get_sprite_location1(sp)
            if abs(lx - b.f3CA0[0]) > 0x1E or abs(ly - b.f3CA0[1]) > 0x1E:
                b.clean_up_after_wrestling(1)
                return
        if b.cued(2):
            b.f4B9A = 1
            p = _brain(sp)
            if p is not None:
                p.set_fudger_now(FUDGER_ROTATION, norm_angle(b.get_sprite_rotation1(b.sprite) - 0x80))
            fb = p.map_from_uball(0x10) if p is not None else -1
            b.attach_sprite(sp, b.map_from_uball(0x14), 0, fb, None, 1, 0)
    if r & 1:
        b.f4B7C = 1
        b.new_state(ST_WRESTLER if b.f4B99 else ST_WRESTLEE)


def plan_nip_at_pet(b, pt):
    """PlanNipAtPet::Execute 0x004FEF20 (plan 0x3D; byte table 0x004FF0E8: 0 -> 0.0, 4 / 0x2C ->
    1.0 / 11.0, 0x28 -> 10.0; dword table 0x004FF0D8; a28 1 the nipper, 0 the one nipped).
    Status 0: status 1, +0x4990 (nipping) = 1; a28 == 0 -> SetupGoToStep(0x28) and return.
      0.0  +0x4990 == 0 -> SetupGoToStep(4) and return; goto (+0x4C) = 0; NipAtPet2(sp2, 1).
      1.0 / 11.0  HandleRewarded(the active goal's sp1, Empty, 1, 0) + PlanSuccess, return.
      10.0 +0x4990 == 0 -> SetupGoToStep(0x2C) and return; goto = 0x28; NipAtPet2(sp2, 0).
    Tail: goalsocial._pet_plan_tail.  No draws."""
    gm = b.gm
    before = pt.plan
    if pt.status == 0:
        pt.status = 1
        b.f4990 = 1
        if pt.a28 == 0:
            gm.setup_go_to_step(pt, 0x28)
            return
    s = pt.step
    if s == 0:
        if not b.f4990:
            gm.setup_go_to_step(pt, 4)
            return
        pt.goto = 0
        b.nip_at_pet2(pt.sp2, 1)
    elif s == 4 or s == 0x2C:
        _reward_and_succeed(b)
        return
    elif s == 0x28:
        if not b.f4990:
            gm.setup_go_to_step(pt, 0x2C)
            return
        pt.goto = 0x28
        b.nip_at_pet2(pt.sp2, 0)
    GSO._pet_plan_tail(b, pt, before)


def goal_nip_at_pet_execute(b, g):
    """GoalNipAtPet::Execute 0x004E29E0 (goal 0x41): +0x139 = 1.  Status 0: mode 0 ->
    DetachSprites(-1, 0x29A), SetupFaceToFaceMaltoscript(g, 0x14, 0x1B, 0x3D) (the contact ends
    when the partner's plan becomes 0x3D); mode 1 -> plan 0x3D NipAtPet, plan a28 = a28.  Status 3:
    mode 0 -> the active goal's status = 0, mode = 1, UpdateGoals; else 5.  Status 4 -> 5.  No
    draws.  (StandardFaceToFaceGoalLogic inlined, with its own plan.)"""
    g.f139 = 1
    st = g.status
    if st == 0:
        if g.f3C == 0:
            b.detach_sprites(-1, DETACH_ALL)
            b.setup_face_to_face_maltoscript(g, 0x14, EV_NIP_AT_PET, PLAN_NIP_AT_PET)
        elif g.f3C == 1:
            g.pt.plan = PLAN_NIP_AT_PET
            g.pt.a28 = g.a28
    elif st == 3:
        if g.f3C != 0:
            g.status = 5
            return
        b.gm.active_goal_token().status = 0
        g.f3C = 1
        b.gm.update_goals()
    elif st == 4:
        g.status = 5


STATES = {ST_MALTOSCRIPT: state_maltoscript,
          ST_CONTACTEE: state_contactee,
          ST_NIPPER: state_nipper,
          ST_NIPPEE: state_nippee,
          ST_NIP_TO_WRESTLE: state_nip_to_wrestle}
PLANS = {PLAN_GET_FACE_TO_FACE: plan_get_face_to_face,
         PLAN_MALTOSCRIPT: plan_maltoscript,
         PLAN_NIP_AT_PET: plan_nip_at_pet}
GOAL_EXECUTES = {GOAL_IDLE_WITH_PET: goal_idle_with_pet_execute,
                 GOAL_DEAL_WITH_ENEMY: goal_deal_with_enemy_execute,
                 GOAL_GREET_PET: goal_greet_pet_execute,
                 GOAL_BOND_WITH_BUDDY: goal_bond_with_buddy_execute,
                 GOAL_NIP_AT_PET: goal_nip_at_pet_execute}
OVERRIDES = ('am_i_a_child_to_you',)


def merge_into(PB):
    """goalsocial.merge_into(PB) unless already done, then this module's mixin (OVERRIDES and what
    Brain lacks) and dicts."""
    if not all(k in PB.GOAL_EXECUTES for k in GSO.GOAL_EXECUTES):
        GSO.merge_into(PB)
    for k, v in vars(FaceMixin).items():
        if not k.startswith('__') and (k in OVERRIDES or not hasattr(PB.Brain, k)):
            setattr(PB.Brain, k, v)
    PB.STATES.update(STATES)
    PB.PLANS.update(PLANS)
    PB.GOAL_EXECUTES.update(GOAL_EXECUTES)


# --------------------------------------------------------------------------------------------
# self-test

# name: (goal, lnz of the pet given the goal, lnz of the other (sp2), scene, (a28, a2c, a30))
FACE_GOALS = {
    'idle-cats': (GOAL_IDLE_WITH_PET, GE.CALICO, 'Catz/Tabby/LNZ/TA.lnz', 'Family_Room', (1, -1, -1)),
    'idle-dogs': (GOAL_IDLE_WITH_PET, GE.BULLDOG, 'Dogz/Poodle/LNZ/PD.lnz', 'Back_Yard', (1, -1, -1)),
    'idle-cat-dog': (GOAL_IDLE_WITH_PET, GE.CALICO, GE.BULLDOG, 'Kitchen', (1, -1, -1)),
    'greet-cats': (GOAL_GREET_PET, 'Catz/Tabby/LNZ/TA.lnz', GE.CALICO, 'Family_Room', (1, -1, -1)),
    'enemy-dogs': (GOAL_DEAL_WITH_ENEMY, GE.BULLDOG, 'Dogz/Poodle/LNZ/PD.lnz', 'Family_Room', (1, -1, -1)),
    'buddy-dog-cat': (GOAL_BOND_WITH_BUDDY, GE.BULLDOG, GE.CALICO, 'Back_Yard', (1, -1, -1)),
    # the partner given the goal too (a28 0, as when its MCIFilter takes event 0x1B): the port's
    # partner dogs rarely pick it on their own
    'nip-dogs': (GOAL_NIP_AT_PET, GE.BULLDOG, 'Dogz/Poodle/LNZ/PD.lnz', 'Family_Room', (1, -1, -1), True),
    'nip-dogs-by': (GOAL_NIP_AT_PET, GE.BULLDOG, 'Dogz/Poodle/LNZ/PD.lnz', 'Back_Yard', (1, -1, -1), True),
}


def _trace_draws(rng, log):
    """goalsocial._trace_draws with this module's functions counted as own draws."""
    orig = rng.rand

    def rand():
        v = orig()
        f = sys._getframe(1)
        while f is not None and f.f_code.co_name in ('crand', 'pick_from4', 'pick_from3', 'pick_from2',
                                                       'pick_from', 'rand', 'percent_chance', 'rand2'):
            f = f.f_back
        who = f.f_code.co_name if f is not None and os.path.basename(f.f_code.co_filename) == 'goalface.py' \
            else None
        log.append((who, v))
        return v
    rng.rand = rand


def selftest(name, seed=1, ticks=3000, verbose=True):
    """Two brain pets; the goal forced on the first (sp2 = the second); run until both pets have
    left it (or the ticks run out)."""
    import scene as S
    import sceneanim as SA
    import petbrain as PB
    merge_into(PB)
    goal, lnz1, lnz2, scene, args = FACE_GOALS[name][:5]
    both = len(FACE_GOALS[name]) > 5 and FACE_GOALS[name][5]
    run = SA.SceneRun(scene, None, seed)
    p1 = run.add_pet(os.path.join(S.ROOT, 'res', lnz1), [], (430, 600), brain=True)
    p2 = run.add_pet(os.path.join(S.ROOT, 'res', lnz2), [], (640, 610), brain=True)
    b1, b2 = p1.brain, p2.brain
    b1.init_goalexec()
    b1.know_run_toys()
    b2.init_goalexec()
    b2.know_run_toys()
    for _ in range(3):
        run.step()
    draws = []
    _trace_draws(b1.rng, draws)
    out = {'name': name, 'seed': seed, 'plans': [], 'states': [], 'end': None, 'unported': set(),
           'malto': 0, 'synced': 0, 'contact': False}
    b1.gm.add_goal(GM.GoalToken(goal, 100, EMPTY, b2.sprite, args[0], args[1], args[2]))
    if both:
        b2.gm.add_goal(GM.GoalToken(goal, 100, EMPTY, b1.sprite, 0, -1, -1))
    if verbose:
        print('== %s (%s / %s, %s) seed %d' % (name, lnz1.split('/')[1], lnz2.split('/')[1], scene, seed))
    last = None
    nrun = len(run.events)
    seen = False
    for _t in range(ticks):
        d0 = len(draws)
        run.step()
        raw = [(i, a) for (_tk, i, what, a) in run.events[nrun:] if what == 'pet' and a and a[0] == 'brain']
        nrun = len(run.events)
        for _i, e in raw:
            if e[1] == 'newState':
                out['states'].append(e[2])
                if e[2] == ST_CONTACTEE:
                    out['contact'] = True
            elif e[1] in ('unported', 'goal.unported', 'plan.unported', 'state.unported'):
                out['unported'].add(tuple(e[1:3]))
        if b1.sm.cur in (ST_NIPPER, ST_NIPPEE) and b2.sm.cur in (ST_NIPPER, ST_NIPPEE):
            out['nip'] = out.get('nip', 0) + 1
        if b1.sm.cur == ST_MALTOSCRIPT and b2.sm.cur == ST_MALTOSCRIPT:
            out['malto'] += 1
            if b1.f4B7C and b2.f4B7C:
                out['synced'] += 1
        gs = (b1.gm.goals[0], b2.gm.goals[0])
        for g in gs:
            if g.goal == goal and g.pt.plan not in out['plans']:
                out['plans'].append(g.pt.plan)
        key = tuple((g.goal, g.status, g.f3C, g.pt.plan, g.pt.step) for g in gs) + (b1.sm.cur, b2.sm.cur)
        own = any(w is not None for w, v in draws[d0:])
        if verbose and (key != last or own):
            print('  t%-4d %s | states %02X %02X | dlg %d %d | draws %s' % (
                run.tick, '  '.join('g%3d st%d m%d p%3d %2d.%d' % (
                    g.goal, g.status, g.f3C, g.pt.plan, GM.c_div(g.pt.step, 4), GM.c_rem(g.pt.step, 4))
                    for g in gs), b1.sm.cur, b2.sm.cur, b1.vm.dialog, b2.vm.dialog,
                GE._fmt_draws(draws[d0:])))
        last = key
        busy = any(g.goal == goal for g in gs)
        seen = seen or busy
        if seen and not busy:
            out['end'] = run.tick
            break
    out['own_draws'] = [(w, v) for w, v in draws if w is not None]
    return out


def main(argv):
    seeds = [int(a) for a in argv if a.isdigit()]
    names = [a for a in argv if not a.isdigit()]
    ok = True
    for name in names or list(FACE_GOALS):
        for seed in seeds or (1, 2, 3):
            r = selftest(name, seed)
            bad = [u for u in r['unported'] if (u[0] == 'goal.unported' and u[1] in GOAL_EXECUTES)
                   or (u[0] == 'plan.unported' and u[1] in PLANS)
                   or (u[0] == 'state.unported' and u[1] in STATES)]
            print('  -> plans %s states %s, contact %s, malto %d (synced %d), nip %d, ended %s, own draws %d, '
                  'unported %s' % (r['plans'], ' '.join('%X' % v for v in r['states']), r['contact'],
                                   r['malto'], r['synced'], r.get('nip', 0), r['end'], len(r['own_draws']),
                                   sorted(r['unported'])))
            if r['end'] is None or bad:
                print('  !! %s seed %d: %s' % (name, seed, 'not ended' if r['end'] is None else bad))
                ok = False
    print('OK' if ok else 'FAIL')
    return 0 if ok else 1


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
