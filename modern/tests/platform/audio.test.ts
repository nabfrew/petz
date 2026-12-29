// The page's sound player: what the engine logs becomes sounds that start and stop. The browser's part
// is a stand-in that only counts.
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { APP_FIXES, PORT_RULES, type Fixes } from '@/core/fixes';
import { ATTIC, wav, writeScene } from '@play/made-up-scenes';
import { readScene } from '@/sim/files/scene-file';
import { FOR_RELEASE, haveData } from '../helpers/port';

afterEach(() => { vi.unstubAllGlobals(); });

const gains: { value: number }[] = [];
const node = () => ({ connect: () => {} });
const gain = () => { const g = { connect: () => {}, gain: { value: 1 } }; gains.push(g.gain); return g; };
let started: FakeSource[] = [];
class FakeSource {
  buffer: { samples: Float32Array } | null = null;
  loop = false; stopped = false; playbackRate = { value: 1 }; onended: (() => void) | null = null;
  connect(): void {}
  start(): void { started.push(this); }
  stop(): void { this.stopped = true; }
}
class FakeContext {
  state = 'running'; destination = node();
  createBufferSource = () => new FakeSource();
  createGain = gain; createChannelMerger = node; createChannelSplitter = node;
  close = async () => {};
  createBuffer = (_channels: number, n: number, rate = 0) => { const samples = new Float32Array(n); return { samples, length: n, sampleRate: rate, numberOfChannels: 1, getChannelData: () => samples }; };
  known(_file: ArrayBuffer): Promise<unknown> { return Promise.reject(new Error('a browser would not know it')); }
  decodeAudioData = (file: ArrayBuffer): Promise<unknown> => this.known(file);
  suspend = async () => {}; resume = async () => {};
}
const run = { name: 'Beach', sc: { base: 'BCH', sprites: [] }, props: {}, toys: [] };
const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 300));

