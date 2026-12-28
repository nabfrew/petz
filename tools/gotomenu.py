"""The Go To menu, the WM_COMMAND handler and the accelerators (docs/reverse-engineering/shell.md §2.4, §2.6, §3.5).

WinMenu (WinMenu::s_Self): +0x5C the popup (MENU 122's submenu 0), +0x60 the menu, +0x64 the Custom
Scenes submenu (CreateMenu), +0x6C / +0x70 the text list (one mystring per owner-drawn item; an
item's dwItemData is its index).  Here a WinMenu holds `items` (+0x5C, in menu order), `custom`
(+0x64) and `texts` (+0x6C); an item is {'id', 'data' (dwItemData), 'state' (fState: 3 = grey),
'sep', 'sub'}; its text is texts[data].

- build_goto_menu: WinMenu::BuildGotoMenu 0x00478DB0 (InitOberon; WM_DISPLAYCHANGE ...).
- set_goto_menu_enable_state: WinMenu::SetGotoMenuEnableState 0x00479920.
- pick_area: Oberon::PickArea 0x0054B050 (the case's ButtD 0x0055D150, Sprite_Adpt::RunClicks
  0x00559501): shell request 9 -> PetzApp::HandleTrackPopupMenu 0x00475B30 (the pick comes back as
  a WM_COMMAND: tools/oberon.py wm_command).
- do_wm_command: PetzApp_DoWMCommand 0x004740A0 (the ids the port has).
- set_area_by_menu_text: WinMenu::SetAreaByMenuText 0x00479800 (+ "Trn").
- do_goto_more_scenes_dialog: DoGotoMoreScenesDialog 0x004804F0, DIALOG 215 (proc 0x0047FB90).
- ACCELERATORS: ACCELERATOR 125 (WinMain's TranslateAccelerator).

No rand() anywhere here.  The owner-drawn icons (Oberon::LoadAreaIcon 0x0054AC80) are not drawn
(PORT: text only); there are no user areas (s_DownloadedUserArea: PORT, none).
"""
import os
import struct
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

# MENU 122's popup (res/Petz_4/MENU/122.bin): (id, text); None = a separator
MENU_122 = [(11000, 'Adoption Center'), (11001, 'Clothes Closet'), (11002, 'Toy Closet'), None, None,
            None, (11003, 'Editor'), (11008, 'Custom Scenes'), None, (11018, 'Playpen'),
            (11019, 'Desktop'), None, (11020, 'www.petz.com'), (11022, 'Petz Publisher'), None,
            (11021, 'Exit')]

# ACCELERATOR 125 (res/Petz_4/ACCELERATOR/125.bin): flags 0x02 (FNOINVERT, ASCII): Ctrl+letter is
# the control code letter - 'A' + 1
ACCELERATORS = {1: 11000, 16: 11018, 20: 11002, 5: 11003, 3: 11001, 2: 11009, 25: 11010, 11: 11011,
                6: 11012, 14: 20035, 23: 11013, 18: 11014, 15: 11015, 19: 11016, 7: 11017}

# PetzApp_DoWMCommand's direct Oberon_GoToAreaByName ids (the accelerators' 11009..11017 skip the
# travel scenes' transition: QUIRK) [ORIG-BUG OB-47]
GOTO_IDS = {11000: 'Adoption Center', 11001: 'Clothes Closet', 11002: 'Toy Closet', 11003: 'Editor',
            11009: 'Beach', 11010: 'Back Yard', 11011: 'Kitchen', 11012: 'Family Room',
            11013: 'Wild West', 11014: 'Arabia', 11015: 'South Seas Island', 11016: 'Snow Scene',
            11017: 'Gypsy Circus', 11018: 'Playpen', 11019: 'Fullscreen'}

SEP_ID = 0x2AFC                 # 11004: a separator's id after BuildGotoMenu
MORE_HOME, MORE_TRAVEL, MORE_CUSTOM = 0x2CEA, 0x2EDE, 0x36AE     # 11498, 11998, 13998
NO_CUSTOM = 0x4E94              # 20116 "There are no Custom Scenes"
STR_MORE, STR_NO_CUSTOM = 0x1C08, 0x1C0C

# PORT: the work area's height (g_ShlGlobals+0x2A8 - +0x2A0; SystemParametersInfo(SPI_GETWORKAREA)) for
# the fixtures: a 1024x768 screen with a 30-pixel task bar.  faithful/index.html uses screen.availHeight.
WORK_AREA_H = 738


def cdiv(a, b):
    q = abs(a) // abs(b)
    return q if (a >= 0) == (b >= 0) else -q


def _petz_string(sid):
    from dlgres import petz_string
    return petz_string(sid)


