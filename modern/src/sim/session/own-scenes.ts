// The scenes that players made with the original's Playscene Editor: files that the player brings, which are kept beside
// the pets. Each becomes a place of the game (rooms/own-scene.ts), under "Custom Scenes" in the Go To menu, where they
// are brought in and removed too. Those that he makes here (shell/scene-editor.ts) come the same way.
//
// Nothing in a file is trusted: one that cannot be read, or whose scene cannot be made, changes nothing.
import { readScene, UnreadableScene, type SceneTrouble } from '../files/scene-file';
import { loadToyzArea, toysToLoad } from '../keeping/records';
import { asHome, asKeeping, rehome } from '../keeping/homes';
import { middle } from '../toys/geometry';
import { moveTo } from '../toys/moving';
import { clipToPlaypen } from '../toys/place';
import { Motion, stateOf } from '../toys/state';
import type { ToySprite } from '../toys/types';
import { loadScene, type Recipe } from '../scene/loading';
import type { Scene } from '../scene/scene';
import type { SceneSprite } from '../scene/types';
import { OwnPlace, OwnRoom } from '../rooms/own-scene';
import { fromTrueColours, readOwnPicture } from '../rooms/own-pictures';
import type { Task } from './asking';
import type { Game } from './game';
import type { Item } from './go-to-menu';
import { Place } from './place';
import { textOf } from './words';

const MENU = 11008, NO_SCENES = 20116, NONE = 7180;
/** From these on: go there; remove it. */
const GO = 12000, ADD = 13000, REMOVE = 13001, END = 14000;
const HOME = 'Family Room', ENDING = '.env';
/** Names that something else goes by in what is kept, though no place has them. */
const NOT_FREE = ['Crib'];
const LONGEST = 60;

export interface SceneFileChosen { readonly name: string; readonly bytes: Uint8Array }

const places = (game: Game): Place[] => game.areas.filter((p) => p.isOwn);
const withoutEnding = (file: string): string => file.replace(/\.env$/i, '');
/** As the original finds them. */
const fileNames = (game: Pick<Game, 'scenes'>): string[] => [...game.scenes.keys()].sort((a, b) => { const [x, y] = [a.toLowerCase(), b.toLowerCase()]; return x < y ? -1 : x > y ? 1 : 0; });

// ---------------------------------------------------------------- the menu

/** "&" in a menu's text underlines what follows. */
const inMenu = (name: string): string => name.replace(/&/g, '&&');

export function ownSceneItems(game: Game): Item {
  const own = places(game), files = fileNames(game), line: Item = { id: 0, text: '', sep: true };
  const go = own.map((p, i): Item => ({ id: GO + i, text: inMenu(p.name), disabled: p === game.current }));
  return { id: MENU, text: 'Custom Scenes', sub: [...(go.length ? go : [{ id: NO_SCENES, text: textOf(game, NONE), disabled: true }]), line, { id: ADD, text: 'Add a Playscene...' },
    ...(files.length ? [{ id: MENU, text: 'Remove a Playscene', sub: files.map((file, i): Item => ({ id: REMOVE + i, text: inMenu(withoutEnding(file)) })) }] : [])] };
}
/** The name of the place this item leads to. */
export const ownSceneOf = (game: Game, id: number): string | null => (id >= GO && id < ADD ? places(game)[id - GO]?.name ?? null : null);
/** The icon its maker gave it; null: none; undefined: the item leads to no such place. */
export function ownSceneIcon(game: Game, id: number): Uint8Array | null | undefined {
  const place = id >= GO && id < ADD ? places(game)[id - GO] : undefined;
  return place && (place.run!.user as unknown as OwnPlace).plan.icon;
}
export const isAboutOwnScenes = (id: number): boolean => id >= ADD && id < END;

export function* ownSceneCommand(game: Game, id: number): Task {
  if (id === ADD) yield* choose(game);
  else {
    const file = fileNames(game)[id - REMOVE];
    if (file !== undefined) yield* remove(game, file);
  }
}

