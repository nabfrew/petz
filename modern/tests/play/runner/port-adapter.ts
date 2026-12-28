// The faithful version's engine (imported as '@engine/...': which one, tests/support/port.mjs says) behind the runner's interface. All the
// knowledge of the faithful version's fields is in this file and in port-names.ts; adapter.ts says what each number means.
//
// Two things here are not obvious:
// - The faithful version has one random stream, and it is seeded again from the clock whenever a pet's or
//   toy's looks are loaded (as the original does). A session is therefore given its seed as the
//   machine's uptime, like the faithful version's own page does. Uptimes are drawn far apart from the seed:
//   with neighbouring ones, two sessions would now and then run on the same stream.
// - Drawing is part of the simulation. When the stage has drawn a sprite it moves the sprite's
//   animation on to its next pose, before the other things of that frame look at it; it also keeps
//   the balls' depth order that a hand on the pet is tested against. The engine run with no stage
//   at all (`stage: null`) is therefore another game: pets greet the player about a fifth shorter.
//   So the stage is always there, and without `draw` only its pixels are left out (`withoutPixels`).
//   What remains is that rough lines are drawn with random numbers from the one stream: with and
//   without `draw`, the same seed gives two different sessions, but of the same game.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
// petbrain.js first: the brain's modules import each other in a circle that only works from there
import * as PetBrain from '@engine/petbrain.js';
import { Goal, State } from '@/sim/mind/words';
import * as Goals from '@engine/goalmanager.js';
import { Oberon, preloadStoredClothes } from '@engine/oberon.js';
import * as Shell from '@engine/shell.js';
import { buildITable, loadGamePalette } from '@engine/render.js';
import { PetSprite } from '@engine/petsprite.js';
import { PetDrawer, makeColorTables } from '@engine/pet.js';
import { loadScpFor } from '@engine/scriptvm.js';
import { breedLnz } from '@engine/adoption.js';
import { BREED_INIT } from '@engine/breedinit.js';
import { makeFamily, storedMixedKits } from '@engine/born.js';
import { GOAL_MATE } from '@engine/goallove.js';
import { kitLnz } from '@engine/genetics.js';
import { preloadLnzKits } from '@engine/clothes.js';
import { CLASS_SOUNDS, bankFor, parseSoundList } from '@/platform/sound-files';
import { spriteItems, toyBase } from '@engine/scene.js';
import { applyInput, startSessionVoice } from '@engine/voice.js';
import { frameMs } from '@/core/pace';
import { APP_FIXES, PORT_RULES } from '@/core/fixes';
import { newContext, type SessionContext } from '@/sim/context';
import { Rng } from '@/core/random';
import { NEEDS, type DialogView, type EngineAdapter, type EngineSession, type FrameEvent, type FrameResult, type Mood, type Need,
  type PetView, type PointerOp, type Rect, type SessionSpec } from './adapter';
import { useBakedLooks } from '@/sim/looks/variants';
import { BreedLibrary } from '@/sim/family/breed-library';
import { nodeData, type GameData } from './node-data';
import { madeUpScenes } from './made-up-scenes';
import { petContents } from './pet-contents';
import { namePort, namePortClasses } from './port-names';

const { Registry } = Shell;
// (what follows uses our names for the fields of either)
if (__PETZ_ENGINE__ === 'port') namePortClasses(Shell, PetBrain, Goals);
const { GoalManager, GoalToken, dllState } = Goals;
/** What is remembered of a pet. (Its class is in a module that is gone from the game.) */
const recordOf = (b: any): any => { if (__PETZ_ENGINE__ === 'port') namePort('petInfo', Object.getPrototypeOf(b.petzinfo)); return b.petzinfo; };

