"""Snowballz (Toyz/Snowballz.toy, SnwB_B1; mirror: faithful/toybeh/Snowballz.js).

Made only by the Snow Scene's snow field (tools/scenebeh/Snow_Scene.py SnowField: a press on the
snow, then a drag of more than 20 pixels in one frame) and handed to the cursor at once.  A
ToySprite subclass of the DLL's own: vtable 0x10004530, Host sub-object 0x100044FC.
  ctor 0x10001120: ToySprite ctor; +0x3C8C (size A) = 1, +0x366A / +0x365C / +0x365D = 0, +0x366C
    = 5, the grab count +0x3C94 = 0; an XDLink at +0x3C98 (no rand()).
  +0x2E4 InitToyResources 0x10001520: Filmstrip (DLL subclass, vtable 0x1000486C: only the dtor
    differs) of \\Art\\NewDownloads\\Toyz\\SnwB_B1\\SnwB_B1.flm, +0x1A = GetCommentIndex("GrowingA");
    XSoundInit, BEvent; the state +0x3C90 = 0.  No _Away strip.
  +0x2E8 InitToyExtraCode 0x100012D0, +0x2AC PlayFoleySound 0x10001610, +0x19C RunClicksGrabbed
    0x10001820, +0x1A0 RunClicksDropped 0x10001840, +0x204 RemInHostExtraCode 0x10002180,
    +0x1F0 PatchDownloadedScripts 0x100023C0 (the Plush toys', tools/toybeh/_plush_pet.py; never
    reached: only the Music Box's and the Plush toys' goals call it, for their own toys; dl_time
    +0x3C74, dl_pet +0x3C84, dl_idx +0x3C88), the DLL's own vslot
    0x2F0 0x100021C0 (a hit pet);
  Host +0x000 RunClicks 0x100016C0, +0x008 RunUpdate 0x10001D80.
The state +0x3C90: 0 made, 1 growing in the hand, 2 thrown, 3 resting, 4 done growing, 5 splat.
+0x3C8C: 1 small (the A groups), 0 big (B).  0x100018A0 / 0x100018F0 / 0x10001960 / 0x10001CD0 are
unreferenced copies of RunUpdate's pieces.
"""
import x87
import goalmanager as GM
import spritesearch as SS
from scenebeh._engine import get_draw_point, intersects
from toybeh import _grab
from toybeh import _plush_pet as PP
from toybeh._grab import GrabToy
from toybeh._toy import Toy
from toybeh._foley import horizon_at, play_sound_index

K_GROW = 20.0       # 0x10004878
K_STOP = 1.0        # 0x10004880
K_HIT_COS = 0.707   # 0x10004888
K_SPLAT = 3.0       # 0x10004898
K_CLOSING = 256.0   # 0x100044C8
CLASS_CASE = 0xC9   # Sprite_Case::GetClassID 0x0055C480


class _DlCfg:
    own = ('Toyz/Snowballz',)       # the DLL's library list (+4); no .scp in it


def ab(t, a, b):
    """The A (small) or B (big) name by +0x3C8C."""
    return a if t['vars']['s3C8C'] else b


