"""Sprite_Balloon, the exe's balloon class, and the code the three balloon DLLs share (Red / Green /
Blue Balloon.toy; mirror: faithful/toybeh/_balloon.js).  Made only by the Gypsy Circus balloon machine
(tools/scenebeh/Gypsy_Circus.py PumpHandle), never put on the shelf.

The DLL's GetSprite 0x10001410 (class 0) runs the exe ctor Sprite_Balloon::Sprite_Balloon
0x00570AF0 (ToySprite ctor, then +0x365C / +0x365D / +0x365E / +0x3660 / +0x366A and +0x3667
(grabbable) = 0, +0x366C = 5, the state +0x3C74 = 1, the machine +0x3C78 = NULL; no rand()) and
patches the vtables.  The BalloonInterface sub-object (+0x3C70; DLL vtable 0x1000245C) is what
the machine holds: slot 0 DoInflate 0x00571050, AttachToMachineAt 0x00571150, MachineDetached
0x005711B0.  Exe overrides the DLLs keep:
  +0x19C RunClicksGrabbed 0x005710F0, +0x1A0 RunClicksDropped 0x00570FB0,
  +0x208 GetHoldMagic 0x00570D10 = (0x80, 0xAC) (Red, Green; Blue overrides it),
  +0x2E4 InitToyResources 0x00570D30: <base>.flm only (no _Away), +0x1A = 0, Sounds / BEvent,
  Host +0x008 RunUpdate 0x00570E80.
The DLL's own (Red Balloon.toy addresses; Green's are the same code, Blue's sit 0x40 lower):
  +0x2E8 InitToyExtraCode 0x10001220, +0x2AC PlayFoleySound 0x100012D0, +0x278 SetUsed 0x10001390.
Host +0x000 RunClicks is AlpoSprite::RunClicks 0x00521210 (toybeh/_grab.py).

The state +0x3C74: 1 on the machine, 2 inflating, 3 inflated (grabbable), 4 let go above the
horizon (floating), 5 burst, 6 landed.
"""
from toybeh import _grab
from toybeh._grab import GrabToy
from toybeh._toy import Toy
from toybeh._foley import play_sound_index


