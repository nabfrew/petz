// Plays the game for hours as somebody would who tries everything at random, and looks for what breaks: errors, numbers that
// are none, pets that are gone, there twice or stuck, saves that come back different, and what grows without end.
// scripts/long-play.mjs starts it. The same seed and length play the same game again.
import { existsSync, readFileSync } from 'node:fs';
import { APP_FIXES } from '@/core/fixes';
import type { Neglect } from '@/core/neglect';
import type { Pace } from '@/core/pace';
import { Rng } from '@/core/random';
import { readSaveFile, writeSaveFile } from '@/core/save-file';
import type { Block, DialogModel, Value } from '@/engine/dialogs';
import { PHOTO_AGAIN, PHOTO_ALL, PHOTO_CLOSE, PHOTO_OTHER, PHOTO_SAVE, PROFILE_PICK, PROFILE_TREE, Session, type UiRequest } from '@/engine/session';
import { SCENE_EDITOR, THE_PAGES, WEB_SITE, type MenuItem } from '@/engine/menus';
import { MEADOW, ROOM, ATTIC, bmp, disc, writeScene } from '@play/made-up-scenes';
import { FORMAT, SaveStore } from '@/platform/storage';
import { readFile } from '@/sim/files/household-files';
import { GoalToken } from '@/sim/mind/goal-tokens';
import { Goal, Need, State } from '@/sim/mind/words';
import { Files, Values } from '../helpers/storage';

export interface Trouble { readonly what: string; readonly session: number; readonly tick: number; readonly area: string; readonly more?: string }
export interface Report {
  readonly seed: number;
  readonly hours: number;
  readonly sessions: number;
  readonly troubles: Trouble[];
  /** How often each thing was done. */
  readonly did: Record<string, number>;
  readonly areas: Record<string, number>;
  readonly goals: Record<string, number>;
  /** Now and then, what there was: megabytes after a clean-up, and the lengths of what the session keeps. */
  readonly growth: Record<string, number | string>[];
}

const START = Date.UTC(2026, 4, 10, 12), MINUTE = 60_000, DAY = 86_400_000;
/** Not for a player who is to go on; and the page's own items, which the game never hears of. */
const NOT_PICKED = new Set([11021, 20003, SCENE_EDITOR, WEB_SITE, ...THE_PAGES]), MOST_PETS = 7;
const isNote = (what: string): boolean => /(^|\.)(unported|error|bug|null_registry|full|sceneTrouble|shellRequest)$/.test(what);
const NAMES = Object.fromEntries(Object.entries(Goal).map(([k, v]) => [v, k])) as Record<number, string>, STATES = Object.fromEntries(Object.entries(State).map(([k, v]) => [v, k])) as Record<number, string>;
const plain = (v: unknown): string => { try { return typeof v === 'object' && v !== null ? String((v as { id?: unknown }).id ?? (v as { name?: unknown }).name ?? '{}') : String(v); } catch { return '?'; } };
const isSoundNumber = (v: unknown): boolean => typeof v === 'number' && Number.isFinite(v);

type Step = number;
type Doing = Generator<Step, void, void>;

export class Player {
  private readonly rng: Rng;
  private nowMs = START;
  private readonly troubles: Trouble[] = [];
  private readonly known = new Map<string, number>();
  private readonly did: Record<string, number> = {};
  private readonly areas: Record<string, number> = {};
  private readonly goals: Record<string, number> = {};
  private readonly growth: Report['growth'] = [];
  private values = new Values();
  private files = new Files();
  private store!: SaveStore;
  private s!: Session;
  private count = 0;
  private copies: { name: string; bytes: Uint8Array }[] = [];
  /** Who there is, by identity; and who may go. */
  private household = new Map<string, string>();
  private frames = 0;
  private readonly still = new Map<unknown, { key: string; since: number; goal: unknown; goalSince: number; off: number; told: boolean }>();
  private travellingSince = 0;

  constructor(private readonly seed: number, private readonly minutes: number, private readonly sayTo: (line: string) => void) {
    this.rng = new Rng(seed).fork('long play');
    const real = Date;
    // (what the game takes for the time)
    real.now = () => Math.trunc(this.nowMs);
    Object.assign(globalThis, {
      document: { baseURI: 'http://data.invalid/' },
      fetch: async (url: string) => {
        const file = `public${decodeURIComponent(new URL(url).pathname)}`;
        return existsSync(file) ? new Response(readFileSync(file)) : new Response(null, { status: 404 });
      },
    });
  }

  private int(n: number): number { return this.rng.int(n); }
  private chance(p: number): boolean { return this.rng.int(1000) < p * 1000; }
  private one<T>(of: readonly T[]): T { return of[this.rng.int(of.length)]!; }
  private get ob(): any { return (this.s as unknown as { ob: any }).ob; }
  private note(what: string): void { this.did[what] = (this.did[what] ?? 0) + 1; }
  private trouble(what: string, more = ''): void {
    const n = (this.known.get(what) ?? 0) + 1;
    this.known.set(what, n);
    if (n > 5) return;
    const t: Trouble = { what, session: this.count, tick: this.ob?.tick ?? -1, area: this.ob?.current?.name ?? '', more };
    this.troubles.push(t);
    this.sayTo(`! ${JSON.stringify(t)}`);
  }

