#!/usr/bin/env python3
"""The Adoption Center's UI: Sprite_Adpt (g_Adpt 0x00643D88) and adopting (docs/reverse-engineering/shell.md §5),
mirrored by faithful/adoption.js.

Model:
- `Adpt(run)` = `new Sprite_Adpt` (ctor 0x00558B50) + InitAdpt 0x00558E60 from the Adoption
  Center's RealInitArea 0x10001320 (tools/scenebeh/Adoption_Center.py, sessions only): it takes
  over the scene's 'adpt' sprite (ADPT.flm, frame = product): z -40000, SetAdjValue (6, 9),
  (7, 0xC), (8, 100), (9, 100), (10, 100) (disassembly: the first is (6, 9)), the icon strips
  ADPTICON_CATF / CATM / DOGF / DOGM, Sounds_Adpt.txt, InitHost(2, true, 1) and its Sprite_Door
  (ADPTDOOR.flm, tools/petcase.py Door) in host slot 0, FixRects(0).  No rand().
- Per frame the area's Host passes call `click` (RunClicks 0x005591A0), `run_always`
  (AlpoSprite::RunAlways: the door first) and `update` (RunUpdate 0x005595B0: the door's
  RunUpdate, FixRects(0)); the scene draws `draw_ops` (Draw 0x0055A550).
- RealGoToArea 0x10001C20: LoadPetzBMPs 0x00559E80 (the menu bitmaps: PORT, none) and
  AreaGoToCode 0x005597B0 (the door's SetDone, FixRects(1)); RealExitArea 0x10001CA0: KillPetz
  0x00559C80.
- `load_petz` = LoadPetz 0x005599C0 (the visitor from CheckForPetToComeOut, or the breed menu's
  pick through Oberon::HandleWindozMessage 0x0054AAB0): the pet is made by the session's
  `new_pet` (tools/petinit.py NewPet: InitPetSprite's every draw), +0x39AC |= 0x200.
- `run_adopt_certificate` = RunAdoptCertificate 0x0055A140 (shell request 4 from ButtC, run by
  PetzApp::HandleShlRequests 0x00472950 after the frame): a generator that yields the modal
  dialogs (DoNameAndAdoptPetDialog 0x0047F2A0: Care Alert DIALOG 177, the name DIALOG 163 with
  ValidateNewPetName 0x0047DD80, the pledge DIALOG 164) and gets the user's answers back
  (tools/oberon.py runs it: the frames go on while a dialog is up, after g_DlgGlobals+0x34
  skipped timer messages).  An adopted pet: name, AdoptText / AncestryInfo, GetJuvenileAge,
  appended to PetzInfo::s_AdoptedPetLoadInfo / s_AdoptedPetPetzInfo (`ob.adopted`) and saved
  (tools/petmodule.py save_an_adopted_pet); the pets not adopted are deleted, then
  GoToAreaByName("Family Room") 0x0055A4C7.

rand() draws: LoadPetz `(%30 + 15) * 14` -> g_ShlGlobals+0x368, then the pet's InitPetSprite
(docs/reverse-engineering/shell.md §5.5).  RunClicks, PickPetz, KillPetz, FixRects, Draw, RunAdoptCertificate and
the dialogs draw nothing (the cursor's PlayFoleySound 0x10 / 0x14 / 0x15 are fixed sounds of the
default foley group: no draw; PORT: logged as events).
"""
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.append(HERE)
import scene as S  # noqa: E402
import petcase as PC  # noqa: E402
import textdraw as TD  # noqa: E402

REZ = PC.REZ                                        # res/Petz_4_Rez
BUTTS = ('ButtA', 'ButtB', 'ButtC', 'ButtD')        # 0x0062FF40
ICONS = ('IconA', 'IconB')                          # 0x0062FF50
ICON_STRIPS = ('ADPTICON_CATF', 'ADPTICON_CATM', 'ADPTICON_DOGF', 'ADPTICON_DOGM')
ADPT_ADJ = ((6, 9), (7, 0xC), (8, 100), (9, 100), (10, 100))
MENU_BASE = 3000                                    # the popup ids: 3000 + index
SOUND_BUTTON = 0                                    # vslot 0x2A8 (0, 0, 100, 0, 0)

