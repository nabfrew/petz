// The player's options and what else the game remembers about itself, with their names in the registry.
//
// The names in the registry are those the game has always had there: never change them. Fields without one are only for as
// long as the game runs.
import type { Rect } from '../mind/sprites';
import type { Registry, ToySprite } from '../toys/types';

/** (Until it is loaded an option has no value.) */
type Option<Of> = readonly [field: keyof Of & string, name: string, unset: unknown];
/** (Lists are not shared with the table.) */
const own = (value: unknown): unknown => (Array.isArray(value) ? [...value] : value);

/** What General Options has a box for. */
const CHOICES: readonly Option<Options>[] = [
  ['doorLocked', 'Want Door Locked', 0], ['coversHoles', 'Cover Mouse Hole', 0], ['noHosts', 'No Hosts in Scene', 0], ['wantsTips', 'Want Banner Help', 1],
  ['playsSounds', 'Play Sound Effects', 1], ['playsRoomSounds', 'Play Area Sounds', 1], ['onlyInFront', 'Only Sound in Front', 0],
  ['autoSavesPhotos', 'Auto Save Photos', 0], ['photoBackground', 'Photo Has Background', 0], ['fullscreen', 'Start in Fullscreen', 0],
];
/** Written down together with them. (The films are not there any more, but have their place in the registry.) */
const WITH_THEM: readonly Option<Options>[] = [
  ['wallpaper', 'Playpen Wallpaper', 'Logo'], ['movieMode', 'Camera Movie Mode', 0], ['mostMovies', 'Max Number Movies', 210], ['playerName', 'Last User Name Entered', ''],
];
/** CH-05: photos have the scene behind the pets until the player wants them without. Every game so far has written down that they do not, asked or not: hence a name of its own. */
const BACKGROUND = 'photoBackground', WITH_SCENE: Option<Options> = [BACKGROUND, 'Photo With Scene', 1];
/** How many young there ever were, and how often the game was started. */
const COUNTS: readonly Option<Options>[] = [['conceptions', 'Number Conceptions', 0], ['timesRun', 'Number Times Run', 0]];
/** In the first game a pet comes at once; later the first one waits so many frames. */
const AT_ONCE = 14, LATER = 210;

export class Options {
  /** It is the first game; the screen saver runs; it is the whole game, not only the saver; things are written down now; the game ends. */
  firstRun = 1; screenSaver = 0; fullGame = 1; saves = 0; ending = 0;
  /** The game has the focus. Where the player is: 0 the Adoption Center, 1 the Toy Closet, 2 anywhere else. */
  focused = 1; place = 2;
  /** Which of the games are there: 0 Catz, 1 Dogz, 2 both. */
  product = 2;
  /** The pet the player had to do with last; those that were out at the end of the last game. */
  lastPet: any = null; petsOut: number[] = [0, 0];
  /** Counts the frames; when the last pet came out, and how long until the next may. */
  frame = 0; lastCameAt = 0; nextPetIn = AT_ONCE;
  /** How many of the frames the player was on the way to a far place: no pet comes out then (OB-640). */
  onTheWay = 0;
  /** Where the game is on the screen. */
  gameRect: Rect = [0, 0, 0, 0];
  /** How many dialogs are open; a menu is. No pets in the screen saver. The hand has just clicked on something. */
  dialogsOpen = 0; menuOpen = 0; noPetsInSaver = 0; clickedOn = 0;
  /** A closet shows the hourglass while it fills its shelves. The paint can whose colour the player is asked for. It is another day than at the last start. */
  showsHourglass?: number; paintCan?: ToySprite | null; newDay?: number;
  /** What was last seen of the mouse (scene/pointer.ts): the left button in the last four frames, the right one in two, double clicks, the last two places. */
  leftDown = 0; leftBefore = 0; left2Before = 0; left3Before = 0; rightDown = 0; rightBefore = 0; leftTwice = 0; rightTwice = 0; handX = 0; handY = 0; handXBefore = 0; handYBefore = 0;

  /** What the player has set, as in the tables above: 0 or 1, but for the wallpaper's name. */
  declare doorLocked: number; declare coversHoles: number; declare noHosts: number; declare wantsTips: number; declare playsSounds: number; declare playsRoomSounds: number;
  declare onlyInFront: number; declare autoSavesPhotos: number; declare photoBackground: number; declare fullscreen: number; declare wallpaper: string; declare movieMode: number; declare mostMovies: number;
  /** The name the player last gave as his own. */
  declare playerName: string;
  /** How many young there ever were; how often the game was started, and when first. */
  declare conceptions: number; declare timesRun: number; declare installedAt: number;

  private readonly choices: readonly Option<Options>[];
  /** `withScene`: CH-05. */
  constructor(withScene = false) { this.choices = withScene ? CHOICES.map((c) => (c[0] === BACKGROUND ? WITH_SCENE : c)) : CHOICES; }

  load(reg: Registry, product: number, now: number): this {
    this.product = product;
    for (const [field, name, unset] of [...this.choices, ...WITH_THEM, ...COUNTS]) (this as Record<string, unknown>)[field] = own(reg.get(name, unset));
    this.firstRun = reg.get('First Time Run', 1);
    this.installedAt = reg.get('Time First Launched', now);
    this.petsOut = [...reg.get('Pets in Playpen', [0, 0])];
    this.nextPetIn = this.firstRun ? AT_ONCE : LATER;
    return this;
  }
  saveCounts(reg: Registry): void {
    for (const [field, name] of COUNTS) reg.set(name, this[field]);
    reg.set('Time First Launched', this.installedAt);
  }
  /** At once, and not only at the end. */
  setBackground(reg: Registry, on: boolean): void {
    reg.set(this.choices.find(([field]) => field === BACKGROUND)![1], this[BACKGROUND] = Number(on));
  }
  saveChoices(reg: Registry): void {
    for (const [field, name] of [...this.choices, ...WITH_THEM]) reg.set(name, this[field]);
    reg.set('Last Run Mode', this.product);
  }
}

