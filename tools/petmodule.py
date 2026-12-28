#!/usr/bin/env python3
"""Pets in and out of the session: the adopted pets' arrays, the case's pet menu, runaways,
saving and loading (docs/reverse-engineering/shell.md §6), mirrored by faithful/petmodule.js.

Model:
- `ob.adopted` = PetzInfo::s_AdoptedPetLoadInfo 0x00643CC8 / s_AdoptedPetPetzInfo 0x00643CD8
  (count 0x00643CCC): entries {'id', 'species', 'module', 'lnz', 'name', 'display', 'f314',
  'loadinfo' (tools/petfile.py LoadInfo dict), 'petzinfo' (its PetzInfo dict), 'brain' (the live
  pet while its sprite exists: the PetzInfo the pet runs on, PetzInfo+0x9B0 its biorhythms)}.
- `ob.store` = the "\\Adopted Petz\\" folder: {file name: .pet bytes} (tools/petfile.py; the web
  build keeps it in IndexedDB).  "\\RunAway Petz\\" / "\\Returned Petz\\": `ob.store_runaway`,
  `ob.store_returned`.
- The case's PickPetz 0x0055E650 menu -> Oberon::HandleWindozMessage 0x0054AAB0 ->
  ThisPetIsStillHere 0x00485D40 (a generator: the Runaway Petz DIALOG 180) -> Sprite_Case::
  LoadPetz (tools/petcase.py load_petz, the pet made by the session's new_pet with the saved
  PetzInfo: tools/petinit.py NewPet(loaded=)).
- A pet sprite freed (Oberon::FixShouldIBeDeleted) runs ~PetSprite's save tail (0x0054C88C ..
  0x0054C9DF): `pet_destroyed`.
- Quit (PetzApp::Cleanup): CShlGlobals::SaveGlobals -> SavePetsLeftOut 0x00454CC0, then
  SaveAdoptedPets 0x00555AA0, DontSavePetsInPetSpriteDestructor 0x00475820: `quit`.
- Start-up (CShlGlobals::LoadGlobals): LoadAdoptedPets 0x00554DD0 (`load_adopted_pets`).

time(NULL) is the session clock `ob.time_now()` = the start-up time `now` (PORT: the caller's
wall clock in seconds; fixtures fix it) + tick * 30 // 1000.  rand(): none of these draws
(GetIsRunaway, the menus, the saves and loads); the pets they make draw as tools/petinit.py says.
"""
import os
import struct
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.append(HERE)
import petfile as PF  # noqa: E402
from headshot import create_head_shot  # noqa: E402

PET_DIR = 'Adopted Petz'
SECONDS_PER_DAY = 86400.0                    # c_SecondsToDays 0x0059BED8 = 1 / 86400
BIO_NEGLECT = 7                              # PetzInfo+0x9B0 + 7 * 0x2C (+0x134)
BIO_AGE = 8                                  # + 0x160
CASE_MENU_STR = 0x1B5F                       # GetPetzString: the item format
CASE_MENU_STR2 = 0x1B59


def get_juvenile_age(b=None):
    """PetzInfo::GetJuvenileAge 0x00556BD0: 12."""
    return 12


def cstr(b):
    return bytes(b).split(b'\0', 1)[0].decode('latin1')


def _clamp(v):
    return 0 if v < 0 else (100 if v > 100 else v)


# ------------------------------------------------------------------------------ the arrays
def adopted_index(ob, sid):
    """PetSprite::GetMyAdoptedPetIndex / the loops over s_AdoptedPetLoadInfo: the entry with that
    session id, or -1."""
    for k, e in enumerate(ob.adopted):
        if e['id'] == sid:
            return k
    return -1


def live(e):
    """The entry's live pet (its sprite not freed), else None."""
    b = e.get('brain')
    return b if b is not None and not getattr(b, 'freed', False) else None


def bio(e, k):
    """XBrain k of the entry's PetzInfo (vslot 0xC GetVal): the live pet's, else the saved one."""
    b = live(e)
    if b is not None:
        return b.bio[k].val
    return e['petzinfo']['pod']['biorhythms'][k]


def set_bio(e, k, v):
    """XBrain vslot 0x10 SetVal (clamped 0..100)."""
    b = live(e)
    if b is not None:
        b.bio[k].set_val(v)
    else:
        e['petzinfo']['pod']['biorhythms'][k] = _clamp(v)


def pod(e):
    return e['petzinfo']['pod']


def is_dependent(e):
    """PetzInfo::GetIsDependent 0x00556D40: +0x5BBA2."""
    b = live(e)
    return bool(b.petzinfo.f5BBA2 if b is not None else e['petzinfo']['dependent'])


def has_baby(e):
    """PetzInfo+0x5BC00 (the carried baby's PetzInfo): the live pet's link (tools/born.py), else
    the stream's 'r' block."""
    b = live(e)
    if b is not None:
        return getattr(b.petzinfo, 'f5BC00', None) is not None
    return e['petzinfo'].get('dependent_pet') is not None


def dependent_entry(ob, d):
    """The adopted entry of a carried baby's PetzInfo dict `d`: the dependent entry whose
    LoadInfo+0x320 is its ancestry's GUID (as InitPetSprite's UuidEqual scan), else None."""
    guid = d['ancestry']['guid']
    for e in ob.adopted:
        p = e.get('petzinfo')
        if p is not None and p.get('dependent') and e['loadinfo'].get('guid') == guid:
            return e
    return None


