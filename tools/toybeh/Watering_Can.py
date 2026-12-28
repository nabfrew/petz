"""Watering Can.toy (WCan_X1; Back Yard).  Mirror: faithful/toybeh/Watering_Can.js.

DLL vtable 0x100024AC (Host sub-object 0x10002478); the class is the exe's Sprite_WCan (ctor
0x00583020: +0x3C74..+0x3C84 = 0 (the pour sound DxSHandle +0x3C74), +0x365D = 1, pouring
+0x3C70 = 0).
  +0x2E8 InitToyExtraCode 0x10001120   adj values, 3 rand() draws when `first`
  +0x2AC PlayFoleySound   0x100011D0   jump table 0x100012C0 over kinds 0..7 (below)
  Host +0x008 RunUpdate -> Sprite_WCan::RunUpdate 0x005831C0 (the pour while held)
  +0x200 AddInHostExtraCode -> Sprite_WCan::AddInHostExtraCode 0x00583770
"""
import spritesearch as SS
from scenebeh._engine import cdiv
from toybeh._grab import CURSOR, get_grabbing
from toybeh._sprite_spra import hidden_by_case, overlaps
from toybeh._toy import Toy
from toybeh.White_Pillow import init_adj

ADJ = [(2, 0x25), (6, 10), (7, 13), (8, 100), (9, 90, 11), (10, 28, 5), (26, 15, 11)]


