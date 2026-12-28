// Who recognises what the player says. The game knows this interface only, so that another recogniser can be put in the
// place of the browser's (on-device-speech.ts); what it makes of the words is sim/hearing's.

/**
 * What is possible here. ready: it can start; download: it has to fetch something first (`install`); online: there is a
 * recogniser, but only one that sends what it hears to somebody, which this game does not use; none: there is none.
 */
export type Possible = 'ready' | 'download' | 'online' | 'none';

/** Why it ended by itself: the player or the browser does not allow the microphone; there is none; something else. */
export type Trouble = 'refused' | 'no microphone' | 'failed';

export interface ListenerEvents {
  /** Now the microphone is open. */
  open(): void;
  /** Somebody speaks, or has stopped. */
  speaking(on: boolean): void;
  /** Something was said, as text. */
  heard(text: string): void;
  /** It listens no more, and will not by itself. */
  ended(why: Trouble): void;
}

export interface Listener {
  /** Whether there seems to be one that works here, without asking it. */
  readonly isHere: boolean;
  /** Only when the player wants to talk: a browser that has the recogniser's interface but not the recogniser can die of the question. */
  possible(): Promise<Possible>;
  /** Fetches what it needs. To be called at a press of a button; the browser may ask the player. False: it did not come. */
  install(): Promise<boolean>;
  /** Listens until `stop`. `words`: what is likely to be said. */
  start(words: readonly string[], events: ListenerEvents): void;
  /** The microphone is closed, and nothing more is reported. */
  stop(): void;
}
