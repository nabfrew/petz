// Voice commands, the game's side: function for
// function. VoiceRec (g_VoiceRec 0x006419B0), the voice dictionary (CustomDictionary g_Voice
// 0x00643568), the Voice Rec menu, the start-up warnings, the practice dialog and the DoDrawFrame
// events. The IBM ViaVoice engine is not ported: every Sm* call goes to an engine object (the SMAPI
// boundary); NoEngine is the original without ViaVoice, StandInEngine the port's recogniser
// (typed / clicked phrases, the fixtures' `phrases`). The one interface: VoiceRec.cbRecoWord(spellings),
// the recognised-word callback 0x004700E0.
//
// The vocabulary files are fetched once at start-up (initVoice) and parsed when LoadVocabulary runs.
// rand(): only the practice dialog's word pick draws.

import { pushEventToAllPetz } from './petsensors.js';
import { EMPTY_SPRITE } from './goalmanager.js';

// shellmenu.js's POP_VOICE and findItem, copied: importing shellmenu.js here would make a module cycle
// (shellmenu.js -> voice.js) that breaks the modules imported first (petbrain.js, voice.js)
const POP_VOICE = 5;
function findItem(items, id) {
  for (const it of items) {
    if (it.id === id) return it;
    if (it.sub) { const r = findItem(it.sub, id); if (r) return r; }
  }
  return null;
}

export const CONCEPT_NAMES = ['generalSound', 'myName', 'otherName', 'positiveFeedback', 'negativeFeedback',
  'getAttention', 'beQuiet', 'comeHere', 'fetchPrefix', 'sit', 'rollover', 'playDead', 'hold', 'speak', 'up',
  'down', 'hide', 'beg', 'userName', 'ball', 'stick', 'milkBottle', 'tossToy', 'foodBowl', 'brush', 'chewMan',
  'clothes', 'shell'];
for (let i = 1; i < 50; i++) CONCEPT_NAMES.push(`future${String(i).padStart(2, '0')}`);
// WordConceptIndex2String 0x005351D0 (jump table 0x00535454, 0..0x4C)
export const CONCEPT_TAGS = CONCEPT_NAMES.map((n) => `eWordConceptIndex_${n}`);
export const [C_GENERAL_SOUND, C_MY_NAME, C_OTHER_NAME, C_POSITIVE, C_NEGATIVE, C_GET_ATTENTION, C_BE_QUIET,
  C_COME_HERE, C_FETCH_PREFIX, C_SIT, C_ROLLOVER, C_PLAY_DEAD, C_HOLD, C_SPEAK, C_UP, C_DOWN, C_HIDE,
  C_BEG, C_USER_NAME, C_BALL, C_STICK, C_MILK_BOTTLE, C_TOSS_TOY, C_FOOD_BOWL, C_BRUSH, C_CHEW_MAN,
  C_CLOTHES, C_SHELL] = [...Array(0x1C).keys()];

export const PHRASE_NONE = -1, PHRASE_NOISE = -2, PHRASE_NAME0 = 1000, PHRASE_VOCAB1 = 10000;
export const VOCAB_NAMES = ['BaseVocab', 'ExtraVocab'];   // 0x0059A3AC + which * 12
export const PET_NAME_VOCAB = 'PetNameVocab';
export const MAX_PET_NAMES = 0x7D0;                       // [0x0059A3A8]
export const ID_ENABLE = 20040, ID_DISABLE = 20041, ID_MIC_ON = 20042, ID_MIC_OFF = 20043;
export const ID_SETUP = 20063, ID_OPTIONS = 20065, ID_TOOL3 = 20066, ID_PRACTICE = 20067;
export const ID_METER = 0x4E85;
export const METER0 = '-'.repeat(20);
export const ERR_NO_FAMILY_MODEL = 0x4A, ERR_NOT_ENABLED = 0x4C, ERR_MIC_OFF = 0x4D, ERR_NO_VIAVOICE = 0x4E, ERR_SMAPI = 0x4F;
export const CAPTION = 0x15B9, PROLOGUE = 0x15A4;
export const RC_NO_FAMILY_MODEL = 0x5A;
export const RC_NOT_INSTALLED = 0x1700;   // PORT: SmConnect without ViaVoice (the original's rc is not shown)
export const PRACTICE_DIALOG = 242, IDC_NEW_WORD = 0x4F2;

