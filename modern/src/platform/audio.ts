// The game's sounds: what the engine writes down starts and stops them. Browsers let a page make sounds only after the
// player's first click or key, so everything before that is silent; and when the game's clock stops, so do they.
import { APP_FIXES, isOn, type Fixes } from '@/core/fixes';
import { OWN_TUNES } from '@/core/tunes';
import type { SoundSink } from '@/engine/session';
import { decodeAdpcm, wavInfo } from './adpcm';
import { fetchBuf as fromData } from './assets';
import { decodeTune } from './own-tunes';
import { OF_OWN_SCENE, SoundFiles, bankFor, isSound, madeBy, parseSoundList, type GameEvent, type Room, type SoundFolders, type SoundList } from './sound-files';

/** Of all the game's sounds no more play at the same time; then the oldest ends. */
const MOST = 80;
const FULL_VOLUME = 100;
/** The numbers of the game for how it sounds: hundredths of a decibel for the volume and how much of it is on one side, ten hertz for the speed. */
const QUIETER = 100, TO_ONE_SIDE = 100, HERTZ = 10;
/** So many of the player's own tunes stay unpacked: they are large. */
const OWN_KEPT = 3;
const share = (hundredthsOfADecibel: number): number => 10 ** (hundredthsOfADecibel / 2000);

interface Decoded { readonly buffer: AudioBuffer; readonly rate: number }
/** How it is played, as the game writes it down after the sound's number: again and again, how loud, from where, how fast (0: as recorded). */
type How = readonly [loop?: unknown, volume?: number, pan?: number, pitch?: number];

/** One that is asked for, and perhaps still being fetched; `source` once it plays. */
interface Voice {
  readonly owner: string | null;
  readonly sound: unknown;
  readonly volume: readonly [left: number, right: number];
  stopped?: boolean;
  source?: AudioBufferSourceNode;
  sides?: readonly [GainNode, GainNode];
}

export class GameAudio implements SoundSink {
  private readonly files: SoundFiles;
  private readonly lists = new Map<string, Promise<readonly string[] | null>>();
  private readonly decoded = new Map<string, Promise<Decoded | null>>();
  private readonly own = new WeakMap<Uint8Array, Promise<Decoded | null>>();
  /** The oldest first. */
  private voices: Voice[] = [];
  private ctx: AudioContext | null = null;
  /** The browser has no sound to give: the game goes on without. */
  private refused = false;
  private held = false;
  private muted = false;

  constructor(manifest: SoundFolders, private readonly shortName: (toy: string) => Promise<string | null>, private on = true, private readonly fixes: Fixes = APP_FIXES,
    private readonly ownTune: (file: string) => Promise<Uint8Array | undefined> = async () => undefined, /** The game's files. */ private readonly fetchBuf: (path: string) => Promise<ArrayBuffer> = fromData) { this.files = new SoundFiles(manifest); }

  /** Call from an input event. */
  unlock(): void {
    if (!this.on) return;
    if (!this.ctx && !this.refused) {
      try { this.ctx = new AudioContext(); }
      catch (e) { this.refused = true; console.warn('no sounds in this browser:', e); }
    }
    this.sync();
  }

  get enabled(): boolean { return this.on; }
  set enabled(on: boolean) {
    this.on = on;
    if (on) this.unlock(); else this.stopAll();
  }

  /** While the game stands still its sounds do too. */
  hold(held: boolean): void { this.held = held; this.sync(); }

  private sync(): void {
    if (!this.ctx) return;
    if (this.held && this.ctx.state === 'running') void this.ctx.suspend();
    else if (!this.held && this.ctx.state !== 'running') void this.ctx.resume().then(() => { if (this.held) this.sync(); }, () => {});
  }