  async play(): Promise<Report> {
    let left = this.minutes * MINUTE;
    while (left > 0) {
      await this.start();
      const lasts = Math.min(left, this.one([5, 15, 30, 60]) * MINUTE);
      left -= lasts;
      if (!await this.session(lasts)) break;
      const how = this.one(['quit', 'quit', 'page closed', 'save file', 'save file']);
      this.note(`end: ${how}`);
      try { await this.end(how); } catch (e) { this.trouble(`ending (${how}): ${(e as Error).message}`, (e as Error).stack); break; }
    }
    return { seed: this.seed, hours: this.minutes / 60, sessions: this.count, troubles: this.troubles, did: this.did, areas: this.areas, goals: this.goals, growth: this.growth };
  }

  // ---------------------------------------------------------------- sessions

  private async start(): Promise<void> {
    this.count++;
    this.store = await SaveStore.open(this.values, this.files);
    const folder = (n: Parameters<SaveStore['folder']>[0]) => this.store.folder(n), pace: Pace = this.one(['4.0', '4.2'] as const), neglect: Neglect = this.one(['normal', 'normal', 'easy', 'off'] as const);
    this.s = await Session.start({
      registry: this.store.engine, files: { pets: folder('pets'), photos: folder('photos'), pictures: folder('pictures'), unreadable: folder('unreadable'), older: folder('older'), scenes: folder('scenes') },
      sounds: () => ({ handle: (_run, events) => this.hear(events as [number, string | null, string, unknown[]][]) }), painter: () => {}, seed: 1 + this.int(5_000_000), pace, neglect, fixes: APP_FIXES,
      ownTunes: () => ['My tune.wav'], onError: (e) => this.trouble(`in the background: ${(e as Error).message}`, (e as Error).stack),
    }, () => {});
    if (this.chance(0.3)) { this.s.showSharp(2); this.note('sharp'); }
    this.still.clear();
    this.travellingSince = 0;
    this.sayTo(`session ${this.count}: ${pace}, neglect ${neglect}, ${new Date(this.nowMs).toISOString()}, pets ${this.s.petNames.join(', ')}`);
    this.compareWithBefore();
  }

  /** What there was when the last session ended: by name, what a file says of each pet; and the toys by their places. */
  private before: { pets: Map<string, string>; toys: Record<string, string[]>; /** All toys anywhere, those in a hand or a mouth too: these lie in the scene the next time. */ all: Set<string>; apart: boolean; area: string } | null = null;

  private toys(): Record<string, string[]> {
    const { ob } = this, out: Record<string, string[]> = {};
    // (with its number, and in what it is)
    const isKept = (t: any): boolean => t?.toy && !t.vars.delete && t.toy !== 'Dirt' && t.vars.saveable !== false;
    const inside = (t: any, where = ''): string[] => { const name = `${where}${t.vars.name || t.toy}#${t.toy === 'Hole' ? '' : t.sid}`; return [name, ...((t.vars.hosted ?? []) as any[]).filter(isKept).flatMap((x) => inside(x, `${name}/`))]; };
    // (nor what a far place has lying about for this one visit)
    for (const { name, run, trn } of ob.areas) if (run && !trn) out[name] = run.area.filter((x: any) => isKept(x) && !run.room?.goingToys?.().includes(x)).flatMap((x: any) => inside(x)).sort();
    out['the case'] = ((ob.case.s.vars.hosted ?? []) as any[]).filter(isKept).flatMap((x) => inside(x)).sort();
    return out;
  }
  private record(bytes: Uint8Array): string {
    const { petzinfo, loadinfo } = readFile(bytes, this.ob.geneticsLib, this.ob.pal);
    return JSON.stringify({ petzinfo, name: loadinfo.name, guid: loadinfo.guid }, (_k, v) => (ArrayBuffer.isView(v) ? [...v as Uint8Array] : v));
  }

  private async end(how: string): Promise<void> {
    const { s } = this;
    for (let i = 0; s.travelling || s.modal; i++) {
      if (i > 20_000) { this.trouble('never arrives, or a question that never ends'); break; }
      this.frame();
      await this.answers();
    }
    if (s.whole) { s.leaveWhole(); for (let i = 0; i < 5; i++) this.frame(); while (s.modal) await this.answers(true); }
    const toys = this.toys(), area = s.area, all = new Set<string>(this.ob.areas.flatMap(({ run }: any) => run?.toys ?? []).filter((t: any) => !t.vars.delete).map((t: any) => `${t.vars.name || t.toy}#${t.sid}`));
    if (how === 'quit') { if (!s.quit()) this.trouble('quit refused'); } else s.checkpoint();
    await this.store.flush();
    const pets = new Map([...this.store.folder('pets')].map(([name, bytes]) => [name, this.record(bytes)]));
    this.before = { pets, toys, all, apart: how === 'quit', area };
    if (how === 'save file') {
      const all = await this.store.everything(this.nowMs), file = new Uint8Array(await (await writeSaveFile(all)).arrayBuffer()), again = await readSaveFile(file, FORMAT);
      const told = (g: typeof all): string => JSON.stringify([[...g.values].sort(), [...g.folders].map(([k, f]) => [k, [...f].map(([n, b]) => [n, Buffer.from(b).toString('base64')]).sort()]).sort()]);
      if (told(all) !== told(again)) this.trouble('a save file does not give back what was put in');
      this.values = new Values();
      this.files = new Files();
      await (await SaveStore.open(this.values, this.files)).replace(again);
    }
    const away = this.one([0, 0, 10 * MINUTE, DAY / 3, DAY, DAY, 2 * DAY, 3 * DAY, 40 * DAY, -DAY]);
    this.nowMs += away;
    if (away) this.before = { ...this.before, pets: new Map([...pets].map(([k]) => [k, ''])) };
  }

