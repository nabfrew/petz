// What the player says to the pets, on its way from whoever recognises it (the page's listener, or a word tapped on) to
// the pets: each hears one thing in a frame, a word or a name, as an event of its own (mind/events.ts, commands.ts).
//
// The pet whose name was said last is the one that is spoken to, until nothing has been said to it for a while.
import { isOn } from '@/core/fixes';
import { isAnswering, isFree, nameOf, Said, type Recogniser } from '../mind/commands';
import type { Brain } from '../mind/brain';
import { petBrains, pushEventToAllPetz } from '../mind/events';
import { Event } from '../mind/words';
import type { Game } from '../session/game';
import { understand, type Order } from './sentence';
import { NAMES, NOTHING, NO_WORD, TO_FETCH, type Vocabulary } from './vocabulary';

/** So many frames after the last word to it a pet is not the one spoken to any more. */
const FORGOTTEN = 140;
/** From this level of sound on (0 to 10) the pets hear that there is something, once in so many frames. */
const LOUD = 3, EVERY = 28;
/** Who does something else is waited for, but not for longer than this. */
const PATIENCE_MS = 8000;

/** Something that was understood: a word of the vocabulary or a name, and the names of those it was for. */
export interface Understood { readonly words: string; readonly to: readonly string[] }

export class Hearing implements Recogniser {
  focus: Brain | null = null;
  focusFrame = 0;
  phrase = NOTHING;
  /** How loud it is, 0 to 10. */
  level = 0;
  private lastSound = 0;
  /** What has not been told to the pets yet, and for how many frames the first of it has waited. */
  private waiting: Order[] = [];
  private waited = 0;

  constructor(private readonly game: Game, readonly dict: Vocabulary) {}

  /** The names of the pets there are, as they are called now. */
  adopted(): string[] { return this.game.adopted.map((e) => String((e as { name?: unknown }).name ?? '')); }

  /**
   * Somebody said this, and the pets hear it from the next frame on. With CH-08 it can be a whole sentence, and takes the
   * place of what is still waiting; else only one word of the list counts, or one name. Gives what was understood.
   */
  heard(text: string): Understood[] {
    const names = this.adopted();
    if (!isOn(this.game.fixes, 'CH-08')) {
      this.phrase = this.dict.exactly(text, names);
      return this.phrase === NO_WORD ? [] : [{ words: this.phrase >= NAMES ? names[this.phrase - NAMES]! : this.dict.words[this.phrase]!.text, to: [] }];
    }
    if (!text.trim()) return [];
    const orders = understand(text, this.dict, names, isOn(this.game.fixes, 'CH-18'));
    this.waiting = orders.length ? orders : [{ what: NO_WORD, to: [] }];
    this.waited = 0;
    return orders.map(({ what, to, fetch }) => (typeof what === 'string' ? { words: what, to: [] } : { words: fetch ? this.dict.asking(what) : this.dict.words[what]!.text, to }));
  }

  /** The pets that are about, by name, and which of them is the one spoken to. */
  listeners(): { name: string; isMeant: boolean }[] {
    return this.about().map((b) => ({ name: nameOf(b), isMeant: b === this.focus })).filter(({ name }) => name !== '');
  }
  private about(): Brain[] { return petBrains(this.game.run.forMinds as Parameters<typeof petBrains>[0]).filter((b) => b.hostIsArea()); }

  /** Whether something is still to be told. */
  get isWaiting(): boolean { return this.waiting.length > 0 || this.phrase !== NOTHING; }

  /** Before each frame, also one that is spent on going somewhere else. */
  forget(): void {
    if (this.focus === null || this.game.tick - this.focusFrame <= FORGOTTEN) return;
    this.focus = null;
    this.focusFrame = 0;
  }

  /** Before the scene moves: the pets are told. */
  tell(): void {
    const { game } = this, about = game.run.forMinds as Parameters<typeof pushEventToAllPetz>[0];
    if (this.waiting.length && this.phrase === NOTHING) this.next();
    if (this.phrase !== NOTHING) pushEventToAllPetz(about, Event.voicePhrase, null, null);
    else if (this.level >= LOUD && game.tick > this.lastSound + EVERY) {
      pushEventToAllPetz(about, Event.voice, null, null);
      this.lastSound = game.tick;
    }
  }
  /** Afterwards: each word is heard once. */
  done(): void { this.phrase = NOTHING; }

  private next(): void {
    const { what, to, fetch } = this.waiting[0]!, names = this.adopted();
    if (typeof what === 'string') {
      this.waiting.shift();
      if (names.includes(what)) this.phrase = NAMES + names.indexOf(what);
      return;
    }
    const about = this.about(), meant = about.filter((b) => to.includes(nameOf(b)));
    const listeners = to.length ? meant : this.focus ? about.filter((b) => b === this.focus) : about;
    // a word that nothing may keep a pet from (blame), or that means nothing, does not wait; the others until nobody is busy with the one before
    const patient = what !== NO_WORD && this.dict.words[what]!.meaning !== Said.blame, isBusy = listeners.some(isAnswering) || !listeners.some(isFree);
    if (patient && listeners.length && isBusy && ++this.waited * this.game.frameMs < PATIENCE_MS) {
      if (!to.length && this.focus) this.focusFrame = this.game.tick;       // (it is still the one that was meant when this was said)
      return;
    }
    this.waiting.shift();
    this.waited = 0;
    // for somebody who is not here: the others hear the name, and do not take it for themselves
    if (to.length && !meant.length) { this.phrase = NAMES + names.indexOf(to[0]!); return; }
    if (to.length) {
      this.focus = meant.length === 1 && to.length === 1 ? meant[0]! : null;
      this.focusFrame = this.game.tick;
    }
    this.phrase = fetch ? TO_FETCH + what : what;
  }
}
