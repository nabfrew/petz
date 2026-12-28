// Scenes as the Playscene Editor writes them, for tests. What is in them is made up and drawn here: two that the faithful version's
// tests have too (tools/fixtures_menus.py), and one that has what was found in files of players.
import { DONE, FILE_MARK, MADE_BY, MORE, SCENE_VERSIONS, SOUND_FOLDER } from '@/sim/files/scene-file';
import type { Point } from '@/sim/mind/sprites';

export interface MadeGround { readonly foot: number; readonly hole: number; readonly bounce: number; readonly sounds?: readonly string[] }
interface MadeLine { readonly points: readonly Point[] }
export interface MadeScene {
  /** The first is what is said when nothing is. */
  readonly by?: '4.0' | '4.2';
  /** Filled up with zeros to this size, as 4.2 does. */
  readonly size?: number;
  readonly icon?: Uint8Array;
  readonly iconFile?: string;
  readonly number: number;
  readonly maker?: string;
  readonly about?: string;
  readonly background: string;
  readonly layout: number;
  readonly picture: Uint8Array | null;
  readonly ground: MadeGround;
  readonly horizon: readonly Point[];
  readonly ledges?: readonly (readonly Point[])[];
  readonly holes?: readonly (readonly Point[])[];
  readonly below?: readonly (MadeGround & MadeLine)[];
  readonly above?: readonly (readonly Point[])[];
  readonly switches?: readonly (MadeLine & { readonly clear: number; readonly sounds: readonly string[]; readonly kind: number;
    readonly picture?: { readonly rect: readonly number[]; readonly speed: number; readonly names: readonly string[]; readonly frames: readonly Uint8Array[] } })[];
  readonly passers?: readonly (MadeLine & { readonly speed: number; readonly pause: number; readonly way: number; readonly pace: number; readonly backAndForth: boolean; readonly clear: number; readonly frames: readonly Uint8Array[] })[];
  readonly timed?: readonly (readonly string[])[];
  readonly rates?: readonly number[];
  readonly sounds?: Readonly<Record<string, Uint8Array>>;
  /** What only the Editor asks for has something in it everywhere, no two of them the same. */
  readonly full?: boolean;
}

/** (By itself, without scene-writer.ts, which is tested against it.) */
export function writeScene(s: MadeScene): Uint8Array {
  let next = 10;
  const some = (else_ = 0): number => (s.full ? ++next : else_), named = (else_: string): string => (s.full ? `n${++next}` : else_);
  const out: number[] = [];
  const bytes = (...b: number[]): void => { for (const n of b) out.push(n & 0xff); };
  const number = (...all: number[]): void => { for (const n of all) bytes(n, n >> 8, n >> 16, n >> 24); };
  const text = (t: string): void => { number(t.length); bytes(...[...t].map((c) => c.charCodeAt(0))); };
  const texts = (all: readonly string[]): void => { number(all.length); all.forEach(text); };
  const file = (f: Uint8Array): void => { number(FILE_MARK, f.length); for (const b of f) out.push(b); };
  const files = (all: readonly Uint8Array[]): void => { number(all.length); all.forEach(file); };
  const line = (points: readonly Point[]): void => { number(points.length); for (const p of points) number(...p); bytes(some()); };
  const ground = (g: MadeGround): void => { number(g.foot, g.hole); bytes(some(), some()); number(g.bounce); texts(g.sounds ?? []); };
  const list = <T>(all: readonly T[] | undefined, one: (item: T) => void): void => { number(all?.length ?? 0); all?.forEach(one); };

  number(SCENE_VERSIONS[s.by ?? '4.0']); text(MADE_BY); bytes(some()); text('Made up'); text(s.maker ?? '');
  const icon = s.icon ?? (s.full ? disc(32, 32, 3).slice(14) : null);
  bytes(icon ? 1 : 0);
  if (icon) file(icon);
  text(s.about ?? ''); text(named('')); number(s.number);
  bytes(some(1)); text(s.iconFile ?? named('')); text(s.background); ground(s.ground); bytes(some(), some()); number(s.layout);
  line(s.horizon); list(s.ledges, line); list(s.holes, line);
  list(s.below, (q) => { ground(q); line(q.points); });
  list(s.above, (q) => { bytes(some(1), some(2)); line(q); });
  list(s.switches, (q) => {
    line(q.points); number(q.clear); texts(q.sounds); number(q.kind); bytes(q.picture ? 1 : 0);
    if (q.picture) { number(...q.picture.rect, q.picture.speed); texts(q.picture.names); files(q.picture.frames); }
  });
  list(s.passers, (q) => { line(q.points); number(q.speed, q.pause, q.way); texts(s.full ? [named(''), named('')] : []); number(q.pace); bytes(q.backAndForth ? 1 : 0); number(q.clear); files(q.frames); });
  for (let i = 0; i < 4; i++) texts(s.timed?.[i] ?? []);
  number(...(s.rates ?? [0, 0, 0, 0]));
  bytes(s.picture ? 1 : 0);
  if (s.picture) file(s.picture);
  for (const [name, sound] of Object.entries(s.sounds ?? {})) { text(MORE); text(SOUND_FOLDER + name); file(sound); }
  text(DONE);
  const whole = new Uint8Array(Math.max(out.length, s.size ?? 0));
  whole.set(out);
  return whole;
}

