// Clothes: what the garments' files say, and a pet that puts them on and takes them off in any order, against the faithful version's.
import { beforeAll, describe, expect, test } from 'vitest';
import { Rng } from '@/core/random';
import { nodeData } from '@play/node-data';
import type { AddGarment, FlatGarment, Garment } from '@/sim/clothes/garment';
import { dressForTest } from '../helpers/clothes';
import { dataFiles } from '../helpers/files';
import { FOR_RELEASE, haveData } from '../helpers/port';

const plain = (o: unknown): unknown => JSON.parse(JSON.stringify(o, (_k, v) => (typeof v === 'number' && Number.isNaN(v) ? 'nan' : v)));

/** A garment the way the faithful version has it. */
function asThePort(g: Garment): unknown {
  const textures = g.textures.map(({ use, art }) => (art ? [use.file, use.flag, use.solid, use.level, use.p1, use.p2] : null)), spot = ({ ball, ...s }: any): unknown => s;
  if (g.kind === 'flat') {
    const { type, balls, lines } = g as FlatGarment;
    return plain({ kind: 'flat', type, textures, lines, balls: balls.map(([ball, b]) => [ball, b.color, b.baseColor, b.outlineColor, b.fuzz, b.outlineType, b.sizeDiff, b.group, b.ballTexture, b.paintBallz.map(spot)]) });
  }
  const { type, scale, ballScale, fits, balls, lines, colourFrom, onPet } = g as AddGarment;
  return plain({ kind: 'add', type, textures, attach: [type, scale, ballScale, fits], lines, colourFrom, onPet,
    balls: balls.map((b) => [b.base, b.x, b.y, b.z, b.color, b.outlineColor, b.fuzz, b.group, b.outline, b.ballSize, b.bodyArea, b.addGroup, b.texture, b.sizeBaseBall]) });
}
function thePorts(i: any): unknown {
  const textures = i.textures.map((t: any) => t && [t.file, t.flag, t.solid, t.level, t.p1, t.p2]), lines = i.lines.map(({ idx, ...l }: any) => l);
  if (i.kind === 'flat') return plain({ kind: 'flat', type: i.type, textures, lines, balls: i.recs.map((r: any) => [r.ball, r.color, r.color2, r.outCol, r.fuzz, r.outType, r.sizeDiff, r.pgroup, r.texture, r.paint]) });
  return plain({ kind: 'add', type: i.type, textures, attach: i.attach, lines, colourFrom: i.copy_from, onPet: { balls: i.nballs, lines: i.nlines }, balls: i.balls });
}