class T(GrabToy):
    GRAB_CURS = 5           # +0x366C: the DLL ctor 0x100011E0

    def __init__(self, run, t):
        """ctor 0x10001120."""
        super().__init__(run, t)
        v = t['vars']
        v['s3C8C'] = True
        for k in ('f366A', 'f365C', 'f365D'):
            v[k] = False
        v['f366C'] = 5
        v['s3C94'] = 0
        PP.init_dl(None, t)     # PORT: +0x3C74..+0x3C88 are never set (nothing reads them: vslot 0x1F0)

    def init_resources(self, run, t):
        """InitToyResources 0x10001520 (the strip is SceneRun.make_toy's): +0x1A = "GrowingA",
        state 0."""
        i = t['strip'].comment_index('GrowingA')
        t['player'].cur = i
        t['frame'] = i
        t['vars']['s3C90'] = 0

    def init_extra(self, run, t, first):
        """InitToyExtraCode 0x100012D0: `first` -> adj[2] = 0x33, adj[6] = 0, adj[7] = 14, adj[8] =
        20 + rand()%11, adj[9] = 15 + rand()%11, adj[11] = rand()%11 (the divisor register 0xB as
        the index), adj[0x17] = 20 + rand()%6, adj[0x19] = 90 + rand()%11, adj[0x1A] = rand()%11,
        adj[0x1B] = 15 + rand()%11, adj[10] = 40 + rand()%11 (8 rand()).  Always: Goal(0x4EA0, ..,
        1, 'DEF ') registered with SBehaviorRegistry::RegisterGoal -> +0x3C70 (the goal a hit pet
        is handed: its registry index, not 0x4EA0; no rand())."""
        if first:
            r = lambda n: (run.rand() >> 2) % n  # noqa: E731
            self.set_adj(t, 2, 0x33)
            self.set_adj(t, 6, 0)
            self.set_adj(t, 7, 14)
            self.set_adj(t, 8, r(11) + 20)
            self.set_adj(t, 9, r(11) + 15)
            self.set_adj(t, 11, r(11))
            self.set_adj(t, 0x17, r(6) + 20)
            self.set_adj(t, 0x19, r(11) + 90)
            self.set_adj(t, 0x1A, r(11))
            self.set_adj(t, 0x1B, r(11) + 15)
            self.set_adj(t, 10, r(11) + 40)
        # Goal::Goal(0x4EA0, "snowball_hitBySnowball", 1, 'DEF ') 0x004B8520 (+0x16 = 1), the DLL
        # class's ctor bytes +0x18 = +0x1B = 1 (vtable 0x10004838)
        t['vars']['s3C70'] = GM.register_goal(run, 'DEF ', 0x4EA0, 'snowball_hitBySnowball',
                                              (0, 0, 1, 0, 1, 0, 0, 1), goal_hit_by_snowball_execute)

    def patch_downloaded_scripts(self, run, t, b, name, load_frames):
        """PatchDownloadedScripts 0x100023C0 (vslot 0x1F0; never reached)."""
        return PP.patch_downloaded_scripts(_DlCfg, run, t, b, name, load_frames)

    def foley(self, run, t, kind, flavor):
        """PlayFoleySound 0x10001610: 0 -> PlaySoundIndex(10 + rand()%2, 0, 100, 0, 0); 1 and 4 ->
        PlaySurfaceContactSound (vslot 0x2B0), PlaySoundIndex(rand()%2, ..); else AlpoSprite's."""
        if kind == 0:
            play_sound_index(run, t, (run.rand() >> 2) % 2 + 10, False, 100, 0, 0)
        elif kind in (1, 4):
            self.surface_contact_sound(run, t)
            play_sound_index(run, t, (run.rand() >> 2) % 2, False, 100, 0, 0)
        else:
            Toy.foley(self, run, t, kind, flavor)

    def rem_in_host_extra(self, run, t, grabbed, resting):
        """RemInHostExtraCode 0x10002180: ToySprite's with GrabbedA/B, RestingA/B."""
        Toy.rem_in_host_extra(self, run, t, ab(t, 'GrabbedA', 'GrabbedB'), ab(t, 'RestingA', 'RestingB'))

    def run_clicks_grabbed(self, run, t, group):
        """RunClicksGrabbed 0x10001820: ToySprite::RunClicksGrabbed(GrabbedA / GrabbedB)."""
        GrabToy.run_clicks_grabbed(self, run, t, ab(t, 'GrabbedA', 'GrabbedB'))

    def run_clicks_dropped(self, run, t, dropped, resting):
        """RunClicksDropped 0x10001840: state 2, AlpoSprite::RunClicksDropped(a, b) (vslot-free:
        the exe function), Reset(false), state 2, PushGroup(ThrowA / ThrowB)."""
        t['vars']['s3C90'] = 2
        _grab.alpo_run_clicks_dropped(run, self, t)
        t['player'].reset(False)
        t['vars']['s3C90'] = 2
        t['player'].push_group(ab(t, 'ThrowA', 'ThrowB'))

    # -- per tick ----------------------------------------------------------------------------
    def click(self, run, t):
        """Host RunClicks 0x100016C0: AlpoSprite::RunClicks; then state 1, grabbed (vslot 0x220)
        and the stack empty: the count +0x3C94 += 1; dp = GetDrawPoint, h = the current area's
        GetHorizonAt(dp) (vslot 0x6C); the cursor moved more than 20.0 this frame and dp.y > h
        (on the snow) -> PushGroup("GrowingB"), PushGroup("GrabbedB"), +0x3C8C = 0 (big),
        UpdateFilmstripAndRect, state 4; dp.y < h -> state 4; else count > 14 or
        percentChance(50) (vslot 0x2BC) -> state 4."""
        _grab.run_clicks(run, self, t)
        v = t['vars']
        p = t['player']
        if v['s3C90'] != 1 or _grab.get_grabbing(t) is None or not p.empty():
            return
        v['s3C94'] += 1
        x, y = get_draw_point(t)
        h = horizon_at(run, x, y)
        if _grab.distance(run) > K_GROW and y > h:
            p.push_group('GrowingB')
            p.push_group('GrabbedB')
            v['s3C8C'] = False
            run.update_filmstrip_and_rect(t)
            v['s3C90'] = 4
            return
        if y < h or v['s3C94'] > 14 or run.percent_chance(50):
            v['s3C90'] = 4

    def update(self, run, t):
        """Host RunUpdate 0x10001D80:
          state 0 -> Reset(false), PushGroup("GrowingA"), PlaySoundIndex(6 + rand()%4, 0, 100, 0,
            0), state 1;
          ToySprite::RunUpdate; grabbed -> (UpdateFilmstripAndRect) done;
          state 2 (thrown): hit = find_hit; GetBounced (vslot 0x1DC, +0x3BA0) -> Reset(false),
            Dropped / Resting (the state stays 2); else speed < 1.0 and GetHorizonAt(dp) > dp.y ->
            state 3, Reset, Dropped / Resting; else a hit and speed > 3.0 -> splat (a pet: then
            vslot 0x2F0(pet); a toy with adj 8 and adj 9 < 90: its SetUsed(this) first); else the
            stack empty -> speed < 1.0: state 3, PushGroup(Resting) / else PushGroup(Throw);
          state 5 (splat) and the stack empty -> SetShouldIBeDeleted(1);
          UpdateFilmstripAndRect (vslot 0x1FC; a no-op after ToySprite::RunUpdate's)."""
        v = t['vars']
        p = t['player']
        if v['s3C90'] == 0:
            p.reset(False)
            p.push_group('GrowingA')
            play_sound_index(run, t, (run.rand() >> 2) % 4 + 6, False, 100, 0, 0)
            v['s3C90'] = 1
        Toy.update(self, run, t)
        if _grab.get_grabbing(t) is None:
            st = v['s3C90']
            if st == 2:
                self.thrown(run, t)
            elif st == 5 and p.empty():
                self.set_should_i_be_deleted(run, t)
        run.update_filmstrip_and_rect(t)

    def thrown(self, run, t):
        """RunUpdate's state 2 (0x10001E2B..0x1000213B)."""
        v = t['vars']
        p = t['player']
        hit = self.find_hit(run, t)
        if v['s3BA0']:
            p.reset(False)
            p.push_group(ab(t, 'DroppedA', 'DroppedB'))
            p.push_group(ab(t, 'RestingA', 'RestingB'))
            return
        x, y = get_draw_point(t)
        h = horizon_at(run, x, y)
        if v['s3BD8'] < K_STOP and h > y:
            v['s3C90'] = 3
            p.reset(False)
            p.push_group(ab(t, 'DroppedA', 'DroppedB'))
            p.push_group(ab(t, 'RestingA', 'RestingB'))
            return
        if hit is not None and v['s3BD8'] > K_SPLAT:
            if SS.is_pet(hit):
                self.splat(run, t)
                self.hit_pet(run, t, hit)
                return
            if SS.is_toy(hit) and SS.get_adj(hit, 8) < 90 and SS.get_adj(hit, 9) < 90:
                run.beh[hit['id']].set_used(run, hit, t)            # vslot 0x278
            self.splat(run, t)
            return
        if p.empty():
            if v['s3BD8'] < K_STOP:
                v['s3C90'] = 3
                p.push_group(ab(t, 'RestingA', 'RestingB'))
            else:
                p.push_group(ab(t, 'ThrowA', 'ThrowB'))

    def splat(self, run, t):
        """Reset(false); cos(heading +0x3BE0) taken, the speed +0x3BD8 = 0.0, state 5; cos < 0.0 ->
        PushGroup(SplatLeftA/B) else SplatRightA/B; PlaySoundIndex(2 + rand()%4, 0, 100, 0, 0)."""
        v = t['vars']
        t['player'].reset(False)
        c = x87.cos(v['s3BE0'])
        v['s3BD8'] = 0.0
        v['s3C90'] = 5
        if c < 0.0:
            t['player'].push_group(ab(t, 'SplatLeftA', 'SplatLeftB'))
        else:
            t['player'].push_group(ab(t, 'SplatRightA', 'SplatRightB'))
        play_sound_index(run, t, (run.rand() >> 2) % 4 + 2, False, 100, 0, 0)

    def hit_pet(self, run, t, pet):
        """The DLL's vslot 0x2F0 0x100021C0(pet): pet+0x3E10 == 0, its GoalManager (+0x3D54) +0x20
        (goal processing) == 1 and not GetIsNewborn (pet vslot 0x45C) -> GM vslot 0x10
        AddGoal(GoalToken(+0x3C70, 100, Empty, Empty, -1, -1, -1)).  PORT: a pet without a brain
        logs 'snowballGoal' instead."""
        br = getattr(pet.get('pet'), 'brain', None) if isinstance(pet, dict) else None
        if br is None:
            run.event(t, 'snowballGoal', pet['id'], t['vars']['s3C70'])
            return
        if br.f3E10 or not br.gm.processing or br.get_is_newborn():
            return
        GM.extend_registry(br.gm.registry, run)
        br.gm.add_goal(GM.GoalToken(t['vars']['s3C70'], 100, GM.EMPTY_SPRITE, GM.EMPTY_SPRITE,
                                    -1, -1, -1))

    def find_hit(self, run, t):
        """0x100019D0: what the flying snowball hits.  The current area's sprites (Host::GetHostList
        with a Match, flags 8 = F_AREAS); none when |cos(heading)| < 0.707.  Else the first sprite,
        in list order, that is not this one and is the carrying case (GetClassID vslot 0x188 ==
        0xC9) with the rects overlapping, or a physical toy (GetIsToyz, GetPhysical) with adj[0x19]
        < 70 and adj[8] > 40 overlapping, or a pet (GetIsPetz) whose draw rect holds this one's
        draw point, and that it closes on fast enough: speed^2 + s^2 - 2 cos(heading - its angle)
        s speed > 256.0 (s, angle: its GetSpeed / GetAngle, vslots 0x280 / 0x288).  PORT: the x87
        extended precision of that sum is not modelled."""
        lst = []
        SS.get_host_list(SS.area_host(run), lst, SS.Match(SS.M_ALL), SS.F_AREAS, run)
        v = t['vars']
        r = list(t['rect'])
        c = x87.cos(v['s3BE0'])
        if c < 0.0:
            c = -c
        if c < K_HIT_COS:
            return None
        case = getattr(getattr(run, 'case', None), 's', None)
        x, y = get_draw_point(t)
        for sp in lst:
            notself = sp is not t
            over1 = case is not None and sp is case and intersects(r, sp['rect'])
            over2 = (SS.is_toy(sp) and run.beh[sp['id']].get_physical(run, sp)
                     and SS.get_adj(sp, 0x19) < 70 and SS.get_adj(sp, 8) > 40 and intersects(r, sp['rect']))
            q = sp['rect']
            over3 = SS.is_pet(sp) and q[0] <= x < q[2] and q[1] <= y < q[3]
            if notself and (over1 or over2 or over3):
                s, me = _grab.speed_of(sp), v['s3BD8']
                a = me * me + s * s
                b = x87.cos_mul(v['s3BE0'] - _grab.angle_of(sp), s) * me
                if a - (b + b) > K_CLOSING:
                    return sp
        return None


