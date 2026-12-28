"""The carrying case's shelf and the toys kept between runs (docs/reverse-engineering/shell.md §3.2, §4.1; mirror:
faithful/caseshelf.js).

Host (the +0x3430 part of every AlpoSprite and Area): InitHost 0x0053CC90 names it (+9): an Area by
its name, an AlpoSprite sprintf("%s %d", LoadInfo name, session id) (the case: "Case 1000"), sets
the save flag (+8), and ends with vslot 0x18 InitFillOnce; the caller then runs vslot 0xC LoadToyz.

- init_fill_once: Host::InitFillOnce 0x0053CDE0: "Host %s's OnceOnly" (default -1): -1 ->
  RealFillOnce(shl+0x278, false); 0 with the run mode != 0 -> RealFillOnce(1, true); 1 with the
  mode != 1 -> RealFillOnce(0, true); then OnceOnly = the mode.
- real_fill_once: Sprite_Case::RealFillOnce 0x0055CCC0 (decomp, the strings VERIFIED): with refill
  false Paint Can, Music Box, Water Spray Bottle in slots 0..2; then by mode (0 Catz, 1 Dogz, 2
  both) slots 3..8 (SHELF); each Host vslot 0x24 InitFillToyz(name, 0, slot); FixRects(1).  An
  area's is its DLL's (the scene JSON's "toys" with their `when`, tools/sceneanim.py).
- init_fill_toyz: Host::InitFillToyz 0x0053CEC0: the slot empty -> DLLNew(2, "\\Resource\\Toyz\\
  <name>.toy", index), InitToy(1, NULL), Oberon::MoveAlpoToHost(toy, host, slot).
- The shelf (host EOpen 2, 10 slots: 0..8 toys, 9 the door): FixRects 0x0055D9F0 puts each toy by
  vslot 0x2D0 ToySprite::MoveAwayFrameTo 0x00567F10 (AwayA + slot / cols - rows + 5) ->
  MoreAwayFrameTo 0x00567F50 (scene.away_frame_rect into slot_rects[slot] at slot_points[slot]),
  SetDrawRect, FixRects(0); Draw 0x0055F200 (size 1 only) draws them by DrawAwayFrameTo 0x00568080
  in slot order before the door.
- Taking one off: the case's Host::RunClicks (state >= 1, reverse slot order) runs each toy's
  AlpoSprite::RunClicks 0x00521210 (toybeh/_grab.py run_clicks): a left press in its grab rect ->
  SetGrabbing(cursor) and, its host not the current area and adj[4] == -1, Oberon::MoveAlpoToHere
  (toy, -1) (0x0052142B): into the area, grabbed.
- Putting one back: the let-go drop test reaches Sprite_Case::GetDropTest 0x0055D3B0 (get_drop_test)
  -> 2 -> Sprite_Case::MoveAlpoInside 0x0055D510 (move_alpo_inside).
- SaveToyz / LoadToyz: Host::SaveToyz(true) 0x0053DE60 from each host's destructor at shutdown
  (shl+0x2D): the direct children that are toys (ToyzMatch), GetSaveable (+0x366A, 1 from the
  AlpoSprite ctor) and not +0x39AC & 0x200, as AlpoInfo (CopyAlpoInfo 0x0053C880: DLL path, name,
  class index, session id, draw rect, the 37 adj values) under "Host %s's ListSize" / "Host %s's
  AlpoInfo"; none -> both values deleted.  Host::LoadToyz 0x0053DB60: per record a "Hole" in an
  Area -> MakeHoleHere(rect centre) (area vslot 0x84); else DLLNew(2, path, index), the session
  id, SetDrawRect(rect), SetAdjValue(i) for the 37, InitToy(0, NULL), the toy's own LoadToyz, the
  host's vslot 0x14 MoveAlpoInside(toy, NULL).  The TransitionAreas and the Crib save nothing
  (0x0052A000 / 0x0052A010, 0x005498C0 / 0x005498D0).

rand() draws: each Sprite_Case::MoveAlpoInside that finds a slot: slot_points[slot].x = (rand()>>2)
% 6 - 3 (one draw; a LoadToyz into the case too).  None elsewhere here (the default toys are
generic: PORT, see below).

The toys' container ids +0x3670 / +0x3674 (MoveAlpoInside's first two passes; -1 from the AlpoSprite ctor) are
set by four classes only, all of the exe: the Paint Can and its brush, the present and its lid (tools/toybeh/
_sprite_pcan.py, Surprise.py; docs/reverse-engineering/notes/leftovers.md 4).

PORT: the registry's AlpoInfo is a list of dicts (not 0x2B4-byte records); a full shelf's SpurtFromShelf (vslot 0x1F4) for what a basket brings is an event;
GetCaseable (+0x365D): vars 'caseable', as the class ctors leave it (toybeh/_flags.py);
GetContainsPet false; the +0x39AC & 0x200 flag is only ever set for pets, so SaveToyz's test of it
always passes; the toys a hole hosts (buried) are not
saved; the toys made before an area exists are made in the Crib's run (Oberon.crib_run)."""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import scene as S  # noqa: E402
from scenebeh._engine import alpo_run_always

