"""Sprite_Bowl, the exe's food / water bowl class (mirror: faithful/toybeh/_sprite_bowl.js).

The bowl DLLs (Brown Water Bowl, Green Cat Food Bowl, Gray Dog Food Bowl, White Water Bowl here;
also Red Cat Food Bowl, Blue Dog Food Bowl, Plate of Leftovers, Catnip Plant) are thin
subclasses: GetSprite 0x10001330 news 0x3C9C bytes and calls Sprite_Bowl::Sprite_Bowl
0x00571640; their own code is only InitToyExtraCode (vslot 0x2E8, 0x10001120: adj values and
for the food bowls the capacity) and PlayFoleySound (vslot 0x2AC: 0x10001250 water / 0x10001270
food).  Everything else is the exe's (vtable 0x005A49E0, Host vtable 0x005A49AC):

  ctor 0x00571640: bytes +0x365C/+0x365D/+0x365E/+0x3660 = 1, +0x366C = 5 (AlpoSprite flags, not
    used by anything modelled here); capacity +0x3C70 = 0, amount left +0x3C74 = 100 (percent),
    level +0x3C78 = 0 (index into the A..F group names: 0 = full), filled +0x3C7C = 0, quick
    refills +0x3C80 = 0, timer +0x3C84 = (rand()>>2) % 0x70 + 0x380 (ONE rand(), before
    InitToy), bite +0x3C88 = 3, +0x3C8C = 0.
  RunAlways 0x005718A0 (Host +4)  - see run_always
  RunUpdate 0x00571A00 (Host +8)  - see update
  Draw 0x00571E10 (vslot 0x74)    - see draw_items / draw_front_items

Group name tables (A..F by level): GrabbedA 0x006315C0, DroppedA 0x006315D8, RestingA
0x006315F0, UsedA 0x00631608.

Pet driven (the eating pet, tools/goalsolo.py: PlanEatDrinkFromBowl / StateEatDrinkFromBowl
call them through the sprite's vslots):
  GetEatenSize 0x00571760 (vslot 0x254), GetFullyEatenSize 0x005717B0 (0x260), Eat 0x00571C00
  (0x258), GetEatOffset 0x00571CE0 (0x25C), GetMedicated 0x005717C0 (0x2F8), SetMedicated
  0x005717D0 (0x2FC): see the methods.

Pet driven (a pet picking the bowl up, tools/hold.py; StateEatDrinkFromBowl holds it stacked):
  SetUsed 0x00571AD0 (0x278): see set_used.
  RemInHostExtraCode 0x00571DE0 (0x204): see rem_in_host_extra.
  AddInHostExtraCode 0x00571D40 (0x200): see add_in_host_extra.

Cursor driven (toybeh/_grab.py; the case shelf and the closets mix GrabToy's other methods in):
  RunClicksGrabbed 0x00571A90 (0x19C): ToySprite::RunClicksGrabbed(Grabbed[level]).
  RunClicksDropped 0x00571AB0 (0x1A0): ToySprite::RunClicksDropped(Dropped[level], Resting[level]).
"""
from scenebeh._engine import cdiv, get_draw_point, alpo_run_always
from toybeh._toy import Toy
from toybeh._foley import play_foley_sound, play_sound_index, play_surface_contact_sound, surface_adj_at

GRABBED = ['GrabbedA', 'GrabbedB', 'GrabbedC', 'GrabbedD', 'GrabbedE', 'GrabbedF']   # 0x006315C0
DROPPED = ['DroppedA', 'DroppedB', 'DroppedC', 'DroppedD', 'DroppedE', 'DroppedF']   # 0x006315D8
RESTING = ['RestingA', 'RestingB', 'RestingC', 'RestingD', 'RestingE', 'RestingF']   # 0x006315F0
USED = ['UsedA', 'UsedB', 'UsedC', 'UsedD', 'UsedE', 'UsedF']                        # 0x00631608


def grabbing(t):
    """GetGrabbing (vslot 0x220) 0x00520A50: +0x3C40 (the cursor, or a pet: AttachSprite's
    SetGrabbing)."""
    return t['vars'].get('s3C40')


