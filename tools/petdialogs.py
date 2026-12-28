#!/usr/bin/env python3
"""The Petz menu's Spay/Neuter, the Profile dialog with its Pick A Pet menu, the Family Tree window,
and WinMenu's owner drawing of the pet menus.

Twin: faithful/petdialogs.js.  Findings: docs/reverse-engineering/notes/petdialogs.md, docs/reverse-engineering/shell.md 8.

  DoSpayPetDialog 0x0047D0C0      do_spay_pet_dialog
  DoPetProfileDialog 0x004840B0, ProfileDlgProc 0x00483110, ProfilePickPet 0x00481D30,
  ProfilePickGenerations          do_pet_profile_dialog
  DoFamilyTree 0x00482C80, TreeWndProc 0x00482670, DrawNextNode 0x00482470, DrawPetzInfo
  0x00482120, DrawPetzGrid 0x004822F0      family_tree, TreeView, tree_ops
  WinMenu::DoWMMeasureItem 0x00476B10 / DoWMDrawItem 0x00476DE0 (ids 3000..3999)
                                  menu_item_size, menu_item_ops
  PetzIcons::GetIcon 0x00552CE0   get_icon

The modal dialogs are generators (tools/oberon.py start_task).  The window procedures' drawing is given
as op lists, which the page paints.

  petdialogs.py --selftest
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SPAY_BASE, SPAY_END = 29500, 30500        # DoWMCommand 0x0047417D: the id - 0x733C
MAX_TREE_GEN_SHOWN = 8                    # _c_MaxTreeGenShown 0x0059A470
GEN_BASE = 22000                          # the generations menu's ids (0x55F0 + i)
PINK, BLUE = (0xF0, 0x9E, 0xB7), (0x82, 0xCA, 0xFF)

# PORT: GetSystemMetrics as on a Windows 98 / 2000 desktop with the standard scheme
SM_CYMENU, SM_CXMENUCHECK, SM_CYMENUCHECK = 19, 13, 13
SYSTEM_FONT_H = 16                        # PORT: the DC's default font (System) one line high


# ----------------------------------------------------------------------------- the menus' pets
def get_icon(e):
    """PetzIcons::GetIcon 0x00552CE0(LoadInfo &): +0x314 bit 3 or 4, or bit 0 clear -> the breed DLL's
    BITMAP 1050 when it has one (the Bunny's and the Pig's); else BITMAP 504 for a dog (+0x310), 505
    for a cat.  -> its path under res/ (LoadAnIcon stretches it to SM_CXMENUCHECK x SM_CYMENUCHECK)."""
    li = e.get('loadinfo')
    flags = li['flags'] if li is not None else e.get('f314', e.get('flags', 1))
    dog = li['load_type'] if li is not None else e.get('species', e.get('dog', 0))
    own = '%s/BITMAP/1050.bmp' % e['module']
    if (flags & 0x18 or not flags & 1) and os.path.exists(os.path.join(ROOT, 'res', own)):
        return own
    return 'Petz_4/BITMAP/%d.bmp' % (504 if dog else 505)


def item_data(e):
    """dwItemData of a pet's menu item: 4 + GetIsRunaway (with its side effect) + 2 when female."""
    import petmodule as PM
    b = PM.live(e)
    fem = b.petzinfo.f5BBA0 if b is not None else e['petzinfo']['female']
    return 4 + (1 if PM.get_is_runaway(e) else 0) + (2 if fem else 0)


def menu_item_size(text_w, selected, picture=None):
    """WinMenu::DoWMMeasureItem 0x00476B10 for the ids 3000..3999: the text's width (DrawText in
    DEFAULT_GUI_FONT) and the picture's (w, h) or None -> (width, height).  The selected item has room
    for its picture under the text, and no margin of 10 [ORIG-BUG OB-243]."""
    if not selected or picture is None:
        return text_w + 10 + SM_CXMENUCHECK, SM_CYMENU
    return max(text_w, picture[0]) + SM_CXMENUCHECK, SM_CYMENU + picture[1]


