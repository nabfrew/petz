"""Yellow Picture Frame.toy (Pict_Y1; Family Room, every product).  Mirror: faithful/toybeh/Yellow_Picture_Frame.js.

The exe class Sprite_Pict (tools/sprite_pict.py; ctor 0x0057C1F0: physical +0x3669 = 0, +0x365D = 1, +0x366C = 5, the
picture rect +0x3C70..+0x3C7C = 0, picture file name +0x3C80 = "", the picture Filmstrip +0x3D84
and its scaled copy +0x3EB0).  DLL vtable 0x100024AC (Host sub-object 0x10002478, no Host override:
the exe ToySprite::RunUpdate):
  +0x2E8 InitToyExtraCode 0x10001120   adj (3 rand() when `first`), then Sprite_Pict's 0x0057C550
  +0x1B0 FixRects -> Sprite_Pict::FixRects 0x0057C8C0           the picture rect
  +0x074 Draw -> Sprite_Pict::Draw 0x0057CEC0                    frame + the scaled picture
  +0x2D8 DrawAwayFrameTo -> Sprite_Pict 0x0057CFF0               the case shelf (away_ops)
  +0x2AC PlayFoleySound 0x100011E0     kind 5: PlaySoundIndex((rand()>>2) % 3, 0, 100, 0, 0)
  +0x198 RunClicksClicked -> 0x0057C620, +0x1A0 RunClicksDropped -> 0x0057C650,
  +0x204 RemInHostExtraCode -> 0x0057CBB0: cursor/case only (docs/reverse-engineering/notes/toys_C.md).
The same exe code serves the Blue/Brown/Green/Red frames: their DLLs' code is byte-identical but
for adj[6] (the push at 0x10001140; tools/toybeh/Red_Picture_Frame.py etc.).
"""
from toybeh._toy import Toy
from toybeh.White_Pillow import init_adj
from toybeh.Cuckoo_Clock import offset, Z_WALL
from toybeh._toy_host import fix_session_id
import sprite_pict as SP
from sprite_pict import PICTURE, BG, BORDER, default_picture, fill, draw_picture_to, Canvas  # noqa: F401

ADJ = [(2, 0x15), (6, 4), (7, 12), (8, 100), (9, 80, 11), (10, 28, 5), (26, 15, 11)]


