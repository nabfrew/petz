#!/usr/bin/env python3
"""The main window's menu bar and the commands it sends (docs/reverse-engineering/shell.md §8, §1.11), the photo dialog
(§8.2), mirrored by faithful/shellmenu.js.

The menu (MENU 120, PetzApp::InitMenus 0x00476090):
- popups File 0, Options 1, Petz 2, Web 3, Help 4, Voice Rec 5; the Petz popup's first six items
  are the pet submenus Profile 28000+, Rename 22000+, Return 23500+, Copy 25000+, Spay 29500+,
  Restore 26500+ (app+0x54 .. +0x40); with one product the "Adopt %s" item 20038 is
  sprintf(GetPetzString(0x1C01), product == 1 ? "Dogz" : "Catz"); 20040 / 20041 deleted from Voice.
- WM_INITMENUPOPUP 0x00473E70 (VERIFIED): `init_menu_popup`; the pet submenus
  PreparePopupMenu 0x0048A010 (VERIFIED): `prepare_popup_menu`.

The commands PetzApp_DoWMCommand 0x004740A0 sends here (`do_command`, from tools/gotomenu.py):
- 20010 DoGeneralDialog 0x0047A1D0 -> GeneralDlgProc 0x0047A9E0 (DIALOG 128);
- 20014 g_Case_ptr->CleanUpPlaypen(true) (vslot 0x2F0) = Sprite_Case::CleanUpPlaypen 0x0055E0B0;
- 20021 DoIntroExitDialogs(3, true, false), 20022 (2, true, false) 0x004891F0;
- 20024 DoAboutDialog 0x0047B450 (DIALOG 129, AboutDlgProc 0x0047B4C0);
- 28000+ DoPetProfileDialog 0x004840B0 (DIALOG 183, ProfileDlgProc 0x00483110);
- 22000+ DoRenamePetDialog 0x0047EFE0 (DIALOG 160, NamePetDlgProc 0x0047DEB0);
- 23500+ DoReturnPetDialog 0x0047D3A0 (tools/petmodule.py return_pet).

The modal dialogs are generator tasks (tools/oberon.py start_task); their UI requests and the
answers they take are in each function's docstring.  The photo dialog is modeless
(CreateDialogParam 135): `ob.photo` while it is up, its buttons `photo_command`, its state changes
logged as events ('photoDialog', ...).

rand(): only the Profile dialog draws (its "MatchStatus" code, 0x00482FB0: four (rand() >> 2) % 33).
"""
import os
import struct
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.append(HERE)
ROOT = os.path.dirname(HERE)

MENU_MAIN = 120
POP_FILE, POP_OPTIONS, POP_PETZ, POP_WEB, POP_HELP, POP_VOICE = range(6)
PET_SUBMENUS = [28000, 22000, 23500, 25000, 29500, 26500]   # the Petz popup's positions 0..5
MF_GRAYED, MF_DISABLED, MF_CHECKED, MF_POPUP, MF_MENUBARBREAK, MF_END = 1, 2, 8, 0x10, 0x20, 0x80
# PreparePopupMenu's rows per column: (shl+0x294 - shl+0x28C) / (SM_CYMENU + 1, -3 when
# SM_CXMENUCHECK == 13).  PORT: a 768-pixel screen, SM_CYMENU 19, SM_CXMENUCHECK 13
MENU_ROWS = 768 // (19 + 1 - 3)
VERSION = 0x44000007            # CShlGlobals ctor 0x00453741: shl+0x34
ALPHA = b'123456789ABCDEFGHJKLMNPQRSTUVWXYZ'        # 0x0059A620
# the 33 bytes before it (a negative digit indexes them: the original reads them as they are)
ALPHA_BEFORE = b'\x00G\x00\x00\x00\xc0\x00\x00\x00\xaa\x01\x00\x00\x1d\x00\x00\x00\x00\x00\x00\x00\x00\x00\x00\x00:\x02\x00\x00\xc4\x01\x00\x00'
# GeneralDlgProc's check boxes (WM_INITDIALOG / IDOK, VERIFIED) in the order of the UI request:
# (control, ShlGlobals field); 1023 is StartupShortcut (PORT: never installed)
GENERAL_CHECKS = [(1028, 'f386'), (1019, 'f383'), (1017, 'f384'), (1021, 'f385'), (1016, 'f380'),
                  (1025, 'f381'), (1027, 'f382'), (1018, 'f378'), (1026, 'f379'), (1023, None),
                  (1024, 'f387')]
GENERAL_REG = {'f386': 'Want Door Locked', 'f383': 'Cover Mouse Hole', 'f384': 'No Hosts in Scene',
               'f385': 'Want Banner Help', 'f380': 'Play Sound Effects', 'f381': 'Play Area Sounds',
               'f382': 'Only Sound in Front', 'f378': 'Auto Save Photos',
               'f379': 'Photo Has Background', 'f387': 'Start in Fullscreen'}
# the Reset button 1139: g_SSVGlobals+0x11 and the g_DlgGlobals warning flags (tools/shell.py)
RESET_FLAGS = ['f166', 'f167', 'f16B', 'f16C', 'f16D', 'f16E', 'f16F', 'f170']
WALLPAPER_DIRS = [os.path.join(ROOT, 'game', 'catz4', 'Wallpaper'),
                  os.path.join(ROOT, 'game', 'dogz4', 'Wallpaper')]
INTRO_STRING_DIR = os.path.join(ROOT, 'res', 'Intro_Retail', 'STRING')
PHOTO_DLG = 135
PHOTO_MAX_EXTRA = 0x32          # the petz%d.bmp scan stops at g_DlgGlobals+0x2C + 0x32


def _s(sid):
    """GetPetzString, the files' "\\r" as CR (tools/dlgres.py keeps it escaped)."""
    from dlgres import petz_string
    return petz_string(sid).replace('\\r', '\r')


# ----------------------------------------------------------------------------- MENU 120
def parse_menu(b):
    """A MENU resource (MENUHEADER, then the items: u16 flags, u16 id unless MF_POPUP, a UTF-16
    string; MF_END closes a level) -> [{'id', 'text', 'flags', 'sub'}]."""
    ver, off = struct.unpack_from('<HH', b, 0)

    def items(o):
        out = []
        while True:
            fl = struct.unpack_from('<H', b, o)[0]
            o += 2
            mid = None
            if not fl & MF_POPUP:
                mid = struct.unpack_from('<H', b, o)[0]
                o += 2
            s = []
            while True:
                w = struct.unpack_from('<H', b, o)[0]
                o += 2
                if not w:
                    break
                s.append(chr(w))
            it = {'id': mid, 'text': ''.join(s), 'flags': fl & ~MF_END, 'sub': None}
            if fl & MF_POPUP:
                it['sub'], o = items(o)
            out.append(it)
            if fl & MF_END:
                return out, o
    return items(4 + off)[0]


def load_menu(rid=MENU_MAIN):
    with open(os.path.join(ROOT, 'res', 'Petz_4', 'MENU', '%d.bin' % rid), 'rb') as f:
        return parse_menu(f.read())


