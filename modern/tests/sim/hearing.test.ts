// What the player says to the pets: the words of the game's files, as the faithful version reads them; whole sentences (CH-08); and
// what the pets hear of it.
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { CustomDictionary, PHRASE_NAME0, PHRASE_NOISE, StandInEngine } from '@port/voice.js';
import { APP_FIXES, PORT_RULES } from '@/core/fixes';
import { Said } from '@/sim/mind/commands';
import { Attr, Event, Goal, Kind, Plan, Trait } from '@/sim/mind/words';
import { lettersApart, plain, understand } from '@/sim/hearing/sentence';
import { NAMES, NO_WORD, TO_FETCH, Vocabulary, readWords } from '@/sim/hearing/vocabulary';
import { adoptTwo } from '../helpers/adopting';
import { pause } from '../helpers/pause';
import { startSession, type TestSession } from '../helpers/session';
import { haveData } from '../helpers/port';

const FILES = ['public/data/Petz_4_Rez/TXT/VOICEREC_GLOBAL.txt', 'public/data/Toyz/Milk_Bottle/TXT/VOICEREC_MILK_X1.txt'];
const texts = haveData ? FILES.map((f) => new TextDecoder('latin1').decode(readFileSync(f))) : [];

describe.skipIf(!haveData)('the words', () => {
  const ours = new Vocabulary(texts), theirs = new CustomDictionary();
  theirs.loadVocabulary(texts);
  test('are those of the faithful version, with its numbers and meanings', () => {
    expect(ours.words).toHaveLength(130);
    ours.words.forEach(({ text }, i) => {
      expect(theirs.phraseText(i).toLowerCase()).toBe(text.toLowerCase());
      expect(ours.conceptForPhrase(i, 'Rex', []), text).toBe(theirs.conceptForPhrase(i, 'Rex', []));
    });
    for (let c = 0; c < 40; c++) expect(ours.getConcept(c)).toBe(!!theirs.getConcept(c));
    const names = ['Rex', 'Cleo', 'Rex'];
    for (const phrase of [NO_WORD, NAMES, NAMES + 1, NAMES + 2, -1, 5000]) for (const name of ['Rex', 'Cleo', 'Tom']) if (phrase !== 5000) expect(ours.conceptForPhrase(phrase, name, names)).toBe(theirs.conceptForPhrase(phrase, name, names));
  });
  test('are read from a file as the faithful version reads it', () => {
    const file = 'eWordConceptIndex_sit ; how to sit\n"sit", "sit down" ; "no"\n"" eWordConceptIndex_ball "ball"\n""\neWordConceptIndex_nonsense "x" ""\neWordConceptIndex_hide "hide" ""';
    expect(readWords(file)).toEqual([{ text: 'sit', meaning: Said.sit }, { text: 'sit down', meaning: Said.sit }, { text: 'ball', meaning: Said.ball }]);
    const port = new CustomDictionary();
    port.loadVocabulary([file]);
    expect([0, 1, 2].map((i) => port.phraseText(i))).toEqual(['sit', 'sit down', 'ball']);
  });
  test('without CH-08 only one alone counts, and exactly', () => {
    expect([PHRASE_NAME0, PHRASE_NOISE]).toEqual([NAMES, NO_WORD]);
    expect(StandInEngine).toBeDefined();
    const says = (text: string): number => ours.exactly(text, ['Rex', 'Sit', 'Big Cleo']);
    expect([says('ROLL   over '), says('sit'), says('big cleo'), says('rex')]).toEqual([ours.words.findIndex((w) => w.text === 'roll over'), ours.words.findIndex((w) => w.text === 'sit'), NAMES + 2, NAMES]);
    for (const no of ['sit!', 'sit rex', 'please sit', '', 'cleo']) expect(says(no), no).toBe(NO_WORD);
  });
});

