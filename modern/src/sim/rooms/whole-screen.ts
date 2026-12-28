// The two places that are the whole screen, both without a room of their own: the screen saver, where the pets come and
// go and bring toys along while nobody uses the computer, and the Desktop, where they walk about on the computer's own
// desktop. What stands on the desktop is the page's; the game leaves those places open (`Game.desktopFill`).
//
// Pets in the screen saver are copies, unless they were out when it began: those go in themselves, and come home again.
import type { Game } from '../session/game';
import type { Place } from '../session/place';
import { setStageSize } from '../stage/size';
import { OPEN } from '../stage/sharp-view';
import { ON_DESKTOP, SAVER } from '../stage/stage';
import { removeSprite } from '../stage/remove-sprite';
import { lookOfCursor } from '../scene/cursor';
import type { Scene } from '../scene/scene';
import type { SceneSprite } from '../scene/types';
import { Event, ANY_WAY, NO_THROW } from '../mind/words';
import { Match, areaHost, getHostList, isPet, isToy, type Sprite } from '../mind/sprites';
import { Playpen } from './playpen';

type Size = readonly [w: number, h: number];
/** How large the game is everywhere else. */
const WINDOW: Size = [1024, 768];
export const SCREEN_SAVER = 'Screen Saver', DESKTOP = 'Fullscreen';
/** The arrow, which nobody sees. */
const ARROW = -100;
/** The mouse is nudged when somebody walks past the table: that ends nothing. */
const NUDGE = 2;

/** What the player does, while this place is on the screen. */
export type Input = 'key' | 'button' | 'move' | 'activate';

export abstract class WholeScreen extends Playpen {
  override readonly climbable: boolean = false;
  override readonly menu: boolean = false;
  /** Where the player came from. */
  protected before: Place | null = null;
  abstract readonly mode: number;
  abstract sizeIn(game: Game): Size | null;
  override loadBackground(run: never): void {
    if (this.usesBackground(run)) { super.loadBackground(run); return; }
    (run as Scene).bg = null;
    (run as Scene).xstage?.killTilePort();
  }
  arrives(run: Scene): void {
    const { previous } = run.session as unknown as Game;
    if (!previous?.isSaver) this.before = previous;
  }
  /** Where one goes from here. */
  get cameFrom(): Place | null { return this.before; }
  settled(_run: Scene): void {}
  leaves(_run: Scene): void {}
  hears(_run: Scene, _what: Input, _x: number, _y: number): boolean { return false; }
}

export class Desktop extends WholeScreen {
  readonly mode = ON_DESKTOP;
  /** Another program was in front. */
  private isAway = false;
  override usesBackground(): boolean { return false; }
  sizeIn(game: Game): Size | null { return game.desk?.work ?? null; }
  override arrives(run: Scene): void {
    const game = run.session as unknown as Game;
    this.isAway = false;
    game.photo = null;
    game.dlg.photoOpen = 0;
    openStage(game, game.desktopFill === OPEN);
    showDesktop(game);
    super.arrives(run);
  }
  override settled(run: Scene): void { (run.session as unknown as Game).pushEventToAllPetz(Event.areaChanged); }
  override leaves(run: Scene): void { openStage(run.session as unknown as Game, false); }
  override hears(run: Scene, what: Input, on: number): boolean {
    if (what !== 'activate') return false;
    if (!on) this.isAway = true;
    else if (this.isAway) { this.isAway = false; showDesktop(run.session as unknown as Game); }
    return false;
  }
}
/** The page's desktop is seen where nothing of the game is. */
function openStage({ xstage }: Game, isOpen: boolean): void {
  if (xstage.isOpen === isOpen) return;
  xstage.isOpen = isOpen;
  if (xstage.sharp) xstage.showSharp(xstage.sharp.scale, xstage.sharp.palette);
}
const showDesktop = ({ xstage, desktopFill }: Game): void => { xstage.fillStage(ON_DESKTOP, new Uint8Array(xstage.save.length).fill(desktopFill)); };

export class ScreenSaver extends WholeScreen {
  readonly mode = SAVER;
  /** (The case stays where it is, and nobody is taken along: session/place.ts.) No tips are given. */
  override readonly banner: boolean = false;
  /** Where the mouse was when it began, and how large the game was. */
  private at: readonly [number, number] = [0, 0];
  private sizeBefore: Size = WINDOW;

