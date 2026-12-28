// The player's setting for pets nobody looks after (easy and off), in the game's own Session.
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import type { Neglect } from '@/core/neglect';
import { FileMap } from '@/platform/storage';
import { Need } from '@/sim/mind/words';
import { haveData } from '../helpers/port';
import { startSession, type TestSession } from '../helpers/session';

const DAY = 86_400, RAN_AWAY = 180;
const START = Date.UTC(2001, 4, 10, 12) / 1000;

describe.skipIf(!haveData)('pets nobody looks after', () => {
  let pets: [string, Uint8Array][] = [];
  beforeAll(async () => {
    const h = await (await import('../helpers/port-household')).PortHousehold.start(), two = await h.adopt(['Catz/Calico', 'Catz/Alley_Cat'], ['Mimi', 'Tom']);
    pets = two.map((b, i) => [`${['Mimi', 'Tom'][i]}.pet`, h.file(b)]);
  }, 180_000);
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

  /** The game on that day. */
  const play = async (day: number, neglect?: Neglect, files?: TestSession['files']): Promise<TestSession> => {
    vi.unstubAllGlobals();
    vi.setSystemTime((START + day * DAY) * 1000);
    const folder = (): FileMap => new FileMap();
    if (!files) {
      files = { pets: folder(), photos: folder(), pictures: folder(), unreadable: folder(), older: folder() };
      for (const [name, bytes] of pets) files.pets.set(name, bytes.slice());
    }
    return startSession({ files, ...(neglect ? { neglect } : {}) });
  };
  const entry = ({ ob }: TestSession, name = 'Mimi'): any => ob.adopted.find((e: any) => e.name === name);
  const neglectOf = (e: any): number => e.brain && !e.brain.freed ? e.brain.bio[Need.neglect].val : e.petzinfo.pod.biorhythms[Need.neglect];
  const give = (e: any, neglect: number): void => { Object.assign(e.petzinfo.pod, { neglect_limit: 40, runaway_limit: 90 }); e.petzinfo.pod.biorhythms[Need.neglect] = neglect; };
  /** Last played with and fed on that day, and since then the game was on once more without that: today. */
  const leaveAlone = (t: TestSession, since: number, neglect = 0): void => {
    for (const e of t.ob.adopted) { Object.assign(e.petzinfo.pod, { time_30: START + since * DAY, time_38: START + since * DAY }); give(e, neglect); }
    t.s.checkpoint();
  };
  const calls = async (t: TestSession, e: any): Promise<unknown> => {
    t.s.command(e.id);
    for (let i = 0; i < 5; i++) t.s.frame();
    return t.ob.ui?.id ?? null;
  };

  // Of a pet from a file only the days without food count: up to where the others do is not in the file, in the original neither.
  test('are neglected more by 10, 2 or 0 at a start after days away', async () => {
    const first = await play(0);
    leaveAlone(first, -2, 10);
    const saved = [...first.files.pets].map(([name, bytes]) => [name, bytes.slice()] as const);
    for (const [mode, expected] of [[undefined, 20], ['normal', 20], ['easy', 12], ['off', 0]] as const) {
      for (const [name, bytes] of saved) first.files.pets.set(name, bytes.slice());
      const t = await play(3, mode, first.files), { pod } = entry(t).petzinfo;
      expect(t.s.neglect).toBe(mode ?? 'normal');
      expect(neglectOf(entry(t)), mode).toBe(expected);
      // the day is noted, and the pet's own steps are as they were: back to normal is possible
      expect([pod.time_38, pod.f0c, pod.f10], mode).toEqual([START, 10, 10]);
    }
  }, 180_000);

  // Those of the second game have it, until they are saved.
  test('are neglected more by 20, 4 or 0 where the days nobody played with them count too', async () => {
    const { loadAdoptedPets } = await import('@/sim/files/household-files');
    for (const [neglect, expected] of [['normal', 30], ['easy', 14], ['off', 0]] as const) {
      const pod = { time_30: START - 2 * DAY, time_34: START, time_38: START - 2 * DAY, time_3c: START, f0c: 10, f10: 10, f20: 101, f24: 101, biorhythms: [0, 0, 0, 0, 0, 0, 0, 10, 100] };
      loadAdoptedPets({ neglect, store: new Map(), adopted: [{ id: 3000, petzinfo: { pod, dependent: 0, dependent_pet: null }, brain: null }], shl: { newDay: 0 }, allPets: () => [], timeNow: () => START + 3 * DAY } as never);
      expect([pod.biorhythms[Need.neglect], pod.time_30, pod.time_38], neglect).toEqual([expected, START, START]);
    }
  });

  test('run away when they are called, but not once neglect is turned off', async () => {
    const t = await play(0);
    give(entry(t), 95);
    give(entry(t, 'Tom'), 95);
    expect(await calls(t, entry(t))).toBe(RAN_AWAY);
    t.s.answer(true);
    t.frames(5);
    expect(t.s.petNames).toEqual(['Tom']);
    t.s.setNeglect('off');
    const tom = entry(t, 'Tom');
    expect(await calls(t, tom)).toBeNull();
    expect(t.s.petNames).toEqual(['Tom']);
    expect(tom.brain?.freed).toBe(false);
    expect(neglectOf(tom)).toBe(0);
  }, 180_000);

  test('forget it when they are out, and are not neglected by a scolding any more', async () => {
    const t = await play(0), e = entry(t);
    give(e, 60);
    await calls(t, e);
    const b = e.brain;
    b.petzinfo.lastStrike = 0;
    const scold = (): void => { b.handleDisciplined(b.cursorSprite, b.cursorSprite, false); };
    scold();
    expect(neglectOf(e)).toBe(61);
    t.s.setNeglect('off');
    expect(neglectOf(e)).toBe(0);
    for (let i = 0; i < 20; i++) scold();
    expect(neglectOf(e)).toBe(0);
    t.s.checkpoint();
    expect(e.petzinfo.pod.biorhythms[Need.neglect]).toBe(0);
    t.s.setNeglect('easy');
    scold();
    expect(neglectOf(e)).toBe(1);
  }, 180_000);

  test('do not hold the days against the player on which it was off', async () => {
    const first = await play(0, 'off');
    leaveAlone(first, -5);
    first.s.setNeglect('normal');
    first.s.checkpoint();
    const t = await play(3, 'normal', first.files);
    expect(t.s.petNames.map((name) => neglectOf(entry(t, name)))).toEqual([0, 0]);
  }, 180_000);
});