  private compareWithBefore(): void {
    const { before, ob } = this;
    this.before = null;
    if (!before) return;
    // (nothing may have been lost of what the files say; what counts days may have changed)
    const names = new Set(ob.adopted.filter((e: any) => !e.petzinfo?.dependent).map((e: any) => `${e.name}.pet`));
    for (const [name] of before.pets) if (!names.has(name)) this.trouble('a pet whose file was there is not there after the start', name);
    for (const [name, was] of before.pets) {
      if (!was) continue;
      const bytes = this.store.folder('pets').get(name);
      if (bytes && this.record(bytes) !== was) this.trouble('a pet\'s file says something else after the start', name);
    }
    if (this.store.folder('unreadable').size) this.trouble('files of pets that cannot be read', [...this.store.folder('unreadable').keys()].join(', '));
    const now = this.toys();
    for (const [place, was] of Object.entries(before.toys)) {
      const is = now[place];
      if (is && JSON.stringify(is) !== JSON.stringify(was) && place !== 'Adoption Center') {
        const lost = [...was], more = [...is].filter((n) => { const at = lost.indexOf(n); if (at >= 0) lost.splice(at, 1); return at < 0; });
        const listed = new Set(Object.values(before.toys).flat().map((n) => n.split('/').at(-1)!)), isHeld = (n: string): boolean => before.all.has(n) && !listed.has(n);
        if (!lost.length && place === before.area && more.every((n) => isHeld(n.split('/').at(-1)!))) continue;
        this.trouble(`toys differ after a start (${before.apart ? 'quit' : 'no quit'})`, `${place}${place === before.area ? ' (was here)' : ''}: gone ${lost.join(', ') || '-'}; more ${more.join(', ') || '-'}`);
      }
    }
    if (before.area !== ob.current.name && !ob.pending) this.trouble('starts somewhere else', `${before.area} -> ${ob.current.name}`);
  }

  private async session(lasts: number): Promise<boolean> {
    const end = this.nowMs + lasts, { s } = this;
    let doing: Doing | null = null, waits = 0, lastLook = this.nowMs;
    while (this.nowMs < end) {
      try {
        const events = this.frame();
        if (events.some((e) => e.type === 'exit')) { this.trouble('the game ended by itself'); return true; }
        if (++this.frames % 25 === 0) this.look();
        // (as in the page: what is loaded in the background arrives between frames)
        if (this.frames % 4 === 0) await new Promise((r) => setImmediate(r));
        await this.answers();
        if (waits > 0) { waits--; continue; }
        doing ??= this.next();
        const step = doing.next();
        if (step.done === true) { doing = null; waits = this.int(this.chance(0.1) ? 1500 : 60); } else waits = step.value;
      } catch (e) {
        this.trouble(`${(e as Error).name}: ${(e as Error).message}`, `${(e as Error).stack}\n${this.lately.join(', ')}`);
        // (the page stops then: the game goes on from what was last kept)
        this.before = null;
        this.household.clear();
        if (this.troubles.length > 60) return false;
        await this.store.flush();
        await this.start();
        return true;
      }
      if (this.nowMs - lastLook >= 5 * MINUTE) {
        lastLook = this.nowMs;
        if (!s.modal) { s.checkpoint(); await this.store.flush(); this.lookAtFiles(); }
        this.measure();
      }
    }
    return true;
  }

  private frame(): ReturnType<Session['frame']> {
    this.nowMs += this.s.frameMs;
    const events = this.s.frame();
    if (this.s.sharpTrouble) this.trouble(`sharp drawing: ${(this.s.sharpTrouble as Error).message}`, (this.s.sharpTrouble as Error).stack);
    return events;
  }

  private hear(events: [number, string | null, string, unknown[]][]): void {
    for (const [, who, what, args] of events) {
      const name = what === 'pet' && args[0] === 'brain' ? String(args[1]) : what;
      if (isNote(name)) this.trouble(`note: ${name} ${args.slice(what === 'pet' ? 2 : 0).map(plain).join(' ')}`.slice(0, 200), String(who));
      if (args.some((a) => typeof a === 'number' && Number.isNaN(a))) this.trouble(`an event with no number: ${what} ${args.map(plain).join(' ')}`.slice(0, 200));
    }
  }

  // ---------------------------------------------------------------- what is looked at

