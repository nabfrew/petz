import '@port/petbrain.js';
import '@engine/petbrain.js';
import * as ThePort from '@port/petcase.js';
import { describe, expect, it } from 'vitest';
import { BRAIN, inOurNames, madeFor, portName } from '@play/port-names';
import { whoComesOut } from '@/sim/keeping/calling-pets';
import { State } from '@/sim/mind/words';
import { Dice, scene } from '../helpers/mind';
import { said, same, stateFor } from '../helpers/two-minds';

describe('a pet at its door, against the faithful version', () => {
  it.each(['preExitDoor', 'waitBehindDoor', 'exitDoor'] as const)('does the same: %s', async (state) => {
    const { fails, seen } = await same(2500, (w, roll) => {
      const note = (what: string) => (...a: unknown[]): void => { w.log.push([what, ...a.map((x) => said(x))]); };
      const door = { rect: [300, 300, 384, 398], state: roll(2), locked: roll(2), setOpen: note('door opens'), playSound: note('door sounds'), moveAlpoInside: (b: any) => note('goes behind')(b.sprite) };
      let asked = 0;
      const moves = roll(3) === 0;
      stateFor(w, roll, State[state], 12, (b) => {
        for (const pet of [b, w.other, w.baby]) {
          Object.assign(pet, { host: null, comesByItself: roll(2), isOut: 0, tookPlace: roll(2), isShown: roll(3) ? 1 : 0, behindDoor: roll(2), petzinfo: Object.assign(pet.petzinfo, { sulksAt: roll(100) }), clipOn: 0, clipRect: [0, 0, 0, 0] });
          if (roll(2)) pet.sm.cur = [13, 14, 15, 16][roll(4)];
          Object.assign(pet.sprite.vars, { moved: false });
        }
        const has: Record<string, unknown> = {
          pickDoor: () => { if (moves && ++asked === 4) door.rect = [310, 295, 394, 393]; return door; },
          findPetById: (id: number) => (id === -1 ? null : w.baby), getOtherPetSprites: () => (w.other.sprite.vars.gone ? [] : [w.other.sprite]), petsInArea: () => [b.sprite, w.other.sprite],
          moveAlpoToCrib: note('to the crib'), enterBackyard: note('goes home'), hostCarried: (x: any) => note('carries')(x.sprite), setControlSprite: note('holds'), petRect: () => [...b.sprite.rect],
          setClip: note('clip'), cued: (n: number) => (b.vm.cueMain >> n) & 1, getHangingSprite: () => w.other.sprite,
        };
        for (const [k, value] of Object.entries(has)) Object.defineProperty(b, w.whose === 'ours' ? k : portName(BRAIN, k), { value, writable: true, configurable: true });
        Object.defineProperty(w.baby, 'setClip', { value: note('clip of the baby'), configurable: true });
        w.other.sprite.vars.gone = roll(3) === 0;
        b.shl.place = roll(3) ? 2 : 0;
        b.shl.fullGame = roll(5) ? 1 : 0;
        (b.shl as any).lastPet = [null, b, b.sprite, w.baby.sprite, w.other.sprite][roll(5)];
        w.run.session.warningWithShutoff = (...a: unknown[]) => note('warns')(...a.map((x) => (w.whose === 'ours' && typeof x === 'string' ? portName('dialogOptions', x) : x)));
        Object.defineProperty(b, 'newborn', { value: roll(8) === 0, configurable: true });
        if (roll(2)) w.other.babyId = 9;
      });
      return door.state;
    });
    expect([...fails]).toEqual([]);
    for (const what of { preExitDoor: ['goes behind', 'door opens', 'to the crib', `newState ${State.exitDoor}`, `newState ${State.waitBehindDoor}`], waitBehindDoor: ['goes home', 'door sounds', 'door opens', 'pushEvent'], exitDoor: ['warns', 'carries', 'moveAlpoToHere', 'setGoalProcessing'] }[state]) expect([...seen]).toContain(what);
  }, 120_000);
});

