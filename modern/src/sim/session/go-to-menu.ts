// The Go To menu: every place the player can go to, but the one he is in.
//
// (The original's has web pages too, which are the page's here, and shortens itself when
// more scenes are installed than there is room for on the screen.)
import type { Point } from '../mind/sprites';
import { DESKTOP as FULLSCREEN } from '../rooms/whole-screen';
import type { Game } from './game';
import type { Installed } from './installed';
import { ownSceneItems, ownSceneOf } from './own-scenes';

/** An item of any of the game's menus. */
export interface Item { readonly id: number; readonly text: string; readonly disabled?: boolean; readonly checked?: boolean; /** A line between others. */ readonly sep?: boolean; readonly sub?: readonly Item[] | null }

export const EXIT = 11021;
const ROOMS: readonly (readonly [id: number, name: string])[] = [[11000, 'Adoption Center'], [11001, 'Clothes Closet'], [11002, 'Toy Closet']], PLAYPEN = [11018, 'Playpen'] as const, DESKTOP = [11019, 'Desktop'] as const;
/** It is the page's: the game knows only its item. */
const EDITOR = [11003, 'Playscene Editor'] as const;
/** From these on, in the order of all places: rooms and gardens; the far ones. */
const NEAR = 11104, FAR = 11505, LAST = 11999;
/** What `flags` of a place says. */
const Flag = { alwaysThere: 4, hidden: 0x20, far: 0x40 } as const;

/** Ctrl and a letter: these go there at once, the far ones too, without the way (OB-47). */
const QUICK: Readonly<Record<string, readonly [id: number, name: string]>> = {
  A: ROOMS[0]!, C: ROOMS[1]!, T: ROOMS[2]!, P: PLAYPEN, B: [11009, 'Beach'], Y: [11010, 'Back Yard'], K: [11011, 'Kitchen'], F: [11012, 'Family Room'], W: [11013, 'Wild West'],
  R: [11014, 'Arabia'], O: [11015, 'South Seas Island'], S: [11016, 'Snow Scene'], G: [11017, 'Gypsy Circus'],
};
const ADOPT = 20035, WITH_CTRL: ReadonlyMap<string, number> = new Map([...Object.entries(QUICK).map(([letter, [id]]) => [letter, id] as const), ['N', ADOPT]]);
export const commandOf = (letter: string): number | undefined => WITH_CTRL.get(letter);
const AT_ONCE: ReadonlyMap<number, string> = new Map(Object.values(QUICK));

const isListed = ({ name, flags }: Installed): boolean => (!(flags & Flag.alwaysThere) || name === 'Family Room') && !(flags & Flag.hidden);

function places(game: Game): { near: Item[]; far: Item[] } {
  const near: Item[] = [], far: Item[] = [];
  (game.downloads.areas as Installed[]).filter(isListed).forEach(({ name, flags }, i) => {
    if (flags & Flag.far) far.push({ id: FAR + i, text: name }); else near.push({ id: NEAR + near.length, text: name });
  });
  return { near, far };
}

export function goToItems(game: Game): Item[] {
  const here = game.current.name === FULLSCREEN ? DESKTOP[1] : game.current.name;
  const { near, far } = places(game), line: Item = { id: 0, text: '', sep: true }, item = ([id, text]: readonly [number, string]): Item => ({ id, text });
  return [...ROOMS.map(item), line, ...near, line, ...far, line, item(EDITOR), ownSceneItems(game), line, item(PLAYPEN), item(DESKTOP), line, { id: EXIT, text: 'Exit' }].map((i) => (i.text === here && !i.sub ? { ...i, disabled: true } : i));
}

/** The menu comes up in the scene: from the case, and from the button in the Adoption Center. (9: the shell's number for a menu.) */
export function pickArea(game: Pick<Game, 'pushRequest'>, at: Point): void { game.pushRequest(9, { items: goToItems(game as Game), at: [...at], menu: 'goto' }); }

/** An item was picked, or a letter typed. False: it is no place. */
export function goTo(game: Game, id: number): boolean {
  const quick = AT_ONCE.get(id);
  if (quick !== undefined) { game.goToAreaByName(quick); return true; }
  if (id === DESKTOP[0]) { game.goToAreaByName(FULLSCREEN); return true; }
  const own = ownSceneOf(game, id);
  if (own !== null) { game.goToAreaByName(own); return true; }
  if (id < NEAR || id > LAST) return false;
  const { near, far } = places(game), name = [...near, ...far].find((i) => i.id === id)?.text;
  // to a far place there is a way
  if (name !== undefined) game.goToAreaByName(game.find(`${name}Trn`)?.trn ? `${name}Trn` : name);
  return true;
}
