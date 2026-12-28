// The sounds toys make: each has some of its own, and all share those of the things they are made of.
import { draws, type Draws } from '@/sim/context';
import { CURSOR, type Sprite } from '@/sim/mind/sprites';
import { middle } from './geometry';
import { Ground, surfaceAdjAt } from './place';
import { stateOf } from './state';
import type { ToyRun, ToySprite } from './types';

/** What makes a thing sound. */
export const Sound = {
  pickedUp: 0, putDown: 1, chewed: 2, slides: 3,
  /** It hits the floor or an edge. */
  hits: 4,
  /** It rolls, or is hung up. */
  used: 5,
  /** It flies past. */
  flies: 6,
  /** The cuckoo of a clock. */
  calls: 7,
  /** A cat has its claws in it, or it paints. */
  scratched: 8,
  /** A balloon. */
  inflates: 22, bursts: 23,
} as const;

/** The random numbers of a toy for one use of them. */
export const diceOf = (run: ToyRun, t: Pick<Sprite, 'id'>, use: string): Draws => draws(run as never, `toy/${t.id}/${use}`);

/** One of the toy's own sounds. */
export function playSoundIndex(run: ToyRun, t: ToySprite, index: number, loop = false, volume = 100, pan = 0, pitch = 0): void {
  run.sound(t, index, loop, volume, pan, pitch);
}

const shared = (run: ToyRun, t: ToySprite, index: number): void => run.event(t, 'sound_global', index);
/** One of `count` that follow each other, from `first` on; without a count that one, and nothing is drawn. */
const oneOf = (run: ToyRun, t: ToySprite, [first, count]: Range): number => first + (count === undefined ? 0 : diceOf(run, t, 'sounds').int(count));
type Range = readonly [first: number, count?: number];

/** The ground's part of the sound of something put down. Silent until anything at all has sounded in this session. */
export function playSurfaceContactSound(run: ToyRun, t: ToySprite): void {
  if (!(run.session ?? run).alpoSoundInit) return;
  const ground = surfaceAdjAt(run, ...middle(t.rect));
  if (ground === Ground.wet) shared(run, t, oneOf(run, t, [79, 7]));
  else if (ground === Ground.loose || ground === Ground.cloth) shared(run, t, oneOf(run, t, [72, 7]));
}

type Voice = Partial<Record<number, Range>>;
const PLASTIC: Voice = { 0: [42, 3], 1: [29, 3], 2: [10, 6], 3: [50, 8], 4: [29, 3] };
const CLOTH: Voice = { 0: [35, 4], 1: [16, 7], 2: [0, 5], 3: [48, 2], 4: [16, 7] };
const WOODEN: Voice = { 0: [45, 3], 1: [32, 3], 2: [10, 6], 3: [58, 4], 4: [32, 3] };
const METAL: Voice = { 0: [39, 3], 1: [23, 3], 2: [5, 5], 3: [50, 2], 4: [23, 3] };
/** By what a thing is made of (Stuff). */
const VOICES: Partial<Record<number, Voice>> = { 8: PLASTIC, 10: CLOTH, 17: CLOTH, 19: CLOTH, 21: CLOTH, 11: WOODEN, 12: WOODEN, 23: WOODEN, 13: METAL };
/** Of anything else. From 15 on the great moments: a photograph, an adoption, a birth, love. */
const PLAIN: Voice = { 0: [26, 2], 1: [26, 2], 2: [26, 2], 3: [48, 2], 4: [26, 2],
  15: [62], 16: [63], 17: [65, 4], 18: [64], 19: [69], 20: [70], 21: [71] };
/** These cut off all others. */
const ALONE = [17, 18];

/** The sound of a thing being handled (`kind`: Sound). stuff -1: what it is made of itself. */
export function playFoleySound(run: ToyRun, t: ToySprite, kind: number, stuff: number): void {
  (run.session ?? run).alpoSoundInit = true;
  if (kind === Sound.putDown) playSurfaceContactSound(run, t);
  const voice = VOICES[stuff === -1 ? t.vars.adj[7]! : stuff] ?? PLAIN, sound = voice[kind];
  if (!sound) return;
  if (voice === PLAIN && ALONE.includes(kind)) run.event(t, 'sound_stop_all');
  shared(run, t, oneOf(run, t, sound));
}

// ---------------------------------------------------------------- sounds of a toy's own

/** What a toy does with its own sounds (their numbers in its file) when it is handled. */
export interface OwnSound {
  /** One, or any from the first to the last. */
  readonly own: number | readonly [first: number, last: number];
  /** After that of the ground it lands on. */
  readonly onGround?: true;
  /** Only when it lands on something hard, or fast. */
  readonly ifHard?: true;
  /** Only when it lands on something hard, however fast. */
  readonly onlyHard?: true;
  /** Only in so many percent of the cases, when it is the player who has it, and before the sound of what it is made of. */
  readonly extraPercent?: number;
}
export type OwnSounds = { readonly [K in keyof typeof Sound]?: OwnSound };
const NAMES = Object.fromEntries(Object.entries(Sound).map(([name, kind]) => [kind, name])) as Record<number, keyof typeof Sound | undefined>;
const FAST = 10;

/** As playFoleySound, for a toy that has sounds of its own for some of it. */
export function playToySound(run: ToyRun, t: ToySprite, sounds: OwnSounds, kind: number, stuff: number): void {
  const name = NAMES[kind], sound = name && sounds[name];
  if (!sound) { playFoleySound(run, t, kind, stuff); return; }
  if (sound.onGround) playSurfaceContactSound(run, t);
  const heard = sound.extraPercent !== undefined ? diceOf(run, t, 'sounds').percent(sound.extraPercent) && stateOf(t).holder === CURSOR
    : !(sound.ifHard || sound.onlyHard) || surfaceAdjAt(run, ...middle(t.rect)) === Ground.plain || (!sound.onlyHard && stateOf(t).speed > FAST);
  if (heard) playSoundIndex(run, t, typeof sound.own === 'number' ? sound.own : diceOf(run, t, 'sounds').range(...sound.own));
  if (sound.extraPercent !== undefined) playFoleySound(run, t, kind, stuff);
}
