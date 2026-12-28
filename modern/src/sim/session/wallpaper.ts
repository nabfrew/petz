// The Playpen's wallpaper: a small picture the player has picked in the options, over and over.
import { readTexture, type TextureFile } from '../draw/textures';
import type { Scene } from '../scene/scene';
import { H, W } from '../stage/size';
import type { Game } from './game';
import { byName } from './installed';
import { textOf } from './words';

/** The name of the game's own, which is not among the files. */
const LOGO = 7002, LOGO_FILE = 'Petz_4/BITMAP/508.bmp';

/** The picture that is loaded. */
export interface Wallpaper { readonly name: string; readonly picture: TextureFile }

export const loadWallpaperNames = async (io: { fetchJson(path: string): Promise<unknown> }): Promise<string[]> =>
  Object.keys(await io.fetchJson('shell/wallpaper.json') as object).sort(byName);
/** All to choose from, the game's own last. */
export const wallpapers = (game: Game): string[] => [...game.wallpaperNames, textOf(game, LOGO)];

/** Loads the one that is picked, so that it is there when it is wanted. */
export async function loadWallpaper(game: Game): Promise<void> {
  const name: string = game.shl.wallpaper;
  if (game.wallpaper?.name === name) return;
  const file = await game.io.fetchBuf(game.wallpaperNames.includes(name) ? `Wallpaper/${encodeURIComponent(name)}` : LOGO_FILE);
  game.wallpaper = { name, picture: readTexture(file, game.pal, game.itable) };
}

/** From the upper left corner on. */
export function spread({ img, w, h }: TextureFile): Uint8Array {
  const wall = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0, row = (y % h) * w; x < W; x++) wall[y * W + x] = img[row + x % w]!;
  return wall;
}

/** Puts it behind the scene. False: it is still being loaded, and comes when it is there. */
export function hangWallpaper(game: Game, run: Scene): boolean {
  const { name = null, picture } = game.wallpaper ?? {}, wanted: string = game.shl.wallpaper;
  if (name !== wanted) {
    void loadWallpaper(game).then(() => { if (game.run === run && game.shl.wallpaper === wanted) run.user!.loadBackground(run); });
    return false;
  }
  // (one that is not there any more: from now on it is the game's own)
  if (!game.wallpaperNames.includes(wanted)) game.wallpaper = { name: game.shl.wallpaper = textOf(game, LOGO), picture: picture! };
  run.bg = spread(picture!);
  return true;
}