def dependent_load_entry(ob, e, baby_thumb=None):
    """LoadAdoptedPets' step for a pet with a baby (+0x5BC00, 0x00555170 ..): a copy of its
    LoadInfo with +0x320 = the baby's ancestry GUID (+0x1C), +0 = -1, +2 = the ancestry name (+8),
    +0x102 = its breed (+0xC), +0x202 = the breed's DLL path (0x00537470), the display name
    (ConstructDNameFromBName); the baby's +0x5BBA2 = 1; FixUpGuids; both appended.
    PORT: the breed by name among s_DownloadedPetz (the mother's when missing)."""
    import adoption as AD
    d = e['petzinfo']['dependent_pet']
    anc = d['ancestry']
    name, breed = cstr(anc['name']), cstr(anc['breed'])
    dl = next((x for x in ob.downloads.petz if x['breed'] == breed), None) \
        or next((x for x in ob.downloads.petz if x['module'] == e['module']), None)
    li = dict(e['loadinfo'])
    li['guid'] = anc['guid']
    li['session_id'] = -1
    li['name'] = AD.pad(name, 256)
    li['breed'] = AD.pad(breed, 256)
    if dl is None:
        dl = breed_missing(li)
    else:
        li['path'] = AD.make_loadinfo(dl, 0)['path']
    d['dependent'] = 1
    return {'id': -1, 'species': dl['dog'], 'module': dl['module'], 'lnz': entry_lnz(dl),
            'name': name, 'display': dl['display'], 'f314': li['flags'], 'loadinfo': li,
            'petzinfo': d, 'brain': None, 'thumb': baby_thumb}


def get_breed_text(ob, e):
    """PetzInfo::GetBreedText 0x00556AF0 (index): the display name LoadInfo+0x330 when the pet is
    purebred (AncestryInfo+0x30), else STRING 7173 "Mixed Breed"."""
    import breeding
    from dlgres import petz_string
    b = live(e)
    if b is None and e.get('petzinfo') is None:          # a fixture's LNZ-only entry (tools/oberon.py)
        b = next((q for q in ob.all_pets() if q.pet_id == e['id'] and not getattr(q, 'freed', False)), None)
    if b is None and e.get('petzinfo') is None:
        return e['display']
    anc = breeding._ancestry_of(b) if b is not None else e['petzinfo']['ancestry']
    return e['display'] if anc['flags'] & 1 else petz_string(7173)


def get_is_runaway(e):
    """PetzInfo::GetIsRunaway 0x00556D50 (VERIFIED): biorhythm 7 >= +0x28 (the rand2(80, 100)
    threshold) -> true when +0x5BBA2 == 0 and no baby (+0x5BC00), else biorhythm 7 = 0 (vslot
    0x10, a side effect) and false; below the threshold false."""
    b = live(e)
    limit = b.petzinfo.f28 if b is not None else pod(e)['runaway_limit']
    if limit <= bio(e, BIO_NEGLECT):
        if not is_dependent(e) and not has_baby(e):
            return True
        set_bio(e, BIO_NEGLECT, 0)
    return False


def with_young(e):
    """PetzInfo+0x5BB8C (expecting) or +0x5BC00 (a baby carried): the screen saver leaves such a pet at home."""
    b = live(e)
    p = b.petzinfo.f5BB8C if b is not None else e['petzinfo'].get('pregnancy')
    return bool(p) or has_baby(e)


def set_num_adopted_petz(ob):
    """CSSvGlobals::SetNumAdoptedPetz 0x004550E0: the adopted pets the screen saver can show: less 2 for each baby
    (itself and its mother), less 1 for each pet expecting, never below 0; "SSV Num Adopted"."""
    n = len(ob.adopted)
    for e in ob.adopted:
        if e.get('petzinfo') is None:                # a fixture's LNZ-only entry (tools/oberon.py)
            continue
        b = live(e)
        n -= 2 if is_dependent(e) else 0
        n -= 1 if (b.petzinfo.f5BB8C if b is not None else e['petzinfo'].get('pregnancy')) else 0
    ob.ssv.f14 = max(n, 0)
    ob.reg.set('SSV Num Adopted', ob.ssv.f14)
    return ob.ssv.f14


def refresh_entries(ob):
    """The fields tools/petcase.py's CheckForPetToComeOut reads off an entry, from its PetzInfo
    (GetPetsNotOut 0x0056E830 calls GetIsRunaway at 0x0056E8E3; GetMostNeglectedPet 0x0056EA00:
    trunc(difftime(time(NULL), +0x44) / 86400), biorhythm 7, +0x1C)."""
    now = ob.time_now()
    for e in ob.adopted:
        if e.get('petzinfo') is None:
            continue
        b = live(e)
        t44 = b.petzinfo.f44 if b is not None else pod(e)['time_44']
        e['days_since_out'] = int((now - t44) / SECONDS_PER_DAY)
        e['bio7'] = bio(e, BIO_NEGLECT)
        e['f1C'] = b.petzinfo.f1C if b is not None else pod(e)['neglect_limit']
        e['runaway'] = get_is_runaway(e)
        e['dependent'] = is_dependent(e)
        e['with_young'] = with_young(e)


