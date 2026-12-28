// The shell's error and dialog paths that the session fixtures do not reach:
// VoiceRec with an engine that returns errors, the photo dialog's buttons, the "More Travel Scenes"
// list, the Care Alert's controls, the splash gauge.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import '../faithful/oberon.js';                             // first: the modules import each other
import * as VO from '../faithful/voice.js';
import { photoCommand } from '../faithful/shellmenu.js';
import { moreScenes, MORE_HOME, MORE_TRAVEL } from '../faithful/gotomenu.js';
import { careAlertLayout } from '../faithful/dialogs.js';
import { Splash } from '../faithful/splash.js';

// tools/voice.py ERROR_CASES: [the calls that fail {name: rc}, mic on at the start, the call, its
// result, the reports [rc, api, routine, position], [+8, +9] after it]
const ERROR_CASES = [
  [{'halt': 5}, 1, ['defineVocab', 0, ['a']], -1, [[5, 'SmHaltRecognizer', 'DefineVocabulary', -1]], [1, 1]],
  [{'disableVocab': 5}, 0, ['defineVocab', 0, ['a']], -2, [[5, 'SmDisableVocab', 'DefineVocabulary', -2]], [1, 0]],
  [{'disableVocab': 1}, 0, ['defineVocab', 0, ['a']], 0, [], [1, 0]],
  [{'undefineVocab': 5}, 0, ['defineVocab', 0, ['a']], 0, [], [1, 0]],
  [{'defineVocab': 5}, 0, ['defineVocab', 0, ['a']], -4, [[5, 'SmDefineVocab', 'DefineVocabulary', -4]], [1, 0]],
  [{'enableVocab': 5}, 0, ['defineVocab', 0, ['a']], -6, [[5, 'SmEnableVocab', 'DefineVocabulary', -6]], [1, 0]],
  [{'recognizeNextWord': 5}, 1, ['defineVocab', 0, ['a']], -7, [[5, 'SmRecognizeNextWord', 'DefineVocabulary', -7]], [1, 1]],
  [{'halt': 5}, 1, ['rebuildPetNames'], -1, [[5, 'SmHaltRecognizer', 'DefinePetNameVocabulary', -1]], [1, 1]],
  [{'disableVocab': 5}, 0, ['rebuildPetNames'], -2, [[5, 'SmDisableVocab', 'DefinePetNameVocabulary', -2]], [1, 0]],
  [{'defineVocab': 5}, 0, ['rebuildPetNames'], -4, [[5, 'SmDefineVocab', 'DefinePetNameVocabulary', -4]], [1, 0]],
  [{'enableVocab': 5}, 0, ['rebuildPetNames'], 0, [[5, 'SmEnableVocab', 'DefineVocabCB', -4]], [1, 0]],
  [{'recognizeNextWord': 5}, 1, ['rebuildPetNames'], 0, [[5, 'SmRecognizeNextWord', 'DefineVocabCB', -5]], [1, 1]],
  [{'micOn': 5}, 0, ['micOn'], -1, [[5, 'SmMicOn', 'TurnMicOn', -1]], [1, 0]],
  [{'set': 5}, 0, ['micOn'], 0, [], [1, 1]],
  [{'recognizeNextWord': 5}, 0, ['micOn'], 0, [[5, 'SmRecognizeNextWord', 'MicOnCB', -2]], [1, 0]],
  [{'micOff': 5}, 1, ['micOff'], -1, [[5, 'SmMicOff', 'TurnMicOff', -1]], [1, 1]],
  [{'set': 5}, 1, ['micOff'], 0, [], [1, 0]],
  [{'disconnect': 5}, 0, ['disable'], -1, [[5, 'SmDisconnect', 'DisconnectFromEngine', -1]], [1, 0]],
  [{'close': 5}, 0, ['cleanup'], -1, [[5, 'SmClose', 'CloseEngine', -1]], [1, 0]],
  [{}, 0, ['cbMicOn', 5], -1, [[5, 'SmMicOn', 'MicOnCB', -1]], [1, 0]],
  [{}, 1, ['cbMicOff', 5], -1, [[5, 'SmMicOff', 'MicOffCB', -1]], [1, 1]],
  [{}, 1, ['cbDefineVocab', 'PetNameVocab', 5], -1, [[5, 'SmGetRc', 'DefineVocabCB', -1]], [1, 1]],
  [{}, 1, ['cbEnableVocab', 5], -1, [[5, 'SmGetRc', 'EnableVocabCB', -1]], [1, 1]],
  [{}, 1, ['cbRecoNextWord', 5], -1, [[5, 'SmGetRc', 'RecoNextWordCB', -1]], [1, 1]],
  [{}, 1, ['cbAudioLevel', 4, 5], -1, [[5, 'SmGetRc', 'MicLevelCB', -1]], [1, 1]],
  [{}, 1, ['cbAudioLevel', 4, 0, 5], -2, [[5, 'SmGetAudioLevel', 'MicLevelCB', -2]], [1, 1]],
  [{}, 1, ['cbRecoWord', [], 5], -1, [[5, 'SmGetRc', 'RecoWordCB', -1]], [1, 1]],
  [{}, 1, ['cbRecoWord', [], 0, 5], -2, [[5, 'SmGetFirmWords', 'RecoWordCB', -2]], [1, 1]],
  [{'recognizeNextWord': 6}, 1, ['cbRecoWord', [], 5], -1, [[5, 'SmGetRc', 'RecoWordCB', -1], [6, 'SmRecognizeNextWord', 'RecoWordCB', -4]], [1, 1]],
  [{'recognizeNextWord': 6}, 1, ['cbRecoWord', [], 0, 5], -2, [[5, 'SmGetFirmWords', 'RecoWordCB', -2], [6, 'SmRecognizeNextWord', 'RecoWordCB', -5]], [1, 1]],
  [{'recognizeNextWord': 6}, 1, ['cbRecoWord', ['sit']], -3, [[6, 'SmRecognizeNextWord', 'RecoWordCB', -3]], [1, 1]],
];

