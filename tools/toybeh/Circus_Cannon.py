"""Circus Cannon (Toyz/Circus Cannon.toy, Sprite_Cnon_C1, base Cnon_C1; Gypsy_Circus's toys):
mirror faithful/toybeh/Circus_Cannon.js.

DLL class (ctor 0x10001120, main vtable 0x10003518, Host vtable 0x100034E4).  A host: a pet or
toy put in it is fired when the fuse is clicked.
  ctor: state +0x3C70 = 4, timer +0x3C74 = 0 (vars 'state', 'timer'); physical = 0, +0x3667 = 0,
    +0x366A = 1.
  InitToyResources 0x100013B0: Cnon_C1.flm (no _Away strip; +0x1A not set, so the new
    Filmstrip's -1 is replaced by PushGroup's first frame), PushGroup "RestingA", sounds, BEvent.
  InitToyExtraCode 0x10001320: adj values, 2 rand() when `first`.
  InitToyHostStuff 0x10001540: Host::InitHost(EOpen 3, false, 0): its children run.
  Host RunUpdate 0x10001560: AlpoSprite::RunUpdate (children first), then with e = the stack
    was empty before: state 5 -> timer - 1, at <= 0 state 4 + "RestingA"; state 2 and e ->
    state 3, Launch 0x10001630, "Launch"; state 3 and e -> state 5, timer 28.  UFR.
  Draw 0x10001C80 (vslot 0x74): AlpoSprite::Draw, then in state 2 the "Spark" frame matching the
    "Fire" frame shown (spark + (cur - fire), when cur - fire < the Spark group's count), its
    bounds moved by rect.topleft - bounds(cur).topleft.
  RunClicks 0x100019A0 (Host vslot 0, in place of AlpoSprite::RunClicks: the cannon is never
    picked up; T.click): WasClicked, then in state 1 a click on "FuseLoc" -> "Fire", state 2;
    else BannerAble::s_BEvent = the cannon's BEvent 1 in state 1, 0 in the others (tools/banner.py).
  The Confetti Ball (tools/toybeh/Confetti_Ball.py, its CCannonFodder interface):
  GetDropTest 0x10001AF0 (vslot 0x1A8): __RTDynamicCast(dropped, CCannonFodder); none or state != 4
    -> 0; the dropped sprite's draw point (vslot 0x34) in the "LoadLoc" rect (0x100018F0's
    arithmetic inlined, half-open) and the fodder's slot 0(1) -> 2 (the drop goes to MoveAlpoInside),
    else 0.  Every other ported toy is no CCannonFodder: 0.
  MoveAlpoInside 0x10001C30 (Host +0x14): the fodder's slot 1(1) (its load sound), state 1,
    Host::MoveAlpoInside (toybeh/_toy_host.py host_add).
  AddAlpoExtraCode 0x10001DC0 / RemAlpoExtraCode 0x10001E10 (Host vslots 0x28 / 0x2C): EOpen
    (Host +0x10C) = 0 / 3 (the loaded ball neither runs nor is clicked), around AlpoSprite's; with a
    dialog window (g_DlgGlobals+0x24) and the EOpen changing, PostMessage(0x85D, 0x84A50000, 0)
    (shell.post_photo).
  Launch 0x10001630: the first hosted sprite (Host::GetHostList, Match) -> Oberon::MoveAlpoToHost(
    it, the cannon's host, -1); r = "LaunchLoc"'s rect (0x100018F0); speed +0x3BD8 = ((rand()>>2) %
    101 * 0.03 + 3.0) * 30.0, heading +0x3BE0 = (((rand()>>2) & 15) + 200) * pi [0x100052B8, set
    by the DLL's static init from 0x10003480] * (1 / 180.0); SetDrawPoint(((l + r) / 2, (t + b) / 2))
    (C division), DoDefaultPhysics(1) (vslot 0x2C4); the cannon's sound (rand()>>2) & 3; the
    fodder's slot 2 (the ball's state 3: it bursts on its next RunUpdate).  Nothing hosted (only a
    fodder is ever loaded, and the fuse needs state 1) would dereference NULL.
"""
import math

