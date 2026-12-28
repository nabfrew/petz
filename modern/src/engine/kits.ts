// The pets' assets. The engine makes a pet inside a frame, so everything a pet of a breed needs (a
// "kit": its drawing, scripts and tables) must be loaded before; a pet uses its kit up. The pool
// keeps a few of each breed ready and loads the next one in the background.
import { loadScpFor } from '@/sim/body/script-file';
import { brainTables } from '@/sim/pet/petbrain';
import { PetDrawer } from '@/sim/draw/pet-drawer';
import { colourTables, type ColourTables } from '@/sim/draw/drawer';
import { kitLnz } from '@/sim/family/kit-names';
import { breedLnz } from '@/sim/family/identity';
import { kitsOfPets } from '@/sim/family/mixed-kits';
import { loadDescribed } from '@/sim/clothes/labels';
import { BREEDS } from '@/sim/looks/breeds';
import type { BreedLibrary } from '@/sim/family/breed-library';

/** Two visitors, or two pets taken out together, can be of one breed. */
const DEPTH = 2;

interface Shelf { ready: unknown[]; loading: Set<Promise<void>> }

export class KitPool {
  private readonly shelves = new Map<string, Shelf>();
  private readonly colors: ColourTables;

  constructor(private readonly io: any, private readonly onError: (e: unknown) => void, private readonly depth = DEPTH) {
    this.colors = colourTables(io.palette);
  }

  /** Every breed that is there: with one of the two CDs it is half of them. */
  async loadBreeds(): Promise<void> {
    await Promise.all(Object.keys(BREEDS).filter((m) => this.io.manifest[`${m}/LNZ`]).map((m) => this.fill(breedLnz(this.io.manifest, m))));
  }

  /** What the stored pets need beyond that: mixed pets, unborn and newborn ones have looks of their own. */
  async loadFor(pets: ReadonlyMap<string, Uint8Array>, breeds: unknown[], library: BreedLibrary): Promise<void> {
    await Promise.all((kitsOfPets(pets, this.io.manifest, breeds as never, library) as string[]).map((n) => this.fill(n)));
  }

  /** The looks of one pet still to come. */
  load(name: string): Promise<void> { return this.fill(name); }

  /** A kit for the pet the engine is making now. */
  readonly take = (lnz: string): unknown => {
    const kit = this.shelves.get(lnz)?.ready.shift();
    if (!kit) throw new Error(`The pet "${lnz}" is not loaded yet.`);
    this.fill(lnz).catch(this.onError);
    return kit;
  };

  private async fill(lnz: string, depth = this.depth): Promise<void> {
    let s = this.shelves.get(lnz);
    if (!s) this.shelves.set(lnz, (s = { ready: [], loading: new Set() }));
    const shelf = s;
    while (shelf.ready.length + shelf.loading.size < depth) {
      const job: Promise<void> = this.make(lnz).then((k) => { shelf.ready.push(k); }).finally(() => { shelf.loading.delete(job); });
      shelf.loading.add(job);
    }
    await Promise.all(shelf.loading);                      // (those on their way already, too)
  }

  private async make(name: string): Promise<unknown> {
    const { io } = this;
    const [lnz, child] = kitLnz(name);
    const pd = await PetDrawer.create(io, lnz, { seed: 0, randSeed: 1, colors: this.colors, child });
    await loadDescribed(io, pd.adult!);
    const libs = new Map<number, ArrayBuffer>();
    await Promise.all(pd.bdtPaths().map(async ([group, path]) => { libs.set(group, await io.fetchBuf(path)); }));
    return { pd, getBdt: (g: number) => libs.get(g), scp: await loadScpFor(io, lnz, pd.xb.species), tables: await brainTables(io, lnz) };
  }
}