def adopted_entry(ob, b):
    """An adopted pet's entry from its live pet (RunAdoptCertificate's appends)."""
    li = b.loadinfo
    e = {'id': b.pet_id, 'species': li['load_type'], 'module': b.module, 'lnz': b.lnz,
         'name': cstr(li['name']), 'display': b.display, 'f314': li['flags'], 'loadinfo': li,
         'petzinfo': None, 'brain': b, 'thumb': getattr(b.pet, 'head_shot', None)}
    e['petzinfo'] = petzinfo_of(ob, b)
    b.entry = e
    return e


# ------------------------------------------------------------------------------ saving
def petzinfo_of(ob, b):
    """The live pet's PetzInfo as tools/petfile.py writes it (tools/petinit.py to_petzinfo) with
    what the adoption set: AncestryInfo name / adopter / +0x18 time, TextInfo (PORT: the adopter's
    name as its text: TextInfo's layout is TBD)."""
    import breeding
    import petinit
    p = petinit.to_petzinfo(b)
    p['ancestry'] = dict(breeding._ancestry_of(b))
    if getattr(b, 'adopt_text', None) is not None:
        p['text'] = b.adopt_text.encode('latin1')
    return p


def save_petz_info(ob, b):
    """PetSprite::SavePetzInfo 0x0051C7D0 (vslot 0x90C)(0): for ids 3000..3999 and not 0x200:
    PetzInfo+0x48 = time(NULL), the 9 biorhythms (GetPetBiorhythm2, vslot 0x718),
    XBallz::SaveChangedColors 0x0042CE70 into +0x9C0 (tools/paint.py; the live PetzInfo's is
    pd.saved_colors, which UpdateLinezFileStuff loads back), attached to s_AdoptedPetPetzInfo[index]."""
    sid = b.pet_id
    if sid is None or not 3000 <= sid <= 3999 or getattr(b, 'no_save', False):
        return
    k = adopted_index(ob, sid)
    if k < 0:
        return
    b.petzinfo.f48 = ob.time_now()
    p = petzinfo_of(ob, b)
    pd = getattr(getattr(b, 'pet', None), 'drawer', None)
    if pd is not None:
        import paint
        p['pod'] = dict(p['pod'], colors=paint.save_changed_colors(pd))
    ob.adopted[k]['petzinfo'] = p


def save_a_pet(ob, name, e):
    """PetzInfo::SaveAPet 0x00554520: the LoadInfo copy sealed (version 0x0ACB0002, the two
    checksums), the PetzInfo stream, the magic, the thumbnail (PORT: no headshot: none) ->
    ob.store[name]."""
    li = dict(e['loadinfo'])
    li.setdefault('guid', b'\0' * 16)
    p = e['petzinfo']
    # XDib::Write of +0x1404, and the baby's.  PORT: a pet without a picture (a file of an older
    # port, whose load the original refuses) is saved without: the original's save would fail
    thumbs = [e['thumb']] if e.get('thumb') is not None else []
    de = dependent_entry(ob, p['dependent_pet']) if p.get('dependent_pet') is not None else None
    if thumbs and de is not None and de.get('thumb') is not None:
        thumbs.append(de['thumb'])
    if p.get('dependent_pet') is not None and live(e) is None:   # +0x5BC00 is the baby's PetzInfo
        if de is not None:
            b = live(de)
            p = dict(p, dependent_pet=petzinfo_of(ob, b) if b is not None else de['petzinfo'])
    pet = PF.seal({'loadinfo': li, 'petzinfo': p, 'magic': PF.MAGIC15F, 'thumbs': thumbs,
                   'trailing': b''})
    ob.store[name] = PF.write_pet(pet)
    return True


def save_an_adopted_pet(ob, e, live_pet):
    """PetzInfo::SaveAnAdoptedPet 0x005556E0 (cdecl)(LoadInfo &, PetzInfo &, bool): the path
    "\\Adopted Petz\\%s.pet" (LoadInfo+2); with `live_pet` the pet of g_PetSpriteList (PetzMatch,
    last first) with that id gets SavePetzInfo(0) (vslot 0x90C); PetzInfo+0x9BC == 0 -> the QPC
    low dword; SaveAPet (a failure: the retry box 0x00470CB0 (0x33, ..): PORT, never fails)."""
    name = '%s.pet' % e['name']
    if live_pet:
        for b in reversed(ob.all_pets()):
            if b.pet_id == e['id'] and not getattr(b, 'deleted', False):      # (Match::ScreenAlpo 0x00545980)
                save_petz_info(ob, b)
                break
    b = live(e)
    if b is not None and getattr(b, 'petzinfo', None) is not None and e['petzinfo'] is not None:   # one PetzInfo in the original
        p = petzinfo_of(ob, b)
        p['pod'] = dict(p['pod'], colors=e['petzinfo']['pod']['colors'])     # (+0x9C0: SavePetzInfo's)
        e['petzinfo'] = p
    if e['petzinfo']['pod']['u9bc'] == 0:
        e['petzinfo']['pod']['u9bc'] = ob.qpc()
        b = live(e)
        if b is not None:
            b.petzinfo.f9BC = e['petzinfo']['pod']['u9bc']
    return save_a_pet(ob, name, e)


