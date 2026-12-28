#!/usr/bin/env python3
"""A pet in a playscene: the PetSprite's screen rect, how the script VM moves it, and its drawing
(docs/reverse-engineering/pet_sprite.md; mirror: faithful/petsprite.js).

  python tools/petsprite.py Family_Room res/Catz/Calico/LNZ/CA.lnz --action 5 --at 500 600 --ticks 60
      -> per-tick rect log; --png N writes gfx/scene/<scene>_pet_t<N>.png

The rect pipeline (VERIFIED by disassembly):
  ScriptSprite::PopScript 0x0045D830 copies the draw rect (+0x140, vslot 0x28) at its start and,
  at the frame end (0x0046030B..0x00460405):
    1. glue ball set by the script (0 <= glue < numBallz): XBallz::MoveFrameRectBall 0x0042A3C0,
       else XBallz::MoveFrameRect 0x0042A290 (which itself goes to MoveFrameRectBall when the
       BallState's +0xA0, the VM's pivot ball [0x3258], is >= 0);
    2. ProcessAlignRequest if [0x2dc4] (PORT: logged by the VM, rect untouched);
    3. the x / y offset fudgers 0xA80 / 0xB38 are added (PORT: idle, 0);
    4. unless [0x32ec]: ScriptSprite::DoLocationClipping 0x00460F20 (vslot 0xE4);
    5. AlpoSprite::SetDrawRect 0x005221C0 (vslot 0x2C): +0x140 = rect, SetDirty, ClipToPlaypen.
  The alignScripts path in the element loop (0x0045FA2A) does MoveFrameRect before the new
  frame is stored and MoveFrameRectBall(GetGlueBall(-1)) after it, on the same local rect.

Drawing: PetSprite::Draw 0x0054EEB0 -> ScriptSprite::Draw 0x0045C730 -> DisplayBallzFrame(port,
+0x140, the next BallState +0x31B8), skipped in brain states 0xE / 0x48 unless +0x491C.

Stand-ins (PORT:):
  - brain: no StateMachine; the pet plays the chosen SCP action(s) and pushes them again when its
    stack runs out (as a State::Execute does), one PetSprite::PopScript per tick in RunUpdate.
  - GetShouldIDoHorizon 0x0051AF60 taken as true and GetMustIDoHorizon 0x0051AFD0 as false (both
    depend on the brain state +0x3D0C).
  - first placement: the first PopScript runs without a rect; the rect of the frame it chose is
    then centred on the given point (the case / pet door entry, Sprite_Case::LoadPetz
    0x0055E9E0, is not modelled).
  - z bias +0x3B70 = 50 (PetSprite::HandleMiscEnvironment 0x004BB060 sets it from -30000 once
    the pet is out of the case), re-sort byte +0x3B7C = 0 (AlpoSprite ctor).
  - scales: +0x14 / +0x3C = the LNZ [Default Scales] (fudger deltas 0; UpdateFudgers not run).
  - UBall map species: CatSprite uses table 0x0062C0FC, DogSprite 0x0062C178 (GetAdjValue(1)
    == 0 picks the first; taken as "is a cat").
"""
import argparse
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.append(HERE)
import draw_pet as DP  # noqa: E402
import scriptvm as VM  # noqa: E402
from render_ballz import MsvcRand, StagePort, line_statics  # noqa: E402
from scenebeh._engine import cdiv, set_draw_point  # noqa: E402
from toybeh._foley import horizon_at, clip_to_playpen  # noqa: E402

# PetSprite::MapFromUBall 0x0051A6E0: UBall -> ball index; GetAdjValue(1) == 0 -> the first table
UBALL = {
    1: (-1, 24, 36, 7, 49, 53, 22, 23, 34, 35, 37, 14, 15, 27, 28, 6, 2, 3, 43, 55, 66, 65, 67, 68, 69,
        70, 71, 72, 73, 1000, 67),                                           # 0x0062C0FC (cat)
    2: (-1, 52, 54, 51, 20, 45, 13, 37, 12, 36, 55, 8, 32, 14, 38, 50, 48, 49, 57, 63, 66, 65, 67, 68, 69,
        70, 71, 72, 73, 1000, 67),                                           # 0x0062C178 (dog)
}
# DoLocationClipping's paws: (EBFF paw-in-air mask, UBall)
PAWS = ((0x08, 6), (0x10, 7), (0x20, 8), (0x40, 9))
ROT_KEYS = ('rot', 'tilt', 'roll', 'after_tilt')     # BallState +0x40..+0x4C
COMPARE_SKIP = ('heading', 'bounds')                 # beyond the first 0x39 dwords (0..0xE3)
LATE = ('lid_tilt', 'eye_target')                    # fields the fudger adds to a state (0 until then)
Z_BIAS = 50
FUDGE = True         # wire tools/petfudge.py (UpdateFudgers, align / throw requests)


