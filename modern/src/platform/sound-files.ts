// Which file a sound of the game is. What the game writes down is "number 5 of the Tennis Ball": each toy, breed, room
// and so on has a list of its sounds, and the files of that name are looked for in several places.

/** A list of sounds: "folder/name"; a toy's is found by the short name of its files. */
export type SoundList = string | { readonly toy: string; /** Which of the things of its file: 0 the toy itself. */ readonly cls: number };
/** An event of the game: [frame, who, what, more]. */
export type GameEvent = readonly [tick: number, who: string | null, what: string, more: readonly any[]];

/** What comes with a toy and has a list of its own. The others of these (treats, seeds, mist, fish) are never heard. */
export const CLASS_SOUNDS: Readonly<Record<string, Readonly<Record<number, string>> | undefined>> = {
  Surprise: { 1: 'PLID_W1', 2: 'BUBL_B1', 3: 'BUBL_B2' }, 'Xmas Light Box': { 1: 'XMAS_L1' }, 'Xmas Ornament Box': { 1: 'XMAS_B1' }, 'Paint Can': { 1: 'PCAN_X1' },
};

/** One that is in the file of a scene that a player made (src/sim/rooms/own-scene.ts), by its name there. */
export const OF_OWN_SCENE = 'user_sound';
const BY_HAND = ['cursor.playSoundIndex', 'cursor.sound'];
/** The sounds, among all that is written down, by their number in a list or by their file. */
export const isSound = (what: string): boolean => what === 'sound' || what === 'sound_global' || what === 'sound_file' || what === OF_OWN_SCENE || BY_HAND.includes(what);
/** The hand has sounds of its own; and whoever is said to have made them, it is the hand. */
export const madeBy = ([, who, what]: GameEvent): string | null => (BY_HAND.includes(what) ? 'cursor' : who);

// ---------------------------------------------------------------- whose list

interface Thing { readonly id?: string; readonly toy?: string; readonly cls?: number; readonly pet?: unknown; readonly sounds?: string; readonly vars?: { readonly hosted?: readonly (Thing | null)[] } }
/** As much as is needed here of the room the player is in. */
export interface Room {
  readonly name: string;
  readonly sc: { readonly base?: string; readonly sprites?: readonly { readonly id: string; readonly sounds?: string }[] };
  readonly props: Readonly<Record<string, Thing>>;
  readonly toys?: readonly Thing[];
  readonly case?: { readonly s?: Thing } | null;
  readonly user?: { readonly plan?: { readonly sounds: ReadonlyMap<string, Uint8Array> } } | null;
}

const NESTED = 5;
function find(id: string, among: readonly (Thing | null | undefined)[], deep = 1): Thing | null {
  for (const thing of among) {
    if (!thing) continue;
    if (thing.id === id) return thing;
    const inside = deep < NESTED && thing.vars?.hosted ? find(id, thing.vars.hosted, deep + 1) : null;
    if (inside) return inside;
  }
  return null;
}

export function bankFor(room: Room, who: string | null, what: string): SoundList | null | undefined {
  if (what === 'sound_global') return 'Petz_4_Rez/SOUNDS_GLOBAL';
  if (BY_HAND.includes(what)) return 'Petz_4_Rez/SOUNDS_CURSOR';
  const its = `Area/${room.name}/SOUNDS_AREA_${(room.sc.base ?? '').toUpperCase()}`;
  if (who === null || who === undefined) return its;
  const { props, toys = [], case: theCase } = room;
  const thing = props[who] ?? toys.find((t) => t.id === who) ?? find(who, [...Object.values(props), ...toys, theCase?.s]);
  if (thing?.toy) return { toy: thing.toy, cls: thing.cls ?? 0 };
  if (thing?.pet) return thing.sounds;
  if (who === 'case') return 'Petz_4_Rez/SOUNDS_CASE';
  if (who === 'case:door' || who === 'adpt:door') return 'Petz_4_Rez/SOUNDS_DOOR';
  return room.sc.sprites?.find((s) => s.id === who)?.sounds || its;
}

// ---------------------------------------------------------------- the lists, and the files

const FIRST_LINE = 'Sounds root path=';
/** One name a line after the first; an empty line ends it. */
export function parseSoundList(text: string): { readonly names: readonly string[] } | null {
  const [first, ...names] = text.replace(/\r/g, '').split('\n'), end = names.indexOf('');
  return first!.startsWith(FIRST_LINE) ? { names: end < 0 ? names : names.slice(0, end) } : null;
}

/** What is in each folder of the game's files. */
export type SoundFolders = Readonly<Record<string, readonly string[] | undefined>>;
const EVERYBODYS = ['Petz_4_Snd', 'Dogz_4_Snd', 'Catz_4_Snd', 'Petz_4_Rez', 'Dogz_4_Rez', 'Catz_4_Rez'];
const bare = (file: string): string => file.replace(/\.[^.]*$/, '').toUpperCase();

/** All the sound files there are. */
export class SoundFiles {
  private readonly known = new Map<string, Map<string, string>>();
  constructor(private readonly files: SoundFolders) {}

  /** Its path: only the last part of the name counts, and its owner's own folder comes first. */
  find(name: string, folder: string): string | null {
    const file = name.split(/[\\/]/).at(-1)!;
    if (!/\.wav$/i.test(file)) return null;
    for (const f of [folder, ...EVERYBODYS]) {
      let sounds = this.known.get(f);
      if (!sounds) this.known.set(f, sounds = new Map((this.files[`${f}/WAV`] ?? []).map((q) => [bare(q), q])));
      const found = sounds.get(bare(file));
      if (found) return `${f}/WAV/${found}`;
    }
    return null;
  }

  /** The file of a list, "folder/name". */
  list(key: string): string | null {
    const at = key.lastIndexOf('/'), folder = key.slice(0, at), file = this.files[`${folder}/TXT`]?.find((f) => f.toUpperCase() === `${key.slice(at + 1).toUpperCase()}.TXT`);
    return file ? `${folder}/TXT/${file}` : null;
  }
  /** A toy's. `short`: the name of its files. Where the list has another name the toy is not heard (the Green Carpet, the Clown Hat). */
  async toyList({ toy, cls }: Exclude<SoundList, string>, short: (toy: string) => Promise<string | null>): Promise<string | null> {
    const name = toy.replace(/ /g, '_'), folder = !this.files[`Toyz/${name}/TXT`] && this.files[`Clothes/${name}/TXT`] ? `Clothes/${name}` : `Toyz/${name}`;
    const base = cls ? CLASS_SOUNDS[toy]?.[cls] ?? null : await short(toy).catch(() => null);
    return base === null ? null : this.list(`${folder}/SOUNDS_${base}`);
  }
}

// ---------------------------------------------------------------- what the player wants to hear

interface Wishes {
  /** Sounds at all; those of the rooms; only while the game has the focus, which it has. */
  readonly playsSounds?: unknown; readonly playsRoomSounds?: unknown; readonly onlyInFront?: unknown; readonly focused?: unknown;
}
export function audible<E extends GameEvent>({ playsSounds: any, playsRoomSounds: ofRooms, onlyInFront: inFront, focused: focus }: Wishes, events: readonly E[]): E[] {
  if (!any || (inFront && !focus)) return events.filter(([, , what]) => !isSound(what));
  return events.filter(([, who, what]) => ofRooms || !(what === 'sound' && who === null));
}
