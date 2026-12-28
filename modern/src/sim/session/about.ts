// About the game, and the pages it introduces itself with.
import { isOn } from '@/core/fixes';
import type { Task } from './asking';
import type { Game } from './game';
import { OwnPlace } from '../rooms/own-scene';
import { textsOf } from './installed';
import { sceneDir } from './place';
import { filled, textOf } from './words';

const VERSION = '4.00.00', CREDITS = 1400;
const Dialog = { about: 129 } as const, PAGES = 'Intro_Retail';
/** In the texts of the pages: the words on the button that closes them; and which pages belong to the start, by game. */
const Text = { done: 1002, start: [1012, 1011, 1013] } as const;
const NEXT = 10001, PREVIOUS = 10000;
/** What the page is told: it is the last one; the first; the one with the offer. */
const Flag = { last: 1, first: 2, offer: 8 } as const, OFFER = 2000;
/** They only say what else there is to buy, and how: nobody sells it any more (CH-03). */
const NOT_HERE = [OFFER, 2003, 2005, 2007];

export const loadPageTexts = (io: { fetchBuf(path: string): Promise<ArrayBuffer> }, manifest: Game['manifest']): Promise<Map<number, string>> => textsOf(io, manifest, PAGES);

/** They stand in tens, and end where a ten has none. */
function credits({ strings }: Game): string[] {
  const names: string[] = [];
  for (let id = CREDITS; strings.has(id) || id % 10; id++) if (strings.has(id)) names.push(strings.get(id)!.replace(/\\r/g, '\r'));
  return names;
}

export function* about(game: Game): Task {
  const { shl, dlg } = game;
  if (shl.dialogsOpen) return;
  shl.dialogsOpen++;
  dlg.skipFrames++;
  yield { kind: 'dialog', id: Dialog.about, credits: credits(game), version: VERSION };
  shl.dialogsOpen--;
}

const AboutArea = { maker: 8271, playpen: 7860 } as const, PLAYPEN = 'Playpen', LONGEST = 4000;
/** About the place the player is in: in one that a player made, who that was and what he says of it. (The original shows the place's icon too.) */
export function* aboutArea(game: Game): Task {
  const { shl, dlg, current } = game;
  if (shl.dialogsOpen) return;
  shl.dialogsOpen++;
  let text = '';
  const own = current.run?.user;
  if (own instanceof OwnPlace) {
    const { maker, about } = own.plan;
    text = (maker && filled(textOf(game, AboutArea.maker), maker)) + about;
  } else if (current.name === PLAYPEN) text = textOf(game, AboutArea.playpen);
  else {
    const dir = `Area/${sceneDir(current.name)}/TXT`, file = game.manifest[dir]?.find((f) => /^ABOUT_/i.test(f));
    if (file) {
      const load = game.io.fetchBuf(`${dir}/${file}`).then((bytes: ArrayBuffer) => { text = new TextDecoder('latin1').decode(bytes); return true; }, () => false);
      yield { kind: 'wait', text: 'One moment...', until: load };
    }
  }
  dlg.skipFrames++;
  yield { kind: 'message', caption: `Information about the ${current.name} Area.`, text: text.slice(0, LONGEST).replace(/\\r|\r/g, '').replace(/\\n/g, '\n').trim() || 'Nobody has written anything about it.' };
  shl.dialogsOpen--;
}

function* leafThrough(game: Game, list: number): Task {
  const text = (id: number): string => game.pageTexts.get(id) ?? '', pages = text(list).split(/\s+/).filter(Boolean).map(Number).filter((id) => !isOn(game.fixes, 'CH-03') || !NOT_HERE.includes(id));
  game.shl.dialogsOpen++;
  for (let i = 0; i >= 0 && i < pages.length;) {
    const id = pages[i]!, flags = (i === 0 ? Flag.first : 0) | (i === pages.length - 1 ? Flag.last : 0) | (id === OFFER ? Flag.offer : 0);
    const answer: unknown = yield { kind: 'dialog', id, module: PAGES, flags, exit: text(Text.done), noExit: false };
    if (answer === NEXT) i++; else if (answer === PREVIOUS) i--; else break;
  }
  game.shl.dialogsOpen--;
}
export const startScreens = (game: Game): Task => leafThrough(game, Text.start[game.shl.product as 0 | 1 | 2]);