def init_menus(ob, menu=None):
    """PetzApp::InitMenus 0x00476090 -> ob.menubar (the popups as built, the pet submenus empty
    until WM_INITMENUPOPUP fills them)."""
    bar = menu if menu is not None else load_menu()
    if ob.shl.f278 != 2:                                 # ModifyMenu 20038
        it = find_item(bar, 20038)
        if it is not None:
            it['text'] = _s(0x1C01) % ('Dogz' if ob.shl.f278 == 1 else 'Catz')
    voice = bar[POP_VOICE]['sub']                        # DeleteMenu 20040 / 20041 (MF_BYCOMMAND)
    voice[:] = [it for it in voice if it['id'] not in (20040, 20041)]
    ob.menubar = bar
    return bar


def find_item(items, mid):
    for it in items:
        if it['id'] == mid:
            return it
        if it['sub']:
            r = find_item(it['sub'], mid)
            if r is not None:
                return r
    return None


def get_petz_menu_enabled(ob):
    """Area vslot 0x8C GetPetzMenuEnabled: Area 0x00526FA0 true; TransitionArea 0x0052A020, Area_
    Transitory 0x0052BB10, Area_Crib 0x00549930 and the Adoption Center (0x10001210) false."""
    a = ob.current
    if a.run is not None and a.run.user is not None:
        return a.run.user.menu
    return not (a.trn or a.name == 'Adoption Center')


def _enable(items, mid, grayed):
    it = find_item(items, mid)
    if it is not None:
        it['flags'] = (it['flags'] & ~(MF_GRAYED | MF_DISABLED)) | (MF_GRAYED if grayed else 0)


def init_menu_popup(ob, pos):
    """PetzApp's WM_INITMENUPOPUP 0x00473E70 (VERIFIED) for the menu bar's popup `pos` -> its items
    (each {'id', 'text', 'flags', 'sub'}; flags & 1 = grayed)."""
    bar = ob.menubar
    flag = not get_petz_menu_enabled(ob)                  # MF_GRAYED when not enabled
    items = bar[pos]['sub']
    cur = ob.current.name
    if pos == POP_OPTIONS:
        _enable(items, 20014, flag)
        _enable(items, 20045, cur != 'Toy Closet')
        _enable(items, 20046, cur != 'Clothes Closet')
        _enable(items, 20013, cur != 'Toy Closet')
    elif pos == POP_PETZ:
        items[5]['flags'] = (items[5]['flags'] & ~MF_GRAYED) | (MF_GRAYED if flag else 0)
        _enable(items, 20035, cur != 'Adoption Center')
        _enable(items, 20037, flag or ob.shl.f278 == 1)
        _enable(items, 20036, flag or ob.shl.f278 == 0)
        _enable(items, 20038, flag)
        for k, base in enumerate(PET_SUBMENUS):
            if base == 26500:                                # Restore Original Colors (tools/restorecolors.py)
                import restorecolors as RC
                items[k]['sub'] = RC.prepare_popup_menu_on_stage(ob, base, items[k]['sub'])
            else:
                items[k]['sub'] = prepare_popup_menu(ob, base, base == 28000)
    return items


def _placeholder():
    return {'id': None, 'text': '', 'flags': MF_GRAYED, 'sub': None}


def prepare_popup_menu(ob, base, all_):
    """PreparePopupMenu 0x0048A010 (VERIFIED): an item base + k per adopted pet, text
    sprintf("%s the %s" (7001), name, GetBreedText(k)); the enabled flag is 1 before the loop and,
    only when not `all_`, 0 for a dependent pet, else 0 when the pet is out (its id in
    g_PetSpriteList +0x3698); disabled items MF_GRAYED|MF_DISABLED (3); MF_MENUBARBREAK every
    MENU_ROWS items.  No pet: the menu is emptied."""
    import petmodule as PM
    fmt = _s(7001)
    out_ids = {b.pet_id for b in ob.all_pets() if not getattr(b, 'freed', False)}
    items = []
    for k, e in enumerate(ob.adopted):
        enabled = True
        if not all_:
            if PM.is_dependent(e):
                enabled = False
            elif e['id'] in out_ids:
                enabled = False
        fl = (0 if enabled else MF_GRAYED | MF_DISABLED)
        if k and k % MENU_ROWS == 0:
            fl |= MF_MENUBARBREAK
        items.append({'id': base + k, 'text': fmt % (e['name'], PM.get_breed_text(ob, e)), 'flags': fl,
                      'sub': None})
    return items


def ui_items(items):
    """The popup as tools/oberon.py's menu requests carry it (faithful/dialogs.js menu)."""
    out = []
    for it in items:
        if it['id'] == 0 and not it['sub'] and not it['text']:
            out.append({'sep': True})
            continue
        out.append({'id': it['id'], 'text': it['text'].split('\t')[0],
                    'disabled': bool(it['flags'] & MF_GRAYED), 'checked': bool(it['flags'] & MF_CHECKED),
                    'sub': ui_items(it['sub']) if it['sub'] is not None else None})
    return out


# ----------------------------------------------------------------------------- WM_COMMAND
FUN_PACK = 'Web Fun Pack\\intro.htm'


def do_web_fun_pack(ob):
    """PetzApp::DoIDM_WEB_FUNPACK 0x00474D10, a generator: the file that the default value of "HKLM\\SOFTWARE\\
    Microsoft\\Windows\\CurrentVersion\\App Paths\\Petz 4 Fun Pack" 0x006225E8 names, opened by ShellExecute in its own
    folder (the player's browser); without the value WarnErr 0x3E.  The installer writes "<exe>\\Web Fun Pack\\intro.htm"
    (disc/*/setup.ins).  PORT: ob.fun_pack: the pages were exported; ShellExecute (event) does not fail. [ORIG-BUG OB-625]"""
    if not ob.fun_pack:
        yield from ob.warn_err_message_box(0x3E, 0x15AF, 0x15B0)
        return
    ob.event(None, 'shellExecute', FUN_PACK)


PUBLISHER = 'publisher.exe'


def do_web_publisher(ob):
    """PetzApp::DoIDM_WEB_PUBLISHER 0x00474B50, a generator: a running Publisher (its window's title, STRING 7801) comes to
    the front, else "<exe>\\publisher.exe" (STRING 7859) is started; not found (ShellExecute 2, 3): WarnErr 6 with
    that name.  PORT: ob.publisher: its files were exported; the page of the game opens faithful/publisher.html (event)"""
    if not ob.publisher:
        yield from ob.warn_err_message_box(6, 0x15A9, 0x15AA, ('\\' + PUBLISHER,))
        return
    ob.event(None, 'shellExecute', PUBLISHER)