// ---------------------------------------------------------------- making the places

/** With the session's other places. A file that cannot be used stays where it is, for the player to remove. */
export async function makeOwnScenes(game: Game, only: readonly string[] | null): Promise<void> {
  for (const file of fileNames(game)) {
    const name = withoutEnding(file);
    if (game.find(name) || (only && !only.includes(name))) continue;
    try { game.areas.push(await makePlace(game, name, game.scenes.get(file)!)); } catch (e) { game.event(null, 'sceneTrouble', name, String(e)); }
  }
}

async function makePlace(game: Game, name: string, bytes: Uint8Array): Promise<Place> {
  const plan = readScene(bytes), { background, picture } = plan;
  const decoded = background && picture && !readOwnPicture(picture) ? await game.decodePicture?.(picture).catch(() => null) : null;
  const own = new OwnPlace(name, plan, decoded ? fromTrueColours(decoded) : null), before = game.sidRuns.length;
  try {
    const run = await loadScene(game.io, name, game as never, { kind: OwnRoom, own: own as unknown as Recipe['own'], state: { product: game.shl.product, flags: {}, choices: {} }, palette: game.pal, inverse: game.itable });
    if (game.localAhead) (run as { clock?: () => number[] }).clock = () => game.wallClock();
    return new Place(name, 0, run);
  } catch (e) {
    game.sidRuns.splice(before);
    throw e;
  }
}

// ---------------------------------------------------------------- bringing them in

function* choose(game: Game): Task {
  game.shl.dialogsOpen += 1;
  const files: SceneFileChosen[] | null = yield { kind: 'files', title: 'Add a Playscene', accept: ENDING };
  game.shl.dialogsOpen -= 1;
  if (files?.length) yield* addScenes(game, files);
}

const TOLD: Readonly<Record<SceneTrouble, string>> = {
  program: '"%s" is one of the game\'s own scenes, or another program, and not a scene made with the Playscene Editor. The game\'s own scenes are all here already.',
  other: '"%s" is not a scene made with the Playscene Editor.',
  version: '"%s" was made with a Playscene Editor of another version than those of Petz 4.0 and 4.2, and cannot be read here.',
  damaged: '"%s" is damaged: it cannot be read to its end.',
};
/** Why it cannot be read. */
export const whyNot = (error: unknown, name: string): string => TOLD[error instanceof UnreadableScene ? error.trouble : 'damaged'].replace('%s', () => name);
const NOT_MADE = '"%s" could not be brought into the game.', KNOWN = '"%s" is here already.';

/** The files were chosen, or dropped on the page. */
export function* addScenes(game: Game, files: readonly SceneFileChosen[]): Task {
  game.shl.dialogsOpen += 1;
  const come: string[] = [];
  for (const { name: file, bytes } of files) {
    const trouble = yield* add(game, file, bytes, come);
    if (trouble) yield* say(game, trouble.replace('%s', () => file));
  }
  const [one] = come;
  let go = false;
  if (come.length === 1) go = yield* ask(game, `"${one}" is in the Go To menu now, under Custom Scenes. Do you want to go there?`);
  else if (one) yield* say(game, `${come.length} playscenes are in the Go To menu now, under Custom Scenes.`);
  game.shl.dialogsOpen -= 1;
  if (go) game.goToAreaByName(one!);
}

function* add(game: Game, file: string, bytes: Uint8Array, come: string[]): Generator<unknown, string | null, any> {
  try { readScene(bytes); } catch (e) { return TOLD[e instanceof UnreadableScene ? e.trouble : 'damaged']; }
  if ([...game.scenes.values()].some((known) => known.length === bytes.length && known.every((b, i) => b === bytes[i]))) return KNOWN;
  const name = freeName(game, file);
  let trouble: string | null = null;
  const made = makePlace(game, name, bytes).then((place) => {
    game.areas.push(place);
    game.scenes.set(`${name}${ENDING}`, bytes.slice());
    come.push(name);
    return true;
  }, (e) => { trouble = e instanceof UnreadableScene ? TOLD[e.trouble] : NOT_MADE; return true; });
  yield { kind: 'wait', text: 'The playscene is being set up...', until: made };
  return trouble;
}

