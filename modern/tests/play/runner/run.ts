// One headless session: steps an engine through its frames, plays the script and writes down what
// happened. Only adapter.ts's view of the engine is used here.
import { MOODS, NEEDS, type EngineAdapter, type EngineSession, type FrameEvent, type Mood, type Need, type SessionSpec } from './adapter';
import { frameMs } from '@/core/pace';
import { ScriptRunner, type Script, type ScriptResult } from './script';

export interface RunSpec extends SessionSpec {
  /** How many timer messages to play (2000 a minute, 120000 an hour; at the pace of 4.2 1200 and 72000). */
  readonly frames: number;
  readonly script?: Script;
  /** Stops as soon as the script is through (or has waited too long), however many frames are left. */
  readonly endsWithScript?: boolean;
  /** Needs and moods are sampled every so many frames. Default: every 6 s, which is 200 (4.2: 120). */
  readonly sampleEvery?: number;
  /** Also write down, as a number a frame, how all bodies look: where their eyes go, their lids, blends...; with `draw` the whole picture too. */
  readonly looks?: boolean;
}

export interface PetReport {
  readonly name: string;
  readonly breed: string;
  readonly species: 'cat' | 'dog';
  /** Its place in the session's list of pets; -1: a visitor, a host or a baby. */
  readonly index: number;
  /**
   * The frames counted for this pet: game time advanced, and the pet was in the current area and
   * out of the carrying case at the end of the frame. All the other numbers are over these frames.
   */
  frames: number;
  /** chosen: how often the pet started the goal; frames: how many frames ended with it on top. */
  readonly goals: Record<string, { chosen: number; frames: number }>;
  /** entered: how often the state was entered; frames: how many frames ended in it. */
  readonly states: Record<string, { entered: number; frames: number }>;
  /**
   * Whole-body animations. played: how often one began, seen as a change of the animation from one
   * counted frame to the next, or the same one starting again; frames: frames that showed it.
   * One that comes and goes within a single frame is never seen, here as on the screen.
   */
  readonly actions: Record<string, { played: number; frames: number }>;
  /** Sounds the pet itself made: how often each started. */
  readonly sounds: Record<string, number>;
  /** The value at the end of every sampleEvery-th frame; null when the pet was not in play. */
  readonly needs: Record<Need, (number | null)[]>;
  readonly moods: Record<Mood, (number | null)[]>;
}

export interface RunReport {
  readonly engine: { readonly name: string; readonly version: string };
  readonly spec: RunSpec;
  /** Timer messages played, and how many of them advanced the game's time. */
  frames: number;
  advanced: number;
  readonly sampleEvery: number;
  /** The areas in the order visited, with the first frame that ended there. */
  readonly areas: { frame: number; area: string }[];
  readonly pets: PetReport[];
  /** Sounds not made by a pet (toys, the area, the case, the cursor): how often each started. */
  readonly sounds: Record<string, number>;
  /** Dialogs, menus and messages as they came up. */
  readonly dialogs: { frame: number; kind: string; id: number | null; text: string | null }[];
  /** Pet files written. The ones written on leaving the game have the last frame's number. */
  readonly saved: { frame: number; name: string }[];
  readonly script: ScriptResult;
  readonly looks?: number[];
  /** With `looks`: what was saved in the end (EngineSession.kept). */
  kept?: Record<string, string>;
  /** What the engine reported as missing or faulty, with how often. */
  readonly notes: Record<string, number>;
  /** The session stopped here: an exception in the engine or an impossible script. */
  error: { frame: number; message: string } | null;
}

const SAMPLE_MS = 6000;

/** How long the run took on this machine; kept out of the report, which is reproducible. */
export interface Timing { readonly setupMs: number; readonly runMs: number }

const bump = <K extends string>(o: Record<string, Record<K | 'frames', number>>, key: string, count: K, n: number, frames: number): void => {
  const e = (o[key] ??= { [count]: 0, frames: 0 } as Record<K | 'frames', number>);
  e[count] += n;
  e.frames += frames;
};
const hash = (text: string): number => {
  let h = 0;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193) + i | 0;
  return h;
};
const pictureHash = (pixels: Uint8Array): number => {
  let h = 0;
  for (let i = 0; i < pixels.length; i++) h = Math.imul(h ^ pixels[i]!, 0x01000193) + i | 0;
  return h;
};
const lists = <K extends string>(keys: readonly K[]): Record<K, (number | null)[]> => Object.fromEntries(keys.map((k) => [k, []])) as unknown as Record<K, (number | null)[]>;

