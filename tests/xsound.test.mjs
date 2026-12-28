// XSound banks and effects (faithful/xsound.js) against tools/xsound.py.
// Fixtures: python tools/gen_xsound_fixtures.py (gitignored); skipped when missing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, access } from 'node:fs/promises';
import { parseSoundList, resolve, wavIndex, fx, gains, wavRate, bankFor, audible, muteVolume, SoundPlayer } from '../faithful/xsound.js';

const ROOT = new URL('../data/', import.meta.url);
const FIX = new URL('../fixtures/xsound/cases.json', ROOT);
const exists = (u) => access(u).then(() => true, () => false);
const have = await exists(new URL('manifest.json', ROOT)) && await exists(FIX);
const skip = !have && 'data or fixtures not built (extract/extract.py, tools/gen_xsound_fixtures.py)';

test('every bank parses and resolves as tools/xsound.py', { skip }, async () => {
  const manifest = JSON.parse(await readFile(new URL('manifest.json', ROOT), 'utf8'));
  const { banks } = JSON.parse(await readFile(FIX, 'utf8'));
  const names = wavIndex(manifest);
  assert.ok(banks.length > 300);
  let n = 0;
  for (const b of banks) {
    if (!manifest[`${b.module}/TXT`]) continue;          // modules the port does not export (Clothes)
    n++;
    const f = (manifest[`${b.module}/TXT`] || []).find((n) => n.replace(/\.txt$/i, '') === b.bank);
    assert.ok(f, `${b.module}/${b.bank} in the manifest`);
    const l = parseSoundList(new TextDecoder('latin1').decode(await readFile(new URL(`${b.module}/TXT/${f}`, ROOT))));
    if (b.names === null) { assert.equal(l, null); continue; }
    assert.equal(l.root, b.root, b.bank);
    assert.deepEqual(l.names, b.names, b.bank);
    assert.deepEqual(l.names.map((s) => resolve(s, b.module, names)), b.resolved, b.bank);
  }
  assert.ok(n > 150, `${n} banks checked`);
});

test('XSoundFX -> DirectSound volume / pan / frequency / loop', { skip }, async () => {
  const { fx: cases } = JSON.parse(await readFile(FIX, 'utf8'));
  for (const c of cases) {
    const f = fx(...c.in);
    assert.deepEqual(f, c.fx, JSON.stringify(c.in));
    const g = gains(f[0], f[1]);
    assert.deepEqual(g, c.gains, JSON.stringify(c.in));   // exact: tools/xsound.py pow is tools/fdlibm.py (= V8)
  }
});

test('the sound options, and the mute of a window not in front (OB-350)', { skip }, async () => {
  const { gate, mute } = JSON.parse(await readFile(FIX, 'utf8'));
  for (const c of gate) assert.deepEqual(audible(c.shl, c.evs, c.ssv), c.out, JSON.stringify(c.shl));
  assert.deepEqual([0, 1].map((on) => muteVolume(on)), mute);
  const p = new SoundPlayer({ manifest: {} }, null), g = () => ({ gain: { value: 0.1 } });
  const v = { l: g(), r: g(), pan: 600 };
  p.voices.push(v);
  p.handle({}, [[1, null, 'XSoundMuteAll', [1]]]);
  assert.ok(v.r.gain.value <= 1e-5 && p.muted);
  p.handle({}, [[2, null, 'XSoundMuteAll', [0]]]);
  assert.deepEqual([v.l.gain.value, v.r.gain.value], gains(0, 600));      // full volume, its pan kept
  assert.ok(!p.muted);
});

test('parseSoundList: header, blank line ends the list, CRLF', () => {
  assert.equal(parseSoundList('nope\na.wav\n'), null);
  assert.deepEqual(parseSoundList('Sounds root path=x\\y\r\na.wav\r\nb.wav\r\n\r\nc.wav\r\n'), { root: 'x\\y', names: ['a.wav', 'b.wav'] });
  assert.deepEqual(parseSoundList('Sounds root path=.\na.wav'), { root: '.', names: ['a.wav'] });
});

