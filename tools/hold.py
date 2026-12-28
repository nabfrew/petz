"""A pet holding a sprite: the host moves, the control sprite links, the stacked draw (mirror:
faithful/hold.js).  docs/reverse-engineering/notes/goalexec.md section 1 has the model; docs/reverse-engineering/labels.csv the addresses.

A pet (PetSprite, InitHost(3, slotted, 1)) is a Host with one slot (+0x3430: +0x110 the array,
+0x114 its count); the port keeps it as the pet dict's vars['held_slot'] (a list of one, None =
the NULL slot).  The goals' AttachSprite moves the sprite out of the area into that slot and
DetachSprites moves it back:

  Oberon::MoveAlpoToHost(sp, host, slot) 0x0054A610 / MoveAlpoToHere(sp, arg) 0x0054A5D0 (into
    Oberon+0x10, the current area): Host::RemAlpo on sp's host (+0x3B68) when it has one, then
    Host::AddAlpo(sp, arg) into the new one, then Oberon_NumberSprites 0x0054A160 (SceneRun.
    number_sprites).
  Host::RemAlpo 0x0053E760: the slot holding sp is set to NULL (no compaction: a pass of
    Host::RunClicks / RunAlways / RunUpdate that is going on skips it; SceneRun.step), the host's
    RemAlpoExtraCode (vslot 0x2C; an Area: Area::RemAlpoExtraCode 0x005286B0 -> XSprite::FixStage;
    a pet: AlpoSprite::RemAlpoExtraCode 0x00522000 -> the pet's SetDirty(true), vslot 0x4C; a toy
    host: its override, rem_alpo_sprite), sp's
    +0x3B68 = NULL, sp's RemInHostExtraCode(host, NULL, NULL) (vslot 0x204).
  Host::AddAlpo 0x0053E570: nothing when sp's +0x3B68 already is this host; slotted (+0x109, the
    pets): +0x3B78 = arg and array[arg] = sp; else +0x3B78 = the count and sp appended; the host's
    AddAlpoExtraCode (vslot 0x28; an Area: Host's 0x00526E50, empty; a pet: AlpoSprite's 0x00521F90
    -> the pet's SetDirty(true)); +0x3B68 = the host; sp's AddInHostExtraCode(host) (vslot 0x200).

Every playscene, the Crib and every pet are InitHost'ed with EOpen 3.  No rand() anywhere here
(the toys' own Rem/AddInHostExtraCode overrides draw what they draw)."""
import math

import spritesearch as SS
import x87


def held_slot(pet_s):
    """The pet's Host array (+0x110), one slot: vars['held_slot']."""
    v = pet_s.setdefault('vars', {})
    if 'held_slot' not in v:
        v['held_slot'] = [None]
    return v['held_slot']


def holder_of(run, sp):
    """The pet whose Host holds sp (sp's +0x3B68 when it is a pet's +0x3430): vars['host_pet']."""
    return sp.get('vars', {}).get('host_pet') if isinstance(sp, dict) else None


def _beh(run, sp):
    return run.beh.get(sp.get('id')) if isinstance(sp, dict) else None


def rem_in_host_extra(run, sp):
    """sp's RemInHostExtraCode(host, NULL, NULL) (vslot 0x204): only the toys' does anything here
    (ToySprite 0x00568140 and the overrides in tools/toybeh)."""
    b = _beh(run, sp)
    if SS.is_toy(sp) and b is not None:
        b.rem_in_host_extra(run, sp, None, None)


def add_in_host_extra(run, sp, eopen=3):
    """sp's AddInHostExtraCode(host) (vslot 0x200); every host here is EOpen 3."""
    b = _beh(run, sp)
    if SS.is_toy(sp) and b is not None:
        b.add_in_host_extra(run, sp, eopen)


def pet_set_dirty(run, pet_s):
    """AlpoSprite::SetDirty(true) 0x00521E90 (vslot 0x4C) on a pet in the area: +0x137 = +0x13C = 1
    (its own host is an Area: nothing forwarded)."""
    import xstage
    xstage.set_dirty(pet_s, True)