# WarnErr ids (STRING 0x15DF + error, captions / prologues)
ERR_NAME_EMPTY = 0x1C                               # 5627 "at least one character"
ERR_NAME_DUP = 0x1D                                 # 5628 "already given that name"
ERR_TAG_IN_USE = 0x13                               # 5618 (caption 0x1586 "Name Tag In Use")
ERR_NO_PETZ = 0x14                                  # 5619 (caption 0x1587 "No Petz to Adopt!")


def breed_lnz(module):
    """The breed's adult LNZ under res/ (the first non-RAW_ .lnz of <module>/LNZ, sorted)."""
    d = os.path.join(S.ROOT, 'res', module, 'LNZ')
    fs = sorted(f for f in os.listdir(d) if f.lower().endswith('.lnz') and not f.upper().startswith('RAW_'))
    return '%s/LNZ/%s' % (module, fs[0])


def female_pct(module):
    """The breed's vslot 0x444 InitPet: InitPetSprite's female % (faithful/breedinit.js initPet)."""
    import petinit
    return petinit.breed_table()[module]['initPet']['female']


def pad(s, n):
    b = s.encode('latin1') if isinstance(s, str) else bytes(s)
    return (b + b'\0' * n)[:n]


def strcpy(old, s):
    """s and its NUL written over old: what was behind them stays (a saved Calico named Rex: "Rex\\0er" of Jester)."""
    b = s.encode('latin1') + b'\0'
    return b + bytes(old)[len(b):]


def cstr(b):
    return bytes(b).split(b'\0', 1)[0].decode('latin1')


def make_loadinfo(dl, sid):
    """The LoadInfo (petfile dict) LoadPetz copies from s_DownloadedPetz[i] (0x430 bytes) with
    +0 = the new session id: +2 the breed's default name, +0x102 the breed, +0x202 the DLL path,
    +0x30C -1 (the ctor's), +0x310 dog, +0x314 the RCDATA 1003 flags.  PORT: +0x308 (DLL index) 0.  The
    GUID (+0x320) is zero: the caller makes one."""
    ext = '.dog' if dl['dog'] else '.cat'
    folder = dl['module'].split('/')[0]
    return {'session_id': sid, 'name': pad(dl['name'], 256), 'breed': pad(dl['breed'], 256),
            'path': pad('\\Resource\\%s\\%s%s' % (folder, dl['breed'], ext), 260), 'pad306': b'\0\0',
            'dll_index': 0, 'id_30c': -1, 'load_type': dl['dog'], 'flags': dl['flags'],
            'version': 0x0ACB0002, 'loadinfo_checksum': 0, 'petzinfo_checksum': 0, 'guid': b'\0' * 16}