def host_10c(run, t):
    """The host the toy is in (+0x3B68), its +0x10C: the EOpen Host::InitHost 0x0053CC90 stores;
    every Area (the playscenes, the Crib) is InitHost(3, ..)."""
    return 3


def refill_timer(run, v):
    """The inlined timer pick of RunAlways 0x00571966 / Eat: quick refills left (+0x3C80) ->
    (rand()>>2) % 0x38 + 0xE0, else % 0x70 + 0x380."""
    if v['s3C80']:
        return (run.rand() >> 2) % 0x38 + 0xE0
    return (run.rand() >> 2) % 0x70 + 0x380


class SpriteBowl(Toy):
    GRAB_CURS = 5           # +0x366C: Sprite_Bowl ctor 0x005716F2

    # (index, base, modulus or None) of the DLL's InitToyExtraCode SetAdjValue calls, in order
    ADJ = ()
    CAPACITY = None     # food bowls: +0x3C70 = 5 (set whether or not `first`)
    WATER = False       # PlayFoleySound variant

    def __init__(self, run, t):
        """Sprite_Bowl::Sprite_Bowl 0x00571640 (the DLL's GetSprite calls it before InitToy)."""
        super().__init__(run, t)
        v = t['vars']
        v['f365E'] = True       # +0x365E holeable (0x005716E4: GetHoleable, tools/digsprites.py)
        v['s3C70'] = 0          # capacity
        v['s3C74'] = 100        # amount left, percent
        v['s3C78'] = 0          # level (0 = full)
        v['b3C7C'] = False      # filled
        v['s3C80'] = 0          # quick refills left
        v['s3C88'] = 3          # bite (0x0057172D, between the rand() and the idiv)
        v['b3C8C'] = False
        v['s3C84'] = (run.rand() >> 2) % 0x70 + 0x380   # timer, 0x0057171E

    def init_extra(self, run, t, first):
        """InitToyExtraCode 0x10001120 (DLL): `first` -> SetAdjValue(2, 5), (6, ..), (7, ..) then
        eight (rand()>>2) % n + base picks (ADJ); food bowls then +0x3C70 = 5 on both paths."""
        if first:
            for i, base, mod in self.ADJ:
                self.set_adj(t, i, base if mod is None else (run.rand() >> 2) % mod + base)
        if self.CAPACITY is not None:
            t['vars']['s3C70'] = self.CAPACITY

    def run_always(self, run, t):
        """Sprite_Bowl::RunAlways 0x005718A0 (Host vtable +4): AlpoSprite::RunAlways (re-arm the
        filmstrip advance); unless grabbed: timer = max(timer - 1, 0); a capacity, a level > 0,
        filled and the timer at 0 -> level = max(level - 1, 0), left = (capacity - level) * 100 /
        capacity, timer = refill_timer, quick refills = max(n - 1, 0), the host Area's +0x10C == 3
        -> PushGroup(Used[level]); SetDirty(1).
        Idle, it draws no rand()."""
        alpo_run_always(t)
        if grabbing(t):
            return
        v = t['vars']
        v['s3C84'] = max(v['s3C84'] - 1, 0)
        if not (v['s3C70'] and v['s3C78'] and v['b3C7C'] and v['s3C84'] == 0):
            return
        v['s3C78'] = max(v['s3C78'] - 1, 0)
        v['s3C74'] = cdiv((v['s3C70'] - v['s3C78']) * 100, v['s3C70'])
        v['s3C84'] = refill_timer(run, v)
        v['s3C80'] = max(v['s3C80'] - 1, 0)
        if host_10c(run, t) == 3:
            t['player'].push_group(USED[v['s3C78']])

    def update(self, run, t):
        """Sprite_Bowl::RunUpdate 0x00571A00 (Host vtable +8): AlpoSprite::RunUpdate; the frame
        stack empty and grabbed (GetGrabbing set and the cursor, or +0x3320 set: a pet holds it at
        a ball; StateEatDrinkFromBowl's stacked hold sets neither) -> PushGroup(Grabbed[level]);
        UpdateFilmstripAndRect."""
        self.alpo_run_update(run, t)
        g = grabbing(t)
        if t['player'].empty() and g is not None and (g == 'cursor' or t['vars'].get('s3320') is not None):
            t['player'].push_group(GRABBED[t['vars']['s3C78']])
        run.update_filmstrip_and_rect(t)

    def set_used(self, run, t, who=None):
        """Sprite_Bowl::SetUsed 0x00571AD0 (vslot 0x278): the frame stack empty (+0x90 <= +0x98) ->
        PushGroup(Used[level]), PushGroup(Resting[level]); then PlayFoleySound(1, -1) (vslot
        0x2AC)."""
        p = t['player']
        if p.empty():
            lv = t['vars']['s3C78']
            p.push_group(USED[lv])
            p.push_group(RESTING[lv])
        self.foley(run, t, 1, -1)

    def set_rush(self, run, t, n):
        """Sprite_Bowl::SetRush(n) 0x00571B30 (vslot 0x2F4; a spray bottle's mist calls it with 3:
        tools/toybeh/_sprite_spra.py): not filled (+0x3C7C) -> 0.  The frame stack empty ->
        PushGroup(Used[level]) (0x00631608); quick refills +0x3C80 = min(level, n); the timer
        +0x3C84 = min(timer, the refill pick: quick ? (rand()>>2) % 0x38 + 0xE0 : % 0x70 + 0x380)
        (ONE rand()); -> +0x3C80."""
        v = t['vars']
        if not v['b3C7C']:
            return 0
        if t['player'].empty():
            t['player'].push_group(USED[v['s3C78']])
        v['s3C80'] = min(v['s3C78'], n)
        v['s3C84'] = min(v['s3C84'], refill_timer(run, v))
        return v['s3C80']

    def add_in_host_extra(self, run, t, host_open):
        """Sprite_Bowl::AddInHostExtraCode(host) 0x00571D40 (vslot 0x200): the host dynamic_cast
        to AlpoSprite (0x00584FA2) with adj[0] 4 or 5 (the carrying case, Sprite_Case EType 4; the
        closets, Sprite_TClo / CClo 4) -> not filled (+0x3C7C) -> left = 100, level = 0; own
        adj[7] == 6 (catnip) -> adj[17] = 0; then ToySprite's.  The port's caseshelf / closet mark
        the host in t['vars']['add_host'] for the call (the signature has only its EOpen)."""
        if t['vars'].get('add_host') in ('case', 'closet'):
            v = t['vars']
            if not v['b3C7C']:
                v['s3C74'] = 100
                v['s3C78'] = 0
            if self.get_adj(t, 7) == 6:
                self.set_adj(t, 17, 0)
        Toy.add_in_host_extra(self, run, t, host_open)

    def run_clicks_grabbed(self, run, t, group):
        """Sprite_Bowl::RunClicksGrabbed 0x00571A90: ToySprite's with Grabbed[level]."""
        from toybeh._grab import toy_run_clicks_grabbed
        toy_run_clicks_grabbed(run, self, t, GRABBED[t['vars']['s3C78']])

    def run_clicks_dropped(self, run, t, dropped, resting):
        """Sprite_Bowl::RunClicksDropped 0x00571AB0: ToySprite's with Dropped[level] /
        Resting[level]."""
        from toybeh._grab import toy_run_clicks_dropped
        lv = t['vars']['s3C78']
        toy_run_clicks_dropped(run, self, t, DROPPED[lv], RESTING[lv])

    def rem_in_host_extra(self, run, t, grabbed, resting):
        """Sprite_Bowl::RemInHostExtraCode 0x00571DE0 (vslot 0x204): ToySprite's with
        Grabbed[level] / Resting[level] (0x006315C0 / 0x006315F0)."""
        lv = t['vars']['s3C78']
        Toy.rem_in_host_extra(self, run, t, GRABBED[lv], RESTING[lv])

    # -- the eating pet (vslots 0x254..0x260, 0x2F8 / 0x2FC) --------------------------------
    def get_eaten_size(self, run, t):
        """Sprite_Bowl::GetEatenSize 0x00571760 (vslot 0x254): the amount left +0x3C74."""
        return t['vars']['s3C74']

    def get_fully_eaten_size(self, run, t):
        """Sprite_Bowl::GetFullyEatenSize 0x005717B0 (vslot 0x260): the bite +0x3C88 (3)."""
        return t['vars']['s3C88']

    def eat(self, run, t):
        """Sprite_Bowl::Eat 0x00571C00 (vslot 0x258) -> bool.  A capacity (+0x3C70, the food
        bowls' 5): left = max(left - bite, 0); left != 0 -> level = capacity - left / (100 /
        capacity) - 1 (C divisions), left == 0 -> level = capacity; returns left == 0.  No
        capacity (the water bowls): nothing changes, returns false.  Then, either way, the timer
        +0x3C84 = refill_timer (ONE rand(): +0x3C80 is read, not decremented) and, the frame stack
        empty (+0x90 <= +0x98), PushGroup(Used[level])."""
        v = t['vars']
        cap = v['s3C70']
        done = False
        if cap:
            left = v['s3C74'] - v['s3C88']
            left = left if left > 0 else 0
            v['s3C74'] = left
            if left:
                cap = cap - cdiv(left, cdiv(100, cap)) - 1
            v['s3C78'] = cap
            done = left == 0
        v['s3C84'] = refill_timer(run, v)
        if t['player'].empty():
            t['player'].push_group(USED[v['s3C78']])
        return done

    @staticmethod
    def get_eat_offset(a):
        """Sprite_Bowl::GetEatOffset(int) 0x00571CE0 (vslot 0x25C) -> (x, y): a clamped to
        [-50, 50] (min first, then max), x = -(a / 4) (C division), y = -5."""
        a = a if a < 0x32 else 0x32
        a = a if a > -0x32 else -0x32
        return (-cdiv(a, 4), -5)

    def get_medicated(self, run, t):
        """Sprite_Bowl::GetMedicated 0x005717C0 (vslot 0x2F8): byte +0x3C8C (ctor 0)."""
        return t['vars']['b3C8C']

    def set_medicated(self, run, t, on):
        """Sprite_Bowl::SetMedicated(bool) 0x005717D0 (vslot 0x2FC): byte +0x3C8C."""
        t['vars']['b3C8C'] = bool(on)

    def foley(self, run, t, kind, flavor):
        """The DLL's PlayFoleySound (0x10001250 water / 0x10001270 food; vslot 0x2AC): kinds 1 and
        4 -> PlaySurfaceContactSound (vslot 0x2B0), then, when the area's GetSurfaceAdjAt(draw
        point) is 3 or GetSpeed() > 10.0 (0x10002458), PlaySoundIndex(water: (rand()>>2) % 2,
        food: 0; false, 100, 0, 0); other kinds -> AlpoSprite::PlayFoleySound."""
        if kind not in (1, 4):
            play_foley_sound(run, t, kind, flavor)
            return
        play_surface_contact_sound(run, t)
        x, y = get_draw_point(t)                    # g_Oberon+0x10 (the current area) vslot 0x68
        if surface_adj_at(run, x, y) == 3 or t['vars']['s3BD8'] > 10.0:
            idx = (run.rand() >> 2) % 2 if self.WATER else 0
            play_sound_index(run, t, idx, False, 100, 0, 0)

    def draw_items(self, run, t):
        """Sprite_Bowl::Draw 0x00571E10 with EStackDraw 0 (XStage::DrawSprites) or 1:
        AlpoSprite::Draw 0x00526550, the current frame at the rect's top-left."""
        return [(t['strip'], t['frame'], t['rect'][0], t['rect'][1])]

    def draw_front_items(self, run, t):
        """Sprite_Bowl::Draw with EStackDraw 2: only from XBallz::DisplayBallzFrame 0x0042E810
        (DrawStacked vslot 0x70 of the sprite a pet holds stacked at its head balls: tools/hold.py
        stacked_items): current frame >= GetCommentIndex("RestingA") and a "FrontA" group -> FrontA
        drawn on the rect moved by MoveFrameRect(rect, FrontA, cur) 0x0043FE50."""
        st, cur = t['strip'], t['frame']
        front = st.comment_index('FrontA')
        if cur < st.comment_index('RestingA') or front == -1:
            return []
        ob, nb = st.bounds(cur), st.bounds(front)
        return [(st, front, t['rect'][0] + nb[0] - ob[0], t['rect'][1] + nb[1] - ob[1])]
