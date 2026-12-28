"""Petz > Restore Original Colors: the submenu (PreparePopupMenuOnStage 0x0048A490) and its
command (DoRestorePetColor 0x0047C3B0), the one way paint comes off a pet (tools/paint.py
restore_ballz_color; docs/reverse-engineering/notes/toys_E.md "The Paint Can").  Mirror: faithful/restorecolors.js.

Wiring (tools/shellmenu.py): init_menu_popup's Restore submenu is
`prepare_popup_menu_on_stage(ob, 26500, items[k]['sub'])`; do_command takes
RESTORE_BASE <= id < RESTORE_END first (DoWMCommand 0x004740A7) -> `do_restore_pet_color(ob,
id - RESTORE_BASE)`.  No rand()."""
from headshot import create_head_shot
from paint import restore_ballz_color

RESTORE_BASE = 26500        # PetzApp_DoWM_COMMAND 0x004740A7: 0x6784 <= id < 0x6B6C -> DoRestorePetColor
RESTORE_END = 27500
RESTORE_SLOTS = 10          # 0x641E30 short[10]; the count 0x641E44 follows it


def _restore_ids(ob):
    """0x641E30 (the ids, by stage index) and 0x641E44 (their count), zero at start (.bss)."""
    if getattr(ob, 'restore_ids', None) is None:
        ob.restore_ids = [0] * RESTORE_SLOTS
        ob.restore_count = 0
    return ob.restore_ids


def _menu_find(items, mid):
    for k, it in enumerate(items):
        if it.get('id') == mid:
            return k
    return -1


def prepare_popup_menu_on_stage(ob, base, items):
    """PreparePopupMenuOnStage(HMENU, base) 0x0048A490 (WM_INITMENUPOPUP 0x00473FE6 for the Restore
    submenu app+0x40, base 26500) -> the submenu's new items (`items`: its items now, at first the
    resource's one item 26500).  n0 = GetMenuItemCount; the pets = GetHostList(g_CurrentArea,
    PetzMatch, 2 = F_ALL: recursive); text = GetPetzString(7001) "%s the %s".  For stage pet i:
    AmIHostChar (vslot 0x92C, +0x3E18) -> skipped; else j = its s_AdoptedPetLoadInfo index (by
    +0x3698), found -> 0x641E30[i] = its id; sprintf(text, name j, GetBreedText(j)); added < n0 ->
    ModifyMenu(base + added, MF_BYCOMMAND | MF_STRING) else AppendMenu (a failure: XApex error
    0x22, thrown); SetMenuItemBitmaps(the pet's PetzIcons icon); added += 1.  Then RemoveMenu(base
    + k, MF_BYCOMMAND) for k = added .. n0 - 1.  Mice (MiceMatch over g_CurrentArea, flags 0: those
    out of their lair, tools/mice.py): those without +0x3D64 (not cockroaches) -> one AppendMenu(base +
    added, "Mouse" / "Both Mice"), their ids at 0x641E30[len(pets)..].  0x641E44 = the stage pets
    (host characters included) + those mice.
    Bugs kept: the ids are stored by stage index i, the items numbered by `added`, so a host
    character before another pet shifts every later item onto the wrong (or a stale) id; more
    than 10 pets + mice run past 0x641E30 into its count [ORIG-BUG OB-60].  No rand().
    PORT: no item icons; a stage pet not adopted (the original reads LoadInfo[count],
    past the list) gets empty text."""
    import shellmenu as SM
    import spritesearch as SS
    import petsensors as PS
    import petmodule as PM
    ids = _restore_ids(ob)
    run = ob.run
    out = [dict(it) for it in items]
    n0 = len(out)
    pets = []
    SS.get_host_list(SS.area_host(run), pets, SS.PetzMatch(), SS.F_ALL, run)
    fmt = SM._s(7001)
    added = 0
    for i, sp in enumerate(pets):
        b = PS.brain_of(sp)
        if b is not None and b.am_i_host_char():
            continue
        sid = SS.sprite_id(sp)
        j = PM.adopted_index(ob, sid)
        if j >= 0:
            while len(ids) <= i:                 # PORT: past short[10] the original overwrites its count
                ids.append(0)
            ids[i] = sid
            e = ob.adopted[j]
            text = fmt % (e['name'], PM.get_breed_text(ob, e))
        else:
            text = fmt % ('', '')
        it = {'id': base + added, 'text': text, 'flags': 0, 'sub': None}
        if added < n0:
            k = _menu_find(out, base + added)
            if k < 0:
                raise RuntimeError('ModifyMenu %d: XApex error 0x22 (Wintrfce.cpp 0x1DD6)' % (base + added))
            out[k] = it
        else:
            out.append(it)
        added += 1
    for k in range(added, n0):
        m = _menu_find(out, base + k)
        if m >= 0:
            del out[m]
    mice = []
    SS.get_host_list(SS.area_host(run), mice, SS.MiceMatch(SS.M_ALL), 0, run)
    n = sum(1 for s in mice if not s.get('roach'))
    if n > 0:
        out.append({'id': base + added, 'text': 'Mouse' if n == 1 else 'Both Mice', 'flags': 0, 'sub': None})
    count = len(pets)
    for s in mice:
        if not s.get('roach'):
            while len(ids) <= count:             # PORT: as above
                ids.append(0)
            ids[count] = SS.sprite_id(s)
            count += 1
    ob.restore_count = count
    return out


