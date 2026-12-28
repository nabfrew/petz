// The pet that visits a far place: of a breed, but in looks (and a costume) of the scene's own. It is made on the spot,
// and new each time, or (OB-281) the same that was there before; what that takes is loaded with the scene.
import { PORT_RULES, isOn } from '@/core/fixes';
import { fixesOf, type Draws } from '@/sim/context';
import { PetSprite } from '../body/pet-sprite';
import { loadScpFor, type ScriptFile } from '../body/script-file';
import { Channel } from '../body/fudgers';
import { loadDescribed } from '../clothes/labels';
import { colourTables } from '../draw/drawer';
import { PetDrawer } from '../draw/pet-drawer';
import { BREEDS, looksFile } from '../looks/breeds';
import type { Brain } from '../mind/brain';
import { comeFromOutside } from '../mind/goals/passing-through';
import { GoalToken } from '../mind/goal-tokens';
import { areaHost, collect, isPet, M_ALL, PetzMatch, spriteId, type Sprite, type Thing } from '../mind/sprites';
import { Ball, Goal, Need, Priority } from '../mind/words';
import { ReturningHost, keepHost, knownHost } from '../files/host-file';
import { identHash } from '../pet/pet-ids';
import { NewPet, timeNow } from '../pet/petinit';
import { brainTables } from '../pet/petbrain';
import { readTips, tell, type Tip } from '../session/tips';
import { putInScene } from '../toys/holding';
import type { RoomRun } from './room';
import type { Visitor } from './visitors';

type Story = readonly Tip[];
interface Kit {
  readonly breed: string; readonly drawer: PetDrawer; readonly movements: ReadonlyMap<number, ArrayBuffer>;
  readonly scripts: ScriptFile; readonly tables: unknown; readonly story: Story;
}
/** Of every scene that has visitors: what they need, by the name of their looks, and how many there have been. */
const scenes = new WeakMap<object, { readonly kits: Map<string, Kit>; came: number }>();

export type VisitorPet = Brain & { noSave?: boolean; bevents?: Story; host: unknown; isOut: number; start(): void; moveAlpoToHere(): void; resetPet(): void; enterBackyard(): void };

/** To be called with every scene that has visitors, before anybody comes. */
export async function loadVisitors(io: any, run: RoomRun, visitors: readonly Visitor[]): Promise<void> {
  const file = (name: string): Promise<any> => io.fetchJson(name);
  const art = { ...io, manifest: io.manifest ?? await file('manifest.json'), palette: io.palette ?? await file('palette.json'), exeTables: io.exeTables ?? await file('exe_tables.json') };
  const colors = colourTables(art.palette), loaded = new Map<string, Promise<ArrayBuffer>>(), its = new Map<string, Kit>();
  const fetchOnce = (path: string): Promise<ArrayBuffer> => { if (!loaded.has(path)) loaded.set(path, art.fetchBuf(path)); return loaded.get(path)!; };
  scenes.set(run, { kits: its, came: 0 });
  for (const [breed, looks, story] of visitors) {
    if (!art.manifest[`${breed}/LNZ`]) continue;                                                // (of the game that is not there)
    const own = looksFile(breed)!, folder = `Area/${run.name}`;
    const drawer = await PetDrawer.create(art, `${folder}/LNZ/${looks.replace(/\.lnz$/i, '').toUpperCase()}.lnz`, { seed: 0, randSeed: 1, colors, textureDirs: [breed], breed } as never);
    await loadDescribed(art, drawer.L as never);
    const movements = new Map(await Promise.all(drawer.bdtPaths().map(async ([group, path]) => [group, await fetchOnce(path)] as const)));
    const hasScripts = !BREEDS[breed]!.host?.lacksScript || isOn(fixesOf(run as never), 'OB-493');
    its.set(looks, { breed, drawer, movements, scripts: await loadScpFor(art, own, drawer.xb.species, hasScripts), tables: await brainTables(art, own),
      story: readTips(new TextDecoder('latin1').decode(await art.fetchBuf(`${folder}/TXT/${story.replace(/\.txt$/i, '').toUpperCase()}.txt`)), PORT_RULES) });
  }
}

/** Not with so many pets about. */
const CROWD = 3;
/** Twice in so many percent of the cases nobody comes after all. */
const NOBODY = 85;
/** Pets go by numbers from here on. */
const FIRST_ID = 3000;
const GROWN = 100;
/** A game with nothing but dogs has no cat visiting, and the other way round. */
const Product = { dogs: 1, both: 2 } as const;

