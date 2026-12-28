#!/usr/bin/env python3
"""Pet files in and out of the game (docs/reverse-engineering/shell.md §8.5, §8.7, docs/reverse-engineering/notes/menus.md), mirrored by
faithful/petimport.js: Petz > Copy (WM_COMMAND 25000 + index), the watch on the "\\Adopted Petz\\" folder
(DirSpyTask), the imports (20036 .. 20039) and DIALOG 167.

The user's disk.  `ob.store` is the "\\Adopted Petz\\" folder; every other file the player can reach is
`ob.disk`, {full path: bytes} (any path with "\\"; empty at start).  The outside piece (the page) fills it
and takes from it:
- UI request {'kind': 'savefile', 'title', 'filter', 'file', 'ext', 'folder'} (GetSaveFileName): the answer
  is None (Cancel) or a path; "Adopted Petz\\X.pet" (`folder` + "\\" + name) is the game's own folder,
  anything else a file of `ob.disk`.  Asking before a file is replaced is the page's (OFN_OVERWRITEPROMPT).
- UI request {'kind': 'openfile', 'title', 'filter', 'file', 'to': 'disk'} (GetOpenFileName): the page puts
  the chosen file into `ob.disk` and answers its path, or None.
- event ('fileSaved', path, size): a file was written to `ob.disk`.
- `files_changed(ob)` after the page itself put a file into `ob.store` or took one out (the player's Explorer):
  DirSpyTask's notification.
A pet file is copied as its bytes are: the .pet format (tools/petfile.py), no other one.

rand(): DIALOG 167's "Don't Know" draws one; nothing else here.
"""
import fnmatch
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.append(HERE)
import petfile as PF  # noqa: E402

COPY_BASE, COPY_END = 25000, 26000          # DoWMCommand 0x00474143: 0x61A8 <= id < 0x6590
IMPORTS = {20036: 0, 20037: 1, 20038: 2, 20039: 3}   # EImportType: Dogz 1, Catz 1, Petz II, Petz 3
FOLDER = 'Adopted Petz'
IDYES, IDNO = 6, 7
RADIO_MALE, RADIO_FEMALE, RADIO_UNKNOWN = 1206, 1207, 1208
# ImportAnyPetz 0x00541540's STRING tables by type
STR_PUT_AWAY = (7114, 7115, 7163, 7163)
STR_PATTERN = (7159, 7160, 7164, 7164)
STR_FILTER = (7161, 7162, 7165, 7177)
STR_NOTHING = (7111, 7112, 7166, 7178)
NO_FILE = '2 = The system cannot find the file specified.\r\n'     # PORT: FormatMessage(ERROR_FILE_NOT_FOUND)


def _s(sid):
    import shellmenu as SM
    return SM._s(sid)


def _kind(dog):
    return 'Dogz' if dog else 'Catz'


def _has(store, name):
    """The key of `store` that is this file name (a Windows folder: no case), else None."""
    n = name.lower()
    return next((k for k in store if k.lower() == n), None)


def _base(name):
    return name.rsplit('\\', 1)[-1]


def _wo_ext(name):
    b = _base(name)
    return b.rsplit('.', 1)[0] if '.' in b else b


# ----------------------------------------------------------------------------- message boxes
def warning_box(ob, err, caption, prologue, flag, args=(), yesno=False):
    """WarnErr::WarningMessageWithShutoff 0x00471460 inside a task, a generator: the g_DlgGlobals `flag`
    clear -> -1 with no box; else DIALOG 0xB0 (WarnShutoffDlgProc 0x00470E20), style 4: Yes / No (6 / 7;
    closed: 7), else OK (1; closed: 2).  Every button stores the check box: ticked clears the flag.  Both
    ways XApex::lastClearedError = err.  UI request {'kind': 'message', .., 'shutoff': True, 'yesno'};
    answer {'id', 'off'} or None (closed)."""
    ob.last_cleared_error = err
    if not getattr(ob.dlg, flag, 1):
        return -1
    cap, text = ob.warn_err_text(err, caption, prologue, args)
    ob.shl.f4D8 += 1
    ob.dlg.f34 += 1
    ans = yield {'kind': 'message', 'caption': cap, 'text': text, 'err': err, 'shutoff': True, 'yesno': yesno}
    ob.shl.f4D8 -= 1
    ob.last_cleared_error = err
    if ans is None:
        return IDNO if yesno else 2
    if ans.get('off'):
        setattr(ob.dlg, flag, 0)
    return ans['id']