describe.skipIf(!haveData)('CH-08: a sentence', () => {
  const vocabulary = new Vocabulary(texts), names = ['Pepper', 'Max', 'Cleo', 'Sir Barks-a-lot', 'Zoë', 'Cupcake'];
  /** As "to: words", one for each thing said. */
  const heard = (text: string, about = names): string[] => understand(text, vocabulary, about).map(({ what, to }) => `${typeof what === 'string' ? '' : to.map((t) => `${t}: `).join('')}${typeof what === 'string' ? what : vocabulary.words[what]!.text}`);

  test.each<[string, string[]]>([
    ['Pepper, come here, please!', ['Pepper: come']],
    ['PEPPER SIT DOWN.', ['Pepper: sit down']],
    ['Sit, Pepper.', ['Pepper: sit']],
    ['Good girl, Cleo! Now roll over.', ['Cleo: good', 'Cleo: roll over']],
    ['Pepper, sit. Max, speak.', ['Pepper: sit', 'Max: speak']],
    ['Pepper and Max, come here', ['Pepper: Max: come']],
    ['Where\u2019s the ball?', ['wheres the ball']],
    ['Hey Max, get the ball', ['Max: get the ball']],
    ['hello', ['hello']],
    ['Hi there, Cleo', ['Cleo: hi there']],
    ['Max', ['Max']],
    ['Max, what are you doing', ['Max']],
    ['Mommy says no', ['no']],
    ['no no no', ['no']],
    ['play dead', ['dead']],
    ['the weather is nice', []],
    ['', []],
    ['...', []],
  ])('%s', (text, want) => { expect(heard(text)).toEqual(want); });

  test.each<[string, string[]]>([
    ['fetch the ball', ['fetch the ball']],
    ['Pepper, bring me the ball!', ['Pepper: fetch the ball']],
    ['Get your stick, Max', ['Max: get your stick']],
    ['Fetch Max the frisbee', ['Max: fetch the disk']],
    ['Cleo, fetch!', ['Cleo: fetch']],
    ['bring it to me', ['fetch']],
    ['sit and fetch', ['sit', 'fetch']],
    ['fetch the ball and the stick', ['fetch the ball', 'fetch the stick']],
    ['fetch the doll', ['fetch the doll']],
    ['get up and speak', []],
    ['where is the ball?', []],
    ['get the ball. Where is the stick?', ['get the ball']],
    ['ball', []],
    ['get out of there', []],
    ['do not fetch the ball', []],
  ])('CH-18: %s', (text, want) => {
    const asked = (canFetch: boolean): string[] => understand(text, vocabulary, names, canFetch).filter((o) => o.fetch).map(({ what, to }) => `${to.map((t) => `${t}: `).join('')}${vocabulary.asking(what as number)}`);
    expect(asked(true).concat(text.startsWith('sit') ? ['sit'] : []).sort()).toEqual([...want].sort());
    expect(asked(false)).toEqual([]);
  });

  test('a name can be spelt otherwise', () => {
    for (const [text, name] of [['peper sit', 'Pepper'], ['Paper, sit', 'Pepper'], ['Macs sit', 'Max'], ['clio sit', 'Cleo'], ['Kleo sit', 'Cleo'], ['Zoe sit', 'Zo\u00eb'], ['cup cake sit', 'Cupcake'], ['Sir Barks a Lot sit', 'Sir Barks-a-lot'], ['barks sit', 'Sir Barks-a-lot']]) expect(heard(text!), text!).toEqual([`${name}: sit`]);
  });
  test('but what is said is not taken for a name', () => {
    for (const text of ['make him sit', 'my cat, sit', 'close it and sit', 'sir, sit', 'clear, sit']) expect(heard(text), text).toEqual(['sit']);
    // (words of the game come first, unless a pet is called so)
    expect(heard('down', ['Dawn'])).toEqual(['down']);
    expect(heard('sweetie come here', ['Sweetie'])).toEqual(['Sweetie: come']);
  });
  test('its words are compared without accents and signs', () => {
    expect(plain("  Wher\u00e9's   the-BALL?! ")).toBe('wheres the ball');
    expect([['cleo', 'clio'], ['pepper', 'peper'], ['abcd', 'abdc'], ['', 'ab']].map(([a, b]) => lettersApart(a!, b!))).toEqual([1, 1, 1, 2]);
  });
});

