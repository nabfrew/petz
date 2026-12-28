// The menus of the game's window, from its data, and what of them can be picked just now.
import { getBreedText, isDependent } from '../files/household-files';
import type { Game } from './game';
import type { Item } from './go-to-menu';
import { restoreMenu } from './original-colours';
import { nameAndBreed } from './words';

export const Command = {
  screenSaver: 20001, saverOptions: 20012, options: 20010, exit: 20003, clearCase: 20013, cleanUp: 20014, startScreens: 20022, about: 20024, aboutArea: 20025, adopt: 20035, tidyToyCloset: 20045, tidyClothesCloset: 20046,
  /** And from these on one of the player's pets, by its place in the list. */
  rename: 22000, giveBack: 23500, copy: 25000, restore: 26500, profile: 28000, neuter: 29500,
} as const;
const PETZ = 2;
/** The Petz menu begins with these, each with the pets in it. */
const WITH_PETS = [Command.profile, Command.rename, Command.giveBack, Command.copy, Command.neuter, Command.restore] as const;

export type MenuBar = readonly { readonly text: string; readonly sub: readonly Item[] | null }[];

/** A MENU resource: each item says whether it has a menu of its own and whether it is the last of its menu. */
export function readMenus(file: ArrayBuffer): MenuBar {
  const GREY = 1, CHECKED = 8, POPUP = 0x10, LAST = 0x80, v = new DataView(file);
  let at = 4 + v.getUint16(2, true);
  const next = (): number => { at += 2; return v.getUint16(at - 2, true); };
  const menu = (): Item[] => {
    const items: Item[] = [];
    for (let flags = 0; !(flags & LAST);) {
      flags = next();
      const id = flags & POPUP ? 0 : next();
      let text = '';
      for (let c; (c = next());) text += String.fromCharCode(c);
      const sub = flags & POPUP ? menu() : null;
      items.push({ id, text, disabled: !!(flags & GREY), checked: !!(flags & CHECKED), sep: !id && !text && !sub, sub });
    }
    return items;
  };
  return menu() as unknown as MenuBar;
}
export const loadMenus = async (io: { fetchBuf(path: string): Promise<ArrayBuffer> }): Promise<MenuBar> => readMenus(await io.fetchBuf('Petz_4/MENU/120.bin'));

/** The player's own pets are about: neither at the Adoption Center nor on the way to a far place. */
const petsAreAbout = ({ run, current }: Game): boolean => (run.user ? !!(run.user as { menu?: boolean }).menu : !(current.trn || current.name === 'Adoption Center'));

const IN_CLOSET: ReadonlyMap<number, string> = new Map([[Command.tidyToyCloset, 'Toy Closet'], [Command.tidyClothesCloset, 'Clothes Closet'], [Command.clearCase, 'Toy Closet'], [Command.adopt, 'Adoption Center']]);
const isOff = (game: Game, { id, disabled }: Item): boolean =>
  (IN_CLOSET.has(id) ? game.current.name !== IN_CLOSET.get(id) : id === Command.cleanUp ? !petsAreAbout(game) : !!disabled);

/** All pets of the player; except for its profile not one that is out, or needs its mother. */
function petItems(game: Game, from: number): Item[] {
  const out = new Set(game.allPets().filter((b) => !b.freed).map((b) => b.petId));
  return game.adopted.map((e, i) => ({ id: from + i, text: nameAndBreed(game, e.name, getBreedText(game, e)), disabled: from !== Command.profile && (isDependent(e) || out.has(e.id)) }));
}

/** A menu as it is when it is opened. */
export function menuItems(game: Game, index: number): Item[] {
  return game.menubar[index]!.sub!.map((item, i): Item => {
    const from = index === PETZ ? WITH_PETS[i] : undefined;
    if (from === undefined) return { ...item, disabled: isOff(game, item) };
    return from === Command.restore ? { ...item, disabled: !petsAreAbout(game), sub: restoreMenu(game) } : { ...item, sub: petItems(game, from) };
  });
}