/** Warnings the player can turn off, each 1 until then; and what was kept of windows, where the registry still has it. */
const WARNINGS: readonly Option<DialogOptions>[] = [
  ['mostAutoPhotos', 'Max Auto Save Photos', 256], ['photoDialogAt', 'Photo Dialog Position', null], ['starterDialogAt', 'Make Starter Position', null], ['familyTreeRect', 'Family Tree Position', [100, 100, 600, 600]],
  ['confirmsWebLaunch', 'Confirm Web Launch', 1], ['warnsUsedNametag', 'Warn Used Nametag', 1], ['warnsMonitor', 'Warn About Monitor', 1], ['warnsSoundInit', 'Warn About Sound Init', 1], ['warnsNoSoundCodec', 'Warn About No ACM', 1],
  ['warnsBadSoundCodec', 'Warn About Bad ACM', 1], ['warns8BitSound', 'Warn About 8Bit Sound', 1], ['warnsMakingPet', 'Warn About Making Pet', 1], ['warnsPerformance', 'Warn About Performance', 1],
  ['warnsWorkspace', 'Warn About Workspace', 1], ['warnsNoBreed', 'Warn About No Breed', 1], ['warnsDamaged', 'Warn About No Breed', 1], ['warnsNoVoice', 'Warn About No Voice Rec', 1],
  ['warnsNoFamilyModel', 'Warn About No Family Model', 1],
];
/** General Options turns these on again. */
const TURNED_ON_AGAIN = ['confirmsWebLaunch', 'warnsUsedNametag', 'warnsMonitor', 'warnsSoundInit', 'warnsNoSoundCodec', 'warnsBadSoundCodec', 'warns8BitSound', 'warnsMakingPet'] as const;
/** OB-08: that a pet's file is damaged is another warning than that its breed is missing, but goes by the same name: turning off one turns off, or on, the other. */
const DAMAGED = 'warnsDamaged', ITS_OWN = 'Warn About Damaged Pet';

export class DialogOptions {
  /** Frames to be left out; Adopt was picked in the menu. */
  skipFrames = 0; adoptPicked = 0;
  /** The photo dialog: it is there; it is open; it is asked for; not now; of whom. */
  photoThere = 0; photoOpen = 0; photoAsked = 0; noPhotoNow = 0; photoOf = 0;
  /** The dialog's button for another photo that was used last, its box for the background, and the button that is pressed next (the camera, while the dialog is up). */
  photoButton = 1052; photoWithScene: boolean | null = null; photoPressed: number | null = null;
  /** Photos are saved by themselves while there are fewer than this. Where windows were; the only one still asked for is that of the family tree. */
  declare mostAutoPhotos: number; declare photoDialogAt: unknown; declare starterDialogAt: unknown; declare familyTreeRect: number[];
  /** 1: the player still wants to be told, or asked. */
  declare confirmsWebLaunch: number; declare warnsUsedNametag: number; declare warnsMonitor: number; declare warnsSoundInit: number; declare warnsNoSoundCodec: number; declare warnsBadSoundCodec: number;
  declare warns8BitSound: number; declare warnsMakingPet: number; declare warnsPerformance: number; declare warnsWorkspace: number; declare warnsNoBreed: number; declare warnsDamaged: number;
  declare warnsNoVoice: number; declare warnsNoFamilyModel: number;
  /** Warnings that wait until the player is back: files have changed, are damaged, are of no breed. */
  filesChanged = 0; filesDamaged = 0; filesOfNoBreed = 0;

  /** `apart`: OB-08. */
  constructor(private readonly apart = false) {}

  load(reg: Registry): this {
    for (const [field, name, unset] of WARNINGS) (this as Record<string, unknown>)[field] = own(reg.get(name, unset));
    // (before it had a name of its own it was kept under the other one)
    if (this.apart) this[DAMAGED] = reg.get(ITS_OWN, this[DAMAGED]);
    return this;
  }
  saveGlobals(reg: Registry): void {
    for (const [field, name] of WARNINGS) reg.set(this.apart && field === DAMAGED ? ITS_OWN : name, this[field]);
  }
  warnAgain(): void { for (const field of TURNED_ON_AGAIN) this[field] = 1; }
}

/** What the player has chosen for the screen saver. */
const SAVER: readonly Option<SaverOptions>[] = [['mode', 'SSV Mode', 0], ['seconds', 'SSV Slide Delay', 20], ['sound', 'SSV Play Sound', 1], ['wallpaper', 'SSV Use Wallpaper', 0]];

export class SaverOptions {
  /** Which show: 0 the Showcase, 1 the Slide Show, 2 one of them by chance. How long a slide stays. Whether there are sounds, and the Playpen's wallpaper. */
  declare mode: number; declare seconds: number; declare sound: number; declare wallpaper: number;
  /** How many pets could be in it; whether it is to say so. */
  couldAdopt = 0;
  showcaseMessage!: number;
  constructor(reg: Registry) { this.load(reg); }
  load(reg: Registry): void {
    for (const [field, name, unset] of SAVER) (this as Record<string, unknown>)[field] = reg.get(name, unset);
    this.showcaseMessage = reg.get('SSV Showcase Msg', 1);
  }
  saveChoices(reg: Registry): void { for (const [field, name] of SAVER) reg.set(name, this[field]); }
  saveGlobals(reg: Registry): void {
    reg.set('SSV Num Adopted', this.couldAdopt);
    reg.set('SSV Showcase Msg', this.showcaseMessage);
  }
}