/** 3 January 2000, ten in the morning. */
export const DEFAULT_START = Date.UTC(2000, 0, 3, 10) / 1000;
/** The pets were adopted, and last out, an hour before the session. */
const SINCE_ADOPTION = 3600;
/** A mother carries her young for two days. (Of a longer time without the game only one day counts.) */
const DAY = 86400;
const ADOPTION_CENTER = 'Adoption Center';
/** The adoption board's menu of breeds starts at this number. */
const MENU_BASE = 3000;
const ADOPT_REQUEST = 4;
/** Instead of a pet's place in the session's list: the baby that one of them looks after. */
const BABY = -1;

const context = (spec: SessionSpec, part: string): SessionContext =>
  newContext(frameMs(spec.pace), spec.rules === 'game' ? APP_FIXES : PORT_RULES, new Rng(spec.seed).fork(part));

/** The emotion number of each mood in the faithful version's emotion tokens. */
const EMOTION: Record<Mood, number> = { happy: 1, sad: 2, angry: 4, craving: 5, afraid: 6, jealous: 8, ashamed: 10 };
const NEED_INDEX = Object.fromEntries(NEEDS.map((n, i) => [n, i])) as Record<Need, number>;

const SOUND_EVENTS = new Set(['sound', 'sound_global', 'sound_file', 'user_sound', 'cursor.playSoundIndex', 'cursor.sound']);
/** Events with which the faithful version says that something is missing, went wrong, or hit a known crash. */
const NAMES = { goal: Object.keys(Goal), state: Object.keys(State) };
const isNote = (what: string): boolean => /(^|\.)(unported|error|bug|null_registry|full)$/.test(what);

// Goals started, seen where the goal manager notes down that a goal begins. Installed once for the
// engine in memory; it only looks. `watching` is the session being stepped.
let watching: { pet: any; goal: number }[] | null = null;
const GM = GoalManager.prototype as any;
const noteGoal = GM.setGoalHistory;
GM.setGoalHistory = function (goal: number, t: number): unknown {
  watching?.push({ pet: this.pet, goal });
  return noteGoal.call(this, goal, t);
};

/** The pets' files; tells of every write. */
class PetFiles extends Map<string, Uint8Array> {
  written: string[] = [];
  override set(k: string, v: Uint8Array): this {
    this.written?.push(k);
    return super.set(k, v);
  }
}

class Engine {
  private readonly pools = new Map<string, any[]>();
  private constructor(readonly data: GameData, readonly io: any, readonly pal: any, readonly itable: any, readonly colors: any,
    /** For reading pets' files: ours, whichever engine this is. */
    readonly library: BreedLibrary,
    /** Toy (as its folder is called) -> the name its files go by. */
    private readonly toyBases: ReadonlyMap<string, string>) {}

  static async load(root?: string): Promise<Engine> {
    const data = nodeData(root);
    const [manifest, palette, exeTables] = await Promise.all(['manifest.json', 'palette.json', 'exe_tables.json'].map((f) => data.fetchJson(f)));
    useBakedLooks(await data.fetchJson('looks.json').catch(() => null));
    const io = { fetchBuf: data.fetchBuf, fetchJson: data.fetchJson, manifest, palette, exeTables };
    const pal = loadGamePalette(palette);
    const bases = new Map<string, string>();
    for (const [dir, files] of Object.entries<string[]>(manifest)) {
      const toy = /^(?:Toyz|Clothes)\/(.+)\/TXT$/.exec(dir)?.[1];
      if (toy && files.some((f) => /^SOUNDS_/i.test(f))) bases.set(toy, await toyBase(io, toy));
    }
    return new Engine(data, io, pal, buildITable(pal), makeColorTables(palette), await BreedLibrary.load(io), bases);
  }