function voiceRec(mic) {
  const eng = new VO.StandInEngine(), vr = new VO.VoiceRec(null, eng);
  eng.open(vr, 'Petz 4', 1, 999);
  vr.enable(true);
  vr.defineVocab(0, ['sit', 'no']);
  vr.adoptedNames = ['Tabby'];
  vr.rebuildPetNames();
  if (mic) vr.micOn();
  return [eng, vr];
}

test('VoiceRec: an engine that returns errors', () => {
  for (const [fail, mic, [name, ...args], want, reports, state] of ERROR_CASES) {
    const [eng, vr] = voiceRec(mic), got = [];
    vr.check = (rc, ...a) => { if (rc) got.push([rc, ...a]); return !!rc; };
    vr.practiceUpdate = () => assert.fail('the practice update runs only after a good word');
    for (const [k, rc] of Object.entries(fail)) { assert.equal(typeof eng[k], 'function'); eng[k] = () => rc; }
    const r = vr[name](...args);
    assert.deepEqual([r, got, [vr.enabled, vr.mic]], [want, reports, state], `${JSON.stringify(fail)} ${name}(${args})`);
  }
});

test('VoiceRec::DefineVocab: only the second list needs +8', () => {
  const vr = new VO.VoiceRec(null, new VO.StandInEngine());
  assert.equal(vr.defineVocab(1, ['a']), -0x63);
  assert.deepEqual(vr.words1, []);
  vr.engine.open(vr, 'Petz 4', 1, 999);
  assert.equal(vr.defineVocab(0, ['a']), 0);
  assert.equal(vr.defineVocab(0, ['b']), 0);
  assert.deepEqual(vr.words, ['b']);
});

test('VoiceRec: the error box names the API, the routine and the position', () => {
  const [eng, vr] = voiceRec(0), boxes = [];
  vr.ob = { petzString: (id) => (id === 0x15BA ? '%s from Petz routine %s from position %d' : `rc ${id - 0x16C4}`),
    warnErrMessage: (...a) => boxes.push(a), event() {}, adopted: [], menubar: null };
  eng.micOn = () => 5;
  assert.equal(vr.micOn(), -1);
  assert.deepEqual(boxes, [[0x4F, 0x15B9, 0x15A4, ['rc 5', 'SmMicOn from Petz routine TurnMicOn from position -1']]]);
});

