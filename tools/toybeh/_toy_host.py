"""A toy that is also a Host: the exe's Host sub-object (+0x3430) of a ToySprite that keeps other
toys inside it (the treat boxes, the seed boxes, the paint can, the spray bottle).  Mirror:
faithful/toybeh/_toy_host.js.

Host::InitHost(EOpen, slotted, n) 0x0053CC90 (from the class's InitToyHostStuff): the name +9 =
sprintf("%s %d", LoadInfo name +0x369A, session id +0x3698), +8 = 1, +0x10C = EOpen, then vslot 0x18
InitFillOnce 0x0053CDE0: "Host %s's OnceOnly" (default -1) -> RealFillOnce(shl+0x278, false); 0 and
the mode != 0 -> RealFillOnce(1, true); 1 and the mode != 1 -> RealFillOnce(0, true); OnceOnly = the
mode (tools/caseshelf.py init_fill_once).  The base Host::RealFillOnce 0x00520580 is empty.

The hosted sprites (the port's t['vars']['hosted'], EOpen t['vars']['eopen']; spritesearch.host_of
reads both):
  Host::RunClicks 0x0053D0E0 (the toy's Host vslot 0, before its own AlpoSprite::RunClicks):
    +8 set and EOpen >= 1: the children last first, each one's Host vslot 0; EOpen 1 stops after
    the first non-NULL child (the one on top).
  Host::RunAlways 0x0053D150 (AlpoSprite::RunAlways 0x00521680 first calls it): every child, last
    first, whatever the EOpen.
  Host::RunUpdate 0x0053D1B0: the children only for EOpen 3 (none of these toys).
  Host::RemAlpo 0x0053E760: the slot cleared, then the host's RemAlpoExtraCode (Host vslot 0x2C),
    then the child's RemInHostExtraCode(host, NULL, NULL) (vslot 0x204).
  Host::AddAlpo 0x0053E570 -> the child's AddInHostExtraCode(host) (vslot 0x200).
A child the cursor grabs (AlpoSprite::RunClicks 0x00521210, its host not the current area and
adj[4] == -1) goes Oberon::MoveAlpoToHere(child, -1) 0x0054A5D0: Host::RemAlpo from this toy, then
appended to the area (Host::AddAlpo, EOpen 3): take_out.

The session id +0x3698: AlpoSprite::DoInitDownload 0x00520FD0 sets -1; ToySprite::InitToy
0x00567BA0's InitAlpoSprite(own LoadInfo, 6) -> SetLoadInfo 0x00521010 (same LoadInfo: no copy)
-> FixSessionID 0x00521190: below 100 (word 0x0059C4C8) -> GetNewSessionID(100) 0x00526690 (the
first id from 100 no sprite / adopted pet has), so the first box's host is "Bone Treat Box 100".
Every toy gets its id so (SceneRun.init_toy: InitToy's vslot 0x1F8), a loaded one first the id it was saved with.
Without a session (a SceneRun alone) there is no
registry: InitFillOnce takes the -1 path and the id is 100.  rand() draws: none here (the
children's ctors / InitToyExtraCode draw)."""
from toybeh._grab import GrabToy, run_clicks
from scenebeh._engine import alpo_run_always


SID_MIN = 100                 # FixSessionID's floor (0x0059C4C8)


def fix_session_id(run, t):
    """AlpoSprite::FixSessionID 0x00521190 (from InitToy's SetLoadInfo, and Host::LoadToyz): an id
    below 100, or one another sprite of g_Oberon+0x4C has -> GetNewSessionID(max(id, 100)): the first id from
    there on that no sprite and no adopted pet has.  (The toys: those that carry their id in the port.)"""
    ob = getattr(run, 'session', None)
    used = ob.sprite_ids(True, t) if ob is not None else \
        {q.get('sid', -1) for q in run.toys + run.crib if q is not t and q['id'] in run.beh}
    sid = t.get('sid', -1)
    if sid < SID_MIN or sid in used:
        sid = max(sid, SID_MIN)
        t['sid'] = None                              # (not on the list yet: it does not count itself)
        if ob is not None:
            sid = ob.new_session_id(sid)             # (a toy about to be deleted does not count here, only above)
        else:
            while sid in used:
                sid += 1
    t['sid'] = sid
    return sid