class WinMenu:
    def __init__(self):
        self.items = []         # +0x5C
        self.custom = []        # +0x64
        self.texts = []         # +0x6C / +0x70

    def text(self, it):
        return self.texts[it['data']]

    def find(self, menu_id):
        """GetMenuItemInfoA(menu, id, FALSE): the first item with that command id (+0x64 for
        12000..13999, else +0x5C, as SetAreaByMenuText picks)."""
        for it in (self.custom if 12000 <= menu_id <= 13999 else self.items):
            if it['id'] == menu_id and not it['sep']:
                return it
        return None

    def ui_items(self):
        """The popup as faithful/dialogs.js menu() shows it: {id, text, disabled, sep, sub}."""
        def one(it):
            return {'id': it['id'], 'text': '' if it['sep'] else self.text(it),
                    'disabled': bool(it['state'] & 3), 'sep': it['sep'],
                    'sub': [one(q) for q in self.custom] if it['sub'] else None}
        return [one(it) for it in self.items]


def is_needed(ob, e):
    """Oberon::GetArea(name) 0x0054B160 -> vslot 0x38 GetIsNeeded: DownloadArea::GetIsNeeded 0x00528960
    = the RC1003 kind's bit 2 (+0x534)."""
    return bool(e['flags'] & 4)


def build_goto_menu(ob, work_h=None):
    """WinMenu::BuildGotoMenu 0x00478DB0 (decomp; the caps VERIFIED at 0x004790DA..0x0047912B).
    max = (work area height - 350) / 30, half = max / 2, rest = max - half (signed divisions);
    MENU 122's items become owner-drawn with their text appended to the list; a separator becomes
    id 0x2AFC, state 3, and the first one at position k gives the insertion points home = k + 1,
    travel = k + 2.  The areas of s_DownloadedArea (sorted by name) with (not GetIsNeeded or
    "Family Room") and not kind & 0x20 are counted, kind & 0x40 travel else home; the caps:
    home > half: travel <= rest -> home = min(home, max - travel) (capped when cut), else home =
    half, travel = rest (both capped); home <= half: travel > max - home -> travel = max - home
    (capped).  Then in list order each such area's text is appended to the list (always) and,
    while its group's count lasts, inserted: home at the home point with id 11100 + position (both
    points move on), travel at the travel point with id 11500 + position.  A capped group's last
    item becomes "More Home Scenes..." 11498 / "More Travel Scenes..." 11998 (its list text
    rewritten).  The Custom Scenes submenu (0x004794BB..): no user areas -> "There are no Custom
    Scenes" 20116, state 3; else the first min(max, count) of them, ids 12000 + i, and with more than max
    the last one becomes "More Custom Scenes..." 13998."""
    if work_h is None:
        work_h = ob.shl.f2A8 - ob.shl.f2A0
    m = WinMenu()
    mx = cdiv(work_h - 350, 30)
    half = cdiv(mx, 2)
    rest = mx - half
    more = _petz_string(STR_MORE)
    home_at = travel_at = 0
    for pos, e in enumerate(MENU_122):
        if e is None:
            m.items.append({'id': SEP_ID, 'data': 0, 'state': 3, 'sep': True, 'sub': False})
            if home_at == 0:
                travel_at = pos + 2
                home_at = pos + 1
        else:
            m.texts.append(e[1])
            m.items.append({'id': e[0], 'data': len(m.texts) - 1, 'state': 0, 'sep': False,
                            'sub': e[0] == 11008})
    counted = [e for e in ob.downloads.areas
               if (not is_needed(ob, e) or e['breed'] == 'Family Room') and not e['flags'] & 0x20]
    home = sum(1 for e in counted if not e['flags'] & 0x40)
    travel = len(counted) - home
    cap_home = cap_travel = False
    if home > half:
        if travel <= rest:
            if mx - travel < home:
                cap_home = True
                home = mx - travel
        else:
            home, travel = half, rest
            cap_home = cap_travel = True
    elif travel > mx - home:
        travel = mx - home
        cap_travel = True
    for e in counted:
        m.texts.append(e['breed'])
        it = {'data': len(m.texts) - 1, 'state': 0, 'sep': False, 'sub': False}
        if not e['flags'] & 0x40:
            if home > 0:
                it['id'] = 11100 + home_at
                m.items.insert(home_at, it)
                home -= 1
                home_at += 1
                travel_at += 1
        elif travel > 0:
            it['id'] = 11500 + travel_at
            m.items.insert(travel_at, it)
            travel -= 1
            travel_at += 1
    if cap_home:
        it = m.items[home_at - 1]
        m.texts[it['data']] = '%s%s' % (more, 'Home Scenes...')
        it['id'] = MORE_HOME
    if cap_travel:
        it = m.items[travel_at - 1]
        m.texts[it['data']] = '%s%s' % (more, 'Travel Scenes...')
        it['id'] = MORE_TRAVEL
    user = ob.downloads.user_areas
    if not user:
        m.texts.append(_petz_string(STR_NO_CUSTOM))    # (InsertMenuItemA with its own text: PORT, listed)
        m.custom.append({'id': NO_CUSTOM, 'data': len(m.texts) - 1, 'state': 3, 'sep': False, 'sub': False})
    for i, name in enumerate(user[:max(mx, 0)]):
        m.texts.append(name)
        m.custom.append({'id': 12000 + i, 'data': len(m.texts) - 1, 'state': 0, 'sep': False, 'sub': False})
    if 0 < mx < len(user):
        it = m.custom[mx - 1]
        m.texts[it['data']] = '%s%s' % (more, 'Custom Scenes...')
        it['id'] = MORE_CUSTOM
    ob.winmenu = m
    return m