def rem_alpo(run, sp):
    """Host::RemAlpo 0x0053E760 on sp's current host (see the module docstring).  -> the kind of
    host it left ('area', 'crib', 'pet', 'toy') or None."""
    if any(q is sp for q in run.area):
        if run.xstage is not None:               # Area::RemAlpoExtraCode 0x005286B0
            run.xstage.fix_stage(sp)
        run.area_remove(sp)
        rem_in_host_extra(run, sp)
        return 'area'
    if any(q is sp for q in run.crib):
        run.crib[:] = [q for q in run.crib if q is not sp]
        rem_in_host_extra(run, sp)
        return 'crib'
    pet = holder_of(run, sp)
    if pet is not None:
        slot = held_slot(pet)
        for i, q in enumerate(slot):
            if q is sp:
                slot[i] = None
        pet_set_dirty(run, pet)                  # AlpoSprite::RemAlpoExtraCode 0x00522000
        sp['vars']['host_pet'] = None
        rem_in_host_extra(run, sp)
        return 'pet'
    owner = sp.get('vars', {}).get('host_toy') or SS.host_sprite_of(_RunB(run), sp)
    if isinstance(owner, dict) and 'hosted' in owner.get('vars', {}):
        rem_alpo_sprite(run, owner, sp)
        return 'toy'
    return None


def rem_alpo_sprite(run, owner, sp):
    """Host::RemAlpo 0x0053E760 out of a sprite's Host that is not a pet's: a toy host's own
    host_remove (toybeh/_toy_host.py: its RemAlpoExtraCode override: the treat / seed boxes, the paint can,
    the basket, the present, the vase, the Coal Bag, the Circus Cannon; the others AlpoSprite's), else (the
    case, a closet, the hole: no override) AlpoSprite::RemAlpoExtraCode 0x00522000: SetDirty(1)."""
    b = _beh(run, owner)
    if b is not None and hasattr(b, 'host_remove'):
        b.host_remove(run, owner, sp)
        return
    v = owner['vars']
    if v.get('slotted'):
        v['hosted'][:] = [None if q is sp else q for q in v['hosted']]
    else:
        v['hosted'][:] = [q for q in v['hosted'] if q is not sp]
    pet_set_dirty(run, owner)
    case = getattr(run, 'case', None)
    if case is not None and owner is getattr(case, 's', None):
        sp['vars'].pop('in_case', None)
        sp['vars']['rem_host'] = 'case'              # the host RemInHostExtraCode is passed
        rem_in_host_extra(run, sp)
        sp['vars'].pop('rem_host', None)
    else:
        sp['vars']['rem_eopen'] = v.get('eopen')     # that host's EOpen (the Yellow Cat Dancer reads it)
        rem_in_host_extra(run, sp)
        sp['vars'].pop('rem_eopen', None)


class _RunB:
    """What spritesearch.host_sprite_of needs of a brain: the run."""

    def __init__(self, run):
        self.pet = type('P', (), {'run': run})()


def add_alpo_area(run, sp):
    """Host::AddAlpo(sp, arg) 0x0053E570 into the current area: appended (+0x3B78 = the count),
    Host::AddAlpoExtraCode (empty), AddInHostExtraCode."""
    if any(q is sp for q in run.area):
        return
    sp.setdefault('vars', {})['s3B78'] = len(run.area)
    run.area.append(sp)
    add_in_host_extra(run, sp)


def add_alpo_pet(run, sp, pet_s, arg):
    """Host::AddAlpo(sp, arg) 0x0053E570 into a pet's Host (slotted): +0x3B78 = arg, slot arg = sp,
    AlpoSprite::AddAlpoExtraCode 0x00521F90 (the pet's own host is the Area: only its SetDirty
    (true)), +0x3B68 = the pet, AddInHostExtraCode (EOpen 3)."""
    v = sp.setdefault('vars', {})
    if v.get('host_pet') is pet_s:
        return
    slot = held_slot(pet_s)
    v['s3B78'] = arg
    slot[arg] = sp
    pet_set_dirty(run, pet_s)
    v['host_pet'] = pet_s
    add_in_host_extra(run, sp)


