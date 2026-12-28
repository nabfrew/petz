// What the game asks the player: menus, messages and dialogs.
//
// Whatever needs an answer is a generator (a task) that yields its question and goes on with the answer. While a
// question is open no menu can be used, but the frames go on. What comes up in the middle of a frame is a request:
// it waits until the frame is over.
import { runAdoptCertificate } from '../family/adopting';
import { Ask, askForName, tellItIsGrown } from '../family/family-dialogs';
import type { Scene } from '../scene/scene';
import type { DialogOptions, Options } from './options';
import { choosePicture } from './own-picture';
import { filled, textOf } from './words';

/** `any`: what it yields and what it is answered depends on the question (src/engine/session.ts). */
export type Task = Generator<any, any, any>;

/** The kinds of requests; the two about pets' young are in family-dialogs.ts (Ask). */
export const Request = { adopt: 4, photo: 5, error: 6, warning: 7, menu: 9, picture: 12 } as const;

/** Where the texts of the errors begin. */
const ERRORS = 0x15df;

/** An error to be shown. There is only one at a time: a second one in the same frame takes the first one's place (OB-550). */
interface Trouble { number: number; caption: number; opening: number; args: readonly unknown[]; /** Of a warning: its text and title, and the option that turns it off. */ warning: { text: string; title: string; option: string } | null }

export abstract class Asking {
  /** The options, and what is told only so often. */
  shl!: Options;
  dlg!: DialogOptions;
  readonly strings = new Map<number, string>();
  /** The open questions, the latest last: only that one can be answered. */
  tasks: [Task, unknown][] = [];
  /** A frame is being worked out. */
  inFrame = false;
  /** What has come up in this frame; and what comes before the next one. */
  private requests: [kind: number, about: unknown][] = [];
  readonly posted: [kind: number, about?: unknown][] = [];
  private trouble: Trouble = { number: 0, caption: 0, opening: 0, args: [], warning: null };
  /** The last error that was shown. */
  lastClearedError = 0;

  abstract readonly run: Scene;
  abstract event(about: null, what: string, ...more: unknown[]): void;
  /** A command that is about the pets (3000 to 3999): true when there was such a pet. */
  protected abstract petCommand(id: number): Generator<unknown, boolean, any>;
  /** Any other command. */
  protected abstract menuCommand(id: number): Task;

  // ---------------------------------------------------------------- questions

  get ui(): any { return this.tasks.at(-1)?.[1] ?? null; }

  startTask(task: Task): void {
    this.tasks.push([task, null]);
    this.goOn(null);
  }
  answer(value: unknown): void {
    if (!this.tasks.length) throw new Error('no dialog or menu is up');
    this.goOn(value);
  }
  private goOn(value: unknown): void {
    const open = this.tasks.at(-1)!, next = open[0].next(value);
    // (it may have opened another one)
    if (next.done) this.tasks = this.tasks.filter((t) => t !== open); else open[1] = next.value;
  }

  // ---------------------------------------------------------------- requests

  pushRequest(kind: number, about: unknown = null): void { this.requests.push([kind, about]); }

  protected dealWithPosted(): void {
    while (this.posted.length) {
      const task = this.shlRequest(...this.posted.shift()!);
      if (task) this.startTask(task);
    }
  }
  /** One after the other: the next when the one before is answered. */
  protected dealWithRequests(): void {
    const { requests } = this;
    this.requests = [];
    if (requests.length) this.startTask(this.serve(requests));
  }
  private *serve(requests: readonly [number, unknown][]): Task {
    for (const [kind, about] of requests) {
      const task = this.shlRequest(kind, about);
      if (task) yield* task;
    }
  }

