// The microphone, as the page looks after it: closed until the player opens it, and closed again whenever nobody would
// expect it to be open. What is heard goes to the game only while that is played.
import type { Listener, Possible, Trouble } from '@/platform/listener';
import type { Understood } from '@/engine/session';

/** What it needs of the game. */
export interface Hearer {
  heard(text: string): readonly Understood[];
  speaking(on: boolean): void;
  allWords(): string[];
}
/** closed; opening (the browser may be asking the player); open: it hears everything. */
export type Microphone = 'closed' | 'opening' | 'open';
/** What was said last, and what of it the pets understand. */
export interface Last { readonly text: string; readonly understood: readonly Understood[] }

export class Talking {
  microphone: Microphone = 'closed';
  last: Last | null = null;

  /** `isPlaying`: the pets can hear something. `changed`: something of the above has. `ended`: it closed by itself. */
  constructor(readonly listener: Listener, private readonly game: () => Hearer | null, private readonly isPlaying: () => boolean,
    private readonly changed: () => void, private readonly ended: (why: Trouble) => void) {}

  possible(): Promise<Possible> { return this.listener.possible(); }

  open(): void {
    const game = this.game();
    if (!game || this.microphone !== 'closed') return;
    this.set('opening');
    this.listener.start(game.allWords(), {
      open: () => this.set('open'),
      speaking: (on) => { if (!on || this.isPlaying()) this.game()?.speaking(on); },
      heard: (text) => this.say(text),
      ended: (why) => { this.set('closed'); this.game()?.speaking(false); this.ended(why); },
    });
  }

  close(): void {
    if (this.microphone === 'closed') return;
    this.listener.stop();
    this.game()?.speaking(false);
    this.set('closed');
  }

  /** Said, or a word tapped on. While the game asks something or stands still nobody hears it. */
  say(text: string): void {
    const game = this.game();
    if (!game || !this.isPlaying() || !text.trim()) return;
    this.last = { text: text.trim(), understood: game.heard(text) };
    this.changed();
  }

  private set(to: Microphone): void {
    if (this.microphone === to) return;
    this.microphone = to;
    this.changed();
  }
}
