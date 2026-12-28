// Scenes that players made: brought in, visited and removed in the game's own session (src/sim/session/own-scenes.ts).
import { afterEach, describe, expect, test, vi } from 'vitest';
import { APP_FIXES } from '@/core/fixes';
import { ATTIC, bmp, box, madeUpScenes, MEADOW, ROOM, wav, writeScene } from '@play/made-up-scenes';
import { FileMap } from '@/platform/storage';
import { emptyScene } from '@/sim/files/scene-draft';
import { readScene } from '@/sim/files/scene-file';
import { writeScene as writePlan } from '@/sim/files/scene-writer';
import { stateOf } from '@/sim/toys/state';
import { haveData } from '../helpers/port';
import { startSession, type TestSession } from '../helpers/session';

afterEach(() => { vi.unstubAllGlobals(); });

const FIELD = 'Made Up_Meadow', OWN_ROOM = 'Made Up Room', HOME = 'Family Room';
const ADD = 13000, REMOVE = 13001, GO = 12000;
const [meadow, room] = [...madeUpScenes().values()] as [Uint8Array, Uint8Array];
const newFiles = (scenes?: Iterable<[string, Uint8Array]>) => ({ pets: new FileMap(), photos: new FileMap(), pictures: new FileMap(), unreadable: new FileMap(), older: new FileMap(), scenes: new FileMap(scenes) });

interface Said { kind: string; text?: string }
/** Answers what is asked until nothing is any more. */
async function through({ ob, s }: TestSession, chosen: Record<string, Uint8Array> | null, yes: boolean): Promise<Said[]> {
  const said: Said[] = [];
  for (let i = 0; ob.ui; i++) {
    if (i > 50) throw new Error('it never ends');
    const { ui } = ob;
    said.push({ kind: ui.kind, ...(ui.text ? { text: ui.text } : {}) });
    if (ui.kind === 'files') s.answer(chosen && Object.entries(chosen).map(([name, bytes]) => ({ name, bytes })));
    else if (ui.kind === 'wait') s.answer(await ui.until);
    else s.answer(ui.yesno ? { id: yes ? 6 : 7 } : true);
  }
  return said;
}
const add = async (t: TestSession, chosen: Record<string, Uint8Array> | null, go = false): Promise<string[]> => { expect(t.s.command(ADD)).toBe(true); return (await through(t, chosen, go)).filter((q) => q.kind === 'message').map((q) => q.text!); };
const goTo = (t: TestSession, name: string): void => { t.ob.goToAreaByName(name); t.until(() => t.s.area === name && !t.s.travelling); };
const own = (t: TestSession): any => t.s.goToMenu().find((i: any) => i.text === 'Custom Scenes');
const texts = (items: any[]): string[] => items.map((i) => (i.sub ? `${i.text} >` : i.disabled ? `(${i.text})` : i.text || '-'));
const runOf = (t: TestSession, name: string): any => t.ob.find(name)?.run;
const putToy = async (t: TestSession, toy: string, at: [number, number]): Promise<any> => { await t.ob.run.loadToy(t.ob.io, toy); return t.ob.run.makeToy(toy, at); };