def sync_saver_pet(ob, b):
    """The screen saver's copy of a pet (tools/oberon.py make_saver_pet) has its PetzInfo in common with the
    entry: what became of it goes back, the biorhythms too (the XBrains are the PetzInfo's own, +0x9B0), but for what
    only SavePetzInfo writes (never called for it, +0x39AC & 0x200): the time saved, the painted colours."""
    e = b.ssv_entry
    p = petzinfo_of(ob, b)
    old = pod(e)
    p['pod'] = dict(p['pod'], time_saved=old['time_saved'], colors=old['colors'])
    p['ancestry'] = e['petzinfo']['ancestry']
    e['petzinfo'] = p


def pet_destroyed(ob, b):
    """~PetSprite's save tail (0x0054C88C .. 0x0054C9DF), when Oberon::FixShouldIBeDeleted frees
    the sprite: a dependent's mother (+0x4906) is deleted first (sceneanim free_sprite); with g_ShlGlobals+0x2C and
    +0x30: not dependent -> CreateHeadShot(0xF3) (tools/headshot.py), SavePetzInfo(0), not dependent
    -> SavePetToDisk 0x0051C720 (vslot 0x910: +0x30, +0x2C and not 0x200 ->
    SaveAnAdoptedPet(GetMyAdoptedPetIndex(1), .., true)).  With +0x39AC & 0x200 none of it (0x0054C91D)."""
    shl = ob.shl
    if shl.f2C and shl.f30 and not getattr(b, 'no_save', False):
        dep = bool(b.petzinfo.f5BBA2) if getattr(b, 'petzinfo', None) is not None else False
        if not dep:
            ob.events.append((ob.tick, b.pet.s['id'], 'createHeadShot', (0xF3,)))
            create_head_shot(b.pet)
        save_petz_info(ob, b)
        if not dep:
            save_pet_to_disk(ob, b)
    for h in (getattr(ob.run, 'adpt', None), ob.case):   # 0x0054C9E4 / 0x0054CA26: the adoption board's and the case's
        if h is not None and any(q is h.s for q in ob.run.area):     # SetDirty(true), in the current area: the name goes
            h.s['xs_dirty'] = h.s['xs_whole'] = True
    b.freed = True


def save_pet_to_disk(ob, b):
    """PetSprite::SavePetToDisk 0x0051C720 (vslot 0x910): with g_ShlGlobals+0x30, +0x2C and not +0x39AC & 0x200:
    SaveAnAdoptedPet(GetMyAdoptedPetIndex(1), .., true) -> saved or not."""
    if not ob.shl.f2C or not ob.shl.f30 or getattr(b, 'no_save', False):
        return False
    k = adopted_index(ob, getattr(b, 'pet_id', None))
    return k >= 0 and save_an_adopted_pet(ob, ob.adopted[k], True)


def save_pets_left_out(ob):
    """CShlGlobals::SavePetsLeftOut 0x00454CC0 (only with !+0x2D, +0x30, +0x2C): the PetzMatch
    pets of g_PetSpriteList neither dependent (vslot 0x138) nor behind the pet door (vslot 0x13C:
    +0x3E10) -> their ids into +0x348 (zero-filled), "Pets in Playpen".  PORT: the first two.
    A travel host is one of them, and the next start then waits for the last of the two ids.  [ORIG-BUG OB-540]"""
    shl = ob.shl
    if shl.f2D or not shl.f30 or not shl.f2C:
        return
    ids = []
    for b in ob.all_pets():
        if getattr(b, 'freed', False) or getattr(b, 'deleted', False):
            continue
        if b.petzinfo is not None and b.petzinfo.f5BBA2:
            continue
        if b.f3E10:
            continue
        if b.pet_id is not None:
            ids.append(b.pet_id)
    shl.f348 = (ids + [0, 0])[:2]
    ob.reg.set('Pets in Playpen', list(shl.f348))


def update_pets_stuff(ob, unlisted=None):
    """PetzInfo::UpdatePetsStuff 0x005558C0 (nothing, and false, before the start-up is done or without
    g_ShlGlobals+0x30): from the last live pet to the first VeterinaryHistory::RecordBiorhythms and
    SavePetzInfo(0); then for every adopted pet +0x34 = now when it was last played with (+0x30) a day
    or more ago, +0x3C = now when it last ate (+0x38) a day or more ago.  unlisted: a pet being made
    that is not in g_PetSpriteList yet."""
    if not ob.shl.f30 or not ob.shl.f2C:
        return False
    import petinit
    for b in reversed(ob.all_pets()):
        if b is not unlisted and not getattr(b, 'freed', False) and not getattr(b, 'deleted', False) and getattr(b, 'petzinfo', None) is not None:
            petinit.record_biorhythms(b, ob.time_now(), ob.localtime)
            save_petz_info(ob, b)
    now = ob.time_now()
    for e in ob.adopted:
        if e.get('petzinfo') is None:
            continue
        p, b = pod(e), live(e)
        for last, seen, a in (('time_30', 'time_34', 'f34'), ('time_38', 'time_3c', 'f3C')):
            if int((now - p[last]) / SECONDS_PER_DAY) > 0:
                p[seen] = now
                if b is not None:
                    setattr(b.petzinfo, a, now)
    return True


