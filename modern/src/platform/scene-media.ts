// Pictures and sounds for a playscene that is being made, from files of any kind that the browser can read. They go into
// the scene in the form that the original's game reads too: .bmp and .wav.
import { asIcon, fromTrueColours, hasClear, ICON, iconOf, pictureFile, readOwnPicture, withClearCorner, type TrueColours } from '@/sim/rooms/own-pictures';
import { decodeAdpcm, wavInfo } from './adpcm';

const MB = 1024 * 1024;
export const LARGEST_PICTURE = 60 * MB, LARGEST_SOUND = 16 * MB, LONGEST_SOUND = 60;
/** The game's screen: a larger picture is made smaller until it just covers it. */
const SCREEN = [1024, 768] as const;
/** (Of a very long or high one something is lost in the other direction then.) */
const LONGEST_SIDE = 3072;

/** null: no picture that this browser can read. */
export async function sceneBackground(file: Uint8Array): Promise<{ readonly bytes: Uint8Array; readonly covers: boolean } | null> {
  const known = readOwnPicture(file), covers = (w: number, h: number): boolean => w >= SCREEN[0] && h >= SCREEN[1];
  if (known && !(known.w > SCREEN[0] && known.h > SCREEN[1])) return { bytes: file, covers: covers(known.w, known.h) };
  const picture = await opened(file);
  if (!picture) return known ? { bytes: file, covers: true } : null;
  try {
    const { width: w, height: h } = picture, scale = Math.min(1, Math.max(SCREEN[0] / w, SCREEN[1] / h), LONGEST_SIDE / Math.max(w, h));
    const [wide, high] = [w, h].map((n) => Math.max(1, Math.round(n * scale))) as [number, number], drawn = drawnAt(picture, wide, high);
    return drawn && { bytes: pictureFile(drawn), covers: covers(wide, high) };
  } finally { picture.close(); }
}

/**
 * Pictures that follow each other, in front of the background: no larger than the screen. `clear`: they had clear parts, and
 * the colour of the upper left corner of each stands for those now. A number: that one of the files is no picture.
 */
export async function scenePictures(files: readonly Uint8Array[]): Promise<{ readonly frames: readonly Uint8Array[]; readonly clear: boolean } | number> {
  const read: (Uint8Array | TrueColours)[] = [];
  for (const [i, file] of files.entries()) {
    const known = readOwnPicture(file);
    if (known && known.w <= SCREEN[0] && known.h <= SCREEN[1]) { read.push(file); continue; }
    const picture = await opened(file);
    if (!picture) return i;
    try {
      const { width: w, height: h } = picture, scale = Math.min(1, SCREEN[0] / w, SCREEN[1] / h), drawn = drawnAt(picture, Math.max(1, Math.round(w * scale)), Math.max(1, Math.round(h * scale)), null);
      if (!drawn) return i;
      read.push(drawn);
    } finally { picture.close(); }
  }
  const clear = read.some((q) => !(q instanceof Uint8Array) && hasClear(q));
  return { frames: read.map((q) => (q instanceof Uint8Array ? q : pictureFile(clear ? withClearCorner(q) : q))), clear };
}

/** The small one, as a scene has it. */
export async function sceneIcon(file: Uint8Array): Promise<Uint8Array | null> {
  const known = readOwnPicture(file);
  if (known && known.w <= ICON && known.h <= ICON) return asIcon(file);
  const picture = await opened(file);
  try { const drawn = picture && drawnAt(picture, ICON, ICON); return drawn && iconOf(fromTrueColours(drawn)); } finally { picture?.close(); }
}
export function iconOfCanvas(picture: HTMLCanvasElement): Uint8Array | null {
  const drawn = drawnAt(picture, ICON, ICON);
  return drawn && iconOf(fromTrueColours(drawn));
}

const opened = (file: Uint8Array): Promise<ImageBitmap | null> => createImageBitmap(new Blob([file.slice()])).catch(() => null);
/** What is clear is white, or stays clear. */
function drawnAt(picture: CanvasImageSource, w: number, h: number, ground: string | null = '#fff'): TrueColours | null {
  const canvas = Object.assign(document.createElement('canvas'), { width: w, height: h }), to = canvas.getContext('2d');
  if (!to) return null;
  if (ground) { to.fillStyle = ground; to.fillRect(0, 0, w, h); }
  to.imageSmoothingQuality = 'high';
  to.drawImage(picture, 0, 0, w, h);
  return { w, h, rgba: to.getImageData(0, 0, w, h).data };
}

// ---------------------------------------------------------------- sounds

export type SoundTrouble = 'large' | 'long' | 'unreadable';
const RATE = 22050, PCM = 1;

/** A .wav that the game knows stays as it is; others become one, as most of the game's are: one channel of 16 bits. */
export async function sceneSound(file: Uint8Array): Promise<Uint8Array | SoundTrouble> {
  if (file.length > LARGEST_SOUND) return 'large';
  const asIs = lengthOfWav(file);
  if (asIs !== null) return asIs > LONGEST_SOUND ? 'long' : file;
  try {
    const sound = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(file.slice().buffer);
    if (sound.duration > LONGEST_SOUND) return 'long';
    if (!sound.length) return 'unreadable';
    const ctx = new OfflineAudioContext(1, sound.length, RATE), source = ctx.createBufferSource();
    source.buffer = sound;
    source.connect(ctx.destination);
    source.start();
    return wavOf((await ctx.startRendering()).getChannelData(0), RATE);
  } catch { return 'unreadable'; }
}

/** In seconds; null: it is none, or one of a kind that the original might not play. */
export function lengthOfWav(file: Uint8Array): number | null {
  if (String.fromCharCode(...file.subarray(0, 4), ...file.subarray(8, 12)) !== 'RIFFWAVE') return null;
  try {
    const buffer = file.slice().buffer, info = wavInfo(buffer);
    if (!info || !info.rate || !info.align) return null;
    if (info.tag === PCM) return info.data[1] / info.align / info.rate;
    if (info.perBlock < 1 || info.perBlock > 2 * info.align) return null;
    const samples = decodeAdpcm(buffer, info);
    return samples && samples.length / info.rate;
  } catch { return null; }
}

export function wavOf(samples: Float32Array, rate: number): Uint8Array {
  const HEAD = 44, file = new Uint8Array(HEAD + 2 * samples.length), view = new DataView(file.buffer);
  const word = (at: number, w: string): void => file.set([...w].map((c) => c.charCodeAt(0)), at);
  word(0, 'RIFF'); word(8, 'WAVEfmt '); word(36, 'data');
  for (const [at, n] of [[4, file.length - 8], [16, 16], [24, rate], [28, 2 * rate], [40, 2 * samples.length]] as const) view.setUint32(at, n, true);
  for (const [at, n] of [[20, PCM], [22, 1], [32, 2], [34, 16]] as const) view.setUint16(at, n, true);
  samples.forEach((v, i) => view.setInt16(HEAD + 2 * i, Math.max(-32768, Math.min(32767, Math.round(v * 32767))), true));
  return file;
}
