// The random numbers that make fur ragged and whiskers twitch.
import { draws, type Draws, type HasSession } from '../context';

/** What the faithful version's modules hand over: its stream, which knows its session; or one of nobody's, where a body is drawn outside of any. */
export type PortRng = HasSession & { rand(): number };

export function roughness(rng: PortRng, label: string): Pick<Draws, 'int'> {
  return rng.session ? draws(rng, `drawing/${label}`) : { int: (n) => (rng.rand() >> 2) % n };
}
