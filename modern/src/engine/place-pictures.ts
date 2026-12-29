// The little pictures beside the places in the Go To menu. Each of the game's places has one among its files, what is no
// place (Playpen, Exit...) one in the game's own, by its name. A playscene of the player's has the icon that was given to
// it in the Playscene Editor; without one it gets the editor's.
import { ownSceneIcon } from '@/sim/session/own-scenes';
import type { Game } from '@/sim/session/game';
import type { Installed } from '@/sim/session/installed';
import { ICON, iconOf, readIcon } from '@/sim/rooms/own-pictures';
import type { MenuItem, Picture } from './menus';
import { bmpPicture } from './pictures';

type Io = { readonly manifest: Readonly<Record<string, readonly string[]>>; fetchBuf(path: string): Promise<ArrayBuffer> };

const OF_THE_GAME = 'Petz_4_Rez/BMP', IS_ICON = /^ICON_.*\.bmp$/i;
/** Hidden: the way to a far place. */
const HIDDEN = 0x20;
/** The place that is the editor in the original goes by another name in our menu. */
const EDITOR = 'Editor', OUR_NAME: Readonly<Record<string, string>> = { [EDITOR]: 'Playscene Editor' };
const NAMES = ['Custom Scenes', 'Playpen', 'Desktop', 'www.petz.com', 'Petz Publisher', 'Exit'];

export class PlacePictures {
  private readonly own = new WeakMap<Uint8Array, Picture | null>();
  private constructor(/** By what the menu says. */ private readonly byName: ReadonlyMap<string, Picture>) {}

  /** They come with everything else at the start, so that the menu has them when it opens. One that is not there is left out. */
  static async load({ manifest, fetchBuf }: Io, areas: readonly Installed[]): Promise<PlacePictures> {
    const paths = new Map<string, string>(), add = (name: string, folder: string, isIt: (file: string) => boolean): void => {
      const file = manifest[folder]?.find(isIt);
      if (file) paths.set(name, `${folder}/${file}`);
    };
    for (const { name, module, flags } of areas) if (!(flags & HIDDEN)) add(OUR_NAME[name] ?? name, `${module}/BMP`, (f) => IS_ICON.test(f));
    for (const name of NAMES) add(name, OF_THE_GAME, (f) => f.toLowerCase() === `icon_${name.replace(/[^a-z0-9]/gi, '_')}.bmp`.toLowerCase());
    const read = await Promise.all([...paths].map(async ([name, path]) => [name, await fetchBuf(path).then(bmpPicture, () => null)] as const));
    return new PlacePictures(new Map(read.flatMap(([name, picture]) => (picture ? [[name, picture]] : []))));
  }

  beside(items: readonly MenuItem[], game: Game): MenuItem[] {
    return items.map((item) => {
      const picture = item.separator ? undefined : this.byName.get(item.text);
      return { ...item, ...(picture ? { icon: picture } : {}), ...(item.sub ? { sub: this.besideOwn(item.sub, game) } : {}) };
    });
  }
  /** (Only what leads somewhere: a scene may be called like one of the game's places, or like a command.) */
  private besideOwn(items: readonly MenuItem[], game: Game): MenuItem[] {
    return items.map((item) => {
      const icon = ownSceneIcon(game, item.id);
      if (icon === undefined) return item;
      const picture = (icon && this.ofPlayer(icon, game.pal)) ?? this.byName.get(OUR_NAME[EDITOR]!);
      return picture ? { ...item, icon: picture } : item;
    });
  }

  private ofPlayer(icon: Uint8Array, palette: Game['pal']): Picture | null {
    let known = this.own.get(icon);
    if (known === undefined) this.own.set(icon, known = shown(icon, palette));
    return known;
  }
}

/** Nothing in a player's file is trusted. */
function shown(icon: Uint8Array, palette: Game['pal']): Picture | null {
  let picture = readIcon(icon);
  if (picture && (picture.w > ICON || picture.h > ICON)) picture = readIcon(iconOf(picture));
  if (!picture) return null;
  const { w, h, img } = picture, rgba = new Uint8ClampedArray(4 * w * h);
  img.forEach((c, i) => { rgba.set(palette[c]!.slice(0, 3), 4 * i); rgba[4 * i + 3] = 255; });
  return { w, h, rgba };
}
