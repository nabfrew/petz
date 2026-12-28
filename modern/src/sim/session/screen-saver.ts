// The screen saver's own program: what the player has chosen for it, and which of its two shows begins. The Showcase is a
// place of the game (rooms/whole-screen.ts); the Slide Show is only pictures, the photos that were saved.
import { isOn, type Fixes } from '@/core/fixes';
import { draws, type Draws } from '../context';
import { SCREEN_SAVER } from '../rooms/whole-screen';
import type { Task } from './asking';
import type { Game } from './game';

export const SHOWCASE = 0, SLIDE_SHOW = 1, EITHER = 2;
const MODES = ['Showcase', 'Slide Show', 'RANDOM'] as const;
/** The dialogs' numbers in the screen saver's own file. */
export const SAVER_OPTIONS = 2003, NO_PETS_YET = 10067;
const OK = 1, LONGEST = 300;
/** Ours (CH-30): it begins by itself after so many minutes without the player; 0: it does not. */
export const STARTS_AFTER = 'SSV Starts After';

/** The player asked for it, or has been away. */
export function* activate(game: Game): Task {
  const { ssv, reg } = game;
  const mode = ssv.mode === EITHER ? draws({ session: game }, 'slide show').int(2) : ssv.mode, isAlone = mode === SHOWCASE && reg.get('SSV Num Adopted', 0) === 0;
  if (mode === SHOWCASE && !isAlone) {
    if (!game.shl.screenSaver && game.shl.saves) game.goToAreaByName(SCREEN_SAVER);
    return;
  }
  const show = game.slideShow = new SlideShow([...game.storePix.keys()], draws({ session: game }, 'slide show'), ssv.seconds, game.fixes, isAlone);
  if (!isAlone) return;
  // (there is nobody who could come: a dialog says so while the pictures go by, and its button ends them)
  yield { kind: 'dialog', id: NO_PETS_YET };
  if (game.slideShow === show) game.slideShow = null;
}

export function* chooseSaverOptions(game: Game): Task {
  const { ssv, reg } = game;
  ssv.load(reg);
  const answer: { id: number; mode: number; seconds: number; sound: boolean; wallpaper: boolean; after?: number } | null = yield { kind: 'dialog', id: SAVER_OPTIONS, modes: [...MODES], mode: ssv.mode, seconds: ssv.seconds, sound: !!ssv.sound, wallpaper: !!ssv.wallpaper, after: reg.get(STARTS_AFTER, 0) };
  if (answer?.id !== OK) return;
  const within = (value: number, least: number, most: number): number => Math.max(least, Math.min(most, Math.trunc(value) || least));
  Object.assign(ssv, { mode: within(answer.mode, SHOWCASE, EITHER), seconds: within(answer.seconds, 1, LONGEST), sound: Number(!!answer.sound), wallpaper: Number(!!answer.wallpaper) });
  ssv.saveChoices(reg);
  if (answer.after !== undefined) reg.set(STARTS_AFTER, answer.after);
}

// ---------------------------------------------------------------- the slide show

/** The picture that is always there: the game's own. */
export const TITLE = 'default', TITLE_SIZE = [406, 396] as const;
/** Time goes in steps of so many milliseconds here, and a second has 60 of them. */
const STEP = 17, PER_SECOND = 60;
const FRAME = 10, TITLE_MARGIN = 20;
/** The mouse may move so far, both ways together. */
const FAR = 4, NUDGE = 2;
const SPACE = 0x20;

export interface Slide {
  /** A photo's name, or TITLE. */
  readonly picture: string;
  readonly rect: readonly [left: number, top: number, right: number, bottom: number];
  /** How wide its frame is. */
  readonly frame: number;
  /** There are no photos: what is said about that is below it. */
  readonly saysWhy: boolean;
}

/** Photos one after the other, by chance, each somewhere else on the screen. */
export class SlideShow {
  readonly pictures: readonly string[];
  private next = 0;
  private at: readonly [number, number] | null = null;
  /** The mouse has only just been nudged. */
  private nudged = false;
  private readonly fits: boolean;
  private readonly heedsKeys: boolean;

  /** `isAlone`: a dialog lies over it, and only that ends it. */
  constructor(saved: readonly string[], private readonly dice: Draws, private readonly seconds: number, fixes: Fixes, private readonly isAlone = false) {
    this.pictures = saved.filter((name) => name.toLowerCase().endsWith('.bmp')).sort();
    this.fits = isOn(fixes, 'OB-462');
    this.heedsKeys = isOn(fixes, 'OB-570');
  }

  /** The picture that is due now, on a screen of that size; null: the one that is there stays. `sizeOf`: of a photo; null: it cannot be read. */
  draw(ms: number, w: number, h: number, sizeOf: (photo: string) => readonly [number, number] | null): Slide | null {
    const now = Math.floor(ms / STEP);
    if (now <= this.next) return null;
    const { pictures } = this, chosen = this.dice.int(pictures.length + 1), picture = pictures[chosen] ?? TITLE, isTitle = picture === TITLE;
    this.next = now + this.seconds * PER_SECOND;
    const size = isTitle ? TITLE_SIZE : sizeOf(picture), frame = isTitle ? 0 : FRAME, margin = isTitle ? 2 * TITLE_MARGIN : 2 * frame;
    if (!size) return this.fits ? this.instead(ms, w, h, sizeOf) : null;
    // one that is as large as the screen, or larger (OB-462: there it was partly beside it, or ended the show)
    const smaller = this.fits ? Math.min(1, (w - margin) / size[0], (h - margin) / size[1]) : 1;
    const [wide, high] = size.map((n) => Math.max(1, Math.floor(n * smaller))) as [number, number];
    // (as C has it, a remainder by a number below zero is one by the same above it; by none at all it is an error)
    const somewhere = (room: number): number => (room === 0 ? 0 : this.dice.int(Math.abs(room)));
    const x = somewhere(w - wide - margin) + (isTitle ? TITLE_MARGIN : frame), y = somewhere(h - high - margin) + (isTitle ? 0 : frame);
    return { picture, rect: [x, y, x + wide, y + high], frame, saysWhy: isTitle && !pictures.length };
  }
  /** A photo that cannot be read is passed over. */
  private instead(ms: number, w: number, h: number, sizeOf: (photo: string) => readonly [number, number] | null): Slide | null {
    this.next = 0;
    return this.draw(ms, w, h, (name) => sizeOf(name) ?? TITLE_SIZE);
  }

  /** What the player does -> the show is over. `x`: of a key, its code. The space bar asks for the next picture. */
  hears(what: 'key' | 'button' | 'move', x = 0, y = 0): boolean {
    if (this.isAlone) return false;
    if (what === 'key' && x === SPACE) { this.next = 0; return false; }
    if (what === 'move') {
      this.at ??= [x, y];
      const aside = Math.abs(x - this.at[0]), down = Math.abs(y - this.at[1]);
      this.nudged = aside < NUDGE && down < NUDGE;
      return aside + down > FAR;
    }
    // (there whatever comes right after a nudge was taken for the nudge)
    const isLost = this.nudged && !this.heedsKeys;
    this.nudged = false;
    return !isLost;
  }

  /** Where the dialog about having no pets goes to next: it does not stay in one place either. */
  place(w: number, h: number, [wide, high]: readonly [number, number]): [number, number] {
    const some = (room: number): number => (room > 0 ? this.dice.int(room) : 0) + FRAME;
    return [some(w - wide - 2 * FRAME), some(h - high - 2 * FRAME)];
  }
}