def smart_box(ob, text, caption, args=(), yesno=False):
    """WarnErr::SmartMessageBox 0x004716F0, a generator: g_DlgGlobals+0x34 += 1, MessageBoxA of vsprintf(STRING
    `text`); shl+0x4D8 is not touched.  Answer {'id'}, or None (Esc: 7 with Yes / No)."""
    t = _s(text)
    ob.dlg.f34 += 1
    ans = yield {'kind': 'message', 'caption': _s(caption), 'text': t % args if args else t, 'str': text,
                 'yesno': yesno}
    return IDNO if yesno and not isinstance(ans, dict) else ans['id'] if isinstance(ans, dict) else 1


# ----------------------------------------------------------------------------- Petz > Copy
def do_copy_pet_dialog(ob, k):
    """DoCopyPetDialog 0x0047C850(index) (VERIFIED), a generator; k >= the count: nothing.  GetSaveFileName
    ("Select Petz Destination", <name>.pet), then CopyFile(the pet's file, the destination, replace): the file as
    it was last saved, a pet that is out is not saved first.
      - onto itself: WarnErr 0xD and no copy;
      - into the "\\Adopted Petz\\" folder: the Yes / No box 0x34 ("Warn About Making Pet"), No ends it; with
        the box shut off the copy is made without a word.  The folder's watch then takes the copy for a new
        pet (update_adopted_pets);
      - elsewhere: WarnErr 0x37 "You have successfully copied your Petz" once done;
      - CopyFile fails: WarnErr 0x12 with the error's number and text."""
    import petmodule as PM
    shl, dlg = ob.shl, ob.dlg
    if k >= len(ob.adopted):
        return
    e = ob.adopted[k]
    name = e['name']
    shl.f4D8 += 1
    dlg.f34 += 1
    dest = yield {'kind': 'savefile', 'title': 'Select Petz Destination', 'filter': 'Petz File',
                  'file': '%s.pet' % name, 'ext': 'pet', 'folder': FOLDER}
    if not dest:
        shl.f4D8 -= 1
        return
    if '.' not in _base(dest):                           # lpstrDefExt
        dest += '.pet'
    src = '%s\\%s.pet' % (FOLDER, name)
    if src.lower() == dest.lower():
        yield from ob.warn_err_message_box(0xD, 0x15A1, 0x15A2, (name,))
        shl.f4D8 -= 1
        return
    inside = '\\' in dest and dest.rsplit('\\', 1)[0].lower() == FOLDER.lower()
    if inside:
        r = yield from warning_box(ob, 0x34, 0x15A3, 0x15A4, 'f170', (_wo_ext(dest), name), True)
        if r == IDNO:
            shl.f4D8 -= 1
            return
    key = _has(ob.store, '%s.pet' % name)
    if key is None:
        yield from ob.warn_err_message_box(0x12, 0x15A1, 0x15A2, (NO_FILE, name))
    elif inside:
        file = _base(dest)
        ob.store[_has(ob.store, file) or file] = ob.store[key]
    else:
        ob.disk[_has(ob.disk, dest) or dest] = ob.store[key]
        ob.event(None, 'fileSaved', dest, len(ob.store[key]))
        yield from ob.warn_err_message_box(0x37, 0x15A5, 0x15A6,
                                           ('Dogz 4' if e['loadinfo']['load_type'] == 1 else 'Catz 4',))
    shl.f4D8 -= 1
    if inside and key is not None:
        yield from dir_change(ob)


# ----------------------------------------------------------------------------- the folder's watch
def files_changed(ob):
    """The page changed `ob.store` itself: DirSpyTask's thread posts WM_USER 0x85F (a task here)."""
    ob.start_task(dir_change(ob))


def dir_change(ob):
    """DirSpyTask::Handle_WM_USER_DIRCHANGE 0x0048BC80 for "\\Adopted Petz\\", then the 0x862 messages
    UpdateAdoptedPets posts (0x0048CFAB .. 0x0048D056; DoWndProc 0x004737AD), a generator: only with the game's
    window in front (GetForegroundWindow == shl+0x4C8; PORT: shl+0x28), else the flags wait for warn_held.  PORT: at
    once, not a message later; the game's own saves need none (they leave nothing to find)."""
    dlg = ob.dlg
    yield from update_adopted_pets(ob)
    if not ob.shl.f28:
        return
    if dlg.f168:                                         # 0x862, 1
        dlg.f168 = 0
        if ob.last_cleared_error == 0x34:                # just asked for by Petz > Copy
            ob.last_cleared_error = 0
        else:
            yield from warning_box(ob, 0x2F, 0x159C, 0x159D, 'f16B')
    yield from held_warnings(ob)                         # 0x862, 2 and 3: 0x00473802, 0x004737C8