  override usesBackground(run: Scene): boolean { return !!(run.session as unknown as Game).ssv.wallpaper; }
  sizeIn(game: Game): Size | null {
    this.sizeBefore = [game.playpen[2], game.playpen[3]];
    return game.desk?.screen ?? null;
  }
  override arrives(run: Scene): void {
    const game = run.session as unknown as Game;
    game.cursorHidden = true;
    this.at = run.at ? [...run.at] : [0, 0];
    game.shl.menuOpen = 0;
    game.xstage.fillStage(SAVER);
    game.xstage.noBackground = !game.ssv.wallpaper;
    lookOfCursor(run).jumpCutToCursor(ARROW);
    super.arrives(run);
  }
  override settled(run: Scene): void {
    const { shl } = run.session as unknown as Game;
    shl.screenSaver = 1;
    shl.nextPetIn = 0;
  }
  override hears(run: Scene, what: Input, x: number, y: number): boolean {
    if (!run.shl.screenSaver || what === 'activate') return false;
    if (what !== 'key') run.at = [x, y];
    if (what === 'move' && Math.abs(x - this.at[0]) < NUDGE && Math.abs(y - this.at[1]) < NUDGE) return true;
    this.end(run);
    return true;
  }
  /** The player is back. */
  end(run: Scene): void {
    const game = run.session as unknown as Game;
    if (!game.shl.screenSaver) return;
    game.shl.screenSaver = 0;
    game.cursorHidden = false;
    lookOfCursor(run).jumpCutToCursor(0);
    if (this.before && this.before.run !== run) game.pending = this.before; else game.goToAreaByName('Family Room');
  }
  /** Copies and toys go; pets of flesh and blood wait to be taken home. */
  override leaves(run: Scene): void {
    const game = run.session as unknown as Game, minds = run.forMinds;
    const here = (): Sprite[] => { const all: Sprite[] = []; getHostList(areaHost(minds), all, new Match(), 0, minds); return all; };
    for (const s of here()) {
      const who = (isPet(s) ? s.pet!.brain : (s as SceneSprite).mouseObj ?? null) as { detachSprites(how: number, where: number): void; noSave?: boolean } | null;
      if (!who) continue;
      who.detachSprites(NO_THROW, ANY_WAY);
      if (!isPet(s) || who.noSave) removeSprite(minds, s);
    }
    for (const s of here()) if (isToy(s)) removeSprite(minds, s);
    game.xstage.noBackground = false;
    setSize(game, this.sizeBefore);
    game.shl.screenSaver = 0;
    game.cursorHidden = false;
  }
}

// ---------------------------------------------------------------- how large the game is

/** Of the places that are as large as the game is, whatever that be. */
const isOpen = (run: Scene): boolean => run.user instanceof Playpen;

function fit(game: Game, run: Scene): void {
  if (!isOpen(run) || run.playpen === game.playpen) return;
  run.playpen = game.playpen;
  run.surface = (run.user as unknown as Playpen).surface(run) as never;
}

function setSize(game: Game, [w, h]: Size): void {
  if (game.playpen[2] === w && game.playpen[3] === h) return;
  setStageSize(w, h);
  game.playpen = [0, 0, w, h];
  game.shl.gameRect = [...game.playpen];
  for (const run of game.runs()) fit(game, run);
  game.xstage.resize(game.playpen);
  for (const run of game.runs()) run.screen = game.xstage.screen;
}

/** The computer's screen, and as much of it as no task bar covers. Not in the middle of a frame; it counts from the next time that one goes there. */
export function setDesk(game: Game, screen: Size, work: Size = screen): void {
  game.desk = { screen, work };
  setStageSize(game.playpen[2], game.playpen[3], [Math.max(screen[0], WINDOW[0]), Math.max(screen[1], WINDOW[1])]);
}

/** The game gets the size that this place wants. */
export function sizeFor(game: Game, run: Scene): void {
  setSize(game, (run.user instanceof WholeScreen ? run.user.sizeIn(game) : null) ?? game.windowSize);
  fit(game, run);
}

/** The screen has another size now, and one of these places is on it: it is filled again at once. */
export function resizeDesk(game: Game, screen: Size, work: Size = screen): void {
  setDesk(game, screen, work);
  const { run } = game, user = run.user as unknown;
  if (!(user instanceof WholeScreen)) return;
  setSize(game, user instanceof Desktop ? work : screen);
  // (the game may have begun there, before it knew of the page's)
  if (user instanceof Desktop) { openStage(game, game.desktopFill === OPEN); showDesktop(game); } else game.xstage.fillStage(SAVER);
  user.loadBackground(run as never);
  // (in the screen saver pets are on their way in and out, beyond the edges)
  if (user instanceof Desktop) game.fixSpritesOffscreen(run);
}