def set_goto_menu_enable_state(ob):
    """WinMenu::SetGotoMenuEnableState 0x00479920 (decomp): the current area's name (area+0x322;
    "Fullscreen" and "Active Background" read as "Desktop"); in +0x5C then +0x64 every item (a
    separator too: its dwItemData 0 reads list[0], harmless) whose list text equals it -> state 3;
    any other item with state & 3 and id != 20116 -> state 0."""
    m = ob.winmenu
    name = ob.current.name
    if name in ('Fullscreen', 'Active Background'):
        name = 'Desktop'
    for menu in (m.items, m.custom):
        for it in menu:
            if m.text(it) == name:
                it['state'] = 3
            elif it['state'] & 3 and it['id'] != NO_CUSTOM:
                it['state'] = 0


def pick_area(ob, pt):
    """Oberon::PickArea 0x0054B050 (decomp): SetGotoMenuEnableState, ClientToScreen(pt) (PORT: the
    window's client point), g_ShlGlobals+0x48C / +0x490 = pt, +0x494 = 0, CommandList::Push({9,
    WinMenu+0x5C})."""
    set_goto_menu_enable_state(ob)
    ob.shl.f48C, ob.shl.f490 = pt
    ob.shl.f494 = 0
    ob.push_request(9, {'items': ob.winmenu.ui_items(), 'at': list(pt), 'menu': 'goto'})


def do_wm_command(ob, menu_id):
    """PetzApp_DoWMCommand 0x004740A0 (switch VERIFIED), a generator -> True when handled.  The ids
    the port does not have are events ('unported', 'WM_COMMAND', id)."""
    if 11099 < menu_id < 14000:                         # 0x2B5B < id < 14000
        yield from set_area_by_menu_text(ob, menu_id)
        return True
    if 100 <= menu_id < 114:                            # the Paint Can's colours (0x004741B3)
        from toybeh._sprite_pcan import menu_pick
        menu_pick(ob, menu_id - 100)
        return True
    if menu_id in GOTO_IDS:
        ob.go_to_area_by_name(GOTO_IDS[menu_id])        # Oberon_GoToAreaByName 0x0054AF90
        return True
    if menu_id in (11021, 20003):                        # PostMessage(shl+0x4C8, WM_CLOSE)
        ob.event(None, 'close')
        return True
    if menu_id == 20035:                                 # Adopt Petz Now: only in mode 0
        if ob.shl.f274 == 0:
            ob.dlg.f60 = 1
        return True
    if menu_id in (20045, 20046):                        # Cleanup Toy / Clothes Closet (0x004744CE /
        import closet                                    # 0x004744E3): g_TClo->NukeToyz / g_CClo->NukeClot
        closet.nuke(ob, 'Toy_Closet' if menu_id == 20045 else 'Clothes_Closet')
        return True
    if menu_id == 11008:                                 # Custom Scenes: no command
        return False
    import shellmenu as SM                               # the menu bar's (tools/shellmenu.py)
    if (yield from SM.do_command(ob, menu_id)):
        return True
    ob.event(None, 'unported', 'WM_COMMAND', menu_id)
    return True


def set_area_by_menu_text(ob, menu_id):
    """WinMenu::SetAreaByMenuText 0x00479800 (decomp), a generator: 11498 / 11998 / 13998 ->
    DoGotoMoreScenesDialog; else the item's list text + "Trn" (0x0062296C): Oberon::GetArea finds it
    -> that name, else the suffix cut; Oberon_GoToAreaByName."""
    if menu_id in (MORE_HOME, MORE_TRAVEL, MORE_CUSTOM):
        yield from do_goto_more_scenes_dialog(ob, menu_id)
        return
    m = ob.winmenu
    it = m.find(menu_id)
    text = m.texts[it['data'] if it is not None else 0]
    go_trn_or_not(ob, text)


def go_trn_or_not(ob, text):
    """text + "Trn" when Oberon::GetArea 0x0054B160 finds that area, else text; GoToAreaByName."""
    name = text + 'Trn'
    if ob.find(name) is None:
        name = text
    ob.go_to_area_by_name(name)


