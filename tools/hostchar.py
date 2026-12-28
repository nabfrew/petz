#!/usr/bin/env python3
"""The travel scenes' host characters (mirror: faithful/hostchar.js).

A host is not a scene sprite but a pet: the area DLL's SpawnHost (area vslot +0x134, run every 14th
tick from its RunUpdate while it has no host) calls DownloadArea::CreateHostCharacter (vslot +0x130)
with a dog and a cat entry (breed class id, LNZ name, banner-event file, info key, flag), e.g.
Arabia 0x10001B80..0x10001BB0: mutt "mt-arabhost.lnz" / Siamese "si-arabhost.lnz".  The LNZ is the
area DLL's own (`LNZ MT-ARABHOST`: the breed's look plus [Flat / Add Clothing]); the scripts,
sounds and brain tables are the breed DLL's (DownloadInfo::GetBreedClassLoadInfo 0x005373C0 looks
the class id up among the downloaded breeds: BREEDS below, from each breed DLL's RCDATA 1003).

  CreateHostCharacter 0x00529AC0      who comes (two 15 % draws, the Dogz / Catz pick), the pet
  PetSprite::SwitchToNewEnvironment 0x0051B700 (vslot 0x918)   where it starts (500 px left of
                                      the playpen, a random height below the horizon)
  PetSprite::GetHaulToPoint 0x0051D380 (vslot 0x944)
  PetSprite::AmIHostChar 0x0054C410 (vslot 0x92C)              +0x3E18
  PetSprite::GetAnyOffEdgePoint 0x0051E640 (vslot 0x980)       where it leaves
  GoalHostPassThrough::Execute 0x004DE4D0 (goal 0x2B; Filter 0x004DE4C0 returns 0: explicit only)
  PlanGoToOpenArea::Execute 0x004F91D0 (plan 0x21), PlanDropZone::Execute 0x004F6370 (plan 0x17)

The host leaves through the brain: GenerateNewGoal's neglect test (tools/goalmanager.py) or
EmotionFear (tools/petsensors.py) send a host (AmIHostChar) to an off-edge point (GoToSprite with
+0x4B9A), HostPassThrough's step 3 does the same; PlanGoToSprite (tools/locomote.py) then, once its
draw rect is off the playpen, has the area save it (SetHostCharacterInfo, area vslot 0xBC) and
deletes it (SetShouldIBeDeleted(1): to the Crib; Oberon::FixShouldIBeDeleted 0x0054A690 frees it
after the tick's DrawSprites, which empties the area's +0x90C smart pointer: SceneRun.
fix_should_i_be_deleted).

PORT: the pet's creation (the breed DLL's ctor and InitBreedSprite
vslot 0x440, LNZ load, InitPetSprite) is the port's PetSprite + Brain construction with their own
draws, made where DLLNew is; the rect has no size when SwitchToNewEnvironment's
SetDrawPoint clips it (petsprite's first placement).

`merge_into(PB)` wires the goal, the plans and the members below into tools/petbrain.py (done at
import, petbrain imports this module at its end).
"""
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.append(HERE)
import goalmanager as GM  # noqa: E402
from goalmanager import GoalToken, c_div, c_rem  # noqa: E402
import banner as BN  # noqa: E402
from shell import post_photo  # noqa: E402
from goalexec import _plan_tail, _reward_and_succeed  # noqa: E402

EMPTY = None          # g_EmptySprite
CURSOR = 'cursor'     # g_CursorSprite

GOAL_HOST_PASS_THROUGH = 0x2B
GOAL_GO_TO_SPRITE = 0x23
PLAN_DROP_ZONE = 0x17
PLAN_GO_TO_OPEN_AREA = 0x21
PLAN_GO_TO_SPRITE = 0x23
PLAN_METASCRIPT = 0x36

