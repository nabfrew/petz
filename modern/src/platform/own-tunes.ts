// The player's own tunes as sounds. They are files from anywhere: whether one can be played is found out by trying.
import { decodeAdpcm, wavInfo } from './adpcm';

const MEGABYTE = 1024 * 1024;
/** Larger files are not taken; nor longer tunes, which need far more room once they are unpacked than as a file. */
export const LARGEST_TUNE = 16 * MEGABYTE, LONGEST_TUNE = 10 * 60;
/** The box never plays longer than 45 seconds at a time: the rest of a tune is not kept in memory. */
const PLAYED = 60;

/** Why it is not taken. */
export type TuneTrouble = 'large' | 'long' | 'unreadable';

export async function troubleWith(bytes: Uint8Array): Promise<TuneTrouble | null> {
  if (bytes.length > LARGEST_TUNE) return 'large';
  const length = await lengthOf(bytes);
  if (length !== null && length > LONGEST_TUNE) return 'long';
  try { return await decodeTune(new OfflineAudioContext(1, 1, 44100), bytes) ? null : 'unreadable'; } catch { return 'unreadable'; }
}

/** The beginning of it, as much as is ever played. */
export async function decodeTune(ctx: BaseAudioContext, bytes: Uint8Array): Promise<AudioBuffer | null> {
  const file = bytes.slice().buffer, whole = unpackedWav(ctx, file) ?? await ctx.decodeAudioData(file);
  if (!whole.length) return null;
  const most = Math.ceil(PLAYED * whole.sampleRate);
  if (whole.length <= most) return whole;
  const start = ctx.createBuffer(whole.numberOfChannels, most, whole.sampleRate);
  for (let i = 0; i < whole.numberOfChannels; i++) start.copyToChannel(whole.getChannelData(i).subarray(0, most), i);
  return start;
}

/** A .wav packed as those of the game are, which browsers do not know. Nothing in it is believed: null when it does not add up. */
function unpackedWav(ctx: BaseAudioContext, file: ArrayBuffer): AudioBuffer | null {
  try {
    if (new TextDecoder('latin1').decode(file.slice(0, 4)) !== 'RIFF') return null;
    const info = wavInfo(file);
    // (four bits a sample: a block has at most two for each of its bytes)
    if (!info || !info.align || info.perBlock < 1 || info.perBlock > 2 * info.align) return null;
    const blocks = Math.ceil(PLAYED * info.rate / info.perBlock), samples = decodeAdpcm(file, { ...info, data: [info.data[0], Math.min(info.data[1], blocks * info.align)] });
    if (!samples?.length) return null;
    const buffer = ctx.createBuffer(1, samples.length, info.rate), out = buffer.getChannelData(0);
    samples.forEach((n, i) => { out[i] = n / 32768; });
    return buffer;
  } catch { return null; }
}

/** How long it is, in seconds, without unpacking it; null when the browser does not say. */
function lengthOf(bytes: Uint8Array): Promise<number | null> {
  const PATIENCE = 2000;
  return new Promise((resolve) => {
    const url = URL.createObjectURL(new Blob([bytes.slice()])), sound = new Audio();
    const done = (length: number | null): void => { clearTimeout(timer); sound.removeAttribute('src'); URL.revokeObjectURL(url); resolve(length); };
    const timer = setTimeout(() => done(null), PATIENCE);
    sound.preload = 'metadata';
    sound.onloadedmetadata = () => done(Number.isFinite(sound.duration) ? sound.duration : null);
    sound.onerror = () => done(null);
    sound.src = url;
    sound.load();                                          // (a phone waits to be told)
  });
}