def _rehome(run, sp):
    """A toy whose bookkeeping is in another run of the session (one on the case's shelf that a pet knocks
    off or takes) moves to this one (tools/caseshelf.py rehome; the original has one sprite list)."""
    if run.session is not None and isinstance(sp, dict) and 'toy' in sp:
        import caseshelf as CS
        if CS.owner_run(run.session, sp) not in (None, run):
            CS.rehome(run.session, sp, run)


def move_alpo_to_host(run, sp, pet_s, arg=0):
    """Oberon::MoveAlpoToHost(sp, pet+0x3430, arg) 0x0054A610."""
    _rehome(run, sp)
    rem_alpo(run, sp)
    add_alpo_pet(run, sp, pet_s, arg)
    run.number_sprites()


def move_alpo_to_here(run, sp, arg=-1):
    """Oberon::MoveAlpoToHere(sp, arg) 0x0054A5D0: into the current area."""
    _rehome(run, sp)
    rem_alpo(run, sp)
    add_alpo_area(run, sp)
    run.number_sprites()


# ----------------------------------------------------------------------------- the toy's side
def end_control_sprite_of(sp):
    """ScriptSprite::EndControlSprite 0x00459F50 (vslot 0x104) on a sprite that holds nothing (a
    toy; AttachSprite calls it on what it picks up): XBallz::EndStackedSprite when it has an XBallz
    (+0x3080; nothing stacked on a toy), +0x330C = NULL, +0x3310 = -1, +0x3320 = NULL; +0x32FC is
    NULL (a toy never holds anything)."""
    v = sp.setdefault('vars', {})
    v['s330C'] = None
    v['s3310'] = -1
    v['s3320'] = None


def set_zfix(sp, target, mode):
    """sp's XTSmartPtr +0x3B80 (its object: +0x3B8C) = target (a scene sprite or None), +0x3B90 = mode: a pet's
    are its brain's, another sprite's are vars; both as the z sort reads them ('zfix' an id, 'zmode')."""
    br = getattr(sp['pet'], 'brain', None) if sp.get('pet') is not None else None
    if br is not None:
        br.f3B8C, br.f3B90 = target, mode
    else:
        v = sp.setdefault('vars', {})
        v['s3B8C'], v['s3B90'] = target, mode
    sp['zfix'] = target['id'] if isinstance(target, dict) else None
    sp['zmode'] = mode if isinstance(target, dict) else None


def set_speed(sp, s):
    """AlpoSprite::SetSpeed 0x00520CD0 (vslot 0x284): +0x3BD8 = the double."""
    sp['vars']['s3BD8'] = float(s)


def set_angle(sp, a):
    """AlpoSprite::SetAngle 0x00520CF0 (vslot 0x28C): +0x3BE0 = the double (DetachSprites passes an
    int, read as radians by the physics)."""
    sp['vars']['s3BE0'] = float(a)


def set_velocity(sp, x, y):
    """AlpoSprite::SetVelocity(XTPoint<int>) 0x00522B70 (vslot 0x29C; no class of the exe or of a DLL overrides it) on any
    sprite: +0x3BD8 the speed, +0x3BE0 the heading (atan2; (0, 0) -> 0), the remainders +0x3BE8 / +0x3BF0 = 0."""
    v = sp['vars']
    v['s3BD8'] = math.sqrt(float(x * x + y * y))
    v['s3BE0'] = 0.0 if x == 0 and y == 0 else x87.atan2(float(y), float(x))
    v['s3BE8'] = v['s3BF0'] = 0.0


def host_sprite(run, p):
    """dynamic_cast<AlpoSprite *>(+0x3B68): the sprite that hosts p (a pet that holds it, a toy it is in, the carrying
    case), None in an area or the Crib."""
    v = p.get('vars') or {}
    if v.get('host_pet') is not None:
        return holder_of(run, p)
    if v.get('host_toy') is not None:
        return v['host_toy']
    if v.get('in_case'):
        return v['in_case']                          # Sprite_Case's sprite (tools/caseshelf.py)
    # a pet behind a door: the door is hosted itself, what it gets goes on to the case / the adoption board (0x005208EB)
    host = getattr(getattr(p.get('pet'), 'brain', None), 'host', None)
    return getattr(getattr(host, 'case', None), 's', None)


