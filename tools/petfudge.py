#!/usr/bin/env python3
"""The pet's 59 fudgers wired to its script VM and brain (tools/fudger.py, tools/alignreq.py;
mirror: faithful/petfudge.js).

tools/scriptvm.py ScriptSprite gets `vm.fudge = PetFudge(pet)` (petsprite.PetSprite does it) and
then, inside PopScript:
  - every event the VM raises (vm.ev) is applied at once (fudger.apply_verb): the fudger verbs,
    lookAt*, the targetSprite's SetTargetLocation (0x0045FBAA: the rotation fudger aims at the
    walk target), trackSprite / updateSwing at the frame end (0x0045FD7B..0x0045FE03), ResetParams;
  - UpdateFudgers 0x00460A60 at 0x00460262 (after the layer pass, before the heading [0x32DC]);
  - ProcessAlignRequest 0x0045C270 at 0x00460341 (while [0x2DC4]), then the offset fudgers
    YTrans / XTrans at 0x00460346 (rect top / bottom += dy, left / right += dx);
  - InitializeAlignRequest 0x0045C320 at 0x0046042F, InitializeThrowRequest 0x0045C030 at
    0x00460443.
The brain's own calls (petbrain.Brain.ev: SetHeadTracking, SetHeadTarget, the CharacterSprite
Eyes* presets, the Fudger calls locomote / petbrain / goalexec make on the pet's fudgers) go
through `brain_event`.

PetFudge is fudger.FudgerSprite with its fields kept on the VM (so ScriptSprite::Clone, which
copies +0x1CC..+0x3070, takes them along): acuteness [0x303C] = vm.head_track_acuteness,
[0x3040] vm.head_track_default, [0x3034] vm.track_eyes_only, [0x3044] vm.head_track_mode,
[0x3048] vm.reverse_head_track, [0x3240] vm.look_mode, [0x3384] vm.tracked, [0x32DC]
vm.nbs['heading'], [0x2DC8] vm.align_args[0], [0x2DC5] vm.align_setup, and the new
vm.f3230, vm.swing_flag_roll [0x2D38], vm.swing_flag_tilt [0x2D39], vm.swing_auto_len [0x2D3A],
vm.swing_len [0x2D3C], vm.swing_damp [0x2D40].

Geometry: the neck / belly ball offsets are XBallz::GetBallOffset 0x0042A880 of the LNZ key balls
neck (Linez+0x87C) / belly (+0x898) on the next BallState and the draw rect (vslot 0x28); a
tracked sprite's point is its GetDrawPoint (vslot 0x34, the rect centre); its side is
XSprite::GetIsBehind 0x0045D400 (pet.bottom < s.bottom -> 1) then GetIsBefore 0x0045D3D0
(pet.bottom > s.bottom -> -1) on the draw rects' bottoms.

UpdateLinezFileStuff 0x0051AA30's -growth on the scale fudgers: 0 here, set right after by
petsensors update_linez_file_stuff (the pet's initialisation and each change of its age).

PORT stand-ins:
  - the cursor (token 1, 'cursor'): g_CursorSprite, the run's cursor sprite (sceneanim
    SceneRun.cursor_rect, a 0-size rect on this frame's cursor); (0, 0) without a SceneRun.
  - XBallz+0x9A1C (UpdateSwing's tilt divisor): 6, the ctor's round(1 / sin(7 * 2pi / 256)) 0x00429159.
  - the throw's cursor history g_ShlGlobals+0x2F8.. : run.mouse_hist (SceneRun.chist[:3]; a
    still cursor without a SceneRun).
"""
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.append(HERE)
import fudger as FG  # noqa: E402
import alignreq as AR  # noqa: E402
from fudger import s32  # noqa: E402
from scenebeh._engine import cdiv  # noqa: E402