/** Somebody comes, or null. */
export function invite(run: RoomRun, dice: Draws, dog: Visitor, cat: Visitor): VisitorPet | null {
  const session = run.session as any;
  if (session?.shl?.noHosts) return null;                                                      // (a setting: no visitors)
  if (collect(areaHost(run as never), new PetzMatch(M_ALL), 0, run as never).length >= CROWD) return null;
  if (dice.percent(NOBODY) || dice.percent(NOBODY)) return null;
  const product = run.st.product ?? Product.both;
  const visitor = product === Product.dogs || (product === Product.both && dice.percent(50)) ? dog : cat;
  const id = session ? session.newSessionId(FIRST_ID) : freeId(run), b = make(run, visitor), { story } = scenes.get(run)!.kits.get(visitor[1])!, { sprite } = b;
  sprite.sid = id;
  b.bevents = story;
  b.gm.setGoalProcessing(false);
  b.behindDoor = 0;
  Object.assign(sprite.vars!, { onlyVisiting: true });                                                            // (it is never saved; the paint brush in the screen saver asks)
  b.isOut = 1;
  for (const size of [Channel.BallScale, Channel.PetScale]) {
    const fudger = b.vm.fudge.fudgers[size]!;
    fudger.aimOff = 1;
    fudger.setFudgerNow(0);
  }
  b.bio[Need.age]!.setVal(GROWN);
  b.moveAlpoToHere();
  comeFromOutside(b);
  if (!b.gm.processing) b.gm.processing = true;
  const told = dice.int(story.length);
  run.event(sprite as never, 'banner', story[told]!.text);
  tell(run, story, told);
  return b;
}

function freeId(run: RoomRun): number {
  const used = new Set([...(run.area as unknown as Sprite[]), ...((run as any).crib as Sprite[])].filter(isPet).map(spriteId));
  let id = FIRST_ID;
  while (used.has(id)) id++;
  return id;
}

function make(run: RoomRun, [, looks, , key, female]: Visitor): VisitorPet {
  const scene = scenes.get(run)!, kit = scene.kits.get(looks)!, session = run.session as any, breed = session?.downloads.petz.find((d: any) => d.module === kit.breed), number = scene.came++;
  const isKept = session && breed && key && isOn(fixesOf(run as never), 'OB-281'), known = isKept ? knownHost(session, key, breed) : null, females = female ? 100 : 0;
  const its = known ? new ReturningHost(kit.breed, females, known) : new NewPet(kit.breed, females, { host: true, lnzSeed: 0, fur: 'lnz' });
  const guid = known?.guid ?? identHash(`host:${run.name}:${timeNow(run)}:${number}`);
  its.li = { guid };
  if (breed) its.cls = breed.id;
  const pet = new PetSprite(run as never, kit.drawer, (group) => kit.movements.get(group)!, kit.scripts, [], [0, 0], `host:${number}`, kit.tables, { breed: looksFile(kit.breed), host: true, newpet: its as never, start: false });
  const b = pet.brain as unknown as VisitorPet, { id } = pet.s;
  (run.beh as Record<string, unknown>)[id] = pet;
  (run.props as Record<string, unknown>)[id] = pet.s;
  its.finish(b);
  pet.vm.sprite = pet;
  b.start();
  b.host = null;
  if (isKept) b.areaSetHostCharacterInfo = () => keepHost(session, key, breed, guid, b);
  if (session) {
    b.noSave = true;
    whenGone(b, () => session.petFreed(b));
  }
  return b;
}

export function whenGone(b: VisitorPet, say: () => void): void { ((b.sprite as { dlinks?: (() => void)[] }).dlinks ??= []).push(say); }

/** What it has to do: walk through the scene, and leave the present on the way. */
export function passThrough(b: VisitorPet, gift: Thing, forWhom: Thing): void {
  b.gm.deleteAllGoalsBeyondIndex(-1, false);
  b.gm.addGoal(new GoalToken(Goal.HostPassThrough, Priority.must, gift, forWhom, -1, -1, -1));
}

/** It carries a toy in its mouth. */
export function giveIt(run: RoomRun, b: VisitorPet, name: string): Thing {
  const toy = run.makeToy(name) as unknown as Sprite;
  putInScene(run as never, toy as never);
  b.attachSprite(toy, b.mapFromUBall(Ball.mouth), 0, -1, null, 1, 0);
  b.setUsed(toy);
  return toy;
}
