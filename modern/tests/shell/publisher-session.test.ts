// What the Petz Publisher gets from a running game: its pets, as files for a page and for the plug-in of 1999.
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import '@port/petbrain.js';
import * as PortPublish from '@port/publishweb.js';
import { readPly, writePly } from '@/core/publisher/ply';
import { PUBLISHER, PUBLISHER_TOO } from '@/engine/menus';
import { nodeData } from '@play/node-data';
import { bmpPicture } from '@/engine/pictures';

import { FileMap } from '@/platform/storage';
import { readFile } from '@/sim/files/household-files';
import { pictureFile } from '@/sim/rooms/own-pictures';
import { haveData } from '../helpers/port';
import { startSession } from '../helpers/session';


const BRING = 20039, SAMPLE = 'public/data/Templates/Golden_Live/_preview_/Scrappy.ply';

test.skipIf(!haveData)('a pet comes from a page of 1999, and goes into one', async () => {
  const files = { pets: new FileMap(), photos: new FileMap(), pictures: new FileMap(), unreadable: new FileMap(), older: new FileMap() }, t = await startSession({ files } as never), { s, ob } = t;
  const sample = new Uint8Array(readFileSync(SAMPLE)), of1999 = readPly(sample)!;
  expect(s.command(BRING)).toBe(true);
  const asked: any[] = [];
  while (ob.ui) {
    const { ui } = ob;
    asked.push(ui.kind === 'files' ? ui.accept : ui.id ?? ui.text ?? ui.kind);
    s.answer(ui.kind === 'files' ? [{ name: 'anything.ply', bytes: writePly([of1999[0]!, of1999.at(-1)!, ...of1999]) }] : ui.kind === 'wait' ? await ui.until : ui.id === 189 ? 'Player' : ui.id === 171 ? 1207 : true);
  }
  expect(asked).toContain('.pet,.ply');
  const [pet] = s.petsToPublish();
  expect(s.petsToPublish()).toHaveLength(1);
  expect(pet).toMatchObject({ name: 'Scrappy', isDog: true, hasYoung: false });
  expect(pet!.portrait).not.toBeNull();

  const wall = of1999.at(-1)![1], page = s.petForPage('Scrappy'), ply = readPly(await s.plyWith('Scrappy', page, wall))!;
  expect(ply[0]![0]).toBe('Scrappy.pet');
  expect(ply.at(-1)).toEqual(['wallpaper', wall]);
  // the same clothes with it as the faithful version has (those of the sample are among the plug-in's own by now)
  const data = nodeData(), manifest = await data.fetchJson('manifest.json'), strings = new TextDecoder().decode(await data.fetchBuf('Publisher/STRING/4.txt'));
  const own = strings.split(/\r?\n/).find((l) => l.startsWith('55\t'))!.slice(3).split('\\n');
  expect(ply.slice(1, -1)).toEqual(await PortPublish.garments({ ...data, manifest }, own, ply[0]![1]));
  expect((await PortPublish.garments({ ...data, manifest }, [], ply[0]![1])).length).toBe(3);
  // and it is the pet that came
  const looks = (file: Uint8Array): unknown => readFile(file, ob.geneticsLib, ob.pal).petzinfo.genome;
  expect(looks(ply[0]![1])).toEqual(looks(of1999[0]![1]));
  expect(s.readPly(await s.plyWith('Scrappy', page, null))).toMatchObject({ name: 'Scrappy', wallpaper: null });
  expect(() => s.petForPage('Nobody')).toThrow();

  // wallpapers: one of 256 colours stays, others get the game's colours
  expect(s.wallpaperFile(wall)).toBe(wall);
  const made = s.wallpaperFile(pictureFile({ w: 3, h: 2, rgba: new Uint8Array(24).fill(255) }))!;
  expect(bmpPicture(made.slice().buffer)).toMatchObject({ w: 3, h: 2 });
  expect(s.wallpaperFile(Uint8Array.of(1, 2, 3))).toBeNull();
  for (const id of [PUBLISHER, PUBLISHER_TOO]) expect(s.command(id)).toBe(false);
}, 180_000);