def warn_held(ob):
    """The game activated: the warnings held back meanwhile (a task when there are any)."""
    dlg = ob.dlg
    if dlg.f168 or dlg.f169 or dlg.f16A:
        ob.start_task(held_warnings(ob))


def held_warnings(ob):
    """PetzApp_DoWM_ACTIVATEAPP 0x00473DAB .. 0x00473E63, a generator: g_DlgGlobals+0x168 (the folder has
    changed), +0x169 (a bad Petz II file), +0x16A (its breed is missing), each cleared and its box shown.
    Unlike the message 0x862 this does not ask for lastClearedError 0x34."""
    for held, *box in (('f168', 0x2F, 0x159C, 0x159D, 'f16B'), ('f169', 0x45, 0x1588, 0x15B2, 'f174'),
                       ('f16A', 0x44, 0x1588, 0x15B2, 'f173')):
        if getattr(ob.dlg, held):
            setattr(ob.dlg, held, 0)
            yield from warning_box(ob, *box)


def _load(ob, fname, header):
    """PetzInfo::LoadAnAdoptedPet 0x005548C0 of an "\\Adopted Petz\\" file, a generator -> the LoadInfo (header
    only: its checksum), the entry, or None.  A bad file: WarnErr 9; a pet of the product not installed: no
    word (tools/petmodule.py load_pet_file, load_fault)."""
    import petmodule as PM
    e, why = PM.load_pet_file(ob, fname, header)
    if e is None:
        box = PM.load_fault(ob, fname, why)
        if box is not None:
            yield from box
    return e


def update_adopted_pets(ob):
    """DirSpyTask::UpdateAdoptedPets 0x0048C180 (the comparisons 0x0048C45E .. 0x0048C4C9 VERIFIED, the rest
    [D]), a generator.  Every "\\Adopted Petz\\*.pet" (FindFiles: PORT, by name) whose header is good, against
    the adopted pets in their order, up to the first with the same session id or GUID:
      - that pet has the file's name (_stricmp): the file is its own;
      - else (`match` = the last entry so far with the file's name) the file is a copy under another name: a
        new pet with a new GUID and session id, and its baby likewise.  [ORIG-BUG OB-290] a file that replaced
        another pet's is also one: two pets then have one name and one file, and the first is lost with the
        next save;
      - none: a new pet with the file's own id; its name taken already ("%s%d" from 2, neither a file nor a
        pet).  [ORIG-BUG OB-291] its baby's LoadInfo keeps the mother's breed (+0x102, +0x202, +0x330) until
        the next start.
    A Petz II file is looked at first (CheckForValidV2Pet): a faulty one is moved to "\\Invalid Petz II Petz\\" (g_DlgGlobals+0x169),
    one without its breed to "\\Petz Missing Breedz\\" (+0x16A).  Then FixUpVersionIIPetz(true), and, when a pet was added or the files and the pets that
    are not dependent differ in number, SaveAdoptedPets, g_DlgGlobals+0x168 and the voice names."""
    import oldpets as OP
    import petinit
    import petmodule as PM
    dlg = ob.dlg
    found = []
    ob.li_type = b'\xff' * 4                             # (OB-590: tools/petmodule.py load_pet_file)
    for fname in sorted(ob.store, key=str.upper):
        if not fname.lower().endswith('.pet'):
            continue
        li = yield from _load(ob, fname, True)
        if li is None:
            continue
        if li['version'] == PF.VERSION2:
            t = OP.check_for_valid_v2_pet(ob, ob.store[fname])
            if t in (-1, 5):
                setattr(dlg, 'f169' if t == -1 else 'f16A', 1)
                PM.move_bad_petz_file(ob, fname, 'store_invalid' if t == -1 else 'store_missing')
                continue
        li.setdefault('guid', b'\0' * 16)
        found.append((fname, fname[:-4], li))
    before = len(ob.adopted)
    dependents = sum(PM.is_dependent(e) for e in ob.adopted)
    failed = 0
    changed = False

    def new_guid(tag):
        return petinit.ident_hash('%s:%d:%d' % (tag, ob.qpc(), len(ob.adopted)))     # PORT: XGUID_Create

    def add(e, own_breed):
        li, p = e['loadinfo'], e['petzinfo']
        ob.adopted.append(e)
        d = p.get('dependent_pet')
        if d is not None:
            t = e['thumbs']
            de = PM.dependent_load_entry(ob, e, t[1] if len(t) > 1 else None)
            if not own_breed:                            # [ORIG-BUG OB-291]
                for f in ('species', 'module', 'lnz', 'display'):
                    de[f] = e[f]
                for f in ('breed', 'path'):
                    de['loadinfo'][f] = li[f]
            de['id'] = de['loadinfo']['session_id'] = ob.new_session_id(3000)
            if d['ancestry']['parent0'] is not None:
                d['ancestry']['parent0']['guid'] = li['guid']
            if any(x.get('loadinfo', {}).get('guid') == de['loadinfo']['guid'] for x in ob.adopted):
                g = new_guid('baby:' + de['name'])
                de['loadinfo']['guid'] = d['ancestry']['guid'] = g
            ob.adopted.append(de)
        dlg.f168 = 1

    for fname, name, li in found:
        match = -1
        i = 0
        n = len(ob.adopted)
        while i < n:
            x = ob.adopted[i]
            if x['name'].lower() == name.lower():
                match = i
            if x['id'] == li['session_id'] or x.get('loadinfo', {}).get('guid') == li['guid']:
                break
            i += 1
        if i < n:
            if match == i:
                continue
            e = yield from _load(ob, fname, False)
            if e is None:
                failed += 1
                continue
            g = new_guid('copy:' + name)
            e['loadinfo']['guid'] = e['petzinfo']['ancestry']['guid'] = g
            e['id'] = e['loadinfo']['session_id'] = ob.new_session_id(3000)
            e['petzinfo']['pod']['u9bc'] = ob.qpc()
            add(e, True)
            changed = True
            continue
        e = yield from _load(ob, fname, False)
        if e is None:
            failed += 1
            continue
        if match >= 0:
            import adoption as AD
            k = 2
            while _has(ob.store, '%s%d.pet' % (name, k)) is not None \
                    or any(x['name'].lower() == ('%s%d' % (name, k)).lower() for x in ob.adopted):
                k += 1
            nm = '%s%d' % (name, k)
            e['name'] = nm
            e['loadinfo']['name'] = AD.pad(nm, 256)
            e['petzinfo']['ancestry']['name'] = nm.encode('latin1')
        add(e, False)
        changed = True
    OP.fix_up_v2(ob, True)
    same = before == len(ob.adopted) and len(found) - failed == len(ob.adopted) - dependents
    if same and not changed:
        return
    if not same:
        dlg.f168 = 1
    PM.save_adopted_pets(ob)
    ob.event(None, 'voiceRebuildPetNames')