def save_adopted_pets(ob):
    """PetzInfo::SaveAdoptedPets 0x00555AA0: when UpdatePetsStuff 0x005558C0 says so,
    CreateDirectory "\\Adopted Petz\\", SaveAnAdoptedPet(.., false) for each with +0x5BBA2 == 0,
    the arrays shrunk."""
    if not update_pets_stuff(ob):
        return
    for b in ob.all_pets():
        if getattr(b, 'ssv_entry', None) is not None and b.ssv_entry.get('petzinfo') is not None:
            sync_saver_pet(ob, b)
    for e in ob.adopted:
        if not e['petzinfo']['dependent']:
            save_an_adopted_pet(ob, e, False)


def quit(ob):
    """PetzApp::Cleanup's part for the pets, before KillOberon (tools/oberon.py quit): SaveAdoptedPets,
    then DontSavePetsInPetSpriteDestructor 0x00475820 (+0x39AC |= 0x200 on every pet), so what the last
    ExitArea does to a pet does not reach its file."""
    save_adopted_pets(ob)
    for b in ob.all_pets():
        b.no_save = True
    ob.ssv.save_globals(ob.reg)                      # CSSvGlobals::SaveGlobals 0x004550A0


# ------------------------------------------------------------------------------ loading
def breed_missing(li):
    """What stands for the s_DownloadedPetz entry of a breed that is not installed: LoadAPet 0x00553D90 looks
    for the breed only in a Petz II file, so the pet is adopted all the same; its display name is the
    breed's name (0x00537470 finds no entry), and to bring it out is refused (tools/petcase.py _load_entry:
    'module' '')."""
    breed = cstr(li['breed'])
    return {'dog': li['load_type'], 'module': '', 'breed': breed, 'display': breed}


def breed_of(ob, li):
    """The s_DownloadedPetz entry whose DLL the LoadInfo names (+0x202, "\\Resource\\Catz\\Calico.cat"), or None.
    (+0x30C is no key: LoadInfo::LoadInfo's -1 is all that a breed or a pet of the original has there.)"""
    p = os.path.splitext(cstr(li['path']))[0].replace('\\', '/').replace(' ', '_').lower()
    return next((d for d in ob.downloads.petz if p.endswith('/' + d['module'].lower())), None)


def entry_lnz(dl):
    import adoption as AD
    return AD.breed_lnz(dl['module']) if dl['module'] else None


def entry_from_pet(ob, fname, data):
    """LoadAnAdoptedPet 0x005548C0 -> LoadAPet 0x00553D90 (tools/petfile.py read_pet) and the
    entry: the name = the file name without its extension (AncestryInfo::SetName); the breed by
    the LoadInfo's DLL path (+0x202, what DLLNew opens) among s_DownloadedPetz (PORT: the display text +0x330 and the
    breed folder come from there)."""
    pet = PF.read_pet(data)
    li = pet['loadinfo']
    p = pet['petzinfo']
    name = fname[:-4] if fname.lower().endswith('.pet') else fname
    dl = breed_of(ob, li) or breed_missing(li)
    import adoption as AD
    li['name'] = AD.strcpy(li['name'], name)     # a saved name keeps what is behind its NUL (recording r1_second_in3)
    anc = dict(p['ancestry'])
    anc['name'] = name.encode('latin1')
    p['ancestry'] = anc
    repair_ancestry(name, li, anc)
    synch_time(p, ob.time_now())
    return {'id': li['session_id'], 'species': dl['dog'], 'module': dl['module'],
            'lnz': entry_lnz(dl), 'name': name, 'display': dl['display'],
            'f314': li['flags'], 'loadinfo': li, 'petzinfo': p, 'brain': None,
            'thumb': pet['thumbs'][0] if pet['thumbs'] else None, 'thumbs': pet['thumbs']}


def load_pet_file(ob, fname, header=False):
    """LoadAPet 0x00553D90 as LoadAnAdoptedPet 0x005548C0 calls it, of an "\\Adopted Petz\\" file -> (the entry, or with `header`
    the LoadInfo, once its checksum is right; what is wrong: None, 'other' (a pet of the product not installed), 'missing' (a
    Petz II file, its breed not installed), 'bad').  A breed not installed is no fault of a Petz 3 or 4 file (breed_missing).
    [ORIG-BUG OB-590] the type (+0x310) is looked at (0x00553F36) even when the header could not be read, and the LoadInfo is one for all
    files of a LoadAdoptedPets (0x00554E0E) or UpdateAdoptedPets (0x0048C1C2), -1 at first (the callers set `ob.li_type`): a file
    that ends before its type has that of the file before it, and with only the other product installed nothing is said of it."""
    import oldpets as OP
    data = ob.store[fname]
    ob.li_type = bytes(data[0x310:0x314]) + ob.li_type[len(data[0x310:0x314]):]
    other = struct.unpack('<i', ob.li_type)[0] == {1: 0, 0: 1}.get(ob.shl.f278, -2)
    try:
        li = PF.read_loadinfo(data)
    except ValueError:
        return None, 'other' if other else 'bad'
    if other:
        return None, 'other'
    if PF.loadinfo_checksum(li) != li['loadinfo_checksum']:
        return None, 'bad'
    if header:
        return li, None
    if li['version'] == PF.VERSION2:
        name = fname[:-4] if fname.lower().endswith('.pet') else fname
        what, li, p, dl, thumb = OP.load_v2(ob, name, data)
        if what != 'ok':
            return None, what
        p['pod']['flag_04'] = 0                          # 0x00554B05
        return {'id': li['session_id'], 'species': dl['dog'], 'module': dl['module'], 'lnz': entry_lnz(dl), 'name': name,
                'display': dl['display'], 'f314': li['flags'], 'loadinfo': li, 'petzinfo': p, 'brain': None, 'thumb': thumb,
                'thumbs': [thumb] if thumb is not None else []}, None
    try:
        if PF.petzinfo_checksum(PF.read_pet(data)['petzinfo']) == li['petzinfo_checksum']:
            e = entry_from_pet(ob, fname, data)
            pod(e)['flag_04'] = 0
            return e, None
    except ValueError:
        pass
    return None, 'bad'