  private look(): void {
    const { ob, s } = this, { run } = ob;
    this.areas[ob.current.name] = (this.areas[ob.current.name] ?? 0) + 1;
    this.travellingSince ||= s.travelling ? this.nowMs : 0;
    if (!s.travelling) this.travellingSince = 0; else if (this.nowMs - this.travellingSince > 5 * MINUTE) { this.trouble('on the way for five minutes'); this.travellingSince = this.nowMs; }
    const [w, h] = s.size, all = new Set<unknown>();
    for (const t of run.area) {
      if (all.has(t)) this.trouble('something is in a scene twice', t.id);
      all.add(t);
      if (!t.rect.every(isSoundNumber)) this.trouble('a place that is no number', `${t.id} ${t.rect}`);
      else if (Math.max(...t.rect.map(Math.abs)) > 20_000) this.trouble('a place far away', `${t.id} ${t.rect}`);
      if (t.z !== undefined && Number.isNaN(t.z)) this.trouble('a depth that is no number', t.id);
      if (t.toy && !t.vars.delete && !t.vars.in_case && !t.vars.hostPet && !t.vars.host_toy && (t.rect[2] < -50 || t.rect[3] < -400 || t.rect[0] > w + 50 || t.rect[1] > h + 50) && ob.current.name !== 'Adoption Center' && !s.travelling) this.strays.set(t, (this.strays.get(t) ?? 0) + 1); else this.strays.delete(t);
      if (this.strays.get(t) === 100) this.trouble('a toy that is out of reach', `${t.id} ${t.rect} of ${w}x${h}`);
    }
    const pets: any[] = ob.allPets(), out = new Set<number>();
    for (const b of pets) {
      const { pet } = b, r: number[] = pet.s.rect;
      if (b.freed) this.trouble('a pet that is gone is still there', b.loadinfo?.name);
      if (!r.every(isSoundNumber)) this.trouble('a pet\'s place is no number', `${pet.s.id} ${r}`);
      for (let i = 0; i < b.bio.length; i++) { const v = b.bio[i].getVal(); if (!isSoundNumber(v) || v < 0 || v > 100) this.trouble('a need that is no number', `${pet.s.id} ${i}: ${v}`); }
      if (!b.noSave && b.entry) { if (out.has(b.petId)) this.trouble('a pet is out twice', b.entry.name); out.add(b.petId); }
      const goal = b.gm?.activeGoalToken(), name = goal ? NAMES[goal.goal] ?? String(goal.goal) : '-';
      this.goals[name] = (this.goals[name] ?? 0) + 1;
      if (pet.run !== run) continue;
      const { nbs, action, framesPlayed } = pet.vm, key = `${name} ${goal?.pt.plan} ${goal?.pt.step} ${b.sm.cur} ${r} ${action} ${framesPlayed} ${nbs.frame} ${nbs.rot}`;
      const was = this.still.get(b), goalKey = `${name} ${goal?.pt.plan} ${goal?.pt.step} ${b.sm.cur}`, now = this.nowMs;
      const isOff = !s.travelling && !b.behindDoor && (r[2]! < 0 || r[0]! > w || r[1]! > h || r[3]! < 0);
      if (!was) { this.still.set(b, { key, since: now, goal: goalKey, goalSince: now, off: 0, told: false }); continue; }
      if (was.key !== key) { was.key = key; was.since = now; }
      if (was.goal !== goalKey) { was.goal = goalKey; was.goalSince = now; was.told = false; }
      was.off = isOff ? was.off || now : 0;
      const about = (): string => `${b.loadinfo?.name && String(b.entry?.name ?? pet.s.id)} ${goalKey} (${STATES[b.sm.cur] ?? '?'}) at ${r}, held ${!!run.vars.sUserGrab}, in ${pet.s.vars?.host_toy?.id ?? '-'}, behind the door ${!!b.behindDoor}, shown ${b.isShown}`;
      if (was.told || run.vars.sUserGrab === pet.s) continue;
      if (now - was.since > 5 * MINUTE) { was.told = true; this.trouble(`a pet stands still for five minutes: ${goalKey}`, about()); }
      else if (now - was.goalSince > 20 * MINUTE) { was.told = true; this.trouble(`a pet does the same for twenty minutes: ${goalKey}`, about()); }
      else if (was.off && now - was.off > 3 * MINUTE) { was.told = true; this.trouble('a pet is out of sight for three minutes', about()); }
    }
    for (const b of this.still.keys()) if (!pets.includes(b)) this.still.delete(b);
    this.lookAtHousehold();
  }
  private readonly strays = new Map<unknown, number>();

