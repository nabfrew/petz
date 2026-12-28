// Every step of a pet makes a sound, by what the ground is made of, and on soft ground it leaves a print, which fades.
import { draws } from '../context';
import type { Point, Rect } from '../mind/sprites';
import { Type } from '../mind/words';
import { middle, shifted } from '../toys/geometry';
import { putInScene } from '../toys/holding';
import { SURFACE_TABLE, surfaceAt } from '../toys/place';
import { noAttributes } from '../toys/state';
import type { Io, ToyRun, ToySprite } from '../toys/types';
import type { BodyState } from './body-state';
import { loadFilmstrip, type Filmstrip } from './filmstrip';
import { getBallPoint } from './frame-rect';

/** Kinds of ground that take prints -> what those look like: dirt, grass, cloth, sand, snow. In a scene of the player's own they are numbered otherwise. */
const PRINTS: Record<number, string> = { 1: 'D1', 2: 'G1', 5: 'C1', 11: 'S1', 12: 'W1' };
const OWN_SCENE_PRINTS: Record<number, string> = { 1: 'C1', 2: 'D1', 3: 'S1', 4: 'W1' };
/** What is set down: the sounds differ. A jump ends on all four. */
const Foot = { fore: 0, hind: 1, all: 2 } as const;
type Foot = (typeof Foot)[keyof typeof Foot];
/** An animation says when a paw is set down: a bit for each of the four, the hind ones' four further on; the ball that is the paw. */
const PAWS = [[19, 6], [20, 7], [21, 8], [22, 9]] as const;
const LANDS = 27, HIND = 4;
/** Behind everything but the ground. */
const ON_THE_GROUND = -40000;
/** A number that no pet has. */
const NOBODY = 4000;

type Strips = Record<string, Filmstrip | null>;
/** What a scene has for footsteps, and what a print needs of it. */
type FootRun = ToyRun & {
  footStrips: Strips;
  feetMade?: number;
  prep(sprite: object): ToySprite;
  readonly user?: { readonly footsteps?: boolean; belowAt(x: number, y: number): { readonly sounds: readonly unknown[]; readonly foot: number }; play(run: ToyRun, sound: unknown): void } | null;
};

export const loadFootStrips = async (io: Io): Promise<Strips> =>
  Object.fromEntries(await Promise.all(Object.values(PRINTS).map(async (kind) => [kind, await loadFilmstrip(io, 'Petz_4_Rez', `FOOT_${kind}`).catch(() => null)] as const)));

function leavePrint(run: FootRun, [x, y]: Point, strip: Filmstrip): void {
  const n = run.feetMade = (run.feetMade ?? 0) + 1;
  const s = run.prep({ id: `foot:${n - 1}`, strip, away: null, frame: -1, rect: [0, 0, 0, 0], z: ON_THE_GROUND, flag: true, draw: null, zfix: null, zmode: null, stacked: false });
  delete (run.props as Record<string, unknown>)[s.id];                     // (nobody looks for it by its name)
  const player = s.player!, adj = noAttributes();
  adj[0] = Type.prop;
  Object.assign(s.vars, { adj, name: 'Foot', sid: NOBODY });
  player.cur = -1;
  player.pushGroup('FootA');
  s.frame = player.cur;
  const size: Rect = strip.bounds(strip.commentIndex('FootA')), [cx, cy] = middle(size);
  s.rect = shifted(size, x - cx, y - cy);
  s.xsDirty = s.xsWhole = true;
  run.beh[s.id] = { update(at: ToyRun, print: ToySprite): void {
    if (print.player!.empty()) { print.vars.delete = true; at.moveToCrib(print); }      // it has faded
    at.updateFilmstripAndRect(print);
  } } as never;
  run.crib.push(s);
  putInScene(run, s);
}

/** `quiet`: no print. */
export function stepOn(run: FootRun, at: Point, isDog: boolean, foot: Foot, quiet: boolean): void {
  const chance = (n: number): number => draws(run, 'footsteps').int(n);
  let print: string | undefined;
  if (run.user) {
    if (!run.user.footsteps) return;
    const { sounds, foot: kind } = run.user.belowAt(...at);
    if (sounds.length) run.user.play(run, sounds[chance(sounds.length)]);
    print = OWN_SCENE_PRINTS[kind];
  } else {
    if (!run.surface) return;
    const kind = surfaceAt(run, ...at);
    // ten of each: of cats and dogs, for their fore and hind paws and jumps, for four grounds
    run.sound(null as never, chance(10) + 10 * (SURFACE_TABLE[kind]! + 4 * (foot + 3 * (isDog ? 1 : 0))), false, 100, 0, 0);
    print = PRINTS[kind];
  }
  const strip = foot === Foot.all || quiet || print === undefined ? null : run.footStrips[print];
  if (strip) leavePrint(run, at, strip);
}

/** Whoever walks: a pet, a mouse, a toy with a body. */
interface Walker { readonly s: { rect: Rect }; readonly xb: Parameters<typeof getBallPoint>[0]; readonly vm: { readonly nbs: BodyState }; mapFromUBall(n: number): number }

/** `cues`: what the animation says in this frame. `prints`: it may leave some. */
export function takeSteps(run: FootRun, who: Walker, cues: number, isDog = false, prints = false): void {
  const says = (bit: number): boolean => ((cues >>> bit) & 1) !== 0;
  for (const [bit, paw] of PAWS) if (says(bit) || says(bit + HIND)) {
    stepOn(run, getBallPoint(who.xb, who.vm.nbs, who.s.rect, who.mapFromUBall(paw)) as Point, isDog, says(bit) ? Foot.fore : Foot.hind, !prints);
  }
  if (says(LANDS)) stepOn(run, [middle(who.s.rect)[0], who.s.rect[3]], isDog, Foot.all, !prints);
}