def move_bad_petz_file(ob, fname, folder):
    """MoveBadPetzFile 0x00553CA0: the file into "\\Petz Missing Breedz\\" (`store_missing`) or "\\Invalid Petz II Petz\\"
    (`store_invalid`), over one of its name."""
    d = getattr(ob, folder)
    for k in [k for k in d if k.lower() == fname.lower()]:
        del d[k]
    d[fname] = ob.store.pop(fname)


def load_fault(ob, fname, why):
    """LoadAnAdoptedPet's other half: a file whose breed is missing is moved away at once; -> the box to show
    (a generator: the shut-off box 0x44, WarnErr 9), or None."""
    import petimport as PI
    if why == 'missing':
        move_bad_petz_file(ob, fname, 'store_missing')
        return PI.warning_box(ob, 0x44, 0x1588, 0x15B2, 'f173')
    if why == 'bad':
        return ob.warn_err_message_box(9, 0x1597, 0x1598, ('\\%s\\%s' % (PET_DIR, fname),))
    return None


def synch_time(p, now):
    """LoadAPet 0x00553D90 after the checksum: with d = trunc(difftime(now, +0x48) / 86400) > 1 days since the pet was
    saved, d - 1 days are left out of its life: added to the times of its VeterinaryInfos
    (VeterinaryHistory::SynchTime 0x0056ACB0) and to the time it conceived (+0x5BB94)."""
    d = int((now - p['pod']['time_saved']) / SECONDS_PER_DAY)
    if d > 1:
        off = d * 86400 - 86400
        for r in p['vet']['records']:
            r['times'] = [t + off for t in r['times']]
        if p['pregnancy'] is not None and p['pregnancy']['conceived'] != 0:
            p['pregnancy']['conceived'] += off


def repair_ancestry(name, li, anc):
    """PORT: a file of an older port has no generation count (AncestryInfo+0x2C is 1 or more in the
    original), no purebred flag and zero GUIDs: what InitPetSprite 0x0054CF90 gives a new pet
    (tools/breeding.py new_ancestry), or the parents' generations + 1."""
    import petinit
    if anc['guid'] == b'\0' * 16:
        anc['guid'] = petinit.ident_hash('repair:%s' % name)
    if li is not None:
        if li['guid'] == b'\0' * 16:
            li['guid'] = anc['guid']
        if not anc['breed']:
            anc['breed'] = cstr(li['breed']).encode('latin1')
    ps = [q for q in (anc['parent0'], anc['parent1']) if q is not None]
    for q in ps:
        repair_ancestry(name + '/' + cstr(q['name']), None, q)
    if anc['i2c'] == 0 and not ps:
        anc['flags'] |= 1
    anc['i2c'] = max([anc['i2c'], 1] + [q['i2c'] + 1 for q in ps])


def file_time(e):
    """LoadAnAdoptedPet 0x005548C0's long (0x00554B2D .. 0x00554B64): the .pet file's _fstat, the later of
    st_mtime and st_ctime (0x7FFFFFFF when it fails); a baby has its mother's (0x00555207).  PORT: the
    store keeps no file times: when the pet was last saved (PetzInfo+0x48)."""
    return e['ftime'] if 'ftime' in e else pod(e)['time_saved']


def fix_up_guids(ob, e):
    """PetzInfo::FixUpGuids 0x00554BA0 (LoadInfo &, PetzInfo *, the pet's file time, those of
    the loaded pets), before `e` is appended: the first loaded pet with the same GUID (LoadInfo
    +0x320); QueryPerformanceCounter; the one of the two with the later file (equal: `e`) gets a new
    GUID (PORT: a hash, no draw), in its LoadInfo and its AncestryInfo +0x1C, +0x9BC = the QPC low
    dword, and its baby's (+0x5BC00) record of the mother (+0).  A dependent's is also its mother's
    +0x5BC00's: here the same dict."""
    import petinit
    g = e['loadinfo']['guid']
    o = next((x for x in ob.adopted if x.get('petzinfo') is not None
              and x['loadinfo'].get('guid') == g), None)
    if o is None:
        return
    q = ob.qpc()
    t = o if file_time(e) < file_time(o) else e
    new = petinit.ident_hash('fixup:%s:%d:%d' % (t['name'], q, len(ob.adopted)))
    t['loadinfo']['guid'] = new
    p = t['petzinfo']
    p['ancestry']['guid'] = new
    p['pod']['u9bc'] = q
    kid = p.get('dependent_pet')
    if kid is not None and kid['ancestry']['parent0'] is not None:
        kid['ancestry']['parent0']['guid'] = new