# ----------------------------------------------------------------------------- imports
def check_for_valid_v3_pet(ob, data):
    """PetzInfo::CheckForValidV3Pet 0x00555FB0: version 0x0ACB0002 and both checksums good -> the type
    (LoadInfo+0x310: 1 dog, 0 cat), else -1; the breed (+0x102, among the installed of that type) not found:
    5 whatever the file is, so most files that are no pets give 5."""
    r = -1
    try:
        li = PF.read_loadinfo(data)
    except ValueError:                                   # PORT: a file shorter than a LoadInfo
        return 5
    if li['version'] == PF.VERSION3 and PF.loadinfo_checksum(li) == li['loadinfo_checksum']:
        try:
            pet = PF.read_pet(data)
            if PF.petzinfo_checksum(pet['petzinfo']) == li['petzinfo_checksum']:
                r = li['load_type']
        except ValueError:
            pass
    import petmodule as PM
    breed = PM.cstr(li['breed']).lower()
    if not any(d['breed'].lower() == breed and d['dog'] == li['load_type'] for d in ob.downloads.petz):
        return 5
    return r


def import_a_petz3(ob, path, dog, tell, check, count):
    """ImportAPetz3 0x00541210(path, title, dog, tell, check), a generator: with `check` the boxes 7179 (no
    Petz 3 file), 7174 (its breed is missing), 7168 (the other product's); DIALOG 192 (ImportConfirmPetz3DlgProc
    0x00542030); OK: CopyFile into "\\Adopted Petz\\", the name taken: "%s%d.pet" from 1."""
    data = ob.disk[path]
    if check:
        t = check_for_valid_v3_pet(ob, data)
        if t == -1:
            if tell:
                yield from smart_box(ob, 7179, 7103, (path,))
                return
        elif t == 5:
            yield from smart_box(ob, 7174, 7103, (path,))
            return
        elif ob.shl.f278 != 2 and ob.shl.f278 != t:
            yield from smart_box(ob, 7168, 7103, (_kind(t), _kind(ob.shl.f278 == 1)))
            return
        dog = t == 1
    title = _base(path)
    name = _wo_ext(title)
    ob.dlg.f34 += 1
    ok = yield {'kind': 'dialog', 'id': 192, 'name': name, 'what': _kind(dog)}
    if not ok:
        return
    k = 0
    while _has(ob.store, title) is not None:
        k += 1
        title = '%s%d.pet' % (name, k)
    ob.store[title] = data
    count[0] += 1