// -- the dictionary -----------------------------------------------------------------------------

// The tokenizer 0x00534D00 over the "rt"-loaded text (every CR dropped)
export function* tokens(text) {
  const s = text.replace(/\r/g, '') + '\0';
  let i = 0, comment = false;
  for (;;) {
    const c = s[i];
    if (c === '\0') return;
    if (c === '\t' || c === ' ' || c === ',' || c === '\n') { if (c === '\n') comment = false; i++; continue; }
    if (c === ';') { comment = true; i++; continue; }
    if (comment) { i++; continue; }
    const quoted = c === '"';
    let j = i;
    for (;;) {
      j++;
      const d = s[j];
      if (d === '\0' || d === '\t' || d === '\n') break;
      if ((d === ' ' || d === ',') && !quoted) break;
      if (d === '"' && quoted) break;
    }
    if (quoted) { yield s.slice(i + 1, j); i = s[j] === '"' ? j + 1 : j; } else { yield s.slice(i, j); i = j; }
  }
}

// VoiceRecWordToken (vtable 0x0059A7AC): +4 the phrase index, +8 the text
export class VoiceRecWordToken { constructor(index, text) { this.index = index; this.text = text; } }

// CustomDictionary (g_Voice 0x00643568)
export class CustomDictionary {
  constructor() { this.concepts = []; this.counter = 0; this.words = []; }

  // The parser 0x00534E40
  parse(text) {
    const it = tokens(text);
    for (let r = it.next(); !r.done; r = it.next()) {
      const c = CONCEPT_TAGS.indexOf(r.value);
      if (c < 0) return;
      const group = [];
      for (let w = it.next(); !w.done && w.value !== ''; w = it.next()) group.push(new VoiceRecWordToken(this.counter++, w.value));
      const have = this.concepts.find(([cc]) => cc === c);
      if (have) have[1].push(group); else this.concepts.push([c, [group]]);
    }
  }

  // LoadVocabulary 0x00534930 (texts: the global file's, then the toys' with LoadInfo flags & 0x80)
  loadVocabulary(texts) {
    this.concepts = [];
    this.counter = 0;
    for (const t of texts) this.parse(t);
    this.words = [];
    for (const [, groups] of this.concepts) for (const g of groups) for (const w of g) this.words.push(w.text);
    return [...this.words];
  }

  // GetConcept 0x005355F0
  getConcept(concept) { return this.concepts.some(([c]) => c === concept); }

  // GetConceptForPhrase 0x00535780 (PORT: a name index past the list is otherName) [ORIG-BUG OB-49]
  conceptForPhrase(phrase, petName, adopted) {
    if (phrase === PHRASE_NOISE) return C_GENERAL_SOUND;
    if (phrase >= 1000 && phrase < 10000) {
      const k = phrase - 1000;
      return k < adopted.length && adopted[k] === petName ? C_MY_NAME : C_OTHER_NAME;
    }
    for (const [c, groups] of this.concepts) for (const g of groups) for (const w of g) if (w.index === phrase) return c;
    return -1;
  }

  // 0x00535A50: the phrase's word
  phraseText(phrase, adopted) {
    if (phrase >= 1000 && phrase < 10000) { const k = phrase - 1000; return k < adopted.length ? adopted[k] : ''; }
    for (const [, groups] of this.concepts) for (const g of groups) for (const w of g) if (w.index === phrase) return w.text;
    return '';
  }
}

// -- the SMAPI boundary ---------------------------------------------------------------------------