def more_scenes(ob, menu_id):
    """WinMenu_GotoMoreScenesDlgProc 0x0047FB90's WM_INITDIALOG (0x00480265): the listbox 1256's
    strings (LB_ADDSTRING in s_DownloadedArea order) and the title sprintf("%s%s", "More ", ..).
    11498: (not GetIsNeeded or "Family Room") and kind & 0x60 == 0; 11998: the same needed
    test, not kind & 0x20 and kind & 0x40 (0x00480362..0x004803A4); 13998: the user areas."""
    more = _petz_string(STR_MORE)
    if menu_id == MORE_HOME:
        names = [e['breed'] for e in ob.downloads.areas
                 if (not is_needed(ob, e) or e['breed'] == 'Family Room') and not e['flags'] & 0x60]
        return more + 'Home Scenes', names
    if menu_id == MORE_TRAVEL:
        names = [e['breed'] for e in ob.downloads.areas
                 if (not is_needed(ob, e) or e['breed'] == 'Family Room') and not e['flags'] & 0x20
                 and e['flags'] & 0x40]
        return more + 'Travel Scenes', names
    return more + 'Custom Scenes', list(ob.downloads.user_areas)


def do_goto_more_scenes_dialog(ob, menu_id):
    """DoGotoMoreScenesDialog 0x004804F0, a generator: only with g_ShlGlobals+0x4D8 == 0: +0x4D8 = 1,
    DAT_00641A64 / 65 = 0, g_DlgGlobals+0x34 += 1, DialogBoxParam(215, proc 0x0047FB90, id), +0x4D8
    -= 1.  The answer: the listbox selection's index or None (IDCANCEL; IDOK with LB_GETCURSEL -1
    does nothing and leaves the dialog up: PORT, the same as cancel).  IDOK (0x0048016F) or a
    double click (LBN_DBLCLK): the text + "Trn" -> GetArea, else cut; GoToAreaByName (0x00480225);
    EndDialog(1)."""
    if ob.shl.f4D8 != 0:
        return
    ob.shl.f4D8 = 1
    ob.dlg.f34 += 1
    title, names = more_scenes(ob, menu_id)
    pick = yield {'kind': 'dialog', 'id': 215, 'title': title, 'list': names}
    if pick is not None and 0 <= pick < len(names):
        go_trn_or_not(ob, names[pick])
    ob.shl.f4D8 -= 1


def self_test():
    import oberon as OB
    import shell as SH

    class Fake:
        pass
    ob = Fake()
    ob.downloads = SH.Downloads()
    ob.shl = SH.ShlGlobals()
    m = build_goto_menu(ob, 738)
    flat = [('-' if it['sep'] else m.text(it), it['id']) for it in m.items]
    names = [t for t, _ in flat]
    assert names == ['Adoption Center', 'Clothes Closet', 'Toy Closet', '-', 'Back Yard', 'Beach',
                     'Family Room', 'Kitchen', '-', 'Arabia', 'Gypsy Circus', 'Snow Scene',
                     'South Seas Island', 'Wild West', '-', 'Editor', 'Custom Scenes', '-', 'Playpen',
                     'Desktop', '-', 'www.petz.com', 'Petz Publisher', '-', 'Exit'], names
    m = build_goto_menu(ob, 600)          # max 8: home 4 <= 4, travel 5 > 4 -> 3 + More
    names = ['-' if it['sep'] else m.text(it) for it in m.items]
    assert names[9:13] == ['Arabia', 'Gypsy Circus', 'Snow Scene', 'More Travel Scenes...'], names
    m = build_goto_menu(ob, 480)          # max 4: both capped
    names = ['-' if it['sep'] else m.text(it) for it in m.items]
    assert names[4:10] == ['Back Yard', 'More Home Scenes...', '-', 'Arabia', 'More Travel Scenes...', '-'], names
    good = struct.pack('<II', SH.PETZ_VERSION, len(SH.EDITOR_COPYRIGHT)) + SH.EDITOR_COPYRIGHT
    ob.downloads.user_areas = SH.find_user_areas(dict({'My %d.env' % i: good for i in range(5)},
                                                      **{'Beach.env': b'MZ' + bytes(80), 'My x.txt': good}))
    assert ob.downloads.user_areas == ['My %d' % i for i in range(5)]
    m = build_goto_menu(ob, 480)          # max 4
    assert [(m.text(it), it['id']) for it in m.custom] == [
        ('My 0', 12000), ('My 1', 12001), ('My 2', 12002), ('More Custom Scenes...', MORE_CUSTOM)]
    assert more_scenes(ob, MORE_CUSTOM) == ('More Custom Scenes', ['My %d' % i for i in range(5)])
    print('gotomenu self-test OK', OB.__name__)


if __name__ == '__main__':
    self_test()