def host_name(t):
    """Host +9: sprintf("%s %d", LoadInfo name +0x369A, +0x3698) (InitHost 0x0053CCF8)."""
    return '%s %d' % (t['vars'].get('name') or t['toy'], t.get('sid', 0))


def registry(run):
    ob = getattr(run, 'session', None)
    return getattr(ob, 'reg', None) if ob is not None else None


def init_host(run, t, eopen, real_fill_once):
    """Host::InitHost(eopen, false, 0) 0x0053CC90 and its InitFillOnce 0x0053CDE0."""
    fix_session_id(run, t)
    v = t['vars']
    v['hosted'] = []
    v['eopen'] = eopen
    v['slotted'] = False
    reg = registry(run)
    if reg is None:
        real_fill_once(run.st.get('product', 2), False)
        return
    import caseshelf as CS
    CS.init_fill_once(reg, run.shl, host_name(t), real_fill_once)


def beh_of(run, q):
    """The behaviour of a hosted sprite.  A box on the case shelf is run with the current area's `run`, but what is in
    it may be another run's (the port's per-area dicts, ids per run): then its owner's."""
    if run.props.get(q['id']) is not q and getattr(run, 'session', None) is not None and 'toy' in q:
        import caseshelf as CS
        home = CS.owner_run(run.session, q)
        if home is not None:
            return home.beh.get(q['id'])
    return run.beh.get(q['id'])


def delete_child(run, q):
    """q's SetShouldIBeDeleted(1) (vslot 0x6C).  PORT: its bookkeeping goes to `run` first, which frees it: with
    its toy on the case's shelf it is another run's."""
    if getattr(run, 'session', None) is not None:
        import caseshelf as CS
        if CS.owner_run(run.session, q) is not None:
            CS.rehome(run.session, q, run)
    b = run.beh.get(q['id'])
    if b is not None:
        b.set_should_i_be_deleted(run, q)