describe.skipIf(!haveData)('what the pets hear', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  /** Two pets are about, not busy; told: for each frame with a word, what it is and to whom it was said. */
  async function twoPets(fixes = APP_FIXES): Promise<TestSession & { voice: any; told: string[]; pets: any[]; free(): void; goals: string[] }> {
    const t = await startSession({ fixes }), { ob } = t, told: string[] = [], goals: string[] = [];
    const pets = await adoptTwo(t, ['Calico', 'Siamese'], ['Mimi', 'Tom']), { voice } = ob, tell = voice.tell.bind(voice);
    voice.tell = () => {
      tell();
      if (voice.phrase === NO_WORD) told.push('noise');
      else if (voice.phrase >= NAMES) told.push(voice.adopted()[voice.phrase - NAMES]);
      else if (voice.phrase >= 0) told.push(`${voice.dict.words[voice.phrase % TO_FETCH].text}${voice.focus ? ` (${voice.focus.entry?.name ?? voice.adopted()[pets.indexOf(voice.focus)]})` : ''}`);
    };
    for (const b of pets) {
      const add = b.gm.addGoal.bind(b.gm);
      b.gm.addGoal = (g: any) => { if (g.goal === Goal.ReactToSound || g.goal === Goal.ReactToYesNo) goals.push(`${pets.indexOf(b)} answers`); return add(g); };
    }
    // (whatever they were at: a pet that sleeps, or is new and shy, hears nothing)
    const free = (): void => { for (const b of pets) b.gm.deleteAllGoalsBeyondIndex(-1, false); };
    return { ...t, voice, told, pets, free, goals };
  }

  test('one thing after the other, each to whom it is for', async () => {
    const t = await twoPets(), { voice, told } = t;
    t.free();
    t.frames(2);
    expect(voice.heard('Tom, sit. Mimi, come here!')).toEqual([{ words: 'sit', to: ['Tom'] }, { words: 'come', to: ['Mimi'] }]);
    t.until(() => !voice.isWaiting, 1000);
    expect(told).toEqual(['sit (Tom)', 'come (Mimi)']);
    // whoever was meant last is meant still, and after a while nobody is
    voice.heard('good');
    t.until(() => !voice.isWaiting, 1000);
    expect(told.at(-1)).toBe('good (Mimi)');
    t.frames(200);
    expect(voice.focus).toBeNull();
    expect(new Set(t.goals.map((g) => g[0])).size).toBe(2);
  }, 60_000);

  test('what is said later takes the place of what still waits, and blame does not wait', async () => {
    const t = await twoPets(), { voice, told } = t;
    t.free();
    voice.heard('Tom, sit, speak, roll over, jump');
    t.frames(1);
    voice.heard('Tom, no!');
    t.frames(1);
    expect(told).toEqual(['sit (Tom)', 'no (Tom)']);
    expect(voice.isWaiting).toBe(false);
  }, 60_000);

  test('nothing that the game knows is a sound; a name of nobody here is only a name', async () => {
    const t = await twoPets(), { voice, told, ob } = t;
    voice.heard('lovely weather today');
    t.frames(1);
    ob.adopted.push({ ...ob.adopted[0], name: 'Rover', id: -5, brain: null });
    voice.heard('Rover, sit');
    t.frames(1);
    voice.heard('   ');
    t.frames(1);
    ob.adopted.pop();
    expect(told).toEqual(['noise', 'Rover']);
  }, 60_000);

  test('CH-18: it is told to fetch, by a sentence or a tap, and brings what it was told to', async () => {
    const t = await twoPets(), { voice, ob, pets } = t, [mimi] = pets, brought: string[] = [];
    t.s.move(520, 480);
    const range = mimi.mapTraitToRange.bind(mimi);
    mimi.mapTraitToRange = (trait: number, from: number, to: number) => (trait === Trait.intelligence ? 100 : range(trait, from, to));
    for (const say of ['Mimi, bring me the ball!', 'fetch the brush']) {
      for (let k = 0; k < 6 && !brought.includes(say); k++) {
        await pause();
        t.free();
        voice.heard(say);
        for (let i = 0, on = false; i < 1500; i++) {
          t.frames(1);
          const g = mimi.gm.activeGoalToken(), thing = g.sp1;
          if (g.goal !== Goal.VoiceBringSprite) { if (on) break; continue; }
          on = true;
          expect(g.sp2).toBe(mimi.cursorSprite);
          expect(thing.vars.adj[Attr.kind]).toBe(say.includes('ball') ? Kind.ball : Kind.brush);
          if (g.pt.plan === Plan.BringSpriteToSprite) { brought.push(say); break; }
        }
      }
    }
    expect(brought).toHaveLength(2);
    expect(ob.fixes['CH-18']).toBe(true);
  }, 120_000);
  test('the third word is answered as long as the first', async () => {
    const frames = async (): Promise<number[]> => {
      const t = await twoPets(), [, tom] = t.pets;
      return ['Tom, sit', 'Tom, speak', 'Tom, sit'].map((say) => {
        let n = 0;
        t.free();
        t.voice.heard(say);
        for (let i = 0; i < 350; i++) { t.frames(1); if (tom.gm.activeGoalToken().goal === Goal.ReactToSound) n++; }
        return n;
      });
    };
    expect(Math.min(...await frames())).toBeGreaterThan(20);
  }, 120_000);

  test('a pet that has another name now hears that one', async () => {
    const t = await twoPets();
    t.ob.adopted[0].name = 'Bella';
    expect(t.voice.adopted()).toEqual(['Bella', 'Tom']);
    expect(t.voice.heard('Bella, sit')).toEqual([{ words: 'sit', to: ['Bella'] }]);
  }, 60_000);

  test('without CH-08: one word at a time, at once, as in the original', async () => {
    const t = await twoPets(PORT_RULES), { voice, told } = t;
    expect(voice.heard('Tom')).toEqual([{ words: 'Tom', to: [] }]);
    t.frames(1);
    voice.heard('sit');
    voice.heard('Tom, sit');
    t.frames(3);
    expect(told).toEqual(['Tom', 'noise']);
  }, 60_000);

  test('something loud makes them listen, once in a while', async () => {
    const t = await twoPets(), heard: number[] = [], { pushEvent } = t.pets[0];
    t.pets[0].pushEvent = function (event: number, ...more: unknown[]) { if (event === Event.voice) heard.push(t.ob.tick); return pushEvent.call(this, event, ...more); };
    t.voice.level = 2;
    t.frames(40);
    expect(heard).toEqual([]);
    t.voice.level = 5;
    t.frames(60);
    t.voice.level = 0;
    t.frames(60);
    expect(heard).toHaveLength(3);
    expect(heard[1]! - heard[0]!).toBe(29);
  }, 60_000);
});
