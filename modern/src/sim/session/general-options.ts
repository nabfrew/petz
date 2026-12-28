// General Options.
import type { Task } from './asking';
import type { Game } from './game';
import { loadWallpaper, wallpapers } from './wallpaper';

const DIALOG = 128, OK = 1;
type Setting = 'doorLocked' | 'coversHoles' | 'noHosts' | 'wantsTips' | 'playsSounds' | 'playsRoomSounds' | 'onlyInFront' | 'autoSavesPhotos' | 'photoBackground' | 'fullscreen';
/** Its boxes by their numbers in the dialog, with the options they are for; one has none: that the game starts with Windows. */
const BOXES: readonly (readonly [box: number, option: Setting | null])[] = [
  [1028, 'doorLocked'], [1019, 'coversHoles'], [1017, 'noHosts'], [1021, 'wantsTips'], [1016, 'playsSounds'], [1025, 'playsRoomSounds'], [1027, 'onlyInFront'], [1018, 'autoSavesPhotos'], [1026, 'photoBackground'], [1023, null], [1024, 'fullscreen'],
];
export const boxes: readonly number[] = BOXES.map(([box]) => box);

/** What the player answers: which button; the boxes, in that order; the wallpaper; and whether the warnings he turned off are to come back. */
interface Answer { readonly id: number; readonly checks: readonly boolean[]; readonly index?: number; readonly reset?: boolean }

export function* chooseOptions(game: Game): Task {
  const { shl, dlg } = game;
  if (shl.dialogsOpen) return;
  shl.dialogsOpen++;
  dlg.skipFrames++;
  const names = wallpapers(game), before = names.includes(shl.wallpaper) ? names.indexOf(shl.wallpaper) : names.length - 1;
  const answer: Answer | null = (yield { kind: 'dialog', id: DIALOG, checks: BOXES.map(([, option]) => !!option && !!shl[option]), wallpapers: names, index: before }) ?? null;
  if (answer?.reset) {
    dlg.warnAgain();
    game.ssv.showcaseMessage = 1;
  }
  if (answer?.id === OK) {
    BOXES.forEach(([, option], i) => { if (option) shl[option] = Number(!!answer.checks[i]); });
    const index = Math.max(0, Math.min(names.length - 1, Math.trunc(answer.index ?? before)));
    shl.wallpaper = names[index];
    game.saveOptions();
    if (index !== before) { if (game.run.user?.usesBackground(game.run)) game.run.user.loadBackground(game.run); else void loadWallpaper(game); }
  }
  shl.dialogsOpen--;
}