def menu_item_ops(rect, data, selected, grayed, picture=None):
    """WinMenu::DoWMDrawItem 0x00476DE0 for the ids 3000..3999: (l, t, r, b), dwItemData, ODS_SELECTED,
    ODS_GRAYED, the picture's (w, h) or None -> the ops, in order:
      ('fill', l, t, r, b, 'menu' | 'highlight' | 'pink' | 'blue')
      ('picture', x, y)        the portrait, centred (BitmapBlt 0x00477AC0: never left of the item)
      ('icon', x, y, grayed)   the breed icon, ANDed onto its ground
      ('text', x, t, b, grayed, selected)      one line, vertically centred in t .. b
      ('dither', l, t, r, b)   every other pixel black (CreateMonoDitheredMask 0x00477BA0)
      ('runaway', l, t, r, b)  BITMAP 507's white pixels red, from (l, t)"""
    l, t, r, b = rect
    ops = [('fill', l, t, r, b, 'highlight' if selected else 'menu')]
    if selected and picture is not None:
        ops.append(('picture', l + max((r - l - picture[0]) // 2, 0), t + SM_CYMENU))
    row_b = t + SM_CYMENU if selected else b
    dy = (SM_CYMENU - SM_CYMENUCHECK) // 2
    if data & 4:
        ops.append(('fill', l, t + dy - 1, l + SM_CYMENUCHECK + 1, t + dy - 1 + SM_CXMENUCHECK + 2,
                    'pink' if data & 2 else 'blue'))
    ops.append(('icon', l, t + dy, bool(grayed and not selected)))
    ops.append(('text', l + SM_CXMENUCHECK + 3, t, row_b, bool(grayed and not selected), bool(selected)))
    if grayed and selected:
        ops.append(('dither', l, t, r, b))
    if selected and data & 1:
        ops.append(('runaway', l, t, r, b))
    return ops


# ----------------------------------------------------------------------------- Spay / Neuter
def do_spay_pet_dialog(ob, k):
    """DoSpayPetDialog 0x0047D0C0(index) (VERIFIED), a generator; k >= the count: nothing.
      - pregnant (+0x5BB8C): WarnErr_Message(0x3B, 0x15AB, 0x15AC);
      - already done (+0x5BBA1): WarnErr_MessageStr2(0x3C, s, s, ..), s = STRING 7148 / 7149;
      - shl+0x4D8 == 0: DIALOG 184 (SpayPetDlgProc 0x0047CCA0), then 185 (SpayConfirmDlgProc
        0x0047CEE0), each with +0x4D8 = 1 and g_DlgGlobals+0x34 += 1; neither 2 (No) -> +0x5BBA1 = 1.
    UI requests {'kind': 'dialog', 'id': 184 | 185, 'name', 'female'}; the answer: true for Yes.
    Only the PetzInfo in memory changes: the file is written when the pet or the game is saved next."""
    import shellmenu as SM
    if k >= len(ob.adopted):
        return
    e = ob.adopted[k]
    p = SM._pinfo(ob, e)
    female = bool(p['female'])
    if p.get('pregnancy') is not None:
        yield from ob.warn_err_message_box(0x3B, 0x15AB, 0x15AC)
        return
    if p['neutered']:
        s = SM._s(7148 if female else 7149)
        yield from ob.warn_err_message_box(0x3C, 0x15AB, 0x15AC, (s, s))
        return
    if ob.shl.f4D8:
        return
    for did in (184, 185):
        ob.shl.f4D8 += 1
        ob.dlg.f34 += 1
        yes = yield {'kind': 'dialog', 'id': did, 'name': e['name'], 'female': female}
        ob.shl.f4D8 -= 1
        if not yes:
            return
    if e.get('petzinfo') is not None:
        e['petzinfo']['neutered'] = 1
    b = SM._live(ob, e)
    if b is not None:                                    # the PetzInfo the pet runs on
        b.petzinfo.f5BBA1 = 1


# ----------------------------------------------------------------------------- the Family Tree
def ancestry(ob, e):
    import shellmenu as SM
    return SM._pinfo(ob, e)['ancestry']


def tree_generations(anc):
    """ProfilePickGenerations: min(AncestryInfo+0x2C, c_MaxTreeGenShown)."""
    return min(anc['i2c'], MAX_TREE_GEN_SHOWN)


def generation_items(anc):
    """ProfilePickGenerations' popup: item i has the id 22000 + i; 0 "No Family History" (STRING 7004,
    MFS_GRAYED), i "%d Generations" (7005) with i + 1; with more than one item the first is removed."""
    import shellmenu as SM
    n = tree_generations(anc)
    items = [{'id': GEN_BASE + i, 'text': SM._s(7004) if i == 0 else SM._s(7005) % (i + 1),
              'checked': False, 'disabled': i == 0, 'sub': None} for i in range(n)]
    return items[1:] if n > 1 else items


def _breed_display(ob, breed):
    """DownloadInfo_GetBreedDisplayName 0x00537470(name, -1): the matching breed's +0x330, else the name."""
    return next((d['display'] for d in ob.downloads.petz if d['breed'] == breed), breed)


def _null(s):
    return s if s else '(null)'          # sprintf("%s") of an empty string StreamIn left NULL


def tree_node(ob, anc, gens):
    """DrawNextNode 0x00482470's data: the adopted pet whose LoadInfo+0x320 equals the node's GUID
    (UuidEqual, the first) -> its name, GetBreedText, the date and its owner, with its portrait; else the
    record's own name, breed and adopter, with BITMAP 509.  The breed is then the primary one of a mixed
    pet too [ORIG-BUG OB-242].  The date: strftime("%B %#d, %#Y", localtime(+0x14 born, else +0x18
    adopted)).  `gens` more generations: with a mother (+0) both parents.  PORT: a missing
    father (+4) is a NULL pointer read in the original."""
    import time as T
    import petmodule as PM
    import shellmenu as SM
    tm = ob.localtime(anc['i14'] or anc['i18'])
    date = '%s %d, %d' % (T.strftime('%B', tm), tm.tm_mday, tm.tm_year)
    k = next((i for i, e in enumerate(ob.adopted) if e.get('loadinfo') is not None
              and e['loadinfo'].get('guid') == anc['guid']), -1)
    if k >= 0:
        e = ob.adopted[k]
        s = (e['name'], PM.get_breed_text(ob, e), date, PM.cstr(SM._pinfo(ob, e).get('text', b'')))
    else:
        s = (_null(PM.cstr(anc['name'])), _null(_breed_display(ob, PM.cstr(anc['breed']))), date,
             _null(PM.cstr(anc['adopter'])))
    node = {'text': '\n'.join(s), 'pet': k, 'female': bool(anc['flags'] & 2), 'parents': None}
    if anc['parent0'] is not None and gens > 0:
        node['parents'] = [tree_node(ob, q, gens - 1) if q is not None else None
                           for q in (anc['parent0'], anc['parent1'])]
    return node


def family_tree(ob, e, requested):
    """DoFamilyTree 0x00482C80(pet, hwnd, generations) up to its message loop, TreeWndProc's WM_CREATE:
    the generations shown = min(AncestryInfo+0x2C, requested).  -> the request's `tree`: {'gens',
    'rect': g_DlgGlobals+0x14 (the window: left, top, right, bottom), 'root': tree_node}."""
    anc = ancestry(ob, e)
    gens = min(anc['i2c'], requested)
    return {'gens': gens, 'rect': list(ob.dlg.f14), 'root': tree_node(ob, anc, gens - 1)}


class TreeView:
    """TreeWndProc 0x00482670's statics: the size of the tree (WM_CREATE), the client area and the
    scroll positions (WM_SIZE, WM_HSCROLL, WM_VSCROLL)."""

    def __init__(self, gens, text_h=4 * SYSTEM_FONT_H):
        self.half = (text_h + 20 + 90) // 2              # c_HalfGenY; text_h: DrawText's, 4 lines
        self.gens = gens
        self.total = [gens * 209 - 21, (1 << (gens - 1)) * self.half * 2 + 120]
        self.cur = [-1, 0]
        self.page = [0, 0]
        self.max = [0, 0]

    def size(self, w, h):
        """WM_SIZE.  The first one centres the tree vertically (above 0 when it is lower than the
        window); a later one moves the scroll bars' ranges but not the positions, which can then lie
        outside [ORIG-BUG OB-241]."""
        self.page = [w, h]
        self.max = [self.total[0] - w, self.total[1] - h]
        if self.cur[0] == -1:
            m = self.max[1]
            self.cur = [0, -(-m // 2) if m < 0 else m // 2]

    def scroll(self, axis, code, pos=0):
        """WM_HSCROLL (0) / WM_VSCROLL (1), code SB_*: a line 3, a page the client area, the thumb,
        the ends; min(.., max), then not under 0."""
        c = self.cur[axis]
        if code <= 1:
            c += 3 if code else -3
        elif code <= 3:
            c += self.page[axis] if code == 3 else -self.page[axis]
        elif code <= 5:
            c = pos & 0xFFFF
        elif code == 6:
            c = 0
        elif code == 7:
            c = self.max[axis]
        self.cur[axis] = max(min(c, self.max[axis]), 0)

    def bar(self, axis):
        """SetScrollInfo(SIF_ALL: 0 .. total, page) -> (shown, the thumb's position)."""
        top = self.total[axis] - self.page[axis] + 1
        return top > 0, max(0, min(self.cur[axis], top))


def tree_ops(view, root):
    """WM_PAINT over the whole client area: white, then DrawNextNode from (0x5E, total / 2 - 40), all in
    client coordinates:
      ('picture', x, y, pet index or -1)     108 x 80
      ('box', x, y, 'pink' | 'blue')         118 x 90 from (x, y), a pen of 2
      ('text', x, y, text)                   lines centred on x from y
      ('line', x0, y0, x1, y1, ...)          a black pen of 3"""
    ox, oy = view.cur
    w, h = view.page
    ops = []

    def node(n, x, y, gens):
        l, t = x - 59, y - 45                            # DrawPetzInfo 0x00482120
        if l < w and t < h and l + 118 > 0 and t + 2 * view.half > 0:
            ops.append(('picture', x - 54, y - 40, n['pet']))
            ops.append(('box', l, t, 'pink' if n['female'] else 'blue'))
            ops.append(('text', x, y + 50, n['text']))
        if n['parents'] is None:
            return
        d = view.half * (1 << (gens - 1))
        x0 = x + 59                                      # DrawPetzGrid 0x004822F0
        if x0 < w and y - d < h and x0 + 90 > 0 and y + d > 0:
            ops.append(('line', x0, y, x0 + 45, y, x0 + 45, y - d, x0 + 90, y - d))
            ops.append(('line', x0 + 45, y, x0 + 45, y + d, x0 + 90, y + d))
        for q, yy in zip(n['parents'], (y - d, y + d)):
            if q is not None:
                node(q, x + 209, yy, gens - 1)
    node(root, 0x5E - ox, view.total[1] // 2 - 40 - oy, view.gens - 1)
    return ops


# ----------------------------------------------------------------------------- the Profile
def profile_pick_items(ob):
    """ProfilePickPet 0x00481D30: every adopted pet (dependents too), sprintf(7001, name, GetBreedText)
    with no " and child", none greyed, the id LoadInfo+0; its portrait, icon and dwItemData as the
    case's menu (tools/petmodule.py case_pick_petz)."""
    import petmodule as PM
    import shellmenu as SM
    return [{'id': e['id'], 'text': SM._s(7001) % (e['name'], PM.get_breed_text(ob, e)),
             'disabled': False, 'icon': item_data(e), 'bmp': get_icon(e), 'module': e['module']}
            for e in ob.adopted]


def set_comment(ob, e, text):
    """+0x5BBAC: TextInfo::AdoptText of the pet's own comment."""
    import petinit
    import shellmenu as SM
    c = dict(SM._pinfo(ob, e)['comment'], text=text.encode('latin1', 'replace'))
    if e.get('petzinfo') is not None:
        e['petzinfo']['comment'] = c
    b = SM._live(ob, e)
    if b is not None:                                    # the PetzInfo the pet runs on
        if b.petzinfo.saved is None:
            b.petzinfo.saved = petinit.default_saved(b)
        b.petzinfo.saved['comment'] = c


def close_tree(ob):
    """DoFamilyTree's end (0x00482C80, after WM_QUIT): SetInstData("Family Tree Position")."""
    ob.reg.set('Family Tree Position', list(ob.dlg.f14))


def do_pet_profile_dialog(ob, k):
    """DoPetProfileDialog 0x004840B0, a generator: only when k < the count and shl+0x4D8 == 0
    (+0x4D8 = 1); LoadInfo+0x314 & 0xC00 (a Petz II file put into the folder) -> DIALOG 167 first
    (tools/petimport.py import_confirm), also for a pet picked below;
    g_DlgGlobals+0x34 += 1, DIALOG 183 (ProfileDlgProc 0x00483110), +0x4D8 -= 1.

    UI request {'kind': 'dialog', 'id': 183, 'title', 'comment' (+0x5BBAC), 'info', 'seq' (goes up with
    each WM_INITDIALOG: the same number is the same dialog, still up), 'tree' (family_tree, or None)}.
    The answer: None (Cancel), the comment (OK), or {'cmd', 'comment', 'rect'} with cmd one of
      1186  Pick A Pet: an open tree window destroyed; the popup of profile_pick_items at the button's
            right top corner (request {'kind': 'menu', 'items', 'anchor': [183, 1186]}, answer an id or
            None); a pick is WM_INITDIALOG again: a changed comment goes into the dialog's
            AllCommentInfo by pet, the new pet shows its own from there if it has one, and the match
            code draws four more times;
      1187  Family Tree: an open tree window comes to the front; else the generations' popup
            (anchor [183, 1187]) and family_tree of the pick;
      'treeClose'  the tree window's close box
    or {'id': 1 | 2 (OK, Cancel), 'comment', 'rect'}, where `comment` is the edit's text now (None: not changed) and `rect` the tree window's rectangle
    (TreeWndProc WM_MOVE / WM_SIZE -> g_DlgGlobals+0x14).  OK writes every comment that was changed."""
    import petimport as PI
    import petmodule as PM
    import shellmenu as SM
    shl, dlg = ob.shl, ob.dlg
    if k >= len(ob.adopted) or shl.f4D8:
        return
    shl.f4D8 = 1
    if PI.needs_confirm(ob.adopted[k]):
        yield from PI.import_confirm(ob, ob.adopted[k])
    dlg.f34 += 1
    comments = {}                                        # AllCommentInfo: index -> text
    seq, tree = 0, None
    while True:                                          # WM_INITDIALOG
        e = ob.adopted[k]
        title, info = SM.profile_info(ob, k)
        shown = comments.get(k)
        if shown is None:
            shown = PM.cstr(SM._pinfo(ob, e)['comment']['text'])
        seq += 1
        picked = None
        while picked is None:
            ans = yield {'kind': 'dialog', 'id': 183, 'title': title, 'comment': shown, 'info': info,
                         'seq': seq, 'tree': tree}
            cmd = ans.get('cmd') if isinstance(ans, dict) else None
            text = ans.get('comment') if isinstance(ans, dict) else ans
            if tree is not None and isinstance(ans, dict) and ans.get('rect'):
                dlg.f14 = list(ans['rect'])
            if text is not None and text != shown:       # EN_CHANGE
                comments[k] = shown = str(text)
            if tree is not None and cmd != 1187:
                close_tree(ob)
                tree = None
            if cmd is None:
                break
            if cmd == 1186:
                sid = yield {'kind': 'menu', 'items': profile_pick_items(ob), 'anchor': [183, 1186]}
                if sid is not None:
                    picked = PM.adopted_index(ob, sid)
            elif cmd == 1187 and tree is None:
                mid = yield {'kind': 'menu', 'items': generation_items(ancestry(ob, e)),
                             'anchor': [183, 1187]}
                if mid is not None:
                    tree = family_tree(ob, e, mid - GEN_BASE + 1)
        if picked is None:
            break
        k = picked
        if PI.needs_confirm(ob.adopted[k]):
            yield from PI.import_confirm(ob, ob.adopted[k])
    if ans is not None and not (isinstance(ans, dict) and ans.get('id') == 2):
        for j in sorted(comments):
            set_comment(ob, ob.adopted[j], comments[j])
    shl.f4D8 -= 1


# ----------------------------------------------------------------------------- checks
def view_cases():
    """For the self-test and tests/petdialogs.test.mjs: [{gens, steps, states}] and menu items."""
    def root(g, k=0):
        return {'text': 'n%d' % k, 'pet': k % 3 - 1, 'female': k % 2 == 0,
                'parents': [root(g - 1, 2 * k + 1), root(g - 1, 2 * k + 2)] if g > 1 else None}
    trees = []
    for gens, steps in ((1, [('size', 492, 473)]),
                        (2, [('size', 492, 473), ('scroll', 1, 1), ('scroll', 0, 7)]),
                        (4, [('size', 492, 473), ('scroll', 1, 0), ('scroll', 1, 3), ('scroll', 0, 1),
                             ('scroll', 1, 7), ('size', 700, 1000), ('scroll', 1, 2)]),
                        (8, [('size', 300, 201), ('scroll', 0, 5, 800), ('scroll', 1, 5, 11000),
                             ('scroll', 1, 6)])):
        v = TreeView(gens)
        states = []
        for s in steps:
            getattr(v, s[0])(*s[1:])
            states.append({'cur': list(v.cur), 'max': list(v.max), 'bars': [list(v.bar(0)), list(v.bar(1))],
                           'ops': [list(o) for o in tree_ops(v, root(gens))]})
        trees.append({'gens': gens, 'total': v.total, 'root': root(gens), 'steps': [list(s) for s in steps],
                      'states': states})
    menus = []
    for data in range(8):
        for sel in (False, True):
            for gray in (False, True):
                for pic in (None, (108, 80), (105, 89), (300, 10)):
                    w, h = menu_item_size(97, sel, pic)
                    menus.append({'data': data, 'sel': sel, 'gray': gray, 'pic': pic, 'size': [w, h], 'ops':
                                  [list(o) for o in menu_item_ops((0, 38, 150, 38 + h), data, sel, gray, pic)]})
    return {'trees': trees, 'menus': menus}


def selftest():
    c = view_cases()
    t = c['trees']
    assert t[0]['total'] == [188, 294] and t[0]['states'][0]['cur'] == [0, -89]     # centred
    assert t[1]['states'][2]['cur'] == [0, 0]                 # narrower than the window: SB_BOTTOM -> 0
    s = t[2]['states']
    assert s[4]['cur'][1] == s[4]['max'][1] and s[5]['cur'][1] == s[4]['cur'][1] > s[5]['max'][1]    # OB-241
    assert sum(o[0] == 'picture' for o in tree_ops_all(8)) == 255
    m = [x for x in c['menus'] if x['sel'] and x['data'] == 7 and x['pic'] == (108, 80)][0]
    assert m['size'] == [121, 99] and m['ops'][-1][0] == 'runaway'
    print('petdialogs: OK')


def tree_ops_all(gens):
    v = TreeView(gens)
    v.cur, v.page = [0, 0], list(v.total)

    def root(g):
        return {'text': '', 'pet': -1, 'female': True, 'parents': [root(g - 1), root(g - 1)] if g > 1 else None}
    return tree_ops(v, root(gens))


if __name__ == '__main__':
    if '--selftest' in sys.argv:
        selftest()
    else:
        print(__doc__)