# Breed class id (RCDATA 1003 of each breed DLL, LoadInfo id) -> the breed's LNZ under res/ (its
# directory is the breed DLL: SCP, sound bank, brain tables, fudgers).
BREEDS = {
    0x3E8: 'Catz/B+W_Shorthair/LNZ/BW.lnz', 0x3E9: 'Catz/Calico/LNZ/CA.lnz',
    0x3EA: 'Catz/Orange_Shorthair/LNZ/OS.lnz', 0x3EB: 'Catz/Persian/LNZ/PE.lnz',
    0x3EC: 'Catz/Siamese/LNZ/SI.lnz', 0x3ED: 'Catz/Maine_Coon/LNZ/MC.lnz',
    0x3EE: 'Catz/Tabby/LNZ/TA.lnz', 0x3EF: 'Catz/Chinchilla_Persian/LNZ/RD.lnz',
    0x3F0: 'Catz/Alley_Cat/LNZ/AC.lnz', 0x3F1: 'Catz/Russian_Blue/LNZ/RB.lnz',
    0x3F2: 'Dogz/Bulldog/LNZ/BD.lnz', 0x3F3: 'Dogz/Chihuahua/LNZ/CH.lnz',
    0x3F4: 'Dogz/Great_Dane/LNZ/GD.lnz', 0x3F5: 'Dogz/Mutt/LNZ/MT.lnz',
    0x3F6: 'Dogz/Scottie/LNZ/SC.lnz', 0x3F7: 'Dogz/Dalmatian/LNZ/DA.lnz',
    0x3F8: 'Dogz/Poodle/LNZ/PO.lnz', 0x3F9: 'Dogz/Sheepdog/LNZ/SD.lnz',
    0x3FA: 'Dogz/Dachshund/LNZ/DH.lnz', 0x3FB: 'Dogz/Labrador/LNZ/LB.lnz',
}


def crand(rng, n):
    return (rng.rand() >> 2) % n


def banner_events(scene, name):
    """The banner events of a host (area +0x7B4 vslot 8 into the pet's +0x3650 list, count +0x3654):
    one 0x240-byte record per line of the area DLL's TXT resource (each host file has one line):
    tools/banner.py."""
    return BN.load_events('Area/' + scene, name[:-4])


# --------------------------------------------------------------------------------------------
# CreateHostCharacter / SwitchToNewEnvironment

def new_session_id(run):
    """GetNewSessionID(3000) 0x00526690: from 3000 up, the first id no pet (+0x3698) and no
    adopted pet's LoadInfo has (repeated until a pass changes nothing): Oberon's.  PORT: without a session no
    adopted list."""
    if getattr(run, 'session', None) is not None:
        return run.session.new_session_id(3000)
    import spritesearch as SS
    used = [SS.sprite_id(p) for p in run.area + run.crib if 'pet' in p]
    i = 3000
    changed = True
    while changed:
        changed = False
        for u in used:
            if u == i:
                i += 1
                changed = True
    return i