class Balloon(GrabToy):
    GRAB_CURS = 5           # +0x366C: Sprite_Balloon ctor 0x00570BC4

    ADJ6 = 2                    # the one value the three DLLs' InitToyExtraCode differ in
    HOLD_MAGIC = (0x80, 0xAC)   # Sprite_Balloon::GetHoldMagic 0x00570D10

    def __init__(self, run, t):
        """Sprite_Balloon ctor 0x00570AF0."""
        super().__init__(run, t)
        v = t['vars']
        for k in ('f365C', 'f365D', 'f365E', 'f3660', 'f366A', 'f3667'):
            v[k] = False
        v['f366C'] = 5
        v['s3C74'] = 1              # the state
        v['s3C78'] = None           # the machine (BalloonMachineInterface *): its prop id

    def init_extra(self, run, t, first):
        """InitToyExtraCode 0x10001220 (Red; Green the same, Blue 0x100013A0): `first` -> adj[2] =
        0x3C, adj[6] = ADJ6 (Red 2, Green 3, Blue 5), adj[7] = 8, adj[0x15] (gravity percent) =
        3 + rand()%3, adj[8] = 100, adj[9] = 40 + rand()%11, adj[10] = 28 + rand()%5 (3 rand())."""
        if not first:
            return
        self.set_adj(t, 2, 0x3C)
        self.set_adj(t, 6, self.ADJ6)
        self.set_adj(t, 7, 8)
        self.set_adj(t, 0x15, (run.rand() >> 2) % 3 + 3)
        self.set_adj(t, 8, 100)
        self.set_adj(t, 9, (run.rand() >> 2) % 11 + 40)
        self.set_adj(t, 10, (run.rand() >> 2) % 5 + 28)

    def foley(self, run, t, kind, flavor):
        """PlayFoleySound 0x100012D0 (Blue 0x10001290): 0 -> PlaySoundIndex(3 + rand()%3, 0, 100,
        0, 0); 0x16 (inflate) -> PlaySoundIndex(rand()%3, ..); 0x17 (burst) -> PlaySoundIndex(6,
        ..); else Sprite_Balloon::PlayFoleySound 0x00571030: 4 -> nothing, else AlpoSprite's."""
        if kind == 0:
            play_sound_index(run, t, (run.rand() >> 2) % 3 + 3, False, 100, 0, 0)
        elif kind == 0x16:
            play_sound_index(run, t, (run.rand() >> 2) % 3, False, 100, 0, 0)
        elif kind == 0x17:
            play_sound_index(run, t, 6, False, 100, 0, 0)
        elif kind != 4:
            Toy.foley(self, run, t, kind, flavor)

    def set_used(self, run, t, who=None):
        """SetUsed 0x10001390 (Blue 0x10001350): AlpoSprite::SetUsed(who), then PlaySoundIndex(3 +
        rand()%3, 0, 100, 0, 0)."""
        Toy.set_used(self, run, t, who)
        play_sound_index(run, t, (run.rand() >> 2) % 3 + 3, False, 100, 0, 0)

    # -- per tick ----------------------------------------------------------------------------
    def update(self, run, t):
        """Sprite_Balloon::RunUpdate 0x00570E80: ToySprite::RunUpdate; then the stack empty: state
        2 -> 3 and +0x3667 = 1 (grabbable); 4 -> GetDrawRect's bottom < the current area's
        GetLowestHorizonAt(l, r) (vslot 0x70) -> PushGroup("FloatA") (the state stays 4), else
        PushGroup("DroppedA"), PushGroup("RestingA"), state 6; 5 -> SetShouldIBeDeleted(1)."""
        Toy.update(self, run, t)
        p = t['player']
        if p is None or not p.empty():
            return
        v = t['vars']
        st = v['s3C74']
        if st == 2:
            v['s3C74'] = 3
            v['f3667'] = True
        elif st == 4:
            r = t['rect']
            if r[3] < run.toy_services(self).horizon(r[0], r[2]):
                p.push_group('FloatA')
            else:
                p.push_group('DroppedA')
                p.push_group('RestingA')
                v['s3C74'] = 6
        elif st == 5:
            self.set_should_i_be_deleted(run, t)

    def run_clicks_grabbed(self, run, t, group):
        """Sprite_Balloon::RunClicksGrabbed 0x005710F0: state 3 on a machine -> +0x3669 (physical)
        = 1, machine slot 0 (BalloonReleased)(this iface, 3), machine = NULL,
        ToySprite::RunClicksGrabbed("GrabbedB"); else ToySprite::RunClicksGrabbed(group)."""
        v = t['vars']
        if v['s3C74'] == 3 and v['s3C78'] is not None:
            v['physical'] = True
            m = v['s3C78']
            run.beh[m].balloon_released(run, run.props[m], t, 3)
            v['s3C78'] = None
            GrabToy.run_clicks_grabbed(self, run, t, 'GrabbedB')
            return
        GrabToy.run_clicks_grabbed(self, run, t, group)

    def run_clicks_dropped(self, run, t, dropped, resting):
        """Sprite_Balloon::RunClicksDropped 0x00570FB0: GetDrawRect's bottom >= GetLowestHorizonAt(l,
        r) -> ToySprite::RunClicksDropped(dropped, resting); else Reset(false), PushGroup("FloatA"),
        state 4 (no foley, no pet event)."""
        r = t['rect']
        if not r[3] < run.toy_services(self).horizon(r[0], r[2]):
            GrabToy.run_clicks_dropped(self, run, t, dropped, resting)
            return
        t['player'].reset(False)
        t['player'].push_group('FloatA')
        t['vars']['s3C74'] = 4

    # -- BalloonInterface (+0x3C70) ----------------------------------------------------------
    def do_inflate(self, run, t):
        """DoInflate 0x00571050 (the machine's pump): state 1 -> PushGroup("InflateA"), state 2,
        PlayFoleySound(0x16, -1); state 3 -> state 5, machine slot 0 (BalloonReleased)(this, 2),
        PushGroup("BurstA"), PlayFoleySound(0x17, -1), PushEventToAllPetz(9, this, g_EmptySprite,
        0); else nothing."""
        v = t['vars']
        st = v['s3C74']
        if st == 1:
            t['player'].push_group('InflateA')
            v['s3C74'] = 2
            self.foley(run, t, 0x16, -1)
        elif st == 3:
            v['s3C74'] = 5
            m = v['s3C78']
            run.beh[m].balloon_released(run, run.props[m], t, 2)
            t['player'].push_group('BurstA')
            self.foley(run, t, 0x17, -1)
            run.event(t, 'petEvent', 9)

    def attach_to_machine_at(self, run, t, x, y, machine):
        """AttachToMachineAt(pt, machine) 0x00571150: machine = machine, state 1, +0x3669 = 0,
        Reset(false), PushGroup("RestingB"), SetHoldPoint(pt) (vslot 0x40)."""
        v = t['vars']
        v['s3C78'] = machine
        v['s3C74'] = 1
        v['physical'] = False
        t['player'].reset(False)
        t['player'].push_group('RestingB')
        _grab.set_hold_point(run, self, t, x, y)
        t.setdefault('dlinks', []).append(lambda: self.unlink(run, t))

    def unlink(self, run, t):
        """~Sprite_Balloon 0x00570C77: a machine still linked (the balloon burst on it) -> its slot 0
        (this, 4): the pump's wait for the next balloon starts again."""
        m = t['vars']['s3C78']
        if m is not None and m in run.beh:
            run.beh[m].balloon_released(run, run.props[m], t, 4)

    def machine_detached(self, run, t):
        """MachineDetached 0x005711B0 (the machine's dtor): machine = NULL, +0x3669 = 1."""
        t['vars']['s3C78'] = None
        t['vars']['physical'] = True
