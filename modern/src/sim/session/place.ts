// The places the player can go to, by their names in the Go To menu.
import { OwnPlace } from '../rooms/own-scene';
import { SCREEN_SAVER, WholeScreen } from '../rooms/whole-screen';
import type { Scene } from '../scene/scene';

/** What becomes of the pets and the game while the player is there (`shl.place`). */
const BOARD = 0, CLOSET = 1, SCENE = 2;
const MODES: Readonly<Record<string, number>> = { 'Adoption Center': BOARD, 'Toy Closet': CLOSET };
const FAR = 0x40;

export class Place {
  /** `kind`: its flags in the list of what is installed. `run`: its scene; null: it cannot be visited. */
  constructor(readonly name: string, private readonly kind = 0, readonly run: Scene | null = null) {}
  /** It is only the way to one of the far places. (The faithful version's name for it.) */
  get trn(): boolean { return this.name.endsWith('Trn') && !this.isOwn; }
  /** A player made it (own-scenes.ts). */
  get isOwn(): boolean { return this.run?.user instanceof OwnPlace; }
  get isFar(): boolean { return !!(this.kind & FAR); }
  get mode(): number { return this.whole?.mode ?? MODES[this.name] ?? SCENE; }
  /** The case and the pets that are out come along. (On a web page there is neither.) */
  get takesPets(): boolean { return this.name !== 'Adoption Center' && !this.isSaver && !(this.run?.user as { isOnPage?: boolean } | null | undefined)?.isOnPage; }
  /** The screen saver, or the Desktop. */
  get whole(): WholeScreen | null { const user = this.run?.user as unknown; return user instanceof WholeScreen ? user : null; }
  get isSaver(): boolean { return this.name === SCREEN_SAVER; }
}

/** The name of its scene's files. */
export const sceneDir = (name: string): string => name.replace(/ /g, '_');