class ToyHost(GrabToy):
    """A ToySprite with a Host part whose children are toys (GrabToy: its own AlpoSprite::RunClicks
    runs, as for every toy the cursor can pick up)."""

    EOPEN = 1

    def hosted(self, t):
        return t['vars'].setdefault('hosted', [])

    # -- Host vslots -----------------------------------------------------------------------
    def click(self, run, t):
        """The Host RunClicks slot: AlpoSprite::RunClicks 0x00521210 starts with Host::RunClicks
        0x0053D0E0 over the children (see the docstring), then the toy's own part."""
        self.host_run_clicks(run, t)
        run_clicks(run, self, t)

    def host_run_clicks(self, run, t):
        """Host::RunClicks 0x0053D0E0: EOpen 0 (0x0053D0EA): none (the closed hole, the Dancer on the case shelf)."""
        if t['vars'].get('eopen', self.EOPEN) < 1:
            return
        for q in reversed(list(self.hosted(t))):
            if q is None:
                continue
            b = beh_of(run, q)
            if b is not None and hasattr(b, 'click'):
                b.click(run, q)
            if t['vars'].get('eopen', self.EOPEN) == 1:
                break

    def run_always(self, run, t):
        """AlpoSprite::RunAlways 0x00521680: Host::RunAlways 0x0053D150 (every child, last first),
        then +0x3694 = 1.  A pet child (the Wicker Basket's): the sprite's own RunAlways
        (SceneRun.run_always_one: what it holds first)."""
        for q in reversed(list(self.hosted(t))):
            if q is None:
                continue
            if 'pet' in q:
                run.run_always_one(q)
                continue
            b = beh_of(run, q)
            if b is not None and hasattr(b, 'run_always'):
                b.run_always(run, q)
            else:
                alpo_run_always(q)
        alpo_run_always(t)

    def real_fill_once(self, run, t, mode, refill):
        """Host::RealFillOnce 0x00520580: empty."""

    def rem_alpo_extra(self, run, t, q):
        """RemAlpoExtraCode (Host vslot 0x2C) AlpoSprite 0x00522000: this's own host an AlpoSprite ->
        its FixRects(1) (the case: every shelf toy's MoveAwayFrameTo; not modelled: a toy host hosted
        by a toy); SetDirty(1) (vslot 0x4C)."""
        self.alpo_extra_dirty(run, t)

    def add_alpo_extra(self, run, t, q):
        """AddAlpoExtraCode (Host vslot 0x28) AlpoSprite 0x00521F90: as 0x00522000."""
        self.alpo_extra_dirty(run, t)

    @staticmethod
    def alpo_extra_dirty(run, t):
        """SetDirty(1) 0x00521E90 (this not hosted): +0x137 = +0x13C = 1; its host's FixRects(1) first
        (0x00521FE7 / 0x00522057): the case's on its shelf, a toy's (a treat box in a hole)."""
        s = getattr(run, 'session', None)
        if t['vars'].get('in_case') and s is not None and s.case is not None:
            s.case.fix_rects(True)
        h = t['vars'].get('host_toy')
        hb = beh_of(run, h) if h is not None else None
        if hb is not None:
            hb.fix_rects(run, h, True)
        import hold
        hold.hosted_set_dirty(run, t, True)

    def child_set_dirty(self, run, t, q, b=True):
        """AlpoSprite::SetDirty(bool) 0x00521E90 on a child: host->SetDirty(its rect, b) when its
        +0x13C is set (MoveAlpoInside's SetDrawPoint comes before it is hosted, so it is), then its region +0x160."""
        import hold
        hold.hosted_set_dirty(run, q, b)

    @staticmethod
    def draw_stacked(run, q):
        """XSprite::DrawStacked(port, 0) 0x00468690 (vslot 0x70) on a child: its Draw with its own
        draw rect as the clip (the stage's clip does not cut it: `own` items).  A pet's or a
        ToySprite3D's (ScriptSprite::Draw 0x0045C730: no clip): the item ('pet', sprite), drawn
        through its own Draw by scene.draw_sprite / xstage."""
        import scene as S
        if q.get('pet_draw'):
            return [('pet', q)]
        return [tuple(it[:4]) + (True,) for it in S.sprite_items(q, run.st)]

    # -- its own list across a quit ----------------------------------------------------------
    def load_hosted(self, run, t):
        """Host::LoadToyz 0x0053DB60 (Host vslot 0xC, from the host loading this toy): "Host %s's
        ListSize" / AlpoInfo of this toy: each one made (tools/caseshelf.py load_one) and
        Host::MoveAlpoInside 0x0053E1E0."""
        import caseshelf as CS
        reg = registry(run)
        if reg is None:
            return
        for rec in CS.saved(reg, host_name(t)):
            self.host_add(run, t, CS.load_one(run, rec))

    def save_hosted(self, ob, run, t):
        """At shutdown: Host::~Host 0x0053CB20's SaveToyz(true) of its children (vslot 0x10), then
        their own destructors."""
        import caseshelf as CS
        kids = [q for q in self.hosted(t) if q is not None]
        CS.save_toyz(ob, host_name(t), kids)
        for q in kids:
            b = beh_of(run, q)
            if b is not None and hasattr(b, 'destroy'):
                b.destroy(ob, run, q)

    def freed(self, ob, run, t):
        """Host::~Host 0x0053CB20 in play (+0x10A clear): SaveToyz(false) 0x0053DE60 (its list deleted), "Host %s's
        OnceOnly" deleted (a box loaded again later fills itself again), every child SetShouldIBeDeleted(1).
        The vtables are Host's by then: no RemAlpoExtraCode of the class.  PORT: toys only."""
        name = host_name(t)
        if ob.shl.f2C and ob.shl.f30:
            ob.reg.delete("Host %s's ListSize" % name)
            ob.reg.delete("Host %s's AlpoInfo" % name)
        ob.reg.delete("Host %s's OnceOnly" % name)
        ToyHost.free_own(self, run, t)

    def free_own(self, run, t):
        """~Host's last part: the children to the Crib, flagged for deletion."""
        for q in [q for q in self.hosted(t) if q is not None and 'toy' in q]:
            self.hosted(t)[:] = [x for x in self.hosted(t) if x is not q]
            q['vars'].pop('host_toy', None)
            b = beh_of(run, q)
            if b is not None:
                b.rem_in_host_extra(run, q, None, None)
                b.set_should_i_be_deleted(run, q)

    # -- the children ----------------------------------------------------------------------
    def new_child(self, run, t, index=1):
        """The DLL's vslot (0x2F4 / 0x2FC: DLLNew(2, "\\Resource\\Toyz\\<this toy>.toy", index) +
        dynamic_cast<ToySprite *>) and the caller's InitToy(1, NULL) (vslot 0x2DC): made in the
        Crib (SceneRun.dll_new / init_toy: its ctor and InitToyExtraCode draws)."""
        q = run.dll_new(t['toy'], index)
        run.init_toy(q, True)
        return q

    def host_add(self, run, t, q):
        """Host::MoveAlpoInside 0x0053E1E0 -> Oberon::MoveAlpoToHost(q, this, -1) 0x0054A610:
        Host::RemAlpo from where q is (the Crib), Host::AddAlpo here (appended; AddAlpoExtraCode,
        then q's AddInHostExtraCode(EOpen))."""
        if any(x is q for x in run.crib):
            run.crib[:] = [x for x in run.crib if x is not q]
            run._rem_in_host(q)
        elif run.in_area(q):
            if run.xstage is not None:
                run.xstage.fix_stage(q)
            run.area_remove(q)
            run._rem_in_host(q)
        self.hosted(t).append(q)
        q['vars']['host_toy'] = t
        self.add_alpo_extra(run, t, q)
        b = beh_of(run, q)
        if b is not None and hasattr(b, 'add_in_host_extra'):    # a pet: AlpoSprite's (g_Case only)
            b.add_in_host_extra(run, q, t['vars'].get('eopen', self.EOPEN))
        run.renumber()                                           # 0x0054A639

    def host_remove(self, run, t, q, to=None):
        """Host::RemAlpo 0x0053E760: the slot cleared, RemAlpoExtraCode (Host vslot 0x2C), then
        q's RemInHostExtraCode(host, NULL, NULL).  PORT: `to`, the run of the area it is going to, when
        `run` is another (a box on the case's shelf: the Crib's, which has no cursor)."""
        h = self.hosted(t)
        h[:] = [x for x in h if x is not q]
        q['vars'].pop('host_toy', None)
        self.rem_alpo_extra(run, t, q)
        if to is not None and to is not run:
            import caseshelf as CS
            CS.rehome(run.session, q, to)
            run = to
        b = beh_of(run, q)
        if b is not None and hasattr(b, 'rem_in_host_extra'):
            q['vars']['rem_eopen'] = t['vars'].get('eopen', self.EOPEN)      # the host it is passed
            b.rem_in_host_extra(run, q, None, None)
            q['vars'].pop('rem_eopen', None)


def take_out(run, q):
    """Oberon::MoveAlpoToHere(q, -1) 0x0054A5D0 for a toy hosted by a toy (AlpoSprite::RunClicks
    0x0052142B, the cursor took it): Host::RemAlpo from the toy, appended to the current area
    (Host::AddAlpo: AddInHostExtraCode(EOpen 3))."""
    t = q['vars'].get('host_toy')
    if t is None:
        return
    ob = getattr(run, 'session', None)
    home = run
    if ob is not None:                       # the port's per-area dicts: the box may be the
        import caseshelf as CS               # Crib run's (on the case shelf)
        home = CS.owner_run(ob, t) or run
    b = beh_of(home, t)
    b.host_remove(home, t, q, run)
    if not run.in_area(q):
        run.area.append(q)
        run._add_in_host(q)
    run.renumber()                           # 0x0054A5F8