def do_command(ob, menu_id):
    """The PetzApp_DoWMCommand 0x004740A0 cases ported here, a generator -> True when taken."""
    import petmodule as PM
    import voice as VO                                   # VOICE: the Voice Rec menu (tools/voice.py)
    import petdialogs as PD
    import petimport as PI
    import restorecolors as RC
    if RC.RESTORE_BASE <= menu_id < RC.RESTORE_END:     # DoWMCommand 0x004740A7: DoRestorePetColor
        RC.do_restore_pet_color(ob, menu_id - RC.RESTORE_BASE)
        return True
    if (yield from VO.do_command(ob, menu_id)):
        return True
    if 28000 <= menu_id < 29000:
        yield from PD.do_pet_profile_dialog(ob, menu_id - 28000)
        return True
    if PD.SPAY_BASE <= menu_id < PD.SPAY_END:            # 0x0047417D: DoSpayPetDialog
        yield from PD.do_spay_pet_dialog(ob, menu_id - PD.SPAY_BASE)
        return True
    if 22000 <= menu_id < 23000:
        yield from do_rename_pet_dialog(ob, menu_id - 22000)
        return True
    if 23500 <= menu_id < 24500:                         # 0x5BCB < id < 0x5FB4: DoReturnPetDialog
        k = menu_id - 23500
        if k < len(ob.adopted) and not ob.shl.f4D8:
            yield from PM.return_pet(ob, k)
        return True
    if (yield from PI.do_command(ob, menu_id)):          # Copy 25000.., Import 20036..20039
        return True
    if menu_id == 20034:
        import diary
        yield from diary.do_travel_diary(ob)
        return True
    if menu_id == 20047:
        yield from do_web_fun_pack(ob)
        return True
    if menu_id in (20044, 11022):                        # the Web menu's, the Go To menu's
        yield from do_web_publisher(ob)
        return True
    if menu_id == 20010:
        yield from do_general_dialog(ob)
        return True
    if menu_id == 20013:                                 # Clear Supply Case
        import caseshelf
        caseshelf.destroy_all_toys(ob)
        return True
    if menu_id == 20014:
        clean_up_playpen(ob, True)
        return True
    if menu_id == 20021:
        yield from do_intro_exit_dialogs(ob, 3)
        return True
    if menu_id == 20022:
        yield from do_intro_exit_dialogs(ob, 2)
        return True
    if menu_id == 20024:
        yield from do_about_dialog(ob)
        return True
    if menu_id == 20001:                                 # Activate Screen Saver Now
        import exeareas as XA
        yield from XA.activate_ssv(ob)
        return True
    if menu_id == 20012:                                 # Screen Saver ..
        import exeareas as XA
        yield from XA.do_ssv_options(ob)
        return True
    return False


# ----------------------------------------------------------------------------- General Options
def wallpapers():
    """GeneralDlgProc's list: "%s\\Resource\\Wallpaper\\*.bmp" (FindFirstFile; Catz + Dogz merged as
    with both CDs) qsort'ed by WallpaperNameCompare 0x0047A9C0 (_stricmp), then GetPetzString(7002)
    "Logo" -> [(name, (bpp, planes))]."""
    from shell import stricmp_key
    seen = {}
    for d in WALLPAPER_DIRS:
        if not os.path.isdir(d):
            continue
        for fn in os.listdir(d):
            if fn.lower().endswith('.bmp') and fn not in seen:
                with open(os.path.join(d, fn), 'rb') as f:
                    h = f.read(30)
                seen[fn] = (struct.unpack_from('<H', h, 28)[0], struct.unpack_from('<H', h, 26)[0])
    names = sorted(seen, key=stricmp_key)
    return [(n, seen[n]) for n in names] + [(_s(7002), None)]


def uses_background(ob):
    """Area vslot 0x40 UsesBackground of the current area: Area 0x00526EA0 false, Area_Playpen 0x0052B3C0 true,
    Area_ScreenSaver 0x0052BB30 the SSV option +9 (tools/exeareas.py)."""
    u = ob.run.user
    return u is not None and u.uses_background(ob)


def wallpaper_tile(name, pal=None, itable=None):
    """Area::LoadBackground 0x005273F0's Filmstrip::LoadBMPFilmstrip("\\Resource\\Wallpaper\\<name>",
    0xFA, true), no such file ("Logo", the list's last entry): BITMAP resource 0x1FC of the exe and
    the name GetPetzString(7002) again; then XStage::LoadTilePort 0x004693D0: opaque copies side by
    side, (0x100 / w + 1) x (0x100 / h + 1) of them -> (name, w, h, the top-down rows as one bytes)."""
    import area as A
    import palette as P
    if pal is None:
        pal = P.game_palette('8bpp')
        itable = P.build_itable(pal)
    path = next((p for p in (os.path.join(d, name) for d in WALLPAPER_DIRS) if os.path.isfile(p)), None)
    if path is None:
        path = os.path.join(ROOT, 'res', 'Petz_4', 'BITMAP', '508.bmp')
        name = _s(7002)
    w, h, ct, rows, _ = A.read_bmp8(path)
    rows, _ = A.remap_rows(rows, ct, pal, itable)
    nx, ny = 0x100 // w + 1, 0x100 // h + 1
    return name, w * nx, h * ny, b''.join(bytes(r) * nx for r in rows) * ny