def create_host_character(run, scene, folder, dog, cat):
    """DownloadArea::CreateHostCharacter 0x00529AC0 (area vslot +0x130)(folder, dog breed, dog LNZ,
    dog BEvent, dog info key, dog flag, cat breed, cat LNZ, cat BEvent, cat info key, cat flag);
    dog / cat = (breed, lnz, bevent, key, flag).  -> the host's Brain, or None.
      g_ShlGlobals+0x384 ("No Hosts in Scene") -> NULL, no draws; the pets in g_CurrentArea (Area_CollectHosts with a
      PetzMatch, flags 0): more than 2 -> NULL; (rand()>>2) % 100 < 85 -> NULL, twice (0x00529BE9,
      0x00529BFF); g_ShlGlobals+0x278 == 1 (Dogz), or 2 and (rand()>>2) % 100 < 50 (0x00529C2F)
      -> the dog, else the cat.  GetBreedClassLoadInfo(breed), LoadInfo id = GetNewSessionID(3000),
      DLLNew -> the breed's PetSprite; biorhythm 8 (age) SetVal(100); +0x3E14 = 0, +0x3E18 = 1;
      InitBreedSprite(info, folder + lnz, 1, flag) (vslot 0x440); the banner events (folder +
      bevent) into +0x3650; GoalManager SetGoalProcessing(0); +0x3E10 = 0, +0x39AC |= 0x200,
      +0x32A0 = 0, +0x4913 = 1; fudger 0xE18: +0xE4C = 1, SetFudgerNow(0); fudger 0xED0: +0xF04 = 1,
      SetFudgerNow(0); age SetVal(100) again; Oberon::MoveAlpoToHere(-1); SwitchToNewEnvironment
      (vslot 0x918); the GoalManager's +0x20 = 1 if clear; s_BEvent = event (rand()>>2) % count
      (0x00529E99) and, with a dialog window, PostMessage(0x85D, 0x84A50000, 0)."""
    import spritesearch as SS
    if getattr(getattr(getattr(run, 'session', None), 'shl', None), 'f384', 0):
        return None
    lst = []
    SS.get_host_list(SS.area_host(run), lst, SS.PetzMatch(SS.M_ALL), 0, run)
    if len(lst) > 2:
        return None
    if crand(run.rng, 100) < 0x55:
        return None
    if crand(run.rng, 100) < 0x55:
        return None
    product = run.st.get('product', 2)
    use_dog = product == 1 or (product == 2 and crand(run.rng, 100) < 0x32)
    breed, lnz, bevent, key, flag = dog if use_dog else cat
    sid = new_session_id(run)
    b = make_host_pet(run, scene, lnz, BREEDS[breed], flag)   # DLLNew + InitBreedSprite
    b.pet.s['sid'] = sid
    b.host_info_key = key
    b.f3E14 = 0
    b.f3E18 = 1
    b.bio[8].set_val(100)
    events = banner_events(scene, bevent)
    b.bevents = events                                    # +0x3650 (count +0x3654)
    b.gm.set_goal_processing(False)
    b.f3E10 = 0
    b.f39AC = getattr(b, 'f39AC', 0) | 0x200
    b.pet.s['vars']['f39AC_200'] = True        # (the Paint Can brush in the screen saver reads it there)
    b.f32A0 = 0
    b.f4913 = 1
    b.ev('fudger.setAimOff', 0xE18, 1)                     # +0xE4C
    b.set_fudger_now(0xE18, 0)
    b.ev('fudger.setAimOff', 0xED0, 1)                     # +0xF04
    b.set_fudger_now(0xED0, 0)
    b.bio[8].set_val(100)
    b.move_alpo_to_here()
    switch_to_new_environment(b)
    if not b.gm.processing:
        b.gm.processing = True                             # the byte itself, no SetGoalProcessing
    i = crand(run.rng, len(events))
    run.event(b.pet.s, 'banner', events[i]['text'])       # s_BEvent; PostMessage(0x85D, ...)
    BN.own_event(run, events, i)
    return b


def lnz_resource(lnz):
    """'mt-arabhost.lnz' -> 'MT-ARABHOST.lnz': the area DLL's `LNZ` resource of that name (the
    resource loader's lookup ignores case)."""
    stem = lnz[:-4] if lnz.lower().endswith('.lnz') else lnz
    return stem.upper() + '.lnz'


def host_female_pct(key, flag):
    """The breed DLL's InitBreedSprite (vslot 0x440, faithful/breedinit.js initBreedSprite): InitPetSprite
    with female % = flag ? 100 : 0 (`neg al; sbb eax, eax; and eax, 0x64`).  The ten host breeds
    override it; the exe's PetSprite::InitBreedSprite 0x0054C300 is an empty `ret 0x10`."""
    import petinit
    e = petinit.breed_table()[key]['initBreedSprite']
    if e is None:
        raise NotImplementedError('%s: no InitBreedSprite (the exe\'s is empty)' % key)
    f = e['female']
    return (f[2] if flag else f[3]) if isinstance(f, list) else f


def host_own_scp(key):
    """False: the script file InitBreedSprite names is not there, so the host has only the species' scripts (LoadScripts
    0x004584C0 goes on without the child).  The Siamese's asks for "\\PtzFiles\\cat\\si\\sb.scp" (0x100011A9; its
    InitPet 0x1000112A has si.scp); the other nine name their own.  [ORIG-BUG OB-493]"""
    import petinit
    e = petinit.breed_table()[key]
    return e['initBreedSprite']['scp'][1].lower() == e['initPet']['scp'][1].lower()