CURSOR = 'cursor'
# breeds whose EyesNormal (vslot 0x3BC) is CharacterSprite's (no rand()); the breed DLLs' own
# (faithful/breedinit.js eyesNormal, tools/breedinit.py read_eyes_normal): Calico and Mutt 4 rand2 draws
# (fudger.FudgerSprite.eyes_normal_breed), the others four fixed lid targets (Alley Cat then
# SetPetBiorhythm3(this, 2, 0)).  BASE_EYES_NORMAL: the fallback for a breed not in the table.
BASE_EYES_NORMAL = ('Catz/Siamese', 'Dogz/Chihuahua', 'Dogz/Scottie')


def eyes_normal_of(breed):
    """The breed's vslot 0x3BC override: None (CharacterSprite's), 'rand2' or {aim, bio, ...}."""
    import draw_pet
    e = draw_pet.breed_entry(breed)
    if e is None:
        return None if breed in BASE_EYES_NORMAL else 'rand2'
    return e.get('eyesNormal')

_PROXY = {  # FudgerSprite attribute -> VM attribute
    'acuteness': 'head_track_acuteness', 'acuteness_default': 'head_track_default',
    'eyes_only': 'track_eyes_only', 'head_track_mode': 'head_track_mode',
    'reverse': 'reverse_head_track', 'look_state': 'look_mode', 'tracked': 'tracked',
    'align_setup': 'align_setup', 'f3230': 'f3230', 'swing_flag_roll': 'swing_flag_roll',
    'swing_flag_tilt': 'swing_flag_tilt', 'swing_auto_len': 'swing_auto_len',
    'swing_len': 'swing_len', 'swing_damp': 'swing_damp',
}

# the events PopScript itself acts on (scriptvm calls alignreq directly)
_VM_SKIP = ('initializeAlignRequest', 'initializeThrowRequest', 'processAlignRequest')

# g_EmptySprite where NULL is another thing: its rect is empty
EMPTY_STAND_IN = {'id': 'Empty', 'rect': [0, 0, 0, 0], 'frame': -1, 'strip': None, 'vars': {'name': 'Empty'}}