// No ViaVoice installed: SmOpen succeeds, SmConnect fails (-> 0x4E), the rest fails
export class NoEngine {
  constructor() { this.connected = false; this.mic = false; }
  open() { return 0; }
  connect() { return RC_NOT_INSTALLED; }
  disconnect() { return RC_NOT_INSTALLED; }
  defineVocab() { return RC_NOT_INSTALLED; }
  disableVocab() { return RC_NOT_INSTALLED; }
  undefineVocab() { return RC_NOT_INSTALLED; }
  enableVocab() { return RC_NOT_INSTALLED; }
  halt() { return RC_NOT_INSTALLED; }
  recognizeNextWord() { return RC_NOT_INSTALLED; }
  micOn() { return RC_NOT_INSTALLED; }
  micOff() { return RC_NOT_INSTALLED; }
  set() { return RC_NOT_INSTALLED; }
  close() { return RC_NOT_INSTALLED; }
}

// The port's engine stand-in (PORT): hears an utterance exactly when an enabled vocabulary holds its
// spelling; callbacks run at once (SmDispatch runs them between frames)
export class StandInEngine {
  constructor() {
    this.vr = null; this.connected = false; this.mic = false; this.listening = false;
    this.vocabs = new Map(); this.enabled = new Set(); this.notifyLevel = false; this.level = 0; this.log = [];
  }
  rc(name, rc = 0, ...a) { this.log.push([name, ...a]); return rc; }
  open(vr, app, hwnd, connId) { this.vr = vr; return this.rc('SmOpen', 0, app, connId); }
  connect(vr, user) { this.connected = true; return this.rc('SmConnect', 0, user); }
  disconnect() {
    this.connected = false; this.mic = false; this.listening = false;
    this.vocabs.clear(); this.enabled.clear();
    this.vr.cbDisconnect();
    return this.rc('SmDisconnect');
  }
  defineVocab(name, words, wait) {
    this.vocabs.set(name, [...words]);
    const rc = this.rc('SmDefineVocab', 0, name, words.length);
    if (!wait) this.vr.cbDefineVocab(name);              // (enables it)
    return rc;
  }
  disableVocab(name) {
    if (!this.vocabs.has(name)) return this.rc('SmDisableVocab', 0x53, name);
    this.enabled.delete(name);
    return this.rc('SmDisableVocab', 0, name);
  }
  undefineVocab(name) { this.vocabs.delete(name); return this.rc('SmUndefineVocab', 0, name); }
  enableVocab(name) { this.enabled.add(name); return this.rc('SmEnableVocab', 0, name); }
  halt() { this.listening = false; return this.rc('SmHaltRecognizer'); }
  recognizeNextWord() { this.listening = this.mic; return this.rc('SmRecognizeNextWord'); }
  micOn() {
    if (!this.connected) return this.rc('SmMicOn', 1);   // SM_RC_NOT_VALID_REQUEST (PORT)
    this.mic = true;
    this.vr.cbMicOn();
    return this.rc('SmMicOn');
  }
  micOff() { this.mic = false; this.listening = false; this.vr.cbMicOff(); return this.rc('SmMicOff'); }
  set(item, value) { if (item === 0xC) this.notifyLevel = !!value; return this.rc('SmSet', 0, item, value); }
  close() { return this.rc('SmClose'); }

  // the microphone's level 0..10 -> MicLevelCB while notifications are on
  audioLevel(level) {
    this.level = level;
    if (this.mic && this.notifyLevel) this.vr.cbAudioLevel(level);
  }
  // one utterance -> one firm word (its spelling, or null) -> the recognised-word callback
  hear(utterance) {
    if (!(this.connected && this.mic && this.listening)) return null;
    this.listening = false;
    const u = utterance.split(/\s+/).filter((x) => x).join(' ').toLowerCase();
    let hit = null;
    for (const name of ['BaseVocab', PET_NAME_VOCAB]) {
      if (this.enabled.has(name)) for (const w of this.vocabs.get(name) ?? []) if (w.toLowerCase() === u) { hit = w; break; }
      if (hit !== null) break;
    }
    const words = [hit];
    this.vr.cbRecoWord(words);
    return words;
  }
}

