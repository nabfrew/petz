// CH-16: a naughty pet carries the toys behind the carrying case. The original has it and never does it (../docs/curiosities.md).
import { afterEach, describe, expect, test, vi } from 'vitest';
import { APP_FIXES, PORT_RULES } from '@/core/fixes';
import { GoalToken } from '@/sim/mind/goal-tokens';
import { Goal, Plan, Priority } from '@/sim/mind/words';
import { adopt, goTo, middle, putToy, take } from '../helpers/adopt';
import { haveData } from '../helpers/port';
import { startSession, type TestSession } from '../helpers/session';
import { moveAlpoInside } from '@/sim/keeping/shelf';
import { overlap } from '@/sim/toys/geometry';

// (the pause lets the test runner hear of what is done: these sessions keep the thread busy for long)
afterEach(async () => { vi.unstubAllGlobals(); await new Promise((done) => { setTimeout(done, 20); }); });

const NAMES = ['Tennis Ball', 'Yarn Ball', 'Stick', 'Chewy Sneaker'];
const lay = async (g: TestSession, names = NAMES): Promise<any[]> => {
  const toys: any[] = [];
  for (const [i, name] of names.entries()) toys.push(await putToy(g, name, [360 + 130 * i, 560 + 40 * (i % 2)]));
  g.frames(40);
  return toys;
};
async function play(breed = 'Labrador', names = NAMES, more = {}): Promise<{ g: TestSession; b: any; toys: any[]; run: any }> {
  const g = await startSession({ fixes: APP_FIXES, ...more }), [b] = adopt(g, breed);
  return { g, b, toys: await lay(g, names), run: g.ob.run };
}
/** It takes it into its head. Nothing else does until it is over, unless `open`. */
function begin(g: TestSession, b: any, open = false): any {
  const { gm } = b, add = gm.addGoal;
  gm.deleteAllGoalsBeyondIndex(-1, true);
  gm.addGoal(new GoalToken(Goal.Naughty, Priority.must));
  g.frames(1);
  const { pt } = gm.activeGoalToken();
  b.detachSprites(-1, 666);
  b.resetStack(2, 5);
  pt.initialize();
  pt.plan = Plan.NaughtyHideAllToys;
  gm.updatePlan(pt);
  if (!open) { gm.addGoal = () => {}; pt.restore = () => { gm.addGoal = add; }; } else pt.restore = () => {};
  return pt;
}
const isHiding = (b: any): boolean => b.gm.activeGoalToken().goal === Goal.Naughty && b.gm.activeGoalToken().pt.plan === Plan.NaughtyHideAllToys;
const finish = (g: TestSession, b: any, pt: any): void => { g.until(() => !isHiding(b), 8000); pt.restore(); };
const toStep = (g: TestSession, pt: any, step: number, turn = 0): void => g.until(() => pt.step === step && pt.times === turn, 4000);
const isBehindCase = (run: any, t: any): boolean => t.zfix === 'case' && overlap(t.rect, run.case.s.rect) && run.area.indexOf(t) < run.area.indexOf(run.case.s);
/** Nothing is left of it: whoever is marked as behind the case is there. */
function isTidy(g: TestSession, b: any, toys: any[]): void {
  g.frames(2);
  const { run } = g.ob;
  // (pets that brush past the case are put before or behind it all the time, but not from afar)
  if (b.drawnWith?.id === 'case' && !isHiding(b)) { const [l, t, right, bottom] = run.case.s.rect; expect(overlap(b.pet.s.rect, [l - 60, t - 60, right + 60, bottom + 60])).toBe(true); }
  for (const t of toys) if (run.inArea(t) && t.zfix === 'case') expect(overlap(t.rect, run.case.s.rect)).toBe(true);
}
/** The toys lie about in the room again. */
function spread(toys: any[]): void {
  for (const [i, t] of toys.entries()) {
    const x = 360 + 130 * i, y = 560 + 40 * (i % 2), [l, top, right, bottom] = t.rect;
    t.zfix = t.zmode = null;
    Object.assign(t.vars, { zNeighbour: null, zMode: -1, speed: 0 });
    t.rect = [x, y, x + right - l, y + bottom - top];
  }
}
/** The player takes the case by its handle, puts it down elsewhere, and can take up each toy. */
function canGetAt(g: TestSession, toys: any[]): void {
  const { run } = g.ob, kase = run.case.s, [l, t, r] = kase.rect, x = (l + r) >> 1;
  run.move(x, t + 6); g.frames(3);
  run.press(x, t + 6, 'left'); g.frames(3);
  expect(run.vars.sUserGrab?.id).toBe('case');
  for (let i = 1; i <= 12; i++) { run.move(x + 45 * i, t + 6 - 12 * i); g.frames(2); }
  run.release(x + 540, t - 138, 'left'); g.frames(5);
  expect(kase.rect[0]).toBeGreaterThan(l + 300);
  const wanted = new Set(toys.filter((toy) => run.inArea(toy) && toy.vars.holder == null)), all = wanted.size;
  expect(all).toBeGreaterThan(0);
  // (where one lies on another the hand takes the upper one first)
  for (let i = 0; i < all; i++) {
    const [toy] = wanted;
    take(g, toy);
    let got = run.vars.sUserGrab;
    if (got?.id === 'toy:Wool Scratching Post:0') {                // (it stands behind the case, and can be put elsewhere too)
      run.move(900, 300); g.frames(5);
      run.release(900, 300, 'left'); g.frames(5);
      take(g, toy);
      got = run.vars.sUserGrab;
    }
    expect(`${toy.id} at ${toy.rect}: ${wanted.has(got) || `${got?.id} at ${got?.rect}, the case at ${kase.rect}`}`).toBe(`${toy.id} at ${toy.rect}: true`);
    expect(got.zfix ?? null).toBe(null);
    wanted.delete(got);
    run.release(...middle(got.rect), 'left'); g.frames(2);
    got.vars.delete = true; g.frames(2);
  }
}