def host_new_pet(key, flag):
    """tools/petinit.py's NewPet of a host (dressed by its LNZ, as every new pet)."""
    import petinit
    np = petinit.NewPet(key, host_female_pct(key, flag), host=True, lnz_seed=0, fur='lnz', raw=False)
    np.own_scp = host_own_scp(key)
    return np


def make_host_pet(run, scene, lnz, breed_lnz, flag):
    """XDownload::DLLNew of the breed's LoadInfo + InitBreedSprite (tools/petsprite.py's pet with a
    Brain, its LNZ the area DLL's, its scripts / sounds / tables the breed's), initialised as a new
    pet by tools/petinit.py (InitPetSprite 0x0054CF90 / InitNewPetSprite 0x0051B7B0, every draw):
    +0x3E14 = 0 (the LNZ seed is drawn), +0x3E18 = 1 (AmIHostChar), the genome's looks from the
    area LNZ (no raw_ file there).  The sprite is made outside any host; MoveAlpoToHere puts it
    in the area."""
    from petsprite import PetSprite
    n = getattr(run, 'host_count', 0)
    run.host_count = n + 1
    path = os.path.join(HERE, '..', 'res', 'Area', scene, 'LNZ', lnz_resource(lnz))
    key = '/'.join(breed_lnz.split('/')[:2])
    np = host_new_pet(key, flag)
    # XGUID_Create(li + 0x320) 0x00529D50: UuidCreate, no draw (PORT: a hash)
    import petinit
    ob = getattr(run, 'session', None)
    np.li = {'guid': petinit.ident_hash('host:%s:%d:%d' % (scene, petinit.time_now(run), n))}
    if ob is not None:
        info = next(d for d in ob.downloads.petz if d['module'] == key)
        np.cls = info['id']
    pet = PetSprite(run, os.path.normpath(path), [], (0, 0), ident='host:%d' % n, brain=True,
                    breed=os.path.normpath(os.path.join(HERE, '..', 'res', breed_lnz)), host=True,
                    newpet=np, start=False)
    run.beh[pet.s['id']] = pet
    run.props[pet.s['id']] = pet.s
    b = pet.brain
    np.finish(b)
    if hasattr(pet, 'vm'):
        pet.vm.sprite = pet                                # the door's first PopScript has a rect
    b.start()                                              # InitPetSprite's tail, with its PetzInfo there: the door reads +0x1C
    b.host = None
    if ob is not None:
        b.f39AC = info['flags']                            # the LoadInfo's (+0x314)
        b.no_save = True                                   # (0x200, set by the caller: ~PetSprite 0x0054C91D)
        pet.s.setdefault('dlinks', []).append(lambda: ob.pet_freed(b))
    return b


def get_haul_to_point(b):
    """PetSprite::GetHaulToPoint 0x0051D380 (vslot 0x944): x = (rand()>>2) % (R - L - 100) + L + 50,
    then y = (rand()>>2) % (B - T - 100) + T + 50 (the playpen g_ShlGlobals+0x2AC)."""
    L, T, R, B = b.pet.run.playpen
    x = c_rem(b.rng.rand() >> 2, R - L - 100) + L + 50
    y = c_rem(b.rng.rand() >> 2, B - T - 100) + T + 50
    return x, y


def switch_to_new_environment(b):
    """PetSprite::SwitchToNewEnvironment 0x0051B700 (vslot 0x918, VERIFIED): with +0x3E10 set,
    EnterBackyard (vslot 0x3A8); else ResetPet (vslot 0x914, tools/petcase.py), +0x4908 = GetHaulToPoint, SetDrawPoint (vslot 0x38)(L - 500,
    rand2(GetHorizonAt(L, T) (area vslot 0x6C), B)), +0x492C = 0xE (RunUpdate returns early for 14
    ticks)."""
    from toybeh._foley import horizon_at
    if b.f3E10:
        b.enter_backyard()
        return
    b.reset_pet()
    b.f4908 = get_haul_to_point(b)
    L, T, R, B = b.pet.run.playpen
    y = GM.rand2(b, horizon_at(b.pet.run, L, T), B)
    b.set_draw_point(L - 500, y)
    b.f492C = 0xE