def load_adopted_pets(ob):
    """PetzInfo::LoadAdoptedPets 0x00554DD0 (the neglect part transcribed from 0x005552BA ..
    0x005554B2): each "\\Adopted Petz\\*.pet" (FindFiles order: PORT, by name without case, NTFS's) loaded;
    a faulty one has its box (PORT: held back in `ob.load_boxes`, shown over the start-up's other pages);
    an id a loaded pet has (the first of them): of the two the one with the later file (equal: this one)
    gets -1 and +0x9BC = the QPC low dword (0x00554F57 .. 0x00554FAE); FixUpGuids.  Then per entry:
      - id -1 -> GetNewSessionID(3000), resaved when not dependent nor of a Petz II file (+0x5BC04);
      - d = trunc(difftime(+0x34, +0x30) / 86400) > 0 and trunc(difftime(time(NULL), +0x34) /
        86400) > 0 and biorhythm 7 < +0x20: biorhythm 7 vslot 0x14 += +0xC when neither dependent
        nor carrying a baby; +0x30 = +0x34;
      - the same with +0x38 / +0x3C, +0x24 and += +0x10; +0x38 = +0x3C;
      - +4 = 0; with g_ShlGlobals+0x35C (a new day): the age (+0x160) += 3 (<= 12) or 6, capped at
        100, +4 = 1."""
    ob.li_type = b'\xff' * 4
    for fname in sorted(ob.store, key=str.upper):          # FindFirstFile's order on NTFS
        e, why = load_pet_file(ob, fname)
        if e is None:
            g = load_fault(ob, fname, why)
            if g is not None:
                ob.load_boxes.append(g)
            continue
        e['ftime'] = file_time(e)
        o = next((x for x in ob.adopted if x['id'] == e['id'] and x.get('petzinfo') is not None), None)
        if o is not None:
            t = o if e['ftime'] < file_time(o) else e
            t['id'] = t['loadinfo']['session_id'] = -1
            pod(t)['u9bc'] = ob.qpc()
        fix_up_guids(ob, e)
        ob.adopted.append(e)
        if e['petzinfo'].get('dependent_pet') is not None:
            t = e['thumbs']
            repair_ancestry(e['name'] + '/baby', None, e['petzinfo']['dependent_pet']['ancestry'])
            de = dependent_load_entry(ob, e, t[1] if len(t) > 1 else None)
            de['ftime'] = e['ftime']
            fix_up_guids(ob, de)
            ob.adopted.append(de)
    now = ob.time_now()
    for e in ob.adopted:
        if e.get('petzinfo') is None:                # a fixture's LNZ-only entry (tools/oberon.py)
            continue
        if e['id'] == -1:
            e['id'] = ob.new_session_id(3000)
            e['loadinfo']['session_id'] = e['id']
            if not e['petzinfo']['dependent'] and e['petzinfo'].get('v2') is None:
                save_an_adopted_pet(ob, e, False)
        pd = pod(e)
        free = not e['petzinfo']['dependent'] and not has_baby(e)
        for a, c, cap, step in (('time_30', 'time_34', 'f20', 'f0c'), ('time_38', 'time_3c', 'f24', 'f10')):
            if int((pd[c] - pd[a]) / SECONDS_PER_DAY) > 0 and int((now - pd[c]) / SECONDS_PER_DAY) > 0 \
                    and bio(e, BIO_NEGLECT) < pd.get(cap, 0):   # +0x20 is not in the file: the ctor's 0
                if free:
                    set_bio(e, BIO_NEGLECT, bio(e, BIO_NEGLECT) + pd[step])
                pd[a] = pd[c]
        pd['flag_04'] = 0
        if ob.shl.f35C:
            v = bio(e, BIO_AGE)
            v = v + 3 if v <= 12 else v + 6
            set_bio(e, BIO_AGE, min(v, 100))
            pd['flag_04'] = 1


# ------------------------------------------------------------------------------ the case's menu
def case_pick_petz(ob, case, i):
    """Sprite_Case::PickPetz 0x0055E650 (VERIFIED): +0x3D2C = i; the popup g_ShlGlobals+0x6E0 with,
    per adopted pet not dependent (GetIsDependent), InsertMenuItemA at position = the index:
    wID = the LoadInfo's session id (movsx of LoadInfo+0), text sprintf(GetPetzString(7001
    "%s the %s"), name, GetBreedText) plus GetPetzString(7007 " and child") when the PetzInfo
    carries a baby (+0x5BC00), fState MFS_GRAYED (3: the menu beeps on a click) when the pet is out
    (g_PetSpriteList: +0x3698 == the id), hbmpChecked = the headshot (PetzInfo+0x1404), hbmpUnchecked =
    PetzIcons::GetIcon (the menu's drawing: tools/petdialogs.py menu_item_ops), dwItemData = 4 + (GetIsRunaway ? 1 : 0) + (female ? 2 : 0) (GetIsRunaway
    at 0x0055E8B5: its side effect included); ClientToScreen of (right, top) of ButtA or, with
    +0x3D2C != 0, ButtB (+0x3C74 / +0x3C70) -> +0x48C / +0x490, +0x494 = 1; shell request 9."""
    import petdialogs as PD
    case.pick = i
    out_ids = [b.pet_id for b in ob.all_pets() if not getattr(b, 'freed', False)]
    items = []
    for k, e in enumerate(ob.adopted):
        if is_dependent(e):
            continue
        items.append({'id': e['id'], 'text': '%s the %s' % (e['name'], get_breed_text(ob, e))
                      + (' and child' if has_baby(e) else ''),
                      'disabled': e['id'] in out_ids, 'icon': PD.item_data(e), 'bmp': PD.get_icon(e),
                      'module': e['module']})
    b = case.buttons[1 if case.pick != 0 else 0]
    ob.push_request(9, {'items': items, 'at': [b[2], b[1]]})