  handle(room: unknown, events: readonly unknown[]): void {
    for (const event of events as readonly GameEvent[]) {
      const [, , what, more] = event, who = madeBy(event);
      if (isSound(what)) this.start(room as Room, event);
      else if (what === 'sound_stop') this.stop((v) => v.owner === who && v.sound === more[0]);
      else if (what === 'sound_stop_mine' || what === 'freed') this.stop((v) => v.owner === who);
      else if (what === 'sound_stop_all' || what === 'XSoundStopAll') this.stopAll();
      else if (what === 'XSoundMuteAll') this.mute(!!more[0]);
    }
  }
  stopAll(): void { this.stop(() => true); }

  // ---------------------------------------------------------------- one sound

  private start(room: Room, event: GameEvent): void {
    const { ctx } = this, [, , what, [sound, ...more]] = event, who = madeBy(event), how = what === 'sound_global' || what === OF_OWN_SCENE ? [] : more as unknown as How;
    if (!this.on || !ctx) return;
    const [loop = false, volume = FULL_VOLUME, pan = 0, pitch = 0] = how, quieter = (volume - FULL_VOLUME) * QUIETER, aside = Math.trunc(pan ** 3 / TO_ONE_SIDE);
    const voice: Voice = { owner: who, sound, volume: [share(quieter - Math.max(aside, 0)), share(quieter + Math.min(aside, 0))] };
    const file = what === OF_OWN_SCENE ? this.ownSound(ctx, room.user?.plan?.sounds.get(sound as string))
      : (what === 'sound_file' ? Promise.resolve(sound as string) : this.pathOf(bankFor(room, who, what), sound as number)).then((p) => (p ? this.fetch(ctx, p) : null));
    this.voices.push(voice);
    void file.catch(() => null).then((d) => {
      if (d && !voice.stopped) this.play(ctx, voice, d, !!loop, pitch * HERTZ); else this.forget(voice);
    });
  }
  private play(ctx: AudioContext, voice: Voice, { buffer, rate }: Decoded, loop: boolean, speed: number): void {
    const playing = this.voices.filter((v) => v.source);
    if (playing.length >= MOST) this.stop((v) => v === playing[0]);
    const source = voice.source = ctx.createBufferSource(), sides = voice.sides = [ctx.createGain(), ctx.createGain()] as const, both = ctx.createChannelMerger(2);
    source.buffer = buffer;
    source.loop = loop;
    if (speed > 0) source.playbackRate.value = speed / rate;
    if (buffer.numberOfChannels === 1) for (const side of sides) source.connect(side);
    else {
      const apart = ctx.createChannelSplitter(2);
      source.connect(apart);
      sides.forEach((side, i) => apart.connect(side, i));
    }
    sides.forEach((side, i) => side.connect(both, 0, i));
    both.connect(ctx.destination);
    this.setVolume(voice, voice.volume);
    if (this.muted) this.setVolume(voice, SILENT);
    source.onended = () => this.forget(voice);
    source.start();
  }

  private setVolume({ sides }: Voice, volume: Voice['volume']): void { sides?.forEach((side, i) => { side.gain.value = volume[i]!; }); }
  /** Another window has the focus. Afterwards each is as loud as before; in the original all are at their loudest (OB-350). */
  private mute(muted: boolean): void {
    this.muted = muted;
    for (const v of this.voices) this.setVolume(v, muted ? SILENT : isOn(this.fixes, 'OB-350') ? v.volume : LOUDEST);
  }

  /** Those that are still being fetched will not start. */
  private stop(which: (v: Voice) => boolean): void {
    for (const v of this.voices.filter(which)) {
      v.stopped = true;
      try { v.source?.stop(); } catch { /* it has just ended */ }
      this.forget(v);
    }
  }
  private forget(voice: Voice): void { this.voices = this.voices.filter((v) => v !== voice); }

  // ---------------------------------------------------------------- the files