  /** Does what is asked for, or gives back the question that goes with it. (The name is the faithful version's.) */
  shlRequest(kind: number, about: unknown = null): Task | null {
    switch (kind) {
      case Ask.birth: return askForName(this as never, about as number);
      case Ask.growingUp: return tellItIsGrown(this as never, about as number);
      case Request.adopt: return this.run.adpt ? runAdoptCertificate(this as never, this.run.adpt) : null;
      case Request.photo: this.askForPhoto(); return null;
      case Request.error: return this.error();
      case Request.warning: return this.warning();
      case Request.menu:
        // (the game goes on behind it)
        this.shl.menuOpen = 1;
        this.startTask(this.popup(about as object));
        return null;
      case Request.picture: if (about !== null) return choosePicture(this as never, about as never); break;
    }
    this.event(null, 'shellRequest', kind);
    return null;
  }

  askForPhoto(): void {
    if (this.dlg.noPhotoNow) return;
    // (while the dialog is up: another photo, as the last)
    if (this.dlg.photoOpen && this.dlg.photoThere) this.dlg.photoPressed = this.dlg.photoButton; else this.dlg.photoAsked = 1;
  }

  // ---------------------------------------------------------------- commands

  private *popup(menu: object): Task {
    const picked: number | null = (yield { ...menu, kind: 'menu' }) ?? null;
    this.shl.menuOpen = 0;
    if (picked !== null) yield* this.carryOut(picked);
  }
  private *carryOut(id: number): Task {
    if (!(yield* this.petCommand(id))) yield* this.menuCommand(id);
  }

  /** An item of a menu was picked. False: not while a question is open. */
  command(id: number): boolean {
    if (this.tasks.length) return false;
    this.startTask(this.carryOut(id));
    return true;
  }

  // ---------------------------------------------------------------- messages

  petzString(id: number): string { return this.strings.get(id) ?? ''; }

  warnErrText(number: number, caption: number, opening: number, args: readonly unknown[] = []): [title: string, text: string] {
    return [textOf(this, caption), textOf(this, opening) + filled(textOf(this, number + ERRORS), ...args.map(String))];
  }

  /** Shows an error, as part of a task that waits for it; or when nothing does. */
  *warnErrMessageBox(number: number, caption: number, opening: number, args: readonly unknown[] = []): Task {
    Object.assign(this.trouble, { number, caption, opening, args: [...args] });
    yield* this.error();
  }
  warnErrMessage(number: number, caption: number, opening: number, args: readonly unknown[] = []): void {
    if (!this.inFrame) { this.startTask(this.warnErrMessageBox(number, caption, opening, args)); return; }
    Object.assign(this.trouble, { number, caption, opening, args: [...args] });
    this.pushRequest(Request.error);
  }
  private *error(): Task {
    const { number, caption, opening, args } = this.trouble, [title, text] = this.warnErrText(number, caption, opening, args);
    yield* this.message({ kind: 'message', caption: title, text, err: number });
    this.lastClearedError = number;
  }

  /** A warning with "don't show this again", which clears the option of that name. */
  warningWithShutoff(number: number, caption: number, opening: number, option: string): void {
    if (!(this.dlg[option as 'warnsUsedNametag'] ?? 1)) { this.lastClearedError = number; return; }
    const [title, text] = this.warnErrText(number, caption, opening);
    Object.assign(this.trouble, { number, warning: { text, title, option } });
    if (this.inFrame) this.pushRequest(Request.warning); else this.startTask(this.warning());
  }
  private *warning(): Task {
    const { number, warning } = this.trouble;
    if (yield* this.message({ kind: 'message', caption: warning!.title, text: warning!.text, err: number, shutoff: true })) this.dlg[warning!.option as 'warnsUsedNametag'] = 0;
    this.lastClearedError = number;
  }

  /** While a message is up the pets start on nothing, and a frame is left out for it. */
  private *message(question: object): Task {
    this.shl.dialogsOpen += 1;
    this.dlg.skipFrames += 1;
    const answer: unknown = yield question;
    this.shl.dialogsOpen -= 1;
    return answer;
  }
}