NO_HORIZON_STATES = (0x10, 0x0D, 0x0A, 0x11, 0x31, 0x2B, 0x2C, 0x2D, 0x2E, 0x2F, 0x30, 0x41, 0x32)


def sound_bank(lnz_path, sounds):
    """The pet's XSound bank '<module>/<BANK>': the LNZ [Sounds] list (Linez +0x3240, e.g.
    '\\ptzfiles\\cat\\ca\\casnd.txt'), found by name in the pet's own library (the breed DLL)."""
    if not sounds:
        return None
    base = sounds.replace('/', '\\').split('\\')[-1]
    stem = base.rpartition('.')[0] or base
    return breed_key(lnz_path) + '/' + stem.upper()


def breed_key(lnz_path):
    """res/Catz/Calico/LNZ/CA.lnz -> 'Catz/Calico' (the breed's directory, petbrain.breed_table)."""
    parts = lnz_path.replace('\\', '/').split('/')
    i = parts.index('LNZ')
    return parts[i - 2] + '/' + parts[i - 1]


def states_differ(a, b):
    """The `repe cmpsd` over 0x39 dwords (BallState bytes 0..0xE3) at the top of MoveFrameRect /
    MoveFrameRectBall."""
    for k in a:
        if k not in COMPARE_SKIP and a[k] != b.get(k, [0, 0] if k in LATE else None):
            return True
    return any(k not in COMPARE_SKIP and k not in a and not (k in LATE and b[k] == [0, 0]) for k in b)


def move_frame_rect(xb, rect, nbs, cbs, clip=None):
    """XBallz::MoveFrameRect(rect, next, cur) 0x0042A290: keep the frame origin where it was.
    next's bbox is compared with cur's bbox computed with next's rotation and a fixed after-tilt
    (+0x50 = 1, cleared again after, not restored); cur's +0x104.. keep that result."""
    if not states_differ(nbs, cbs):
        return
    if nbs['pivot'] >= 0:
        move_frame_rect_ball(xb, rect, nbs, cbs, nbs['pivot'], clip)
        return
    xb.get_cartesian(nbs)
    saved = [cbs[k] for k in ROT_KEYS]
    for k in ROT_KEYS:
        cbs[k] = nbs[k]
    cbs['after_tilt_fixed'] = True
    xb.get_cartesian(cbs)
    n, c = nbs['bounds'], cbs['bounds']
    rect[0] += n[0] - c[0]
    rect[2] += n[0] - c[0]
    rect[1] += n[1] - c[1]
    rect[3] += n[1] - c[1]
    rect[2] = n[2] - n[0] + rect[0]
    rect[3] = n[3] - n[1] + rect[1]
    for k, v in zip(ROT_KEYS, saved):
        cbs[k] = v
    cbs['after_tilt_fixed'] = False


def move_frame_rect_ball(xb, rect, nbs, cbs, ball, clip=None):
    """XBallz::MoveFrameRectBall(rect, next, cur, ball) 0x0042A3C0: keep the ball's screen
    position (relative to the padded s16 bbox) where it was in cur.  Then, with cur's or next's
    clip on (+0xE8), next +0x100 (the clip depth, PetSprite +0x32B8) += cur's ball z - next's
    (0x0042A4DF): `clip` is the brain holding the pet's clip (clip_on / clip_bottom; the BallState
    copy AdvanceToNextBallState makes just before gives cur the same +0xE8)."""
    if not states_differ(nbs, cbs):
        return
    l0, t0 = rect[0], rect[1]
    fc = xb.get_cartesian(cbs)
    ax = fc['balls'][ball][0] - fc['bbox'][0]
    ay = fc['balls'][ball][1] - fc['bbox'][1]
    cz = fc['balls'][ball][2]
    xb.get_cartesian(nbs)
    b = list(nbs['bounds'][:4])
    fn = xb.get_cartesian(nbs)
    rect[0] = ax + l0 - (fn['balls'][ball][0] - fn['bbox'][0])
    rect[1] = ay + t0 - (fn['balls'][ball][1] - fn['bbox'][1])
    rect[2] = rect[0] - b[0] + b[2]
    rect[3] = rect[1] - b[1] + b[3]
    if clip is not None and getattr(clip, 'clip_on', 0):
        clip.clip_bottom += cz - fn['balls'][ball][2]


