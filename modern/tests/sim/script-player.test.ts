// The player with scripts made up for the purpose, on a body whose movements are only numbers.
//
// The game's movements overlap: the first frame of one is the pose that the one before ended in, and is not
// shown (Word.AlignScripts). And that all was played shows only in the step after the last frame.
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';
import { Rng } from '@/core/random';
import { newContext, type SessionContext } from '@/sim/context';
import { PORT_RULES, type Fixes } from '@/core/fixes';
import { Env } from '@/sim/body/env';
import type { BallzBody } from '@/sim/body/ballz-body';
import { STRIDE } from '@/sim/body/ballz-files';
import { Frames, type Rect } from '@/sim/body/frames';
import { PetFudge } from '@/sim/body/pet-fudge';
import type { ScriptAction } from '@/sim/body/script-file';
import { Reset, ScriptPlayer, Talk } from '@/sim/body/script-player';
import { Word } from '@/sim/body/script-words';

const act = (id: number, fromPose: number, toPose: number, script: number[], more: Partial<ScriptAction> = {}): ScriptAction =>
  ({ id, fromPose, toPose, glue: -1, isTransition: false, dialog: 3, downloaded: false, scripts: [[Word.Start, ...script]], ...more });

/** In frame n every ball is n further to the right than in frame 0; the body is 100 high and wide. */
function body(actions: ScriptAction[], fixes: Fixes = PORT_RULES) {
  const numBallz = 4, balls = (n: number): number[][] => Array.from({ length: numBallz }, () => [n, 0, 0]);
  const xb = {
    nb: numBallz, getCartesian: (s: { frame: number }) => ({ balls: balls(s.frame), bbox: [0, 0, 100, 100] }),
    movements: { frame: (n: number) => ({ flags: 0, balls: Int16Array.from({ length: numBallz * STRIDE }, (_, i) => (i % STRIDE ? 0 : n)), sizes: [], facing: null }),
      turnBetween: () => 0, has: () => true, isBorrowed: () => false, giveBack: () => {} },
    morph: Array(16).fill(-1), morphAddedBallz: () => {},
    L: { numBallz, defaultGlueBall: 0, keyBalls: { neck: 1, belly: 2 }, defaultScales: [100, 100], headRotationLimits: [-80, 80], headTiltLimits: [-70, 70] },
  } as unknown as BallzBody;
  const session: SessionContext = newContext(60, fixes, new Rng(1));
  const env = new Env({ session, rand: () => 0 }), vm = new ScriptPlayer(new Frames(xb, () => { throw new Error('all frames are here'); }), env);
  const s = { rect: [0, 0, 100, 100] as Rect };
  vm.initScriptSprite();
  const pet = { vm, xb, s, run: {} as { cursorRect?: Rect; mouseHist?: [number, number][] }, brain: null };
  new PetFudge(pet, 'Catz/Siamese');
  vm.loadScripts({ name: 'test', header: [9, 1, 0, 0], actions });
  vm.sprite = { s, getDrawRect: () => [...s.rect], setDrawRect: (r) => { s.rect = r; }, moveFrameRect: () => {}, moveFrameRectBall: () => {}, locationClipping: () => {} };
  /** The frames it shows until all is played. */
  const play = (most = 100): number[] => { const f = []; while (f.length < most) { const done = vm.popScript(); f.push(vm.nbs.frame); if (done) break; } return f; };
  return { vm, env, s, pet, play };
}