describe.skipIf(!haveData)('playscenes of the player\'s own', () => {
  test('the menu has its item also when there are none', async () => {
    const t = await startSession();
    expect(texts(own(t).sub)).toEqual(['(There are no Custom Scenes)', '-', 'Add a Playscene...']);
    expect(await add(t, null)).toEqual([]);
    expect(t.ob.shl.dialogsOpen).toBe(0);
  });

  test('those that were made with Petz 4.2 come in too, and are heard', async () => {
    const t = await startSession();
    expect(await add(t, { 'Attic.env': writeScene({ ...ATTIC, rates: [0, 0, 0, 0] }), 'Other.env': writeScene(ATTIC).fill(9, 0, 1) })).toEqual([expect.stringContaining('another version'), expect.stringContaining('"Attic" is in the Go To menu now')]);
    goTo(t, 'Attic');
    t.frames(300);
    const { plan } = runOf(t, 'Attic').user, heard = t.sounds.filter(([, , what]) => what === 'user_sound').map(([, , , [name]]) => name);
    expect(heard.length).toBeGreaterThan(3);
    expect(heard.every((name) => plan.sounds.has(name))).toBe(true);
  });

  test('one is brought in, visited, and there again the next time', async () => {
    const files = newFiles(), t = await startSession({ files });
    const said = await add(t, { [`${FIELD}.env`]: meadow }, true);
    expect(said).toEqual([expect.stringContaining(`"${FIELD}" is in the Go To menu now`)]);
    t.until(() => t.s.area === FIELD && !t.s.travelling);
    expect([...files.scenes.keys()]).toEqual([`${FIELD}.env`]);
    expect(texts(own(t).sub)).toEqual([`(${FIELD})`, '-', 'Add a Playscene...', 'Remove a Playscene >']);
    t.frames(200);
    expect(t.sounds.some(([, , what, [name]]) => what === 'user_sound' && name === 'ping.wav')).toBe(true);
    const again = await startSession({ files });
    expect(texts(own(again).sub)[0]).toBe(FIELD);
    expect(again.s.command(GO)).toBe(true);
    again.until(() => again.s.area === FIELD && !again.s.travelling);
  });

  test('several at once; names that are taken, that are none, and files that are there already', async () => {
    const files = newFiles(), t = await startSession({ files });
    const other = (n: number): Uint8Array => writeScene({ ...ROOM, number: n });
    const said = await add(t, { 'kitchen.ENV': other(1), 'C:\\x\\a<b>:*.env': other(2), '\u0001.env': other(3), 'Beach & Sand.env': other(4), 'again.env': other(4), [`${'x'.repeat(200)}.env`]: other(5), 'FarTrn.env': other(6) });
    expect(said).toEqual(['"again.env" is here already.', '6 playscenes are in the Go To menu now, under Custom Scenes.']);
    expect([...files.scenes.keys()].sort()).toEqual(['Beach & Sand.env', 'FarTrn.env', 'Playscene.env', 'ab.env', 'kitchen (2).env', `${'x'.repeat(60)}.env`].sort());
    expect(texts(own(t).sub)).toContain('Beach & Sand');
    goTo(t, 'FarTrn');
    t.frames(100);
    expect(t.s.area).toBe('FarTrn');
  });

  test('a file that is none, a program or damaged says so, and nothing changes', async () => {
    const files = newFiles(), t = await startSession({ files }), n = t.ob.areas.length;
    const said = await add(t, { 'Beach.env': Uint8Array.of(0x4d, 0x5a, 1, 2), 'x.env': new Uint8Array(3000), 'empty.env': new Uint8Array(), 'half.env': meadow.slice(0, 9000),
    });
    expect(said).toEqual([expect.stringContaining('"Beach.env" is one of the game\'s own scenes'), ...['x', 'empty'].map((f) => expect.stringContaining(`"${f}.env" is not a scene`)), expect.stringContaining('"half.env" is damaged')]);
    expect([files.scenes.size, t.ob.areas.length, t.ob.shl.dialogsOpen]).toEqual([0, n, 0]);
    t.frames(50);
  });

  test('About Area: what the game says of its places, and players of theirs', async () => {
    const files = newFiles([['mine.env', writeScene({ ...ROOM, maker: 'Ann %s', about: 'My garden.\r\nCome in!' })], [`${OWN_ROOM}.env`, room]]), t = await startSession({ files });
    const about = async (place: string): Promise<string> => { goTo(t, place); expect(t.s.command(20025)).toBe(true); return (await through(t, null, true)).at(-1)!.text!; };
    expect(await about('mine')).toMatch(/^Playscene Created by Ann %s\s+My garden\.\nCome in!$/);
    expect(await about(OWN_ROOM)).toBe('Nobody has written anything about it.');
    expect(await about('Beach')).toContain('The beach is so relaxing');
    expect(await about('Playpen')).toContain('This is the playpen area.');
    expect(t.ob.shl.dialogsOpen).toBe(0);
  });

  test('a small picture of an unknown kind is left out, the rest of the scene is there', async () => {
    const [one] = MEADOW.switches!, files = newFiles([['odd.env', writeScene({ ...MEADOW, switches: [{ ...one!, picture: { ...one!.picture!, frames: [new Uint8Array(70)] } }] })]]), t = await startSession({ files });
    goTo(t, 'odd');
    t.s.move(150, 150); t.frames(3); t.s.press(150, 150, 'left', false); t.frames(3); t.s.release(150, 150, 'left');
    t.frames(100);
    expect(t.s.area).toBe('odd');
  });

  test('a stored file that has gone bad does not stop the start, and can be removed', async () => {
    const files = newFiles([[`${FIELD}.env`, meadow.slice(0, 5000)], [`${OWN_ROOM}.env`, room]]), t = await startSession({ files });
    expect(texts(own(t).sub)).toEqual([OWN_ROOM, '-', 'Add a Playscene...', 'Remove a Playscene >']);
    expect(texts(own(t).sub.at(-1).sub)).toEqual([OWN_ROOM, FIELD]);
    expect(t.s.command(REMOVE + 1)).toBe(true);
    await through(t, null, true);
    expect([...files.scenes.keys()]).toEqual([`${OWN_ROOM}.env`]);
  });

  test('files dropped on the page: only when nothing else is asked', async () => {
    const files = newFiles(), t = await startSession({ files });
    expect(t.s.addScenes([{ name: 'a.env', bytes: room }])).toBe(true);
    expect(t.s.addScenes([{ name: 'b.env', bytes: meadow }])).toBe(false);
    await through(t, null, false);
    expect([...files.scenes.keys()]).toEqual(['a.env']);
  });

  test('one that is brought in from the Desktop is as large as any other', async () => {
    const t = await startSession({ files: newFiles() });
    await add(t, { 'before.env': room });
    t.s.setDesk([1440, 1064], [1440, 1024]);
    t.s.command(11019);
    t.until(() => t.s.whole === 'desktop');
    await add(t, { 'after.env': writeScene({ ...ROOM, number: 9999 }) });
    const [one, other] = ['before', 'after'].map((name) => { goTo(t, name); return runOf(t, name); });
    expect(other.playpen).toEqual([0, 0, 1024, 768]);
    expect(other.bg).toEqual(one.bg);
  });

  test('a picture in true colours, and one that the browser reads, are behind the scene', async () => {
    const red = { w: 2, h: 2, rgba: Uint8Array.from({ length: 16 }, (_, i) => [200, 60, 40, 255][i % 4]!) }, asked: Uint8Array[] = [], t = await startSession({ files: newFiles(), decodePicture: async (f) => { asked.push(f); return red; } });
    const jpeg = Uint8Array.of(0xff, 0xd8, 0xff, 1);
    await add(t, { 'true.env': writeScene({ ...ROOM, picture: bmp(20, 20, () => 3, 24) }), 'jpeg.env': writeScene({ ...ROOM, picture: jpeg, layout: 1 }) });
    expect(asked).toEqual([jpeg]);
    const middle = ['true', 'jpeg'].map((name) => { goTo(t, name); return runOf(t, name).bg[1024 * 384 + 512]; });
    expect(middle[0]).toBe(middle[1]);
    expect(middle[0]).not.toBe(0);
  });

  test('one that was made here is saved, visited, and saved again with what lies there; its number tells it from others', async () => {
    const files = newFiles(), t = await startSession({ files }), draft = emptyScene(77, 'Ann');
    const save = async (name: string, bytes: Uint8Array, yes = true): Promise<string[]> => { expect(t.s.saveScene(name, bytes)).toBe(true); return (await through(t, null, yes)).filter((q) => q.kind === 'message').map((q) => q.text!); };
    expect(await save('My: Garden ', writePlan(draft))).toEqual([expect.stringContaining('Your playscene "My Garden" has been saved')]);
    t.until(() => t.s.area === 'My Garden' && !t.s.travelling);
    const names = (): string[] => runOf(t, 'My Garden').area.flatMap((q: any) => q.toy ?? []);
    const ball = await putToy(t, 'Tennis Ball', [560, 620]);
    t.frames(60);
    expect(names()).toHaveLength(1);
    const at = [...ball.rect];
    t.s.checkpoint();
    const first = runOf(t, 'My Garden'), n = t.ob.areas.length;
    // (while the player is in it)
    const higher = { ...draft, title: 'x', horizon: { points: [[0, 300], [1024, 300]] as const, after: 0 } };
    await save('my garden', writePlan(higher as never));
    t.until(() => t.s.area === 'My Garden' && !t.s.travelling);
    t.frames(30);
    expect([runOf(t, 'My Garden') !== first, t.ob.areas.length, [...files.scenes.keys()], names().length, ball.rect]).toEqual([true, n, ['My Garden.env'], 1, at]);
    expect(t.s.ownScenes).toMatchObject([{ name: 'My Garden', isHere: true }]);
    // another scene of that name: only when he wants it
    const other = writePlan(emptyScene(78));
    expect(await save('My Garden', other, false)).toEqual([expect.stringContaining('already taken')]);
    expect(readScene(files.scenes.get('My Garden.env')!).number).toBe(77);
    expect(await save('Beach', other)).toEqual([expect.stringContaining('is a place of the game')]);
    expect(await save(' ?', other)).toEqual([expect.stringContaining('You must give your playscene a name')]);
    expect([files.scenes.size, t.ob.shl.dialogsOpen]).toEqual([1, 0]);
  });

  test('a scene can take the place of a file that has gone bad', async () => {
    const files = newFiles([[`${FIELD}.env`, meadow.slice(0, 5000)]]), t = await startSession({ files });
    expect(t.s.saveScene(FIELD, meadow)).toBe(true);
    expect((await through(t, null, true)).filter((q) => q.kind === 'message')).toHaveLength(2);
    expect([t.ob.find(FIELD) !== null, files.scenes.get(`${FIELD}.env`)!.length]).toEqual([true, meadow.length]);
  });

  test('removing it: a question first; whoever and whatever is there comes away', async () => {
    const files = newFiles([[`${FIELD}.env`, meadow]]), t = await startSession({ files }), { ob, s } = t;
    goTo(t, FIELD);
    const ball = await putToy(t, 'Tennis_Ball'.replace('_', ' '), [560, 620]), basket = await putToy(t, 'Wicker Basket', [700, 640]);
    t.frames(30);
    s.command(REMOVE);
    await through(t, null, false);
    expect([s.area, files.scenes.size]).toEqual([FIELD, 1]);
    s.command(REMOVE);
    const said = await through(t, null, true);
    expect(said[0]!.text).toContain(`remove the playscene "${FIELD}"`);
    t.until(() => !s.travelling);
    expect([s.area, files.scenes.size]).toEqual([HOME, 0]);
    expect(texts(own(t).sub)[0]).toBe('(There are no Custom Scenes)');
    const home = runOf(t, HOME);
    for (const toy of [ball, basket]) expect([home.toys.includes(toy), home.area.includes(toy)]).toEqual([true, true]);
    expect(ob.sidRuns.some((r: any) => r.name === FIELD)).toBe(false);
    t.frames(300);
    for (const toy of [ball, basket]) expect(stateOf(toy).ground[3]).toBeGreaterThan(300);
    expect([...ob.reg.values.keys()].filter((k: string) => k.includes(FIELD))).toEqual([]);
    // they are there the next time as well
    s.quit();
  });

  test('removing it from elsewhere; the way back does not lead there', async () => {
    const files = newFiles([[`${FIELD}.env`, meadow], [`${OWN_ROOM}.env`, room]]), t = await startSession({ files });
    goTo(t, FIELD);
    const ball = await putToy(t, 'Tennis Ball', [560, 620]);
    t.frames(20);
    goTo(t, OWN_ROOM);
    t.s.command(REMOVE);                                        // "Made Up Room" comes first: a blank is before a line
    await through(t, null, false);
    t.s.command(REMOVE + 1);
    await through(t, null, true);
    expect(t.s.area).toBe(OWN_ROOM);
    expect(runOf(t, HOME).toys.includes(ball)).toBe(true);
    goTo(t, HOME);
    t.frames(100);
    expect(runOf(t, HOME).area.includes(ball)).toBe(true);
  });

  /** A cat that is the player's, out in this place. */
  async function withCat(t: TestSession, place: string): Promise<any> {
    const { ob, s } = t;
    goTo(t, 'Adoption Center');
    t.until(() => !!ob.run.adpt);
    ob.run.adpt.pick = 0;
    const b = ob.run.adpt.loadPetz(3000 + ob.downloads.petz.findIndex((d: any) => d.display === 'Calico'), true, true);
    t.until(() => !b.behindDoor);
    ob.pushRequest(4);
    s.frame();
    s.answer(['Mimi', 'Player']); s.answer(true);
    t.until(() => s.area !== 'Adoption Center');
    const cat = ob.adopted.find((e: any) => e.name === 'Mimi').brain;
    goTo(t, place);
    t.until(() => cat.pet.run === ob.run && ob.run.area.includes(cat.pet.s) && !cat.behindDoor);
    return cat;
  }

  test.each([[FIELD, HOME], ['Kitchen', 'Kitchen'], ['Adoption Center', HOME]])('a pet goes on living when the scene it was in, in a basket, is removed; the player is in the %s', async (from, then) => {
    const files = newFiles([[`${FIELD}.env`, meadow]]), t = await startSession({ files }), { ob, s } = t, cat = await withCat(t, FIELD);
    t.frames(50);
    const basket = await putToy(t, 'Wicker Basket', [560, 640]);
    t.frames(10);
    cat.leaveHost();
    ob.run.beh[basket.id].moveAlpoInside(ob.run, basket, cat.pet.s, null);
    if (from !== FIELD) goTo(t, from);
    s.command(REMOVE);
    await through(t, null, true);
    t.until(() => !s.travelling);
    // (never compare scenes themselves: a difference would be printed whole)
    const where = (): string => cat.pet.run.name.replace(/_/g, ' ');
    expect([s.area, where()]).toEqual([then, then]);
    t.frames(600);
    expect([where(), ob.allPets().includes(cat), ob.run.area.includes(cat.pet.s) || !!cat.pet.s.vars.host_toy, runOf(t, HOME).toys.includes(basket)]).toEqual([then, true, true, true]);
    expect(s.quit()).toBe(true);
  });

  test('what is left there is kept from one time to the next; when its file has gone bad the toys are not lost', async () => {
    const values = new Map<string, string>(), registry = { get length() { return values.size; }, key: (i: number) => [...values.keys()][i] ?? null, getItem: (k: string) => values.get(k) ?? null, setItem: (k: string, v: string) => { values.set(k, v); }, removeItem: (k: string) => { values.delete(k); } } as never;
    const files = newFiles([[`${FIELD}.env`, meadow]]), first = await startSession({ files, registry });
    await withCat(first, FIELD);
    await putToy(first, 'Tennis Ball', [560, 620]);
    first.frames(100);
    expect(first.s.quit()).toBe(true);
    const second = await startSession({ files, registry });
    expect(second.s.area).toBe(FIELD);
    second.frames(100);
    const balls = (t: TestSession, name: string): number => runOf(t, name).toys.filter((q: any) => q.toy === 'Tennis Ball').length;
    expect(balls(second, FIELD)).toBe(1);
    expect(second.s.quit()).toBe(true);

    files.scenes.set(`${FIELD}.env`, meadow.slice(0, 4000));
    const third = await startSession({ files, registry }), before = balls(third, HOME);
    expect(third.s.area).toBe(HOME);
    third.frames(50);
    third.s.command(REMOVE);
    await through(third, null, true);
    expect(balls(third, HOME)).toBe(before + 1);
    third.frames(200);
    expect(third.s.quit()).toBe(true);
    const fourth = await startSession({ files, registry });
    expect(balls(fourth, HOME)).toBe(before + 1);
    expect([...values.keys()].filter((k) => k.includes(`Host ${FIELD}`))).toEqual([]);
  });

  test.each([true, false])('OB-294 (%s): a mouse that is at home when the player leaves', async (on) => {
    const t = await startSession({ files: newFiles([[`${FIELD}.env`, meadow]]), fixes: { ...APP_FIXES, 'OB-294': on } }), { ob } = t;
    goTo(t, FIELD);
    const { enterHole } = await import('@/sim/mice/holes'), n = ob.mice.length;
    expect(n).toBeGreaterThan(0);
    const [mouse] = ob.mice, holes = runOf(t, FIELD).user.lairs(runOf(t, FIELD));
    expect(holes).toHaveLength(3);
    enterHole(ob, mouse, holes[2]);
    goTo(t, HOME);
    expect(ob.mice.includes(mouse)).toBe(on);
    expect(ob.mice).toHaveLength(on ? n : n - 1);
    t.frames(500);
  });

  test.each([true, false])('OB-292, OB-293 (%s): a click beside an open line, and the floor beside its horizon', async (on) => {
    const field = writeScene({ ...MEADOW, timed: [], switches: [{ ...MEADOW.switches![2]!, kind: 0 }] }), files = newFiles([[`${FIELD}.env`, field], [`${OWN_ROOM}.env`, room]]), t = await startSession({ files, fixes: { ...APP_FIXES, 'OB-292': on, 'OB-293': on } });
    goTo(t, OWN_ROOM);
    expect(runOf(t, OWN_ROOM).surface.horizonAt(4)).toBe(on ? 500 : 0);
    goTo(t, FIELD);
    const state = (): unknown => t.ob.reg.get(`Playscene State_${FIELD}_7_0`, 0), press = (x: number): void => { t.s.move(x, 150); t.frames(3); t.s.press(x, 150, 'left', false); t.frames(3); t.s.release(x, 150, 'left'); t.frames(3); };
    press(250);
    expect(state()).toBe(on ? 0 : 1);
    press(350);
    expect(state()).toBe(on ? 1 : 0);
  });
});