class T(Toy):
    GRAB_CURS = 5           # +0x366C: Sprite_Pict ctor 0x0057C2B8
    ADJ = ADJ               # the other frames' DLLs: adj[6] differs (push at 0x10001140)

    def __init__(self, run, t):
        super().__init__(run, t)
        v = t['vars']
        v['physical'] = False           # Sprite_Pict ctor: +0x3669 = 0
        v['moved'] = True               # AlpoSprite ctor: +0x3BD0 = 1
        v['face'] = [0, 0, 0, 0]        # +0x3C70 the picture rect
        v['canvas'] = None              # +0x3EB0

    def init_extra(self, run, t, first):
        """InitToyExtraCode 0x10001120: adj when `first`; then Sprite_Pict::InitToyExtraCode
        0x0057C550: GetInstData("<name> <id>'s Physical") into +0x3669 (never saved: the ctor's 0) ->
        not physical: PushGroup("HangingA"), z = -50000, re-sort; GetInstCString("... PictFile")
        into +0x3C80 (never saved: "") and LoadPicture(+0x3C80, 0) (vslot 0x2F0).  PORT: the
        session id is fixed here (InitToy's SetLoadInfo -> FixSessionID ran before)."""
        if first:
            init_adj(self, run, t, self.ADJ)
        fix_session_id(run, t)
        ob = getattr(run, 'session', None)
        v = t['vars']
        SP.load_physical(ob, t)
        if not v['physical']:
            t['player'].push_group('HangingA')
            t['z'] = Z_WALL
            t['flag'] = True
        SP.load_pict_file(ob, t)
        self.picture_loaded(run, t)

    def picture_loaded(self, run, t):
        """LoadPicture 0x0057C9A0's tail 0x0057CB7D: the picture's frame +0x3D9E = 0; FixRects(1);
        CreateScaled (vslot 0x2FC)."""
        self.fix_rects(run, t, True)
        self.create_scaled(t)

    def create_scaled(self, t):
        f = t['vars']['face']
        t['vars']['canvas'] = draw_picture_to(t['vars']['pict'] or default_picture(), f[2] - f[0], f[3] - f[1])

    def fix_rects(self, run, t, flag):
        """Sprite_Pict::FixRects 0x0057C8C0: GetMoved or flag -> SetMoved(0); +0x3C70 = bounds(frame
        + 9) moved by the draw rect's top-left - bounds(frame)'s."""
        v = t['vars']
        if not (v['moved'] or flag):
            return
        v['moved'] = False
        st, f = t['strip'], t['player'].cur
        b = st.bounds(f)
        v['face'] = offset(st.bounds(f + 9), t['rect'][0] - b[0], t['rect'][1] - b[1])


    def run_clicks_clicked(self, run, t):
        """RunClicksClicked (vslot 0x198) Sprite_Pict 0x0057C620: AlpoSprite's (empty), then
        PetzApp::CommandList::Push({0xC, this}) (0x00641A58): the "choose a picture" dialog
        (sprite_pict.load_picture_dialog).  PORT: without a session a 'shellRequest' event."""
        if getattr(run, 'session', None) is not None:
            run.session.push_request(0xC, t)
        else:
            run.event(t, 'shellRequest', 0xC)

    def destroy(self, ob, run, t):
        """~Sprite_Pict 0x0057C340 at shutdown."""
        SP.save_values(ob, t)

    def freed(self, ob, run, t):
        """~Sprite_Pict in play."""
        SP.save_values(ob, t)

    def run_clicks_dropped(self, run, t, dropped, resting):
        """RunClicksDropped (vslot 0x1A0) Sprite_Pict 0x0057C650: Sprite_Cloc's wall test on the
        draw rect with its bottom + 7 (toybeh/_grab.py wall_mount_dropped)."""
        from toybeh._grab import wall_mount_dropped
        r = list(t['rect'])
        r[3] += 7
        wall_mount_dropped(run, self, t, r, dropped, resting)

    def rem_in_host_extra(self, run, t, grabbed, resting):
        """RemInHostExtraCode (vslot 0x204) Sprite_Pict 0x0057CBB0: as Sprite_Cloc's."""
        ph = self.get_physical(run, t)
        Toy.rem_in_host_extra(self, run, t, 'GrabbedA' if ph else 'MountedA', 'RestingA' if ph else 'HangingA')

    def foley(self, run, t, kind, flavor):
        """PlayFoleySound 0x100011E0 (5: hung on the wall)."""
        if kind != 5:
            return Toy.foley(self, run, t, kind, flavor)
        run.sound(t, (run.rand() >> 2) % 3, 0, 100, 0, 0)

    def away_ops(self, t):
        """DrawAwayFrameTo 0x0057CFF0's picture over the away frame (tools/caseshelf.py draw_ops)."""
        c, i, x, y = SP.away_item(t['rect'], t['vars'].get('pict'))
        return [('frame', c, i, [x, y])]

    def draw_items(self, run, t):
        """Sprite_Pict::Draw 0x0057CEC0: the canvas size differs from the picture rect's ->
        CreateScaled; AlpoSprite::Draw (the frame); the canvas centred on the picture rect
        (sprite_pict.draw_item)."""
        v = t['vars']
        f = v['face']
        w, h = f[2] - f[0], f[3] - f[1]
        if v['canvas'] is None or v['canvas'][:2] != (w, h):
            self.create_scaled(t)
        return [(t['strip'], t['frame'], t['rect'][0], t['rect'][1]), SP.draw_item(f, v['canvas'])]