// -- VoiceRec -------------------------------------------------------------------------------------

// VoiceRec (0x28 bytes, ctor 0x0046E4C0): +0 level, +4 window, +8 enabled, +9 mic, +0xA, +0xC phrase,
// +0x10 the base word list, +0x1C the second
export class VoiceRec {
  constructor(ob = null, engine = null, hwnd = 1) {
    this.ob = ob;
    this.level = 0; this.hwnd = hwnd; this.enabled = 0; this.mic = 0; this.fA = 1;
    this.phrase = PHRASE_NONE; this.words = []; this.words1 = [];
    this.engine = engine ?? new NoEngine();
    this.dict = new CustomDictionary();
    this.texts = [];              // the vocabulary files' texts (fetched by initVoice)
    this.meter = METER0;
    this.lastIdleFrame = 0;       // g_LastVoiceIdleFrame 0x006441A0
    this.focus = null;            // the voice focus (0x006434C0)
    this.focusFrame = 0;          // 0x006434C4: let go more than 140 frames later (expireFocus)
    this.practice = null;
    this.practiceK = 0;           // 0x006422B8
    this.adoptedNames = [];
    this.evSeen = ob ? ob.events.length : 0;   // syncNames' place in ob.events
  }

  adopted() { return this.ob ? this.ob.adopted.map((e) => e.name ?? '') : this.adoptedNames; }
  event(...a) { if (this.ob) this.ob.event(null, ...a); }

  // the routines' error tail: WarnErr_MessageStr2(0x4F, STRING 0x16C4 + rc, "%s from Petz routine %s from position %d")
  check(rc, api, routine, pos) {
    if (!rc) return false;
    if (this.ob) {
      const rcname = this.ob.petzString(0x16C4 + rc) || String(rc);
      let k = 0;
      const args = [api, routine, pos];
      const where = this.ob.petzString(0x15BA).replace(/%[sd]/g, () => String(args[k++]));
      this.ob.warnErrMessage(ERR_SMAPI, CAPTION, PROLOGUE, [rcname, where]);
    }
    return true;
  }

  menu(id, grayed) {
    if (!this.ob || !this.ob.menubar) return;
    const it = findItem(this.ob.menubar[POP_VOICE].sub, id);
    if (it) it.flags = (it.flags & ~3) | (grayed ? 1 : 0);
  }

  // InitVocabAndMenu 0x0046E6F0
  initVocabAndMenu() {
    if (this.ob && this.ob.menubar) this.ob.menubar.push({ id: ID_METER, text: this.meter, flags: 2, sub: null });
    const rc = this.engine.open(this, 'Petz 4', this.hwnd, 999);
    return this.check(rc, 'SmOpen', 'OpenEngine', -1) ? -1 : 0;
  }

  // VoiceRec_Enable 0x0046EB90
  enable(family = true) {
    const rc = this.engine.connect(this, family ? 'family22' : '');
    if (rc === 0) return 0;
    if (rc === RC_NO_FAMILY_MODEL && family) { this.warn(ERR_NO_FAMILY_MODEL, 'f176'); return this.enable(false); }
    this.warn(ERR_NO_VIAVOICE, 'f175');
    return rc;
  }

  warn(err, flag) {
    if (!this.ob) return;
    if (this.ob.voiceWarn) this.ob.warningWithShutoff(err, CAPTION, PROLOGUE, flag);
    else this.event('voiceWarning', err, (this.ob.dlg[flag] ?? 1) | 0);
  }