// ---------------------------------------------------------------- pictures and sounds

const COLOURS = [[255, 0, 255], [40, 140, 60], [90, 180, 240], [200, 60, 40], [240, 220, 60], [255, 255, 255], [0, 0, 0], [120, 80, 40]];

/** A picture file; `bits`: with a palette, or in true colours. */
export function bmp(w: number, h: number, colour: (x: number, y: number) => number, bits: 8 | 24 = 8): Uint8Array {
  const from = bits === 8 ? 54 + 1024 : 54, row = (w * bits + 31 >> 5) * 4, file = new Uint8Array(from + row * h), view = new DataView(file.buffer);
  file.set([0x42, 0x4d]);
  view.setUint32(2, file.length, true);
  view.setUint32(10, from, true);
  [40, w, h].forEach((v, i) => view.setInt32(14 + 4 * i, v, true));
  view.setUint16(26, 1, true);
  view.setUint16(28, bits, true);
  view.setUint32(34, row * h, true);
  if (bits === 8) COLOURS.forEach(([r, g, b], i) => file.set([b!, g!, r!], 54 + 4 * i));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const c = colour(x, y), at = from + (h - 1 - y) * row;
    if (bits === 8) file[at + x] = c; else { const [r, g, b] = COLOURS[c]!; file.set([b!, g!, r!], at + 3 * x); }
  }
  return file;
}
/** A disc on the first colour. */
export const disc = (w: number, h: number, c: number): Uint8Array => bmp(w, h, (x, y) => ((2 * x - w) ** 2 * h * h + (2 * y - h) ** 2 * w * w < w * w * h * h ? c : 0));
export const box = (l: number, t: number, r: number, b: number): Point[] => [[l, t], [r, t], [r, b], [l, b], [l, t]];

export function wav(n: number): Uint8Array {
  const file = new Uint8Array(44 + n), view = new DataView(file.buffer), word = (at: number, t: string): void => file.set([...t].map((c) => c.charCodeAt(0)), at);
  word(0, 'RIFF'); word(8, 'WAVEfmt '); word(36, 'data');
  [[4, 36 + n], [16, 16], [24, 8000], [28, 8000], [40, n]].forEach(([at, v]) => view.setUint32(at!, v!, true));
  [[20, 1], [22, 1], [32, 1], [34, 8]].forEach(([at, v]) => view.setUint16(at!, v!, true));
  for (let i = 0; i < n; i++) file[44 + i] = 128 + ((i >> 3) % 2 ? 40 : -40);
  return file;
}

// ---------------------------------------------------------------- the two scenes

const PLAIN: MadeGround = { foot: 0, hole: 0, bounce: 50 };