  private lookAtHousehold(): void {
    const { ob } = this, now = new Map<string, string>(), ids = new Set<number>(), names = new Set<string>();
    for (const e of ob.adopted) {
      const guid = Buffer.from(e.loadinfo.guid).toString('hex');
      if (now.has(guid)) this.trouble('two pets of one identity', `${now.get(guid)} and ${e.name}`);
      if (ids.has(e.id)) this.trouble('two pets of one number', e.name);
      if (names.has(e.name.toLowerCase()) && !e.petzinfo?.dependent) this.trouble('two pets of one name', e.name);
      now.set(guid, e.name);
      ids.add(e.id);
      if (!e.petzinfo?.dependent) names.add(e.name.toLowerCase());
      for (const v of e.petzinfo?.pod?.biorhythms ?? []) if (!isSoundNumber(v)) this.trouble('a need in a file that is no number', e.name);
    }
    for (const [guid, name] of this.household) if (!now.has(guid) && !this.mayGo) this.trouble('a pet is gone', name);
    if (this.mayGo && !this.s.modal) this.mayGo--;
    this.household = now;
  }
  /** So many looks more may a pet have gone. */
  private mayGo = 0;

  private lookAtFiles(): void {
    const { ob } = this, pets = this.store.folder('pets');
    if (this.s.whole === 'saver') return;
    for (const e of ob.adopted) if (!e.petzinfo?.dependent) {
      const bytes = pets.get(`${e.name}.pet`);
      if (!bytes) { this.trouble('a pet without a file', e.name); continue; }
      try { this.record(bytes); } catch (x) { this.trouble(`a pet's file cannot be read: ${(x as Error).message}`, e.name); }
    }
    if (pets.size !== ob.adopted.filter((e: any) => !e.petzinfo?.dependent).length) this.trouble('more files than pets', `${[...pets.keys()].join(', ')} / ${ob.adopted.map((e: any) => e.name).join(', ')}`);
  }

  private measure(): void {
    (globalThis as { gc?: () => void }).gc?.();
    const { ob } = this, sizes = (o: any): number => (o instanceof Map || o instanceof Set ? o.size : Array.isArray(o) ? o.length : o && typeof o === 'object' ? Object.keys(o).length : 0);
    const runs: any[] = [...ob.runs(), ob.cribRun], sum = (of: (r: any) => unknown): number => runs.reduce((n, r) => n + sizes(of(r)), 0);
    this.growth.push({ session: this.count, minute: Math.round(ob.tick * ob.frameMs / MINUTE), area: ob.current.name, mb: Math.round(process.memoryUsage().heapUsed / 1048576), buffers: Math.round(process.memoryUsage().arrayBuffers / 1048576),
      props: sum((r) => r.props), beh: sum((r) => r.beh), inAreas: sum((r) => r.area), crib: ob.crib.length, sids: ob.moreSids.size, runs: ob.sidRuns.length, streams: sizes((ob.streams as any).open), made: ob.made.length, pets: ob.allPets().length, adopted: ob.adopted.length, values: this.values.m.size });
    const g = this.growth.at(-1)!;
    this.sayTo(JSON.stringify(g));
  }

  // ---------------------------------------------------------------- answering

  private asked: { request: UiRequest; ui: unknown; waits: number } | null = null;
  private readonly lately: string[] = [];
  private say(what: string): void { this.lately.push(`${this.ob?.tick}: ${what}`); if (this.lately.length > 25) this.lately.shift(); this.note(what.split(':')[0]!); }

  private async answers(atOnce = false): Promise<void> {
    const { s } = this, ui = s.ui;
    if (!ui) { this.asked = null; return; }
    if (this.asked?.ui !== ui) this.asked = { ui, request: await ui, waits: this.int(this.chance(0.1) ? 200 : 8) };
    if (this.asked!.waits-- > 0 && !atOnce) return;
    const { request } = this.asked!;
    this.asked = null;
    const value = await this.answerTo(request);
    // (while it took its time, the game may have gone on)
    if (s.ui === ui) s.answer(value);
  }

  private pickFrom(items: readonly MenuItem[], but: ReadonlySet<number> = new Set()): number | null {
    const all: MenuItem[] = [], add = (list: readonly MenuItem[]): void => { for (const i of list) if (!i.disabled && !i.separator) { if (i.sub) add(i.sub); else if (!but.has(i.id)) all.push(i); } };
    add(items);
    return all.length ? this.one(all).id : null;
  }

  private async answerTo(r: UiRequest): Promise<unknown> {
    this.say(`answer ${r.kind}${r.kind === 'dialog' ? ` ${r.model.spec.title}` : ''}: ${r.kind === 'message' ? r.text : ''}`);
    switch (r.kind) {
      case 'menu': return this.chance(0.15) ? null : this.pickFrom(r.items, NOT_PICKED);
      case 'message': return this.s.messageAnswer(this.chance(0.7), this.chance(0.1));
      case 'dialog': return this.answerDialog(r.model);
      case 'profile': {
        const comment = this.chance(0.3) ? this.words(200) : null;
        return this.one([{ id: 1, comment }, { id: 2, comment }, { cmd: PROFILE_PICK, comment }, { cmd: PROFILE_TREE, comment }, ...(r.tree ? [{ cmd: 'treeClose', comment }] : [])]);
      }
      case 'picture': return this.chance(0.3) ? null : this.s.addPicture(this.one(['a.bmp', 'b.bmp', 'Łódź.bmp']), this.one([disc(40, 30, 3), bmp(200, 160, (x, y) => (x ^ y) & 7), bmp(33, 21, () => 4, 24), new Uint8Array(12)]));
      case 'files': {
        if (this.chance(0.2)) return null;
        if (r.accept === '.env') return this.one([[{ name: 'Meadow.env', bytes: writeScene(MEADOW) }], [{ name: 'A Room.env', bytes: writeScene(ROOM) }, { name: 'Attic.env', bytes: writeScene(ATTIC) }], [{ name: 'no.env', bytes: new Uint8Array(50) }]]);
        return this.copies.length && this.chance(0.7) ? [this.one(this.copies)] : [{ name: 'no.pet', bytes: new Uint8Array(100).fill(7) }];
      }
      case 'save': this.copies = [...this.copies.slice(-4), { name: r.name, bytes: r.bytes.slice() }]; return true;
      case 'wait': return r.until;
      default: this.trouble(`a question that nobody shows: ${r.what}`); return null;
    }
  }