  // DefineVocab 0x0046EC80 (SmGetVocWords, position -5, and VtGeneratePronunciations: the engine's own business)
  defineVocab(which, words) {
    if (which !== 0 && !this.enabled) return -0x63;
    const e = this.engine, where = 'DefineVocabulary';
    if (this.mic && this.check(e.halt(), 'SmHaltRecognizer', where, -1)) return -1;
    if (which === 0) this.words = [...words]; else this.words1 = [...words];
    const name = VOCAB_NAMES[which];
    const rc = e.disableVocab(name);
    if (rc !== 0x53 && rc !== 1) {
      if (this.check(rc, 'SmDisableVocab', where, -2)) return -2;
      e.undefineVocab(name);                                              // (its result is ignored)
    }
    if (this.check(e.defineVocab(name, [...words], true), 'SmDefineVocab', where, -4)) return -4;
    if (this.check(e.enableVocab(name), 'SmEnableVocab', where, -6)) return -6;
    if (which === 0) this.enabled = 1;
    if (this.mic && this.check(e.recognizeNextWord(), 'SmRecognizeNextWord', where, -7)) return -7;
    return 0;
  }

  loadVocabulary() { return this.defineVocab(0, this.dict.loadVocabulary(this.texts)); }

  // VoiceRec_RebuildPetNames 0x0046F2C0: the SmDefineVocab is not waited for, cbDefineVocab does the rest
  rebuildPetNames() {
    if (!this.enabled) return 0;
    const e = this.engine, where = 'DefinePetNameVocabulary';
    if (this.mic && this.check(e.halt(), 'SmHaltRecognizer', where, -1)) return -1;
    const rc = e.disableVocab(PET_NAME_VOCAB);
    if (rc !== 0x53 && rc !== 1) {
      if (this.check(rc, 'SmDisableVocab', where, -2)) return -2;
      e.undefineVocab(PET_NAME_VOCAB);
    }
    return this.check(e.defineVocab(PET_NAME_VOCAB, this.adopted().slice(0, MAX_PET_NAMES), false), 'SmDefineVocab', where, -4) ? -4 : 0;
  }

  disable() { return this.check(this.engine.disconnect(), 'SmDisconnect', 'DisconnectFromEngine', -1) ? -1 : 0; }   // 0x0046F670
  micOn() {                                                               // 0x0046F530 (SmSet's result is ignored)
    if (this.check(this.engine.micOn(), 'SmMicOn', 'TurnMicOn', -1)) return -1;
    this.engine.set(0xC, 1);
    return 0;
  }
  micOff() {                                                              // 0x0046F5D0
    if (this.check(this.engine.micOff(), 'SmMicOff', 'TurnMicOff', -1)) return -1;
    this.engine.set(0xC, 0);
    return 0;
  }
  cleanup() { return this.check(this.engine.close(), 'SmClose', 'CloseEngine', -1) ? -1 : 0; }   // 0x0046F700