  /** What a pet is made of (drawing data, animations, tables): loaded before the frame that needs it. */
  private async kit(name: string): Promise<any> {
    const { io } = this;
    const [lnz, child] = kitLnz(name);
    const pd = await PetDrawer.create(io, lnz, { seed: 0, randSeed: 1, colors: this.colors, child });
    await preloadLnzKits(io, pd.adult);
    const groups = new Map<string, ArrayBuffer>();
    for (const [g, p] of pd.bdtPaths()) groups.set(g, await io.fetchBuf(p));
    return { pd, getBdt: (g: string) => groups.get(g), scp: await loadScpFor(io, lnz, pd.xb.species), tables: await PetBrain.brainTables(io, lnz) };
  }

  short(name: string, n: number): boolean { return (this.pools.get(name)?.length ?? 0) < n; }
  async refill(name: string, n: number): Promise<void> {
    const q = this.pools.get(name) ?? [];
    this.pools.set(name, q);
    while (q.length < n) q.push(await this.kit(name));
  }
  take(name: string): any {
    const k = this.pools.get(name)?.shift();
    if (!k) throw new Error(`headless: nothing loaded for a pet of ${name}`);
    return k;
  }

  /** The names of a bank's sounds ('Catz/Calico/CASND'), or null: a toy without one is silent, and its sounds go by number. */
  private readonly banks = new Map<string, readonly string[] | null>();
  soundName(bank: string | { toy: string; cls: number }, index: number): string {
    const key = typeof bank === 'string' ? bank : `toy ${bank.toy} ${bank.cls}`;
    let names = this.banks.get(key);
    if (names === undefined) {
      const m = this.io.manifest;
      let dir: string, file: string | undefined;
      if (typeof bank === 'string') {
        const i = bank.lastIndexOf('/');
        dir = bank.slice(0, i);
        file = (m[`${dir}/TXT`] ?? []).find((f: string) => f.replace(/\.txt$/i, '').toUpperCase() === bank.slice(i + 1).toUpperCase());
      } else {
        const u = bank.toy.replace(/ /g, '_');
        dir = m[`Toyz/${u}/TXT`] ? `Toyz/${u}` : `Clothes/${u}`;
        // (some toys come in several kinds, each with sounds of its own)
        const base: string | undefined = bank.cls ? CLASS_SOUNDS[bank.toy!]?.[bank.cls] : this.toyBases.get(u);
        file = (m[`${dir}/TXT`] ?? []).find((f: string) => f.toUpperCase() === `SOUNDS_${base?.toUpperCase()}.TXT`);
      }
      const text = file ? this.data.readText(`${dir}/TXT/${file}`) : null;
      names = text === null ? null : (parseSoundList(text)?.names ?? null);
      this.banks.set(key, names ?? null);
    }
    return names?.[index] ?? `${index}`;
  }
}

function moduleOf(downloads: any[], breed: string): any {
  const flat = (s: string): string => s.replace(/_/g, ' ').toLowerCase();
  const d = downloads.find((e) => [e.display, e.breed, e.module.split('/')[1]].some((n) => flat(String(n)) === flat(breed)));
  if (!d) throw new Error(`headless: no breed '${breed}' (${downloads.map((e) => e.display).join(', ')})`);
  return d;
}

/** The faithful version also marks the closets as filled, and writes something down about who visits (OB-281), though nobody ever asks. */
const NOT_KEPT = /^Host (Toy Closet \d+|Clothes Closet \d+)'s OnceOnly$|^\w+ (Cat|Dog)HostInfo Key$|^Playscene Editor Advanced$/;

const uptime = (seed: number, label: string): number => 17 * (1 + new Rng(seed).fork(`headless/${label}`).int(60_000_000));

/** Leaves out the stage's pixels, and nothing else that drawing does. */
function withoutPixels(stage: any): void {
  stage.fillSavePort = stage.copySavePort = (): void => {};
  stage.drawClipped = (_port: unknown, p: any, _clip: unknown, st: unknown): void => {
    const body = p.pet ?? p.ballz ?? p.mouseObj;
    if (body) {
      // a pet on its way through the door is not drawn (PetSprite.draw)
      const b = p.pet?.brain;
      if (b && !(b.isShown ?? 1) && (b.sm.cur === 0x0e || b.sm.cur === 0x48)) return;
      body.xb.display(body.vm.nbs, [p.rect[0], p.rect[1]]);
    } else if (!p.petDraw && !p.shelf && !p.caseDraw) spriteItems(p, st);     // some toys work out their parts here
  };
}