# =========================================================================== Sprite_Adpt
class Adpt:
    """Sprite_Adpt (0x3D34 bytes).  Fields: +0x3C68 button rects (ButtA..D), +0x3CA8 state (0 up,
    1 held, 2 released on it), +0x3CB8 press offset, +0x3CC8 held off the button, +0x3CCC icon
    rects, +0x3CF8 / +0x3D08 the two pet slots (`slots`: brains), +0x3D0C the picked slot
    (`pick`), +0x3D10..+0x3D1C icon strips, +0x3D24 the door."""

    def __init__(self, run, s):
        self.run = run
        self.s = s
        self.strip = s['strip']
        self.buttons = [[0, 0, 0, 0] for _ in range(4)]
        self.bstate = [0] * 4
        self.press = [0] * 4
        self.out = [0] * 4
        self.icons = [[0, 0, 0, 0] for _ in range(2)]
        self.slots = [None, None]
        self.pick = -1                                   # ctor: +0x3D0C = -1
        self.icon_strips = [S.Strip(REZ, n) for n in ICON_STRIPS]
        self.breed_icons = {}                            # (breed, name) -> the breed DLL's icon strip
        self.door = None
        self.init_adpt()

    def init_adpt(self):
        """InitAdpt 0x00558E60 (see the module docstring)."""
        s = self.s
        s['z'] = -40000                                  # +0x3B70
        s['flag'] = True                                 # +0x3B7C = 1
        s.setdefault('vars', {})
        # InitAlpoSprite(LoadInfo(id, "Adpt"), EType 4) (0x00558E87..0x00558E9D), then SetAdjValue
        from sceneanim import init_alpo
        init_alpo(s, {'name': 'Adpt', 'etype': 4, 'adj': ADPT_ADJ})
        s['sounds'] = PC.sound_bank('SOUNDS_ADPT')
        self.door = PC.Door(self.run, self, S.Strip(REZ, 'ADPTDOOR'))
        self.door.init_door('adpt:door')
        s['vars']['hosted'] = [self.door.s]              # MoveAlpoToHost(door, adpt host, 0)
        s['vars']['eopen'] = 2                           # InitHost(2, true, 1), whose InitFillOnce writes
        ob = getattr(self.run, 'session', None)          # "Host Adpt <id>'s OnceOnly";
        if ob is not None:                               # RealFillOnce is Host's empty one (0x005A0FC4 slot 7)
            import caseshelf as CS
            s['sid'] = ob.new_session_id(1000)
            self.door.s['sid'] = ob.new_session_id(1000)               # 0x00559141
            ob.more_sids.add(self.door.s['sid'])
            CS.init_fill_once(ob.reg, ob.shl, 'Adpt %d' % s['sid'], lambda m, r: None)
        s['vars']['slotted'] = True
        s['vars']['moved'] = True
        s['case_draw'] = self.draw_ops
        s['own_dirty'] = lambda: ()                      # its SetDirty calls are all here (tools/xstage.py)
        self.fix_rects(False)

    # -- FixRects 0x005595F0 (VERIFIED) -----------------------------------------------------------
    def fix_rects(self, force):
        """When moved (vslot 0x23C) or forced: SetMoved(0); (dx, dy) = draw rect.tl - the bounds of
        the main frame (+0x1A).tl; button i = bounds(ButtNames[i] + press[i]) + (dx, dy); icons =
        bounds(IconA / IconB) + (dx, dy); the door's SetDrawRect(bounds(its current frame) + (dx,
        dy)) (vslot 0x2C) and its FixRects(0)."""
        v = self.s['vars']
        if not (v.get('moved') or force):
            return
        v['moved'] = False
        st = self.strip
        b = st.bounds(self.s['frame'])
        dx, dy = self.s['rect'][0] - b[0], self.s['rect'][1] - b[1]
        for i, n in enumerate(BUTTS):
            self.buttons[i] = PC.offset(st.bounds(st.comment_index(n) + self.press[i]), dx, dy)
        for i, n in enumerate(ICONS):
            self.icons[i] = PC.offset(st.bounds(st.comment_index(n)), dx, dy)
        d = self.door
        d.set_draw_rect(PC.offset(d.strip.bounds(d.s['player'].cur), dx, dy))
        d.fix_rects(False)

    def area_go_to_code(self):
        """AreaGoToCode 0x005597B0: Sprite_Door::SetDone, FixRects(1)."""
        self.door.set_done()
        self.fix_rects(True)

    # -- the Host passes ----------------------------------------------------------------------------
    def run_always(self, run, s):
        """AlpoSprite::RunAlways 0x00521680: Host::RunAlways (the door and its pets), then armed."""
        from scenebeh._engine import alpo_run_always
        self.door.run_always()
        alpo_run_always(s)

    def update(self, run, s):
        """RunUpdate 0x005595B0: AlpoSprite::RunUpdate (EOpen 2: no children), the door host's
        slot 8 (Sprite_Door::RunUpdate), FixRects(0)."""
        self.door.run_update(run)
        self.fix_rects(False)

    def click(self, run, s):
        """RunClicks 0x005591A0 (VERIFIED; `this` = the Host part): AlpoSprite::RunClicks first
        (Host::RunClicks: the door; Sprite_Adpt is not grabable, +0x3667 = 0), then the case's
        press / hold / release mechanics on the 4 buttons (+0x49C = 10 on a press); s_UserGrab, or
        s_UserStop held by another sprite -> every held button lets go (0x00559539).
        g_DlgGlobals+0x60 (the Adopt Petz Now menu) -> cleared, ButtC released on (state 2)."""
        self.door.run_clicks(run)
        stop = PC.user_stop_sprite(run)
        if PC.user_grab(run) or (stop is not None and stop is not self.s):
            for i in range(4):
                if self.bstate[i] == 1:
                    self.bstate[i] = 0
                    if self.out[i]:
                        self.out[i] = 0
                    else:
                        self.press_by(i, -1)
            return
        if PC.button_down(run):
            if not PC.button_prev(run):
                for i in range(4):
                    if PC.cursor_in(run, self.buttons[i]):
                        PC.run_shl(run).f49C = 10
                        self.bstate[i] += 1
                        self.press_by(i, 1)
                    elif self.bstate[i] == 1:
                        self.bstate[i] = 0
                        if self.out[i]:
                            self.out[i] = 0
                        else:
                            self.press_by(i, -1)
        elif PC.button_prev(run):
            for i in range(4):
                if self.bstate[i] == 1:
                    self.bstate[i] = 2 if PC.cursor_in(run, self.buttons[i]) else 0
                    if self.out[i]:
                        self.out[i] = 0
                    else:
                        self.press_by(i, -1)
        for i in range(4):
            if self.bstate[i] != 1:
                continue
            if PC.cursor_in(run, self.buttons[i]):
                if self.out[i]:
                    self.out[i] = 0
                    self.press_by(i, 1)
            elif not self.out[i]:
                self.out[i] = 1
                self.press_by(i, -1)
        ob = run.session
        if ob is not None and ob.dlg.f60:
            ob.dlg.f60 = 0
            self.bstate[2] = 2
        for i in range(4):
            if self.bstate[i] == 2:
                self.bstate[i] = 0
                self.button_action(run, i)

    def press_by(self, i, d):
        """A button's drawn frame (+0x3CB8), SetDirty(its rect, true) (vslot 0x48: 0x0055924D, 0x00559283, 0x0055931B,
        0x0055938A, 0x005593B2, 0x0055957A)."""
        self.press[i] += d
        PC.host_dirty(self.run, self.s, self.buttons[i])

    def button_action(self, run, i):
        """The release actions (jump table in RunClicks): ButtA / ButtB: a pet in the slot ->
        WarningMessageWithShutoff(0x13, 0x1586, 0x1589, g_DlgGlobals+0x167), else PickPetz(i); then
        sound 0.  ButtC: no slot pet with +0x3E10 == 0 -> sound 0 and WarnErr_Message(0x14, 0x1587,
        0x1589, 0x84A50000, 1), else shell request 4 (RunAdoptCertificate).  ButtD:
        Oberon::PickArea(ButtD's (right, top)) (the Go To menu) and sound 0."""
        ob = run.session
        if i < 2:
            if self.slots[i] is not None:
                ob.warning_with_shutoff(ERR_TAG_IN_USE, 0x1586, 0x1589, 'f167')
            else:
                self.pick_petz(run, i)
            self.play_sound(run, SOUND_BUTTON)
        elif i == 2:
            if not any(b is not None and b.f3E10 == 0 for b in self.slots):
                self.play_sound(run, SOUND_BUTTON)
                ob.warn_err_message(ERR_NO_PETZ, 0x1587, 0x1589)
            else:
                ob.push_request(4)
        else:
            b = self.buttons[3]
            import gotomenu
            gotomenu.pick_area(ob, (b[2], b[1]))       # Oberon::PickArea 0x0054B050 (0x00559501)
            self.play_sound(run, SOUND_BUTTON)

    def play_sound(self, run, idx):
        run.sound(self.s, idx, 0, 100, 0, 0)

    # -- PickLoadPetz 0x005597D0 / PickPetz 0x00559800 ------------------------------------------
    def pick_load_petz(self):
        """+0x3D0C = the first empty slot of 2; false when both are full."""
        for i in range(2):
            if self.slots[i] is None:
                self.pick = i
                return True
        return False

    def pick_petz(self, run, i):
        """PickPetz 0x00559800: +0x3D0C = i; the popup menu g_ShlGlobals+0x6E0, one item per
        s_DownloadedPetz entry (id 3000 + index, its PtzFiles bitmap +0x3D20[i], GetIcon, dwItemData 0, the
        display text LoadInfo+0x330); at the slot button's (l, t) (ClientToScreen -> +0x48C /
        +0x490, +0x494 = 1); shell request 9 (TrackPopupMenu)."""
        self.pick = i
        ob = run.session
        import petdialogs as PD
        items = [{'id': MENU_BASE + k, 'text': e['display'], 'module': e['module'], 'icon': 0,
                  'bmp': PD.get_icon(e), 'picture': '%s/BMP/%s.bmp' % (e['module'], e['name'].upper())}
                 for k, e in enumerate(ob.downloads.petz)]
        b = self.buttons[i]
        ob.push_request(9, {'items': items, 'at': [b[0], b[1]]})

    # -- LoadPetz 0x005599C0 (VERIFIED) / KillPetz 0x00559C80 ------------------------------------
    def load_petz(self, menu_id, user, errors):
        """(menu id, user, errors): SetDirty; draw g_ShlGlobals+0x368 = (%30 + 15) * 14, +0x364 =
        +0x360; s_DownloadedPetz[menu id - 3000] with id GetNewSessionID(3000); DLLNew + vslot
        0x444(&li, !user) (the session's new_pet: InitPetSprite, its tail with +0x4912 = !user);
        the slot +0x3D0C points at it (set before InitPetSprite); +0x39AC |= 0x200 (never saved);
        user -> PushLayeredUAction(0x265, 1, 2); +0x3D0C = -1.  -> the brain."""
        run = self.run
        ob = run.session
        shl = ob.shl
        PC.host_dirty(run, self.s)                       # 0x005599DE
        shl.f368 = (PC.crand(run.rng, 30) + 15) * 14
        shl.f364 = shl.f360
        dl = ob.downloads.petz[menu_id - MENU_BASE]
        sid = ob.new_session_id(MENU_BASE)
        li = make_loadinfo(dl, sid)
        # XGUID_Create(li + 0x320) 0x00559A8E: UuidCreate, no draw (PORT: a hash)
        import petinit
        li['guid'] = petinit.ident_hash('adopt:%d:%d:%d' % (ob.time_now(), ob.tick, sid))
        slot = self.pick
        b = ob.new_pet(run, dl['module'], li, None)
        if slot >= 0:
            self.slots[slot] = b
        ob.start_pet(b, user)
        b.no_save = True                                 # +0x39AC |= 0x200
        if user:
            b.push_layered_uaction(0x265, 1, 2)
        self.pick = -1
        return b

    def kill_petz(self):
        """KillPetz 0x00559C80: each slot's pet SetShouldIBeDeleted(1) (vslot 0x6C), the slot
        cleared."""
        for i in range(2):
            b = self.slots[i]
            if b is not None:
                b.set_should_i_be_deleted()
            self.slots[i] = None

    def get_icon_list(self, run):
        """GetIconList 0x00559CE0 (vslot 0x2DC, from Area::HidePetz): the list emptied and sized 2;
        the pets of the current area (Area_CollectHosts(g_CurrentArea, PetzMatch, 2): recursive)
        in order, a deleted one (vslot 0x68) as NULL."""
        import spritesearch as SS
        out = []
        SS.get_host_list(SS.area_host(run), out, SS.PetzMatch(), SS.F_ALL, run)
        lst = [None, None]
        for k, sp in enumerate(out):
            b = sp['pet'].brain
            v = None if (b is None or getattr(b, 'deleted', False)) else b
            if k < 2:
                lst[k] = v
            else:
                lst.append(v)                            # past the 2 entries: the original overruns
        return lst

    def adpt_icon_strip(self, b):
        """PetSprite::GetAdptIcon 0x0051BB00 (vslot 0x458): GetIsCatz (vslot 0x14) ? (female ?
        CatF : CatM) : DogF / DogM (g_Adpt +0x3D10..+0x3D1C); the Bunny's 0x10001740 and the
        Pig's: female (PetzInfo+0x5BBA0) ? its F : its M strip, loaded by its InitPet from the breed
        DLL (faithful/breedinit.js icons)."""
        return PC.pet_icon_strip(b, 'adpt', self.icon_strips, self.breed_icons)

    # -- Draw 0x0055A550 (VERIFIED) -----------------------------------------------------------------
    def draw_ops(self):
        """AlpoSprite::Draw (the main frame); each button's frame GetButtIndex 0x0055A500 (comment
        index + press) at its rect (transparent 0xFD); ButtA / ButtB: a pet -> its GetAdptIcon
        (adpt_icon_strip) frame = press at the icon rect and
        its LoadInfo+0x330 text (pet+0x39C8), an empty slot -> "Pick A Pet"; centred, colour 0xF5
        (tools/textdraw.py button_text); then the door (vslot 0x70 DrawStacked)."""
        st = self.strip
        ops = [('frame', st, self.s['frame'], self.s['rect'][:2])]
        for i, n in enumerate(BUTTS):
            ops.append(('frame', st, st.comment_index(n) + self.press[i], self.buttons[i][:2]))
            if i < 2:
                b = self.slots[i]
                if b is not None:
                    ist = self.adpt_icon_strip(b)
                    ops.append(('frame', ist, self.press[i], self.icons[i][:2]))
                name = None if b is None else cstr(b.loadinfo['breed']) if hasattr(b, 'loadinfo') else ''
                ops.append(('text', TD.button_text(name, self.buttons[i], self.icons[i], self.press[i])))
        ops.extend(self.door.draw_ops())
        return ops