  // the callbacks. rc: SmGetRc of the reply; dataRc: the result of the SmGet* call that reads its data
  cbDisconnect() { this.enabled = 0; }                                    // 0x0046E890
  cbMicOn(rc = 0) {                                                       // 0x0046F7B0
    if (this.check(rc, 'SmMicOn', 'MicOnCB', -1)) return -1;
    if (this.check(this.engine.recognizeNextWord(), 'SmRecognizeNextWord', 'MicOnCB', -2)) return -2;
    this.mic = 1;
    return 0;
  }
  cbMicOff(rc = 0) {                                                      // 0x0046E8C0
    if (this.check(rc, 'SmMicOff', 'MicOffCB', -1)) return -1;
    this.mic = 0;
    return 0;
  }
  // 0x0046FBF0, the reply to a SmDefineVocab that was not waited for (its SmGetVocabName -2 /
  // SmGetVocWords -3 / VtGeneratePronunciations: the engine's own business)
  cbDefineVocab(name, rc = 0) {
    if (this.check(rc, 'SmGetRc', 'DefineVocabCB', -1)) return -1;
    if (this.check(this.engine.enableVocab(name), 'SmEnableVocab', 'DefineVocabCB', -4)) return -4;
    if (this.mic && this.check(this.engine.recognizeNextWord(), 'SmRecognizeNextWord', 'DefineVocabCB', -5)) return -5;
    return 0;
  }
  // 0x0046E9A0 / 0x0046EAE0, the replies to an enableVocab / recognizeNextWord: only the error is seen
  cbEnableVocab(rc = 0) { return this.check(rc, 'SmGetRc', 'EnableVocabCB', -1) ? -1 : 0; }
  cbRecoNextWord(rc = 0) { return this.check(rc, 'SmGetRc', 'RecoNextWordCB', -1) ? -1 : 0; }
  // MicLevelCB 0x0046F9E0: L '=' then (10 - L) "--"; ModifyMenu(bar, 6, MF_BYPOSITION) (enabled after)
  cbAudioLevel(level, rc = 0, dataRc = 0) {
    if (this.check(rc, 'SmGetRc', 'MicLevelCB', -1)) return -1;
    if (this.check(dataRc, 'SmGetAudioLevel', 'MicLevelCB', -2)) return -2;
    const L = ((level + 0x8000) & 0xFFFF) - 0x8000;
    const text = '='.repeat(Math.max(L, 0)) + '--'.repeat(Math.max(10 - L, 0));
    this.meter = text;
    if (this.ob && this.ob.menubar && this.ob.menubar.length > 6) { this.ob.menubar[6].text = text; this.ob.menubar[6].flags = 0; }
    this.level = L;
    return 0;
  }
  // the recognised-word callback 0x004700E0 (THE port interface)
  cbRecoWord(spellings, rc = 0, dataRc = 0) {
    // a bad reply is reported, the recogniser started again and nothing else happens
    for (const [bad, api, pos, pos2] of [[rc, 'SmGetRc', -1, -4], [dataRc, 'SmGetFirmWords', -2, -5]]) {
      if (this.check(bad, api, 'RecoWordCB', pos)) {
        this.check(this.engine.recognizeNextWord(), 'SmRecognizeNextWord', 'RecoWordCB', pos2);
        return pos;
      }
    }
    for (const sp of spellings) {
      if (!this.hwnd) continue;
      if (sp !== null && this.words.includes(sp)) { this.phrase = this.words.indexOf(sp); continue; }
      const names = this.adopted();
      if (sp !== null && names.includes(sp)) { this.phrase = PHRASE_NAME0 + names.indexOf(sp); continue; }
      if (this.fA && sp !== null && this.words1.includes(sp)) { this.phrase = PHRASE_VOCAB1 + this.words1.indexOf(sp); continue; }
      this.phrase = PHRASE_NOISE;
    }
    this.event('voicePhrase', this.phrase);
    if (this.check(this.engine.recognizeNextWord(), 'SmRecognizeNextWord', 'RecoWordCB', -3)) return -3;
    this.practiceUpdate();
    return 0;
  }