/**
 * The session's pets, adopted in the Adoption Center the way a player does it: brought out by the
 * board's menu, then the certificate's two dialogs. Returns their files.
 */
async function adopt(en: Engine, spec: SessionSpec, now: number): Promise<{ files: Map<string, Uint8Array>; ids: number[]; names: string[] }> {
  const ob = await Oberon.create(en.io, { uptime: uptime(spec.seed, 'adoption'), registry: new Registry({ 'First Time Run': 0 }), only: ['Family Room', ADOPTION_CENTER],
    store: new PetFiles(), pal: en.pal, itable: en.itable, stage: 'dirty', now: now - SINCE_ADOPTION, kitFor: (l: string) => en.take(l), PetSprite, ours: context(spec, 'adoption') });
  withoutPixels(ob.xstage);
  ob.shl.nextPetIn = 1e9; // no pet comes to the door by itself meanwhile
  const run = (until: () => boolean, what: string, most = 5000): void => {
    for (let i = 0; !until(); i++) {
      if (i === most) throw new Error(`headless: adoption: ${what}`);
      ob.timerFrame();
    }
  };
  run(() => ob.current.name === ADOPTION_CENTER, 'the Adoption Center did not open');
  const board = ob.run.adpt;
  const names: string[] = [];
  for (const [i, p] of spec.pets.entries()) {
    const d = moduleOf(ob.downloads.petz, p.breed);
    await en.refill(breedLnz(en.io.manifest, d.module), 1);
    board.pick = i;
    const b = board.loadPetz(MENU_BASE + ob.downloads.petz.indexOf(d), true, true);
    ob.shl.nextPetIn = 1e9;
    run(() => b.behindDoor === 0, `${p.breed} did not come out`);
    names.push(p.name ?? `Pet${i + 1}`);
  }
  if (new Set(names.map((n) => n.toLowerCase())).size !== names.length) throw new Error('headless: two pets of the same name');
  const pets = board.slots.slice(0, names.length);
  ob.pushRequest(ADOPT_REQUEST);
  run(() => ob.ui !== null, 'no certificate');
  for (const n of names) {
    ob.answer([n, 'Player']);
    ob.answer(true);
  }
  if (ob.ui !== null || ob.adopted.length !== names.length) throw new Error(`headless: adoption: ${JSON.stringify(ob.ui)}`);
  if (spec.litter) {
    const [mother, father] = pets, courting = (b: any): boolean => b.gm?.goals[0].goal === GOAL_MATE;
    run(() => ob.current.name !== ADOPTION_CENTER && pets.every((b: any) => !b.behindDoor), 'they did not come home');
    pets.forEach((b: any, i: number) => { recordOf(b).female = i === 0 ? 1 : 0; });
    run(() => {
      if (!courting(mother) && !courting(father)) {
        for (const b of pets) { b.bio[NEED_INDEX.energy].setVal(90); b.bio[NEED_INDEX.age].setVal(100); }
        father.gm.addGoal(new GoalToken(GOAL_MATE, 100, mother.sprite, mother.sprite, 1, 0, 0));
      }
      return !!recordOf(mother).litterGenes;
    }, `${spec.pets[0]!.breed} and ${spec.pets[1]!.breed} did not mate`, 100_000);                 // (courting is a dance that often goes wrong)
    recordOf(mother).conceivedAt -= DAY;
  }
  for (const [i, b] of pets.entries()) if (spec.pets[i]!.age !== undefined) b.bio[NEED_INDEX.age].setVal(spec.pets[i]!.age);
  ob.quit();
  return { files: new Map(ob.store), ids: ob.adopted.map((e: any) => e.id), names };
}

