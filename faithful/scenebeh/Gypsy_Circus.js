// Gypsy Circus.env: balloon machine (Sprite_BalloonPumpHandle 0x10006D10, dials
// Sprite_LocalCircusProp 0x10006998, machine Sprite_CircusArtPart 0x1000705C) or the band, and
// the area RunUpdate 0x10003170.
import { choice, clicked, r4, setUserStop } from './_engine.js';
import { set49C } from '../toybeh/_grab.js';
import * as HC from '../hostchar.js';
import * as CS from '../caseshelf.js';
import { ShelfProp } from './_shelf.js';

const BALLOONS = ['Red Balloon', 'Green Balloon', 'Blue Balloon'];          // 0x10009144
// 0x10009150 (its string says "Red and Yellow": Windows opens the file whatever the case; here its own spelling)
const GIFTS = ['Striped Circus Ball', 'Red And Yellow Circus Ball'];

const spriteJson = (run, sid) => run.sc.sprites.find((s) => s.id === sid);

// Sprite_CircusArtPart (Init 0x10002CA0): h838 group, h83C click delay (-1 = no click), h840 sounds.
class ArtPart {
  constructor(run, p) {
    const sp = spriteJson(run, p.id), [a7, a8] = sp.args || [-1, 0];
    Object.assign(p.vars, { h838: sp.frame.group, h83C: a7, h840: a8, h844: 0 });
    p.player.shown = true;
  }

  update(run, p) {          // RunUpdate 0x10002C30
    run.updateFilmstripAndRect(p);
    const v = p.vars;
    if (v.h844 > 0) {
      v.h844--;
      if (v.h844 === 0) run.sound(p, r4(run) % v.h840, 0, 100, 0, 0);
    }
  }

  click(run, p) {           // RunClicks 0x10002AF0
    const v = p.vars;
    if (v.h83C < 0 || !clicked(run, p.rect)) return;
    setUserStop(run, p);
    set49C(run);                                      // 0x10002BE9
    if (p.player.empty()) {
      p.player.pushGroup(v.h838);
      v.h844 = v.h83C;
    }
  }
}

// Sprite_LocalCircusProp: RunUpdate 0x100022B0 only advances.
class Dial {
  constructor(run, p) { p.player.shown = true; }
  update(run, p) { run.updateFilmstripAndRect(p); }
}

// Sprite_BalloonPumpHandle (ctor 0x10002410): h83C/h840 dials, h844 balloon, h848 = 14.
class PumpHandle {
  constructor(run, p) {
    Object.assign(p.vars, { h83C: 'dial1', h840: 'dial2', h844: null, h848: 14 });
    p.player.shown = true;
  }

  update(run, p) {          // RunUpdate 0x10002650: the balloon made (DLLNew, InitToy, MoveAlpoToHere, AttachToMachineAt)
    const v = p.vars;
    if (v.h844 == null && v.h848 > 0) {
      v.h848--;
      if (v.h848 <= 0) {
        const name = BALLOONS[r4(run) % 3];
        const t = run.dllNew(name);
        run.initToy(t, true);
        run.moveToArea(t);
        run.beh[t.id].attachToMachineAt(run, t, 0x19d, 0x98, p.id);
        v.h844 = t;
      }
    }
    run.updateFilmstripAndRect(p);
  }

  balloonReleased(run, p, balloon, code) {   // BalloonPumper slot 0 0x10002760
    p.vars.h844 = null;
    p.vars.h848 = 14;
  }

  click(run, p) {           // RunClicks 0x10002840
    if (!clicked(run, p.rect)) return;
    setUserStop(run, p);
    set49C(run);                                      // 0x1000292A
    const v = p.vars;
    p.player.pushGroup('Pump');
    for (const [sid, n] of [[v.h83C, 1], [v.h840, 3]]) {
      const d = run.props[sid];
      for (let i = 0; i < n; i++) if (d) d.player.pushGroup('Turn');
    }
    const b = v.h844;
    if (b != null) run.beh[b.id].doInflate(run, b);         // BalloonInterface slot 0 DoInflate
  }
}

// RealFillOnce 0x10001FA0 (refill false): InitFillToyz(name, 0, slot) through Host vslot +0x24, in
// this order (not slot order)
export const SHELF_FILL = [['Gold Hoop', 2], ['Short Stool', 5], ['Red And Yellow Circus Ball', 6],
  ['Confetti Ball', 3], ['Confetti Ball', 4]];