def import_file(ob, kind, path, dog, tell, check, count):
    """The importer of a kind, of one file."""
    import oldpets as OP
    if kind == 0:
        yield from OP.import_a_dog(ob, path[:path.rfind('\\') + 1], tell, count)
    elif kind == 1:
        yield from OP.import_a_cat(ob, path, tell, count)
    else:
        yield from (OP.import_a_petz2 if kind == 2 else import_a_petz3)(ob, path, dog, tell, check, count)


def user_name_dialog(ob):
    """DoGetUserNameIfNeededDialog 0x00480770, a generator: shl+0x240 empty or "unknown" (7170) and shl+0x4D8
    clear: DIALOG 189 (GetUserNameDlgProc 0x00480560); OK with nothing legal typed: WarnErr 0x1C, again."""
    import adoption as AD
    shl = ob.shl
    if (shl.f240 and shl.f240 != _s(7170)) or shl.f4D8:
        return
    shl.f4D8 = 1
    user = shl.f240
    ob.dlg.f34 += 1
    while True:
        ans = yield {'kind': 'dialog', 'id': 189, 'user': user}
        if ans is None:
            break
        user = AD.strip_user_name(ans[:0xFF])
        if user:
            shl.f240 = user
            break
        yield from ob.warn_err_message_box(AD.ERR_NAME_EMPTY, 0x158B, 0x1589)
    shl.f4D8 -= 1


def import_any_petz(ob, kind, manual=False):
    """ImportAnyPetz 0x00541540(type, manual) [D], a generator -> how many were imported.  Pets out in the
    area: the box 7116 and nothing.  DoGetUserNameIfNeededDialog; DIALOG 168 (ImportDlgProc 0x0053FC50): Auto
    Search (1; the check box 1134 "Don't search network drives") looks through the drives C .. Z for the
    type's pattern (PetzFindFiles::FoundAFile 0x0053F8E0: files with a fault are passed over, each good one
    asks DIALOG 192 or 171), Manual Search (1137) is GetOpenFileName, Cancel (2).  Nothing found: 7110, Yes = manual.
    UI request for 168: {'kind': 'dialog', 'id': 168, 'type'}; answer {'id': 1 | 1137, 'local'} or None.
    PORT: the drives are `ob.disk` (no network drive among them), the progress DIALOG 169 (its Cancel ends
    the search) does not come up.  Petz II, Dogz 1.0, Catz 1.0: tools/oldpets.py."""
    import oldpets as OP
    import spritesearch as SS
    shl = ob.shl
    n = []
    SS.get_host_list(SS.area_host(ob.run), n, SS.PetzMatch(), SS.F_ALL, ob.run)
    if n:
        yield from smart_box(ob, STR_PUT_AWAY[kind], 7116)
        return 0
    yield from user_name_dialog(ob)
    shl.f4D8 += 1
    count = [0]
    pick = 1137
    if not manual:
        ob.dlg.f34 += 1
        ans = yield {'kind': 'dialog', 'id': 168, 'type': kind}
        pick = ans['id'] if ans else 2
    if pick == 2:
        shl.f4D8 -= 1
        return 0
    if pick == 1137:
        path = yield {'kind': 'openfile', 'title': '', 'filter': _s(STR_FILTER[kind]).split('@')[0],
                      'file': _s(STR_PATTERN[kind]), 'to': 'disk'}
        if path is not None:
            yield from import_file(ob, kind, path, False, True, kind == 3 or kind == 2, count)
        shl.f4D8 -= 1
        return count[0]
    for path in sorted(ob.disk, key=str.upper):
        if not fnmatch.fnmatchcase(_base(path).lower(), _s(STR_PATTERN[kind]).lower()):
            continue
        t = 0
        if kind >= 2:
            t = (check_for_valid_v3_pet if kind == 3 else OP.check_for_valid_v2_pet)(ob, ob.disk[path])
            if t not in (0, 1) or shl.f278 not in (2, t):
                continue
        yield from import_file(ob, kind, path, t == 1, False, False, count)
    shl.f4D8 -= 1
    if count[0] == 0:
        r = yield from smart_box(ob, STR_NOTHING[kind], 7110, (), True)
        if r == IDYES:
            return (yield from import_any_petz(ob, kind, True))
    return count[0]