def goal_hit_by_snowball_execute(b, g):
    """The DLL goal snowball_hitBySnowball's Execute 0x10002600 (vtable 0x10004838; its Filter
    0x100025F0 returns 0: only a hit adds it).  Status 0, +0x3C (mode) 0: crand(100) < 75 ->
    DetachSprites(10, 0x29A) (vslot 0x3A4); plan 0x36 Metascript with a28 = UAction 0x1D9.  Mode 1:
    +0x138 = 1, priority (+0x38) = 0x63, plan 0x36 with a28 = 0x1CA, a2c = a30 = 0.  Status 3: mode
    >= 1 -> 5; else mode + 1, the active goal's status = 0 and UpdateGoals (vslot 0x14: the goal
    starts again in mode 1).  Status 4 -> 5.  (+0x139 is not written.)"""
    if g.status == 0:
        if g.f3C == 0:
            if (b.rng.rand() >> 2) % 100 < 0x4B:
                b.detach_sprites(10, 0x29A)
            g.pt.plan = 0x36
            g.pt.a28 = 0x1D9
        elif g.f3C == 1:
            g.f138 = 1
            g.priority = 0x63
            g.pt.plan = 0x36
            g.pt.a28 = 0x1CA
            g.pt.a2c = 0
            g.pt.a30 = 0
        return
    if g.status == 3:
        if g.f3C >= 1:
            g.status = 5
            return
        g.f3C += 1
        b.gm.active_goal_token().status = 0
        b.gm.update_goals()
        return
    if g.status == 4:
        g.status = 5
