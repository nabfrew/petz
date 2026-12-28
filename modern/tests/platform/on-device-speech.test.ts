// The browser's speech recognition as the game uses it: only on the device itself, with a made-up browser.
import { describe, expect, test, vi } from 'vitest';
import type { ListenerEvents } from '@/platform/listener';
import { OnDeviceSpeech, type SpeechScope } from '@/platform/on-device-speech';

/** A browser's recogniser; `made`: all that were started or not. */
function browser(status: string, { local = true, phrases = false } = {}): SpeechScope & { made: any[]; asked: any[] } {
  const made: any[] = [], asked: any[] = [];
  class Recognition {
    started = 0; aborted = 0;
    constructor() { made.push(this); if (phrases) (this as any).phrases = []; }
    start(): void { this.started++; }
    abort(): void { this.aborted++; }
    static available = async (o: unknown): Promise<string> => { asked.push(o); return status; };
    static install = async (): Promise<boolean> => true;
  }
  if (local) Object.assign(Recognition.prototype, { processLocally: false });
  return { SpeechRecognition: Recognition, made, asked, ...(phrases ? { SpeechRecognitionPhrase: class { constructor(readonly phrase: string, readonly boost: number) {} } as never } : {}) };
}
function listening(scope: SpeechScope, now = () => 0): { speech: OnDeviceSpeech; log: string[] } {
  const log: string[] = [], events: ListenerEvents = { open: () => log.push('open'), speaking: (on) => log.push(on ? 'speaks' : 'silent'), heard: (t) => log.push(t), ended: (why) => log.push(`ended: ${why}`) };
  const speech = new OnDeviceSpeech(scope, now);
  speech.start(['sit', 'Rex'], events);
  return { speech, log };
}
const said = (text: string, isFinal = true): any => Object.assign([{ transcript: text }], { isFinal });

describe('what is possible', () => {
  test.each<[string, SpeechScope, string]>([
    ['no recogniser at all', {}, 'none'],
    ['only the old one, as in Safari and on Android', { webkitSpeechRecognition: class {} }, 'online'],
    ['one that does not know how to stay on the device', browser('available', { local: false }), 'online'],
    ['on the device', browser('available'), 'ready'],
    ['... after a download', browser('downloadable'), 'download'],
    ['... which is under way', browser('downloading'), 'download'],
    ['Chromium on Android, which has only the interface', { ...browser('available'), navigator: { userAgent: 'Mozilla/5.0 (Linux; Android 10; K) Chrome/156.0.0.0 Mobile' } }, 'online'],
    ['not for English', browser('unavailable'), 'none'],
    ['not for English, but over the Internet', { ...browser('unavailable'), webkitSpeechRecognition: class {} }, 'online'],
  ])('%s', async (_, scope, want) => { expect(await new OnDeviceSpeech(scope).possible()).toBe(want); });

  test('it asks for English on the device; a browser that never answers has none', async () => {
    const scope = browser('available');
    await new OnDeviceSpeech(scope).possible();
    expect(scope.asked).toEqual([{ langs: ['en-US'], processLocally: true }]);
    vi.useFakeTimers();
    (scope.SpeechRecognition as any).available = () => new Promise(() => {});
    const answer = new OnDeviceSpeech(scope).possible();
    await vi.advanceTimersByTimeAsync(5000);
    expect(await answer).toBe('none');
    vi.useRealTimers();
  });
});

describe('listening', () => {
  test('always on the device; what is said comes once it is certain', () => {
    const scope = browser('available'), { log } = listening(scope), [r] = scope.made;
    expect([r.processLocally, r.continuous, r.lang, r.started]).toEqual([true, true, 'en-US', 1]);
    r.onstart();
    r.onspeechstart();
    r.onresult({ resultIndex: 0, results: [said('Rex', false)] });
    r.onresult({ resultIndex: 0, results: [said('Rex, sit.')] });
    r.onspeechend();
    r.onresult({ resultIndex: 1, results: [said('Rex, sit.'), said(' Good boy.')] });
    expect(log).toEqual(['open', 'speaks', 'Rex, sit.', 'silent', ' Good boy.']);
  });
  test('goes on after silence, but not when it ends at once each time', () => {
    let now = 0;
    const scope = browser('available'), { log } = listening(scope, () => now);
    for (let i = 0; i < 10; i++) { now += 8000; scope.made.at(-1).onerror({ error: 'no-speech' }); scope.made.at(-1).onend(); }
    expect(scope.made).toHaveLength(11);
    for (let i = 0; i < 4; i++) { now += 10; scope.made.at(-1).onend(); }
    expect(log.at(-1)).toBe('ended: failed');
    expect(scope.made).toHaveLength(14);
  });
  test('stopped it is closed, and says nothing more', () => {
    const scope = browser('available'), { speech, log } = listening(scope), [r] = scope.made;
    r.onstart();
    speech.stop();
    expect([r.aborted, r.onresult, r.onend]).toEqual([1, null, null]);
    expect(log).toEqual(['open']);
  });
  test('ends with the reason', () => {
    for (const [error, why] of [['not-allowed', 'refused'], ['audio-capture', 'no microphone'], ['service-not-allowed', 'failed'], ['network', 'failed']]) {
      const scope = browser('available'), { log } = listening(scope), [r] = scope.made;
      r.onerror({ error });
      expect(log).toEqual([`ended: ${why}`]);
      expect(r.onend).toBeNull();
    }
  });
  test('tells the browser which words are likely, and does without where it cannot use them', () => {
    const scope = browser('available', { phrases: true });
    listening(scope);
    expect(scope.made[0].phrases.map((p: any) => p.phrase)).toEqual(['sit', 'Rex']);
    scope.made[0].onerror({ error: 'phrases-not-supported' });
    expect(scope.made).toHaveLength(2);
    expect([scope.made[1].phrases, scope.made[1].started]).toEqual([[], 1]);
  });
});
