"""Snake Basket (Toyz/Snake Basket.toy, Sprite_SnkB_X1, base SnkB_X1; Arabia's toys): mirror
faithful/toybeh/Snake_Basket.js.

DLL class (main vtable 0x100024BC, Host vtable 0x10002488):
  ctor (0x10001194..0x10001213): +0x3C74 pop-out countdown = -1 (var 'popout'), +0x3667 = 1
    (var 'f3667': GetGrabable, vslot 0x218).
  InitToyExtraCode 0x10001310: adj values, 2 rand() when `first`.
  Host RunUpdate 0x100013F0: when the filmstrip's stack is empty, the countdown (set by the
    CSnakeBasket slot 4 below, which only the Flute calls) or +0x3667 = 1.
  The CSnakeBasket sub-object +0x3C70 (vtable 0x1000246C; the Flute's __RTDynamicCast target):
    vslot 0 0x10001230 -> true (charmable); vslot 4 0x10001390 (charm): the stack empty ->
    (rand()>>2) % 2 == 0 [draw] -> popout = (rand()>>2) % 10 + 0x18 [draw]; returns popout > 0.
  SetUsed 0x100014A0 (vslot 0x278, pets: tools/hold.py set_used): PushGroup "RustleA" when
    (rand()>>2) & 1 else "RustleB" (set_used below).
"""
from toybeh._toy import Toy

FIXTURES = [{'scene': 'Arabia', 'name': 'basket', 'ticks': 200, 'seed': 7}]


class T(Toy):
    GRAB_CURS = 5           # +0x366C: the DLL ctor 0x10001213

    def __init__(self, run, t):
        super().__init__(run, t)
        t['vars']['popout'] = -1          # +0x3C74 (0x100011A4)
        t['vars']['f3667'] = True         # +0x3667 (0x1000120D, bl = 1)

    def init_extra(self, run, t, first):
        """InitToyExtraCode 0x10001310."""
        if not first:
            return
        self.set_adj(t, 6, 9)
        self.set_adj(t, 7, 12)
        self.set_adj(t, 8, 100)
        self.set_adj(t, 9, (run.rand() >> 2) % 11 + 50)
        self.set_adj(t, 10, (run.rand() >> 2) % 5 + 50)

    def update(self, run, t):
        """Host RunUpdate 0x100013F0."""
        self.alpo_run_update(run, t)
        v = t['vars']
        if t['player'].empty():
            if v['popout'] < 0:
                v['f3667'] = True                        # 0x10001476
            else:
                v['popout'] -= 1
                if v['popout'] < 0:
                    v['f3667'] = False
                    t['player'].push_group('PopOut')
                    run.event(t, 'pet event', 9)         # PushEventToAllPetz(9, this, g_EmptySprite, 0)
                    v['popout'] = -1
        run.update_filmstrip_and_rect(t)

    def charmable(self, run, t):
        """CSnakeBasket vslot 0 0x10001230: true."""
        return True

    def charm(self, run, t):
        """CSnakeBasket vslot 4 0x10001390 (the Flute's 0x10001580)."""
        v = t['vars']
        if t['player'].empty() and (run.rand() >> 2) % 2 == 0:
            v['popout'] = (run.rand() >> 2) % 10 + 0x18
        return v['popout'] > 0

    def set_used(self, run, t, who=None):
        """SetUsed 0x100014A0 (vslot 0x278): a pet used it.  Not called by the port yet."""
        t['player'].push_group('RustleA' if (run.rand() >> 2) & 1 else 'RustleB')