def dismiss_on_delete(run, b, field='h918'):
    """The area's XTSmartPtr to its host (+0x90C, object at +0x918): emptied when the pet is freed
    (XDLink, Oberon::FixShouldIBeDeleted 0x0054A690 at the end of the tick)."""
    def gone():
        if run.vars.get(field) is b:
            run.vars[field] = None
    b.pet.s.setdefault('dlinks', []).append(gone)


def dismiss_host(run, came='h924', save=False):
    """The area DLLs' DismissHost (vslot 0x138; Arabia 0x10001FC0, Circus 0x100043C0, South Seas
    0x10002810, Wild West 0x100044F0, Snow Scene 0x10004390), from their RealExitArea before
    DownloadArea's: with a host (+0x918), its DetachSprites(5, 0x29A) (vslot 0x3A4; `save`, the Snow
    Scene: SetHostCharacterInfo, area vslot 0xBC, instead), SetShouldIBeDeleted(1) (vslot 0x6C), the
    pointer emptied and `came` ("a host has appeared") = 0, so the next visit's first try is not the
    20 % one.  PostMessage(0x85D) to the photo dialog (shell.post_photo)."""
    b = run.vars.get('h918')
    if b is None:
        return
    if save:
        b.area_set_host_character_info()
    else:
        b.detach_sprites(5, 0x29A)
    b.set_should_i_be_deleted()
    post_photo(run)
    run.vars['h918'] = None
    run.vars[came] = False


def add_host_goal(b, sp1=EMPTY, sp2=EMPTY):
    """The SpawnHost tail the areas share: the host's GoalManager DeleteAllGoalsBeyondIndex(-1, 0)
    (vslot 0x34), then AddGoal (vslot 0x10) GoalToken(HostPassThrough 0x2B, 0x63, sp1, sp2, -1, -1,
    -1) (GoalToken::GoalToken 0x004B7AF0); sp1 the gift or g_EmptySprite, sp2 g_CursorSprite
    (Arabia) or g_EmptySprite (Snow Scene)."""
    b.gm.delete_all_goals_beyond_index(-1, False)
    b.gm.add_goal(GoalToken(GOAL_HOST_PASS_THROUGH, 0x63, sp1, sp2, -1, -1, -1))


def give_gift(run, b, name):
    """SpawnHost's gift (Arabia 0x10001C36..0x10001CB3): DLLNew(2, toy) + dynamic_cast ToySprite,
    InitToy(1, NULL) (vslot 0x2DC), Oberon::MoveAlpoToHere(-1), the host's AttachSprite(toy,
    MapFromUBall(3), 0, -1, 0, 1, 0) (vslots 0xE8 / 0x398: the toy goes into the host's Host and
    rides at its mouth, tools/hold.py), the toy's SetUsed(host) (vslot 0x278).  -> the toy sprite."""
    import hold
    t = run.make_toy(name)
    hold.move_alpo_to_here(run, t, -1)
    b.attach_sprite(t, b.map_from_uball(3), 0, -1, None, 1, 0)
    hold.set_used(run, t, b.pet.s)
    return t


# --------------------------------------------------------------------------------------------
# the brain side