from scenebeh._engine import cdiv, get_draw_point, set_draw_point
import banner as BN
from toybeh._toy import Toy
from shell import post_photo
from toybeh._grab import was_clicked, cursor_in, set_user_stop, set_49c
from toybeh._toy_host import ToyHost, beh_of, host_name, init_host, registry

FIXTURES = [{'scene': 'Gypsy_Circus', 'name': 'cannon', 'ticks': 120, 'seed': 3}]


class T(Toy):
    def __init__(self, run, t):
        super().__init__(run, t)
        v = t['vars']
        v['state'] = 4                               # +0x3C70 (0x10001199)
        v['timer'] = 0                               # +0x3C74
        v['physical'] = False                        # +0x3669 = bl = 0 (0x100011D7)
        v['f3667'] = False                           # +0x3667 GetGrabable
        t['drop_test'] = lambda r, d: self.get_drop_test(r, t, d)               # vslot 0x1A8
        t['move_inside'] = lambda r, q, by: self.move_alpo_inside(r, t, q, by)  # Host +0x14

    def init_resources(self, run, t):
        """InitToyResources 0x100013B0."""
        fp = t['player']
        fp.cur = -1                                  # Filmstrip ctor; +0x1A is not zeroed here
        fp.push_group('RestingA')
        t['frame'] = fp.cur

    def init_extra(self, run, t, first):
        """InitToyExtraCode 0x10001320."""
        if not first:
            return
        self.set_adj(t, 2, 0x3E)
        self.set_adj(t, 6, 1)
        self.set_adj(t, 7, 13)
        self.set_adj(t, 8, 100)
        self.set_adj(t, 9, (run.rand() >> 2) % 11 + 80)
        self.set_adj(t, 10, (run.rand() >> 2) % 5 + 80)

    def init_host_stuff(self, run, t):
        """InitToyHostStuff 0x10001540: InitHost(3, false, 0).  The cannon hosts nothing until a
        pet or toy is put in it (RealFillOnce is Host's empty one)."""
        init_host(run, t, 3, lambda mode, refill: None)

    def load_toyz(self, run, t):
        """Host::LoadToyz 0x0053DB60 (not overridden): what was loaded into it at the last quit, through this
        Host's own MoveAlpoInside (vslot 0x14)."""
        import caseshelf as CS
        reg = registry(run)
        if reg is not None:
            for rec in CS.saved(reg, host_name(t)):
                self.move_alpo_inside(run, t, CS.load_one(run, rec), None)

    def destroy(self, ob, run, t):
        """At shutdown: ~ToySprite -> Host::~Host's SaveToyz(true)."""
        ToyHost.save_hosted(self, ob, run, t)

    def freed(self, ob, run, t):
        """~Host in play."""
        ToyHost.freed(self, ob, run, t)

    def free_own(self, run, t):
        ToyHost.free_own(self, run, t)

    # -- the Host part ---------------------------------------------------------------------
    def hosted(self, t):
        return t['vars'].setdefault('hosted', [])

    EOPEN = 3

    def get_drop_test(self, run, t, d):
        """GetDropTest 0x10001AF0."""
        b = beh_of(run, d)
        if b is None or not hasattr(b, 'fodder_may_load') or t['vars']['state'] != 4:
            return 0
        r = self.loc_rect(t, 'LoadLoc')
        x, y = get_draw_point(d)
        if r[0] <= x < r[2] and r[1] <= y < r[3] and b.fodder_may_load(run, d, 1):
            return 2
        return 0

    def move_alpo_inside(self, run, t, q, by):
        """MoveAlpoInside 0x10001C30."""
        beh_of(run, q).fodder_loaded(run, q, 1)
        t['vars']['state'] = 1
        ToyHost.host_add(self, run, t, q)

    def add_alpo_extra(self, run, t, q):
        """AddAlpoExtraCode 0x10001DC0: EOpen 0."""
        if t['vars'].get('eopen') != 0:
            post_photo(run)
        t['vars']['eopen'] = 0

    def rem_alpo_extra(self, run, t, q):
        """RemAlpoExtraCode 0x10001E10: EOpen 3."""
        if t['vars'].get('eopen') != 3:
            post_photo(run)
        t['vars']['eopen'] = 3

    def launch(self, run, t):
        """Launch 0x10001630."""
        q = self.hosted(t)[0]
        ToyHost.host_remove(self, run, t, q)         # Oberon::MoveAlpoToHost(q, the area, -1)
        run.area.append(q)
        run._add_in_host(q)
        run.renumber()
        r = self.loc_rect(t, 'LaunchLoc')
        v = q['vars']
        v['s3BD8'] = (((run.rand() >> 2) % 101) * 0.03 + 3.0) * 30.0
        v['s3BE0'] = (((run.rand() >> 2) & 15) + 200) * math.pi * (1 / 180.0)
        set_draw_point(q, cdiv(r[0] + r[2], 2), cdiv(r[1] + r[3], 2))
        b = beh_of(run, q)
        b.do_default_physics(run, q, True)
        run.sound(t, (run.rand() >> 2) & 3, 0, 100, 0, 0)
        b.fodder_fired(run, q)

    def update(self, run, t):
        """Host RunUpdate 0x10001560."""
        if t['vars'].get('eopen') == 3:              # Host::RunUpdate 0x0053D1B0: the children
            for q in reversed(list(self.hosted(t))):
                b = beh_of(run, q)
                if b is not None:
                    b.update(run, q)
        self.alpo_run_update(run, t)
        v = t['vars']
        fp = t['player']
        e = fp.empty()
        if v['state'] == 5:
            v['timer'] -= 1
            if v['timer'] <= 0:
                v['state'] = 4
                fp.push_group('RestingA')
        if v['state'] == 2 and e:
            v['state'] = 3
            self.launch(run, t)
            fp.push_group('Launch')
        if v['state'] == 3 and e:
            v['state'] = 5
            v['timer'] = 28
        run.update_filmstrip_and_rect(t)

    def loc_rect(self, t, name):
        """0x100018F0: the bounds of the first frame of group `name`, moved by the draw rect's
        top-left - bounds(+0x1A, the frame shown)'s."""
        s, r = t['strip'], t['rect']
        b0, b1 = s.bounds(t['player'].cur), s.bounds(s.comment_index(name))
        dx, dy = r[0] - b0[0], r[1] - b0[1]
        return (b1[0] + dx, b1[1] + dy, b1[2] + dx, b1[3] + dy)

    def click(self, run, t):
        """RunClicks 0x100019A0 (see the docstring).  s_UserStop is already the cannon (WasClicked
        set it), so the relink at 0x10001A3A is skipped."""
        if not was_clicked(run, t):
            return
        v = t['vars']
        if v['state'] == 1 and cursor_in(run, self.loc_rect(t, 'FuseLoc')):
            set_user_stop(run, t)
            set_49c(run)
            t['player'].push_group('Fire')
            v['state'] = 2
        else:
            BN.toy_event(run, t, 1 if v['state'] == 1 else 0)

    def draw_items(self, run, t):
        """Draw 0x10001C80.  PORT: the spark is not clipped to the sprite's dirty rect."""
        s, r = t['strip'], t['rect']
        out = [(s, t['frame'], r[0], r[1])]          # AlpoSprite::Draw
        if t['vars']['state'] == 2:
            d = t['frame'] - s.comment_index('Fire')
            spark = s.comment_index('Spark')
            if d < s.comment_count(spark):
                f = d + spark
                b0, b1 = s.bounds(t['frame']), s.bounds(f)
                out.append((s, f, b1[0] + r[0] - b0[0], b1[1] + r[1] - b0[1]))
        return out