def _move_out(ob, name, to, err, caption, prologue):
    """MoveFileA of "\\Adopted Petz\\%s.pet" to the folder `to`, a generator -> bool: a name taken (error 0xB7: a Windows
    folder, no case) gives "%s%d.pet" from 2 up; any other error, a file that is gone, the message `err` and false."""
    import petimport as PI
    src = PI._has(ob.store, '%s.pet' % name)
    if src is None:
        yield from ob.warn_err_message_box(err, caption, prologue, (PI.NO_FILE, name))
        return False
    dst, n = '%s.pet' % name, 2
    while PI._has(to, dst) is not None:
        dst = '%s%d.pet' % (name, n)
        n += 1
    to[dst] = ob.store.pop(src)
    return True


def this_pet_is_still_here(ob, menu_id):
    """ThisPetIsStillHere 0x00485D40 (cdecl)(short id) [D, structure checked in the disassembly],
    a generator -> bool.  The argument is the WM_COMMAND id (the pet's session id) compared
    with the LoadInfo ids: no entry with that id -> true; not GetIsRunaway -> true;
    a runaway: with g_ShlGlobals+0x4D8 clear, DIALOG 180 (RunawayDlgProc 0x00485BF0, lParam the
    index; +0x4D8 = 1, g_DlgGlobals+0x34 += 1), then "\\Adopted Petz\\%s.pet" moved to "\\RunAway
    Petz\\" (a name taken: "%s%d.pet" from 2 up; the move fails: message 0x28 at 0x00486067 and the pet stays), the entry
    removed from both arrays, SetNumAdoptedPetz, VoiceRec_RebuildPetNames 0x0046F2C0 -> false."""
    k = adopted_index(ob, menu_id)
    if k < 0:
        return True
    e = ob.adopted[k]
    if not get_is_runaway(e):
        return True
    shl = ob.shl
    if shl.f4D8 == 0:
        shl.f4D8 = 1
        ob.dlg.f34 += 1
        yield {'kind': 'dialog', 'id': 180, 'name': e['name'], 'breed': get_breed_text(ob, e)}
        shl.f4D8 -= 1
    if not (yield from _move_out(ob, e['name'], ob.store_runaway, 0x28, 0x1594, 0x1595)):
        return False
    del ob.adopted[k]
    set_num_adopted_petz(ob)
    ob.events.append((ob.tick, None, 'SetNumAdoptedPetz', (len(ob.adopted),)))
    ob.events.append((ob.tick, None, 'voiceRebuildPetNames', ()))
    return False


def return_pet(ob, k):
    """DoReturnPetDialog 0x0047D3A0 [D] (the Petz menu's Return Petz), a generator: dependents
    skipped; DIALOG 161 then 162 (proc 0x0047D250; Cancel at either -> nothing); the pet out ->
    message 0x49 (5672) and nothing; else "\\Adopted Petz\\%s.pet" moved to "\\Returned Petz\\"
    ("%s%d.pet" from 2 when taken; the move fails: message 0x11 at 0x0047D717 and the pet stays), the entry of the baby she
    carries removed (0x0047D775: the dependent whose mother has her GUID), then hers."""
    e = ob.adopted[k]
    if is_dependent(e):
        return
    for did in (161, 162):
        ob.shl.f4D8 += 1                             # 0x0047D3EF, 0x0047D45D
        ob.dlg.f34 += 1
        ok = yield {'kind': 'dialog', 'id': did, 'name': e['name'], 'breed': get_breed_text(ob, e)}
        ob.shl.f4D8 -= 1
        if not ok:
            return
    if any(b.pet_id == e['id'] and not getattr(b, 'freed', False) for b in ob.all_pets()):
        yield from ob.warn_err_message_box(0x49, 0x15B4, 0x15B5, (e['name'],))
        return
    if not (yield from _move_out(ob, e['name'], ob.store_returned, 0x11, 0x15B4, 0x15B5)):
        return
    if has_baby(e):
        j = next((i for i, x in enumerate(ob.adopted) if x.get('petzinfo') is not None and is_dependent(x)
                  and (x['petzinfo']['ancestry'].get('parent0') or {}).get('guid') == e['loadinfo'].get('guid')), None)
        if j is not None:                            # (after hers: LoadAdoptedPets and the birth append it, so k still is hers)
            del ob.adopted[j]
    del ob.adopted[k]
    set_num_adopted_petz(ob)                         # 0x0047DA69