class PortSession implements EngineSession {
  private views: PetView[] = [];
  private readonly seen = new Map<any, { key: string; index: number }>();
  private readonly keys = new Map<string, number>();
  private readonly toSet: (Partial<Record<Need, number>> | undefined)[];

  private familyToMake: boolean;
  private frame = 0;

  constructor(private readonly en: Engine, private readonly ob: any, private readonly files: PetFiles, private readonly spec: SessionSpec,
    private readonly ids: readonly number[], private readonly wanted: Set<string>) {
    this.familyToMake = !!spec.family;
    this.toSet = spec.pets.map((p) => p.needs);
    files.written = [];
    ob.events.length = 0;
    this.look();
  }

  get area(): string { return this.ob.current.name; }
  pets(): readonly PetView[] { return this.views; }

  prepare(): Promise<void> | null {
    const { ob, en } = this;
    const visitors = ob.current.name === ADOPTION_CENTER || ob.pending?.name === ADOPTION_CENTER;
    const short = [...this.wanted].filter((n) => en.short(n, 2));
    if (visitors) for (const m of Object.keys(BREED_INIT)) { const l = breedLnz(en.io.manifest, m); if (en.short(l, 2)) short.push(l); }
    if (!short.length) return null;
    return (async () => { for (const n of short) await en.refill(n, 2); })();
  }

  step(): FrameResult {
    const { ob } = this;
    const tick = ob.tick;
    const goals: { pet: any; goal: number }[] = (watching = []);
    let events: FrameEvent[];
    try {
      ob.timerFrame();
      if (ob.ended) throw new Error('the game ended with an error, as the original does');
    } finally {
      watching = null;
      this.look();
      events = this.drain(goals);
    }
    if (this.familyToMake && [0, 1].every((i) => this.views.some((v) => v.index === i && v.inPlay))) {
      this.familyToMake = false;
      const [mother, baby] = [0, 1].map((i) => this.ob.allPets().find((b: any) => this.seen.get(b)?.index === i && !b.freed));
      makeFamily(mother, baby, this.spec.pets[1]!.needs?.age ?? 2);
    }
    this.frame++;
    for (const order of this.spec.orders ?? []) if (order.at === this.frame) this.order(order);
    for (const [i, needs] of this.toSet.entries()) {
      if (!needs || !this.views.some((v) => v.index === i && v.inPlay)) continue;
      this.toSet[i] = undefined;
      for (const [n, v] of Object.entries(needs)) this.setNeed(i, n as Need, v);
    }
    return { advanced: ob.tick !== tick, events };
  }

  /** The events the engine logged since the last call; its log is emptied, or it would only grow. */
  private drain(goals: readonly { pet: any; goal: number }[]): FrameEvent[] {
    const { ob, en } = this;
    const out: FrameEvent[] = [];
    for (const g of goals) {
      const k = this.seen.get(g.pet)?.key;
      if (k !== undefined) out.push({ type: 'goal', pet: k, goal: this.goalName(g.pet, g.goal)! });
    }
    const bySprite = new Map<string, any>();
    for (const b of ob.allPets()) bySprite.set(b.pet.s.id, b);
    for (const [, id, what, args] of ob.events) {
      const b = id === null ? undefined : bySprite.get(id);
      if (what === 'pet') {
        if (args[0] !== 'brain') continue;
        if (args[1] === 'newState' && b) out.push({ type: 'state', pet: this.seen.get(b)!.key, state: this.stateName(b, args[2]) });
        else if (isNote(String(args[1]))) out.push({ type: 'note', note: `${args[1]} ${plain(args.slice(2))}` });
      } else if (SOUND_EVENTS.has(what)) {
        const index = args[0];
        const sound = typeof index === 'number' ? en.soundName(bankFor(ob.run, id, what)!, index) : String(index).split('/').pop()!;
        const source = id === null ? (what.startsWith('cursor') ? 'cursor' : what === 'sound_global' ? 'global' : ob.current.name) : id.replace(/^toy:/, '').replace(/:\d+$/, '');
        out.push({ type: 'sound', pet: b ? this.seen.get(b)!.key : null, source, sound });
      } else if (isNote(what)) out.push({ type: 'note', note: `${what} ${plain(args)}` });
    }
    // the voice engine remembers how far it has read the log
    if (ob.voice) ob.voice.evSeen = Math.max(0, ob.voice.evSeen - ob.events.length);
    ob.events.length = 0;
    if (this.files.written.length) {
      for (const f of this.files.written.splice(0)) out.push({ type: 'saved', name: f.replace(/\.pet$/i, '') });
      // a mother's file names the looks of the baby she carries
      for (const n of storedMixedKits(this.files, en.io.manifest, ob.downloads.petz, ob.geneticsLib)) this.wanted.add(n);
    }
    return out;
  }

