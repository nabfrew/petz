// The words a pet remembers (+0x4B5C) and its answers to them (docs/reverse-engineering/voice.md section 5).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import '../faithful/sceneanim.js';                             // first: its import cycle
import { SensorsMixin } from '../faithful/petsensors.js';
import { planReactToSound, goalReactToYesNoExecute } from '../faithful/goalvoice.js';
import { planEmotional } from '../faithful/goalevent.js';
import { GoalToken } from '../faithful/goalmanager.js';

test('PushPhrase 0x0056C1E0: a new word becomes the first, the oldest are forgotten', () => {
  let frame = 0;
  const heard = [], p = { voice: [], f4917: 0, frame: () => frame, pushPhrase: SensorsMixin.prototype.pushPhrase,
    unported: (what, phrase) => heard.push(phrase) };
  for (const f of [10, 20, 30, 40, 50]) { frame = f; p.pushPhrase(f); }
  assert.deepEqual(p.voice.map((v) => v.phrase), [50, 40, 30, 20, 10]);
  SensorsMixin.prototype.handleVoiceRecognition.call(p);
  assert.deepEqual(heard, [10, 20, 30, 40, 50]);            // last to first: as they were said
  frame = 1000;                                             // all older than 20 s of 14 frames: three are kept
  SensorsMixin.prototype.handleVoiceRecognition.call(p);
  assert.deepEqual(p.voice.map((v) => v.phrase), [50, 40, 30]);
  assert.equal(heard.length, 5);
});

test('PlanReactToSound 0x00502B60: the newest word decides whether the answer is too late', () => {
  const answer = (said, now) => {
    let frame = 0;
    const log = [], pt = { plan: 0x48, status: 1, step: 1, ticks14: 0, f58: 0 };
    const b = { voice: [], frame: () => frame, pushPhrase: SensorsMixin.prototype.pushPhrase,
      gm: { planFailure: () => log.push('given up') } };
    for (const f of said) { frame = f; b.pushPhrase(9); }
    frame = now;
    planReactToSound(b, pt);
    return log;
  };
  assert.deepEqual(answer([10, 20, 30, 1000], 1001), []);
  assert.deepEqual(answer([10, 20, 30, 1000], 1000 + 14 * 8 - 1), []);
  assert.deepEqual(answer([10, 20, 30, 1000], 1000 + 14 * 8), ['given up']);
});

test('a praised pet stands (UAction 1) and its eyes are left alone (OB-630)', () => {
  const g = new GoalToken(0x4D, 100, null, null, 1, 0x190, 0), log = [];
  g.f3C = 1;
  goalReactToYesNoExecute({}, g);
  assert.deepEqual([g.pt.plan, g.pt.a28, g.pt.a2c, g.pt.a30], [0x1A, 1, 0, -1]);
  g.pt.step = 4;
  planEmotional({ gm: {}, rng: null, eyesSad: () => log.push('sad'), eyesMean: () => log.push('mean'),
    playUAction4: (ua) => log.push(ua) }, g.pt);
  assert.deepEqual(log, [1]);
});
