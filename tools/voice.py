#!/usr/bin/env python3
"""Voice commands, the game's side (docs/reverse-engineering/voice.md): VoiceRec (g_VoiceRec 0x006419B0), the voice
dictionary (CustomDictionary g_Voice 0x00643568), the Voice Rec menu, the start-up warnings, the
practice dialog and the DoDrawFrame events.  Transcribed from the disassembly of `Petz 4.exe`.

The IBM ViaVoice engine (smapi.dll, imported by ordinal; UVocab.dll) is NOT ported.  The game
talks to it through SMAPI calls and SMAPI callbacks; here every Sm* call goes to an `engine`
object (the SMAPI boundary, docs/reverse-engineering/voice.md), and the engine calls VoiceRec's callbacks back.  Two
engines: NoEngine (what the original meets when ViaVoice is not installed: SmOpen succeeds,
SmConnect fails) and StandInEngine (the port's: it recognises a typed / clicked phrase or a
fixture's, exactly when the vocabulary holds its spelling).  The one interface the rest of the
port sees is VoiceRec.reco_word_cb(spellings), the recognised-word callback 0x004700E0.

  VoiceRec  ctor 0x0046E4C0, InitVocabAndMenu 0x0046E6F0, Enable 0x0046EB90, DefineVocab
            0x0046EC80, RebuildPetNames 0x0046F2C0, MicOn 0x0046F530, MicOff 0x0046F5D0, Disable
            0x0046F670, Cleanup 0x0046F700, OnCommand999 0x0046F780; callbacks disconnect
            0x0046E890, micOn 0x0046F7B0, micOff 0x0046E8C0, audio level 0x0046F9E0 (MicLevelCB),
            defineVocab 0x0046FBF0, recognised word 0x004700E0
  dictionary  LoadVocabulary 0x00534930, the parser 0x00534E40 with its tokenizer 0x00534D00,
            WordConceptIndex2String 0x005351D0, GetConcept 0x005355F0, GetConceptForPhrase
            0x00535780, the phrase's word 0x00535A50
  shell     PetzApp::Init step 21 (0x004722A7..0x0047233D), WM_COMMAND 20040..20043 / 20063 /
            20065 / 20066 / 20067 (PetzApp_DoWMCommand 0x00474767..0x004748EE),
            DoVoicePracticeDialog 0x0047FAE0, VoicePracticeDlgProc 0x0047F770, its update
            0x0047F910, the practice word list 0x00470590
  frame     PetModule::DoDrawFrame 0x0056F44D..0x0056F4BF (events 0x35 / 0x34, g_LastVoiceIdleFrame
            0x006441A0)

rand(): only the practice dialog draws (its word pick, (rand() >> 2) % n, redrawn while it equals
the last); nothing else here does.

    python tools/voice.py            self-test: the dictionary, the phrase mapping, the warnings
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

# WordConceptIndex2String 0x005351D0 (jump table 0x00535454, 0..0x4C): "eWordConceptIndex_" + name
CONCEPT_NAMES = ['generalSound', 'myName', 'otherName', 'positiveFeedback', 'negativeFeedback',
                 'getAttention', 'beQuiet', 'comeHere', 'fetchPrefix', 'sit', 'rollover', 'playDead',
                 'hold', 'speak', 'up', 'down', 'hide', 'beg', 'userName', 'ball', 'stick',
                 'milkBottle', 'tossToy', 'foodBowl', 'brush', 'chewMan', 'clothes', 'shell'] + \
                ['future%02d' % i for i in range(1, 50)]
CONCEPT_TAGS = ['eWordConceptIndex_' + n for n in CONCEPT_NAMES]
N_CONCEPTS = 0x4D
(C_GENERAL_SOUND, C_MY_NAME, C_OTHER_NAME, C_POSITIVE, C_NEGATIVE, C_GET_ATTENTION, C_BE_QUIET,
 C_COME_HERE, C_FETCH_PREFIX, C_SIT, C_ROLLOVER, C_PLAY_DEAD, C_HOLD, C_SPEAK, C_UP, C_DOWN, C_HIDE,
 C_BEG, C_USER_NAME, C_BALL, C_STICK, C_MILK_BOTTLE, C_TOSS_TOY, C_FOOD_BOWL, C_BRUSH, C_CHEW_MAN,
 C_CLOTHES, C_SHELL) = range(0x1C)

# phrase index space (VoiceRec +0xC, VoicePhraseToken +4)
PHRASE_NONE = -1               # nothing recognised this frame
PHRASE_NOISE = -2              # a firm word the vocabularies do not hold (concept 0)
PHRASE_NAME0 = 1000            # 1000 + i: s_AdoptedPetLoadInfo[i]'s name (PetNameVocab)
PHRASE_VOCAB1 = 10000          # 10000 + k: the second word list (+0x1C; never defined)

VOCAB_NAMES = ('BaseVocab', 'ExtraVocab')   # 0x0059A3AC + which * 12 (only which 0 is defined)
PET_NAME_VOCAB = 'PetNameVocab'
MAX_PET_NAMES = 0x7D0          # [0x0059A3A8]: RebuildPetNames' cap on the names

# Voice Rec menu (MENU 120 popup 5) and the meter appended to the bar
ID_ENABLE, ID_DISABLE, ID_MIC_ON, ID_MIC_OFF = 20040, 20041, 20042, 20043
ID_SETUP, ID_OPTIONS, ID_TOOL3, ID_PRACTICE = 20063, 20065, 20066, 20067
ID_METER = 0x4E85              # 20101: AppendMenu(shl+0x4C0, MF_DISABLED, 0x4E85, "-----...")
METER0 = '-' * 20              # 0x00621B48, copied to 0x00641998

# WarnErr ids (STRING 0x15DF + id) and their captions
ERR_NO_FAMILY_MODEL = 0x4A     # "could not find the IBM ViaVoice Family Model" (dlg+0x176)
ERR_NOT_ENABLED = 0x4C         # the practice dialog without an engine
ERR_MIC_OFF = 0x4D             # the practice dialog with the microphone off
ERR_NO_VIAVOICE = 0x4E         # "could not find the IBM ViaVoice software" (dlg+0x175)
ERR_SMAPI = 0x4F               # "Error %s happened while calling Voice routine %s."
CAPTION, PROLOGUE = 0x15B9, 0x15A4
RC_NO_FAMILY_MODEL = 0x5A      # SmConnect's rc that Enable(1) answers with 0x4A + Enable(0)
RC_NOT_INSTALLED = 0x1700      # PORT: SM_RC_SERVER_ERROR stands for SmConnect without ViaVoice
                               # (the original's rc is not shown: any rc but 0 / 0x5A gives 0x4E)

# practice dialog (DIALOG 242)
PRACTICE_DIALOG = 242
IDC_NEW_WORD, IDC_WORD, IDC_RESULT = 0x4F2, 0x4F3, 0x4F4


# ------------------------------------------------------------------------------------------------
# the dictionary

def tokens(text):
    """The tokenizer 0x00534D00 over the "rt"-loaded file (XLoadFromFile drops every CR): skips
    TAB / LF / space / ','; ';' starts a comment that LF ends; NUL ends.  A token starting with '"'
    ends at the next '"' (or, unterminated, at NUL / TAB / LF) and is returned without its
    quotes; any other token ends at NUL / TAB / LF / space / ','.  Yields the strings."""
    s = text.replace('\r', '') + '\0'
    i = 0
    comment = False
    while True:
        c = s[i]
        if c == '\0':
            return
        if c in '\t ,' or c == '\n':
            if c == '\n':
                comment = False
            i += 1
            continue
        if c == ';':
            comment = True
            i += 1
            continue
        if comment:
            i += 1
            continue
        quoted = c == '"'
        j = i
        while True:
            j += 1
            d = s[j]
            if d in '\0\t\n':
                break
            if d in ' ,' and not quoted:
                break
            if d == '"' and quoted:
                break
        if quoted:
            yield s[i + 1:j]
            i = j + 1 if s[j] == '"' else j
        else:
            yield s[i:j]
            i = j


class VoiceRecWordToken:
    """VoiceRecWordToken (vtable 0x0059A7AC, 0x3C bytes): +4 the phrase index (dict +0x10, counted
    as the parser meets words), +8 the text (char[52])."""

    def __init__(self, index, text):
        self.index, self.text = index, text

    def __repr__(self):
        return 'Word(%d, %r)' % (self.index, self.text)


class CustomDictionary:
    """CustomDictionary (g_Voice 0x00643568): +4 the DictionaryConceptTokens (0x14 bytes: +4 the
    concept, +8 the DictionaryWordTokens, each a vector of VoiceRecWordTokens), +0x10 the word
    counter, +0x14 / +0x18 the flat word list DefineVocab gets."""

    def __init__(self):
        self.concepts = []      # [(concept, [[VoiceRecWordToken, ...], ...])]
        self.counter = 0        # +0x10
        self.words = []         # +0x14 (the flat list's texts)

    def parse(self, text):
        """The parser 0x00534E40: a concept tag (strcmp with WordConceptIndex2String(0..0x4C); an
        unknown tag ends the file), then quoted words up to "" (EOF ends too); each word a
        VoiceRecWordToken with index = counter++; the group appended to the concept's
        DictionaryConceptToken, a new one at the end when the concept has none."""
        it = tokens(text)
        for tag in it:
            if tag not in CONCEPT_TAGS:
                return
            c = CONCEPT_TAGS.index(tag)
            group = []
            for w in it:
                if w == '':
                    break
                group.append(VoiceRecWordToken(self.counter, w))
                self.counter += 1
            for cc, groups in self.concepts:
                if cc == c:
                    groups.append(group)
                    break
            else:
                self.concepts.append((c, [group]))

    def load_vocabulary(self, toyz=()):
        """LoadVocabulary 0x00534930 (ecx = g_Voice): the concepts cleared; "\\Art\\AutoBuild\\
        voicerec_global.txt" (Petz 4 Rez.dll TXT VOICEREC_GLOBAL) parsed; then each downloaded toy
        (s_DownloadedToyz, count 0x006435BC) whose LoadInfo flags byte (+0x314) has 0x80: its
        DLL's STRING 0x3EA names "\\Art\\Sprites\\Toyz\\%s\\voicerec_%s.txt" (Milk Bottle:
        Milk_X1).  The texts flattened concept by concept, group by group -> +0x14.  Returns the
        flat list (g_VoiceRec->DefineVocab(0, list); 0x00534CF0 is the g_VoiceRec getter).
        Latent bug kept: the engine reports the flat position, GetConceptForPhrase looks for the [ORIG-BUG OB-49]
        parse counter; they differ when a concept's groups are not consecutive (not in the
        shipped files)."""
        self.concepts = []
        self.counter = 0
        self.parse(_read_txt(os.path.join(ROOT, 'res', 'Petz_4_Rez', 'TXT', 'VOICEREC_GLOBAL.txt')))
        for e in toyz:
            if not e.get('flags', 0) & 0x80:
                continue
            name = _toy_string(e['module'], 0x3EA)
            if not name:
                continue
            p = os.path.join(ROOT, 'res', e['module'].replace('/', os.sep), 'TXT',
                             'VOICEREC_%s.txt' % name.upper())
            if os.path.exists(p):
                self.parse(_read_txt(p))
        self.words = [w.text for _c, groups in self.concepts for g in groups for w in g]
        return list(self.words)

    def get_concept(self, concept):
        """CustomDictionary::GetConcept 0x005355F0(concept, &out): true iff a concept token has it."""
        return any(c == concept for c, _g in self.concepts)

    def concept_for_phrase(self, phrase, pet_name, adopted):
        """GetConceptForPhrase 0x00535780(phrase, pet): -2 -> 0 (generalSound); 1000..9999 ->
        strcmp(s_AdoptedPetLoadInfo[phrase - 1000] name, pet +0x369A) == 0 ? 1 (myName) :
        2 (otherName); else the concept holding a VoiceRecWordToken with index == phrase, -1 when
        none (so 10000+ and unknown phrases are -1).  adopted: the names in order.  PORT: an
        index past the list (the original reads past it) is otherName."""
        if phrase == PHRASE_NOISE:
            return C_GENERAL_SOUND
        if 1000 <= phrase < 10000:
            k = phrase - 1000
            return C_MY_NAME if k < len(adopted) and adopted[k] == pet_name else C_OTHER_NAME
        for c, groups in self.concepts:
            for g in groups:
                for w in g:
                    if w.index == phrase:
                        return c
        return -1

    def phrase_text(self, phrase, adopted):
        """0x00535A50(phrase): 1000..9999 -> the adopted pet's name; else the word token's text
        with index == phrase; '' when none."""
        if 1000 <= phrase < 10000:
            k = phrase - 1000
            return adopted[k] if k < len(adopted) else ''
        for _c, groups in self.concepts:
            for g in groups:
                for w in g:
                    if w.index == phrase:
                        return w.text
        return ''


def _read_txt(path):
    with open(path, 'rb') as f:
        return f.read().decode('latin1')


def _toy_string(module, sid):
    """LoadString(toy DLL, sid) from res/<module>/STRING/*.txt ("id<TAB>text" lines)."""
    d = os.path.join(ROOT, 'res', module.replace('/', os.sep), 'STRING')
    if not os.path.isdir(d):
        return ''
    for fn in os.listdir(d):
        with open(os.path.join(d, fn), encoding='latin1') as f:
            for line in f:
                k, _t, v = line.rstrip('\r\n').partition('\t')
                if k.strip() == str(sid):
                    return v
    return ''


# ------------------------------------------------------------------------------------------------
# the SMAPI boundary

class NoEngine:
    """What the original meets with no ViaVoice installed: SmOpen succeeds
    (smapi.dll ships), SmConnect fails -> WarnErr 0x4E.  Every other call fails."""
    connected = False
    mic = False

    def open(self, vr, app, hwnd, conn_id):
        return 0

    def connect(self, vr, user):
        return RC_NOT_INSTALLED

    def __getattr__(self, name):
        return lambda *a: RC_NOT_INSTALLED


class StandInEngine:
    """The port's engine stand-in (PORT, docs/reverse-engineering/voice.md): SMAPI's state machine with the callbacks
    VoiceRec registered, and a recogniser that hears an utterance exactly when an enabled
    vocabulary holds its spelling (a firm word with that spelling), any other utterance as a firm
    word without spelling.  Callbacks run at once (SmDispatch runs them from the message pump,
    between frames)."""

    def __init__(self):
        self.vr = None
        self.connected = False
        self.mic = False
        self.listening = False      # a SmRecognizeNextWord is pending
        self.vocabs = {}            # name -> [spellings]
        self.enabled = set()
        self.notify_level = False   # SmSet(0xC, 1): audio level notifications
        self.level = 0
        self.log = []

    def _rc(self, name, rc=0, *a):
        self.log.append((name,) + a)
        return rc

    def open(self, vr, app, hwnd, conn_id):          # SmOpen 1029
        self.vr = vr
        return self._rc('SmOpen', 0, app, conn_id)

    def connect(self, vr, user):                      # SmConnect 1011
        self.connected = True
        return self._rc('SmConnect', 0, user)

    def disconnect(self):                             # SmDisconnect 1019 -> the disconnect callback
        self.connected = False
        self.mic = self.listening = False
        self.vocabs.clear()
        self.enabled.clear()
        self.vr.cb_disconnect()
        return self._rc('SmDisconnect')

    def define_vocab(self, name, words, wait):        # SmDefineVocab 1015
        self.vocabs[name] = list(words)
        rc = self._rc('SmDefineVocab', 0, name, len(words))
        if not wait:
            self.vr.cb_define_vocab(name)             # (enables it)
        return rc

    def disable_vocab(self, name):                    # SmDisableVocab 1016
        if name not in self.vocabs:
            return self._rc('SmDisableVocab', 0x53, name)   # 0x53: not defined -> no undefine
        self.enabled.discard(name)
        return self._rc('SmDisableVocab', 0, name)

    def undefine_vocab(self, name):                   # SmUndefineVocab 1069
        self.vocabs.pop(name, None)
        return self._rc('SmUndefineVocab', 0, name)

    def enable_vocab(self, name):                     # SmEnableVocab 1022
        self.enabled.add(name)
        return self._rc('SmEnableVocab', 0, name)

    def halt(self):                                   # SmHaltRecognizer 1025
        self.listening = False
        return self._rc('SmHaltRecognizer')

    def recognize_next_word(self):                    # SmRecognizeNextWord 1052
        self.listening = self.mic
        return self._rc('SmRecognizeNextWord')

    def mic_on(self):                                 # SmMicOn 1027 -> the micOn callback
        if not self.connected:
            return self._rc('SmMicOn', 1)             # SM_RC_NOT_VALID_REQUEST (PORT: not connected)
        self.mic = True
        self.vr.cb_mic_on()
        return self._rc('SmMicOn')

    def mic_off(self):                                # SmMicOff 1026 -> the micOff callback
        self.mic = self.listening = False
        self.vr.cb_mic_off()
        return self._rc('SmMicOff')

    def set(self, item, value):                       # SmSet 1063 (0xC: audio level notify)
        if item == 0xC:
            self.notify_level = bool(value)
        return self._rc('SmSet', 0, item, value)

    def close(self):                                  # SmClose 1010
        return self._rc('SmClose')

    # -- the user's side (the port's input) -------------------------------------------------
    def audio_level(self, level):
        """The microphone's level 0..10 -> the audio level callback (MicLevelCB 0x0046F9E0) while
        notifications are on."""
        self.level = level
        if self.mic and self.notify_level:
            self.vr.cb_audio_level(level)

    def hear(self, utterance):
        """One utterance -> one firm word: its spelling when an enabled vocabulary holds it (case
        as written there), else None -> the recognised-word callback.  Ignored unless connected,
        mic on and a word is being waited for.  Returns the spelling list passed or None."""
        if not (self.connected and self.mic and self.listening):
            return None
        self.listening = False
        u = ' '.join(utterance.split())
        hit = None
        for name in ('BaseVocab', PET_NAME_VOCAB):
            if name in self.enabled:
                for w in self.vocabs.get(name, ()):
                    if w.lower() == u.lower():
                        hit = w
                        break
            if hit is not None:
                break
        words = [hit]
        self.vr.cb_reco_word(words)
        return words


# ------------------------------------------------------------------------------------------------
# VoiceRec

class VoiceRec:
    """VoiceRec (0x28 bytes, g_VoiceRec 0x006419B0; ctor 0x0046E4C0(hwnd)): +0 the audio level,
    +4 the window (shl+0x4C8), +8 connected and vocabulary defined, +9 mic on, +0xA = 1 (the second
    word list is searched), +0xC the phrase of this frame (-1), +0x10/+0x14/+0x18 the base word
    list, +0x1C/+0x20/+0x24 the second.  `ob` is the session (tools/oberon.py) or None (a bare
    SceneRun: the dictionary and the phrase only)."""

    def __init__(self, ob=None, engine=None, hwnd=1):
        self.ob = ob
        self.level = 0          # +0x00
        self.hwnd = hwnd        # +0x04
        self.enabled = 0        # +0x08
        self.mic = 0            # +0x09
        self.fA = 1             # +0x0A
        self.phrase = PHRASE_NONE   # +0x0C
        self.words = []         # +0x10
        self.words1 = []        # +0x1C
        self.engine = engine if engine is not None else NoEngine()
        self.dict = CustomDictionary()
        self.meter = METER0     # 0x00641998
        self.last_idle_frame = 0    # g_LastVoiceIdleFrame 0x006441A0
        self.focus = None       # the voice focus XTSmartPtr<PetSprite> (ptr 0x006434C0)
        self.focus_frame = 0    # 0x006434C4: let go more than 140 frames later (expire_focus)
        self.practice = None    # VoicePracticeDlgProc's globals while DIALOG 242 is up
        self.adopted_names = []  # s_AdoptedPetLoadInfo names without a session
        self.ev_seen = len(ob.events) if ob is not None else 0   # sync_names' place in ob.events

    # -- helpers ---------------------------------------------------------------------------
    def adopted(self):
        if self.ob is not None:
            return [e.get('name', '') for e in self.ob.adopted]
        return self.adopted_names

    def _event(self, *a):
        if self.ob is not None:
            self.ob.event(None, *a)

    def _check(self, rc, api, routine, pos):
        """The error tail of every VoiceRec routine: rc != 0 -> WarnErr_MessageStr2(0x4F,
        STRING 0x16C4 + rc, sprintf(STRING 0x15BA "%s from Petz routine %s from position %d",
        api, routine, pos), 0x15B9, 0x15A4, MB 0x84A50000, 1) (0x00470D60); the routine returns
        its own negative code.  True when rc != 0."""
        if not rc:
            return False
        if self.ob is not None:
            from dlgres import petz_string
            try:
                rcname = petz_string(0x16C4 + rc) or str(rc)
            except Exception:
                rcname = str(rc)
            where = petz_string(0x15BA) % (api, routine, pos)
            self.ob.warn_err_message(ERR_SMAPI, CAPTION, PROLOGUE, (rcname, where))
        return True

    def _menu(self, mid, grayed):
        """EnableMenuItem(app+0x3C = the Voice Rec popup, mid, MF_BYCOMMAND | grayed): 20040 /
        20041 are deleted by InitMenus, so those calls find nothing."""
        if self.ob is None or self.ob.menubar is None:
            return
        import shellmenu as SM
        SM._enable(self.ob.menubar[SM.POP_VOICE]['sub'], mid, grayed)

    # -- PetzApp::Init step 21 ---------------------------------------------------------------
    def init_vocab_and_menu(self):
        """InitVocabAndMenu 0x0046E6F0: AppendMenu(shl+0x4C0 = the menu bar, MF_DISABLED, 0x4E85,
        "--------------------") (the audio meter, the bar's 7th item); SmOpen(applicationName
        "Petz 4", windowHandle +4, connectionId 999) (error: 0x4F "SmOpen" / "OpenEngine", -1);
        SmAddCallback for disconnect, micOn, micOff, audio level, defineVocab, enableVocab,
        recognizeNextWord, recognised word (the cb_* methods)."""
        if self.ob is not None and self.ob.menubar is not None:
            self.ob.menubar.append({'id': ID_METER, 'text': self.meter, 'flags': 2, 'sub': None})
        rc = self.engine.open(self, 'Petz 4', self.hwnd, 999)
        if self._check(rc, 'SmOpen', 'OpenEngine', -1):
            return -1
        return 0

    def enable(self, family=True):
        """VoiceRec_Enable 0x0046EB90(bool): SmConnect(userId / enrollId = family ? "family22" :
        "", task "recognize", 1).  0 -> 0.  rc 0x5A with family -> WarningMessageWithShutoff(0x4A,
        0x15B9, 0x15A4, &dlg+0x176) and Enable(0)'s result; else WarningMessageWithShutoff(0x4E,
        0x15B9, 0x15A4, &dlg+0x175), rc."""
        rc = self.engine.connect(self, 'family22' if family else '')
        if rc == 0:
            return 0
        if rc == RC_NO_FAMILY_MODEL and family:
            self._warn(ERR_NO_FAMILY_MODEL, 'f176')
            return self.enable(False)
        self._warn(ERR_NO_VIAVOICE, 'f175')
        return rc

    def _warn(self, err, flag):
        """WarnErr::WarningMessageWithShutoff (tools/oberon.py warning_with_shutoff).  Without a
        session or with warnings off (`warn`, see init_voice): an event only."""
        if self.ob is None:
            return
        if getattr(self.ob, 'voice_warn', False):
            self.ob.warning_with_shutoff(err, CAPTION, PROLOGUE, flag)
        else:
            self._event('voiceWarning', err, int(getattr(self.ob.dlg, flag, 1)))

    def define_vocab(self, which, words):
        """DefineVocab 0x0046EC80(which, words, n) (LoadVocabulary's only call, which 0): which != 0
        with +8 clear -> -0x63; mic on -> SmHaltRecognizer; the list copied to +0x10 (0) / +0x1C
        (1); SmDisableVocab(name) (rc 0x53 or 1: skip, 0: SmUndefineVocab, its result ignored);
        SmDefineVocab(name, n, the 12-byte word structs, &reply), SmGetVocWords (position -5) and
        VtGeneratePronunciations (PORT: the engine's own business), SmEnableVocab; which 0 -> +8 = 1;
        mic on -> SmRecognizeNextWord(0).  An error is reported as "DefineVocabulary" from the
        position it returns."""
        if which != 0 and not self.enabled:
            return -0x63
        e, where = self.engine, 'DefineVocabulary'
        if self.mic and self._check(e.halt(), 'SmHaltRecognizer', where, -1):
            return -1
        if which == 0:
            self.words = list(words)
        else:
            self.words1 = list(words)
        name = VOCAB_NAMES[which]
        rc = e.disable_vocab(name)
        if rc not in (0x53, 1):
            if self._check(rc, 'SmDisableVocab', where, -2):
                return -2
            e.undefine_vocab(name)
        if self._check(e.define_vocab(name, list(words), True), 'SmDefineVocab', where, -4):
            return -4
        if self._check(e.enable_vocab(name), 'SmEnableVocab', where, -6):
            return -6
        if which == 0:
            self.enabled = 1
        if self.mic and self._check(e.recognize_next_word(), 'SmRecognizeNextWord', where, -7):
            return -7
        return 0

    def load_vocabulary(self):
        """LoadVocabulary 0x00534930 (CustomDictionary) then DefineVocab(0, the flat list)."""
        toyz = self.ob.downloads.toyz if self.ob is not None else _downloaded_toyz()
        words = self.dict.load_vocabulary(toyz)
        return self.define_vocab(0, words)

    def rebuild_pet_names(self):
        """VoiceRec_RebuildPetNames 0x0046F2C0: only with +8; mic on -> SmHaltRecognizer;
        SmDisableVocab / SmUndefineVocab("PetNameVocab") as DefineVocab; n = min(s_AdoptedPetCount,
        [0x0059A3A8]); SmDefineVocab("PetNameVocab", n, the names at s_AdoptedPetLoadInfo + 2 +
        i * 0x430, 0): not waited for, cb_define_vocab enables it and starts the recogniser again.
        Errors: "DefinePetNameVocabulary" from the position returned."""
        if not self.enabled:
            return 0
        e, where = self.engine, 'DefinePetNameVocabulary'
        if self.mic and self._check(e.halt(), 'SmHaltRecognizer', where, -1):
            return -1
        rc = e.disable_vocab(PET_NAME_VOCAB)
        if rc not in (0x53, 1):
            if self._check(rc, 'SmDisableVocab', where, -2):
                return -2
            e.undefine_vocab(PET_NAME_VOCAB)
        names = self.adopted()[:MAX_PET_NAMES]
        if self._check(e.define_vocab(PET_NAME_VOCAB, names, False), 'SmDefineVocab', where, -4):
            return -4
        return 0

    # -- the menu commands -------------------------------------------------------------------
    def disable(self):
        """VoiceRec_Disable 0x0046F670: SmDisconnect (the disconnect callback clears +8)."""
        rc = self.engine.disconnect()
        return -1 if self._check(rc, 'SmDisconnect', 'DisconnectFromEngine', -1) else 0

    def mic_on(self):
        """VoiceRec_MicOn 0x0046F530: SmMicOn(0), SmSet(0xC, 1, 0) (its result ignored)."""
        if self._check(self.engine.mic_on(), 'SmMicOn', 'TurnMicOn', -1):
            return -1
        self.engine.set(0xC, 1)
        return 0

    def mic_off(self):
        """VoiceRec_MicOff 0x0046F5D0: SmMicOff(0), SmSet(0xC, 0, 0) (its result ignored)."""
        if self._check(self.engine.mic_off(), 'SmMicOff', 'TurnMicOff', -1):
            return -1
        self.engine.set(0xC, 0)
        return 0

    def cleanup(self):
        """VoiceRec_Cleanup 0x0046F700 (PetzApp::Cleanup): SmClose."""
        return -1 if self._check(self.engine.close(), 'SmClose', 'CloseEngine', -1) else 0

    # -- the callbacks (SmDispatch, from WM_COMMAND 999 0x0046F780 while +8) -----------------------
    # rc: SmGetRc of the reply; data_rc: the result of the SmGet* call that reads its data
    def cb_disconnect(self):
        """0x0046E890: +8 = 0 (the reply's rc is not looked at)."""
        self.enabled = 0

    def cb_mic_on(self, rc=0):
        """0x0046E8A0 -> 0x0046F7B0: SmGetRc, SmRecognizeNextWord(0), +9 = 1; an error of either
        returns before +9 is set."""
        if self._check(rc, 'SmMicOn', 'MicOnCB', -1):
            return -1
        if self._check(self.engine.recognize_next_word(), 'SmRecognizeNextWord', 'MicOnCB', -2):
            return -2
        self.mic = 1
        return 0

    def cb_mic_off(self, rc=0):
        """0x0046E8C0: SmGetRc, +9 = 0 (an error: +9 is kept)."""
        if self._check(rc, 'SmMicOff', 'MicOffCB', -1):
            return -1
        self.mic = 0
        return 0

    def cb_define_vocab(self, name, rc=0):
        """0x0046E980 -> 0x0046FBF0, the reply to a SmDefineVocab that was not waited for: SmGetRc,
        SmGetVocabName (-2) / SmGetVocWords (-3) / VtGeneratePronunciations (PORT: the engine's),
        SmEnableVocab(name, 0); mic on -> SmRecognizeNextWord(0)."""
        if self._check(rc, 'SmGetRc', 'DefineVocabCB', -1):
            return -1
        if self._check(self.engine.enable_vocab(name), 'SmEnableVocab', 'DefineVocabCB', -4):
            return -4
        if self.mic and self._check(self.engine.recognize_next_word(), 'SmRecognizeNextWord',
                                    'DefineVocabCB', -5):
            return -5
        return 0

    def cb_enable_vocab(self, rc=0):
        """0x0046E9A0, the reply to cb_define_vocab's SmEnableVocab: only its error is seen."""
        return -1 if self._check(rc, 'SmGetRc', 'EnableVocabCB', -1) else 0

    def cb_reco_next_word(self, rc=0):
        """0x0046EAE0, the reply to a SmRecognizeNextWord(0): only its error is seen."""
        return -1 if self._check(rc, 'SmGetRc', 'RecoNextWordCB', -1) else 0

    def cb_audio_level(self, level, rc=0, data_rc=0):
        """MicLevelCB 0x0046F9E0: SmGetRc; SmGetAudioLevel -> L (a short); the meter text = L '=' then
        (10 - L) times "--" (so 20 - L characters: the meter shrinks as it fills); ModifyMenu(the
        bar, 6, MF_BYPOSITION, 0x4E85, text) (MF_STRING: the item is enabled from then on);
        DrawMenuBar; +0 = L."""
        if self._check(rc, 'SmGetRc', 'MicLevelCB', -1):
            return -1
        if self._check(data_rc, 'SmGetAudioLevel', 'MicLevelCB', -2):
            return -2
        L = ((level + 0x8000) & 0xFFFF) - 0x8000
        text = '=' * max(L, 0) + '--' * max(10 - L, 0)
        self.meter = text
        if self.ob is not None and self.ob.menubar is not None and len(self.ob.menubar) > 6:
            it = self.ob.menubar[6]
            it['text'] = text
            it['flags'] = 0
        self.level = L
        return 0

    def cb_reco_word(self, spellings, rc=0, data_rc=0):
        """The recognised-word callback 0x004700E0 (THE port interface: docs/reverse-engineering/voice.md): SmGetRc;
        SmGetFirmWords -> the firm words (here their spellings, None for a word without one);
        for each (the last wins), with +4 set: strcmp with the +0x10 list -> +0xC = k; else with
        the adopted pets' names -> 1000 + i; else +0xA and the +0x1C list -> 10000 + k; else -2.
        Then SmRecognizeNextWord(0) (an error: reported, return -3) and the practice dialog's update
        0x0047F910.  A bad SmGetRc (-1) or SmGetFirmWords (-2) is reported, the recogniser started
        again (a failure of that is reported too, from -4 / -5) and nothing else happens."""
        nxt = self.engine.recognize_next_word
        for bad, api, pos, pos2 in ((rc, 'SmGetRc', -1, -4), (data_rc, 'SmGetFirmWords', -2, -5)):
            if self._check(bad, api, 'RecoWordCB', pos):
                self._check(nxt(), 'SmRecognizeNextWord', 'RecoWordCB', pos2)
                return pos
        for sp in spellings:
            if not self.hwnd:
                continue
            if sp is not None and sp in self.words:
                self.phrase = self.words.index(sp)
                continue
            names = self.adopted()
            if sp is not None and sp in names:
                self.phrase = PHRASE_NAME0 + names.index(sp)
                continue
            if self.fA and sp is not None and sp in self.words1:
                self.phrase = PHRASE_VOCAB1 + self.words1.index(sp)
                continue
            self.phrase = PHRASE_NOISE
        self._event('voicePhrase', self.phrase)
        if self._check(nxt(), 'SmRecognizeNextWord', 'RecoWordCB', -3):
            return -3
        self.practice_update()
        return 0

    # -- the practice dialog (WM_COMMAND 20067) ------------------------------------------------
    def practice_words(self):
        """0x00470590: the +0x10 list followed by the +0x1C list (no pet names)."""
        return list(self.words) + list(self.words1)

    def practice_new_word(self, rng):
        """VoicePracticeDlgProc WM_COMMAND 0x4F2: k = (rand() >> 2) % n [1 draw], again while it
        equals the last pick and n >= 2 [1 draw each]; SetDlgItemText(0x4F3, the word).  n == 0
        is an integer division by zero in the original (never: DoVoicePracticeDialog needs +8)."""
        p = self.practice
        n = len(p['list'])
        last = p['k']
        k = (rng.rand() >> 2) % n
        while k == last and n >= 2:
            k = (rng.rand() >> 2) % n
        p['k'] = k
        p['word'] = p['list'][k]

    def practice_update(self):
        """0x0047F910 (from the recognised-word callback): the dialog up -> phrase -2: "Try %d:
        Failed to recognize anything."; -1: nothing; else the phrase's text (0x00535A50) == the
        word shown: "Try %d: Recognized %s!  Now let's try another word." + WM_COMMAND 0x4F2
        (a new word, draws), else "Try %d: Recognized %s!"; the try counter (0x006422B4) += 1."""
        p = self.practice
        if p is None:
            return
        ph = self.phrase
        if ph == PHRASE_NOISE:
            p['text'] = 'Try %d: Failed to recognize anything.' % p['tries']
        elif ph != PHRASE_NONE:
            s = self.dict.phrase_text(ph, self.adopted())
            if s == p['word']:
                p['text'] = "Try %d: Recognized %s!  Now let's try another word." % (p['tries'], s)
                self.practice_new_word(self.ob.rng)
            else:
                p['text'] = 'Try %d: Recognized %s!' % (p['tries'], s)
        p['tries'] += 1

    def practice_dialog(self):
        """DoVoicePracticeDialog 0x0047FAE0 (a generator, inside a task): shl+0x4D8 set ->
        nothing; !+8 -> WarnErr_Message(0x4C); !+9 -> WarnErr_Message(0x4D); else +0x4D8 = 1,
        0x00641A64/65 = 0, dlg+0x34 += 1, DialogBoxParam(242, VoicePracticeDlgProc 0x0047F770),
        +0x4D8 -= 1.  WM_INITDIALOG: the word list (0x00470590), tries 0, then WM_COMMAND 0x4F2.
        The UI request {'kind': 'dialog', 'id': 242, 'word', 'text', 'tries'} is live (the
        callback updates it); the answer: 0x4F2 (a new word), else the dialog ends (IDOK 1 /
        IDCANCEL 2 / WM_CLOSE: CleanEndDialog)."""
        ob = self.ob
        if ob.shl.f4D8:
            return
        if not self.enabled:
            yield from ob.warn_err_message_box(ERR_NOT_ENABLED, CAPTION, PROLOGUE)
            return
        if not self.mic:
            yield from ob.warn_err_message_box(ERR_MIC_OFF, CAPTION, PROLOGUE)
            return
        ob.shl.f4D8 = 1
        ob.dlg.f34 += 1
        self.practice = p = {'kind': 'dialog', 'id': PRACTICE_DIALOG, 'list': self.practice_words(),
                             'k': getattr(self, '_practice_k', 0), 'word': '', 'text': '', 'tries': 0}
        self.practice_new_word(ob.rng)
        try:
            while True:
                v = yield p
                if v != IDC_NEW_WORD:
                    break
                self.practice_new_word(ob.rng)
        finally:
            self._practice_k = p['k']           # 0x006422B8 survives the dialog
            self.practice = None
            ob.shl.f4D8 -= 1


def _downloaded_toyz():
    import shell as SH
    global _DL
    if _DL is None:
        _DL = SH.Downloads(2).toyz
    return _DL


_DL = None


# ------------------------------------------------------------------------------------------------
# the session's side

def init_voice(ob, warn=False, engine=None):
    """PetzApp::Init step 21 (0x004722A7..0x0047233D): g_VoiceRec = new VoiceRec(shl+0x4C8);
    InitVocabAndMenu; Enable(1) == 0 -> LoadVocabulary (!= 0 -> Disable), then EnableMenuItem
    20040 grayed, 20041 / 20042 enabled, 20043 grayed and, with adopted pets, RebuildPetNames.
    warn: show the start-up warnings 0x4E / 0x4A as the original (dialogs; faithful/index.html), else
    they are events (the fixtures).  engine: None = no ViaVoice (NoEngine)."""
    ob.voice_warn = warn
    vr = ob.voice = VoiceRec(ob, engine)
    vr.init_vocab_and_menu()
    if vr.enable(True) != 0:
        return vr
    _after_enable(vr, True)
    return vr


def _after_enable(vr, init):
    if init and vr.load_vocabulary() != 0:
        vr.disable()
        return
    vr._menu(ID_ENABLE, True)
    vr._menu(ID_DISABLE, False)
    vr._menu(ID_MIC_ON, False)
    vr._menu(ID_MIC_OFF, True)
    if vr.adopted():
        vr.rebuild_pet_names()


def plug_engine(ob, engine):
    """PORT: the stand-in engine plugged in after start-up (faithful/index.html's opt-in, the fixtures'
    `phrases`): Init step 21 again from Enable(1) with it (no rand(), no pet state: only VoiceRec
    and the menu change)."""
    vr = ob.voice
    vr.engine = engine
    engine.open(vr, 'Petz 4', vr.hwnd, 999)
    if vr.enable(True) == 0:
        _after_enable(vr, True)
    return vr


def do_command(ob, menu_id):
    """PetzApp_DoWMCommand's Voice Rec cases (a generator -> True when taken):
    20040 Enable(1) == 0 -> 20040 grayed, 20041 / 20042 enabled, 20043 grayed, RebuildPetNames with
    adopted pets (no LoadVocabulary); 20041 Disable == 0 -> 20040 enabled, 20041..20043 grayed;
    20042 MicOn == 0 -> 20042 grayed, 20043 enabled; 20043 MicOff == 0 -> the reverse;
    20063 / 20065 / 20066 PetzApp_RunViaVoiceTool 0x00474A30(0x4E5F / 0x4E61 / 0x4E62) (the
    ViaVoice setup / options programs: PORT, an event); 20067 DoVoicePracticeDialog."""
    vr = getattr(ob, 'voice', None)
    if vr is None or menu_id not in (ID_ENABLE, ID_DISABLE, ID_MIC_ON, ID_MIC_OFF, ID_SETUP,
                                     ID_OPTIONS, ID_TOOL3, ID_PRACTICE):
        return False
    if menu_id == ID_ENABLE:
        if vr.enable(True) == 0:
            _after_enable(vr, False)
    elif menu_id == ID_DISABLE:
        if vr.disable() == 0:
            vr._menu(ID_ENABLE, False)
            vr._menu(ID_DISABLE, True)
            vr._menu(ID_MIC_ON, True)
            vr._menu(ID_MIC_OFF, True)
    elif menu_id == ID_MIC_ON:
        if vr.mic_on() == 0:
            vr._menu(ID_MIC_ON, True)
            vr._menu(ID_MIC_OFF, False)
    elif menu_id == ID_MIC_OFF:
        if vr.mic_off() == 0:
            vr._menu(ID_MIC_ON, False)
            vr._menu(ID_MIC_OFF, True)
    elif menu_id == ID_PRACTICE:
        yield from vr.practice_dialog()
    else:
        ob.event(None, 'unported', 'RunViaVoiceTool', {ID_SETUP: 0x4E5F, ID_OPTIONS: 0x4E61,
                                                       ID_TOOL3: 0x4E62}[menu_id])
    return True


def sync_names(ob):
    """PORT: the 'voiceRebuildPetNames' events (tools/adoption.py, tools/petmodule.py, where the
    original calls VoiceRec_RebuildPetNames with SetNumAdoptedPetz) -> RebuildPetNames at the next
    frame or input (it changes only the engine's PetNameVocab)."""
    vr = getattr(ob, 'voice', None)
    if vr is None:
        return
    n = len(ob.events)
    if any(e[2] == 'voiceRebuildPetNames' for e in ob.events[vr.ev_seen:n]):
        vr.rebuild_pet_names()
    vr.ev_seen = n


def expire_focus(ob):
    """0x00532320 on g_VoiceFocusPet (this 0x006434B0), PetModule::DoDrawFrame 0x0056F412 (after the cursor's position,
    before RunTransitions, so also on a switch frame): a focus set and frame (shl+0x360) - its frame > 140 -> no focus,
    +0x14 = 0: 10 s after its name (or the last word it took) a pet no longer keeps the other pets from listening."""
    vr = getattr(ob, 'voice', None)
    if vr is not None and vr.focus is not None and ob.shl.f360 - vr.focus_frame > 0x8C:
        vr.focus = None
        vr.focus_frame = 0


def frame_events(ob):
    """PetModule::DoDrawFrame 0x0056F44D (after CheckForPetToComeOut and XCursor::Update, before
    Oberon::Run): +0xC != -1 -> PushEventToAllPetz(0x35, Empty, Empty, 0); else the audio level
    (+0) >= 3 and frame (shl+0x360) > g_LastVoiceIdleFrame + 0x1C -> PushEventToAllPetz(0x34, ...)
    and g_LastVoiceIdleFrame = frame."""
    vr = getattr(ob, 'voice', None)
    if vr is None:
        return
    sync_names(ob)
    import petsensors as PS
    if vr.phrase != PHRASE_NONE:
        PS.push_event_to_all_petz(ob.run, 0x35, PS.EMPTY, PS.EMPTY, None)
    elif vr.level >= 3 and ob.shl.f360 > vr.last_idle_frame + 0x1C:
        PS.push_event_to_all_petz(ob.run, 0x34, PS.EMPTY, PS.EMPTY, None)
        vr.last_idle_frame = ob.shl.f360


def frame_end(ob):
    """DoDrawFrame 0x0056F4B9 (after Oberon::Run; not on a switch frame): +0xC = -1."""
    vr = getattr(ob, 'voice', None)
    if vr is not None:
        vr.phrase = PHRASE_NONE


def apply_input(ob, items):
    """The fixtures' / the page's input for one frame, before it: each item an utterance (str:
    StandInEngine.hear) or an audio level (int: StandInEngine.audio_level)."""
    vr = getattr(ob, 'voice', None)
    if vr is None or not isinstance(vr.engine, StandInEngine):
        return
    sync_names(ob)
    for it in items:
        if isinstance(it, str):
            vr.engine.hear(it)
        else:
            vr.engine.audio_level(int(it))


def start_session_voice(ob):
    """The fixtures' `phrases` set-up: the stand-in engine plugged in and Mic On (WM_COMMAND
    20042) run directly (no rand(), no pet state)."""
    plug_engine(ob, StandInEngine())
    g = do_command(ob, ID_MIC_ON)
    try:
        next(g)
    except StopIteration:
        pass


def voice_of(run):
    """The VoiceRec a pet reads: its session's, else one kept on the bare SceneRun (the dictionary
    loaded, no engine)."""
    ses = getattr(run, 'session', None)
    if ses is not None and getattr(ses, 'voice', None) is not None:
        return ses.voice
    vr = getattr(run, 'voice', None)
    if vr is None:
        vr = run.voice = VoiceRec(None)
        vr.dict.load_vocabulary(_downloaded_toyz())
        vr.words = list(vr.dict.words)
        vr.enabled = 1
    return vr


# ------------------------------------------------------------------------------------------------
# session fixtures (tools/gen_sceneanim_fixtures.py, tests/sceneanim_cases.mjs): `phrases` {frame:
# [utterance or audio level, ...]} heard by the stand-in engine before that frame (Mic On at start)
FIXTURES = [
    # a cat out in the Family Room hears its name (the focus; no goal, the empty goal's +0x139 is 0),
    # "good" during an interruptible goal (ReactToYesNo yes: Metascript 0x193, Emotional), "sit"
    # (ReactToSound 0x1B), "no" (DeleteAllGoalsBeyondIndex)
    {'name': 'voice: a cat hears its name, good, sit, no', 'seed': 1, 'frames': 170,
     'registry': {'First Time Run': 0, 'Pets in Playpen': [3000, 0]},
     'adopted': [{'id': 3000, 'species': 0, 'lnz': 'Catz/Calico/LNZ/CA.lnz', 'name': 'Callie'}],
     'phrases': {'20': ['Callie'], '30': ['good'], '100': ['sit'], '140': ['no']}},
    # a dog: "come here" (ReactToSound with the cursor), "roll over", the mic level up (event 0x34,
    # concept -2) and down, a toy word, an unknown word (noise)
    {'name': 'voice: a dog hears come, roll over, a noise, ball, xyzzy',
     'expect': {'states': (0x17,), 'goals': (0x4C,), 'events': {'pushEvent:52': 2, 'voiceConcept': 4}},
     'seed': 2, 'reseed': 15, 'frames': 420,
     'registry': {'First Time Run': 0, 'Pets in Playpen': [3000, 0]},
     'adopted': [{'id': 3000, 'species': 1, 'lnz': 'Dogz/Bulldog/LNZ/BD.lnz', 'name': 'Rex', 'age': 100, 'played': 1}],
     'phrases': {'20': ['come'], '75': ['roll over'], '105': [6], '150': [0], '160': ['ball'],
                 '185': ['xyzzy']}},
    # two cats, one called by name: "sit" is for it alone, 141 frames after that for both (expire_focus 0x00532320)
    {'name': 'voice: a cat called by name keeps the other from listening for 140 frames', 'seed': 1, 'frames': 330,
     'registry': {'First Time Run': 0, 'Pets in Playpen': [3000, 3001]},
     'adopted': [{'id': 3000, 'species': 0, 'lnz': 'Catz/Calico/LNZ/CA.lnz', 'name': 'Callie'},
                 {'id': 3001, 'species': 0, 'lnz': 'Catz/Calico/LNZ/CA.lnz', 'name': 'Tom'}],
     'phrases': {'90': ['Callie'], '120': ['sit'], '300': ['sit']}},
]


# An engine that returns errors (tests/shellgaps.test.mjs has the same table): (the calls that fail {name:
# rc}, the mic on at the start, the VoiceRec call, its result, the reports (rc, api, routine,
# position), (+8, +9) after it)
ERROR_CASES = [
    ({'halt': 5}, 1, ('define_vocab', 0, ['a']), -1, [(5, 'SmHaltRecognizer', 'DefineVocabulary', -1)], (1, 1)),
    ({'disable_vocab': 5}, 0, ('define_vocab', 0, ['a']), -2, [(5, 'SmDisableVocab', 'DefineVocabulary', -2)], (1, 0)),
    ({'disable_vocab': 1}, 0, ('define_vocab', 0, ['a']), 0, [], (1, 0)),
    ({'undefine_vocab': 5}, 0, ('define_vocab', 0, ['a']), 0, [], (1, 0)),
    ({'define_vocab': 5}, 0, ('define_vocab', 0, ['a']), -4, [(5, 'SmDefineVocab', 'DefineVocabulary', -4)], (1, 0)),
    ({'enable_vocab': 5}, 0, ('define_vocab', 0, ['a']), -6, [(5, 'SmEnableVocab', 'DefineVocabulary', -6)], (1, 0)),
    ({'recognize_next_word': 5}, 1, ('define_vocab', 0, ['a']), -7,
     [(5, 'SmRecognizeNextWord', 'DefineVocabulary', -7)], (1, 1)),
    ({'halt': 5}, 1, ('rebuild_pet_names',), -1, [(5, 'SmHaltRecognizer', 'DefinePetNameVocabulary', -1)], (1, 1)),
    ({'disable_vocab': 5}, 0, ('rebuild_pet_names',), -2, [(5, 'SmDisableVocab', 'DefinePetNameVocabulary', -2)], (1, 0)),
    ({'define_vocab': 5}, 0, ('rebuild_pet_names',), -4, [(5, 'SmDefineVocab', 'DefinePetNameVocabulary', -4)], (1, 0)),
    ({'enable_vocab': 5}, 0, ('rebuild_pet_names',), 0, [(5, 'SmEnableVocab', 'DefineVocabCB', -4)], (1, 0)),
    ({'recognize_next_word': 5}, 1, ('rebuild_pet_names',), 0, [(5, 'SmRecognizeNextWord', 'DefineVocabCB', -5)], (1, 1)),
    ({'mic_on': 5}, 0, ('mic_on',), -1, [(5, 'SmMicOn', 'TurnMicOn', -1)], (1, 0)),
    ({'set': 5}, 0, ('mic_on',), 0, [], (1, 1)),
    ({'recognize_next_word': 5}, 0, ('mic_on',), 0, [(5, 'SmRecognizeNextWord', 'MicOnCB', -2)], (1, 0)),
    ({'mic_off': 5}, 1, ('mic_off',), -1, [(5, 'SmMicOff', 'TurnMicOff', -1)], (1, 1)),
    ({'set': 5}, 1, ('mic_off',), 0, [], (1, 0)),
    ({'disconnect': 5}, 0, ('disable',), -1, [(5, 'SmDisconnect', 'DisconnectFromEngine', -1)], (1, 0)),
    ({'close': 5}, 0, ('cleanup',), -1, [(5, 'SmClose', 'CloseEngine', -1)], (1, 0)),
    ({}, 0, ('cb_mic_on', 5), -1, [(5, 'SmMicOn', 'MicOnCB', -1)], (1, 0)),
    ({}, 1, ('cb_mic_off', 5), -1, [(5, 'SmMicOff', 'MicOffCB', -1)], (1, 1)),
    ({}, 1, ('cb_define_vocab', 'PetNameVocab', 5), -1, [(5, 'SmGetRc', 'DefineVocabCB', -1)], (1, 1)),
    ({}, 1, ('cb_enable_vocab', 5), -1, [(5, 'SmGetRc', 'EnableVocabCB', -1)], (1, 1)),
    ({}, 1, ('cb_reco_next_word', 5), -1, [(5, 'SmGetRc', 'RecoNextWordCB', -1)], (1, 1)),
    ({}, 1, ('cb_audio_level', 4, 5), -1, [(5, 'SmGetRc', 'MicLevelCB', -1)], (1, 1)),
    ({}, 1, ('cb_audio_level', 4, 0, 5), -2, [(5, 'SmGetAudioLevel', 'MicLevelCB', -2)], (1, 1)),
    ({}, 1, ('cb_reco_word', [], 5), -1, [(5, 'SmGetRc', 'RecoWordCB', -1)], (1, 1)),
    ({}, 1, ('cb_reco_word', [], 0, 5), -2, [(5, 'SmGetFirmWords', 'RecoWordCB', -2)], (1, 1)),
    ({'recognize_next_word': 6}, 1, ('cb_reco_word', [], 5), -1,
     [(5, 'SmGetRc', 'RecoWordCB', -1), (6, 'SmRecognizeNextWord', 'RecoWordCB', -4)], (1, 1)),
    ({'recognize_next_word': 6}, 1, ('cb_reco_word', [], 0, 5), -2,
     [(5, 'SmGetFirmWords', 'RecoWordCB', -2), (6, 'SmRecognizeNextWord', 'RecoWordCB', -5)], (1, 1)),
    ({'recognize_next_word': 6}, 1, ('cb_reco_word', ['sit']), -3,
     [(6, 'SmRecognizeNextWord', 'RecoWordCB', -3)], (1, 1)),
]


def selftest_errors():
    ok = True
    for fail, mic, call, want, reports, state in ERROR_CASES:
        eng = StandInEngine()
        vr = VoiceRec(None, eng)
        eng.open(vr, 'Petz 4', 1, 999)
        vr.enable(True)
        vr.define_vocab(0, ['sit', 'no'])
        vr.adopted_names = ['Tabby']
        vr.rebuild_pet_names()
        if mic:
            vr.mic_on()
        got = []
        vr._check = lambda rc, *a: bool(rc) and (got.append((rc,) + a) or True)
        tries = []
        vr.practice_update = lambda: tries.append(1)
        for name, rc in fail.items():
            setattr(eng, name, lambda *a, rc=rc: rc)
        r = getattr(vr, call[0])(*call[1:])
        if (r, got, (vr.enabled, vr.mic)) != (want, reports, state) or tries:
            print('  !! errors %r %r: %r %r %r' % (fail, call, r, got, (vr.enabled, vr.mic)))
            ok = False
    vr = VoiceRec(None, StandInEngine())
    ok = ok and vr.define_vocab(1, ['a']) == -0x63 and vr.words1 == []     # the second list first
    vr.engine.open(vr, 'Petz 4', 1, 999)
    ok = ok and vr.define_vocab(0, ['a']) == 0 and vr.define_vocab(0, ['b']) == 0 and vr.words == ['b']
    print('  %d error cases' % len(ERROR_CASES))
    return ok


def selftest():
    ok = True
    d = CustomDictionary()
    words = d.load_vocabulary(_downloaded_toyz())
    print('%d words, %d concepts: %s' % (len(words), len(d.concepts),
                                         ' '.join(CONCEPT_NAMES[c] for c, _g in d.concepts)))
    flat = [w.index for _c, gs in d.concepts for g in gs for w in g]
    if flat != list(range(len(flat))):
        print('  !! parse order != flat order')
        ok = False
    for w, c in (('sit', C_SIT), ('roll over', C_ROLLOVER), ('good', C_POSITIVE), ('no', C_NEGATIVE),
                 ('milk', C_MILK_BOTTLE), ('doll', C_CHEW_MAN), ('mommy', C_USER_NAME),
                 ('fetch the', C_FETCH_PREFIX), ('heel', C_COME_HERE)):
        got = d.concept_for_phrase(words.index(w), 'Tabby', ['Tabby'])
        print('  %-10r phrase %3d -> %s' % (w, words.index(w), CONCEPT_NAMES[got]))
        ok = ok and got == c
    ok = ok and d.concept_for_phrase(1000, 'Tabby', ['Tabby']) == C_MY_NAME
    ok = ok and d.concept_for_phrase(1000, 'Rex', ['Tabby']) == C_OTHER_NAME
    ok = ok and d.concept_for_phrase(-2, 'Rex', []) == C_GENERAL_SOUND
    ok = ok and d.concept_for_phrase(10000, 'Rex', []) == -1
    vr = VoiceRec(None, StandInEngine())
    vr.adopted_names = ['Tabby']
    vr.engine.open(vr, 'Petz 4', 1, 999)
    ok = ok and vr.enable(True) == 0 and vr.load_vocabulary() == 0 and vr.enabled == 1
    vr.rebuild_pet_names()
    ok = ok and vr.mic_on() == 0 and vr.mic == 1
    for u, want in (('Sit', words.index('sit')), ('tabby', 1000), ('xyzzy', -2)):
        vr.phrase = -1
        vr.engine.hear(u)
        print('  hear %-8r -> phrase %d' % (u, vr.phrase))
        ok = ok and vr.phrase == want
    vr.cb_audio_level(4)
    ok = ok and vr.meter == '====' + '--' * 6 and vr.level == 4
    ok = selftest_errors() and ok
    print('OK' if ok else 'FAIL')
    return 0 if ok else 1


if __name__ == '__main__':
    sys.exit(selftest())
