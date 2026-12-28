// Scripted input as plain data (JSON), so that the same script can be given to another engine.
//
// A script is a list of steps, done in order. A step first waits, then acts:
//   { "at": 200, "do": { "press": [500, 400] } }        at frame 200 (or at once when it is past)
//   { "wait": 30, "do": { "release": [500, 400] } }      30 frames after the step before
//   { "until": { "goal": "Eat" }, "within": 3000 }       once it holds; else the script ends there
// Input given "at frame n" is what the engine sees in frame n (frames count from 1). Steps whose
// time has come in the same frame are all done in it, except that the pointer's press and release
// never share a frame: the game samples the button once per frame and would miss the click.
import type { DialogView, EngineSession, Need, PetView } from './adapter';

/** A place on the stage, or the centre of a sprite (a toy's or pet's name) at that moment. */
export type Place = readonly [number, number] | { readonly on: string; readonly dx?: number; readonly dy?: number };

export type Action =
  | { readonly move: Place }
  | { readonly press: Place; readonly button?: 'left' | 'right' }
  | { readonly release: Place; readonly button?: 'left' | 'right' }
  /** The second press of a double click; it needs no release. */
  | { readonly twice: Place }
  | { readonly key: number }
  | { readonly activate: boolean }
  | { readonly command: number }
  | { readonly goTo: string }
  /** The dialog's result; in a menu { "item": "text" } picks by text. null cancels. */
  | { readonly answer: unknown }
  /** Words, or how loud it is from now on (0 to 10). */
  | { readonly say: string | number }
  /** pet -1: the baby that one of them looks after. */
  | { readonly setNeed: Need; readonly to: number; readonly pet?: number };

/** All the members given must hold. `pet` is an index into the session's pets (default 0). */
export interface Condition {
  readonly pet?: number;
  readonly inPlay?: boolean;
  readonly goal?: string;
  readonly state?: string;
  readonly need?: Need;
  readonly above?: number;
  readonly below?: number;
  readonly area?: string;
  /** A dialog is up: any (true), of this kind ('menu') or with this number. */
  readonly dialog?: true | string | number;
}

export interface Step {
  readonly at?: number;
  readonly wait?: number;
  readonly until?: Condition;
  /** For `until`: how many frames to wait at most. Default 3000 (90 s of play, 150 s in 4.2). */
  readonly within?: number;
  readonly do?: Action | readonly Action[];
}
export type Script = readonly Step[];

export interface ScriptResult {
  /** 'done': every step ran. 'waiting': the session ended first. 'timeout': an `until` never held. */
  status: 'done' | 'waiting' | 'timeout';
  /** The frame each finished step ran in. */
  steps: number[];
}

const asList = (x: Action | readonly Action[] | undefined): readonly Action[] => (x === undefined ? [] : Array.isArray(x) ? x as readonly Action[] : [x as Action]);

const dialogIs = (d: DialogView | null, want: true | string | number): boolean =>
  d !== null && (want === true || (typeof want === 'string' ? d.kind === want : d.id === want));

export function holds(c: Condition, s: EngineSession): boolean {
  if (c.area !== undefined && s.area !== c.area) return false;
  if (c.dialog !== undefined && !dialogIs(s.dialog, c.dialog)) return false;
  if (c.inPlay === undefined && c.goal === undefined && c.state === undefined && c.need === undefined) return true;
  const p: PetView | undefined = s.pets().find((q) => q.index === (c.pet ?? 0));
  if (!p) return c.inPlay === false && c.goal === undefined && c.state === undefined && c.need === undefined;
  if (c.inPlay !== undefined && p.inPlay !== c.inPlay) return false;
  if (c.goal !== undefined && p.goal !== c.goal) return false;
  if (c.state !== undefined && p.state !== c.state) return false;
  if (c.need !== undefined) {
    const v = p.need(c.need);
    if (c.above !== undefined && !(v > c.above)) return false;
    if (c.below !== undefined && !(v < c.below)) return false;
  }
  return true;
}

export class ScriptRunner {
  readonly result: ScriptResult = { status: 'done', steps: [] };
  private next = 0;
  /** The frame the step now waited for became the next one. */
  private since = 0;
  private lastButton = 0;

  constructor(private readonly script: Script) {
    if (script.length) this.result.status = 'waiting';
  }

  /** True while the next step answers or waits for a dialog: the runner then leaves it up. */
  get wantsDialog(): boolean {
    if (this.result.status !== 'waiting') return false;
    const s = this.script[this.next]!;
    return s.until?.dialog !== undefined || asList(s.do).some((a) => 'answer' in a);
  }

  /** Called before frame `frame` runs: does every step that is due. */
  before(frame: number, s: EngineSession): void {
    while (this.result.status === 'waiting') {
      const step = this.script[this.next]!;
      if (step.at !== undefined && frame < step.at) return;
      if (step.wait !== undefined && frame < this.since + step.wait) return;
      if (step.until !== undefined && !holds(step.until, s)) {
        if (frame - this.since >= (step.within ?? 3000)) this.result.status = 'timeout';
        return;
      }
      const acts = asList(step.do);
      if (acts.some((a) => 'press' in a || 'release' in a)) {
        if (this.lastButton === frame) return;
        this.lastButton = frame;
      }
      for (const a of acts) this.act(a, s);
      this.result.steps.push(frame);
      this.since = frame;
      if (++this.next === this.script.length) this.result.status = 'done';
    }
  }

  private act(a: Action, s: EngineSession): void {
    if ('move' in a) s.pointer('move', ...place(a.move, s), 'left');
    else if ('press' in a) s.pointer('press', ...place(a.press, s), a.button ?? 'left');
    else if ('release' in a) s.pointer('release', ...place(a.release, s), a.button ?? 'left');
    else if ('twice' in a) s.pointer('twice', ...place(a.twice, s), 'left');
    else if ('key' in a) s.key(a.key);
    else if ('activate' in a) s.activate(a.activate);
    else if ('command' in a) { if (!s.command(a.command)) throw new Error(`script: command ${a.command} while a dialog is up`); }
    else if ('goTo' in a) s.goTo(a.goTo);
    else if ('answer' in a) s.answer(pick(a.answer, s.dialog));
    else if ('say' in a) s.say(a.say);
    else if ('setNeed' in a) s.setNeed(a.pet ?? 0, a.setNeed, a.to);
    else throw new Error(`script: unknown action ${JSON.stringify(a)}`);
  }
}

function place(p: Place, s: EngineSession): [number, number] {
  if (!('on' in p)) return [p[0], p[1]];
  const r = s.locate(p.on);
  if (r === null) throw new Error(`script: no '${p.on}' in ${s.area}`);
  return [Math.trunc((r[0] + r[2]) / 2) + (p.dx ?? 0), Math.trunc((r[1] + r[3]) / 2) + (p.dy ?? 0)];
}

function pick(v: unknown, d: DialogView | null): unknown {
  if (d === null) throw new Error('script: an answer, but no dialog is up');
  if (v === null || typeof v !== 'object' || !('item' in v)) return v;
  const it = d.items.find((i) => i.text === v.item);
  if (!it) throw new Error(`script: no item '${String(v.item)}' in ${JSON.stringify(d.items.map((i) => i.text))}`);
  return it.id;
}