class HostMixin:
    """PetSprite members for a host; OVERRIDES replace petbrain's PORT stand-ins (their values for
    a pet that is not a host are unchanged: +0x3E18 is 0)."""

    def am_i_host_char(self):
        """PetSprite::AmIHostChar 0x0054C410 (vslot 0x92C): the byte +0x3E18 (CreateHostCharacter
        sets it before InitBreedSprite; until the Brain has the field, the PetSprite's host flag)."""
        v = getattr(self, 'f3E18', None)
        if v is None:
            v = getattr(self.pet, 'host_char', 0)
        return bool(v)

    def get_any_off_edge_point(self, sp):
        """PetSprite::GetAnyOffEdgePoint(CharacterSprite &sp, XTPoint &) 0x0051E640 (vslot 0x980):
        y = sp's GetSpriteLocation1 (vslot 0x31C) y; then this pet's percentChance(50) (vslot 0x2BC)
        -> x = L - 2 * sp+0x3E08, else R + 2 * sp+0x3E08 (the playpen)."""
        o = self if sp is None or sp is self.sprite else sp['pet'].brain
        y = o.get_sprite_location1(o.sprite)[1]
        L, T, R, B = self.pet.run.playpen
        if GM.percent_chance(self, 0x32):
            return (L - 2 * o.f3E08, y)
        return (R + 2 * o.f3E08, y)

    def target_sprite_vslot38(self, x, y):
        """+0x4AF0 (the pet's target point sprite) vslot 0x38 SetDrawPoint(x, y)."""
        self.f4AF0.place(x, y)

    def area_set_host_character_info(self):
        """g_CurrentArea vslot 0xBC SetHostCharacterInfo(pet): DownloadArea's 0x00528B90 is empty;
        the travel DLLs (Arabia 0x10001F30, Circus 0x10004330, Snow Scene 0x10004300, South Seas
        0x10002780, Wild West 0x10004460) SetInstData(the dog's or the cat's info key by GetIsDogz,
        &p, 4, REG_BINARY) with p the host's PetzInfo *pointer* (+0x4B74), not what it points to; and
        nothing reads the key (CreateHostCharacter ignores its argument).  [ORIG-BUG OB-281]
        PORT: the four bytes are an address: 0."""
        key = getattr(self, 'host_info_key', None)
        self.ev('area.setHostCharacterInfo', key)
        ob = getattr(self.pet.run, 'session', None)
        if ob is not None and key is not None:
            ob.reg.set(key, 0)


OVERRIDES = ('am_i_host_char', 'get_any_off_edge_point', 'target_sprite_vslot38',
             'area_set_host_character_info')


def goal_host_pass_through_execute(b, g):
    """GoalHostPassThrough::Execute 0x004DE4D0 (sp1 the gift or g_EmptySprite, sp2 the cursor; step
    +0x3C): +0x139 = 1.  Status 0: step 0 -> plan 0x21 GoToOpenArea; 1 -> plan 0x17 DropZone, plan
    sp1 = sp1, a28 = 1; 2 -> plan 0x36 Metascript, plan sp1 = sp2, a28 = 0x18E, a2c = 1, a30 = 0;
    3 -> +0x4B80 = GetAnyOffEdgePoint(this) (vslot 0x980), +0x4AF0 vslot 0x38 to it, plan sp1 =
    +0x4AF0, +0x4B9A = 1, plan 0x23 GoToSprite, a28 = +0x3E08.  Status 3: step >= 3 -> 5; step 0
    and (rand()>>2) % 100 < 50 (0x004DE530) -> step 3, else step + 1; status 0 and UpdateGoals
    (vslot 0x14).  Status 4 -> 5."""
    g.f139 = 1
    if g.status == 0:
        s = g.f3C
        if s == 0:
            g.pt.plan = PLAN_GO_TO_OPEN_AREA
        elif s == 1:
            g.pt.plan = PLAN_DROP_ZONE
            g.pt.sp1 = g.p1
            g.pt.a28 = 1
        elif s == 2:
            g.pt.plan = PLAN_METASCRIPT
            g.pt.sp1 = g.p2
            g.pt.a28 = 0x18E
            g.pt.a2c = 1
            g.pt.a30 = 0
        elif s == 3:
            b.f4B80 = b.get_any_off_edge_point(b.sprite)
            b.target_sprite_vslot38(b.f4B80[0], b.f4B80[1])
            g.pt.sp1 = b.f4AF0
            b.f4B9A = 1
            g.pt.plan = PLAN_GO_TO_SPRITE
            g.pt.a28 = b.f3E08
        return
    if g.status == 3:
        if g.f3C >= 3:
            g.status = 5
            return
        if g.f3C == 0 and crand(b.rng, 100) < 0x32:
            g.f3C = 3
        else:
            g.f3C += 1
        g.status = 0
        b.gm.update_goals()
        return
    if g.status == 4:
        g.status = 5