export async function runSession(engine: EngineAdapter, spec: RunSpec): Promise<{ report: RunReport; timing: Timing }> {
  const t0 = performance.now();
  const every = spec.sampleEvery ?? SAMPLE_MS / frameMs(spec.pace);
  const script = new ScriptRunner(spec.script ?? []);
  const report: RunReport = {
    engine: { name: engine.name, version: engine.version }, spec, frames: 0, advanced: 0, sampleEvery: every,
    areas: [], pets: [], sounds: {}, dialogs: [], saved: [], script: script.result, notes: {}, error: null, ...(spec.looks && { looks: [] }),
  };
  const pets = new Map<string, PetReport>();
  const lastAction = new Map<string, { action: string | null; frame: number }>();
  let samples = 0;
  const s = await engine.createSession(spec);
  const t1 = performance.now();

  const petReport = (key: string): PetReport | undefined => {
    const had = pets.get(key);
    if (had) return had;
    const p = s.pets().find((q) => q.key === key);
    if (!p) return undefined;
    const r: PetReport = { name: p.name, breed: p.breed, species: p.species, index: p.index, frames: 0, goals: {}, states: {}, actions: {},
      sounds: {}, needs: lists(NEEDS), moods: lists(MOODS) };
    for (const l of [...Object.values(r.needs), ...Object.values(r.moods)]) for (let i = 0; i < samples; i++) l.push(null);
    pets.set(key, r);
    report.pets.push(r);
    return r;
  };
  const take = (events: readonly FrameEvent[]): void => {
    for (const e of events) {
      if (e.type === 'goal') { const r = petReport(e.pet); if (r) bump(r.goals, e.goal, 'chosen', 1, 0); }
      else if (e.type === 'state') { const r = petReport(e.pet); if (r) bump(r.states, e.state, 'entered', 1, 0); }
      else if (e.type === 'sound') {
        const r = e.pet === null ? undefined : petReport(e.pet);
        const to = r ? r.sounds : report.sounds, k = r ? e.sound : `${e.source}: ${e.sound}`;
        to[k] = (to[k] ?? 0) + 1;
      } else if (e.type === 'saved') report.saved.push({ frame: report.frames, name: e.name });
      else report.notes[e.note] = (report.notes[e.note] ?? 0) + 1;
    }
  };

  let shown: unknown = null;
  const seeDialog = (): void => {
    const d = s.dialog;
    const k = d === null ? null : JSON.stringify(d);
    if (d !== null && k !== shown) report.dialogs.push({ frame: report.frames, kind: d.kind, id: d.id, text: d.text });
    shown = k;
  };
  try {
    for (let f = 1; f <= spec.frames; f++) {
      // let the process answer its messages now and then (a test runner takes silence for a crash)
      if (f % 100 === 0) await new Promise((ok) => setTimeout(ok, 0));
      const wait = s.prepare();
      if (wait) await wait;
      script.before(f, s);
      if (spec.endsWithScript && script.result.status !== 'waiting') break;
      seeDialog();
      const { advanced, events } = s.step();
      report.frames = f;
      if (advanced) report.advanced++;
      take(events);
      report.looks?.push(hash(s.bodies()) + (spec.draw ? pictureHash(s.picture()) : 0));
      if (report.areas.at(-1)?.area !== s.area) report.areas.push({ frame: f, area: s.area });
      const views = s.pets();
      for (const p of views) {
        const r = petReport(p.key)!;
        if (!advanced || !p.inPlay) continue;
        r.frames++;
        bump(r.goals, p.goal ?? 'none', 'chosen', 0, 1);
        bump(r.states, p.state, 'entered', 0, 1);
        const was = lastAction.get(p.key);
        if (p.action !== null) bump(r.actions, p.action, 'played', !was || was.action !== p.action || p.actionFrame < was.frame ? 1 : 0, 1);
        lastAction.set(p.key, { action: p.action, frame: p.actionFrame });
      }
      if (f % every === 0) {
        samples++;
        for (const [key, r] of pets) {
          const p = views.find((q) => q.key === key), v = p?.inPlay ? p : null;
          for (const n of NEEDS) r.needs[n].push(v === null ? null : v.need(n));
          for (const m of MOODS) r.moods[m].push(v === null ? null : v.mood(m));
        }
      }
      seeDialog();
      // nobody is there to answer: cancelled, unless the script is about to deal with it
      if (s.dialog !== null && !script.wantsDialog) dismiss(s);
    }
    while (s.dialog !== null) dismiss(s);
    take(s.quit());
    if (spec.looks) report.kept = s.kept();
  } catch (e) {
    report.error = { frame: report.frames + 1, message: e instanceof Error ? e.stack ?? e.message : String(e) };
  }
  return { report, timing: { setupMs: t1 - t0, runMs: performance.now() - t1 } };
}

function dismiss(s: EngineSession): void {
  for (let i = 0; s.dialog !== null; i++) {
    if (i === 20) throw new Error(`a dialog comes back after every cancel: ${JSON.stringify(s.dialog)}`);
    s.answer(null);
  }
}