def stage_of(run):
    """g_Stage, the dirty-rect one (tools/xstage.py) or None; the Crib's run has its session's."""
    x = getattr(run, 'xstage', None)
    return x if x is not None else getattr(getattr(run, 'session', None), 'xstage', None)


def set_dirty_rect(run, p, rect, b):
    """AlpoSprite::SetDirty(rect, b) 0x00520890 (vslot 0x48): hosted by a sprite, the same on that (0x005208EB);
    else tools/xstage.py set_dirty_rect.  PORT: only with the dirty-rect stage (without one nothing reads the regions,
    which would only grow)."""
    h = host_sprite(run, p)
    if h is not None:
        set_dirty_rect(run, h, rect, b)
        return
    if stage_of(run) is None:
        if b:
            p['xs_dirty'] = True
        return
    import xstage
    xstage.set_dirty_rect(p, rect, b)


def set_dirty_region(run, p, src, b):
    """AlpoSprite::SetDirty(XRegion &, b) 0x00520920 (vslot 0x44): src's new region (+0x160) rect
    by rect into p's (as set_dirty_rect); b -> p's +0x137 = 1 (an empty region too)."""
    h = host_sprite(run, p)
    if h is not None:
        set_dirty_region(run, h, src, b)             # 0x0052097B
        return
    if b:
        p['xs_dirty'] = True
    if stage_of(run) is None:
        return
    import xstage
    for rc in xstage.sprite_xs(src)['newreg'].rect_list():
        xstage.set_dirty_rect(p, rc, b)


def hosted_set_dirty(run, t, b=True):
    """AlpoSprite::SetDirty(bool) 0x00521E90 (vslot 0x4C) on a sprite a pet, a toy or the case hosts: its host is an
    AlpoSprite (dynamic_cast of +0x3B68): +0x13C set -> host->SetDirty(own GetDrawRect, b) (vslot
    0x48); then host->SetDirty(own +0x160 region, b) (vslot 0x44).  Its own flags stay: a toy put on the case's shelf without ever having been dirty never dirties the
    case by its rect; one with a sprite in it always does, and its region keeps that sprite's first rects for good (both
    seen in the running game).  Not held:
    XSprite::SetDirty(b) (tools/xstage.py set_dirty)."""
    import xstage
    pet = host_sprite(run, t)
    if pet is None:
        xstage.set_dirty(t, b)
        return
    if t.get('xs_whole'):
        set_dirty_rect(run, pet, t['rect'], b)
    set_dirty_region(run, pet, t, b)


def set_used(run, sp, who):
    """sp->SetUsed(who) (vslot 0x278) on a scene toy: AlpoSprite::SetUsed 0x00522A70 (toybeh/_toy.py)
    or the toy's override.  -> False (nothing done) for a toy whose exe class overrides it
    untranscribed (its behaviour's SET_USED_TBD names the function)."""
    b = _beh(run, sp)
    if b is None or getattr(b, 'SET_USED_TBD', None):
        return False
    b.set_used(run, sp, who)
    return True


# ----------------------------------------------------------------------------- the pet's Host passes
def host_run_clicks(run, pet_s):
    """Host::RunClicks 0x0053D0E0 on a pet's Host (+8 set, EOpen 3 >= 1): the children last first,
    NULL slots skipped; their Host vslot 0 RunClicks (the toys' `click`)."""
    slot = held_slot(pet_s)
    for i in range(len(slot) - 1, -1, -1):
        sp = slot[i]
        if sp is None:
            continue
        b = _beh(run, sp)
        if b is not None and hasattr(b, 'click'):
            b.click(run, sp)


def host_run_always(run, pet_s):
    """Host::RunAlways 0x0053D150 on a pet's Host (from AlpoSprite::RunAlways 0x00521680, before the
    pet's own re-arm): the children last first; a toy's Host vslot 4 RunAlways (an override, or
    AlpoSprite's: UpdateFilmstripAndRect re-armed)."""
    slot = held_slot(pet_s)
    for i in range(len(slot) - 1, -1, -1):
        sp = slot[i]
        if sp is not None:
            run.run_always_one(sp)