# =========================================================================== adopting
def validate_new_pet_name(ob, name, exclude=-1):
    """ValidateNewPetName 0x0047DD80 (VERIFIED)(hwnd, excludeIdx): StripTrailingBlanks on
    g_DlgPetName; empty -> WarnErr_Message(0x1C, 0x158B, 0x1589, 0x40, 1); an adopted pet whose
    name has the same length and _strnicmp-matches, at an index other than `exclude` ->
    WarnErr_Message(0x1D, ...).  -> (ok, the stripped name, error id)."""
    name = name.rstrip(' ')
    if not name:
        return False, name, ERR_NAME_EMPTY
    for k, e in enumerate(ob.adopted):
        n = e['name']
        if len(n) == len(name) and n.lower() == name.lower() and k != exclude:
            return False, name, ERR_NAME_DUP
    return True, name, 0


def strip_user_name(s):
    """XSystem::StripTrailingBlanksAndNonLegalChars 0x004165A0 (PORT: trailing blanks and the
    characters a file name cannot hold)."""
    s = ''.join(c for c in s if c not in '\\/:*?"<>|')
    return s.rstrip(' ')


def do_name_and_adopt_pet_dialog(ob, li, b, cursor_flag):
    """DoNameAndAdoptPetDialog 0x0047F2A0 (VERIFIED), a generator -> True when adopted.  Yields the
    dialogs ({'kind': 'dialog', 'id': ..}) and gets the answers: DIALOG 177 True / False; DIALOG
    163 None (Cancel) or [pet name, your name]; a WarnErr message box anything; DIALOG 164 True
    (Adopt) / False."""
    shl, dlg = ob.shl, ob.dlg
    if b is None or shl.f4D8:
        return False
    shl.f4D8 = 1
    ob.events.append((ob.tick, None, 'adoptFonts', ()))
    if len(ob.adopted) > 2:                              # Care Alert, CareAlertDlgProc 0x0047E630
        dlg.f34 += 2
        ob.cursor_foley(0x13)                            # its WM_INITDIALOG: PlayFoleySound(0x13, -1)
        ok = yield {'kind': 'dialog', 'id': 177, 'count': len(ob.adopted),
                    'pets': [e['name'] for e in ob.adopted]}
        if not ok:
            shl.f4D8 -= 1
            return False
    female = b.petzinfo.f5BBA0
    breed_text = b.display                               # g_DlgPetBreedText = li+0x330
    user = shl.f240
    name = cstr(li['name'])                              # g_DlgPetName = li+2
    dlg.f34 += 1
    # NamePetDlgProc 0x0047DEB0, lParam female ? 3 : 1; WM_INITDIALOG: g_CursorSprite
    # PlayFoleySound(0x14, -1), the edit subclass 0x0047DE50, the texts, and
    # PushEventToAllPetz(0x33, g_EmptySprite, g_CursorSprite, 0)
    ob.cursor_foley(0x14)
    ob.push_event_to_all_petz(0x33)
    while True:
        ans = yield {'kind': 'dialog', 'id': 163, 'name': name, 'user': user, 'breed': breed_text,
                     'female': female}
        if ans is None:                                  # IDCANCEL: CleanEndDialog(0)
            shl.f4D8 -= 1
            return False
        name, user = ans[0][:0xFF], ans[1][:0xFF]
        ok, name, err = validate_new_pet_name(ob, name, -1)
        if not ok:
            yield from ob.warn_err_message_box(err, 0x158B, 0x1589)
            continue
        user = strip_user_name(user)
        if not user:
            yield from ob.warn_err_message_box(ERR_NAME_EMPTY, 0x158B, 0x1589)
            continue
        break
    # OK: li+2 = the name, TextInfo::AdoptText(user, -1), AncestryInfo::SetName 0x0056B5B0 /
    # SetAdopter 0x0056B690, shl+0x240 = user, the live pet's CreateHeadShot(0xF3)
    li['name'] = strcpy(li['name'], name)                # only the caller's copy: the pet's own once it is adopted
    b.adopt_text = user
    b.ancestry_name = name
    b.ancestry_adopter = user
    shl.f240 = user
    _head_shot(ob, b)
    if not cursor_flag[0]:
        cursor_flag[0] = True
        ob.cursor_foley(0x10)
    dlg.f34 += 1
    ob.cursor_foley(0x15)                                # AdoptPledgeDlgProc 0x0047E8E0 WM_INITDIALOG
    ok = yield {'kind': 'dialog', 'id': 164, 'name': name, 'user': user, 'breed': breed_text,
                'female': female, 'date': ob.local_date()}
    shl.f4D8 -= 1
    return bool(ok)