  /** The pets as they are now. */
  private look(): void {
    const { ob } = this;
    this.views = ob.allPets().map((b: any): PetView => {
      let who = this.seen.get(b);
      if (!who) {
        // a pet put away and brought out again is a new object, but the same pet
        const index = b.f3E18 ? -1 : this.ids.indexOf(b.petId);
        const name = index >= 0 ? `pet${index}` : `other ${b.module} ${b.petId}`;
        const n = this.keys.get(name) ?? 0;
        this.keys.set(name, n + 1);
        who = { key: index >= 0 || !n ? name : `${name} (${n + 1})`, index };
        this.seen.set(b, who);
      }
      const { vm } = b.pet, goal = b.gm?.goals[0].goal ?? -1, species = b.pet.species === 1 ? 'cat' : 'dog';
      return {
        key: who.key, index: who.index, species,
        name: who.index >= 0 ? this.spec.pets[who.index]!.name ?? `Pet${who.index + 1}` : b.name ?? b.display ?? b.module,
        breed: b.display ?? b.module,
        inPlay: !b.freed && b.pet.run === ob.run && !b.behindDoor && !(ob.case?.door.inside.includes(b)),
        goal: this.goalName(b, goal), state: this.stateName(b, b.sm.cur),
        action: vm.action >= 0 ? `${species} ${vm.action}` : null, actionFrame: vm.framesPlayed,
        rect: [...b.pet.s.rect] as unknown as Rect,
        need: (n) => b.bio[NEED_INDEX[n]].getVal(),
        mood: (m) => {
          let v = 0;
          for (const t of b.emotions.tokens) if (t.id === EMOTION[m] && t.value > v) v = t.value;
          return v;
        },
      };
    });
  }

  bodies(): string {
    const { ob } = this;
    const of = new Set<any>([...ob.allPets().map((b: any) => b.pet), ...(ob.mice ?? []), ...Object.values<any>(ob.run?.props ?? {}).map((p) => p.ballz)]);
    // (the order of the fields is the engine's own affair)
    const plain = ({ frame, rot, tilt, roll, heading, head, lids, lid_tilt, eye_target, eye_size, look_mode, pet_scale, ball_scale, scale_xyz, leg, blend_frame, blend_pct,
      blend_off, diff_a, diff_b, pre, tick, pivot }: any): unknown[] => [frame, rot, tilt, roll, heading, head, lids, lid_tilt, eye_target, eye_size, look_mode, pet_scale,
      ball_scale, scale_xyz, leg, blend_frame, blend_pct, blend_off, diff_a, diff_b, pre, tick, pivot];
    // what differs from the usual, by ball or kind of fur: an engine makes such a list when it first needs it
    const marked = (list: ArrayLike<unknown> | null | undefined, usual: number): unknown[] => Array.from(list ?? [], Number).flatMap((v, i) => (v === usual ? [] : [i, v]));
    const paint = ({ xb: { L, recolored, groupColor } }: any): unknown[] => [marked(L.color, 0), L.eyelidColor, marked(recolored, 0), marked(groupColor, -1), marked(L.omit, 0), marked(L.extraFuzz, 0)];
    const portrait = (o: any): number => (o.headShot as Uint8Array | null | undefined)?.reduce((sum, c, i) => (sum * 31 + c + i) | 0, 0) ?? 0;
    return JSON.stringify([...of].filter((o) => o?.vm).map((o) => [plain(o.vm.nbs), plain(o.vm.cbs), o.s.rect, o.vm.action, o.vm.startPose, o.xb.morph, o.snd, paint(o), portrait(o)]));
  }

