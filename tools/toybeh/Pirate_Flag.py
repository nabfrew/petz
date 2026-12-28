"""Pirate Flag (Toyz/Pirate Flag.toy, identical on both CDs; mirror: faithful/toybeh/Pirate_Flag.js).

Own class on ToySprite (ctor 0x10001120: +0x365C..+0x3660 = 0, +0x3663 = 0 (no ledges),
+0x3C70 = 0; PetzNew is calloc, so +0x3C74 = 0).  Overrides: InitToyResources 0x10001470,
InitToyExtraCode 0x100013E0, Host RunUpdate 0x10001990, PlayFoleySound 0x10001AD0,
RunClicksDropped 0x100016A0 (cursor: PushGroup DroppedA on the current strip, state 0).

Two filmstrips: <base>.flm (+0x3C78) and <base>_FlapLarge.flm (+0x3C7C); the current one
(+0x3C2C, drawn by AlpoSprite::Draw) is the FlapLarge strip in state 4, else the base strip.  No
_Away strip is loaded.  Fields: s3C70 flap state 0..4 (resting, smaller, small, medium, large),
s3C74 sound delay.
"""
import scene as S
from toybeh._toy import Toy
from toybeh._foley import play_foley_sound, play_sound_index
from toybeh.White_Pillow import init_adj
from scenebeh._engine import cmod

DELAY = (5, 5, 15, 15)          # 0x10003468, by the sound index
ADJ = [(2, 72), (6, 1), (7, 12), (8, 100), (9, 35, 11), (10, 30, 5)]

FIXTURES = [{'scene': 'South_Seas_Island', 'name': 'Pirate Flag', 'ticks': 400, 'seed': 3},
            {'scene': 'South_Seas_Island', 'name': 'Pirate Flag large flap', 'ticks': 1000, 'seed': 7}]   # state 4 at tick 753


class T(Toy):
    def __init__(self, run, t):
        super().__init__(run, t)
        v = t['vars']
        v['s3663'] = False          # ctor 0x100011DF: never lands on ledges
        v['s3C70'] = 0
        v['s3C74'] = 0

    def init_resources(self, run, t):
        """InitToyResources 0x10001470: both strips (+0x1A = 0 each), the current one by the
        state, Reset(0) on it; then Sounds_<base>.txt and BEvent_<base>.txt (not modelled)."""
        key = 'Toyz/%s/FLAPLARGE' % t['toy']
        if key not in run.strips:
            run.strips[key] = S.Strip(S.toy_dir(t['toy']), S.toy_base(t['toy']).upper() + '_FLAPLARGE')
        self.base = t['player']                                # +0x3C78 (make_toy's strip)
        self.base.cur = 0
        self.flap = type(self.base)(run.strips[key])           # +0x3C7C
        self.flap.cur = 0
        self._current(t).reset(False)

    def init_extra(self, run, t, first):
        """InitToyExtraCode 0x100013E0 (2 draws)."""
        if first:
            init_adj(self, run, t, ADJ)

    def _current(self, t):
        """+0x3C2C = state 4 ? FlapLarge : base."""
        p = self.flap if t['vars']['s3C70'] == 4 else self.base
        t['player'], t['strip'], t['frame'] = p, p.strip, p.cur
        return p

    def _pick(self, run, t):
        """0x10001710 (stack empty): select and Reset(0) the strip, then by state (jump table
        0x10001970) a chain of percentChance draws picks the next group / state."""
        pl = self._current(t)
        pl.reset(False)
        v = t['vars']
        pc = run.percent_chance

        def go(group, state):
            pl.push_group(group)
            v['s3C70'] = state

        s = v['s3C70']
        if s == 0:
            if pc(20):
                go('FlappingSmaller', 1)
            elif pc(10):
                go('FlappingSmall', 2)
            else:
                pl.push_group('RestingA')
        elif s == 1:
            if pc(50):
                go('RestingA', 0)
            elif pc(20):
                go('FlappingSmall', 2)
            elif pc(5):
                go('FlappingMedium', 3)
            else:
                pl.push_group('FlappingSmaller')
        elif s == 2:
            if pc(40):
                go('Resting', 0)                               # no such group: nothing pushed
            elif pc(20):
                go('FlappingSmaller', 1)
            elif pc(10):
                go('FlappingMedium', 3)
            elif pc(2):
                go('FlappingLarge', 4)                         # onto the base strip
            else:
                pl.push_group('FlappingSmall')
        elif s == 3:
            if pc(40):
                go('Resting', 0)
            elif pc(20):
                go('FlappingSmaller', 1)
            elif pc(10):
                pl.push_group('FlappingMedium')
            elif pc(15):
                go('FlappingLarge', 4)
            else:
                go('FlappingSmall', 2)
        elif s == 4:
            if pc(40):
                go('FlappingMedium', 3)
            elif pc(20):
                go('FlappingSmall', 2)
            elif pc(5):
                pl.push_group('FlappingLarge')
            else:
                go('FlappingSmaller', 1)

    def update(self, run, t):
        """Host RunUpdate 0x10001990."""
        self.alpo_run_update(run, t)                           # AlpoSprite::RunUpdate
        v = t['vars']
        if v.get('s3C40') is None and t['player'].empty():      # GetGrabbing (vslot 0x220)
            self._pick(run, t)
        v['s3C74'] -= 1
        if v['s3C74'] <= 0 and v['s3C70'] >= 3 and run.percent_chance(1):
            s = cmod(run.rand() >> 2, 4)
            play_sound_index(run, t, s)
            v['s3C74'] = DELAY[s]
            run.update_filmstrip_and_rect(t)
            return
        if v['s3C74'] <= 0 and v['s3C70'] >= 1 and run.percent_chance(1):
            s = cmod(run.rand() >> 2, 2)
            play_sound_index(run, t, s)
            v['s3C74'] = DELAY[s]
        run.update_filmstrip_and_rect(t)

    def run_clicks_dropped(self, run, t, dropped, resting):
        """RunClicksDropped 0x100016A0 (vslot 0x1A0): PushGroup("DroppedA") on the current strip
        (+0x3C2C), flap state +0x3C70 = 0; nothing else (no AlpoSprite::RunClicksDropped: no foley,
        no pet event)."""
        t['player'].push_group('DroppedA')
        t['vars']['s3C70'] = 0

    def foley(self, run, t, kind, flavor):
        """PlayFoleySound 0x10001AD0: kinds 0, 1 -> own sound rand()%2; others ->
        AlpoSprite::PlayFoleySound."""
        if 0 <= kind <= 1:
            play_sound_index(run, t, cmod(run.rand() >> 2, 2))
        else:
            play_foley_sound(run, t, kind, flavor)