class T(Toy):
    def __init__(self, run, t):
        super().__init__(run, t)
        t['vars']['pouring'] = False         # +0x3C70 (host +0x840)
        t['vars']['pour_sound'] = False      # +0x3C74 DxSHandle valid (IsValid 0x0040A7F0)

    def init_extra(self, run, t, first):
        """InitToyExtraCode 0x10001120: only when `first`."""
        if first:
            init_adj(self, run, t, ADJ)

    def foley(self, run, t, kind, flavor):
        """PlayFoleySound 0x100011D0 (no s_SoundInit test on its own sounds):
          0     PlaySoundIndex((rand()>>2) % 3 + 3, 0, 100, 0, 0)
          1, 4  PlaySurfaceContactSound (vslot 0x2B0), then as 5
          5     PlaySoundIndex((rand()>>2) % 3, 0, 100, 0, 0)
          6     PlaySoundIndex(7, 0, 100, 0, 0)
          7     +0x3C74 = PlaySoundIndex(6, 1, 100, 0, 0)    (the looping pour)
          else  AlpoSprite::PlayFoleySound 0x00522EC0."""
        if kind == 0:
            run.sound(t, (run.rand() >> 2) % 3 + 3, 0, 100, 0, 0)
        elif kind in (1, 4, 5):
            if kind != 5:
                self.surface_contact_sound(run, t)
            run.sound(t, (run.rand() >> 2) % 3, 0, 100, 0, 0)
        elif kind == 6:
            run.sound(t, 7, 0, 100, 0, 0)
        elif kind == 7:
            run.sound(t, 6, 1, 100, 0, 0)
            t['vars']['pour_sound'] = True
        else:
            Toy.foley(self, run, t, kind, flavor)


    def update(self, run, t):
        """Sprite_WCan::RunUpdate 0x005831C0: AlpoSprite::RunUpdate; GetGrabbing (vslot 0x220) set
        and (it is g_CursorSprite or +0x3320 is set: a pet holds the can) -> the pour; not grabbed
        (0x00583732): stop_pour.  Then UpdateFilmstripAndRect (vslot 0x1FC)."""
        self.alpo_run_update(run, t)
        g = get_grabbing(t)
        if g is not None and (g == CURSOR or t['vars'].get('s3320') is not None):
            self.pour(run, t)
        else:
            self.stop_pour(run, t)
        run.update_filmstrip_and_rect(t)

    def stop_pour(self, run, t):
        """The inlined tail (0x005836CC, 0x00583732, 0x00583774): pouring and the pour sound valid
        (+0x3C74) -> XSoundStop and PlayFoleySound(6, -1); pouring +0x3C70 = 0."""
        v = t['vars']
        if v['pouring'] and v['pour_sound']:
            run.event(t, 'sound_stop', 6)
            self.foley(run, t, 6, -1)
        v['pouring'] = False

    def pour(self, run, t):
        """0x00583246..0x005836FA.  The spout r: the draw rect's lower half, of its width the left
        half while pouring, else the left quarter (C divisions).  Area_CollectHosts(g_CurrentArea,
        Match(), 0, 0) first to last: q not the can, a character (GetIsChrz) or a toy (GetIsToyz)
        whose draw rect overlaps r:
          not pouring -> PushGroup("PourA"), pouring = 1, PlayFoleySound(7, -1), the loop left;
          pouring: the frame stack empty -> PushGroup("PourB"); then
            a pet: not hidden by the case -> its PushEvent(0xE, the can, the grabber +0x3C40)
              (vslot 0x77C), every tick;
            a mouse: its +0x3D08 vslot 8 != 1 -> +0x3D54's +0x2C vslot 0x10(100), then
              DetachSprites(-1, 0x29A) (the mist's order is the other way round);
            a toy: adj 0xE == 0 -> 1 (wet); adj 2 == 5 and adj 7 != 4 -> vslot 0x2F4(3)
              (Sprite_Bowl::SetRush); adj 2 == 0x1F -> vslot 0x2FC(3) (Sprite_Seed::SetRush).
        Then pouring with the stack empty (nothing under the spout, PourA / PourB played out) ->
        PushGroup("PourC") and stop_pour."""
        import petsensors as PS
        from toybeh._sprite_bowl import SpriteBowl
        from toybeh._sprite_seed import SpriteSeed
        v, p = t['vars'], t['player']
        L, T_, R, B = t['rect']
        r = (L, T_ + cdiv(B - T_, 2), L + cdiv(R - L, 2 if v['pouring'] else 4), B)
        lst = []
        SS.get_host_list(SS.area_host(run), lst, SS.Match(), 0, run)
        for q in lst:
            if q is t or not (SS.is_chrz(q) or SS.is_toy(q)) or not overlaps(q['rect'], r):
                continue
            if not v['pouring']:
                p.push_group('PourA')
                v['pouring'] = True
                self.foley(run, t, 7, -1)
                break
            if p.empty():
                p.push_group('PourB')
            if SS.is_pet(q):
                br = PS.brain_of(q)
                if br is not None and not hidden_by_case(run, q):
                    br.push_event(0xE, t, get_grabbing(t))
            elif SS.is_mouse(q):
                mo = q.get('mouse_obj')
                if mo is not None and mo.state != 1:
                    mo.bio[1].set_val(100)
                    mo.detach_sprites()                  # vslot 0x3A4 (-1, 0x29A)
            else:
                b = run.beh.get(q['id'])
                adj = q['vars']['adj']
                if adj[0xE] == 0:
                    adj[0xE] = 1
                if adj[2] == 5 and adj[7] != 4:
                    if isinstance(b, SpriteBowl):
                        b.set_rush(run, q, 3)            # vslot 0x2F4
                    else:
                        run.event(q, 'unported', 'vslot 0x2F4', 3)
                if adj[2] == 0x1F:
                    if isinstance(b, SpriteSeed):
                        b.set_rush(run, q, 3)            # vslot 0x2FC
                    else:
                        run.event(q, 'unported', 'vslot 0x2FC', 3)
        if p.empty() and v['pouring']:
            p.push_group('PourC')
            self.stop_pour(run, t)

    def add_in_host_extra(self, run, t, host_open):
        """AddInHostExtraCode 0x00583770 (vslot 0x200): stop_pour, then ToySprite's."""
        self.stop_pour(run, t)
        super().add_in_host_extra(run, t, host_open)


FIXTURES = [{'scene': 'Back_Yard', 'name': 'watering can and stick', 'ticks': 200, 'seed': 3},
            # a tulip seed taking root at tick 5; the can carried over it: PourA and the looping
            # sound 6, PourB again and again, SetRush every tick (the plant grows while watered);
            # carried on to the Catnip Plant (a bowl, vslot 0x2F4), away from both (PourC, the sound
            # stopped, sound 7), back and let go while pouring (0x00583732)
            {'scene': 'Back_Yard', 'name': 'a tulip and a catnip plant watered', 'ticks': 240, 'seed': 3,
             'place': [['Tulip Seeds', [560, 640], {'timer': 5}, 1], ['Catnip Plant', [800, 640]]],
             'mouse': {'20': [['press', 100, 440]], '24': [['move', 400, 600]], '28': [['move', 620, 600]],
                       '110': [['move', 850, 600]], '150': [['move', 620, 420]], '180': [['move', 620, 600]],
                       '200': [['release', 620, 600]]}}]