  // -- the practice dialog (WM_COMMAND 20067) --
  practiceWords() { return [...this.words, ...this.words1]; }            // 0x00470590
  practiceNewWord(rng) {                                                  // WM_COMMAND 0x4F2
    const p = this.practice, n = p.list.length, last = p.k;
    let k = (rng.rand() >> 2) % n;
    while (k === last && n >= 2) k = (rng.rand() >> 2) % n;
    p.k = k;
    p.word = p.list[k];
  }
  practiceUpdate() {                                                      // 0x0047F910
    const p = this.practice;
    if (!p) return;
    const ph = this.phrase;
    if (ph === PHRASE_NOISE) p.text = `Try ${p.tries}: Failed to recognize anything.`;
    else if (ph !== PHRASE_NONE) {
      const s = this.dict.phraseText(ph, this.adopted());
      if (s === p.word) {
        p.text = `Try ${p.tries}: Recognized ${s}!  Now let's try another word.`;
        this.practiceNewWord(this.ob.rng);
      } else p.text = `Try ${p.tries}: Recognized ${s}!`;
    }
    p.tries += 1;
  }
  // DoVoicePracticeDialog 0x0047FAE0 (a generator)
  *practiceDialog() {
    const ob = this.ob;
    if (ob.shl.f4D8) return;
    if (!this.enabled) { yield* ob.warnErrMessageBox(ERR_NOT_ENABLED, CAPTION, PROLOGUE); return; }
    if (!this.mic) { yield* ob.warnErrMessageBox(ERR_MIC_OFF, CAPTION, PROLOGUE); return; }
    ob.shl.f4D8 = 1;
    ob.dlg.f34 += 1;
    const p = this.practice = { kind: 'dialog', id: PRACTICE_DIALOG, list: this.practiceWords(), k: this.practiceK, word: '', text: '', tries: 0 };
    this.practiceNewWord(ob.rng);
    try {
      for (;;) {
        const v = yield p;
        if (v !== IDC_NEW_WORD) break;
        this.practiceNewWord(ob.rng);
      }
    } finally {
      this.practiceK = p.k;
      this.practice = null;
      ob.shl.f4D8 -= 1;
    }
  }
}

// -- the session's side ---------------------------------------------------------------------------

// The vocabulary texts: VOICEREC_GLOBAL, then each downloaded toy whose flags have 0x80 (STRING 0x3EA)
async function fetchTexts(ob, io) {
  const dec = (b) => new TextDecoder('latin1').decode(b);
  const out = [dec(await io.fetchBuf('Petz_4_Rez/TXT/VOICEREC_GLOBAL.txt'))];
  for (const e of ob.downloads.toyz) {
    if (!(e.flags & 0x80)) continue;
    let name = '';
    try {
      const manifest = await io.fetchJson('manifest.json');
      for (const f of manifest[`${e.module}/STRING`] ?? []) {
        for (const ln of dec(await io.fetchBuf(`${e.module}/STRING/${f}`)).split('\n')) {
          const t = ln.indexOf('\t');
          if (t >= 0 && Number(ln.slice(0, t)) === 0x3EA) name = ln.slice(t + 1).replace(/\r$/, '');
        }
      }
      if (name) out.push(dec(await io.fetchBuf(`${e.module}/TXT/VOICEREC_${name.toUpperCase()}.txt`)));
    } catch (err) { /* no such file: the original's XLoadFromFile fails, nothing parsed */ }
  }
  return out;
}

// PetzApp::Init step 21 (0x004722A7..0x0047233D)
export async function initVoice(ob, io, { warn = false, engine = null } = {}) {
  ob.voiceWarn = warn;
  const vr = ob.voice = new VoiceRec(ob, engine);
  vr.texts = await fetchTexts(ob, io);
  vr.initVocabAndMenu();
  if (vr.enable(true) !== 0) return vr;
  afterEnable(vr, true);
  return vr;
}

function afterEnable(vr, init) {
  if (init && vr.loadVocabulary() !== 0) { vr.disable(); return; }
  vr.menu(ID_ENABLE, true);
  vr.menu(ID_DISABLE, false);
  vr.menu(ID_MIC_ON, false);
  vr.menu(ID_MIC_OFF, true);
  if (vr.adopted().length) vr.rebuildPetNames();
}

// PORT: the stand-in engine plugged in after start-up (index.html's opt-in, the fixtures)
export function plugEngine(ob, engine) {
  const vr = ob.voice;
  vr.engine = engine;
  engine.open(vr, 'Petz 4', vr.hwnd, 999);
  if (vr.enable(true) === 0) afterEnable(vr, true);
  return vr;
}