def host_run_update(run, pet_s):
    """Host::RunUpdate 0x0053D1B0 on a pet's Host (+8 set, EOpen 3), from AlpoSprite::RunUpdate
    0x005217F0 at the start of PetSprite::RunUpdate 0x0054E9A0: the children last first, the count
    read once; their Host vslot 8 RunUpdate (a toy: ToySprite::RunUpdate; grabbed by a pet and not
    in an Area, so no physics)."""
    slot = held_slot(pet_s)
    for i in range(len(slot) - 1, -1, -1):
        sp = slot[i]
        if sp is None:
            continue
        b = _beh(run, sp)
        if b is not None:
            b.update(run, sp)


# ----------------------------------------------------------------------------- the stacked draw
def stacked_hook(run, pet_s, head_total):
    """The pet's BallState +0xE4 stacked sprites for XBallz::DisplayBallzFrame 0x0042E810 (tools/
    render_ballz.py render): {'arr': the mode-0 array (index = ball), 'one': the mode-1 sprite,
    'head_total': XSpeciesInfo +0x70, 'draw': DrawStacked(port, sp, mode)}; None when nothing is
    stacked (the loop then draws as without)."""
    v = pet_s.get('vars', {})
    arr = v.get('ballz_stacked') or []
    one = v.get('ballz_stacked1')
    if one is None and not any(q is not None for q in arr):
        return None
    return {'arr': arr, 'one': one, 'head_total': head_total,
            'draw': lambda port, sp, mode: draw_stacked(run, sp, port, mode)}


def stacked_items(run, t, mode):
    """XSprite::DrawStacked(port, mode) 0x00468690 = the sprite's Draw(port, &rect, &rect, mode)
    (vslot 0x74, the clip its own rect +0x140): AlpoSprite::Draw 0x00526550 ignores the mode (the
    current frame at the rect); Sprite_Bowl::Draw 0x00571E10 draws its FrontA for mode 2
    (toybeh/_sprite_bowl.py draw_front_items) and nothing for a mode < 0 or > 2."""
    import scene as S
    b = _beh(run, t)
    if b is not None and hasattr(b, 'draw_front_items'):
        if mode == 2:
            r = t['rect']
            if r[2] <= r[0] or r[3] <= r[1]:
                return []
            return [tuple(it) + (False,) for it in b.draw_front_items(run, t)]
        if mode < 0 or mode > 2:
            return []
    return S.sprite_items(t, run.st)


def draw_stacked(run, t, port, mode):
    """DrawStacked into the ballz renderer's Port (render_ballz.Port, the stage's bytes while the
    pet draws): the items blitted, clipped to the sprite's rect.  A held pet, mouse or
    ToySprite3D ('pet_draw'; 0x0056A0C0): its own Draw (ScriptSprite::Draw 0x0045C730 takes neither the clip nor the mode)."""
    import numpy as np
    if t.get('pet_draw'):
        h, w = port.window().shape
        buf = bytearray(port.window().tobytes())
        t['pet_draw'](buf)
        port.window()[:, :] = np.frombuffer(bytes(buf), np.uint8).reshape(h, w)
        return
    import scene as S
    import xstage
    items = stacked_items(run, t, mode)
    if not items:
        return
    h, w = port.window().shape
    buf = bytearray(port.window().tobytes())
    for strip, fi, x, y, *own in items:
        if strip == 'curve':                     # the Yellow Cat Dancer's string: no clip
            S.draw_curve(buf, fi, x, y)
        elif own and own[0]:                     # its own rect the clip
            S.blit(buf, strip, fi, x, y)
        else:
            tmp = bytearray(buf)
            S.blit(tmp, strip, fi, x, y)
            xstage.copy_rect(tmp, buf, t['rect'])
    port.window()[:, :] = np.frombuffer(bytes(buf), np.uint8).reshape(h, w)