/** Something of everything. */
export const MEADOW: MadeScene = {
  number: 7, background: 'meadow.bmp', layout: 1, ground: PLAIN, picture: bmp(100, 70, (x, y) => (y > 40 ? 1 : (x + y) % 9 ? 2 : 5)),
  horizon: [[0, 400], [500, 360], [1024, 420]], ledges: [box(600, 500, 760, 520), box(300, 450, 380, 460)], holes: [box(180, 580, 240, 640), box(900, 600, 950, 640)],
  below: [{ ...PLAIN, hole: 2, bounce: 95, points: box(400, 560, 700, 740) }, { ...PLAIN, hole: 1, bounce: 0, sounds: ['step.wav'], points: box(0, 500, 1023, 767) }],
  above: [box(0, 0, 200, 200)],
  switches: [
    { points: box(100, 100, 200, 200), clear: -2, sounds: ['ping.wav', 'gone.wav'], kind: 0, picture: { rect: [110, 110, 150, 150], speed: 80, names: ['a'], frames: [disc(40, 40, 3), disc(60, 50, 4), disc(80, 60, 7)] } },
    { points: box(700, 100, 800, 200), clear: 0xffff00ff | 0, sounds: [], kind: 1, picture: { rect: [720, 120, 760, 160], speed: 100, names: ['b', 'c'], frames: [disc(40, 40, 6), disc(50, 50, 3)] } },
    { points: box(300, 100, 400, 200).slice(0, 4), clear: -1, sounds: ['ping.wav'], kind: 2, picture: { rect: [310, 110, 350, 150], speed: 90, names: ['d'], frames: [disc(40, 40, 2), disc(40, 40, 4)] } },
    { points: box(130, 130, 160, 160), clear: 4, sounds: ['ping.wav'], kind: 0 }],
  passers: [
    { points: [[0, 300], [500, 200], [1024, 300]], speed: 99, pause: 0, way: 2, pace: 90, backAndForth: true, clear: -2, frames: [disc(30, 20, 3), disc(30, 30, 4), disc(30, 40, 6)] },
    { points: box(480, 300, 560, 380), speed: 60, pause: 0, way: 3, pace: 95, backAndForth: false, clear: -1, frames: [disc(16, 16, 7), disc(20, 20, 6)] },
    { points: [[850, 300], [950, 380]], speed: 80, pause: 5, way: 1, pace: 50, backAndForth: false, clear: -2, frames: [disc(24, 24, 4)] },
    { points: [[10, 10], [20, 20]], speed: 80, pause: 50, way: 0, pace: 50, backAndForth: false, clear: -2, frames: [] }],
  timed: [['ping.wav', 'gone.wav'], ['ping.wav'], [], ['gone.wav']], rates: [0, 5, 62, 85], sounds: { 'ping.wav': wav(400) },
};
/** Nothing but a ground, under a picture of another shape. */
export const ROOM: MadeScene = {
  number: 8, background: 'room.bmp', layout: 0, ground: { foot: 1, hole: 3, bounce: 50 }, picture: bmp(60, 60, (x, y) => (y > 40 ? 7 : Math.trunc(x / 6) % 2 ? 4 : 5)),
  horizon: [[200, 500], [900, 520]], rates: [15, 42, 62, 85],
};
/** The small picture that 4.2 puts into a scene: without a file's head, and in colours that are not the game's. */
export const icon = (colour: (x: number, y: number) => number): Uint8Array => bmp(32, 32, colour).slice(14);
/** 16 bits, 22,050 in a second. */
export function wav16(n: number): Uint8Array {
  const file = new Uint8Array(44 + 2 * n), view = new DataView(file.buffer);
  file.set(wav(0));
  for (const [at, v] of [[4, 36 + 2 * n], [24, 22050], [28, 44100], [40, 2 * n]] as const) view.setUint32(at, v, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  for (let i = 0; i < n; i++) view.setInt16(44 + 2 * i, (i >> 5) % 2 ? 9000 : -9000, true);
  return file;
}
/** What files of players have, who made them with Petz 4.2: paths, shelves of no height and beyond the edge, a floor's line that ends before it, no mouse hole, zeros at the end. */
export const ATTIC: MadeScene = {
  by: '4.2', size: 400_000, number: -5, maker: 'Somebody', about: 'An attic with shelves.', background: 'C:\\Users\\Somebody\\Desktop\\attic.bmp', iconFile: '\\\\Mac\\Home\\Desktop\\attic small.bmp',
  layout: 0, ground: { foot: 4, hole: 0, bounce: 100 }, icon: icon((x, y) => (x > y ? 4 : 7)), picture: bmp(512, 384, (x, y) => (y > 230 ? 7 : x > 100 && x < 240 && [44, 87, 142].includes(y) ? 6 : 4)),
  horizon: [[3, 470], [571, 456], [1019, 460]], ledges: [box(218, 88, 480, 89), box(218, 174, 480, 174), box(218, 284, 480, 286), [[600, 403], [1065, 403], [1065, 374], [600, 374], [600, 403]]],
  timed: [[], [], ['Drip.wav'], []], rates: [15, 42, 62, 85], sounds: { 'Drip.wav': wav16(4410) },
};
/** As they lie in the original's folder. */
export const madeUpScenes = (): Map<string, Uint8Array> => new Map([['Made Up_Meadow.env', writeScene(MEADOW)], ['Made Up Room.env', writeScene(ROOM)]]);