// PetzApp_DoWMCommand's Voice Rec cases (a generator -> true when taken)
export function* doCommand(ob, id) {
  const vr = ob.voice;
  if (!vr || ![ID_ENABLE, ID_DISABLE, ID_MIC_ON, ID_MIC_OFF, ID_SETUP, ID_OPTIONS, ID_TOOL3, ID_PRACTICE].includes(id)) return false;
  if (id === ID_ENABLE) { if (vr.enable(true) === 0) afterEnable(vr, false); }
  else if (id === ID_DISABLE) {
    if (vr.disable() === 0) { vr.menu(ID_ENABLE, false); vr.menu(ID_DISABLE, true); vr.menu(ID_MIC_ON, true); vr.menu(ID_MIC_OFF, true); }
  } else if (id === ID_MIC_ON) { if (vr.micOn() === 0) { vr.menu(ID_MIC_ON, true); vr.menu(ID_MIC_OFF, false); } }
  else if (id === ID_MIC_OFF) { if (vr.micOff() === 0) { vr.menu(ID_MIC_ON, false); vr.menu(ID_MIC_OFF, true); } }
  else if (id === ID_PRACTICE) yield* vr.practiceDialog();
  else ob.event(null, 'unported', 'RunViaVoiceTool', { [ID_SETUP]: 0x4E5F, [ID_OPTIONS]: 0x4E61, [ID_TOOL3]: 0x4E62 }[id]);
  return true;
}

// PORT: the 'voiceRebuildPetNames' events -> RebuildPetNames at the next frame or input
export function syncNames(ob) {
  const vr = ob.voice;
  if (!vr) return;
  const n = ob.events.length;
  if (ob.events.slice(vr.evSeen, n).some((e) => e[2] === 'voiceRebuildPetNames')) vr.rebuildPetNames();
  vr.evSeen = n;
}

// 0x00532320 on g_VoiceFocusPet, PetModule::DoDrawFrame 0x0056F412 (before RunTransitions): a focus older than 140
// frames is let go, so a pet called by name keeps the others from listening for 10 s after its last word
export function expireFocus(ob) {
  const vr = ob.voice;
  if (vr && vr.focus !== null && ob.shl.f360 - vr.focusFrame > 0x8C) { vr.focus = null; vr.focusFrame = 0; }
}

// PetModule::DoDrawFrame 0x0056F44D: the voice events before Oberon::Run
export function frameEvents(ob) {
  const vr = ob.voice;
  if (!vr) return;
  syncNames(ob);
  if (vr.phrase !== PHRASE_NONE) pushEventToAllPetz(ob.run, 0x35, EMPTY_SPRITE, EMPTY_SPRITE, null);
  else if (vr.level >= 3 && ob.shl.f360 > vr.lastIdleFrame + 0x1C) {
    pushEventToAllPetz(ob.run, 0x34, EMPTY_SPRITE, EMPTY_SPRITE, null);
    vr.lastIdleFrame = ob.shl.f360;
  }
}

// DoDrawFrame 0x0056F4B9: +0xC = -1 after Oberon::Run
export function frameEnd(ob) { if (ob.voice) ob.voice.phrase = PHRASE_NONE; }

// one frame's input: an utterance (string) or an audio level (number)
export function applyInput(ob, items) {
  const vr = ob.voice;
  if (!vr || !(vr.engine instanceof StandInEngine)) return;
  syncNames(ob);
  for (const it of items) { if (typeof it === 'string') vr.engine.hear(it); else vr.engine.audioLevel(it | 0); }
}

// the fixtures' `phrases` set-up: the stand-in plugged in, then Mic On (WM_COMMAND 20042)
export function startSessionVoice(ob) {
  plugEngine(ob, new StandInEngine());
  doCommand(ob, ID_MIC_ON).next();
}

// The VoiceRec a pet reads: its session's, else an empty one kept on the run (no dictionary: a bare
// run never gets event 0x35)
export function voiceOf(run) {
  const ses = run.session;
  if (ses && ses.voice) return ses.voice;
  if (!run.voice) run.voice = new VoiceRec(null);
  return run.voice;
}
