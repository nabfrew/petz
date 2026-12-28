// Clothes without a scene, with the names of the faithful version's module.
import { loadGarment, kitOf, type Kit } from '@/sim/clothes/wardrobe';
import { Outfit, ballsChanged, type Wearer } from '@/sim/clothes/outfit';
import { labelOf } from '@/sim/clothes/labels';

export const loadClothesKit = loadGarment;
export const initFromFile = (kit: Kit, _type: number, kind: number) => kit.for(kind);
/** Puts on the first of each garment. */
export function dressForTest({ drawer }: { drawer: Wearer }, names: string[]): void {
  for (const name of names) {
    const kit = kitOf(name)!, garment = kit.for(drawer.L.species)[0]!;
    Outfit.of(drawer.L).addTo(garment, labelOf(kit, garment), drawer);
    ballsChanged(drawer);
  }
}
