// The strips of what comes with a toy (a treat, a seed, a mist): they lie among the files of the toy.
import { loadFilmstrip, type Filmstrip } from '@/sim/body/filmstrip';
import type { FilmPlayer, Io, ToyRun, ToySprite } from './types';

const strips = new Map<string, Filmstrip>();

/** Before the scene can make one: its code has no time to wait for files. */
export async function preloadStrip(io: Io, toy: string, name: string): Promise<void> {
  const key = `${toy}/${name}`;
  if (!strips.has(key)) strips.set(key, await loadFilmstrip(io, `Toyz/${toy.replaceAll(' ', '_')}`, name));
}

export const stripOf = (toy: string, name: string): Filmstrip => strips.get(`${toy}/${name}`)!;

/** Of two strips of one toy, for its left side and its right, it shows this. */
export function showFilm(t: ToySprite, film: FilmPlayer): void {
  t.player = film;
  t.strip = film.strip;
  t.frame = film.cur;
}
/** The film of another strip, which `t` shows from now on. */
export function filmOf(run: ToyRun, t: ToySprite, name: string): FilmPlayer { wearStrip(run, t, name); return t.player!; }

/** It looks like that, and on a shelf like `away`, if it can be there. */
export function wearStrip(run: ToyRun, t: ToySprite, name: string, away: string | null = null): void {
  t.strip = stripOf(t.toy, name);
  t.away = away === null ? null : stripOf(t.toy, away);
  run.newPlayer(t);
  t.player!.cur = 0;
  t.frame = 0;
}
