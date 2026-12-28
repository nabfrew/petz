// What a session gives the modules of the engine. They reach it as `run.session`.
import { PORT_RULES, type Fixes } from '@/core/fixes';
import { PORT_NEGLECT, type Neglect } from '@/core/neglect';
import { Rng, type RngState } from '@/core/random';

export interface SessionContext {
  /** How long a frame is, in milliseconds (src/core/pace.ts). */
  readonly frameMs: number;
  /** The deviations from the faithful version that are on (src/core/fixes.ts). */
  readonly fixes: Fixes;
  /** What becomes of pets that nobody looks after (src/core/neglect.ts). The player may change it while the game runs. */
  readonly neglect: Neglect;
  /** The files of the player's own tunes for the music box, as they are now. */
  readonly ownTunes: () => readonly string[];
  /** The session's random numbers, a stream for every user of them. */
  readonly streams: Streams;
}

/** Random numbers for one user of them, such as one pet's moods. */
export interface Draws {
  /** 0 .. n - 1 */
  int(n: number): number;
  /** lo .. hi, both included; lo, without drawing, when there is no choice. */
  range(lo: number, hi: number): number;
  /** True in p of 100 cases. */
  percent(p: number): boolean;
}

abstract class Drawer implements Draws {
  abstract int(n: number): number;
  range(lo: number, hi: number): number { return hi <= lo ? lo : lo + this.int(hi - lo + 1); }
  percent(p: number): boolean { return this.int(100) < p; }
}

class Stream extends Drawer {
  constructor(readonly rng: Rng) { super(); }
  int(n: number): number { return this.rng.int(n); }
}

export class Streams {
  private readonly open = new Map<string, Stream>();
  constructor(private readonly root: Rng) {}

  /** The stream of that name, going on where it was. Use a name of your own: 'brain/<pet>/goals'. */
  named(label: string): Draws {
    let s = this.open.get(label);
    if (!s) this.open.set(label, s = new Stream(this.root.fork(label)));
    return s;
  }

  /** For save games: every stream's state by its name. */
  state(): Record<string, RngState> { return Object.fromEntries([...this.open].map(([k, s]) => [k, s.rng.state()])); }
}

/** The session as the faithful version's modules pass it around; `rng` is the faithful version's own stream. */
export type HasSession = { readonly session?: (Partial<SessionContext> & { readonly rng?: { rand(): number } }) | null };

/**
 * The random numbers of `label` in the session that `run` belongs to. `run` is a scene, or, where a
 * module of the faithful version's hands over nothing but its random numbers, those: they know their session.
 */
export function draws(run: HasSession, label: string): Draws {
  const s = run.session;
  if (!s?.streams) throw new Error(`no session to draw '${label}' from`);
  return s.streams.named(label);
}

/** The deviations that are on in the session of `run`. */
export const fixesOf = (run: HasSession): Fixes => run.session?.fixes ?? PORT_RULES;

/** What becomes of neglected pets in the session of `run`, as things are now. */
export const neglectOf = (run: HasSession): Neglect => run.session?.neglect ?? PORT_NEGLECT;

export const newContext = (frameMs: number, fixes: Fixes, root: Rng, neglect = PORT_NEGLECT, ownTunes: () => readonly string[] = () => []): SessionContext => ({ frameMs, fixes, neglect, ownTunes, streams: new Streams(root) });