describe.skipIf(!haveData)('clothes', () => {
  let port: any, ours: any, draw: any, oursPet: any, portPet: any, io: any, items: string[];
  beforeAll(async () => {
    await import('@engine/petbrain.js');
    await import('@port/petbrain.js');
    const d = nodeData(), [manifest, palette, exeTables] = await Promise.all(['manifest.json', 'palette.json', 'exe_tables.json'].map((f) => d.fetchJson(f)));
    io = { ...d, manifest, palette, exeTables };
    port = await import('@port/clothes.js' as string);
    ours = { ...await import('@/sim/clothes/wardrobe'), ...await import('@/sim/clothes/outfit'), ...await import('@/sim/clothes/labels'), ...await import('@/sim/clothes/dressing') };
    [oursPet, portPet, draw] = await Promise.all([import('@/sim/draw/pet-drawer'), import('@port/pet.js' as string), import('@/sim/looks/read-looks')]);
    items = dataFiles(/^Clothes\/[^/]+$/).map((f) => f.slice(8).replaceAll('_', ' '));
    for (const n of items) { await ours.loadGarment(io, n); await port.loadClothesKit(io, n); }
  }, 60_000);

  test('are read as the faithful version reads them, for cats, dogs and to lie about', async () => {
    expect(items.length).toBe(168);
    expect(draw.fixColor(0)).toBe(244);
    for (const n of items) for (const kind of [0, 1, 2]) {
      expect(ours.kitOf(n).for(kind).map(asThePort), `${n}, ${kind}`).toEqual(port.initFromFile(await port.loadClothesKit(io, n), 0, kind).map(thePorts));
    }
  });

  /** Everything about the looks that drawing goes by. */
  const looks = ({ L, xb, textures, scene }: any): unknown => plain({ balls: L.addBalls, n: [L.numAddBallz, xb.nadd, L.numAddGroups], lines: L.lineSpecs, textures: textures.map((t: any) => !!t),
    lists: ['color', 'baseColor', 'outlineColor', 'fuzz', 'group', 'outlineType', 'ballTexture', 'bodyArea', 'omit', 'textureRotate', 'sizeDiff'].map((k) => L[k].slice(0, xb.nb + L.addBalls.length)),
    spots: L.paintBallz.slice(0, xb.nb + L.addBalls.length).map((s: any[]) => s.map(({ ball, mem, scroll, ...rest }) => rest)), flags: L.clothing.flags, active: xb.addActive, scene: scene.balls.length });

  test.skipIf(!FOR_RELEASE)('put on and taken off in any order, a pet looks like the faithful version\'s, and in the end has only its own balls', async () => {
    const r = new Rng(3), files = dataFiles(/^(Catz|Dogz)\/[^/]+\/LNZ\/.*\.lnz$/i).filter((f) => !/BUNNY|ALLEY|_Alley/i.test(f));
    let worn = 0, off = 0;
    for (const file of files) {
      const seed = 1 + r.int(5000), mine = await oursPet.PetDrawer.create(io, file, { seed }), its = await portPet.PetDrawer.create(io, file, { seed });
      const outfit = ours.Outfit.of(mine.L), list = port.clothingOf(its.L), before = looks(mine), kind = mine.L.species;
      for (let i = 0; i < 14; i++) {
        if (r.int(3)) {
          const n = r.pick(items), kit = ours.kitOf(n), garments = kit.for(kind), which = r.int(garments.length);
          outfit.addTo(garments[which], ours.labelOf(kit, garments[which]), mine);
          port.addTo(list, port.initFromFile(await port.loadClothesKit(io, n), 0, kind)[which], its);
          worn++;
        } else {
          const all = outfit.all, item = all[r.int(all.length || 1)];
          if (!item) continue;
          outfit.remove(item);
          port.removeSlot(list, item.garment.type);
          off++;
        }
        ours.ballsChanged(mine);
        port.clothesAddBallzChanged(its);
        expect(looks(mine), `${file} ${seed} ${i}`).toEqual(looks(its));
      }
      expect(ours.labelsOf(outfit)).toEqual(outfit.labels.toSorted((a: any, b: any) => a.type - b.type));
      expect(ours.readLabels(port.encodeSpecs(port.saveClothingSpec(list)))).toEqual(ours.labelsOf(outfit));
      outfit.takeOffAll();
      port.takeOffAll(list);
      expect(looks(mine)).toEqual(looks(its));
      for (const item of outfit.all) outfit.remove(item);
      const now = looks(mine) as any, was = before as any;
      // (not its colours: of two garments on one ball the first to go takes the other's colour with it and leaves its own behind, as in the original)
      expect([now.balls, now.n]).toEqual([was.balls, was.n]);
      expect(now.lines.length).toBe(was.lines.length);
    }
    expect([worn > 300, off > 100]).toEqual([true, true]);
  }, 120_000);

  test.each([{ fixes: {}, clean: false }, { fixes: { 'CH-01': true }, clean: true }])('garments on the same balls come off cleanly in any order only when that is fixed: $fixes', async ({ fixes, clean }) => {
    const mine = await oursPet.PetDrawer.create(io, 'Dogz/Dalmatian/LNZ/DM.lnz', { seed: 1 }), outfit = ours.Outfit.of(mine.L), own = (looks(mine) as any), r = new Rng(5);
    mine.rng = { session: { fixes } };
    const flat = items.map((n) => ours.kitOf(n)).map((kit: any) => [kit, kit.for(mine.L.species).find((g: Garment) => g.kind === 'flat')]).filter(([, g]: any) => g);
    const overlap = flat.flatMap(([kit, a]: any, i: number) => flat.slice(i + 1).filter(([, b]: any) => a.type !== b.type && a.balls.some(([x]: any) => b.balls.some(([y]: any) => x === y))).map((other: any) => [[kit, a], other]));
    expect(overlap.length).toBeGreaterThan(0);
    const wear = ([kit, g]: any): void => { outfit.addTo(g, ours.labelOf(kit, g), mine); ours.ballsChanged(mine); };
    const colours = (): unknown => { const { lists, spots, lines, flags } = looks(mine) as any; return { lists, spots, lines, flags }; }, bare = { lists: own.lists, spots: own.spots, lines: own.lines, flags: own.flags };
    let faults = 0, wrongBelow = 0;
    for (let i = 0; i < 40; i++) {
      const [below, above] = r.pick(overlap) as any;
      wear(above);
      const alone = JSON.stringify((looks(mine) as any).lists.slice(0, 6));
      outfit.remove(outfit.all[0]);
      wear(below); wear(above);
      outfit.remove(outfit.all[0]);
      if (JSON.stringify((looks(mine) as any).lists.slice(0, 6)) !== alone) wrongBelow++;
      outfit.remove(outfit.all[0]);
      if (JSON.stringify(colours()) !== JSON.stringify(bare)) faults++;
      // and all at once
      wear(below); wear(above);
      outfit.takeOffAll();
      if (JSON.stringify(colours()) !== JSON.stringify(bare)) faults++;
      for (const item of outfit.all) outfit.remove(item);
      if (faults && !clean) break;
    }
    expect([faults > 0, wrongBelow > 0]).toEqual([!clean, !clean]);
  });

  test('an Alley Cat can put on one hat after the other: only the hat\'s balls go (OB-600: a ball of the cat\'s own goes too until the next hat)', async () => {
    const files = dataFiles(/^Catz\/Alley_Cat\/LNZ\/.*\.lnz$/i), hats = ['Blue Baseball Cap', 'Top Hat'];
    let lack = 0, cats = 0;
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) for (let seed = 1; seed <= 40; seed++) {
      const mine = await oursPet.PetDrawer.create(io, file, { seed }), its = await portPet.PetDrawer.create(io, file, { seed }), own = structuredClone(mine.L.addBalls);
      cats++;
      for (let i = 0; i < 4; i++) {
        dressForTest({ drawer: mine }, [hats[i % 2]!]);
        expect(mine.L.addBalls.slice(0, own.length)).toEqual(own);
        expect(mine.L.addBalls.every((b: any) => b.base >= 0)).toBe(true);
        for (const item of mine.L.clothing.all) mine.L.clothing.remove(item);
        ours.ballsChanged(mine);
        expect(mine.L.addBalls).toEqual(own);
      }
      port.dressForTest({ drawer: its }, [hats[0]]);
      port.removeSlot(its.L.clothing, 8);
      port.clothesAddBallzChanged(its);
      if (its.L.addBalls.length < own.length) lack++;
      port.dressForTest({ drawer: its }, [hats[1]]);
      expect(its.L.addBalls.slice(0, own.length).map((b: any) => b.base)).toEqual(own.map((b: any) => b.base));
    }
    expect([lack, cats]).toEqual([40, 160]);
  }, 120_000);
});