def plan_go_to_open_area(b, pt):
    """PlanGoToOpenArea::Execute 0x004F91D0 (plan 0x21).  Status 0 -> 1.  Step 0:
    ResetLocomoteVariables0 (vslot 0x72C), +0x3D76 = 1, y = rand2(cy - 100, cy + 100) then x =
    rand2(cx - 100, cx + 100) (cx / cy the playpen's centre, C division by 2), LocomoteToPoint2(x, y)
    (vslot 0x6A0).  Step 4: reward + PlanSuccess.  Then the tail."""
    before = pt.plan
    if pt.status == 0:
        pt.status = 1
    s = pt.step
    if s == 0:
        b.reset_locomote_variables0()
        b.f3D76 = 1
        L, T, R, B = b.pet.run.playpen
        cy = c_div(B - T, 2) + T
        y = GM.rand2(b, cy - 0x64, cy + 0x64)
        cx = c_div(R - L, 2) + L
        x = GM.rand2(b, cx - 0x64, cx + 0x64)
        b.locomote_to_point2(x, y)
    elif s == 4:
        _reward_and_succeed(b)
        return
    _plan_tail(b, pt, before)


def plan_drop_zone(b, pt):
    """PlanDropZone::Execute 0x004F6370 (plan 0x17; steps by the table 0x004F6504).  Status 0 -> 1,
    and a28 == 1 -> SetupGoToStep(4) (vslot 0x68), return.  Step 0: goto +0x4C = 8,
    ResetLocomoteVariables0, +0x3D60 = +0x3E08 / 3, +0x3D75 = 0, LocomoteToPoint2(+0x4B80).
    Step 1: GetSpriteHoldingSprite1(sp1) (vslot 0x340) is not this pet -> PlanFailure; step ticks
    / 14 (+0x40) >= 10 -> SetupGoToStep(4), return.  Step 4: goto = 8; AmIAttachedToSprite1(sp1)
    (vslot 0x370) -> DropSprite2(0x4E, 0) (vslot 0x664), else PlanFailure (always without a gift:
    then HostPassThrough ends, status 4 -> 5, and the host stays).  Step 8: reward + PlanSuccess.
    Then the tail."""
    before = pt.plan
    if pt.status == 0:
        pt.status = 1
        if pt.a28 == 1:
            b.gm.setup_go_to_step(pt, 4)
            return
    s = pt.step
    if s == 0:
        pt.goto = 8
        b.reset_locomote_variables0()
        b.f3D60 = c_div(b.f3E08, 3)
        b.f3D75 = 0
        b.locomote_to_point2(b.f4B80[0], b.f4B80[1])
    elif s == 1:
        if b.get_sprite_holding_sprite1(pt.sp1) is not b.sprite:
            b.gm.plan_failure()
            return
        if pt.step_ticks14 >= 10:
            b.gm.setup_go_to_step(pt, 4)
            return
    elif s == 4:
        pt.goto = 8
        # sp1 g_EmptySprite (no gift; the port merges it with NULL): never the control sprite
        # (+0x32FC, NULL when nothing is held), so the plan fails
        if pt.sp1 is EMPTY or not b.am_i_attached_to_sprite1(pt.sp1):
            b.gm.plan_failure()
            return
        b.drop_sprite2(0x4E, None)
    elif s == 8:
        _reward_and_succeed(b)
        return
    _plan_tail(b, pt, before)


PLANS = {PLAN_GO_TO_OPEN_AREA: plan_go_to_open_area, PLAN_DROP_ZONE: plan_drop_zone}
GOAL_EXECUTES = {GOAL_HOST_PASS_THROUGH: goal_host_pass_through_execute}


def merge_into(PB):
    """HostMixin's OVERRIDES replace Brain's stand-ins, the rest fills what Brain lacks; the plans
    and the goal join the registries (Brain.start builds the GoalManager's registry from them)."""
    for k, v in vars(HostMixin).items():
        if not k.startswith('__') and (k in OVERRIDES or not hasattr(PB.Brain, k)):
            setattr(PB.Brain, k, v)
    PB.PLANS.update(PLANS)
    PB.GOAL_EXECUTES.update(GOAL_EXECUTES)


import petbrain as _PB  # noqa: E402
merge_into(_PB)
