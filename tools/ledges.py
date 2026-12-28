"""An Area's Ledge list (Area +0x650, count +0x654) and the Ledge objects (mirror: faithful/ledges.js).

The ledges a playscene's DLL makes in RealInitArea (extract/scenes/*.json `ledges`, the run's
`run.ledges` = [(id, rect), ...] filtered by `when`) and the ones a toy adds and removes at run
time (Sprite_Stol, tools/toybeh/_sprite_stol.py: Area::AddLedge 0x00527530 / RemoveLedge
0x00527610).  One list per run: `run.ledges` is what the toy physics reads (area vslot 0x50
GetLedgeList(.., .., true): every ledge), run.vars['ledgeObjs'] the same ledges as Ledge objects in
the same order (the pets' code: tools/goalledge.py, tools/pethand.py).  Each Ledge's rect is the
very list its run.ledges entry holds, so Ledge::SetBounds (in place) is seen by both.

  Ledge::Ledge 0x00542FC0 (rect, bool, bool), Ledge::SetBounds 0x00543130
  Area::AddLedge 0x00527530: appended (the array grown to max(2 * capacity, 1, count + 1) and
    copied first; no other logic)
  Area::RemoveLedge 0x00527610: the first entry equal to it; the entries after it moved down one,
    count - 1.  Not found: the index is -1 and the move loop starts at entry 0 (entry 0 written to
    the slot before the array, then 1 -> 0, ...): every entry shifts down one and the count drops
    (an original bug; the port's callers always remove a ledge they added: never reached).

A ledge id (toyphys' +0x367C, `vars['s367C']`) is its index in the scene JSON for the area's own
ledges and DYN_ID0 + n for a ledge added at run time.  A Ledge is an XSmartObject: deleting one
(vslot 2, Sprite_Stol::RemInHostExtraCode) empties every XTSmartPtr to it (the pets' +0x4960 /
+0x4BC0 ...: `remove_ledge` sets the pets' brain fields that hold it to None); a toy's +0x367C is
a plain pointer and is left dangling (the port keeps the rect it had in run.vars['deadLedges']).
"""

DYN_ID0 = 1000          # PORT: the ids of the ledges added at run time


class Ledge:
    """Ledge (vtable 0x0059E19C, 0x30 bytes; ctor 0x00542FC0 (rect, bool, bool)): +4/+8 XDLink,
    +0xC..+0x18 rect (L, T, R, B), +0x1C/+0x20/+0x24 the interested sprites (pfvector of
    XTSmartPtr<AlpoSprite>), +0x28 the ctor's first bool, +0x29 the second (SetPetsAllowed
    0x00543120: GetLedgeList(.., .., false) keeps only these), +0x2C the pets standing on it
    (StateBeOnLedge enter ++, exit --).  The ctor has no logic beyond the copies.
    `idx` = the ledge's id (the one toyphys keeps at +0x367C).  The +0x1C list is also where
    tools/pethand.py's StateDropped (0x004A5BC8) puts a pet dropped on it."""

    def __init__(self, rect, f28, f29, idx=None):
        self.rect = list(rect)
        self.f28 = int(bool(f28))
        self.f29 = int(bool(f29))
        self.f2C = 0
        self.interested = []
        self.idx = idx

    def set_bounds(self, rect):
        """Ledge::SetBounds 0x00543130: a different rect is copied (in place: run.ledges shares
        the list), then each interested sprite's FixLedgeMove (vslot 0x1EC)(this) runs.  For pets
        that is AlpoSprite::FixLedgeMove 0x00520870 (`ret 4`), as for every toy class (no
        override in the exe's vtables or the DLLs'): nothing follows the ledge."""
        if list(rect) != self.rect:
            self.rect[:] = list(rect)

    def add_interested(self, sp):
        """The inlined `if (!contains) push_back` of JumpToSpriteLedge2 0x0048EDE0."""
        if not any(s is sp for s in self.interested):
            self.interested.append(sp)

    def __repr__(self):
        return '<Ledge %s %s %d%d n%d>' % (self.idx, self.rect, self.f28, self.f29, self.f2C)


def _upgrade(L, f28):
    """Give a Ledge built elsewhere any field the pets' code reads that it lacks."""
    if not hasattr(L, 'f28'):
        L.f28 = int(bool(f28))
    if not hasattr(L, 'f2C'):
        L.f2C = 0
    if not hasattr(L, 'interested'):
        L.interested = []
    return L


def run_ledges(run):
    """The current Area's Ledge list (+0x650): built once per run from run.ledges into
    run.vars['ledgeObjs'] (each Ledge sharing its entry's rect list), the scene JSON's args
    [+0x28, +0x29] per ledge; the ledges added since are appended by add_ledge."""
    src = run.sc.get('ledges') or []
    lst = run.vars.get('ledgeObjs')
    if lst is None:
        lst = []
        for k, (i, r) in enumerate(run.ledges):
            a = (src[i].get('args') or [0, 0]) if i < len(src) else [0, 0]
            L = Ledge(r, a[0], a[1], i)
            L.rect = r                                   # the same list: SetBounds seen by both
            lst.append(L)
        run.vars['ledgeObjs'] = lst
    else:
        for L in lst:
            i = getattr(L, 'idx', None)
            a = (src[i].get('args') or [0, 0]) if i is not None and i < len(src) else [0, 0]
            _upgrade(L, a[0])
    return lst


def ledge_by_id(run, lid):
    """A toyphys ledge id (+0x367C) -> the Ledge, or None."""
    if lid is None:
        return None
    for L in run_ledges(run):
        if getattr(L, 'idx', None) == lid:
            return L
    return None


def new_ledge(run, rect, f28, f29):
    """`new Ledge(rect, f28, f29)` (OperatorNew(0x30) + 0x00542FC0) with a fresh id."""
    n = run.vars.get('ledgeNextId', DYN_ID0)
    run.vars['ledgeNextId'] = n + 1
    return Ledge(rect, f28, f29, n)


def add_ledge(run, L):
    """Area::AddLedge 0x00527530 on the run's area: appended to the list (and to run.ledges, the
    same rect list)."""
    lst = run_ledges(run)
    lst.append(L)
    run.ledges.append((L.idx, L.rect))


def remove_ledge(run, L):
    """[ORIG-BUG OB-64] Area::RemoveLedge 0x00527610 on the run's area: the entry taken out, the later ones moved
    down (see the module docstring for the not-found case)."""
    lst = run_ledges(run)
    for k, q in enumerate(lst):
        if q is L:
            del lst[k]
            break
    for k, (i, r) in enumerate(run.ledges):
        if r is L.rect:
            del run.ledges[k]
            break


def delete_ledge(run, L):
    """The Ledge's scalar deleting dtor (vslot 2, `push 1; call [edx+8]`): XSmartObject's dtor
    empties the XTSmartPtrs to it: the pets' XTSmartPtr<Ledge> fields holding it (+0x4960 f496C,
    +0x4BC0 f4BCC) become None.  +0x367C (AlpoSprite, a pet's f367C or a toy's s367C) is a plain
    pointer and dangles: its last rect is kept for toyphys (run.vars['deadLedges'])."""
    run.vars.setdefault('deadLedges', {})[L.idx] = list(L.rect)
    for s in list(run.area) + list(run.crib):
        b = getattr(s.get('pet'), 'brain', None) if isinstance(s, dict) else None
        if b is None:
            continue
        for k in SMART_FIELDS:
            if getattr(b, k, None) is L:
                setattr(b, k, None)


SMART_FIELDS = ('f496C', 'f4BCC')       # the pets' XTSmartPtr<Ledge> members (tools/goalledge.py)
