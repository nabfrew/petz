// The microphone as the page looks after it, with a made-up listener, and the game behind it.
import { afterEach, describe, expect, test, vi } from 'vitest';
import { APP_FIXES } from '@/core/fixes';
import { MENU_VOICE } from '@/engine/session';
import type { Listener, ListenerEvents, Trouble } from '@/platform/listener';
import { inWords } from '@/shell/talk-view';
import { Talking, type Hearer } from '@/shell/talking';
import { adoptTwo } from '../helpers/adopting';
import { haveData } from '../helpers/port';
import { startSession } from '../helpers/session';

afterEach(() => { vi.unstubAllGlobals(); });

class MadeUp implements Listener {
  events: ListenerEvents | null = null;
  words: readonly string[] = [];
  readonly isHere = true;
  possible = async (): Promise<'ready'> => 'ready';
  install = async (): Promise<boolean> => true;
  start(words: readonly string[], events: ListenerEvents): void { this.words = words; this.events = events; }
  stop(): void { this.events = null; }
}
function talkingTo(game: Hearer): { talking: Talking; mic: MadeUp; page: { playing: boolean; changes: number; ended: Trouble[] } } {
  const mic = new MadeUp(), page = { playing: true, changes: 0, ended: [] as Trouble[] };
  return { talking: new Talking(mic, () => game, () => page.playing, () => { page.changes++; }, (why) => page.ended.push(why)), mic, page };
}

test('the microphone is closed until it is opened, and says when it really is', () => {
  const heard: string[] = [], levels: boolean[] = [], { talking, mic, page } = talkingTo({ heard: (t) => { heard.push(t); return []; }, speaking: (on) => levels.push(on), allWords: () => ['sit'] });
  expect([talking.microphone, mic.events]).toEqual(['closed', null]);
  talking.open();
  expect([talking.microphone, mic.words]).toEqual(['opening', ['sit']]);
  mic.events!.open();
  expect(talking.microphone).toBe('open');
  mic.events!.speaking(true);
  mic.events!.heard('sit');
  // nobody hears it while the game stands still
  page.playing = false;
  mic.events!.speaking(true);
  mic.events!.heard('speak');
  page.playing = true;
  expect([heard, levels, talking.last]).toEqual([['sit'], [true], { text: 'sit', understood: [] }]);
  talking.close();
  expect([talking.microphone, mic.events, levels.at(-1)]).toEqual(['closed', null, false]);
  talking.open();
  mic.events!.ended('refused');
  expect([talking.microphone, page.ended]).toEqual(['closed', ['refused']]);
});

describe.skipIf(!haveData)('with the game', () => {
  test('what is heard and what is tapped on reaches the pets', async () => {
    const t = await startSession({ fixes: APP_FIXES }), { s } = t;
    await adoptTwo(t, ['Calico', 'Labrador'], ['Mimi', 'Tom']);
    const { talking, mic } = talkingTo(s);
    talking.open();
    expect(mic.words).toEqual(expect.arrayContaining(['Mimi', 'Tom', 'roll over', 'milk']));
    mic.events!.heard('Tom, sit down please.');
    expect(inWords(talking.last!)).toBe('Tom, sit down');
    t.until(() => s.listeners().some((l) => l.isMeant), 400);
    expect(s.listeners()).toEqual([{ name: 'Mimi', isMeant: false }, { name: 'Tom', isMeant: true }]);
    talking.say('Mimi');
    t.until(() => s.listeners()[0]!.isMeant, 400);
    talking.say('abracadabra');
    expect(inWords(talking.last!)).toBe('abracadabra?');
  }, 60_000);

  test('the menu is in the place of the original\u2019s, and what can be said is in short', async () => {
    const { s } = await startSession({ fixes: APP_FIXES }), words = Object.fromEntries(s.words().map((w) => [w.subject, w.words]));
    expect(s.menuBar().at(-1)).toMatchObject({ index: MENU_VOICE, title: 'Voice Rec' });
    expect(s.menu(MENU_VOICE)).toEqual([]);
    expect(words.toys!.map((w) => w[0])).toEqual(['ball', 'stick', 'disk', 'milk', 'bowl', 'brush', 'shell', 'clothes']);
    expect(words.tricks!.map((w) => w[0])).toEqual(['sit', 'up', 'down', 'roll', 'dead', 'speak', 'beg', 'hold', 'hide']);
    expect(words.fetching!.flat()).toEqual(['fetch', ...['ball', 'stick', 'disk', 'milk', 'bowl', 'brush', 'shell', 'clothes', 'doll'].map((w) => `fetch the ${w}`)]);
    // each of them is understood
    for (const w of Object.values(words).flat(2)) expect(s.heard(w), w).toEqual([{ words: w, to: [] }]);
  }, 60_000);
});
