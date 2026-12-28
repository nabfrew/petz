// A pet's genes and character for births and for making a pet, which hand over the session's random stream as the faithful version's
// personality.js wants it.
import { draws, type HasSession } from '@/sim/context';
import { Genome as Genes, Part, type DataValue } from '../mind/genes';
import { newPersonality, type Personality } from '../mind/character';
import { setLooksGenes, type Palette } from '../family/looks-genes';
import type { Looks } from '../looks/looks';

export { Personality } from '../mind/character';

type PortDice = HasSession & { rand(): number };

/** For births (born.js): what a child is like. */
export class Genome extends Genes {
  createSpriteAttitudes(rng: PortDice): DataValue[] { return this.express(draws(rng, 'genes'), Part.likes); }
  createBehaviorAttitudes(rng: PortDice): DataValue[] { return this.express(draws(rng, 'genes'), Part.traits); }
}

/**
 * `reseed`: some breeds' files set the faithful version's stream again when they are read. A pet that only visits (hostchar.js) has
 * no genes for its looks, but the faithful version draws a number for every colour (-1) that its fur does not have; so do we, from the faithful version's stream.
 */
export function makePersonality(breed: string | null, isDog: boolean, _seed: null, fur: number[] | null, rng: PortDice,
  looks: { classid: number; seed: number; L: Looks; pal: Palette } | null): Personality {
  return newPersonality(breed ?? '', isDog, rng, (genome) => {
    if (looks) setLooksGenes(genome, looks.classid, looks.seed, looks.L, looks.pal, draws(rng, 'genes'));
    else if (fur?.some((colour) => colour >= 0)) for (const colour of fur.slice(0, 4)) if (colour < 0) rng.rand();
  });
}