describe.skipIf(!haveData)('the sound player', () => {
  async function player(fixes?: Fixes, own?: (file: string) => Promise<Uint8Array | undefined>): Promise<import('@/platform/audio').GameAudio> {
    started = [];
    gains.length = 0;
    vi.stubGlobal('AudioContext', FakeContext);
    vi.stubGlobal('document', { baseURI: 'http://data.invalid/' });
    vi.stubGlobal('fetch', async (url: string) => {
      const f = `public${decodeURIComponent(new URL(url).pathname)}`;
      return existsSync(f) ? new Response(readFileSync(f)) : new Response(null, { status: 404 });
    });
    const { GameAudio } = await import('@/platform/audio'), { getManifest } = await import('@/platform/assets');
    const a = new GameAudio(await getManifest(), async () => null, true, fixes, own);
    a.unlock();
    return a;
  }
  /** A song of the Music Box: one of the compressed kind. */
  const song = (owner: string): unknown => [1, owner, 'sound_file', ['Songz/LoveStrings.wav', 1]];

  test('a tune of the player\'s own is played like the game\'s, again and again; and to listen to it once while the game is held', async () => {
    const asked: string[] = [], file = new Uint8Array(readFileSync('public/data/Songz/LoveStrings.wav'));
    const a = await player(undefined, async (name) => { asked.push(name); return name === 'mine.wav' ? file : undefined; });
    const own = (name: string): unknown => [1, 'box', 'sound_file', [`Own tunes/${name}`, 1]];
    a.handle(run, [own('mine.wav')]);
    await settle();
    expect(started).toHaveLength(1);
    expect(started[0]!.loop).toBe(true);
    a.handle(run, [[2, 'box', 'sound_stop_mine', []]]);
    expect(started[0]!.stopped).toBe(true);
    a.handle(run, [own('gone.wav')]);
    await settle();
    expect(started).toHaveLength(1);
    a.hold(true);
    expect(await a.listen('mine.wav', () => {})).toBe(true);
    expect(asked).toEqual(['mine.wav', 'gone.wav']);         // (it is unpacked once)
    expect(started[1]!.loop).toBe(false);
    a.stopListening();
    expect(started[1]!.stopped).toBe(true);
    expect(await a.listen('gone.wav', () => {})).toBe(false);
    a.forgetTune('mine.wav');
    a.enabled = false;
    expect(await a.listen('mine.wav', () => {})).toBe(false);
  });

  test('a file that only claims to be a sound is refused, and takes neither time nor room', async () => {
    const { decodeTune } = await import('@/platform/own-tunes'), ctx = new FakeContext() as unknown as BaseAudioContext;
    const real = readFileSync('public/data/Songz/LoveStrings.wav');
    const changed = (...to: [at: number, value: number][]): Uint8Array => { const b = new Uint8Array(real), v = new DataView(b.buffer); for (const [at, value] of to) v.setUint16(at, value, true); return b; };
    expect((await decodeTune(ctx, changed()))!.length).toBeGreaterThan(1000);
    // (where a .wav says how long its blocks are, and how many samples are in one)
    for (const bad of [changed([32, 0]), changed([38, 65535]), changed([32, 1]), new Uint8Array(0), new Uint8Array(real.subarray(0, 50)), new Uint8Array(5000).fill(82)])
      await expect(decodeTune(ctx, bad).then((b) => { if (!b) throw new Error('nothing'); })).rejects.toThrow();
  });

  test('a browser without sound does not stop the game', async () => {
    await player();
    const quiet = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.stubGlobal('AudioContext', undefined);
    const { GameAudio } = await import('@/platform/audio'), silent = new GameAudio({} as never, async () => null);
    for (let i = 0; i < 3; i++) silent.unlock();
    silent.handle(run, [song('box')]);
    silent.hold(true);
    silent.hold(false);
    expect(quiet).toHaveBeenCalledTimes(1);
    quiet.mockRestore();
  });

  test('plays a sound out of the file of a scene that a player made; one that is not in it is silent', async () => {
    // (it is of a kind that browsers know)
    vi.spyOn(FakeContext.prototype, 'known').mockImplementation(async (b) => { if (b.byteLength < 44) throw new Error('no sound'); return new FakeContext().createBuffer(1, b.byteLength - 44); });
    const a = await player(), room = { ...run, user: { plan: { sounds: new Map([['ping.wav', wav(400)], ['bad.wav', new Uint8Array(9)]]) } } };
    for (const name of ['ping.wav', 'not there.wav', 'bad.wav', 'ping.wav']) a.handle(room, [[1, null, 'user_sound', [name]]]);
    await settle();
    expect(started).toHaveLength(2);
    expect(started[0]!.loop).toBe(false);
    vi.restoreAllMocks();
  });

  test('plays the sound that such a scene names in its lists, as fast as it is', async () => {
    vi.spyOn(FakeContext.prototype, 'known').mockImplementation(async (b) => new FakeContext().createBuffer(1, new DataView(b).getUint32(40, true) / 2, new DataView(b).getUint32(24, true)));
    const a = await player(), plan = readScene(writeScene(ATTIC));
    a.handle({ ...run, user: { plan } }, [[1, null, 'user_sound', [plan.timed[2]![0]]]]);
    await settle();
    expect(started.map((s) => [s.buffer!.samples.length, (s.buffer as unknown as { sampleRate: number }).sampleRate, s.playbackRate.value])).toEqual([[4410, 22050, 1]]);
    vi.restoreAllMocks();
  });

  test('plays what browsers cannot decode', async () => {
    const a = await player();
    a.handle(run, [song('box')]);
    await settle();
    expect(started).toHaveLength(1);
    expect(started[0]!.loop).toBe(true);
    expect(started[0]!.buffer!.samples.some((v) => Math.abs(v) > 0.05)).toBe(true);
  });

  test('a thing that is gone takes its sounds with it; leaving an area ends everyone\'s', async () => {
    const a = await player();
    a.handle(run, [song('box'), song('other')]);
    await settle();
    a.handle(run, [[2, 'box', 'freed', []]]);
    expect(started.map((s) => s.stopped).sort()).toEqual([false, true]);
    a.handle(run, [[3, null, 'XSoundStopAll', []]]);
    expect(started.every((s) => s.stopped)).toBe(true);
  });

  test('a sound still being fetched when it is told to stop never starts', async () => {
    const a = await player();
    a.handle(run, [song('box'), [1, null, 'XSoundStopAll', []]]);
    await settle();
    expect(started).toHaveLength(0);
  });

  test('the heart and a birth silence everything, though the pointer asks for it', async () => {
    const a = await player();
    a.handle(run, [song('box')]);
    await settle();
    a.handle(run, [[2, 'cursor', 'sound_stop_all', []]]);
    await settle();
    expect(started.map((s) => s.stopped)).toEqual([true]);
  });

  // OB-350: the game plays only while it is in front; what goes on is as loud afterwards as it was, not at its loudest
  test.each([[APP_FIXES, [0.1, 0.05]], [PORT_RULES, [1, 1]]])('silenced for a while', async (fixes, after) => {
    const a = await player(fixes), now = (): number[] => gains.map((g) => Math.round(g.value * 100) / 100);
    a.handle(run, [[1, 'box', 'sound_file', ['Songz/LoveStrings.wav', 1, 80, -39]]]);
    await settle();
    expect(now()).toEqual([0.1, 0.05]);
    a.handle(run, [[2, null, 'XSoundMuteAll', [1]]]);
    expect(now()).toEqual([0, 0]);
    a.handle(run, [[3, null, 'XSoundMuteAll', [0]]]);
    expect(now()).toEqual(after);
    expect(started.map((s) => s.stopped)).toEqual([false]);
  });

  test.skipIf(!FOR_RELEASE)('reads, finds and unpacks sounds like the faithful version', async () => {
    const X: any = await import('@port/xsound.js'), W: any = await import('@port/wav.js'), S = await import('@/platform/sound-files'), A = await import('@/platform/adpcm');
    const manifest = JSON.parse(readFileSync('public/data/manifest.json', 'utf8')), files = new S.SoundFiles(manifest), names = X.wavIndex(manifest);
    let lists = 0, sounds = 0;
    for (const [folder, texts] of Object.entries(manifest) as [string, string[]][]) if (folder.endsWith('/TXT')) for (const file of texts) {
      const text = readFileSync(`public/data/${folder}/${file}`, 'latin1'), theirs = X.parseSoundList(text), module = folder.slice(0, -4);
      expect(S.parseSoundList(text)?.names, file).toEqual(theirs?.names);
      if (theirs) lists++;
      for (const name of theirs?.names ?? []) { expect(files.find(name, module), name).toBe(X.resolve(name, module, names)); sounds++; }
    }
    expect(lists).toBeGreaterThan(100);
    expect(sounds).toBeGreaterThan(1000);
    const all = readdirSync('public/data', { recursive: true }).map(String).filter((q) => /\.wav$/i.test(q));
    for (const f of all.filter((_, i) => i % 15 === 0)) {
      const b = readFileSync(`public/data/${f}`), wav = b.buffer.slice(b.byteOffset, b.byteOffset + b.length), mine = A.decodeAdpcm(wav), theirs = W.decodeAdpcm(wav);
      expect(mine === null, f).toBe(theirs === null);
      if (mine) expect(Buffer.compare(Buffer.from(mine.buffer), Buffer.from(theirs.buffer)), f).toBe(0);
    }
  }, 60000);

  test('every compressed sound of the game is of the kinds the engine reads', async () => {
    const { wavInfo } = await import('@/platform/adpcm');
    let n = 0;
    for (const f of readdirSync('public/data', { recursive: true }).map(String).filter((q) => /\.wav$/i.test(q))) {
      const b = readFileSync(`public/data/${f}`), w = wavInfo(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
      expect(w, f).not.toBeNull();
      expect(w!.tag === 1 || ((w!.tag === 2 || w!.tag === 0x11) && w!.channels === 1), f).toBe(true);
      if (w!.tag !== 1) n++;
    }
    expect(n).toBeGreaterThan(3000);
  });
});