// The wagon shelves' Init 0x10001380 ends (after its 8 jitter draws) with Host::InitHost(2, 1, 8)
// 0x1000167D -> InitFillOnce -> RealFillOnce 0x10001FA0 (first fill only: "OnceOnly"), whose
// InitFillToyz runs DLLNew + InitToy(1, 0) for each toy: its ctor and InitToyExtraCode with `first`, so
// its rand() draws: Gold Hoop 2, Short Stool 2, Red And Yellow Circus Ball 9, Confetti Ball 5 + 5.
// In a session InitFillOnce reads "Host Circus_Shelves A <sid>'s OnceOnly" (sid: InitTempAlpo's GetNewSessionID(3000)
// 0x100033EE), so a registry that has it draws nothing.
// Sprite_WagonShelves (vtable 0x10006650): a shelf of 4 x 2 slots with real toys, as the carrying case's; the
// shared part: ./_shelf.js.
class WagonShelves extends ShelfProp {
  constructor(run, p) {                                    // Init 0x10001380
    super(run, p, 4, 2, p.rect, 2);                        // the jitter 0x1000156B
    run.st.choices.shelfJitter = this.slotPoints.map((q) => q[0]);
    let name = null;
    if (run.session) {
      name = `Circus_Shelves A ${p.sid}`;                  // 0x100033EE (giveSid)  [ORIG-BUG OB-178]
    }
    this.initHost(name);
  }

  fill(mode, refill) {                                     // RealFillOnce 0x10001FA0: the toys' draws
    if (!refill) for (const [name, slot] of SHELF_FILL) this.fillToy(name, slot);
  }
}

// the toys the shelves load again (sceneanim.js loads the DLLs ahead)
export async function preload(io, run) {
  const ob = run.session ?? null;
  if (ob === null || !ob.reg) return;
  for (let sid = 3000; sid < 3064; sid++) {
    for (const name of CS.toysToLoad(ob.reg, `Circus_Shelves A ${sid}`)) await run.loadToy(io, name);
  }
}

export const MAKES_TOYS = [...BALLOONS, ...GIFTS, ...SHELF_FILL.map((e) => e[0])];   // the pump handle's DLLNew, the host's gift, the shelves' fill

export const PROPS = {
  balloonMachine: ArtPart, band: ArtPart, bell: ArtPart, cymbal: ArtPart, drum: ArtPart, horns: ArtPart,
  snareDrum: ArtPart, tuba: ArtPart, xylophone: ArtPart, dial1: Dial, dial2: Dial, pumpHandle: PumpHandle,
};

// RealInitArea 0x100032F0: the host link +0x918 empty, +0x924 (a host has appeared) false
// SetupBalloonMachine 0x10003460 / SetupBand 0x10003770, made once by the first visit
export const LATE = ['balloonMachine', 'dial1', 'dial2', 'pumpHandle', 'band', 'bell', 'cymbal', 'drum', 'horns',
  'snareDrum', 'tuba', 'xylophone'];

export function initArea(run) { Object.assign(run.vars, { h918: null, h924: false }); }

// InitTempAlpo 0x10003360: the shelves; the first visit: circusAttraction, the band's origin (2 rand)
export function initTempAlpo(run) {
  const p = run.props.wagonShelves;
  run.beh[p.id] = new WagonShelves(run, p);
  if (run.session && run.visits > 1) return;
  if (choice(run, 'circusAttraction', r4(run) % 100 < 50 ? 'band' : 'balloonMachine') === 'band') {
    const x = r4(run) % 200 + 220;
    choice(run, 'bandOrigin', [x, r4(run) % 50 + 550]);
  }
  if (run.session) {
    run.makeTemp(LATE);
    run.makeProps(LATE);
  }
}

// RealExitArea 0x10003340: DismissHost 0x100043C0
export function realExitArea(run) { HC.dismissHost(run); }

export function init(run) {                                // a first visit on its own (no session)
  initArea(run);
  initTempAlpo(run);
}

// CreateHostCharacter's entries: [breed, LNZ, BEvent, info key, flag]
const DOG = [0x3FA, 'dh-circhost.lnz', 'BEvent_Dog_Dh_circhost.txt', 'Circus DogHostInfo Key', 1];
const CAT = [0x3F1, 'rb-circhost.lnz', 'BEvent_Cat_Rb_circhost.txt', 'Circus CatHostInfo Key', 1];
export const HOSTS = [DOG, CAT];

// SpawnHost 0x10003F40 (vslot +0x134)
function spawnHost(run) {
  const v = run.vars;
  if (v.h924 && r4(run) % 100 < 80) return;
  const b = HC.createHostCharacter(run, DOG, CAT);
  v.h918 = b;
  if (b === null) return;
  HC.dismissOnDelete(run, b);
  v.h924 = true;
  if (r4(run) % 100 >= 30) return;
  let gift = null;
  if (r4(run) % 100 < 20) gift = HC.giveGift(run, b, GIFTS[r4(run) & 1]);
  HC.addHostGoal(b, gift, HC.CURSOR);
}

// Area RunUpdate 0x10003170.
export function update(run) {
  const t = run.tick;
  if (t % 14 === 0 && !run.vars.h918 && t > 50) spawnHost(run);
  if (t % 14 === 0 && r4(run) % 100 < 1) run.sound(null, 240 + (r4(run) % 16), 0, 100, 0, 0);
}