def do_restore_pet_color(ob, idx):
    """DoRestorePetColor(idx) 0x0047C3B0 (DoWMCommand, id - 26500): idx >= 0x641E44 -> nothing.
    id = 0x641E30[idx]; the pets = GetHostList(g_CurrentArea, PetzMatch, 0: the area's own
    children); the first whose +0x3698 is id: XBallz::RestoreBallzColor (+0x3080),
    CreateHeadShot(0xF3) (vslot 0x450), s_AdoptedPetPetzInfo[GetMyAdoptedPetIndex (vslot 0x8F8)]
    = its PetzInfo (+0x4B74; XTSmartPtr<PetzInfo>::operator= 0x0048ABC0); done.  No pet: the
    mice (MiceMatch, flags 0), one with that id -> every mouse's RestoreBallzColor (tools/mice.py).
    No rand().  PORT: the head shot an event; the re-attach is not modelled: the port's
    s_AdoptedPetPetzInfo entry is the copy SavePetzInfo writes (tools/petmodule.py
    save_petz_info), so the restored colours reach it at the pet's next SavePetzInfo, as the live
    PetzInfo's +0x9C0 does in the original."""
    import spritesearch as SS
    import petsensors as PS
    ids = _restore_ids(ob)
    if idx >= ob.restore_count:
        return
    sid = ids[idx]
    run = ob.run
    pets = []
    SS.get_host_list(SS.area_host(run), pets, SS.PetzMatch(), 0, run)
    for sp in pets:
        if sp is None or SS.sprite_id(sp) != sid:
            continue
        b = PS.brain_of(sp)
        pd = getattr(getattr(b, 'pet', None), 'drawer', None)
        if pd is not None:
            restore_ballz_color(pd)
        ob.events.append((ob.tick, sp['id'], 'createHeadShot', (0xF3,)))
        create_head_shot(sp['pet'])
        return
    mice = []
    SS.get_host_list(SS.area_host(run), mice, SS.MiceMatch(SS.M_ALL), 0, run)
    if any(s is not None and SS.sprite_id(s) == sid for s in mice):
        for s in mice:
            restore_ballz_color(s['mouse_obj'].drawer)


def selftest():
    """The oberon.py session 'Paint Can: a colour picked, the brush paints the pet' (+10 frames),
    then the Restore submenu and its command (both mice put out of the hole): the menu is the one
    pet and "Both Mice"; mouse 0
    painted (SetGroupBallColor(9, 3)), idx 1 restores the mice, not the pet; idx 0 brings back the
    pet's LNZ colours (no group override, no recoloured ball)."""
    import paint as PA
    import mice as MI
    import oberon as OB
    import shell as SH
    c = [x for x in OB.FIXTURES if x['name'].startswith('Paint Can: a colour picked')][0]
    adopted = [dict(e) for e in c['adopted']]
    ob = OB.Oberon(c['seed'], SH.Registry({'Want Banner Help': 0, **c['registry']}), adopted, stage=None,
                   make_pet=OB.make_lnz_pet(adopted[0]['lnz']), now=c['now'],
                   reseed=MI.SAME_STREAM)
    if c.get('knows_toys'):
        ob.let_pets_know_toys()
    mouse = {int(k): v for k, v in c['mouse'].items()}
    answers = {int(k): v for k, v in c['answers'].items()}
    for f in range(c['frames'] + 10):
        if f in answers:
            ob.answer(answers[f])
        for op in mouse.get(f, []):
            getattr(ob.run, op[0])(*op[1:])
        ob.timer_frame()
    ob.adopted[0].setdefault('name', 'Tom')          # (an LNZ test entry has no name)
    ob.adopted[0].setdefault('display', 'Calico')
    pd = ob.all_pets()[0].pet.drawer
    bad = []
    if all(v == -1 for v in pd.xb.group_color):
        bad.append('the session did not paint the pet')
    for m in ob.mice[:2]:                            # both mice out of the hole (the area's children)
        MI.move_out_of_lair(ob, m)
    items = prepare_popup_menu_on_stage(ob, RESTORE_BASE, [{'id': RESTORE_BASE, 'text': '', 'flags': 0, 'sub': None}])
    if ([(i['id'], i['text']) for i in items] != [(RESTORE_BASE, 'Tom the Calico'), (RESTORE_BASE + 1, 'Both Mice')]
            or ob.restore_count != 3):
        bad.append('menu %r count %d' % (items, ob.restore_count))
    mpd = ob.mice[0].drawer
    PA.set_group_ball_color(mpd, 9, 3)
    PA.apply_to_scene(mpd)
    if all(v == -1 for v in mpd.xb.group_color):
        bad.append('the mouse was not painted')
    before = list(pd.xb.group_color)
    do_restore_pet_color(ob, 1)
    if list(pd.xb.group_color) != before:
        bad.append('idx 1 changed the pet')
    if any(v != -1 for v in mpd.xb.group_color) or list(mpd.L.color) != list(mpd.L.baseColor):
        bad.append('idx 1 did not restore the mouse')
    do_restore_pet_color(ob, 0)
    if any(v != -1 for v in pd.xb.group_color) or any(pd.xb.recolored) or list(pd.L.color) != list(pd.L.baseColor):
        bad.append('idx 0 did not restore')
    print('restore: %s' % ('; '.join(bad) or 'ok'))
    return not bad


if __name__ == '__main__':
    import sys
    ok = selftest()
    print('OK' if ok else 'FAIL')
    sys.exit(0 if ok else 1)