def get_ball_point(xb, nbs, rect, ball):
    """ScriptSprite::GetBallPoint 0x00459C80 -> XBallz::GetBallOffset 0x0042A880 on the next
    BallState and the sprite's draw rect (+0x140)."""
    fx = xb.get_cartesian(nbs)
    return (fx['balls'][ball][0] - fx['bbox'][0] + rect[0],
            fx['balls'][ball][1] - fx['bbox'][1] + rect[1])


class PetSprite:
    """One pet sprite in a SceneRun: the VM, the drawer (one XBallz shared by both, as the
    ScriptSprite's +0x3080), and the scene sprite dict `s` (rect = +0x140)."""

    def __init__(self, run, lnz_path, actions, at, lnz_seed=1, table_seed=1, ident='pet:0',
                 brain=False, breed=None, host=False, newpet=None, start=True, child=None):
        # child: the pet's child LNZ (draw_pet.PetDrawer.load_growth; None: its LNZ's [Little one])
        # breed: the breed DLL's LNZ when the pet's own LNZ lives elsewhere (a travel scene's host,
        # tools/hostchar.py): the scripts, fudgers, sound bank and brain tables are the breed's.
        # host: +0x3E18 (AmIHostChar) is set before the pet is initialised (CreateHostCharacter
        # 0x00529DBE, before InitBreedSprite: LoadPetBiorhythms reads it)
        # newpet: tools/petinit.py's NewPet: InitPetSprite 0x0054CF90's draws around the steps below
        # start: False leaves the brain unstarted (Sprite_Case::LoadPetz starts it: tools/petcase.py)
        breed = breed or lnz_path
        self.host_char = 1 if host else 0
        self.newpet = newpet
        self.run = run
        if newpet is not None:
            lnz_seed = newpet.coat_seed(run)         # its coat and clothes (PetzInfo+0x4C)
        # the drawer's circle tables come from their own stream (PORT: filled once at start-up)
        self.drawer = DP.PetDrawer(lnz_path, lnz_seed, None, table_seed,
                                   [] if breed == lnz_path else [os.path.dirname(os.path.dirname(breed))],
                                   breed=DP.lnz_breed_key(breed), child=child)
        if brain:
            self.drawer.load_growth()                # LnzInfo::Load: the adult and child Linez
        self.drawer.rng = run.rng                    # whiskers, line fuzz: the global stream
        # the line fuzz tables are class statics (one set per process: render_ballz.line_statics)
        self.drawer.dstate.lines = line_statics(run.statics)
        self.drawer.tables = run.statics.get('circles', self.drawer.tables)     # XStage's, one set per process
        xb = self.xb = self.drawer.xb
        self.species = xb.species
        # vslots 0x14 GetIsCatz / 0x18 GetIsDogz: CatSprite / DogSprite's, unless the breed DLL
        # overrides them (Bunny, Pig: both false; faithful/breedinit.js isCatz / isDogz)
        self.is_catz, self.is_dogz = DP.breed_is_catz_dogz(self.drawer.breed, self.species)
        # the breed DLL's InitPet registers its own goals (Bunny 0x10001519: Goal(0x4E96,
        # "bunnyStuff", 0x4E, 'DEF ') -> SBehaviorRegistry::RegisterGoal, +0x16 = the bool's byte;
        # its Filter 0x100019B0 returns 0: never chosen) and then a plan of that name (0x1000159C, 'BUN')
        import goalmanager as GM
        for g in (DP.breed_entry(self.drawer.breed) or {}).get('goals') or ():
            GM.register_goal(run, g['fourcc'], g['cls'], g['name'], (0, 0, g['flag'], 0, 0, 0, 0, 0), None)
            GM.register_plan(run, 'BUN', g['name'], None)       # (the Bunny's is the only entry)
        env = VM.Env(run.rng)
        env.screen = lambda: self.run.playpen        # g_ShlGlobals+0x2AC..+0x2B8
        vm = self.vm = VM.ScriptSprite(VM.FrameData(xb), env)
        if newpet is not None:
            newpet.before_script_sprite(self)        # the ctor's and InitPetSprite's PetzInternals::Init
        vm.init_script_sprite()
        if newpet is not None:
            newpet.after_script_sprite(self)         # GetHaulToPoint, LoadLinezFileStuff (Randomize)
        vm.load_scripts(VM.load_scp(breed, self.species, own=getattr(newpet, 'own_scp', True)))
        if newpet is not None:
            newpet.after_load_scripts(self)          # LoadPetzInfo (InitNewPetSprite)
            if newpet.loaded is not None:           # LoadPetzInfo's XBallz::LoadChangedColors 0x0042CF40
                import paint                         # (PORT: a new pet's zero block: skipped)
                paint.load_changed_colors(self.drawer, newpet.loaded['pod']['colors'])
        # +0x14 / +0x3C = the Linez [Default Scales] (+0x118FC / +0x11900); a brain's pet is then
        # blended for its age (init_linez_file_stuff below).  PORT: a brainless one (a replay of
        # actions) has no age: it is drawn from its adult LNZ
        # The next BallState only: the current one stays cleared until the first PopScript
        vm.nbs['pet_scale'], vm.nbs['ball_scale'] = xb.L.defaultScales[0], xb.L.defaultScales[1]
        if FUDGE:
            import petfudge
            petfudge.PetFudge(self, breed_key(breed))   # the 59 fudgers (+0x1E0), vm.fudge
        for layer in range(3):                       # 0x0054D32A..0x0054D342: vslot 0xB4 (0), (1), (2)
            vm.reset_layered_action(layer)
        self.actions = list(actions)
        if not brain:
            for a in self.actions:
                vm.push_stored_action(a, -1)
        self.s = {'id': ident, 'pet': self, 'strip': None, 'frame': -1, 'rect': [0, 0, 0, 0],
                  'z': Z_BIAS, 'flag': False, 'draw': None, 'zfix': None, 'zmode': None,
                  'stacked': False, 'vars': {}, 'armed': True, 'player': None,
                  'xs_always': True}     # XSprite +0x138 = 1 (ScriptSprite::LoadScripts 0x004584C0)
        self.s['pet_draw'] = self.draw
        if hasattr(run, 'stamp'):
            run.stamp(self.s)
        self.at = tuple(at)                          # PORT: placed at its first PopScript (update)
        self.snd = [100, 0, 0, 0]                    # XSound +8 volume, +0xC pan, +0x10 pitch, +0x14 loop
        self.s['sounds'] = sound_bank(breed, xb.L.sounds)
        vm.sounded = lambda: self.forward_events(self.run, self.s)   # before the footsteps and draws that follow it (recordings r5_*)
        self.brain = None
        if brain:
            import petbrain
            import pigbeh
            self.brain = pigbeh.brain_class(self.drawer.breed)(self, petbrain.load_tables(breed_key(breed)))
            self.brain.init_linez_file_stuff()           # UpdateLinezFileStuff: the child / adult blend
            if getattr(run, 'case', None) is not None:
                vm.sprite = self      # the door's first PopScript (InitPetSprite's tail) has a rect
            if start:
                self.brain.start()

    # -- the VM's sprite interface ------------------------------------------------------
    def get_draw_rect(self):
        return list(self.s['rect'])

    def move_frame_rect(self, rect, nbs, cbs):
        move_frame_rect(self.xb, rect, nbs, cbs, self.brain)

    def move_frame_rect_ball(self, rect, nbs, cbs, ball):
        move_frame_rect_ball(self.xb, rect, nbs, cbs, ball, self.brain)

    def map_from_uball(self, u):
        return UBALL[self.species][u]

    def paw_in_air(self, mask):
        """ScriptSprite::GetIfPawIsInAir 0x00461240: the next frame's EBFF flags & mask."""
        return (self.vm.fd.flags(self.vm.nbs['frame']) & mask) != 0

    def footstep_cues(self, cue):
        """CheckForFootstepCues 0x00461280 with PetSprite::GetShouldIDoFootprints 0x0051B020 (tools/footstep.py)."""
        import footstep
        b = self.brain
        prints = b is not None and not (b.shl.b2B or b.f3E10 or b.sm.cur in (0x28, 0x29, 0x10, 0x0D))
        footstep.check_for_footstep_cues(self.run, self, cue, self.is_dogz, prints)

    def location_clipping(self, rect):
        """ScriptSprite::DoLocationClipping 0x00460F20 (pets are Chrz in an Area).
        Horizon: when the rect's top is above the horizon at its centre, each paw that is on the
        ground (or all four when `must`) is measured against the horizon under it, the paw
        points coming from the draw rect as it was BEFORE this frame (GetBallPoint reads +0x140,
        not the rect being clipped); the rect moves down by the largest positive gap.  Then the
        rect is shifted (not resized) to touch the playpen when it is entirely outside it.
        Nothing when the pet's host (+0x3B68) is not an Area (0x00460F34: dynamic_cast<Area>): a pet
        in the Wicker Basket (vars['host_toy'], tools/toybeh/_sprite_bask.py), one that is carried or wrestled
        down (vars['host_pet']), one inside the pet door."""
        v = self.s['vars']
        if v.get('host_toy') is not None or v.get('host_pet') is not None or \
                getattr(getattr(self.brain, 'host', None), 'inside', None) is not None:
            return
        run = self.run
        L, T, R, B = run.playpen
        if self.should_do_horizon():
            cx, cy = cdiv(rect[0] + rect[2], 2), cdiv(rect[1] + rect[3], 2)
            if rect[1] < horizon_at(run, cx, cy):
                must = self.must_do_horizon() or rect[2] - L < 5 or R - rect[0] < 5
                push = 0
                old = self.s['rect']
                for mask, ub in PAWS:
                    if self.paw_in_air(mask) and not must:
                        continue
                    x, y = get_ball_point(self.xb, self.vm.nbs, old, self.map_from_uball(ub))
                    d = horizon_at(run, x, y) - y
                    if d > push:
                        push = d
                if push > 0:
                    rect[1] += push
                    rect[3] += push
        if rect[2] < L:
            d = L - rect[2]
            rect[0] += d
            rect[2] += d
        if rect[3] < T:
            d = T - rect[3]
            rect[1] += d
            rect[3] += d
        if rect[0] > R:
            d = R - rect[0]
            rect[0] += d
            rect[2] += d
        if rect[1] > B:
            d = B - rect[1]
            rect[1] += d
            rect[3] += d

    def should_do_horizon(self):
        """PetSprite::GetShouldIDoHorizon 0x0051AF60: false in the screen saver (g_ShlGlobals+0x2B),
        while +0x3E10, or in brain states 0x0A, 0x0D, 0x10, 0x11, 0x2B..0x32, 0x41.
        PORT: without the brain, true."""
        if self.brain is None:
            return True
        b = self.brain
        if b.shl.b2B or b.f3E10:
            return False
        return b.sm.cur not in NO_HORIZON_STATES

    def must_do_horizon(self):
        """PetSprite::GetMustIDoHorizon 0x0051AFD0: in state 4 (PerformLocomote), unless a dog
        (GetAdjValue(1) == 1) whose action-start pose [0x302C] is 0x6F or 0xBE, when
        |GetSpriteRotation1 (vslot 0x378)| > 0x50.  PORT: without the brain, false."""
        b = self.brain
        if b is None or b.sm.cur != 4:
            return False
        if b.adj_species == 1 and self.vm.start_pose in (0x6F, 0xBE):
            return False
        r = b.get_sprite_rotation1()
        return r > 0x50 or r < -0x50

    def set_draw_rect(self, rect):
        """AlpoSprite::SetDrawRect 0x005221C0: +0x3BD0, grab rect cleared, +0x140 = rect, then
        ClipToPlaypen 0x00522540 (GetClipable +0x3665 = 1 from the AlpoSprite ctor)."""
        v = self.s['vars']
        v['moved'] = True
        v['s3BB4'] = [0, 0, 0, 0]
        self.s['rect'] = list(rect)
        if hasattr(self.brain, 'set_dirty'):
            self.brain.set_dirty()                       # AlpoSprite::SetDirty(true) 0x00521E90
        else:
            self.s['xs_dirty'] = self.s['xs_whole'] = True   # (tools/xstage.py)
        clip_to_playpen(self.run, self.s)

    # -- the tick and the draw ----------------------------------------------------------
    def click(self, run, s):
        """PetSprite::RunClicks 0x0054E510 (tools/pethand.py run_clicks): the brain pet only (the
        replayed actions have no RunClicks of their own here)."""
        if self.brain is not None:
            self.brain.run_clicks()
            self.forward_events(run, s)

    def update(self, run, s):
        if self.brain is not None:
            self.update_brain(run, s)
            return
        self.update_actions(run, s)

    def update_brain(self, run, s):
        """The brain's tick (petbrain.Brain.run_update); the states pop the script. PORT: the first
        placement as in update_actions, after the first tick's pop (during that tick the rect is
        empty at `at`, so IfOffscreenThenAnimateOnscreen sees the pet on screen)."""
        vm = self.vm
        first = vm.sprite is None
        if first and self.s['rect'] == [0, 0, 0, 0]:   # PORT: an empty rect at `at` (onscreen),
            self.s['rect'] = [self.at[0], self.at[1], self.at[0], self.at[1]]   # unless the door placed it
        self.brain.run_update()
        if first:
            # the draw point the first tick left (`at`, or the pet door's SetDrawPoint)
            r = self.s['rect']
            x, y = cdiv(r[0] + r[2], 2), cdiv(r[1] + r[3], 2)
            self.xb.get_cartesian(vm.nbs)
            b = vm.nbs['bounds']
            self.s['rect'] = [0, 0, b[2] - b[0], b[3] - b[1]]
            set_draw_point(self.s, x, y)
            vm.sprite = self
        self.forward_events(run, s)

    def update_actions(self, run, s):
        """PORT: the brain's State::Execute stand-in: one PetSprite::PopScript per tick, the
        actions pushed again (and popped in the same tick) when the stack runs out."""
        vm = self.vm
        if vm.sprite is None:
            # PORT: first placement: the first PopScript runs without a rect, then the rect of
            # the frame it chose (padded bbox) is centred on `at`
            r = vm.pet_pop_script(run.tick)
            self.xb.get_cartesian(vm.nbs)
            b = vm.nbs['bounds']
            self.s['rect'] = [0, 0, b[2] - b[0], b[3] - b[1]]
            set_draw_point(self.s, self.at[0], self.at[1])
            vm.sprite = self
        else:
            r = vm.pet_pop_script(run.tick)
        if r is not None and r & 1:
            for a in self.actions:
                vm.push_stored_action(a, -1)
            vm.pet_pop_script(run.tick)
        self.forward_events(run, s)

    def forward_events(self, run, s):
        """The VM's events go to the run as 'pet' events, at each sound and at the end of the tick; its sound verbs drive the pet's XSound:
        the parameter block +8 volume / +0xC pan / +0x10 pitch / +0x14 loop (XSound::XSound
        0x00466E80: 100, 0, 0, false; it persists across actions) and soundPlay ->
        XSound::XSoundPlay on the pet's bank (the LNZ [Sounds] list, XSoundInit in
        PetSprite::LoadLinezFileStuff 0x0051A940), logged as run.sound.  soundQueue does nothing:
        XSound::XSoundQueue 0x00467D70 and XSoundEmptyQueue 0x00467D80 are empty in the exe."""
        snd = self.snd
        for e in self.vm.events:
            run.event(s, 'pet', *e)
            what = e[0]
            if what == 'soundSetVolume':
                snd[0] = e[1]
            elif what == 'soundSetPan':
                snd[1] = e[1]
            elif what == 'soundSetPitch':
                snd[2] = e[1]
            elif what == 'soundLoop':
                snd[3] = int(e[1] != 0)
            elif what == 'soundPlay':
                run.sound(s, e[1], snd[3], snd[0], snd[1], snd[2])
        self.vm.events = []

    def head_total(self):
        """XSpeciesInfo +0x70 (FixupBodyAreas 0x00466540): the base and added balls (+8 + +0xC)
        whose body area is a head area (8, 11, 12, 14, 15, 16, 17, 18, 20)."""
        from ballz_pose import HEAD_AREAS
        xb = self.xb
        return sum(1 for i in range(xb.nb + xb.nadd) if xb.area(i) in HEAD_AREAS)

    def draw(self, port):
        """PetSprite::Draw 0x0054EEB0: nothing while +0x491C is 0 and the brain state (+0x3D0C) is
        0x0E or 0x48; else ScriptSprite::Draw 0x0045C730 (DisplayBallzFrame at the rect +0x140; the
        stage's clip rect is not used) into the stage port (top-down bytearray W x H)."""
        b = self.brain
        if b is not None and not getattr(b, 'f491C', 1) and b.sm.cur in (0x0E, 0x48):
            return
        import numpy as np
        from scene import W, H, DESKTOP
        p = StagePort(W, H, DESKTOP)
        p.window()[:, :] = np.frombuffer(bytes(port), np.uint8).reshape(H, W)
        r = self.s['rect']
        import hold
        stk = hold.stacked_hook(self.run, self.s, self.head_total())
        self.drawer.draw_into(p, self.vm.nbs, (r[0], r[1]), DP.eyes_state(self.vm),
                              self.vm.nbs['tick'], stk, self.ball_clip(p, r))
        port[:] = p.window().tobytes()

    def ball_clip(self, p, r):
        """The next BallState's clip (+0x31B8 + 0xE8 = PetSprite +0x32A0 on, +0xEC = +0x32A4 and
        +0x100 = +0x32B8 the depth threshold, +0xF0..+0xFC = +0x32A8..+0x32B4 the clip rect; the
        brain's clip_on / clip_top / clip_bottom / clip_rect: the pet door states, DoBasketClipping):
        DisplayBallzFrame saves the port under the draw rect r into its own port first (0x0042E907)
        and XBallz::Clip 0x0042E710 copies it back outside the clip rect (render_ballz.clip_bands).
        None when off."""
        b = self.brain
        if b is None or not getattr(b, 'clip_on', 0):
            return None
        from render_ballz import clip_bands
        v = p.view()
        saved = v.copy()
        bands = clip_bands(list(r), list(b.clip_rect))

        def fn():
            for l, t, rr, bb in bands:
                l, t, rr, bb = max(l + p.ox, 0), max(t + p.oy, 0), min(rr + p.ox, p.W), min(bb + p.oy, p.H)
                if l < rr and t < bb:
                    v[t:bb, l:rr] = saved[t:bb, l:rr]
        return {'threshold': b.clip_bottom + b.clip_top, 'fn': fn}