# Sprite_Case::RealFillOnce 0x0055CCC0: slot -> the toy by mode (Catz 0, Dogz 1, both 2)
FIRST = ['Paint Can', 'Music Box', 'Water Spray Bottle']        # refill false only
SHELF = {3: ('Tulip Seeds', 'Daisy Seeds', 'Daisy Seeds'),
         4: ('Wood Cat Brush', 'Tug Toy', 'Wood Cat Brush'),
         5: ('Catnip Plant', 'Wool Chew Doll', 'Jingle Ball'),
         6: ('Auto-Rolling Ball', 'Red Boomerang', 'Tug Toy'),
         7: ('Jingle Ball', 'Bone Treat Box', 'Wool Chew Doll'),
         8: (None, None, 'Bone Treat Box')}
SHELF_TOYS = sorted(set(FIRST) | {n for v in SHELF.values() for n in v if n})
CASE_SID_START = 1000           # InitCase(GetNewSessionID(1000)) (Oberon::InitOberon)
N_ADJ = 37
OLD_SID = 500       # PORT: records saved by older port versions have the id 0; out of the way of the boxes' ids


def cdiv(a, b):
    q = abs(a) // abs(b)
    return q if (a >= 0) == (b >= 0) else -q


def crand6(rng):
    """(rand() >> 2) % 6 - 3 (cdq / idiv: C remainder)."""
    r = rng.rand() >> 2
    return r - 6 * (r // 6) - 3


# ----------------------------------------------------------------------------- the Crib's run
def crib_run(ob):
    """A SceneRun over the Crib (Area_Crib, RealInitArea 0x005498F0): where the toys made before any
    area exists (the case's InitFillOnce / LoadToyz in InitCase) are DLLNew'd.  PORT: a SceneRun
    without a scene."""
    import sceneanim as SA
    r = SA.SceneRun.__new__(SA.SceneRun)
    r.name = 'Crib'
    r.session = ob
    r.sc = {'sprites': []}
    r.st = {'product': ob.shl.f278, 'flags': {}, 'choices': {}}
    r.rng = ob.rng
    r.events = ob.events
    r.statics = ob.statics
    r.tick = ob.tick
    r.vars = {}
    r.strips = {}
    r.props = {}
    r.beh = {}
    r.toys = []
    r.area = []
    r.crib = ob.crib
    r.case = None
    r.shl = ob.shl
    r.stage = r.xstage = None
    r.playpen = ob.playpen
    r.gone = []
    r.mod = None
    return r


def owner_run(ob, t):
    """The SceneRun whose toys list has t."""
    for r in [ob.crib_run] + ob.runs():
        if any(q is t for q in r.toys):
            return r
    return None


def beh_of(run, q):
    """A toy's behaviour for a caller of `run`: its own area's, when the toy is not one of the run's (the port's
    per-area dicts)."""
    if run.props.get(q['id']) is not q and getattr(run, 'session', None) is not None and 'toy' in q:
        home = owner_run(run.session, q)
        if home is not None:
            return home.beh.get(q['id'])
    return run.beh.get(q['id'])


def rehome(ob, t, run):
    """The toy's bookkeeping (behaviour, toys list, props, its clip / draw closures) moves to `run`
    (the port's per-area dicts; the original has one sprite list)."""
    old = owner_run(ob, t)
    if old is run:
        return
    b = None
    if old is not None:
        old.toys[:] = [q for q in old.toys if q is not t]
        b = old.beh.pop(t['id'], None)
        old.props.pop(t['id'], None)
    base, k = t['id'], 1
    while t['id'] in run.beh or t['id'] in run.props:  # the port's ids are per run: '~k' when taken
        t['id'] = '%s~%d' % (base, k)
        k += 1
    run.toys.append(t)
    run.props[t['id']] = t
    if b is not None:
        run.beh[t['id']] = b
        b.run = run
        if t.get('ballz') is not None:               # (its body: the cursor it swings from)
            t['ballz'].run = run
        from toybeh._foley import clip_to_playpen
        t['clip'] = lambda: clip_to_playpen(run, t)
        if hasattr(b, 'draw_items'):
            t['toy_draw'] = lambda: b.draw_items(run, t)
    for q in t['vars'].get('hosted') or []:          # a toy hosting toys (tools/toybeh/_toy_host.py)
        if q is not None and 'toy' in q:
            rehome(ob, q, run)


def grabbable(run, t):
    """PORT: a toy without a ported class (tools/toybeh) made for the shelf gets the AlpoSprite /
    ToySprite defaults of toybeh/_grab.py GrabToy (pick up, drop, put back); a ported class
    lacking them gets GrabToy's for the ones it lacks (tools/closet.py make_grabbable)."""
    from toybeh._grab import GrabToy
    from toybeh._toy import Toy
    b = run.beh[t['id']]
    if type(b) is Toy:
        g = GrabToy(run, t)
        g.__dict__.update(b.__dict__)
        run.beh[t['id']] = g
    else:
        import closet
        closet.make_grabbable(run, t)


# ----------------------------------------------------------------------------- the host keys
def host_name(case):
    """Host +9 for the case: sprintf("%s %d", "Case", session id) (InitHost 0x0053CC90)."""
    return 'Case %d' % case.sid


def init_fill_once(reg, shl, name, real_fill_once):
    """Host::InitFillOnce 0x0053CDE0 (see the docstring).  The key is in the registry at once, the list of
    toys only at a quit: after a crash in the first session the host is empty for good  [ORIG-BUG OB-300]"""
    key = "Host %s's OnceOnly" % name
    once = reg.get(key, -1)
    mode = shl.f278
    if once == -1:
        real_fill_once(mode, False)
    elif once == 0 and mode != 0:
        real_fill_once(1, True)
    elif once == 1 and mode != 1:
        real_fill_once(0, True)
    reg.set(key, mode)


def init_lair_host(ob, lair):
    """Sprite_Lair::InitLair 0x0057A040's InitHost(3, false, 0): "Host Lair <id>'s OnceOnly" (its
    RealFillOnce is empty), the id the lair's own.  Nothing else reads it, and ~Host's SaveToyz finds no toys."""
    init_fill_once(ob.reg, ob.shl, 'Lair %d' % lair['sid'], lambda m, r: None)


# ----------------------------------------------------------------------------- the case
def init_case_host(case):
    """InitCase's InitHost(2, true, 10) 0x0053CC90 (the door is not made yet) and its
    InitFillOnce; `case.run` is the session (Oberon)."""
    ob = case.run
    case.sid = case.s['sid'] = ob.new_session_id(CASE_SID_START)
    case.s['vars']['hosted'] = [None] * 10
    case.s['vars']['eopen'] = 2
    case.s['vars']['slotted'] = True
    init_fill_once(ob.reg, ob.shl, host_name(case), lambda m, r: real_fill_once(case, m, r))


def real_fill_once(case, mode, refill):
    """Sprite_Case::RealFillOnce(mode, refill) 0x0055CCC0, then FixRects(1)."""
    if not refill:
        for slot, name in enumerate(FIRST):
            init_fill_toyz(case, name, 0, slot)
    if mode in (0, 1, 2):
        for slot in range(3, 9):
            name = SHELF[slot][mode]
            if name is not None:
                init_fill_toyz(case, name, 0, slot)
    case.fix_rects(True)


def init_fill_toyz(case, name, index, slot):
    """Host::InitFillToyz(name, index, slot) 0x0053CEC0 into the case."""
    hosted = case.s['vars']['hosted']
    if hosted[slot] is not None:
        return
    ob = case.run
    r = ob.crib_run
    t = r.dll_new(name, index)
    r.init_toy(t, True)
    grabbable(r, t)
    move_alpo_to_host(case, r, t, slot)


def put_away(t):
    """The start of the shelves' AddAlpoExtraCode (Host vslot 0x28): Sprite_Case's 0x0055F140, the
    Kitchen cabinets' 0x0055BC90 and the Circus wagon shelves' 0x10002000: GetCleanUpOrder (vslot
    0x1C8, +0x3B9C) 1 -> 0 and adj 0xE 1 -> 0."""
    v = t['vars']
    if v.get('cleanup_order', 1) == 1:
        v['cleanup_order'] = 0
    if v['adj'][0xE] == 1:
        v['adj'][0xE] = 0


def move_alpo_to_host(case, run, t, slot):
    """Oberon::MoveAlpoToHost(t, the case's host, slot) 0x0054A610: Host::RemAlpo from its parent
    (the Crib or an area: XSprite::FixStage, RemInHostExtraCode), Host::AddAlpo into the slot ->
    AddInHostExtraCode(EOpen 2): UpdateFilmstripAndRect (ToySprite 0x005680E0)."""
    if run.in_area(t):
        if run.xstage is not None:
            run.xstage.fix_stage(t)                  # Area::RemAlpoExtraCode -> XSprite::FixStage
        run.area_remove(t)
        run._rem_in_host(t)
    elif any(q is t for q in run.crib):
        run.crib[:] = [q for q in run.crib if q is not t]
        run._rem_in_host(t)
    elif t['vars'].get('host_toy') is not None:     # out of a toy's Host (Sprite_Bask::PutStuffInShelf)
        h = t['vars']['host_toy']
        hb = run.beh.get(h['id'])
        if hb is not None:
            hb.host_remove(run, h, t)
    case.s['vars']['hosted'][slot] = t
    b = run.beh.get(t['id'])
    if hasattr(case, 'added'):                       # the wagon shelves (tools/scenebeh/Gypsy_Circus.py)
        case.added(run, t)
        if b is not None:
            t['vars']['shelf_host'] = lambda: case.fix_rects(run, case.s, True)     # a frame change's (0x0052219F)
            b.add_in_host_extra(run, t, case.s['vars']['eopen'])
            del t['vars']['shelf_host']
        run.renumber()
        return
    put_away(t)
    t['vars']['in_case'] = case.s
    if b is not None:
        t['vars']['add_host'] = 'case'                # the host AddInHostExtraCode is passed
        t['vars']['shelf_host'] = lambda: case.fix_rects(True)     # (the case itself may still be in its making)
        b.add_in_host_extra(run, t, 2)
        t['vars'].pop('add_host', None)
        del t['vars']['shelf_host']
    run.renumber()                                    # 0x0054A639


def move_alpo_to_here(ob, run, t):
    """Oberon::MoveAlpoToHere(t, -1) 0x0054A5D0 for a toy in the case: Host::RemAlpo from the case
    (RemInHostExtraCode: Reset, PushGroup GrabbedA when the cursor has it), appended to the current
    area (AddInHostExtraCode(EOpen 3): nothing)."""
    case = ob.case
    hosted = case.s['vars']['hosted']
    for i, q in enumerate(hosted):
        if q is t:
            hosted[i] = None
    t['vars'].pop('in_case', None)
    rehome(ob, t, run)
    b = run.beh.get(t['id'])
    if b is not None:
        t['vars']['rem_host'] = 'case'                # the host RemInHostExtraCode is passed
        b.rem_in_host_extra(run, t, None, None)
        t['vars'].pop('rem_host', None)
    if not run.in_area(t):
        run.area.append(t)
        run._add_in_host(t)
    run.renumber()                                    # 0x0054A5F8


def delete_toy(ob, run, t):
    """SetShouldIBeDeleted(1) (vslot 0x6C) on a toy wherever it is: to the Crib, freed at the end of the frame
    (its bookkeeping goes to the current area's run first, which frees it)."""
    rehome(ob, t, run)
    b = run.beh.get(t['id'])
    if b is not None:
        b.set_should_i_be_deleted(run, t)


def destroy_all_toys(ob):
    """Sprite_Case::DestroyAllToys 0x0055E380 (Options > Clear Supply Case, WM_COMMAND 20013; case vslot 0x2F4):
    only in the Toy Closet; the toys the case itself hosts (GetHostList(ToyzMatch, 0)), slot 0 first:
    SetShouldIBeDeleted(1)."""
    if ob.current.name != 'Toy Closet' or ob.case is None:
        return
    for t in [q for q in shelf_toys(ob.case) if q is not None and not q['vars'].get('delete')]:
        delete_toy(ob, ob.run, t)


def case_set_used(case, run):
    """Sprite_Case::SetUsed 0x0055DF20 (vslot 0x278; who used it does not matter): PlaySoundIndex(5 + (rand()>>2) % 7);
    opened up (Case Size +0x3C68 == 1) and (rand()>>2) % 10 == 0 with toys in it (GetHostList(ToyzMatch, 0)): one of them
    [draw] into the area, SetVelocity((rand()>>2) % 11 - 5, the same); then its own SetVelocity((rand()>>2) % 3 - 1, the same)."""
    def r(n):
        return (run.rand() >> 2) % n
    case.play_sound(run, 5 + r(7))
    if case.size == 1 and r(10) == 0:
        lst = [q for q in case.s['vars']['hosted'] if q is not None and 'toy' in q]
        if lst:
            t = lst[r(len(lst))]
            move_alpo_to_here(run.session, run, t)
            x = r(11) - 5
            y = r(11) - 5
            run.beh[t['id']].set_velocity(t, x, y)
    x = r(3) - 1
    y = r(3) - 1
    case.set_velocity(x, y)


def shelf_toys(case):
    """GetHostList(ToyzMatch, 1): the slots 0..8 (None where empty)."""
    return [q if q is not None and 'toy' in q else None for q in case.s['vars']['hosted'][:case.nslots]]


def fix_shelf(case):
    """Sprite_Case::FixRects 0x0055D9F0, the host part: each toy's MoveAwayFrameTo."""
    for i, t in enumerate(shelf_toys(case)):
        if t is not None:
            move_away_frame_to(t, cdiv(i, case.cols) - case.rows + 5, case.slot_rects[i], case.slot_points[i],
                               case.run)


def move_away_frame_to(t, off, cell, pt, ob=None, run=None):
    """MoveAwayFrameTo(off, cell, pt) (vslot 0x2D0), ToySprite 0x00567F10 -> MoreAwayFrameTo(AwayA
    + off, ..) 0x00567F50: the away strip's frame (+0x1A) and SetDrawRect (AlpoSprite::SetDrawRect
    0x005221C0: the rect, moved, the grab rect cleared; no ClipToPlaypen in a case); FixRects(0)
    (vslot 0x1B0).  A class's override names its own first frame (`away_index`: the Catnip
    Plant's Away[level], tools/toybeh).  `run`: the toy's run when there is no session."""
    a = t.get('away')
    if a is None:
        return
    if ob is not None and not hasattr(ob, 'crib_run'):         # case.run: the session or an area's run
        ob = getattr(ob, 'session', None)
    r = owner_run(ob, t) if ob is not None else run
    b = r.beh.get(t['id']) if r is not None else None
    base = b.away_index(r, t) if b is not None and hasattr(b, 'away_index') else a.comment_index('AwayA')
    f = base + off
    t['vars']['away_frame'] = f
    t['rect'] = S.away_frame_rect(a, f, cell, pt)
    t['vars']['moved'] = True
    t['vars']['s3BB4'] = [0, 0, 0, 0]
    if t['vars'].get('in_case'):                     # SetDrawRect's SetDirty(true): to the case
        import hold
        hold.hosted_set_dirty(r if r is not None else run, t, True)
    if hasattr(b, 'clip_override'):                  # SetDrawRect's vslot 0x20C: only AlpoSprite's own asks for the host
        b.clip_override(r, t)
    if b is not None:
        b.fix_rects(r, t, False)


def draw_ops(case):
    """Draw 0x0055F200's shelf part (size 1): DrawAwayFrameTo 0x00568080 per slot."""
    if case.size != 1:
        return []
    out = []
    for t in shelf_toys(case):
        if t is not None and t.get('away') is not None and 'away_frame' in t['vars']:
            out.append(('frame', t['away'], t['vars']['away_frame'], t['rect'][:2]))
            ob = getattr(case.run, 'session', None)
            o = owner_run(ob, t) if ob is not None else None
            b = o.beh.get(t['id']) if o is not None else None
            if b is not None and hasattr(b, 'away_ops'):      # Sprite_Pict's override (vslot 0x2D8)
                out.extend(b.away_ops(t))
    return out


def run_clicks(case, run):
    """Host::RunClicks 0x0053D0E0 over the shelf (after the door, slot 9): slots 8..0, each toy's
    Host vslot 0 RunClicks."""
    for t in reversed(shelf_toys(case)):
        if t is None or case.s['vars']['hosted'].count(t) == 0:
            continue
        o = owner_run(run.session, t)
        b = o.beh.get(t['id']) if o is not None else None
        if b is not None and hasattr(b, 'click'):
            b.click(run, t)


def run_always(case, run):
    """Host::RunAlways 0x0053D150 over the shelf (reverse slot order): each toy's Host vslot 4 (the
    bowls', the seeds' and the vases' own: their timers go on in the case), else AlpoSprite's."""
    for t in reversed(shelf_toys(case)):
        if t is None:
            continue
        o = owner_run(run.session, t) if run.session is not None else run
        b = o.beh.get(t['id']) if o is not None else None
        if b is not None and hasattr(b, 'run_always'):
            b.run_always(run, t)
        else:
            alpo_run_always(t)


def contains_pet(t):
    """AlpoSprite::GetContainsPet 0x005227A0 (vslot 0x214): a PetzMatch over its own Host finds a
    pet (a pet lying in the Wicker Basket)."""
    return any(q is not None and 'pet' in q for q in t['vars'].get('hosted') or ())


def get_drop_test(case, run, t, is_open=True):
    """Sprite_Case::GetDropTest(t) 0x0055D3B0: t's draw point or the cursor in the case's draw rect,
    else 0; t GetCaseable (vslot 0x144) and not GetContainsPet (vslot 0x214) with its draw point or
    the cursor in the shelf rect (+0x3D44) -> 2; else the case's parent an Area -> 1, else 0.
    The minimized case answers 2 as well, where its unseen shelf's edge reaches under it.  `is_open`: a cabinet's
    (Sprite_Cabn 0x0055B210) asks that its host state +0x353C be 2 too (0x0055B2AF)."""
    from scenebeh._engine import get_draw_point
    from toybeh._grab import cursor_in
    r = case.s['rect']
    x, y = get_draw_point(t)

    def inside(q):
        return (q[0] <= x < q[2] and q[1] <= y < q[3]) or cursor_in(run, q)
    if not inside(r):
        return 0
    if t['vars'].get('caseable', True) and not contains_pet(t) and is_open:
        if inside(case.toyz):
            return 2
    return 1 if run.in_area(case.s) else 0


def toy_run(case, run, t):
    """The run whose behaviour table has t (the port's per-area dicts)."""
    ob = getattr(run, 'session', None)
    return (owner_run(ob, t) if ob is not None else None) or run


def more_room(case, run, t):
    """GetMoreRoom (vslot 0x1AC): AlpoSprite's is false."""
    r = toy_run(case, run, t)
    b = r.beh.get(t['id'])
    return b is not None and hasattr(b, 'get_more_room') and b.get_more_room(r, t)


def into_container(case, run, host, q):
    """`host`'s Host vslot 0x14 MoveAlpoInside(q, NULL): the paint brush (+0x3670 = 0x14) into the Paint Can
    (adj 2 0x14, +0x3674 = 0x13), the lid (0x18) onto the present (0x18, 0x19).  q leaves its host first (the
    port's bookkeeping: both in one run)."""
    import hold
    slots = case.s['vars']['hosted']
    old, home = toy_run(case, run, q), toy_run(case, run, host)
    if any(x is q for x in slots):
        for i, x in enumerate(slots):
            if x is q:
                slots[i] = None
        q['vars'].pop('in_case', None)
        q['vars'].pop('host_toy', None)
        b = old.beh.get(q['id'])
        if b is not None:
            b.rem_in_host_extra(old, q, None, None)
    else:
        hold.rem_alpo(old, q)
    if old is not home:
        rehome(run.session, q, home)
    return home.beh[host['id']].move_alpo_inside(home, host, q, None)


def spurt_from_shelf(run, t, speed, angle):
    """AlpoSprite::SpurtFromShelf 0x00523B30 (vslot 0x1F4)(int speed, int angle): +0x3BD8 = (double)
    speed, +0x3BE0 = (double)angle, DoDefaultPhysics(1) (vslot 0x2C4).  Its callers pass 0x1E and
    ((rand() >> 2) & 0xFF) - 0x80, a pet's 256-step angle, where +0x3BE0 is in radians: a random
    direction either way, wrapped by the physics [ORIG-BUG OB-221]."""
    t['vars']['s3BD8'] = float(speed)
    t['vars']['s3BE0'] = float(angle)
    run.beh[t['id']].do_default_physics(run, t, True)


def move_alpo_inside(case, run, t, by):
    """Sprite_Case::MoveAlpoInside(t, by) 0x0055D510 (decomp + disassembly at 0x0055D7EA): t's
    draw point; a container on the shelf that takes it (into_container) -> True, else one t is for,
    taken into t first, whose slot t then gets; else the empty slot whose rect centre (C /2) is nearest (sqrt, strictly less, from 32000.0) -> Oberon::MoveAlpoToHost(t, the
    case, slot), PushEventToAllPetz(1, t, by, 0) when `by`, slot_points[slot].x = (rand()>>2) % 6
    - 3, MoveAwayFrameTo(slot / cols - rows + 5, slot_rects[slot], slot_points[slot]),
    PutStuffInShelf (vslot 0x1D0: empty but Sprite_Bask's, tools/toybeh/_sprite_bask.py) -> True.
    No empty slot: `by` basket-like (vslot 0x244: a basket emptying itself) -> SpurtFromShelf(0x1E,
    ((rand() >> 2) & 0xFF) - 0x80) (0x0055D9CA); -> False.  The wagon shelf's is the same (its DLL's copy)."""
    import math
    from scenebeh._engine import get_draw_point
    x, y = get_draw_point(t)

    def nearest(ok):
        best, slot = 32000.0, -1
        for i, q in enumerate(case.s['vars']['hosted'][:case.nslots]):
            if not ok(q):
                continue
            c = case.slot_rects[i]
            dx, dy = float(cdiv(c[0] + c[2], 2) - x), float(cdiv(c[1] + c[3], 2) - y)
            d = math.sqrt(dx * dx + dy * dy)
            if d < best:
                best, slot = d, i
        return slot
    v, slots = t['vars'], case.s['vars']['hosted']
    if v.get('s3670', -1) != -1:                     # 0x0055D5B0: what goes into a container
        i = nearest(lambda q: q is not None and q['vars']['adj'][2] == v['s3670'] and more_room(case, run, q))
        if i != -1:
            return into_container(case, run, slots[i], t)
    slot = -1
    if v.get('s3674', -1) != -1 and more_room(case, run, t):        # 0x0055D6CE: a container
        slot = nearest(lambda q: q is not None and q['vars']['adj'][2] == v['s3674'])
        if slot != -1:
            into_container(case, run, t, slots[slot])
    if slot == -1:
        slot = nearest(lambda q: q is None)
    if slot == -1:
        run.event(t, 'log', 'ShelfSprite::MoveAlpoInside() - No available spot!')
        import spritesearch as SS
        if by is not None and SS.is_basket_like(by):
            spurt_from_shelf(run, t, 0x1E, ((run.rng.rand() >> 2) & 0xFF) - 0x80)
        return False
    move_alpo_to_host(case, run, t, slot)
    if by is not None:
        run.event(t, 'petEventFrom', 1, by)
        if getattr(case, 'drop_sound', False):       # Sprite_Cabn +0x3CAC (the fridge) 0x0055B676
            run.sound(case.s, 7 + (run.rng.rand() >> 2) % 2, 0, 100, 0, 0)
    case.slot_points[slot] = (crand6(run.rng), case.slot_points[slot][1])
    move_away_frame_to(t, cdiv(slot, case.cols) - case.rows + 5, case.slot_rects[slot], case.slot_points[slot],
                       case.run, run)
    b = run.beh.get(t['id'])
    if b is not None and hasattr(b, 'put_stuff_in_shelf'):   # PutStuffInShelf (vslot 0x1D0) 0x0055D87A:
        b.put_stuff_in_shelf(run, t, case)                   # AlpoSprite's is empty (Sprite_Bask's)
    return True


# ----------------------------------------------------------------------------- Save / LoadToyz
def alpo_info(t):
    """AlpoInfo::CopyAlpoInfo 0x0053C880: path (+0x389A), name (+0x369A), class index (+0x39A0),
    session id (+0x3698), the draw rect (vslot 0x28), adj[0..36] (vslot 0x18C)."""
    adj = list(t['vars'].get('adj') or [])
    adj = (adj + [-1] * N_ADJ)[:N_ADJ]
    return {'toy': t['toy'], 'name': t['vars'].get('name') or t['toy'], 'index': t.get('cls', 0),
            'sid': t.get('sid', 0), 'rect': list(t['rect']), 'adj': adj}


def save_toyz(ob, name, children):
    """Host::SaveToyz(true) 0x0053DE60 (see the docstring)."""
    if not (ob.shl.f2C and ob.shl.f30):
        return
    infos = [alpo_info(t) for t in children     # (PORT: Sprite_Dirt, a dig's passing dirt, not saved)
             if t is not None and 'toy' in t and t['toy'] != 'Dirt' and t['vars'].get('saveable', True)
             and not t['vars'].get('delete')]      # GetHostList: Match::ScreenAlpo 0x00545980
    if infos:
        ob.reg.set("Host %s's ListSize" % name, len(infos))
        ob.reg.set("Host %s's AlpoInfo" % name, infos)
    else:
        ob.reg.delete("Host %s's ListSize" % name)
        ob.reg.delete("Host %s's AlpoInfo" % name)


def save_all(ob):
    """The areas' destructors at shutdown (KillOberon 0x00549AF0), the Crib first: Host::~Host 0x0053CB20 of
    each = its SaveToyz(true) (none for the Trns; the Crib's: what found no place in the case), then its children's destructors in the
    list's order, the case among them: the numbered records (Carrot, Coal, Xmas Tree) are given out in that
    order.  Nothing of the session is changed (faithful/toyguard.js runs it in play)."""
    save_toyz(ob, 'Crib', ob.crib)                   # (nothing reads it back)
    kill_children(ob, None, ob.crib)
    for a in ob.areas:
        if a.run is not None:
            if not a.trn:
                save_toyz(ob, a.name, a.run.area)
            kill_children(ob, a.run, a.run.area)


def kill_children(ob, run, children):
    """Host::~Host's loop at shutdown: every child's destructor.  `run` None: the child's owner run."""
    for q in list(children):
        if q is ob.case.s:
            ob.case.save(ob.reg)                     # ~Sprite_Case 0x0055C4C0, then its own ~Host
            save_toyz(ob, host_name(ob.case), shelf_toys(ob.case))
            destroy_toys(ob, None, [t for t in shelf_toys(ob.case) if t is not None])
        elif 'toy' in q:
            destroy_toys(ob, run, [q])
        elif run is not None:
            b = run.beh.get(q['id'])
            if hasattr(b, 'save_shelf'):             # the wagon shelves (tools/scenebeh/Gypsy_Circus.py)
                b.save_shelf(ob)
            if hasattr(b, 'save_prop'):              # a prop's dtor: SetInstData (_engine.inst_save)
                b.save_prop(ob, q)


def destroy_toys(ob, run, toys):
    """The toys' own destructor tails as their host frees them at shutdown: a class's `destroy`
    (the Paint Can's and its brush's colour, the can's own Host::SaveToyz: tools/toybeh/
    _sprite_pcan.py; the Treasure Chest's and the Goldfish Bowl's Host::SaveToyz: _toy_host.py
    save_hosted; the picture frames' and clocks' values: tools/sprite_pict.py save_values).  PORT: only those classes; the other toy hosts' Host::~Host SaveToyz is not
    modelled.  `run` None: the toy's owner run."""
    for t in toys:
        r = run if run is not None else owner_run(ob, t)
        b = r.beh.get(t['id']) if r is not None else None
        if b is not None and hasattr(b, 'destroy'):
            b.destroy(ob, r, t)


def saved(reg, name):
    """GetInstData "Host %s's ListSize" then its AlpoInfo."""
    n = reg.get("Host %s's ListSize" % name, 0)
    return list(reg.get("Host %s's AlpoInfo" % name, []))[:n] if n > 0 else []


def load_one(run, rec):
    """One AlpoInfo of Host::LoadToyz 0x0053DB60: DLLNew(2, path, index), +0x3698, SetDrawRect,
    SetAdjValue x37, InitToy(0, NULL) (no first draws), its own LoadToyz (Host vslot 0xC: a class's
    `load_toyz`: the Paint Can's, the Treasure Chest's, ...)."""
    t = run.dll_new(rec['toy'], rec['index'])
    t['sid'] = rec['sid'] or OLD_SID
    t['rect'] = list(rec['rect'])                    # SetDrawRect; not clipped: it has no host before InitToy
    t['vars']['moved'] = True
    t['vars']['s3BB4'] = [0, 0, 0, 0]
    t['xs_dirty'] = t['xs_whole'] = True
    b = run.beh.get(t['id'])
    if hasattr(b, 'clip_override'):                  # (the Auto-Rolling Ball's asks for no host)
        b.clip_override(run, t)
    t['vars']['adj'] = list(rec['adj'])
    run.init_toy(t, False)
    b = run.beh.get(t['id'])
    if b is not None and hasattr(b, 'load_toyz'):
        b.load_toyz(run, t)
    return t


def load_toyz_area(run, name):
    """Host::LoadToyz for an area: a "Hole" -> MakeHoleHere(the rect's centre), what was buried in it not loaded
    [ORIG-BUG OB-301]; else the toy,
    Host::MoveAlpoInside 0x0053E1E0 (Oberon::MoveAlpoToHere: appended)."""
    for rec in saved(run.session.reg, name):
        if rec['name'] == 'Hole':
            import digsprites
            r = rec['rect']
            digsprites.make_hole_here(run, cdiv(r[0] + r[2], 2), cdiv(r[1] + r[3], 2))
            continue
        t = load_one(run, rec)
        run.move_to_area(t)


def load_toyz_case(case):
    """InitCase's LoadToyz (vslot 0xC) at its end: each toy MoveAlpoInside(toy, NULL) (a draw)."""
    ob = case.run
    r = ob.crib_run
    for rec in saved(ob.reg, host_name(case)):
        t = load_one(r, rec)
        grabbable(r, t)
        move_alpo_inside(case, r, t, None)


def toys_to_load(reg, name):
    """The toy DLLs a LoadToyz will make, those inside a toy host included (faithful/caseshelf.js loads
    them ahead)."""
    out = []
    for rec in saved(reg, name):
        if rec['name'] != 'Hole':
            out += [rec['toy']] + toys_to_load(reg, '%s %d' % (rec['name'], rec['sid']))
    return out