def do_import(ob, menu_id):
    """DoWMCommand's 20036 .. 20039 (0x0047452E .. 0x004746DB, VERIFIED), a generator.  Petz II / 3: the
    folder's watch is held, then DIALOG 178 "Please wait" (PORT: nothing to wait for), UpdateAdoptedPets, and
    its message 0x862 is taken out of the queue (no box).  Dogz / Catz 1.0 made the pets themselves."""
    kind = IMPORTS[menu_id]
    n = yield from import_any_petz(ob, kind)
    if n <= 0:
        return
    if kind >= 2:
        yield from update_adopted_pets(ob)
        ob.dlg.f168 = 0
        import cursorsprite as CU
        CU.xcursor(ob.run).jump_cut_to_cursor(0, True)            # 0x004746A8
        yield from held_warnings(ob)                              # (0x862, 2 and 3 are still there: moved files)
    else:
        ob.event(None, 'voiceRebuildPetNames')


# ----------------------------------------------------------------------------- DIALOG 167
def needs_confirm(e):
    """LoadInfo+0x314 & 0xC00: a Petz II file the player put into the "\\Adopted Petz\\" folder himself
    (FixUpVersionIIPetz 0x005568B0 sets both bits: Petz II pets have no sex); the import dialogs set one of
    them (0x800 female, 0x400 male), which FixUpVersionIIPetz takes and clears."""
    li = e.get('loadinfo')
    return li is not None and bool(li['flags'] & 0xC00)


def sex_dialog(ob, did, name, dog):
    """ImportConfirmDlgProc 0x00541E00 on DIALOG 167 or 171, a generator -> 6 male, 7 female, 2 Cancel / Esc."""
    ob.dlg.f34 += 1
    while True:
        r = yield {'kind': 'dialog', 'id': did, 'name': name, 'what': _kind(dog)}
        if r is None:
            return 2
        if r == 0:
            yield from ob.warn_err_message_box(0x3D, 0x1588, 0x1589)
            continue
        if r == RADIO_UNKNOWN:
            return IDNO if (ob.rng.rand() >> 2) % 100 > 0x31 else IDYES
        return IDNO if r == RADIO_FEMALE else IDYES


def import_confirm(ob, e):
    """DIALOG 167 "Import Petz from Petz II" (ImportConfirmDlgProc 0x00541E00), a generator, before the pet
    comes out (Sprite_Case::LoadPetz 0x0055EB68), before its Profile (DoPetProfileDialog 0x00484109) and
    after Pick A Pet there (0x00483A45), VERIFIED: g_DlgGlobals+0x34 += 1; the sex of the pet (1206 Male,
    1207 Female, 1208 Don't Know: (rand() >> 2) % 100 > 49 -> 7).  OK with none chosen: WarnErr 0x3D, it stays.
    Esc: 2, so male.  Then PetzInfo+0x5BBA0 = (7), the flags cleared, AncestryInfo+0x31 the same.  Only in memory: the
    file has it with the next save.  UI request {'kind': 'dialog', 'id': 167, 'name', 'what'}; answer None
    (Esc) or the radio button's id, 0 for none."""
    female = (yield from sex_dialog(ob, 167, e['name'], e['loadinfo']['load_type'] == 1)) == IDNO
    e['loadinfo']['flags'] &= ~0xC00
    e['f314'] = e['loadinfo']['flags']
    p = e['petzinfo']
    p['female'] = int(female)
    p['ancestry'] = dict(p['ancestry'], flags=(p['ancestry']['flags'] & ~2) | (2 if female else 0))


def confirm_and_load(ob, e, load):
    """tools/petcase.py load_petz with needs_confirm(e): the dialog, then DLLNew and the rest (load())."""
    yield from import_confirm(ob, e)
    load()


# ----------------------------------------------------------------------------- WM_COMMAND
def do_command(ob, menu_id):
    """The commands of this module, a generator -> True when taken."""
    if COPY_BASE <= menu_id < COPY_END:
        yield from do_copy_pet_dialog(ob, menu_id - COPY_BASE)
        return True
    if menu_id in IMPORTS:
        yield from do_import(ob, menu_id)
        return True
    return False
