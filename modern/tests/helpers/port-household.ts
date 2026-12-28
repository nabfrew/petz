// Pets of the faithful version, made and saved by the faithful version itself (its untouched modules): what players of the first versions have.
import * as PetBrain from '@port/petbrain.js';
import { Oberon } from '@port/oberon.js';
import { Registry } from '@port/shell.js';
import { buildITable, loadGamePalette } from '@port/render.js';
import { PetSprite } from '@port/petsprite.js';
import { PetDrawer, makeColorTables } from '@port/pet.js';
import { loadScpFor } from '@port/scriptvm.js';
import { breedLnz } from '@port/adoption.js';
import { deliverOffspring, litterKit } from '@port/born.js';
import { mate } from '@port/breeding.js';
import { kitLnz } from '@port/genetics.js';
import * as Clothes from '@port/clothes.js';
import * as Paint from '@port/paint.js';
import { saveAnAdoptedPet } from '@port/petmodule.js';
import * as PetInit from '@port/petinit.js';
import * as Shell from '@port/shell.js';
import * as Goals from '@port/goalmanager.js';
import { nodeData } from '@play/node-data';
import { namePortClasses } from '@play/port-names';

namePortClasses(Shell, PetInit, PetBrain, Goals);

const TOWN = 'Adoption Center', FIRST_BREED = 3000, ADOPT = 4, AGE = 8;
const NOW = Date.UTC(2000, 0, 3, 10) / 1000;

export class PortHousehold {
  private readonly kits = new Map<string, any[]>();
  private colours: unknown;
  ob: any;
  io: any;
  pal: any;

  static async start(): Promise<PortHousehold> {
    const h = new PortHousehold(), data = nodeData(), [manifest, palette, exeTables] = await Promise.all(['manifest.json', 'palette.json', 'exe_tables.json'].map((f) => data.fetchJson(f)));
    h.io = { fetchBuf: data.fetchBuf, fetchJson: data.fetchJson, manifest, palette, exeTables };
    h.pal = loadGamePalette(palette);
    h.colours = makeColorTables(palette);
    h.ob = await Oberon.create(h.io, { uptime: 17 * 4711, registry: new Registry({ 'First Time Run': 0 }), only: ['Family Room', TOWN], store: new Map(), pal: h.pal, itable: buildITable(h.pal), stage: 'dirty', now: NOW,
      kitFor: (name: string) => { const kit = h.kits.get(name)?.shift(); if (!kit) throw new Error(`nothing loaded for ${name}`); return kit; }, PetSprite });
    h.until(() => h.ob.current.name === TOWN);
    return h;
  }

  async load(name: string, n = 1): Promise<void> {
    const all = this.kits.get(name) ?? [];
    this.kits.set(name, all);
    for (; n > 0; n--) {
      const [lnz, child] = kitLnz(name), pd = await PetDrawer.create(this.io, lnz, { seed: 0, randSeed: 1, colors: this.colours, child }), groups = new Map<string, ArrayBuffer>();
      await Clothes.preloadLnzKits(this.io, pd.adult);
      for (const [g, p] of pd.bdtPaths()) groups.set(g, await this.io.fetchBuf(p));
      all.push({ pd, getBdt: (g: string) => groups.get(g), scp: await loadScpFor(this.io, lnz, pd.xb.species), tables: await PetBrain.brainTables(this.io, lnz) });
    }
  }
  until(holds: () => boolean, most = 5000): void { for (let i = 0; !holds(); i++) { if (i === most) throw new Error(`not in ${most} frames: ${holds}`); this.ob.timerFrame(); } }

  /** Two from the Adoption Center, of these modules; the first is a female and the second a male, both grown up. */
  async adopt(modules: [string, string], names: [string, string]): Promise<[any, any]> {
    const { ob } = this, board = ob.run.adpt;
    for (const [i, module] of modules.entries()) {
      await this.load(breedLnz(this.io.manifest, module), 2);
      board.pick = i;
      const b = board.loadPetz(FIRST_BREED + ob.downloads.petz.findIndex((d: any) => d.module === module), true, true);
      ob.shl.nextPetIn = 1e9;
      this.until(() => b.behindDoor === 0);
    }
    const pets = board.slots.slice(0, 2);
    ob.pushRequest(ADOPT);
    this.until(() => ob.ui !== null);
    for (const n of names) { ob.answer([n, 'Player']); ob.answer(true); }
    this.until(() => ob.current.name !== TOWN && pets.every((b: any) => !b.behindDoor));
    pets.forEach((b: any, i: number) => { b.petzinfo.female = i === 0 ? 1 : 0; b.bio[AGE].setVal(100); });
    return pets;
  }
  async dress(b: any, garments: string[]): Promise<void> {
    for (const name of garments) await Clothes.loadClothesKit(this.io, name);
    Clothes.dressForTest(b.pet, garments);
  }
  paint(b: any, fur: number, colour: number): void { Paint.setGroupColor(b.pet.drawer, fur, colour); }
  /** She is going to have a baby. */
  async conceive(mother: any, father: any): Promise<void> {
    if (!mate(mother, father)) throw new Error('they cannot');
    const kit = litterKit(this.ob, mother);
    if (kit) await this.load(kit, 2);
  }
  /** ... and has it. */
  deliver(mother: any, name: string): any {
    const { ob } = this;
    deliverOffspring(ob, mother);
    this.until(() => ob.ui !== null);
    ob.answer([name, 'Player']);
    this.until(() => ob.ui === null);
    return ob.adopted.at(-1).brain;
  }
  /** A child that goes its own way from now on. */
  growUp(mother: any, child: any, female: boolean): void {
    Object.assign(child.petzinfo, { dependent: 0, female: female ? 1 : 0 });
    child.bio[AGE].setVal(100);
    child.motherId = mother.babyId = -1;
    mother.petzinfo.baby = null;
  }
  /** Files of one of each kind: as it was adopted, dressed, painted, expecting, with a baby, mixed. */
  async everyKind(): Promise<Record<string, Uint8Array>> {
    const files: Record<string, Uint8Array> = {};
    const [mimi, tom] = await this.adopt(['Catz/Calico', 'Catz/Alley_Cat'], ['Mimi', 'Tom']);
    files.purebred = this.file(mimi);
    await this.dress(tom, ['Bowler_Hat', 'Argyle_Sweater']);
    files.dressed = this.file(tom);
    this.paint(mimi, 0, 5);
    files.painted = this.file(mimi);
    await this.conceive(mimi, tom);
    files.expecting = this.file(mimi);
    const kit = this.deliver(mimi, 'Kit');
    files.mother = this.file(mimi);
    this.growUp(mimi, kit, true);
    files.mixed = this.file(kit);
    await this.conceive(kit, tom);
    files['mixed, expecting'] = this.file(kit);
    const grandchild = this.deliver(kit, 'Third');
    files['mixed mother'] = this.file(kit);
    this.growUp(kit, grandchild, false);
    await this.dress(grandchild, ['Blue_Vest']);
    this.paint(grandchild, 1, 3);
    files['second generation, dressed and painted'] = this.file(grandchild);
    return files;
  }
  /** The file, as it is written now. */
  file(b: any): Uint8Array {
    saveAnAdoptedPet(this.ob, this.ob.adopted.find((e: any) => e.id === b.petId), true);
    return this.ob.store.get(`${this.ob.adopted.find((e: any) => e.id === b.petId).name}.pet`).slice();
  }
}