describe('the script player', () => {
  afterAll(() => { vi.unstubAllGlobals(); });

  test('plays an action, and gets into its pose first', () => {
    const { vm, play } = body([act(0, 0, 0, [9]), act(1, 1, 2, [10, 11]), act(2, 2, 3, [20, 21, 22], { isTransition: true }), act(3, 3, 3, [Word.Sequence, 32, 30])]);
    vm.pushStoredAction(1, -1);
    vm.pushStoredAction(3, -1);
    expect(vm.getNumFramesRemaining()).toBe(2);
    expect([play(), vm.startPose, vm.action]).toEqual([[10, 11, 21, 22, 31, 30, 30], 3, -1]);
  });

  test('plays actions inside of actions, blocks, and one half or the other', () => {
    const { vm, play } = body([act(0, 1, 1, [1, Word.PlayAction, 1, 2, 2]), act(1, 1, 1, [Word.BlockLoop, 2, 10, Word.EndBlock]),
      act(2, 1, 1, [5, Word.BlockIf, 1, 0, 20, Word.EndBlock, Word.BlockElse, 21, Word.EndBlock, 22])]);
    vm.pushStoredAction(0, -1);
    expect(play()).toEqual([1, 10, 10, 10, 2]);
    vm.pushStoredAction(2, -1);
    expect(play()).toEqual([21, 22, 22]);
    vm.env.adultFn = () => true;
    vm.pushStoredAction(2, -1);
    expect(play()).toEqual([20, 22, 22]);
  });

  test('is broken off at once, or lets the action end, and blends the rest into what comes next', () => {
    const actions = [act(0, 1, 1, [1, 2, 3, 4, 5, 6]), act(1, 1, 1, [50, 51, 52, 53, 54])];
    const begin = (kind: number): ReturnType<typeof body> => { const b = body(actions); b.vm.pushStoredAction(0, -1); b.vm.pushStoredAction(0, -1); b.vm.popScript(); b.vm.popScript(); b.vm.resetStack(kind, 5); b.vm.pushStoredAction(1, -1); return b; };
    expect(begin(Reset.AfterAction).play()).toEqual([3, 4, 5, 6, 51, 52, 53, 54, 54]);
    expect(begin(Reset.AtOnce).play()).toEqual([50, 51, 52, 53, 54, 54]);
    const b = body(actions);
    b.vm.pushStoredAction(0, -1); b.vm.popScript();
    b.vm.resetStack(Reset.Blend, 3); b.vm.pushStoredAction(1, -1);
    const through: [number, number][] = [];
    for (let i = 0; i < 5; i++) { b.vm.popScript(); through.push([b.vm.nbs.blend_frame, b.vm.nbs.blend_pct]); }
    expect(through).toEqual([[2, 25], [3, 50], [4, 75], [-1, 0], [-1, 0]]);
  });

  test('two pets wait for each other', () => {
    const actions = [act(0, 1, 1, [1, Word.BlockListen, 2, Word.EndBlock, 3]), act(1, 1, 1, [10, 11, 12, Word.DoneTalking, 13], { dialog: 0 })];
    const a = body(actions), b = body(actions);
    a.env.otherFn = () => ({ rect: b.s.rect, pet: b.pet }); b.env.otherFn = () => ({ rect: a.s.rect, pet: a.pet });
    a.vm.pushStoredAction(0, -1); b.vm.pushStoredAction(1, -1);
    const frames = Array.from({ length: 5 }, () => [a.vm.popScript() ? 0 : 1, a.vm.nbs.frame, b.vm.popScript() ? 0 : 1, b.vm.nbs.frame]).map((f) => [f[1], f[3]]);
    expect(frames.slice(0, 4)).toEqual([[1, 10], [2, 11], [2, 12], [2, 13]]);
    expect(frames[4]![0]).toBe(3);
    expect(a.vm.dialog).not.toBe(Talk.Listens);
  });

  test('a pet waits for another where it last played an action that a toy has brought, and has taken away since', () => {
    const FIRST = 100_000, actions = [act(0, 1, 1, [1, Word.BlockListen, 2, Word.EndBlock, 3]), act(1, 1, 1, [10, 11, 12, Word.DoneTalking, 13], { dialog: 0 }), act(2, 1, 1, [4, 5])];
    const a = body(actions), b = body(actions);
    expect(a.vm.loadDownloadedScripts({ name: 'toy', header: [9, 1, 0, 0], actions: [act(FIRST, 1, 7, [50, 51]), act(FIRST + 1, 1, 1, [40, Word.PlayAction, FIRST, 1])] })).toBe(true);
    a.vm.pushStoredAction(FIRST + 1, -1);
    expect(a.play()).toContain(51);
    a.vm.dlRemove = 1;
    for (let i = 0; i < 3; i++) { a.vm.pushStoredAction(2, -1); a.play(); }
    expect([a.vm.dlCount, a.vm.dlActions]).toEqual([0, []]);

    a.env.otherFn = () => ({ rect: b.s.rect, pet: b.pet }); b.env.otherFn = () => ({ rect: a.s.rect, pet: a.pet });
    a.vm.pushStoredAction(0, -1); b.vm.pushStoredAction(1, -1);
    const frames = Array.from({ length: 6 }, () => { a.vm.popScript(); b.vm.popScript(); return a.vm.nbs.frame; });
    expect(frames).toContain(3);
    // but nobody can begin it any more
    expect(() => a.vm.pushStoredAction(FIRST + 5, -1)).toThrow('no action');
  });

  test('a layer runs on top, so often', () => {
    const { vm } = body([act(0, 1, 1, [Word.Sequence, 1, 9]), act(1, 1, 1, [40, 41])]);
    vm.pushStoredAction(0, -1);
    vm.pushLayeredAction(1, -1, 2, 3, -1);
    expect(vm.layeredFramesRemaining(3)).toBe(1);
    const seen = [];
    for (let i = 0; i < 6; i++) { vm.popScript(); seen.push([vm.nbs.diff_a[3], vm.nbs.diff_b[3]]); }
    // between two rounds it stands still for a step
    expect(seen).toEqual([[40, 40], [40, 41], [40, 41], [40, 40], [40, 41], [-1, -1]]);
  });

  test('a layer makes the one sound or the other (a pig that is petted)', () => {
    const { vm } = body([act(0, 1, 1, [Word.Sequence, 1, 9]), act(1, 1, 1, [40, Word.BlockIf, 0, 100, Word.PlaySound1, 5, Word.EndBlock, Word.BlockElse, Word.PlaySound1, 6, Word.EndBlock, 41]),
      act(2, 1, 1, [40, Word.BlockIf, 0, 0, Word.PlaySound1, 5, Word.EndBlock, Word.BlockElse, Word.PlaySound1, 6, Word.EndBlock, 41])]);
    vm.pushStoredAction(0, -1);
    for (const [layered, sound] of [[1, 5], [2, 6]] as const) {
      vm.events.length = 0;
      vm.pushLayeredAction(layered, -1, 1, 0, -1);
      for (let i = 0; i < 3; i++) vm.popScript();
      expect(vm.events).toEqual([['soundPlay', sound]]);
    }
  });

  test('brings a ball to a point in time, and playing ahead leaves no trace', () => {
    // ball 3 is 13 to the right by itself at the end
    const { vm, s } = body([act(0, 1, 1, [Word.AlignBallSetup, 3, 43, 20, Word.AlignGo, 10, 11, 12, Word.PlaySound1, 5, 13, Word.AlignStop, 14])]);
    vm.pushStoredAction(0, -1);
    vm.popScript();
    expect([vm.nbs.frame, vm.events.length, s.rect]).toEqual([10, 0, [0, 0, 100, 100]]);
    for (let i = 0; i < 3; i++) vm.popScript();
    expect([vm.nbs.frame, vm.events]).toEqual([13, [['soundPlay', 5]]]);
    expect(vm.fd.ballPoint(vm.nbs, s.rect, 3)[0]).toBe(43);
    // (20 / 3, three times, comes a hair short of 20)
    expect(s.rect[1]).toBe(19);
  });

  test.each([['the original', PORT_RULES, false], ['mended', { ...PORT_RULES, 'OB-06': true }, true]] as const)('OB-06: playing ahead moves the layers on (%s)', (_, fixes, same) => {
    const layer = (go: number[]): number[] => {
      const { vm } = body([act(0, 1, 1, [...go, 10, 11, 12, 13, 14, 15]), act(1, 1, 1, [Word.Sequence, 40, 49])], fixes as Fixes);
      vm.pushStoredAction(0, -1);
      vm.pushLayeredAction(1, -1, 1, 0, -1);
      return Array.from({ length: 5 }, () => { vm.popScript(); return vm.nbs.diff_b[0]!; });
    };
    const alone = layer([]), aligned = layer([Word.AlignBallSetup, 3, 50, 0, Word.AlignGo]);
    expect(alone).toEqual([40, 41, 42, 43, 44]);
    if (same) expect(aligned).toEqual(alone); else expect(aligned.slice(0, 2)).toEqual([40, 46]);
  });

  test('let go, a body flies on the way the hand went, slower and slower', () => {
    const { vm, pet, s } = body([act(0, 1, 1, [Word.ThrowMe, Word.Sequence, 1, 20])]);
    pet.run.mouseHist = [[100, 0], [50, 100], [0, 100]];
    vm.pushStoredAction(0, -1);
    const at: Rect[] = [];
    for (let i = 0; i < 6; i++) { vm.popScript(); at.push([...s.rect]); }
    expect(at.map((r) => r[0])).toEqual([0, 25, 42, 51, 52, 52]);
    // up by 40, 32, 24..., and always 20 down
    expect(at.map((r) => r[1])).toEqual([0, -20, -32, -36, -32, -20]);
  });
});