def _head_shot(ob, b):
    """vslot 0x450 CreateHeadShot(0xF3) (tools/headshot.py), logged."""
    from headshot import create_head_shot
    ob.events.append((ob.tick, b.pet.s['id'], 'createHeadShot', (0xF3,)))
    create_head_shot(b.pet)


def run_adopt_certificate(ob, adpt):
    """RunAdoptCertificate 0x0055A140 (VERIFIED), a generator (see do_name_and_adopt_pet_dialog).
    Per slot with a pet fully out (+0x3E10 == 0): a copy of its LoadInfo (+0x3698), the dialogs;
    adopted -> the name to the pet (+0x369A), CreateHeadShot, PetzInfo+0x5BBA2
    = 0, +0x9BC = QueryPerformanceCounter (`ob.qpc`), Ancestry+0x18 = time(NULL), AdoptText,
    the age biorhythm (XBrain +0x160) vslot 0x10 = GetJuvenileAge 0x00556BD0, LoadInfo+0x314 bit 3
    -> +0x5BBA1 = 1, +0x39AC &= ~0x200, both arrays appended, SaveAnAdoptedPet(.., true).  Then,
    when any was adopted: each slot's pet not adopted SetShouldIBeDeleted(1), every slot
    unlinked, GoToAreaByName("Family Room"), CSSvGlobals::SetNumAdoptedPetz, the voice names
    (VoiceRec_RebuildPetNames 0x0046F2C0: PORT, an event)."""
    import petmodule as PM
    any_adopted = False
    not_adopted = [True, True]
    cursor_flag = [False]
    for i in range(2):
        b = adpt.slots[i]
        if b is None or b.f3E10 != 0:
            continue
        li = dict(b.loadinfo)
        ok = yield from do_name_and_adopt_pet_dialog(ob, li, b, cursor_flag)
        if not ok:
            continue
        b.loadinfo['name'] = strcpy(b.loadinfo['name'], cstr(li['name']))    # 0x0055A208
        b.name = cstr(li['name'])
        _head_shot(ob, b)
        pi = b.petzinfo
        pi.f5BBA2 = 0
        pi.f9BC = ob.qpc()
        b.ancestry_time = ob.time_now()
        age = PM.get_juvenile_age(b)
        b.bio[8].set_val(age) if hasattr(b.bio[8], 'set_val') else setattr(b.bio[8], 'val', age)
        if b.loadinfo['flags'] & 8:
            pi.f5BBA1 = 1
        b.no_save = False
        any_adopted = True
        not_adopted[i] = False
        e = PM.adopted_entry(ob, b)
        ob.adopted.append(e)
        PM.save_an_adopted_pet(ob, e, True)
    if any_adopted:
        for i in range(2):
            b = adpt.slots[i]
            if b is not None and not_adopted[i]:
                b.set_should_i_be_deleted()
            adpt.slots[i] = None
        ob.go_to_area_by_name('Family Room')
        PM.set_num_adopted_petz(ob)
        ob.events.append((ob.tick, None, 'SetNumAdoptedPetz', (len(ob.adopted),)))
        ob.events.append((ob.tick, None, 'voiceRebuildPetNames', ()))