def main(argv):
    import sceneanim as SA
    import scene as S
    ap = argparse.ArgumentParser()
    ap.add_argument('scene')
    ap.add_argument('lnz')
    ap.add_argument('--action', type=lambda s: int(s, 0), nargs='+', default=[0])
    ap.add_argument('--at', type=int, nargs=2, default=[512, 600])
    ap.add_argument('--ticks', type=int, default=60)
    ap.add_argument('--seed', type=int, default=1)
    ap.add_argument('--png', type=int, nargs='*', default=[])
    ap.add_argument('--brain', action='store_true', help='run the pet brain instead of --action')
    ap.add_argument('--case', action='store_true', help='the carrying case; a brain comes out of its door')
    ap.add_argument('--fudge', action='store_true', help='wire the fudgers (tools/petfudge.py)')
    a = ap.parse_args(argv)
    if a.fudge:
        import petsprite                    # add_pet imports this file as a module, not __main__
        petsprite.FUDGE = True
    run = SA.SceneRun(a.scene, None, a.seed, case=a.case)
    pet = run.add_pet(a.lnz, a.action, a.at, brain=a.brain)
    for _ in range(a.ticks):
        run.step()
        st = (' state %d goal %d plan %d step %d' % (pet.brain.sm.cur, pet.brain.gm.goals[0].goal,
                                                     pet.brain.gm.goals[0].pt.plan,
                                                     pet.brain.gm.goals[0].pt.step)) if pet.brain else ''
        print(run.tick, pet.vm.nbs['frame'], json.dumps(pet.s['rect']) + st)
        if run.tick in a.png:
            pal = S.P.game_palette('8bpp')
            port = run.compose(pal, S.P.build_itable(pal))
            out = os.path.join(ROOT, 'gfx', 'scene', '%s_pet_t%d.png' % (a.scene, run.tick))
            os.makedirs(os.path.dirname(out), exist_ok=True)
            S.A.save_indexed(out, S.W, S.H, [bytes(port[y * S.W:(y + 1) * S.W]) for y in range(S.H)], pal)
            print('wrote', out)
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