describe('who comes out of the case', () => {
  /** One frame of a made-up household, for the faithful version or for us. (Without pets that the faithful version has not looked over yet: ours are, before they are in it.) */
  function frame(seed: number, port: boolean): { log: unknown[]; shl: unknown; slots: unknown; drawn: number } {
    const roll = new Dice(seed).int, dice = new Dice(seed + 7), run = scene(dice, []) as any, log: unknown[] = [];
    Object.assign(run, { tick: [1, 14, 56, 400, 900, 3000][roll(6)], rng: dice, event: (...a: unknown[]) => log.push(a) });
    Object.assign(run.session, { timeNow: () => 777, warnErrMessage: (...a: unknown[]) => log.push(a), makeSaverPet: (_: unknown, e: any) => { log.push(['copy', e.id]); return null; } });
    const pet = (id: number): any => madeFor(port ? 'port' : 'ours', BRAIN, { petId: id, deleted: roll(8) === 0, behindDoor: roll(4) === 0 ? 1 : 0, petzinfo: madeFor(port ? 'port' : 'ours', 'petInfo', { aloneSince: 1 }), pet: { s: { vars: {} } }, freed: false, gm: null, start: (_: unknown, wasOut: boolean) => log.push(['starts', id, !!wasOut]), pushLayeredUAction: () => log.push(['greets', id]) });
    const adopted = Array.from({ length: roll(6) }, (_, i) => madeFor(port ? 'port' : 'ours', 'entry', { id: 3000 + i, species: roll(2), module: roll(9) ? 'Catz/Tabby' : '', name: `Pet${i}`, labelFlags: 1, days_since_out: roll(3), bio7: roll(3) ? roll(100) : undefined, sulksAt: roll(60), loadinfo: { flags: 1, path: '' },
      runaway: !roll(7), dependent: !roll(7), withYoung: !roll(7), petzinfo: { pod: { time_44: 0 } }, brain: null as unknown }));
    const pets = adopted.slice(0, roll(4)).map((e) => pet(e.id)), saved = [0, 1].map(() => (roll(3) ? 3000 + roll(6) : 0));
    const slots: unknown[] = [roll(3) ? null : 'somebody', roll(3) ? null : 'somebody'];
    const c = { run, s: {}, pick: -1, pickSlots: slots, pickLoadPetz() { const i = slots.indexOf(null); if (i >= 0) this.pick = i; return i >= 0; } };
    const shl = madeFor(port ? 'port' : 'ours', 'shell', { petsOut: saved, place: roll(6) ? 2 : 0, firstRun: roll(2), nextPetIn: roll(3) ? 1 : 100, lastCameAt: roll(2) ? 0 : 3000, frame: 0, screenSaver: roll(6) ? 0 : 1, product: roll(6) ? 2 : roll(2), menuOpen: roll(9) ? 0 : 1, dialogsOpen: roll(9) ? 0 : 1, noPetsInSaver: 0 });
    if (!shl.place) run.adpt = { pickLoadPetz: () => roll(3) > 0, loadPetz: (...a: unknown[]) => { log.push(['the board', ...a]); return null; } };
    const others = { case: c, pets: pets.slice(0, 2), allPets: pets }, make = (e: any): any => { log.push(['makes', e.id]); return roll(9) ? pet(e.id) : null; };
    // (the faithful version would ask a pet of a breed that is not there into the screen saver; ours does not: the test after this one)
    if (shl.screenSaver) for (const e of adopted) e.module = 'Catz/Tabby';
    if (shl.screenSaver) for (const p of pets) p.behindDoor = 0;
    if (shl.screenSaver) Object.assign(run.session, { transferPet: () => {}, switchToNewEnvironment: (b: any) => log.push(['comes in', b.petId]) });
    for (const p of pets) Object.assign(p, { gm: {}, leaveHost: () => {}, moveAlpoToHere: () => {} });
    const out = (port ? (ThePort as any).checkForPetToComeOut(run, shl, adopted, make, others) : whoComesOut(run, shl as never, adopted as never, make, others as never)) as any;
    log.push(['out', out?.petId ?? null, adopted.map((e) => [e.days_since_out, e.petzinfo.pod.time_44])]);
    return { log, shl: port ? inOurNames('shell', shl) : shl, slots: [c.pick, ...slots.map((b: any) => b?.petId ?? b)], drawn: dice.drawn };
  }

  it('is who comes out in the faithful version', () => {
    const seen = new Set<unknown>();
    for (let seed = 1; seed <= 6000; seed++) {
      const ours = frame(seed, false);
      expect(ours, `household ${seed}`).toEqual(frame(seed, true));
      for (const what of ours.log) seen.add(Array.isArray(what) ? what[0] : what);
    }
    expect([...seen]).toEqual(expect.arrayContaining(['makes', 'starts', 'greets', 'the board', 'copy', 'comes in']));
  });
  it('into the screen saver no pet of a breed that is not there', () => {
    const copies = (module: string): number => {
      const run = scene(new Dice(3), []) as any, made: unknown[] = [];
      Object.assign(run, { tick: 900, event: () => {} });
      Object.assign(run.session, { timeNow: () => 777, warnErrMessage: () => {}, makeSaverPet: (_: unknown, e: any) => { made.push(e.id); return null; } });
      const e = { id: 3000, species: 0, module, name: 'Pet', labelFlags: 1, days_since_out: 0, runaway: false, dependent: false, withYoung: false, loadinfo: { flags: 1, path: '' }, petzinfo: { pod: { time_44: 0 } }, brain: null };
      const shl = { petsOut: [0, 0], place: 2, firstRun: 0, nextPetIn: 1, lastCameAt: 0, frame: 0, screenSaver: 1, product: 2, menuOpen: 0, dialogsOpen: 0, noPetsInSaver: 0 };
      expect(whoComesOut(run, shl as never, [e] as never, () => null, { case: { run, s: {} }, pets: [], allPets: [] } as never)).toBeNull();
      return made.length;
    };
    expect([copies('Catz/Tabby'), copies('')]).toEqual([1, 0]);
  });
});