  picture(): Uint8Array {
    const { screen, trouble } = this.ob.xstage;
    if (trouble) throw new Error(`the sharp picture: ${(trouble as Error).stack}`);
    return screen;
  }

  private order({ pet, goal, toy, baby, them, how }: NonNullable<SessionSpec['orders']>[number]): void {
    const petAt = (i: number): any => this.ob.allPets().find((p: any) => this.seen.get(p)?.index === i && !p.freed), b = petAt(pet);
    if (!b) return;
    const Token = b.gm.goals[0].constructor, thing = toy ? Object.values<any>(this.ob.run.props).find((s) => s?.toy === toy) ?? null : null;
    if (baby) { b.findPetById(b.babyId)?.iLoveYouMom(Goal[goal]); return; }
    if (them === true) { const { sprite } = this.ob.allPets().find((p: any) => p !== b && !p.freed); b.gm.addGoal(new Token(Goal[goal], 100, thing ?? sprite, sprite, 1, 1, 0)); return; }
    b.gm.addGoal(Object.assign(new Token(Goal[goal], 100, thing, them === undefined ? null : petAt(them)?.sprite ?? null, -1), how));
  }

  private goalName(b: any, goal: number): string | null {
    return goal === -1 ? null : NAMES.goal[goal] ?? b.gm.registry.goal(goal)?.name ?? `goal ${goal}`;
  }
  private stateName(b: any, s: number): string { return NAMES.state[s] ?? dllState(b.pet.run, s)?.name ?? `state ${s}`; }

  get dialog(): DialogView | null {
    const u = this.ob.ui;
    if (!u) return null;
    const items: { id: number; text: string }[] = [];
    const add = (l: any[] | null | undefined): void => {
      for (const it of l ?? []) {
        if (it.sub) add(it.sub);
        else if (it.id !== undefined && it.text) items.push({ id: it.id, text: String(it.text).replace(/&(.)/g, '$1') });
      }
    };
    add(u.items);
    return { kind: u.kind, id: u.id ?? null, text: u.text ?? null, items };
  }

  locate(name: string): Rect | null {
    const v = this.views.find((p) => p.name === name && p.inPlay);
    const sp = v ? null : this.ob.run.area.find((q: any) => q.toy === name && !q.vars?.delete) ?? this.ob.mice.find((m: any) => m.s.id === name)?.s;
    return v?.rect ?? (sp ? [...sp.rect] as unknown as Rect : null);
  }

  pointer(op: PointerOp, x: number, y: number, button: 'left' | 'right'): void {
    if (op === 'move') this.ob.run.move(x, y);
    else if (op === 'twice') this.ob.run.dblclick(x, y, button);
    else this.ob.run[op](x, y, button);
  }
  key(code: number): void { this.ob.run.keydown(code); }
  activate(on: boolean): void { this.ob.run.activate(on); }
  command(id: number): boolean { return this.ob.command(id); }
  goTo(area: string): void {
    if (this.ob.goToAreaByName(area) === null) throw new Error(`headless: no area '${area}'`);
  }
  answer(value: unknown): void { this.ob.answer(value); }
  say(what: string | number): void { applyInput(this.ob, [what]); }
  setNeed(index: number, need: Need, value: number): void {
    const b = this.ob.allPets().find((q: any) => (index === BABY ? recordOf(q).dependent : this.seen.get(q)?.index === index) && !q.freed);
    if (!b) throw new Error(`headless: ${index === BABY ? 'no baby' : `pet ${index}`} is out`);
    b.bio[NEED_INDEX[need]].setVal(value);
  }