/** Without what cannot be seen or is in no file's name. */
export const legalName = (name: string): string => name.replace(/[\\/:*?<>|"\p{C}]/gu, '').slice(0, LONGEST).trim();
/** The file's; a number after it when some place has it. */
function freeName(game: Game, file: string): string {
  const legal = legalName(withoutEnding(file.replace(/^.*[\\/]/, ''))) || 'Playscene';
  const taken = new Set([...game.areas.map((p) => p.name), ...fileNames(game).map(withoutEnding), ...NOT_FREE].map((n) => n.toLowerCase()));
  let name = legal;
  for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${legal} (${n})`;
  return name;
}

// ---------------------------------------------------------------- one that was made or changed here

/** What the page's editor is told of those that are here. */
export const ownSceneFiles = (game: Game): { readonly name: string; readonly bytes: Uint8Array; readonly isHere: boolean }[] =>
  fileNames(game).map((file) => ({ name: withoutEnding(file), bytes: game.scenes.get(file)!, isHere: withoutEnding(file) === game.current.name }));

/** It takes the place of the one that has its name, if there is one: what lies there goes on lying there. */
export function* saveScene(game: Game, wanted: string, bytes: Uint8Array): Task {
  const legal = legalName(wanted), file = fileNames(game).find((f) => same(withoutEnding(f), legal)), name = file === undefined ? legal : withoutEnding(file);
  game.shl.dialogsOpen += 1;
  const go = yield* save(game, name, bytes, file);
  game.shl.dialogsOpen -= 1;
  if (go) game.goToAreaByName(name);
}

function* save(game: Game, name: string, bytes: Uint8Array, file: string | undefined): Generator<unknown, boolean, any> {
  if (!name) { yield* say(game, textOf(game, NO_NAME)); return false; }
  if ([...game.areas.filter((p) => !p.isOwn).map((p) => p.name), ...NOT_FREE].some((n) => same(n, name))) {
    yield* say(game, `"${name}" is a place of the game. Your playscene needs another name. It was not saved.`);
    return false;
  }
  if (file !== undefined && numberOf(game.scenes.get(file)!) !== readScene(bytes).number && !(yield* ask(game, `The name "${name}" is already taken. Do you want to overwrite this playscene?`))) return false;

  // (what lies in the one that is there comes over from there, not from what was last kept of it)
  const old = places(game).find((p) => p.name === name), kept = old ? HOST_KEYS.map((what) => `Host ${name}'s ${what}`).flatMap((key) => (game.reg.get(key, null) === null ? [] : [[key, game.reg.get(key, null)] as const])) : [];
  for (const [key] of kept) game.reg.delete(key);
  let made: Place | null = null;
  const until = makePlace(game, name, bytes).then((p) => { made = p; }, (e) => game.event(null, 'sceneTrouble', name, String(e))).then(() => { for (const [key, value] of kept) game.reg.set(key, value); });
  yield { kind: 'wait', text: 'The playscene is being set up...', until };
  const place = made as Place | null;
  if (!place) { yield* say(game, `${NOT_MADE.replace('%s', () => name)} It was not saved.`); return false; }

  const at = old ? game.areas.indexOf(old) : game.areas.length;
  if (old) empty(game, old, place.run!);
  game.areas.splice(at, 0, place);
  game.scenes.set(file ?? `${name}${ENDING}`, bytes.slice());
  return yield* ask(game, `Your playscene "${name}" has been saved. It is in the Go To menu, under Custom Scenes. Do you want to go there?`);
}
const NO_NAME = 8004, HOST_KEYS = ['ListSize', 'AlpoInfo'];
/** null: that file cannot be read. */
function numberOf(bytes: Uint8Array): number | null { try { return readScene(bytes).number; } catch { return null; } }
const same = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();

function* say(game: Game, text: string): Task {
  game.dlg.skipFrames += 1;
  yield { kind: 'message', caption: TITLE, text };
}
const TITLE = 'Playscenes', YES = 6;
function* ask(game: Game, text: string): Generator<unknown, boolean, any> {
  game.dlg.skipFrames += 1;
  return (yield { kind: 'message', caption: TITLE, text, yesno: true })?.id === YES;
}

// ---------------------------------------------------------------- removing one

function* remove(game: Game, file: string): Task {
  const name = withoutEnding(file);
  game.shl.dialogsOpen += 1;
  const sure = yield* ask(game, `Do you want to remove the playscene "${name}"? Toyz that are there go to the Family Room. To have the playscene again you need its file "${file}".`);
  if (sure) {
    const home = game.find(HOME)!.run!, place = places(game).find((p) => p.name === name);
    if (place) empty(game, place, home);
    else {
      // (one that could not be made: what was kept of it goes the same way)
      const toys = toysToLoad(game.reg, name);
      yield { kind: 'wait', text: 'The toyz are being moved...', until: Promise.all(toys.map((toy) => home.loadToy(game.io, toy))).then(() => true, () => false) };
      try { loadToyzArea(home as never, name); } catch (e) { game.event(null, 'sceneTrouble', name, String(e)); }
    }
    for (const what of ['ListSize', 'AlpoInfo', 'OnceOnly']) game.reg.delete(`Host ${name}'s ${what}`);
    if (game.reg.get("Oberon's Area", HOME) === name) game.reg.set("Oberon's Area", HOME);
    game.scenes.delete(file);
  }
  game.shl.dialogsOpen -= 1;
}

/** Everybody and everything leaves it, and it is no place any more. `home`: where its things go. */
function empty(game: Game, place: Place, home: Scene): void {
  const run = place.run!, own = run.user as unknown as OwnPlace;
  // The case and all pets, those in baskets too, are where the player is; but not in the Adoption Center, where neither may be: there they wait.
  if (game.current === place || game.case.run === run || game.allPets().some((b) => b.pet.run === run)) {
    game.goToAreaByName(HOME);
    game.travel();
  }

  // its things: those that lie there, and those that are in the case or in a pet's mouth by now
  for (const [toy, kit] of run.toyKit) if (!home.toyKit.has(toy)) home.toyKit.set(toy, kit);
  for (const [path, strip] of run.toyStrips) if (!home.toyStrips.has(path)) home.toyStrips.set(path, strip);
  for (const s of [...run.area]) {
    if (s.toy === HOLE) for (const buried of (s.vars.hosted ?? []).splice(0)) if (buried?.toy) takeHome(game, run, home, buried as ToySprite);
    if (s.toy && s.toy !== HOLE && s.toy !== EARTH) takeHome(game, run, home, s as unknown as ToySprite);
  }
  for (const t of [...run.toys]) rehome(asKeeping(game), t, asHome(home));

  own.forget(run);
  game.areas.splice(game.areas.indexOf(place), 1);
  game.sidRuns.splice(game.sidRuns.indexOf(run), 1);
}
const HOLE = 'Hole', EARTH = 'Dirt';

/** It lies on the floor of the other room. */
function takeHome(game: Game, run: Scene, home: Scene, t: ToySprite): void {
  const s = t as unknown as SceneSprite;
  if (run.inArea(t)) run.areaRemove(s);
  run.remInHost(s);
  delete t.vars.host_toy;
  rehome(asKeeping(game), t, asHome(home));
  const [x, y] = middle(t.rect), floor = home.surface!.horizonAt(x);
  moveTo(t, [x, y + Math.max(0, floor - t.rect[3])]);
  Object.assign(stateOf(t), { fresh: true, motion: Motion.floor, ledge: null, speed: 0 });
  home.moveToArea(s);
  clipToPlaypen(home.forToys, t);
}