describe.skipIf(!haveData)('CH-16: a naughty pet hides the toys', () => {
  test.each([['Labrador'], ['Calico']])('a %s hides them all; the case moved away, the player has them again', async (breed) => {
    const { g, b, toys, run } = await play(breed), pt = begin(g, b);
    toStep(g, pt, 33);
    expect([b.drawnWith?.id, pt.sp1.zfix]).toEqual(['case', 'case']);
    // each is hidden when the pet comes out again (later a mouse may push one out: it lives there)
    for (let turn = 0; turn < 4; turn++) {
      toStep(g, pt, 41, turn);
      expect([pt.sp1.id, isBehindCase(run, pt.sp1)]).toEqual([pt.sp1.id, true]);
    }
    finish(g, b, pt);
    isTidy(g, b, toys);
    b.gm.setGoalProcessing(false);
    canGetAt(g, toys);
  }, 200_000);

  test('how often: seldom, and only with enough toys about and an open case', async () => {
    const { g, b, toys, run } = await play(), naughty = (times: number): number => {
      let hides = 0;
      for (let i = 0; i < times; i++) {
        const t = new GoalToken(Goal.Naughty, Priority.urgent);
        b.gm.registry.goal(Goal.Naughty).execute(b, t);
        if (t.pt.plan === Plan.NaughtyHideAllToys) hides++;
      }
      return hides;
    };
    const share = naughty(4000) / 4000;
    expect(share).toBeGreaterThan(0.08);
    expect(share).toBeLessThan(0.12);
    const { fixes } = run.session.ours ?? run.session;
    expect(fixes['CH-16']).toBe(true);
    run.case.toggleSize(run);
    expect(naughty(1000)).toBe(0);
    run.case.toggleSize(run);
    expect(naughty(1000)).toBeGreaterThan(0);
    for (const t of toys.slice(2)) t.vars.delete = true;
    g.frames(2);
    expect(naughty(1000)).toBe(0);
  }, 200_000);
  test('never with the change off', async () => {
    const { b } = await play('Labrador', NAMES, { fixes: PORT_RULES });
    for (let i = 0; i < 2000; i++) {
      const t = new GoalToken(Goal.Naughty, Priority.urgent);
      b.gm.registry.goal(Goal.Naughty).execute(b, t);
      expect(t.pt.plan).not.toBe(Plan.NaughtyHideAllToys);
    }
  }, 200_000);

  test('a toy that the hand has, that is in the case, or that is gone', async () => {
    const { g, b, toys, run } = await play(), pt = begin(g, b), order = [...b.toHide];
    expect([...order].sort((x, y) => (x.id < y.id ? -1 : 1)).map((t) => t.id)).toEqual(toys.map((t) => t.id).sort());
    // while it walks there the hand takes the first
    toStep(g, pt, 17);
    take(g, order[0]);
    expect(run.vars.sUserGrab?.id).toBe(order[0].id);
    g.until(() => pt.times === 1, 10);
    run.release(...middle(order[0].rect), 'left'); g.frames(3);
    // the second is put into the case: it takes it out again, or lets it be
    toStep(g, pt, 17, 1);
    const stored = order[1];
    run.case.s.vars.hosted[4] = null;                               // (it is full)
    expect(moveAlpoInside(run.case, run, stored, null)).toBeTruthy();
    expect(b.isSpriteInShelf1(stored)).toBe(true);
    // the third is gone when its turn comes, and the fourth while it is on its way there
    order[2].vars.delete = true;
    g.until(() => !isHiding(b) || (pt.step === 17 && pt.times === 3), 6000);
    if (isHiding(b)) order[3].vars.delete = true;
    finish(g, b, pt);
    expect(run.inArea(stored) || b.isSpriteInShelf1(stored) || stored.vars.holder != null).toBe(true);
    isTidy(g, b, [order[0], stored]);
  }, 200_000);

  test('the player takes what it carries, or takes up the pet itself', async () => {
    const { g, b, toys, run } = await play('Calico'), pt = begin(g, b);
    toStep(g, pt, 29);
    const toy = pt.sp1;
    b.detachSprites(-1, 666);                                       // out of its mouth, as the hand does it
    g.frames(1);
    take(g, toy);
    expect(b.controlSprite === toy && run.vars.sUserGrab === toy).toBe(false);
    run.release(...middle(toy.rect), 'left');
    toStep(g, pt, 33, pt.times);
    const carried = pt.sp1;
    b.setGrabbing('cursor', 0); b.newState(38 in b.sm ? 38 : b.sm.cur);
    pt.restore();
    b.gm.deleteAllGoalsBeyondIndex(-1, true);
    b.gm.addGoal(new GoalToken(Goal.Pause, Priority.must));
    b.setGrabbing(null, 0);
    g.frames(300);
    expect(run.inArea(carried) || b.controlSprite === carried).toBe(true);
    isTidy(g, b, toys);
  }, 200_000);

  test('broken off at any step nothing is lost, and nobody stays behind the case', async () => {
    const { g, b, toys, run } = await play();
    for (const step of [17, 21, 25, 29, 33, 37, 41]) {
      spread(toys);
      const pt = begin(g, b);
      toStep(g, pt, step, pt.times);
      pt.restore();
      b.blameFor?.();
      b.gm.deleteAllGoalsBeyondIndex(-1, true);
      b.gm.addGoal(new GoalToken(Goal.Pause, Priority.must));
      g.frames(40);
      isTidy(g, b, toys);
      for (const t of toys) expect(run.inArea(t) || b.controlSprite === t).toBe(true);
    }
  }, 300_000);

  test('the case goes, or is folded up, in the middle of it: it comes to an end', async () => {
    const { g, b, toys, run } = await play('Calico');
    let pt = begin(g, b);
    toStep(g, pt, 33);
    run.case.toggleSize(run);
    finish(g, b, pt);
    isTidy(g, b, toys);
    run.case.toggleSize(run);
    spread(toys);
    g.frames(5);
    pt = begin(g, b);
    toStep(g, pt, 33);
    const inArea = run.case.inArea;
    run.case.inArea = () => false;
    finish(g, b, pt);
    g.frames(3);
    for (const t of toys) if (run.inArea(t)) expect(t.zfix ?? null).not.toBe('case');
    expect(b.drawnWith?.id ?? null).toBe(null);
    run.case.inArea = inArea;
  }, 200_000);

  test('leaving the room, and saving and starting again, with toys behind the case', async () => {
    const values = new Map<string, string>(), registry = { get length() { return values.size; }, key: (i: number) => [...values.keys()][i] ?? null, getItem: (k: string) => values.get(k) ?? null,
      setItem: (k: string, v: string) => { values.set(k, v); }, removeItem: (k: string) => { values.delete(k); } };
    const { g, b, toys } = await play('Labrador', NAMES, { registry }), pt = begin(g, b);
    toStep(g, pt, 33, 3);
    pt.restore();
    expect(toys.filter((t) => isBehindCase(g.ob.run, t)).length).toBeGreaterThan(0);
    goTo(g, 'Kitchen');                                              // in the middle of it, with the last toy in its mouth
    g.frames(100);
    goTo(g, 'Family Room');
    g.frames(20);
    const { run } = g.ob, about = (r: any, id: string): boolean => [...r.area, ...r.case.s.vars.hosted].some((t: any) => t?.id === id) || r.area.some((p: any) => p.pet?.brain?.controlSprite?.id === id);
    const missing = toys.filter((t) => !about(run, t.id) && b.controlSprite !== t).map((t) => t.id);
    expect(missing).toEqual([]);
    for (const t of run.area) if (t.zfix === 'case' && !t.pet) expect(overlap(t.rect, run.case.s.rect)).toBe(true);
    g.s.quit();
    vi.unstubAllGlobals();
    const h = await startSession({ fixes: APP_FIXES, registry, files: g.files } as never);
    goTo(h, 'Family Room');
    h.frames(20);
    const there = [...h.ob.run.area, ...h.ob.run.case.s.vars.hosted].filter(Boolean).map((t: any) => t.id.replace(/:\d+$/, ''));
    for (const t of toys) expect(there).toContain(t.id.replace(/:\d+$/, ''));
    canGetAt(h, h.ob.run.area.filter((t: any) => NAMES.some((n) => t.id.startsWith(`toy:${n}`))));
  }, 200_000);
});
