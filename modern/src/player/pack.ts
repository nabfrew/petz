// Which of the game's files go with a pet: the pet is brought to life once, and whatever is asked for on the way is what a
// page needs, with all the sounds that it, its toys and the hand can make.
//
// This has to be in a worker or a page of its own (pack-worker.ts): the engine keeps the size of its window for all sessions at once.
import type { Pace } from '@/core/pace';
import { SoundFiles, parseSoundList } from '@/platform/sound-files';
import { toyBase } from '@/sim/stage/scene-file';
import { ABOUT, PET, WALLPAPER, type About } from './archive';
import { isNeverHeard, withoutUnseen } from './left-out';
import { LivePet, toysFor } from './live-pet';

export interface PackOptions { readonly name: string; readonly pet: Uint8Array; readonly wallpaper: Uint8Array | null; readonly size: readonly [number, number]; readonly pace: Pace }

const HAND = ['Petz_4_Rez/SOUNDS_GLOBAL', 'Petz_4_Rez/SOUNDS_CURSOR'], POINTERS = 'cursors.json', MANIFEST = 'manifest.json';

/** `fetchBuf`: from the game's data. */
export async function filesForPet(fetchBuf: (path: string) => Promise<ArrayBuffer>, { name, pet, wallpaper, size, pace }: PackOptions): Promise<Map<string, Uint8Array>> {
  const about: About = { name, pace }, files = new Map([[ABOUT, new TextEncoder().encode(JSON.stringify(about))], [PET, pet]]);
  if (wallpaper) files.set(WALLPAPER, wallpaper);
  const recorded = async (path: string): Promise<ArrayBuffer> => {
    const bytes = await fetchBuf(path);
    files.set(decodeURIComponent(path), new Uint8Array(bytes));
    return bytes;
  };
  const manifest = JSON.parse(new TextDecoder().decode(await recorded(MANIFEST))) as Record<string, string[]>;
  let trouble: unknown = null;
  const live = await LivePet.start({ fetchBuf: recorded, manifest }, { size, pet, wallpaper, seed: 1, pace, onError: (e) => { trouble ??= e; } });
  const sounds = new SoundFiles(manifest), io = { fetchBuf: recorded, manifest }, toys = toysFor(live.isDog, manifest).map((toy) => sounds.toyList({ toy, cls: 0 }, (n) => toyBase(io as never, n)));
  const lists = [...[...HAND, live.sounds].map((key) => sounds.list(key)), ...await Promise.all(toys)].flatMap((list) => list ?? []);
  await Promise.all([recorded(POINTERS), ...lists.map(async (list) => {
    const names = parseSoundList(new TextDecoder('latin1').decode(await recorded(list)))?.names ?? [], folder = list.slice(0, list.lastIndexOf('/TXT/'));
    await Promise.all([...new Set(names.flatMap((n) => sounds.find(n, folder) ?? []))].filter((path) => !isNeverHeard(path)).map(recorded));
  })]);
  // (it looks far ahead: whatever still comes is there soon)
  for (let i = 0; i < 100; i++) live.frame();
  await new Promise((go) => { setTimeout(go, 0); });
  if (trouble) throw trouble;
  return new Map([...files].map(([path, bytes]) => [path, withoutUnseen(path, bytes)] as const).sort(([a], [b]) => (a < b ? -1 : 1)));
}