  quit(): readonly FrameEvent[] {
    if (!this.ob.wmClose()) return [{ type: 'note', note: 'quit refused on the way to another area' }];
    return this.drain([]);
  }

  kept(): Record<string, string> {
    const { values } = this.ob.reg as { values: Map<string, unknown> };
    return Object.fromEntries([
      ...[...values].filter(([name]) => !NOT_KEPT.test(name)).map(([name, value]) => [name, JSON.stringify(value) ?? ''] as const),
      ...[...this.files].flatMap(([name, bytes]) => Object.entries(petContents(bytes, this.en.library, this.en.pal)).map(([part, says]) => [`${name}, ${part}`, digest(says)] as const)),
    ].sort());
  }
}

/** What is long is only compared. */
const digest = (says: unknown): string => { const all = JSON.stringify(says); return all.length < 200 ? all : createHash('sha1').update(all).digest('hex'); };
const plain = (args: unknown[]): string => args.map((a) => (typeof a === 'object' && a !== null ? (a as any).id ?? (a as any).name ?? '{}' : String(a))).join(' ');

export function portAdapter(root = process.cwd()): EngineAdapter {
  let engine: Promise<Engine> | null = null;
  return {
    name: { port: 'faithful', ours: 'modern' }[__PETZ_ENGINE__],
    version: JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8')).version,
    async createSession(spec) {
      const en = await (engine ??= Engine.load(root));
      const adopted = spec.startTime ?? DEFAULT_START, now = adopted + (spec.litter ? DAY + SINCE_ADOPTION : 0);
      if (spec.pets.length > 2) throw new Error('headless: the game lets two pets out at a time');
      const { files, ids } = spec.pets.length ? await adopt(en, spec, adopted) : { files: new Map<string, Uint8Array>(), ids: [] };
      const store = new PetFiles(files);
      await preloadStoredClothes(en.io, store);
      const area = spec.area ?? 'Family Room';
      const registry = new Registry({ 'First Time Run': 0, 'Pets in Playpen': [ids[0] ?? 0, ids[1] ?? 0], 'Time Last Launched': now - SINCE_ADOPTION, "Oberon's Area": area, ...spec.options });
      const ob = await Oberon.create(en.io, { uptime: uptime(spec.seed, 'session'), registry, store, now, stage: 'dirty', pal: en.pal,
        itable: en.itable, kitFor: (l: string) => en.take(l), PetSprite, ours: context(spec, 'session'),
        ...(spec.desktop && { desktop: spec.desktop.map((size) => [...size]) as never }),
        ...(spec.ownScenes && { userEnv: madeUpScenes(), scenes: madeUpScenes() }) });
      if (!spec.draw) withoutPixels(ob.xstage);
      else if (spec.sharp) ob.xstage.showSharp(spec.sharp, en.pal);
      if (spec.listens) startSessionVoice(ob);
      if (ob.current.name !== area) throw new Error(`headless: no area '${area}'`);
      for (const { toy, at } of spec.toys ?? []) {
        await ob.run.loadToy(en.io, toy);
        ob.run.makeToy(toy, [...at]);
      }
      const wanted = new Set<string>(storedMixedKits(store, en.io.manifest, ob.downloads.petz, ob.geneticsLib));
      for (const p of spec.pets) wanted.add(breedLnz(en.io.manifest, moduleOf(ob.downloads.petz, p.breed).module));
      return new PortSession(en, ob, store, spec, ids, wanted);
    },
  };
}
