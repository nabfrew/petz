// The table of breeds and tricks against the faithful version's, in the shape its modules read.
import { describe, expect, test } from 'vitest';
import { BREED_INIT, TRICK_TABLES } from '@/sim/pet/breedinit';
import { BREEDS } from '@/sim/looks/breeds';
import { haveData } from '../helpers/port';
import { dataFile } from '../helpers/files';

test('there are eleven breeds of each kind, and Bunny and Pig are neither for other pets', () => {
  const names = Object.keys(BREEDS);
  expect([names.filter((n) => n.startsWith('Catz/')).length, names.filter((n) => n.startsWith('Dogz/')).length]).toEqual([11, 11]);
  expect(names.filter((n) => BREEDS[n]!.odd)).toEqual(['Catz/Bunny', 'Dogz/Pig']);
});

test.skipIf(!haveData)('each breed has the number that genes know it by', async () => {
  const { Downloads } = await import('@port/shell.js');
  const { petz } = await Downloads.load({ fetchBuf: async (p: string) => dataFile(p), fetchJson: async (p: string) => JSON.parse(new TextDecoder().decode(dataFile(p))) }, 2);
  expect(Object.fromEntries(Object.entries(BREEDS).map(([name, { id }]) => [name, id]))).toEqual(Object.fromEntries(petz.map((d: any) => [d.module, d.id])));
});

describe('the faithful version\'s modules find what they look for', () => {
  test('about breeds', async () => {
    const port = (await import('@port/breedinit.js')).BREED_INIT as Record<string, any>;
    expect(Object.keys(BREED_INIT)).toEqual(Object.keys(port));
    for (const [name, its] of Object.entries(port)) {
      const ours = BREED_INIT[name]!, own = (scp: string[]): boolean => scp[1]!.toLowerCase() === its.initPet.scp[1].toLowerCase();
      expect([ours.initPet.female, ours.breedFrames, ours.icons, ours.isCatz, ours.isDogz, ours.postureLayer, ours.goals], name)
        .toEqual([its.initPet.female, its.breedFrames, its.icons, its.isCatz, its.isDogz, its.postureLayer ?? 0, its.goals]);
      // (a host's file of movements is its breed's, but the Siamese's: it names one that is not there)
      const { host } = BREEDS[name]!;
      expect(host ? !host.lacksScript : null, name).toEqual(its.initBreedSprite && own(its.initBreedSprite.scp));
      const { eyelids, thin } = BREEDS[name]!, eyes = its.eyesNormal;
      expect(eyelids === 'plain' ? null : eyelids === 'random' ? 'rand2' : [1768, 1584, 2136, 1952].map((place, i) => [place, eyelids[i >> 1]]), name)
        .toEqual(eyes?.aim ?? eyes);
      expect(thin ? [2, 0] : null, name).toEqual(eyes?.bio ?? null);
    }
  });

  test('about tricks', async () => { expect(TRICK_TABLES).toEqual((await import('@port/breedinit.js')).TRICK_TABLES); });
});
