// The browser's own speech recognition, where it works on the device itself (Web Speech API, `processLocally`): what is
// said leaves the computer for nowhere. Browsers without that are told apart from those that only have a recogniser on
// some server; that one is never started.
import type { Listener, ListenerEvents, Possible, Trouble } from './listener';

/** What is used of the browser's interface. */
interface Recognition {
  lang: string; continuous: boolean; interimResults: boolean; processLocally: boolean; phrases?: unknown;
  onstart: (() => void) | null; onspeechstart: (() => void) | null; onspeechend: (() => void) | null; onend: (() => void) | null;
  onresult: ((e: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  start(): void; abort(): void;
}
interface RecognitionClass {
  new (): Recognition;
  readonly prototype: Recognition;
  available(options: Options): Promise<string>;
  install(options: Options): Promise<boolean>;
}
interface Options { langs: string[]; processLocally: boolean }
export interface SpeechScope { navigator?: { userAgent?: string }; SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown; SpeechRecognitionPhrase?: new (phrase: string, boost: number) => unknown }

/** The words of the game are English. */
const LANGUAGE = 'en-US', OPTIONS: Options = { langs: [LANGUAGE], processLocally: true };
/** How much likelier the words of the game are than others (0 to 10). */
const LIKELY = 3;
/** A recogniser may stop after some silence; it is started again. When it stops at once every time there is something wrong. */
const AT_ONCE_MS = 1000, TIMES = 4;
const PATIENCE_MS = 3000;

const TROUBLE: Readonly<Record<string, Trouble>> = { 'not-allowed': 'refused', 'audio-capture': 'no microphone', 'service-not-allowed': 'failed', 'language-not-supported': 'failed', network: 'failed' };

export class OnDeviceSpeech implements Listener {
  private readonly recogniser: RecognitionClass | null;
  private current: Recognition | null = null;
  private takesPhrases = true;
  private short = 0;

  constructor(private readonly scope: SpeechScope = globalThis as SpeechScope, private readonly clock: () => number = () => performance.now()) {
    const found = scope.SpeechRecognition as RecognitionClass | undefined;
    // (a browser that does not know `processLocally` would pass over it, and send the sound away)
    // (Chromium on Android has all of it, and nothing behind it)
    this.recogniser = !/Android/.test(scope.navigator?.userAgent ?? '') && typeof found === 'function' && 'available' in found && 'install' in found && 'processLocally' in found.prototype ? found : null;
  }

  get isHere(): boolean { return this.recogniser !== null; }

  async possible(): Promise<Possible> {
    const other: Possible = this.scope.webkitSpeechRecognition || (this.scope.SpeechRecognition && !this.recogniser) ? 'online' : 'none';
    if (!this.recogniser) return other;
    const late = new Promise<string>((resolve) => { setTimeout(resolve, PATIENCE_MS, 'unavailable'); });
    const is = await Promise.race([this.recogniser.available(OPTIONS), late]).catch(() => 'unavailable');
    return is === 'available' ? 'ready' : is === 'downloadable' || is === 'downloading' ? 'download' : other;
  }

  async install(): Promise<boolean> {
    return await this.recogniser?.install(OPTIONS).catch(() => false) ?? false;
  }

  start(words: readonly string[], events: ListenerEvents): void {
    this.stop();
    this.short = 0;
    this.listen(words, events);
  }

  stop(): void {
    const { current } = this;
    this.current = null;
    if (!current) return;
    current.onstart = current.onspeechstart = current.onspeechend = current.onend = current.onresult = current.onerror = null;
    try { current.abort(); } catch { /* it had ended */ }
  }

  private listen(words: readonly string[], events: ListenerEvents): void {
    const r = this.current = new this.recogniser!(), started = this.clock(), again = (): void => { this.stop(); this.listen(words, events); };
    const end = (why: Trouble): void => { this.stop(); events.ended(why); };
    r.lang = LANGUAGE;
    r.continuous = true;
    r.interimResults = false;
    r.processLocally = true;
    const { SpeechRecognitionPhrase: Phrase } = this.scope;
    if (Phrase && 'phrases' in r && this.takesPhrases) try { r.phrases = words.map((w) => new Phrase(w, LIKELY)); } catch { this.takesPhrases = false; }
    r.onstart = () => events.open();
    r.onspeechstart = () => events.speaking(true);
    r.onspeechend = () => events.speaking(false);
    r.onresult = ({ resultIndex, results }) => {
      for (let i = resultIndex; i < results.length && this.current === r; i++) if (results[i]!.isFinal) events.heard(results[i]![0]!.transcript);
    };
    r.onerror = ({ error }) => {
      if (error === 'phrases-not-supported' && this.takesPhrases) { this.takesPhrases = false; again(); return; }
      const why = TROUBLE[error];
      if (why) end(why);                                    // (else, as with silence: `onend` follows)
    };
    r.onend = () => {
      events.speaking(false);
      this.short = this.clock() - started < AT_ONCE_MS ? this.short + 1 : 0;
      if (this.short >= TIMES) end('failed'); else again();
    };
    // (should the browser take the setting back, nothing is sent)
    if (r.processLocally !== true) { end('failed'); return; }
    try { r.start(); } catch { end('failed'); }
  }
}