  private async pathOf(list: SoundList | null | undefined, sound: number): Promise<string | null> {
    const file = !list ? null : typeof list === 'string' ? this.files.list(list) : await this.files.toyList(list, this.shortName);
    if (!file) return null;
    if (!this.lists.has(file)) this.lists.set(file, this.fetchBuf(file).then((b) => parseSoundList(new TextDecoder('latin1').decode(b))?.names ?? null, () => null));
    const name = (await this.lists.get(file)!)?.[sound];
    return name ? this.files.find(name, file.slice(0, file.lastIndexOf('/TXT/'))) : null;
  }
  /** null: the scene names it, but it is not in its file. */
  private ownSound(ctx: AudioContext, bytes: Uint8Array | undefined): Promise<Decoded | null> {
    if (!bytes) return Promise.resolve(null);
    let file = this.own.get(bytes);
    if (!file) this.own.set(bytes, file = decode(ctx, bytes.slice().buffer).catch(() => null));
    return file;
  }
  private fetch(ctx: AudioContext, path: string): Promise<Decoded | null> {
    let file = this.decoded.get(path);
    if (!file) {
      const own = path.startsWith(OWN_TUNES);
      if (own) for (const old of [...this.decoded.keys()].filter((p) => p.startsWith(OWN_TUNES)).slice(0, 1 - OWN_KEPT)) this.decoded.delete(old);
      this.decoded.set(path, file = (own ? this.decodeOwn(ctx, path.slice(OWN_TUNES.length)) : this.fetchBuf(path).then((b) => decode(ctx, b))).catch(() => null));
    }
    return file;
  }

  // ---------------------------------------------------------------- the player's own tunes

  private async decodeOwn(ctx: AudioContext, file: string): Promise<Decoded | null> {
    const bytes = await this.ownTune(file), buffer = bytes && await decodeTune(ctx, bytes);
    return buffer ? { buffer, rate: buffer.sampleRate } : null;
  }
  /** It was removed, or is called something else now. */
  forgetTune(file: string): void { this.decoded.delete(OWN_TUNES + file); }

  /** For listening to a tune while the game, and with it all of its sounds, stands still. */
  private trial: AudioContext | null = null;
  private tried: AudioBufferSourceNode | null = null;
  /** Plays it once, as the box would. Call from an input event. False: it cannot be played, or something else was asked for meanwhile. */
  listen(file: string, ended: () => void): Promise<boolean> { return this.tryOut((ctx) => this.fetch(ctx, OWN_TUNES + file), ended); }
  /** The same with a sound for a playscene that is being made. (It may still be on its way: some browsers let a page be heard only when it begins right after a click.) */
  listenTo(sound: Promise<Uint8Array>, ended: () => void): Promise<boolean> { return this.tryOut(async (ctx) => this.ownSound(ctx, await sound), ended); }
  private async tryOut(get: (ctx: AudioContext) => Promise<Decoded | null>, ended: () => void): Promise<boolean> {
    this.stopListening();
    if (!this.on) return false;
    const ctx = this.trial = new AudioContext();
    void ctx.resume().catch(() => {});
    const d = await get(ctx);
    if (this.trial !== ctx) return false;
    if (!d) { this.stopListening(); return false; }
    const source = this.tried = ctx.createBufferSource();
    source.buffer = d.buffer;
    source.connect(ctx.destination);
    source.onended = () => { if (this.trial === ctx) { this.stopListening(); ended(); } };
    source.start();
    return true;
  }
  stopListening(): void {
    const { trial, tried } = this;
    this.trial = this.tried = null;
    try { tried?.stop(); } catch { /* it has just ended */ }
    void trial?.close().catch(() => {});
  }
}

const SILENT = [0, 0] as const, LOUDEST = [1, 1] as const;

async function decode(ctx: AudioContext, file: ArrayBuffer): Promise<Decoded> {
  const info = wavInfo(file), rate = info?.rate ?? 22050, samples = decodeAdpcm(file, info);
  if (!samples) return { buffer: await ctx.decodeAudioData(file.slice(0)), rate };
  const buffer = ctx.createBuffer(1, Math.max(1, samples.length), rate), out = buffer.getChannelData(0);
  samples.forEach((n, i) => { out[i] = n / 32768; });
  return { buffer, rate };
}
