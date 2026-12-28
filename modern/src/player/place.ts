// Where a live pet is in a page: in the original's an <embed> for its plug-in, today a canvas and two scripts.

/** The class of the canvas. */
export const PLACE = 'petz-live';
export const PLAYER_FILE = 'petz/player.js', PET_FILE = 'petz/pet.js';
const EMBED = /<EMBED\s+src="[^"]*\.ply"[^>]*?width=(\d+)\s+height=(\d+)[^>]*>/gi;
/** "To make Rex come to life, get the Petz Player Plugin." */
const GET_PLUGIN = /To make (?:(?!To make )[^])*? come to life, get the <a href="[^"]*">[^<]*<\/a>\.?/gi;

/** The size of the pet's window in a page; null: there is none. */
export function sizeIn(html: string): [w: number, h: number] | null {
  const found = [...html.matchAll(EMBED)].at(0);
  return found ? [Number(found[1]), Number(found[2])] : null;
}

/** The page for today's browsers. There is one live pet in it at most, as in all templates. */
export const forToday = (html: string): string => html.replace(GET_PLUGIN, '').replace(EMBED, (_all, w: string, h: string) =>
  `<canvas class="${PLACE}" width="${w}" height="${h}"></canvas><script src="${PET_FILE}"></script><script src="${PLAYER_FILE}"></script>`);
