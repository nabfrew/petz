"""Sprite_Bttl (the exe's message bottle class; mirror faithful/toybeh/_sprite_bttl.js).

ctor 0x00572480: ToySprite's, then +0x3C70 (the banner index) = -1, +0x3669 physical = 1,
+0x365C = +0x365D = 1, +0x365E = +0x3660 = 0, +0x366A = +0x3667 = 1, +0x366C (grab cursor) = 5.
InitToyResources 0x00572640: ToySprite::InitToyResources 0x00567C10 (the strips, Sounds_<base>.txt,
the banner events BEvent_<base>.txt into +0x3650, count +0x3654), then a count > 0 ->
+0x3C70 = (rand()>>2) % count (one draw).
RunClicksGrabbed 0x00572670 (AlpoSprite's, Reset, PushGroup(grabbed or "GrabbedA"),
UpdateFilmstripAndRect, +0x3C70 >= 0 -> that banner event (0x240 bytes) copied to
BannerAble::s_BEvent: the message shown, tools/banner.py): the default's effects (toybeh/_grab.py:
the strip is there, adj[5] -1) and that event.
"""
import banner as BN
from toybeh._toy import Toy


class SpriteBttl(Toy):
    GRAB_CURS = 5           # +0x366C: ctor 0x0057252F

    def __init__(self, run, t):
        super().__init__(run, t)
        t['vars'].update({'s3C70': -1, 'physical': True, 'f365C': True, 'f365D': True,
                          'f365E': False, 'f3660': False, 'f366A': True, 'f3667': True})

    def init_resources(self, run, t):
        """Sprite_Bttl::InitToyResources 0x00572640."""
        n = len(BN.toy_events(t))
        if n > 0:
            t['vars']['s3C70'] = (run.rand() >> 2) % n

    def run_clicks_grabbed(self, run, t, group):
        """Sprite_Bttl::RunClicksGrabbed 0x00572670."""
        from toybeh._grab import toy_run_clicks_grabbed
        toy_run_clicks_grabbed(run, self, t, group)
        if t['vars']['s3C70'] >= 0:
            BN.toy_event(run, t, t['vars']['s3C70'])