  private words(most: number): string {
    return this.one(['Rex', 'Mimi', 'Tom', 'Łuna', 'Zoë', 'O\'Hara', 'A/B:C', ' ', '', 'Ünal Ö', '猫', 'x'.repeat(most + 20), 'Two Words', 'Bella', 'Max', 'Coco', 'Rocky', 'Nina', `Pet ${this.int(500)}`, `Kit ${this.int(500)}`, `Pup ${this.int(500)}`]);
  }

  private answerDialog(model: DialogModel): unknown {
    const { spec } = model, values: Record<number, Value> = {}, goesOn = spec.buttons.filter((b) => b.id !== spec.cancel);
    const fill = (blocks: readonly Block[]): void => {
      const radios = blocks.filter((b) => b.type === 'radio');
      if (radios.length) { const which = this.one(radios); for (const b of radios) values[b.id] = b === which; }
      for (const b of blocks) {
        if (b.type === 'group') fill(b.blocks);
        else if (b.type === 'field') values[b.id] = this.chance(0.4) && b.value ? b.value : this.words(260);
        else if (b.type === 'check') values[b.id] = this.chance(0.7) ? b.value : this.chance(0.5);
        else if (b.type === 'once') values[b.id] = this.chance(0.2);
        else if (b.type === 'select') values[b.id] = this.chance(0.6) ? b.value : this.int(Math.max(1, b.options.length));
        else if (b.type === 'list' && b.choose) values[b.id] = this.int(b.options.length + 1) - 1;
      }
    };
    fill(spec.blocks);
    const button = goesOn.length && this.chance(0.8) ? this.one(goesOn) : this.one(spec.buttons);
    this.mayGo = 10;
    return model.answer({ button: button.id, values });
  }

  // ---------------------------------------------------------------- doing something

  private next(): Doing {
    const { s, ob } = this;
    if (s.showsSlides) return this.watchSlides();
    if (s.whole === 'saver' && this.chance(0.4)) return this.act('leave saver', () => s.leaveWhole());
    const doings: [number, () => Doing][] = [
      [14, () => this.stroke()], [18, () => this.drag('left')], [8, () => this.drag('right')], [6, () => this.scribble()], [5, () => this.callPet()], [5, () => this.goSomewhere()], [6, () => this.pickInMenu()],
      [2, () => this.photo()], [3, () => this.talk()], [2, () => this.keys()], [2, () => this.act('toy', () => { void this.conjure(); })], [2, () => this.closet()], [1, () => this.act('active', () => { s.setActive(false); s.setActive(this.chance(0.9)); })],
      [1, () => this.act('neglect', () => s.setNeglect(this.one(['normal', 'easy', 'off'] as const)))], [1, () => this.act('needs', () => this.changeNeeds())], [4, () => this.court()], [1, () => this.wholeScreen()],
      [ob.adopted.length < 2 ? 40 : ob.adopted.length < MOST_PETS ? 1 : 0, () => this.adopt()], [ob.adopted.length > MOST_PETS ? 6 : 0, () => this.act('give back', () => { this.mayGo = 20; s.command(23500 + this.int(ob.adopted.length)); })],
      [1, () => this.act('checkpoint', () => { if (!s.modal) s.checkpoint(); })], [1, () => this.act('publish', () => this.publish())], [2, () => this.rest()],
    ];
    let n = this.int(doings.reduce((a, [w]) => a + w, 0));
    for (const [w, go] of doings) if ((n -= w) < 0) return go();
    return this.rest();
  }

  private *act(what: string, go: () => void): Doing { this.say(what); go(); yield 1; }
  private *rest(): Doing { this.say('nothing'); yield this.int(3000); }

  private middle(r: readonly number[]): [number, number] { return [Math.trunc((r[0]! + r[2]!) / 2), Math.trunc((r[1]! + r[3]!) / 2)]; }
  /** A pet, a toy or any place. */
  private somewhere(what: 'pet' | 'thing' | 'any'): [number, number] {
    const { s, ob } = this, [w, h] = s.size, pets = ob.allPets().filter((b: any) => b.pet.run === ob.run).map((b: any) => b.pet.s), things = [...ob.run.area, ...((ob.case.s.vars.hosted ?? []) as any[])].filter((t: any) => t?.toy || t === ob.case.s || t?.mouseObj);
    const from = what === 'pet' ? pets : what === 'thing' ? things : [];
    if (!from.length || this.chance(0.1)) return [this.int(w), this.int(h)];
    const r = this.one<any>(from).rect, x = r[0] + this.int(Math.max(1, r[2] - r[0])), y = r[1] + this.int(Math.max(1, r[3] - r[1]));
    return this.chance(0.5) ? this.middle(r) : [x, y];
  }