class PetFudge(FG.FudgerSprite):
    def __init__(self, pet, breed=None):
        object.__setattr__(self, 'pet', pet)
        vm = pet.vm
        object.__setattr__(self, 'vm', vm)
        xb = pet.xb
        L = xb.L
        pinfo = {'pet_scale': vm.nbs['pet_scale'], 'ball_scale': vm.nbs['ball_scale'], 'growth': 0,
                 'head_rot_limits': list(L.headRotationLimits),
                 'head_tilt_limits': list(L.headTiltLimits)}
        F = FG.make_fudgers('pet', pinfo)
        vm.fudgers = F
        vm.f3230 = 0                       # [0x3230]
        vm.swing_flag_roll = 0             # [0x2D38]
        vm.swing_flag_tilt = 0             # [0x2D39]
        vm.swing_auto_len = 1              # [0x2D3A] (PetSprite ctor 0x0054C0DC)
        vm.swing_len = 0x93                # [0x2D3C]
        vm.swing_damp = 0.2                # [0x2D40]
        AR.ensure_fields(vm, AR.HEFT_PET)  # [0x3038] = 8 (InitPetSprite 0x0054D31A)
        self.fudgers = F
        self.rng = vm.rng
        self.mode_2d5c = 0                 # [0x2D5C]: pets 0
        self.xballz_9a1c = 6               # XBallz+0x9A1C (ctor 0x00429159)
        self.log = []
        self.breed_eyes = eyes_normal_of(breed)
        self.neck = L.keyBalls['neck']
        self.belly = L.keyBalls['belly']
        vm.fudge = self

    # -- fields kept on the VM -----------------------------------------------------------
    def __getattr__(self, k):
        vm = self.__dict__['vm']
        if k in _PROXY:
            return getattr(vm, _PROXY[k])
        if k == 'heading':
            return vm.nbs['heading']
        if k == 'align_kind':
            return vm.align_args[0]
        if k == 'bs':
            return vm.nbs
        if k == 'draw_rect':
            return tuple(self.pet.s['rect'])
        raise AttributeError(k)

    def __setattr__(self, k, v):
        vm = self.__dict__.get('vm')
        if vm is not None and k in _PROXY:
            setattr(vm, _PROXY[k], v)
        elif k == 'heading':
            vm.nbs['heading'] = v
        elif k == 'align_kind':
            vm.align_args[0] = v
        else:
            object.__setattr__(self, k, v)

    # -- geometry ----------------------------------------------------------------------
    def _ball_offset(self, ball):
        return AR.ball_offset(self.vm, self.pet.s['rect'], ball)

    def neck_offset(self):
        return self._ball_offset(self.neck)

    def belly_offset(self):
        return self._ball_offset(self.belly)

    def _rect_of(self, s):
        if s == CURSOR:                       # g_CursorSprite's GetDrawRect (vslot 0x28)
            r = getattr(self.pet.run, 'cursor_rect', None)
            return list(r) if r else [0, 0, 0, 0]
        if isinstance(s, dict):
            return s['rect']
        r = getattr(s, 'rect', None)           # a locomote PointSprite
        if r is not None:
            return r
        p = getattr(s, 's', None)              # a PetSprite object
        return p['rect'] if p else [0, 0, 0, 0]

    def _cursor_point(self):
        """g_CursorSprite's GetDrawPoint (vslot 0x34, XSprite 0x0045D180): the centre of the run's
        cursor sprite rect (sceneanim.SceneRun.cursor_rect)."""
        r = getattr(self.pet.run, 'cursor_rect', None)
        return (cdiv(r[0] + r[2], 2), cdiv(r[1] + r[3], 2)) if r else (0, 0)

    def sprite_point(self, s):
        """vslot 0x34 GetDrawPoint (XSprite::GetDrawPoint 0x0045D180: the rect centre)."""
        if s == CURSOR:
            return self._cursor_point()
        r = self._rect_of(s)
        return cdiv(r[0] + r[2], 2), cdiv(r[1] + r[3], 2)

    def sprite_side(self, s):
        """GetIsBehind (vslot 0x58) -> 1, then GetIsBefore (vslot 0x54) -> -1 (0x0045FDB7)."""
        mine = self.pet.s['rect'][3]
        theirs = self._rect_of(s)[3]
        side = 1 if mine < theirs else 0
        if mine > theirs:
            side = -1
        return side

    # -- the VM's events -----------------------------------------------------------------
    def vm_event(self, a):
        verb = a[0]
        if verb in _VM_SKIP:
            return
        if verb == 'targetSprite.track':
            # frame end 0x0045FBAA: SetTargetLocation (vslot 0xC0, 0x0045B610) with the target's
            # GetDrawPoint (vslot 0x34): the rotation fudger aims at it (the walk steering)
            self.set_target_location(self.sprite_point(a[1]))
            return
        FG.apply_verb(self.fudgers, verb, a[1:], self)

    def update(self):
        """ScriptSprite::UpdateFudgers 0x00460A60 on the next BallState (mode 0, a pet)."""
        xb = self.pet.xb
        L = xb.L
        fields = {'mode': 0, 'linez_118fc': L.defaultScales[0], 'linez_11900': L.defaultScales[1],
                  'morph': [xb.morph[1 + k] for k in range(15)]}
        for group, v, force in FG.update_fudgers(fields, self.fudgers, self.vm.nbs):
            xb.morph_added_ballz(group, v, bool(force))

    def process_align(self, rect):
        """ScriptSprite::ProcessAlignRequest 0x0045C270 on PopScript's local rect."""
        AR.process_align_request(self.vm, rect if rect is not None else [0, 0, 0, 0])

    def offsets(self, rect):
        """0x00460346: YTrans then XTrans fed 0; the rect moves by (dx, dy)."""
        dx, dy = FG.move_rect_offsets(self.fudgers)
        if rect is not None:
            rect[1] = s32(rect[1] + dy)
            rect[3] = s32(rect[3] + dy)
            rect[0] = s32(rect[0] + dx)
            rect[2] = s32(rect[2] + dx)

    def align(self):
        return AR.initialize_align_request(self.vm, self.fudgers)

    def throw(self):
        hist = getattr(self.pet.run, 'mouse_hist', None)
        if not hist:
            p = self._cursor_point()
            hist = [p, p, p]
        return AR.initialize_throw_request(self.vm, self.fudgers, hist)

    def eyes_normal_override(self):
        """The breed DLL's EyesNormal (vslot 0x3BC): Calico / Mutt's 4 rand2 draws, else
        Fudger::SetAimTarget of four fixed targets in the DLL's order (lEyelid height, rEyelid
        height, lEyelid tilt, rEyelid tilt; e.g. Bunny 0x10001780: 32, 32, -8, -8), no draws;
        Alley Cat 0x10001450 then SetPetBiorhythm3(this, 2, 0) (vslot 0x71C)."""
        ov = self.breed_eyes
        if ov == 'rand2':
            self.eyes_normal_breed()
            return
        F = self.fudgers
        for off, v in ov['aim']:
            F[FG.fidx(off)].set_aim_target(v)
        if ov.get('bio'):
            b = getattr(self.pet, 'brain', None)
            if b is not None:                          # PORT: a brainless pet has no biorhythms
                b.set_pet_biorhythm3(*ov['bio'])

    # -- the brain's calls ---------------------------------------------------------------
    def brain_event(self, a):
        verb = a[0]
        F = self.fudgers
        if verb == 'setHeadTracking':                  # ScriptSprite::SetHeadTracking 0x0045C5C0
            on, sp, mode, rate, eyes = a[1:6]
            if on and sp is None:                      # g_EmptySprite: the pet looks at (0, 0) (no caller turns it on for NULL)
                sp = EMPTY_STAND_IN
            self.set_head_tracking(on, sp, mode, rate, eyes)
        elif verb == 'setHeadTarget':                  # vslot 0xC4
            self.set_head_target((a[1], a[2]), a[3])
        elif verb == 'eyes':
            p = a[1]
            if p == 'resetEyelids':                    # vslot 0x3B8
                self.reset_eyelids()
            elif p == 'normal' and self.breed_eyes:    # vslot 0x3BC, the breed's override
                self.eyes_normal_override()
            else:
                self.eyes(p)
        elif verb.startswith('fudger.'):
            off = a[1]
            f = F[FG.fidx(off)]
            if verb == 'fudger.setAimTarget':
                f.set_aim_target(a[2])
            elif verb == 'fudger.setDriftTarget':
                f.set_drift_target(a[2])
            elif verb == 'fudger.setAimRate':
                f.set_aim_rate(a[2])
            elif verb == 'fudger.reset':
                f.reset()
            elif verb == 'fudger.setNow':
                f.set_fudger_now(a[2])
            elif verb == 'fudger.setDefaultAimRate':      # Fudger::SetDefaultAimRate 0x00444050
                f.set_default_aim_rate(*a[2:6])
            elif verb == 'fudger.alignOverSteps':         # SetupAlign 0x00444130, AlignOverStepsGo 0x00444140
                f.setup_align(a[2])
                f.align_over_steps_go(a[3])
            elif verb == 'fudger.setState':               # the dword Fudger+8
                f.state = a[2]
            elif verb == 'fudger.setAimOff':              # the byte Fudger+0x34
                f.aim_off = a[2]
            elif verb == 'fudger.setLowerLim':            # or PetzInfo+0x49CC, the LNZ's [Head Tilt Limits] low end
                f.set_lower_lim(self.pet.xb.L.headTiltLimits[0] if a[2] == 'PetzInfo+0x49CC' else a[2])
