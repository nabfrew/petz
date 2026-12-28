"""A prop that hosts real toys in slots: the Kitchen's cabinets (the exe's Sprite_Cabn, vtable 0x005A138C) and
the Gypsy Circus' wagon shelves (Sprite_WagonShelves, the DLL's 0x10006650).  Both are the carrying case's code
again (Sprite_Case, tools/caseshelf.py), with the attributes caseshelf reads from a case: s, run, cols, rows,
nslots, toyz (the inside), slot_rects, slot_points.

  ~Host 0x0053CB20     KillTempAlpo deletes the prop when the area is left: SaveToyz(true) (+0x353A = 1), then
                       SetShouldIBeDeleted(1) on each toy; the next visit makes and loads them again.
"""
import caseshelf as CS
from scenebeh._engine import alpo_run_always


class ShelfProp:
    def __init__(self, run, p, cols, rows, inside, eopen):
        self.run, self.s = run, p
        self.cols, self.rows, self.nslots, self.size = cols, rows, cols * rows, 1
        self.name = None
        l, t, r, b = self.toyz = list(inside)
        cw, ch = CS.cdiv(r - l, cols), CS.cdiv(b - t, rows)
        self.slot_points = [(CS.crand6(run), -5) for _ in range(self.nslots)]
        self.slot_rects = [[l + cw * (i % cols), t + ch * (i // cols), l + cw * (i % cols + 1), t + ch * (i // cols + 1)]
                           for i in range(self.nslots)]
        p['vars'].update(hosted=[None] * self.nslots, eopen=eopen, slotted=True, moved=True, f3667=False, saveable=False,
                         physical=False, clipable=False)
        p['case_draw'] = self.draw_ops
        p['drop_test'] = lambda r_, t_: CS.get_drop_test(self, r_, t_, p['vars'].get('h10C', 2) == 2)
        p['move_inside'] = lambda r_, t_, by: CS.move_alpo_inside(self, r_, t_, by)

    def init_host(self, name):
        """Host::InitHost(eopen, true, slots) 0x0053CC90 (InitFillOnce) and LoadToyz (Host vslot 0xC)."""
        ob = self.run.session
        if ob is None:
            self.fill(self.run.st.get('product', 2), False)
            return
        self.name = name
        CS.init_fill_once(ob.reg, ob.shl, name, self.fill)
        for rec in CS.saved(ob.reg, name):
            t = CS.load_one(self.run, rec)
            CS.grabbable(self.run, t)
            CS.move_alpo_inside(self, self.run, t, None)

    def fill_toy(self, name, slot):
        """Host::InitFillToyz(name, 0, slot) 0x0053CEC0: nothing when the slot is taken."""
        if self.s['vars']['hosted'][slot] is not None:
            return
        t = self.run.dll_new(name)
        self.run.init_toy(t, True)
        CS.grabbable(self.run, t)
        CS.move_alpo_to_host(self, self.run, t, slot)

    def draw_ops(self):
        return CS.draw_ops(self)

    def set_dirty(self):
        self.s['xs_dirty'] = self.s['xs_whole'] = True

    def added(self, run, t):
        """Host::AddAlpo's part here (CS.move_alpo_to_host)."""
        t['vars']['host_toy'] = self.s
        CS.put_away(t)
        self.set_dirty()

    def host_remove(self, run, s, t, to=None):
        """Host::RemAlpo 0x0053E760, AlpoSprite::RemAlpoExtraCode."""
        s['vars']['hosted'][:] = [None if q is t else q for q in s['vars']['hosted']]
        t['vars'].pop('host_toy', None)
        self.set_dirty()
        b = run.beh.get(t['id'])
        if b is not None:
            t['vars']['rem_eopen'] = s['vars']['eopen']
            b.rem_in_host_extra(run, t, None, None)
            t['vars'].pop('rem_eopen', None)

    def toys(self):
        return [q for q in self.s['vars']['hosted'] if q is not None]

    def click(self, run, s):
        """Host::RunClicks 0x0053D0E0: nothing when shut (EOpen 0); the last slot first."""
        if s['vars']['eopen'] <= 0:
            return
        for t in reversed(self.toys()):
            b = run.beh.get(t['id'])
            if t['vars'].get('host_toy') is s and hasattr(b, 'click'):
                b.click(run, t)

    def run_always(self, run, s):
        for t in reversed(self.toys()):
            run.run_always_one(t)
        alpo_run_always(s)

    def update(self, run, s):
        """RunUpdate: AlpoSprite::RunUpdate (EOpen 0 / 2: not the toys'), FixRects(0)."""
        self.fix_rects(run, s, False)

    def fix_rects(self, run, s, force):
        """FixRects (Sprite_Cabn 0x0055B8B0, the wagon shelves' 0x10001E40): moved or `force`: every toy's
        MoveAwayFrameTo."""
        v = self.s['vars']
        if not v['moved'] and not force:
            return
        v['moved'] = False
        for i, t in enumerate(v['hosted']):
            if t is not None:
                CS.move_away_frame_to(t, i // self.cols - self.rows + 5, self.slot_rects[i], self.slot_points[i],
                                      self.run, self.run)

    def kill(self, run, s):
        """Host::~Host 0x0053CB20 in play: SaveToyz(true), the toys SetShouldIBeDeleted(1): what they host
        and their InstData keys go with them (`freed`).  [ORIG-BUG OB-179]"""
        if run.session.shl.f2D:                      # the last ExitArea: the children's own dtors
            self.save_shelf(run.session)
            return
        toys = self.toys()
        CS.save_toyz(run.session, self.name, toys)
        for t in toys:
            run.beh[t['id']].set_should_i_be_deleted(run, t)

    def save_shelf(self, ob):
        """Host::~Host at the shutdown: SaveToyz(true), then the toys' own dtors."""
        CS.save_toyz(ob, self.name, self.toys())
        CS.destroy_toys(ob, self.run, self.toys())