  private *stroke(): Doing {
    this.say('stroke');
    const at = this.somewhere('pet'), { s } = this;
    s.move(...at); yield 2;
    if (s.modal) return;
    s.press(...at, 'left', this.chance(0.1)); yield 2;
    for (let i = this.int(30); i > 0; i--) { s.move(at[0] + this.int(60) - 30, at[1] + this.int(60) - 30); yield 1 + this.int(6); }
    s.release(...at, 'left');
    yield 1;
  }
  private *drag(button: 'left' | 'right'): Doing {
    this.say(`drag ${button}`);
    const { s } = this, from = this.somewhere(this.chance(button === 'right' ? 0.6 : 0.15) ? 'pet' : 'thing'), to = this.somewhere(this.one(['pet', 'thing', 'any', 'any'] as const));
    s.move(...from); yield 2;
    if (s.modal) return;
    s.press(...from, button, false); yield 3;
    const steps = 2 + this.int(20);
    for (let i = 1; i <= steps; i++) { s.move(Math.round(from[0] + (to[0] - from[0]) * i / steps), Math.round(from[1] + (to[1] - from[1]) * i / steps)); yield 1; }
    if (this.chance(0.2)) { const other = button === 'left' ? 'right' : 'left'; s.press(...to, other, false); yield 5; s.release(...to, other); }
    if (this.chance(0.15)) yield this.int(1200);
    s.release(...to, button);
    yield 1;
  }
  private *scribble(): Doing {
    this.say('scribble');
    const { s } = this, [w, h] = s.size;
    for (let i = this.int(40); i > 0; i--) {
      const at: [number, number] = this.chance(0.1) ? [this.int(3 * w) - w, this.int(3 * h) - h] : [this.int(w), this.int(h)], button = this.one(['left', 'right'] as const);
      s.move(...at);
      if (this.chance(0.5) && !s.modal) s.press(...at, button, this.chance(0.1));
      if (this.chance(0.7)) s.release(...at, button);
      yield this.int(4);
    }
    s.release(this.int(w), this.int(h), 'left'); s.release(this.int(w), this.int(h), 'right');
  }
  private *callPet(): Doing {
    // (as in the menu of the case's buttons, which has no babies)
    const there = this.ob.adopted.filter((q: any) => !q.petzinfo?.dependent), e = there.length ? this.one<any>(there) : null;
    if (!e || this.s.modal || this.s.travelling) return;
    this.say('call');
    this.mayGo = 20;
    this.s.command(e.id);
    yield 100;
  }
  private *goSomewhere(): Doing {
    const { s } = this;
    if (s.modal || s.travelling) return;
    this.say('go');
    if (this.chance(0.2)) s.accelerator(this.one([...'ACTPBYKFWROSGN']));
    else { const id = this.pickFrom(s.goToMenu(), NOT_PICKED); if (id !== null) { this.mayGo = 20; s.command(id); } }
    yield 60;
  }
  private *pickInMenu(): Doing {
    const { s } = this;
    if (s.modal || s.travelling) return;
    const bar = s.menuBar(), id = this.pickFrom(s.menu(this.one(bar).index), NOT_PICKED);
    if (id === null || (id >= 23500 && id < 25000 && this.ob.adopted.length < 4)) return;
    this.say(`menu ${id}`);
    this.mayGo = 20;
    if (id !== 20001 || this.chance(0.3)) s.command(id);
    yield 10;
  }
  private *photo(): Doing {
    const { s } = this;
    this.say('photo');
    s.camera();
    yield 5;
    for (let i = this.int(4); i > 0 && s.photo && !s.modal; i--) { s.photoWithScene(this.chance(0.5)); s.photoCommand(this.one([PHOTO_AGAIN, PHOTO_ALL, PHOTO_OTHER, PHOTO_SAVE, PHOTO_CLOSE]), this.chance(0.1), this.chance(0.5)); yield 5; }
    const { photos } = { photos: this.store.folder('photos') };
    if (photos.size > 12) for (const k of [...photos.keys()].slice(0, 8)) photos.delete(k);
  }
  private *talk(): Doing {
    this.say('talk');
    const { s } = this, words = s.allWords();
    for (let i = 1 + this.int(4); i > 0; i--) {
      s.speaking(true); yield 10;
      s.heard([this.one(words), ...(this.chance(0.5) ? [this.one(words)] : []), ...(this.chance(0.2) ? ['fetch the ball'] : [])].join(' '));
      s.speaking(false); yield 40;
    }
  }
  private *keys(): Doing {
    this.say('keys');
    for (let i = this.int(10); i > 0; i--) { const k = this.one([0x25, 0x26, 0x27, 0x28, 0x0d]); this.s.keyDown(k); yield this.int(20); if (this.chance(0.9)) this.s.keyUp(k); }
  }
  /** Any toy at all, without going for it to a closet. */
  private async conjure(): Promise<void> {
    const { ob } = this, { run } = ob;
    if (this.s.travelling || this.s.modal || ob.current.mode !== 2 || run.area.filter((t: any) => t.toy).length > 25) return;
    const toys = ob.downloads.toyz.filter((d: any) => !d.extra).map((d: any) => d.name) as string[], name = this.one(toys);
    this.say(`toy ${name}`);
    await run.loadToy(ob.io, name);
    if (ob.run === run) run.makeToy(name, [100 + this.int(800), 300 + this.int(400)]);
  }
  private *closet(): Doing {
    const { s, ob } = this;
    if (s.modal || s.travelling || s.whole) return;
    this.say('closet');
    s.accelerator(this.one(['T', 'C']));
    yield 40;
    for (let i = 3 + this.int(6); i > 0 && !s.modal; i--) {
      if (this.chance(0.3)) { const at = [this.int(1024), this.int(768)] as [number, number]; s.move(...at); s.press(...at, 'left', false); yield 3; s.release(...at, 'left'); yield 10; continue; }
      const things = ob.run.area.filter((t: any) => t.toy);
      if (!things.length) break;
      const from = this.middle(this.one<any>(things).rect), pets = ob.allPets().filter((b: any) => b.pet.run === ob.run), to = pets.length && this.chance(0.5) ? this.middle(this.one<any>(pets).pet.s.rect) : this.chance(0.5) ? this.middle(ob.case.s.rect) : this.somewhere('any');
      s.move(...from); yield 2; s.press(...from, 'left', false); yield 5; s.move(...to); yield 5; s.release(...to, 'left'); yield 15;
    }
  }
  private changeNeeds(): void {
    this.say('needs');
    for (const b of this.ob.allPets()) if (b.entry) { const which = this.one([Need.energy, Need.fullness, Need.fatness, Need.sickness, Need.catnip, Need.fleas, Need.love, Need.neglect]); b.bio[which].setVal(this.one([0, 10, 50, 90, 100])); if (this.chance(b.petzinfo.dependent ? 0.4 : 0.2)) b.bio[Need.age].setVal(100); }
  }
  /** Two that are out fall in love; and a litter that is on its way comes sooner. */
  private *court(): Doing {
    const { ob } = this, pets: any[] = ob.allPets().filter((b: any) => b.entry && b.pet.run === ob.run && !b.behindDoor && !b.petzinfo.dependent && !b.freed);
    for (const b of pets) if (b.petzinfo.litterGenes && this.chance(0.5)) { b.petzinfo.conceivedAt -= 86_400 * 7; this.note('a litter comes sooner'); }
    if (pets.length < 2 || pets[0].pet.species !== pets[1].pet.species) return;
    this.say('court');
    const [mother, father] = pets;
    if (mother.petzinfo.litterGenes || mother.petzinfo.baby) return;
    for (const [i, b] of [mother, father].entries()) { b.petzinfo.female = i === 0 ? 1 : 0; b.petzinfo.neutered = 0; b.bio[Need.energy].setVal(90); b.bio[Need.age].setVal(100); }
    for (let i = 0; i < 12 && !mother.petzinfo.litterGenes && !mother.freed && !father.freed; i++) {
      if ([mother, father].every((b) => b.gm.activeGoalToken().goal !== Goal.Mate)) father.gm.addGoal(new GoalToken(Goal.Mate, 100, mother.sprite, mother.sprite, 1, 0, 0));
      yield 100;
    }
    if (mother.petzinfo.litterGenes) this.note('a litter is on its way');
  }
  private *wholeScreen(): Doing {
    const { s } = this;
    this.say('whole');
    const w = this.one([360, 1024, 1366, 1920, 2560]), h = this.one([640, 768, 1080, 1440]);
    s.setDesk([w, h], [w, h - this.int(60)]);
    yield 1;
    if (!s.modal && !s.travelling) { if (this.chance(0.5)) s.startSaver(); else s.command(11019); }
    yield 200;
    if (this.chance(0.5)) { s.setDesk([h, w], [h, w]); yield 100; }
  }
  private *watchSlides(): Doing {
    this.say('slides');
    const { s } = this;
    for (let i = 0; i < 20 && s.showsSlides; i++) { s.slide(i * 1500, 1024, 768, () => [200, 150]); yield 10; }
    s.slideHears(this.one(['key', 'button', 'move'] as const), 5, 5);
    s.slideHears('key');
  }
  private publish(): void {
    const { s } = this, pets = s.modal ? [] : s.petsToPublish();
    if (pets.length) s.petForPage(this.one(pets).name);
  }
  private *adopt(): Doing {
    const { s, ob } = this;
    if (s.modal || s.travelling || s.whole) return;
    this.say('adopt');
    ob.goToAreaByName('Adoption Center');
    yield 20;
    if (s.area !== 'Adoption Center') return;
    for (let i = 0; i < 1 + this.int(2); i++) { ob.run.adpt.pick = i; s.command(3000 + this.int(ob.downloads.petz.length)); yield 250; }
    if (s.area === 'Adoption Center') s.command(20035);
    yield 60;
  }
}