def tile_window(tile, w, h, width, height):
    """XStage::CopyTilePort 0x00469580 over a whole window: the tile port repeated from the
    window's own origin (g_ShlGlobals+0x2BC / +0x2C0: PORT, 0)."""
    out = bytearray()
    for y in range(height):
        r = tile[(y % h) * w:(y % h + 1) * w]
        out += (r * (width // w + 1))[:width]
    return bytes(out)


def load_wallpaper(ob, run):
    """Area::LoadBackground's picture for an area with a wallpaper (tools/exeareas.py)."""
    from scene import W, H
    if ob.stage is None:
        return
    ob.shl.f388, w, h, tile = wallpaper_tile(ob.shl.f388)
    run.bg = tile_window(tile, w, h, W, H)


def do_general_dialog(ob):
    """DoGeneralDialog 0x0047A1D0 -> GeneralDlgProc 0x0047A9E0 (VERIFIED), a generator.  Refused when
    shl+0x4D8; else +0x4D8 = 1, g_DlgGlobals+0x34 += 1, DIALOG 128, +0x4D8 -= 1.
    UI request {'kind': 'dialog', 'id': 128, 'checks': [GENERAL_CHECKS order], 'disabled': [ids],
    'wallpapers': [names], 'index'}; answer {'id': 1 | 2, 'checks': [...], 'index', 'reset'} (the
    Reset button 1139 acts when pressed, before OK / Cancel) or None (= Cancel)."""
    shl, dlg = ob.shl, ob.dlg
    if shl.f4D8:
        return
    shl.f4D8 = 1
    dlg.f34 += 1
    walls = wallpapers()
    names = [n for n, _ in walls]
    count = len(names)
    index = next((i for i, n in enumerate(names) if n == shl.f388), count - 1)
    orig = index
    disabled = []
    if not shl.f30:
        disabled.append(1020)
    if shl.f278 == 1:
        disabled += [1030, 1019]
    if not shl.f380:
        disabled += [1027, 1025]
    checks = [bool(getattr(shl, f)) if f else False for _, f in GENERAL_CHECKS]
    ans = yield {'kind': 'dialog', 'id': 128, 'checks': checks, 'disabled': disabled,
                 'wallpapers': names, 'index': index}
    if ans and ans.get('reset'):
        ob.ssv.f11 = 1
        for f in RESET_FLAGS:
            setattr(dlg, f, 1)
    if ans and ans.get('id') == 1:
        new = ans['checks']
        for (cid, f), v in zip(GENERAL_CHECKS, new):
            if f is not None:
                setattr(shl, f, int(bool(v)))
            elif bool(v) != checks[GENERAL_CHECKS.index((cid, f))]:
                ob.event(None, 'unported', 'StartupShortcut', 1 if v else 2)
        index = max(0, min(count - 1, int(ans.get('index', index))))
        shl.f388 = names[index]
        if index != orig and index != count - 1:
            bpp = walls[index][1]
            if bpp is not None and bpp != (8, 1):        # not 8-bit / 1 plane
                yield from ob.warn_err_message_box(0x1B, 0x158A, 0x1589, (names[index],))
                shl.f388 = names[orig]
        save_globals(ob)
        if index != orig and uses_background(ob):    # g_CurrentArea vslots 0x40, 0x44
            ob.run.user.load_background(ob.run)
    shl.f4D8 -= 1


def save_globals(ob):
    """CShlGlobals::SaveGlobals 0x004549E0 at the quit: Number Conceptions, Time First Launched, Number
    Times Run; then (shl+0x30 && +0x2C) the options and SavePetsLeftOut 0x00454CC0.  PORT: Petz Root Path
    and Petz Full Program Name are not kept; First Time Run (written only when the serial numbers are
    valid, 0x00454A21) is the page's."""
    import petmodule as PM
    shl = ob.shl
    ob.reg.set('Number Conceptions', shl.f20)
    ob.reg.set('Time First Launched', shl.f24)
    ob.reg.set('Number Times Run', shl.f350)
    if shl.f30 and shl.f2C:
        save_shl_options(ob)
        PM.save_pets_left_out(ob)


def save_shl_options(ob):
    """SaveGlobals' second part (0x00454B31..0x00454CAA): the options, Playpen Wallpaper, Last User Name,
    Last Run Mode = +0x278.  (Camera Movie Mode and Max Number Movies: the port has no movies, they go
    back as they came.)"""
    shl = ob.shl
    ob.reg.set('Camera Movie Mode', shl.f37A)
    ob.reg.set('Max Number Movies', shl.f37C)
    for f, name in GENERAL_REG.items():
        ob.reg.set(name, getattr(shl, f))
    ob.reg.set('Playpen Wallpaper', shl.f388)
    ob.reg.set('Last User Name Entered', shl.f240)
    ob.reg.set('Last Run Mode', shl.f278)


# ----------------------------------------------------------------------------- Cleanup Area
def clean_up_playpen(ob, delete_unsaveable):
    """Sprite_Case::CleanUpPlaypen(bool) 0x0055E0B0 (VERIFIED):
    1. Area_CollectHosts(g_CurrentArea, PetzMatch, 2), last first: a pet whose host (+0x3B68) is an
       AlpoSprite, or that holds a sprite (+0x330C), and is not behind the door (+0x3E10) ->
       ResetPet (vslot 0x914);
    2. the same vector cleared (flag 0x10) and filled with ToyzMatch, 8; passes 0..3, last first:
       GetCaseable (0x144), GetCleanUpOrder (0x1C8) == the pass and not GetIsInside(case) (0x1C0)
       -> the case Host's MoveAlpoInside(toy, NULL) (+0x3430 vslot 0x14); then GetAdjValue(2) ==
       0x10 -> SetShouldIBeDeleted(1) (vslot 0x6C);
    3. with the argument: every toy not GetSaveable (0x178) -> SetShouldIBeDeleted(1);
    4. the host state +0x353C = size (+0x3C68) ? 2 : 0 (PostMessage 0x85D to the photo dialog when it
       is up and the state changed), PushGroup(the size group), UpdateFilmstripAndRect (0x1FC).
    GetCleanUpOrder: +0x3B9C (vars 'cleanup_order'), 1 from the AlpoSprite ctor (0x0052038F), 0 once it
    was put in the case, a cabinet or the Circus shelves (caseshelf.put_away; the only SetCleanUpOrder
    calls of the exe and all DLLs; not saved).
    [ORIG-BUG OB-254] the baskets', the Surprise's (2) and its lid's (3) GetCleanUpOrder are not const as
    AlpoSprite's is: slots of their own, not 0x1C8, so their order is as any toy's."""
    import spritesearch as SS
    import caseshelf as CS
    from oberon import reset_pet
    run = ob.run
    case = ob.case
    in_area = {id(p) for p in run.area}
    lst = []
    SS.get_host_list(SS.area_host(run), lst, SS.PetzMatch(), SS.F_ALL, run)
    brains = {id(b.pet.s): b for b in ob.all_pets()}
    for s in reversed(lst):
        b = brains.get(id(s))
        if b is None:
            continue
        if (id(s) not in in_area or b.f330C is not None) and not b.f3E10:
            reset_pet(b)
    SS.get_host_list(SS.area_host(run), lst, SS.ToyzMatch(), SS.F_CLEAR | SS.F_AREAS, run)
    shelf = case.s['vars'].get('hosted', [])
    for order in range(4):
        for t in reversed(lst):
            v = t.get('vars', {})
            if v.get('caseable', True) and v.get('cleanup_order', 1) == order \
                    and not any(q is t for q in shelf):
                CS.move_alpo_inside(case, run, t, None)
            if SS.get_adj(t, 2) == 0x10:
                CS.delete_toy(ob, run, t)
    if delete_unsaveable:
        for t in reversed(lst):
            if not t.get('vars', {}).get('saveable', True):
                CS.delete_toy(ob, run, t)
    st = 2 if case.size else 0
    if ob.dlg.f24 and case.host_state != st:
        photo_pets_changed(ob)
    case.host_state = st
    case.s['vars']['eopen'] = st
    case.s['player'].push_group(case.size_group(case.travel))
    case.update_filmstrip_and_rect()


# ----------------------------------------------------------------------------- Rename, Profile
def do_rename_pet_dialog(ob, k):
    """DoRenamePetDialog 0x0047EFE0 (VERIFIED), a generator: refused when shl+0x4D8 or k >= the
    count; g_DlgRenameIndex = k, +0x4D8 += 1, g_DlgPetName = LoadInfo+2, g_DlgPetBreedText =
    GetBreedText(k), g_DlgUserName = the PetzInfo's TextInfo +0x5BBA8 (the owner) or shl+0x240,
    g_DlgGlobals+0x34 += 1, DIALOG 160 with NamePetDlgProc 0x0047DEB0 (lParam female ? 2 : 0: its
    WM_INITDIALOG as for 163, without 1104).  UI request {'kind': 'dialog', 'id': 160, 'name',
    'user', 'breed', 'female'}; answer None (Cancel) or [pet name, your name].  OK: the name checked
    by ValidateNewPetName(k) (a duplicate of another pet or empty: the box, then the dialog again),
    the user name stripped (empty: box 0x1C); then LoadInfo+2 = the name, +0x5BBA8.AdoptText(user),
    AncestryInfo SetName / SetAdopter, shl+0x240 = user, DeleteFile(the old .pet) and
    SaveAnAdoptedPet(k, live)."""
    import adoption as AD
    import petmodule as PM
    shl, dlg = ob.shl, ob.dlg
    if shl.f4D8 or k >= len(ob.adopted):
        return
    e = ob.adopted[k]
    shl.f4D8 += 1
    b = _live(ob, e)
    p = _pinfo(ob, e)
    user = PM.cstr(p.get('text', b'')) or shl.f240
    female = bool(p['female'])
    name = e['name']
    dlg.f34 += 1
    ob.cursor_foley(0x14)
    ob.push_event_to_all_petz(0x33)
    while True:
        ans = yield {'kind': 'dialog', 'id': 160, 'name': name, 'user': user, 'breed': PM.get_breed_text(ob, e),
                     'female': female}
        if ans is None:
            shl.f4D8 -= 1
            return
        name, user = ans[0][:0xFF], ans[1][:0xFF]
        ok, name, err = AD.validate_new_pet_name(ob, name, k)
        if not ok:
            yield from ob.warn_err_message_box(err, 0x158B, 0x1589)
            continue
        user = AD.strip_user_name(user)
        if not user:
            yield from ob.warn_err_message_box(AD.ERR_NAME_EMPTY, 0x158B, 0x1589)
            continue
        break
    old = '%s.pet' % e['name']
    e['name'] = name
    # only the list's LoadInfo (0x0047F18C): a pet that is out keeps the old name in its own (+0x369A), which the case's
    # name tag shows (Sprite_Case::Draw 0x0055F348) until it is loaded again [ORIG-BUG OB-520]
    e['loadinfo'] = dict(e['loadinfo'], name=AD.strcpy(e['loadinfo']['name'], name))
    if e.get('petzinfo') is not None:
        q = e['petzinfo']
        q['ancestry'] = dict(q['ancestry'], name=name.encode('latin1'), adopter=user.encode('latin1'))
        q['text'] = user.encode('latin1')
    if b is not None:
        if getattr(b, 'ancestry_name', None) is None:
            b.ancestry_time = p['ancestry']['i18']
        b.adopt_text = user
        b.ancestry_name = name
        b.ancestry_adopter = user
    shl.f240 = user
    ob.store.pop(old, None)                              # DirSpy paused, DeleteFile, resumed
    PM.save_an_adopted_pet(ob, e, True)
    shl.f4D8 -= 1


def match_status(rng, seed):
    """0x00482FB0 (VERIFIED): the profile's "MatchStatus" code from PetzInfo+0x5BBF0 and four draws
    (rand() >> 2) % 33: the ten decimal digits (signed, most significant first) D; R the draws;
    D[3] += 2 when D[1] > 0, D[2] += 2 when D[0] > 0; D[2] = (R3+R0+D2) % 33, D[3] = (R2+R1+D3) %
    33, D[6] = (D6+R2+R0) % 33, D[8] = (D8+R1+R3) % 33 (C remainders); from c = R3 % 8 + 2, eight
    characters ALPHA[D[c]] (c wraps 10 -> 2), after the even ones ALPHA[R[k/2]], '-' after the
    third and fifth groups."""
    def cmod(a, b):
        q = abs(a) // abs(b)
        return a - b * (q if (a >= 0) == (b >= 0) else -q)

    def cdiv(a, b):
        q = abs(a) // abs(b)
        return q if (a >= 0) == (b >= 0) else -q
    seed = (seed + 0x80000000) % 0x100000000 - 0x80000000
    d = [0] * 10
    v = seed
    for i in range(9, -1, -1):
        d[i] = cmod(v, 10)
        v = cdiv(v, 10)
    r = [(rng.rand() >> 2) % 33 for _ in range(4)]
    if d[1] > 0:
        d[3] += 2
    if d[0] > 0:
        d[2] += 2
    d[2] = cmod(r[3] + r[0] + d[2], 33)
    d[3] = cmod(r[2] + r[1] + d[3], 33)
    d[6] = cmod(d[6] + r[2] + r[0], 33)
    d[8] = cmod(d[8] + r[1] + r[3], 33)

    def ch(x):
        return chr(ALPHA[x] if x >= 0 else ALPHA_BEFORE[33 + x])
    c = r[3] % 8 + 2
    out = []
    j = 0
    for k in range(8):
        out.append(ch(d[c]))
        c += 1
        if c >= 10:
            c = 2
        if k == 2:
            out.append('-')
        if k % 2 == 0:
            out.append(ch(r[j]))
            j += 1
        if k == 4:
            out.append('-')
    return ''.join(out)


def _pinfo(ob, e):
    """s_AdoptedPetPetzInfo[k] as a tools/petfile.py dict: the live pet's (the PetzInfo it runs on),
    else the entry's."""
    import petmodule as PM
    b = _live(ob, e)
    return PM.petzinfo_of(ob, b) if b is not None else e['petzinfo']


def _live(ob, e):
    """The entry's live pet (tools/petmodule.py live; a fixture's entry: the pet with its id)."""
    import petmodule as PM
    b = PM.live(e)
    if b is None and e.get('petzinfo') is None:
        b = next((q for q in ob.all_pets() if q.pet_id == e['id'] and not getattr(q, 'freed', False)),
                 None)
    return b


def _age_words(ob, e):
    """PetzText::GetText 0x00552DC0 (type: 0 female, 1 male) and the profile's sscanf "%s %s %s %s": 7157 / 7158
    (both types), or for a breed with LoadInfo+0x314 bit 3, or bits 0 and 4, its DLL's STRING 1100 / 1101
    (PetzExtraDownloadInfo::Find 0x005525A0; a missing 1101 = 1100) unless that is empty: the Bunny
    ("Baby-Bunny") and the Pig ("Piglet"); no breed file at hand has a 1101."""
    import petmodule as PM
    li = e.get('loadinfo') or {'flags': 0}
    f, own = li['flags'], None
    if f & 8 or f & 0x11 == 0x11:
        own = next((d.get('ages') for d in ob.downloads.petz if d['breed'] == PM.cstr(li['breed'])), None)
    return (own or _s(7157 if e['species'] else 7158)).split()[:4]


def profile_info(ob, k):
    """ProfileDlgProc 0x00483110's WM_INITDIALOG (0x004833FA .. 0x004839B5, VERIFIED): the edit 1185 =
    sprintf(7133, owner (+0x5BBA8), breed (LoadInfo+0x330 when AncestryInfo+0x30, else 7139),
    7140 / 7141 by +0x5BBA0, 7135 "Adopted:" / 7136 "Born:" by IsAdopted (AncestryInfo+0 == 0),
    strftime("%B %#d, %#Y", localtime(AncestryInfo+0x14, else +0x18)), the stage word of
    PetzText::GetText (7157 dogs / 7158 cats: "Newborn Infant Puppy|Kitten Adult" by the age
    biorhythm: 0..5, 6..11, 12..29, 30..), 7137 / 7138 by +0x5BBA0, 7142 / 7143 by +0x5BBA1, the
    match code, and for a female not flagged 0x314 bit 3: 7144 "Pregnant:" and 7142 / 7143 by
    +0x5BB8C (else ""); then each CommentInfo of +0x5BBB0 appended while the total stays under
    0x7FFF (else 7145, every time).  -> (the title 1183, the info text).  PORT: the stage word
    when no range matches keeps the previous index (never: the ranges cover 0..100)."""
    import time as T
    import petmodule as PM
    e = ob.adopted[k]
    p = _pinfo(ob, e)
    female = bool(p['female'])
    spayed = bool(p['neutered'])
    owner = PM.cstr(p.get('text', b''))
    anc = p['ancestry']
    title = _s(7001) % (e['name'], PM.get_breed_text(ob, e))
    words = _age_words(ob, e)
    age = p['pod']['biorhythms'][PM.BIO_AGE]
    stage = 0 if 0 <= age <= 5 else 1 if 6 <= age <= 11 else 2 if 12 <= age <= 29 else 3
    breed = e['display'] if anc['flags'] & 1 else _s(7139)
    gender = _s(7140 if female else 7141)
    adopted = anc['parent0'] is None
    t = anc['i14'] or anc['i18']
    tm = ob.localtime(t)
    date = '%s %d, %d' % (T.strftime('%B', tm), tm.tm_mday, tm.tm_year)
    match = match_status(ob.rng, p.get('i5bbf0', 0))
    if female and not ((e.get('loadinfo') or {'flags': 0})['flags'] >> 3) & 1:
        preg_l, preg = _s(7144), _s(7142 if p.get('pregnancy') else 7143)
    else:
        preg_l, preg = '', ''
    info = _s(7133) % (owner, breed, gender, _s(7135 if adopted else 7136), date,
                       words[stage] if stage < len(words) else '', _s(7137 if female else 7138),
                       _s(7142 if spayed else 7143), match, preg_l, preg)
    too = _s(7145)
    for c in p.get('comments', []):
        ct = PM.cstr(c['text'])
        if len(ct) + len(too) + len(info) < 0x7FFF:
            info += ct
        else:
            info += too
    return title, info


# ----------------------------------------------------------------------------- About, intro pages
def credits():
    """AboutDlgProc 0x0047B4C0 (VERIFIED): LoadString(1400 + k) while it succeeds; a missing id
    that is not a multiple of 10 is skipped, the first missing multiple of 10 ends the list."""
    from dlgres import petz_string, STRING_DIR  # noqa: F401
    out = []
    k = 0
    while True:
        sid = 1400 + k
        s = _raw_string(sid)
        if s is None:
            if sid % 10 == 0:
                return out
        else:
            out.append(s)
        k += 1


def _raw_string(sid):
    from dlgres import petz_string
    import dlgres
    petz_string(0)
    s = dlgres._STRINGS.get(sid)
    return s.replace('\\r', '\r') if s is not None else None


def version_string():
    """CShlGlobals::MakeVersionString 0x00453DB0(shl+0x34 & 0x0FFFFFFF): "%d.%02d.%02d" (the top
    nibble's d/a/b/g suffix: none in retail); Ctrl+Shift shows shl+0x4DD instead (PORT: never)."""
    v = VERSION & 0x0FFFFFFF
    return '%d.%02d.%02d' % ((v >> 24) & 0xF, (v >> 16) & 0xFF, (v >> 8) & 0xFF)


def do_about_dialog(ob):
    """DoAboutDialog 0x0047B450 (VERIFIED): refused when shl+0x4D8; +0x4D8 = 1, g_DlgGlobals+0x34 +=
    1, DIALOG 129, +0x4D8 -= 1.  UI request {'kind': 'dialog', 'id': 129, 'credits', 'version'};
    any answer."""
    shl = ob.shl
    if shl.f4D8:
        return
    shl.f4D8 = 1
    ob.dlg.f34 += 1
    yield {'kind': 'dialog', 'id': 129, 'credits': credits(), 'version': version_string()}
    shl.f4D8 -= 1


_INTRO = None


def intro_string(sid):
    global _INTRO
    if _INTRO is None:
        _INTRO = {}
        for fn in os.listdir(INTRO_STRING_DIR):
            with open(os.path.join(INTRO_STRING_DIR, fn), encoding='utf-8') as f:
                for ln in f.read().split('\n'):
                    a, _, v = ln.partition('\t')
                    if a.strip().isdigit():
                        _INTRO[int(a)] = v
    return _INTRO.get(sid)


INTRO_NEXT, INTRO_PREV, INTRO_EXIT = 10001, 10000, 10002


def intro_pages(ob, mode):
    """The page list of DoIntroExitDialogs' mode: 1 start-up (1005 Dogz, 1006 Catz, 1007 both), 2
    Startup Screens (1011..1013), 3 How To Order (1004)."""
    prod = ob.shl.f278
    if mode == 3:
        sid = 1004
    else:
        sid = {1: 1005, 0: 1006, 2: 1007}[prod] + (6 if mode == 2 else 0)
    return [int(x) for x in (intro_string(sid) or '').split()]


def do_intro_exit_dialogs(ob, mode, done=True, no_exit=False):
    """DoIntroExitDialogs 0x004891F0 (docs/reverse-engineering/shell.md §1.11), a generator: string 1000 checked (the
    copyright: as shipped), shl+0x4D8 += 1, each page DialogBoxParam(Intro Retail.dll, id,
    IntroDlgProc 0x00488AC0, flags 2 first | 1 last | 8 page 2000) -> 10001 Next, 10000 Previous,
    10002 Exit (any other: stop; an index past the end stops).  `done` renames Exit to "Done"
    (1002), `no_exit` disables it.  UI request {'kind': 'dialog', 'id', 'module': 'Intro_Retail',
    'flags', 'exit': the button text, 'noExit'}; answer the button id."""
    if intro_string(1000) != '(c) 1999 The Learning Company Inc':
        return 0x2711
    pages = intro_pages(ob, mode)
    ob.shl.f4D8 += 1
    i = 0
    while 0 <= i < len(pages):
        pid = pages[i]
        fl = (2 if i == 0 else 0) | (1 if i == len(pages) - 1 else 0) | (8 if pid == 2000 else 0)
        r = yield {'kind': 'dialog', 'id': pid, 'module': 'Intro_Retail', 'flags': fl,
                   'exit': intro_string(1002 if done else 1001), 'noExit': bool(no_exit)}
        if r == INTRO_NEXT:
            i += 1
        elif r == INTRO_PREV:
            i -= 1
        else:
            break
    ob.shl.f4D8 -= 1
    return 1


def startup_intro(ob):
    """PetzApp::Init step 29 (docs/reverse-engineering/shell.md §1.3): the start-up pages when First Time Run (shl+0x1C)
    or the product (+0x278) differs from the Last Run Mode (+0x27C): DoIntroExitDialogs(1, true,
    false) (0x00472440: arg 2 = !(shl+0x30 == 0)).  -> the generator or None."""
    shl = ob.shl
    if shl.f1C or shl.f278 != shl.f27C:
        return do_intro_exit_dialogs(ob, 1)
    return None


# ----------------------------------------------------------------------------- the photo dialog
def photable(p):
    """AlpoSprite::GetPhotable (vslot 0x168) 0x005206B0: +0x3668, the AlpoSprite ctor's 1 (0x005202E5).  0 in the ctors of the
    case, its door, the boards, closets, cabinets, lairs, tips bar, cursor, heart, feet, Sprite_Prop and the areas' own sprites (every
    one of the scenery; tools/scene.py's props), of the garments (0x00573AF7, their AlpoSprite at +0x20) and of the Surprise box's bubbles (Surprise.toy 0x100011CF)."""
    if 'pet' in p:
        return True
    return 'toy' in p and 'clot' not in p['vars'] and p['vars'].get('f3668', True)


def photo_rect(ob, kind, subject, pets):
    """The rect DoPhotoDialog captures and what is in it: the subject's (vslot 0x28), with kind 2 the union of every
    pet's (0x00488632); Photo_AdjustRect 0x00487E60: united with the sprite the subject holds (vslot 0x100); every photable
    sprite of the area (Area_CollectHosts, flags 0: in the list's order) whose bounds (the rect with the new region's, +0x17C)
    overlap the rect as it came in (0x00487FDF..0x0048800D) is listed and united too; right rounded up to a multiple of 4
    ((right / 4) * 4 + 4) -> (rect, sprites)."""
    import spritesearch as SS
    r = list(subject['rect'])
    if kind == 2:
        for s in pets:
            r = _union(r, s['rect'])
    first = tuple(r)
    held = next((b.f32FC for b in ob.all_pets() if b.pet.s is subject), None)
    if isinstance(held, dict):
        r = _union(r, held['rect'])
    lst, found = [], []
    SS.get_host_list(SS.area_host(ob.run), lst, SS.Match(SS.M_ALL), 0, ob.run)
    for p in lst:
        if not photable(p):
            continue
        q = list(p['rect'])
        nb = p['xs']['newreg'].bound if p.get('xs') else (0, 0, 0, 0)
        if any(nb):
            q = _union(q, nb) if q[0] < q[2] and q[1] < q[3] else list(nb)
        if first[0] < q[2] and first[1] < q[3] and first[2] > q[0] and first[3] > q[1]:
            found.append(p)
            r = _union(r, q)
    if r[2] % 4:
        r[2] = int(r[2] / 4) * 4 + 4
    return r, found


def _union(a, b):
    return [min(a[0], b[0]), min(a[1], b[1]), max(a[2], b[2]), max(a[3], b[3])]


def dib_size(r):
    """GlobalSize of the packed DIB (MakePictureFromBuffer 0x004157D0: BITMAPINFOHEADER + 256 RGBQUAD + rows + 4000)."""
    w, h = max(0, r[2] - r[0]), max(0, r[3] - r[1])
    return 40 + 1024 + ((w + 3) & ~3) * h + 4000


def capture_photo(ob, r, sprites):
    """XStage_CapturePhoto 0x00469F90 -> (rect, pixels, bytes a row).  "Photo Has Background" (shl+0x379) off: into the stage's draw port, its
    origin at the rect's corner: colour 0xF5 (0x0046A0F4; by GDI: the first index with that colour), then every sprite's own
    Draw with its rect as clip (0x0046A121; a cat's whiskers draw rand()).  It is drawn over the stage's top left corner, which
    stays so until something there is drawn again.  PORT: a sprite's part outside the window stays empty; without the
    'dirty' stage the screen's pixels.
    On: MakePictureFromRect 0x004154C0, the real screen where the window is, clipped to the window.  PORT: the port's own screen,
    as 8-bit; never seen in the original (it would copy other programs' windows in front of it)."""
    from scene import W, H
    st = getattr(ob, 'xstage', None)
    if ob.shl.f379 or st is None:
        r = [max(0, min(W, r[0])), max(0, min(H, r[1])), max(0, min(W, r[2])), max(0, min(H, r[3]))]
        src = bytes(ob.screen)
    else:
        white = next(i for i, c in enumerate(ob.pal) if tuple(c) == tuple(ob.pal[0xF5]))
        src = bytearray([white]) * (W * H)
        for p in sprites:
            st.draw_clipped(src, p, tuple(p['rect']), ob.run.st)
    w, h = max(0, r[2] - r[0]), max(0, r[3] - r[1])
    if not (ob.shl.f379 or st is None):
        blank = bytes([white]) * w
    else:
        blank = bytes(w)
    a, b = max(r[0], 0), min(r[2], W)
    rows = []
    for y in range(r[1], r[1] + h):
        row = bytearray(blank)
        if 0 <= y < H and a < b:
            row[a - r[0]:b - r[0]] = src[y * W + a:y * W + b]
        rows.append(bytes(row))
    if not ob.shl.f379 and st is not None:                   # the draw port is 128 pixels larger than the window on every side
        for y in range(128, min(h, H + 128)):
            n = min(w, W + 128) - 128
            if n > 0:
                st.port[(y - 128) * W:(y - 128) * W + n] = rows[y][128:128 + n]
    return r, rows


def photo_bmp(ob, r, rows):
    """The .bmp WritePhoto 0x00487190 -> WriteDIB 0x004117D0 writes: BITMAPFILEHEADER, then the whole DIB (dib_size), so 4000
    zeros after the picture; biClrUsed 0."""
    w, h = max(0, r[2] - r[0]), max(0, r[3] - r[1])
    stride = (w + 3) & ~3
    pal = b''.join(bytes([c[2], c[1], c[0], 0]) for c in ob.pal)
    info = struct.pack('<IiiHHIIiiII', 40, w, h, 1, 8, 0, stride * h, 0, 0, 0, 0)
    body = info + pal + b''.join(q + b'\0' * (stride - w) for q in reversed(rows)) + bytes(4000)
    return struct.pack('<2sIHHI', b'BM', 14 + len(body), 0, 0, 14 + 40 + 1024) + body


def _pets_in_area(ob):
    import spritesearch as SS
    lst = []
    SS.get_host_list(SS.area_host(ob.run), lst, SS.PetzMatch(), SS.F_AREAS, ob.run)
    return lst


def do_photo_dialog(ob, kind):
    """DoPhotoDialog(kind) 0x004880F0 (VERIFIED), a generator (a warning box is its only UI
    request).  kind 0 the subject, 1 the next pet, 2 the group.
    - The pets: GetHostList(g_CurrentArea, PetzMatch, 8).  g_DlgGlobals+0x34 += 1 (left so on the
      early returns).
    - shl+0x2C8 (the subject) none -> the first pet; else kept when among them, else the first; no
      pet: WarnErr 0x47 when GetHostSize(PetzMatch, 2) (pets in a host) else 0x20, and return.
    - In the Adoption Center: WarnErr 0x26 and return.
    - +0x34 = -1.  kind 1 with more than one pet: the next one in s_AdoptedPetLoadInfo order (the
      vector of the adopted pets' indices, then the first with vslot 0x92C; PORT: the rest in host
      order), wrapping.
    - g_CursorSprite PlayFoleySound(0xF); the rect (photo_rect); XStage_CapturePhoto(rect,
      shl+0x379); +0x34 = 0; PushEventToAllPetz(0x30).
    - Auto Save (shl+0x378): "%s\\PetzPix\\petz%d.bmp", the first free n (scan stopped at
      g_DlgGlobals+0x2C + 0x32); n < +0x2C -> WritePhoto; else WarnErr 0x21 with +0x2C + 1
      (WarnErr_MessageInt; +0x28 = 1 around it) and the dialog.  Else the dialog: up (+0x28) ->
      to the front and its picture repainted, else CreateDialogParam(135, PhotoDlgProc, the pet
      count).
    PORT: the capture never fails (no WarnErr 0x1E); the "PetzPix" folder is `ob.store_pix`."""
    shl, dlg = ob.shl, ob.dlg
    pets = _pets_in_area(ob)
    dlg.f34 += 1
    cur = _subject_index(shl.f2C8, pets)
    if cur is None:
        if not pets:
            import spritesearch as SS
            n = []
            SS.get_host_list(SS.area_host(ob.run), n, SS.PetzMatch(), SS.F_ALL, ob.run)
            if not shl.f4D8:
                yield from ob.warn_err_message_box(0x47 if n else 0x20, 0x158C, 0x1589)
            return
        shl.f2C8 = pets[0]
        cur = 0
    if ob.current.name == 'Adoption Center':
        if not shl.f4D8:
            yield from ob.warn_err_message_box(0x26, 0x158C, 0x1589)
        return
    dlg.f34 = -1
    if kind == 1 and len(pets) > 1:
        order = []
        for e in ob.adopted:
            j = next((j for j, sp in enumerate(pets) if _pet_id(ob, sp) == e['id']), None)
            if j is not None:
                order.append(j)
        order += [j for j in range(len(pets)) if j not in order]
        i = next((i for i, j in enumerate(order) if j == cur), len(pets)) + 1
        if i >= len(pets):
            i = 0
        cur = order[i]
        shl.f2C8 = pets[cur]
    ob.cursor_foley(0xF)
    subject = pets[cur]
    r, sprites = photo_rect(ob, kind, subject, pets)
    r, rows = capture_photo(ob, r, sprites)
    dlg.f34 = 0
    ob.push_event_to_all_petz(0x30)
    size = dib_size(r)
    bmp = photo_bmp(ob, r, rows)
    ob.photo_dib = {'rect': r, 'size': size, 'bmp': bmp}
    if shl.f378 and shl.f30:
        n = first_free_photo(ob)
        if n < dlg.f2C:
            name = 'petz%d.bmp' % n
            ob.store_pix[name] = bmp
            ob.event(None, 'photoSaved', name, size)
            ob.photo_dib = None
            return
        keep = dlg.f28
        dlg.f28 = 1
        yield from ob.warn_err_message_box(0x21, 0x158C, 0x1589, (str(dlg.f2C + 1),))
        dlg.f28 = keep
    if dlg.f28:
        ob.photo['rect'] = r
        ob.photo['text'] = _s(7006) % (size // 1000)
        ob.event(None, 'photoDialog', 'repaint', r, size)
    else:
        open_photo_dialog(ob, len(pets))


def _subject_index(g, pets):
    """The index of g_ShlGlobals+0x2C8 among the pets (the port keeps a brain or the pet's sprite
    there, tools/pethand.py _is_me), else None."""
    for i, sp in enumerate(pets):
        if g is sp or (g is not None and getattr(g, 'sprite', None) is sp):
            return i
    return None


def _pet_id(ob, s):
    for b in ob.all_pets():
        if b.pet.s is s:
            return b.pet_id
    return None


def first_free_photo(ob):
    """The petz%d.bmp scan (0x004887D9 / PhotoSaveAs 0x00487470): from 0 while the file exists, up to
    g_DlgGlobals+0x2C + 0x32."""
    n = 0
    while 'petz%d.bmp' % n in ob.store_pix:
        if n == ob.dlg.f2C + PHOTO_MAX_EXTRA:
            break
        n += 1
    return n


def open_photo_dialog(ob, count):
    """PhotoDlgProc 0x00487690 WM_INITDIALOG (VERIFIED): g_DlgGlobals+0x28 = 1 (+0x24 the window),
    1051 = shl+0x378, 1055 = shl+0x379, 1109 = sprintf(7006, GlobalSize / 1000), 1052 enabled when
    count > 0, 1053 / 1054 when count > 1."""
    dlg = ob.dlg
    dlg.f28 = 1
    dlg.f24 = 1
    dlg.photo_def = 1052                             # the template's BS_DEFPUSHBUTTON
    dlg.photo_bg = bool(ob.shl.f379)
    r = ob.photo_dib['rect']
    ob.photo = {'kind': 'photo', 'id': PHOTO_DLG, 'auto': bool(ob.shl.f378),
                'bg': bool(ob.shl.f379), 'text': _s(7006) % (ob.photo_dib['size'] // 1000),
                'rect': r, 'enabled': [count > 0, count > 1, count > 1]}
    ob.event(None, 'photoDialog', 'open', dict(ob.photo))


def photo_pets_changed(ob):
    """PhotoDlgProc's message 0x85D (lParam 0x84A50000): the pets again (PetzMatch, 8); shl+0x2C8
    kept when among them, else the first, else none; 1052 enabled when count >= 0 (always: the
    original's test), 1053 / 1054 when count > 1."""
    if ob.photo is None:
        return
    pets = _pets_in_area(ob)
    if _subject_index(ob.shl.f2C8, pets) is None:
        ob.shl.f2C8 = pets[0] if pets else None
    ob.photo['enabled'] = [True, len(pets) > 1, len(pets) > 1]
    ob.event(None, 'photoDialog', 'pets', list(ob.photo['enabled']))


def photo_command(ob, cid, auto=None, bg=None):
    """PhotoDlgProc's WM_COMMAND (VERIFIED), `auto` / `bg` the check boxes 1051 / 1055:
    - IDOK (Save): shl+0x378 = 1051, +0x379 = 1055 (the registry "Auto Save Photos" / "Photo Has
      Background"), PhotoSaveAs 0x00487470 (GetSaveFileName at the first free petz%d.bmp: PORT,
      that name) -> WritePhoto; DestroyWindow;
    - IDCANCEL: DestroyWindow; 9 Help (PORT: an event): neither reads the check boxes;
    - 1052 / 1053 / 1054: +0x379 = 1055 (registry), g_DlgGlobals+0x38 = 0 / 0 / 2, DM_SETDEFID,
      DoPhotoDialog(0 / 1 / 2) (a generator: run as a task), 1109 the new size.
    WM_DESTROY: "Photo Dialog Position", +0x28 = 0, +0x24 = 0, the DIB freed.  Not inside a modal
    loop (the dialog is modeless but the boxes are modal): -> True when taken."""
    shl, dlg = ob.shl, ob.dlg
    if ob.photo is None or ob.tasks:
        return False
    if bg is not None and cid in (1, 1052, 1053, 1054):
        shl.f379 = int(bool(bg))
        ob.reg.set('Photo Has Background', shl.f379)
    if cid == 1:
        if auto is not None:
            shl.f378 = int(bool(auto))
            ob.reg.set('Auto Save Photos', shl.f378)
        name = 'petz%d.bmp' % first_free_photo(ob)
        ob.store_pix[name] = ob.photo_dib['bmp']
        ob.event(None, 'photoSaved', name, ob.photo_dib['size'])
        close_photo_dialog(ob)
    elif cid == 2:
        close_photo_dialog(ob)
    elif cid == 9:
        ob.event(None, 'unported', 'DoHelpThing', 0)
    elif cid in (1052, 1053, 1054):
        dlg.f38 = 2 if cid == 1054 else 0
        dlg.photo_def = cid                              # DM_SETDEFID (0x00487C6C, 0x00487D0D, 0x00487DD1)
        if bg is not None:
            dlg.photo_bg = bool(bg)
        ob.start_task(do_photo_dialog(ob, {1052: 0, 1053: 1, 1054: 2}[cid]))
    return True


def close_photo_dialog(ob):
    ob.dlg.f28 = 0
    ob.dlg.f24 = 0
    ob.photo = None
    ob.photo_dib = None
    ob.event(None, 'photoDialog', 'close')