test('PhotoDlgProc: Cancel and Help do not read the check boxes', () => {
  const run = (cid) => {
    const reg = {}, ob = { shl: { f378: 0, f379: 0 }, dlg: {}, photo: {}, tasks: [], photoDib: { bmp: null, size: 0 },
      reg: { set: (k, v) => { reg[k] = v; } }, storePix: new Map(), startTask() {}, event() {} };
    assert.equal(photoCommand(ob, cid, true, true), true);
    return [ob.shl.f378, ob.shl.f379, reg];
  };
  assert.deepEqual(run(2), [0, 0, {}]);
  assert.deepEqual(run(9), [0, 0, {}]);
  for (const cid of [1052, 1053, 1054]) assert.deepEqual(run(cid), [0, 1, { 'Photo Has Background': 1 }]);
  assert.deepEqual(run(1), [1, 1, { 'Photo Has Background': 1, 'Auto Save Photos': 1 }]);
});

test('More Scenes: a needed area is listed only when it is the Family Room', () => {
  const areas = [['Adoption Center', 5], ['Family Room', 5], ['Kitchen', 1], ['Arabia', 0x41], ['Needed Trip', 0x45],
    ['Family Room', 0x45], ['Hidden Trip', 0x61]].map(([breed, flags]) => ({ breed, flags }));
  const ob = { petzString: () => 'More ', downloads: { areas } };
  assert.deepEqual(moreScenes(ob, MORE_HOME), ['More Home Scenes', ['Family Room', 'Kitchen']]);
  assert.deepEqual(moreScenes(ob, MORE_TRAVEL), ['More Travel Scenes', ['Arabia', 'Family Room']]);
});

test('Care Alert: the pets shown and the controls', () => {
  const l = (...a) => { const { shown, more, dy, hidden } = careAlertLayout(...a); return [shown, more, dy, hidden]; };
  const few = [1162, 1163, 1167], pets = (k) => Array.from({ length: 9 - k }, (_, i) => [1140 + k + i, 1150 + k + i]).flat();
  assert.deepEqual(l(3, 750), [3, false, 2 * 0x43, [...few, ...pets(3)]]);
  assert.deepEqual(l(4, 750), [4, false, 0x43, [...few, ...pets(4)]]);
  assert.deepEqual(l(7, 750), [7, false, 0, few]);                     // no row free: nothing else is hidden
  assert.deepEqual(l(9, 750), [9, false, 0, few]);
  assert.deepEqual(l(10, 750), [9, true, 0, [1161, 1166]]);
  assert.deepEqual(l(10, 749), [9, true, 0, [1161, 1166]]);
  assert.deepEqual(l(10, 749, true), [6, true, 0x43, [1161, 1166, ...pets(6)]]);
  assert.deepEqual(l(10, 579), [6, true, 0x43, [1161, 1166, ...pets(6)]]);
  assert.deepEqual(l(10, 579, true), [3, true, 2 * 0x43, [1161, 1166, ...pets(3)]]);
  assert.deepEqual(l(6, 579)[1], false);
});

test('the splash gauge has rounded ends', () => {
  const paint = (count, total) => {
    const rects = [], c = { drawImage() {}, fillRect(...a) { rects.push([this.fillStyle, ...a]); } };
    const sp = Object.assign(new Splash(), { canvas: { getContext: () => c }, count, total, line: '' });
    sp.paint();
    return rects.slice(1).filter((r) => r[3] > 0);
  };
  assert.deepEqual(paint(0, 100), []);
  assert.deepEqual(paint(50, 100), [['#ff0', 21, 372, 179, 13], ['#ff0', 20, 373, 1, 11]]);
  assert.deepEqual(paint(100, 100), [['#ff0', 21, 372, 359, 13], ['#ff0', 20, 373, 1, 11], ['#ff0', 380, 373, 1, 11]]);
});