test('wavRate reads the fmt chunk', () => {
  const b = new ArrayBuffer(44), v = new DataView(b);
  [...'RIFF'].forEach((c, i) => v.setUint8(i, c.charCodeAt(0)));
  [...'WAVEfmt '].forEach((c, i) => v.setUint8(8 + i, c.charCodeAt(0)));
  v.setUint32(16, 16, true); v.setUint32(24, 11025, true);
  assert.equal(wavRate(b), 11025);
});

test('bankFor: area, prop, toy, global', () => {
  const run = { name: 'Kitchen', sc: { base: 'Kitchen', sprites: [{ id: 'sink', sounds: 'Area/Kitchen/SOUNDS_AREA_KITCHEN_SINK' }, { id: 'lairA' }] },
    props: { sink: {}, lairA: {}, 'toy:Ball:0': { toy: 'Ball' } }, toys: [] };
  assert.equal(bankFor(run, null, 'sound'), 'Area/Kitchen/SOUNDS_AREA_KITCHEN');
  assert.equal(bankFor(run, 'sink', 'sound'), 'Area/Kitchen/SOUNDS_AREA_KITCHEN_SINK');
  assert.equal(bankFor(run, 'lairA', 'sound'), 'Area/Kitchen/SOUNDS_AREA_KITCHEN');
  assert.deepEqual(bankFor(run, 'toy:Ball:0', 'sound'), { toy: 'Ball', cls: 0 });
  assert.equal(bankFor(run, 'adpt:door', 'sound'), 'Petz_4_Rez/SOUNDS_DOOR');
  run.toys.push({ id: 'toy:Paint Can:0', toy: 'Paint Can', vars: { hosted: [{ id: 'toy:Paint Brush:0', toy: 'Paint Can', cls: 1 }] } });
  assert.deepEqual(bankFor(run, 'toy:Paint Brush:0', 'sound'), { toy: 'Paint Can', cls: 1 });
  assert.equal(bankFor(run, 'toy:Ball:0', 'sound_global'), 'Petz_4_Rez/SOUNDS_GLOBAL');
});

test('a stop reaches a sound whose WAV is still coming, whoever plays it (CDxSound::StopAll, ~XSound)', async () => {
  const started = [];
  const node = () => ({ connect() {}, gain: {}, playbackRate: {}, start() { started.push(this); }, stop() { this.ended = true; } });
  const ctx = { createBufferSource: node, createGain: node, createChannelMerger: node, createChannelSplitter: node, decodeAudioData: async () => ({ numberOfChannels: 1 }) };
  const list = new TextEncoder().encode('Sounds root path=.\r\na.wav\r\nb.wav\r\n').buffer;
  const io = { manifest: { 'Area/X/TXT': ['SOUNDS_AREA_X.txt'], 'Area/X/WAV': ['A.wav', 'B.wav'] }, fetchBuf: async (p) => (p.endsWith('.txt') ? list : new ArrayBuffer(44)) };
  const pl = new SoundPlayer(io, ctx), run = { name: 'X', sc: { base: 'X', sprites: [] }, props: { lamp: {}, dog: {} }, toys: [] };
  const wait = () => new Promise((r) => { setTimeout(r, 20); });
  pl.handle(run, [[1, null, 'sound', [0, 1]], [1, 'lamp', 'sound', [1, 1]], [1, null, 'XSoundStopAll', []], [1, 'dog', 'sound', [1]]]);
  await wait();
  assert.equal(started.length, 1);
  assert.equal(pl.voices[0].owner, 'dog');
  pl.handle(run, [[2, 'lamp', 'sound', [0, 1]]]);
  await wait();
  pl.handle(run, [[3, 'lamp', 'freed', []]]);
  assert.deepEqual(pl.voices.map((v) => v.owner), ['dog']);
  assert.equal(pl.coming.size, 0);
  // the cursor's PlayFoleySound 17 / 18 (a birth, the heart) silences the others: no sound of its own (faithful/toybeh/_foley.js)
  const n = started.length;
  pl.handle(run, [[4, 'cursor', 'sound_stop_all', []]]);
  await wait();
  assert.deepEqual([pl.voices.length, pl.coming.size, started.length], [0, 0, n]);
});
