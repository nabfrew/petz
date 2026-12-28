// Arabia.env: no props; the area's RunUpdate 0x10001520 (host visit + ambient sounds).
import { areaSound, pct } from './_engine.js';
import * as HC from '../hostchar.js';

const GEMS = ['Ruby', 'Diamond', 'Emerald', 'Sapphire', 'ScarabA', 'ScarabB'];   // 0x10004154

// CreateHostCharacter's entries: [breed, LNZ, BEvent, info key, flag]
const DOG = [0x3F5, 'mt-arabhost.lnz', 'BEvent_Dog_Mt_arabhost.txt', 'Arabia DogHostInfo Key', 0];
const CAT = [0x3EC, 'si-arabhost.lnz', 'BEvent_Cat_Si_arabhost.txt', 'Arabia CatHostInfo Key', 1];
export const HOSTS = [DOG, CAT];

// SpawnHost 0x10001B30 (vslot +0x134)
export const ODDS = [1, 1];   // of 100: the host passes through, with a gift (a test raises them)
function spawnHost(run) {
  const v = run.vars;
  if (v.h924 && pct(run) < 80) return;
  const b = HC.createHostCharacter(run, DOG, CAT);
  v.h918 = b;
  if (b === null) return;
  HC.dismissOnDelete(run, b);
  v.h924 = true;
  if (pct(run) >= ODDS[0]) return;
  let gem = null;
  if (pct(run) < ODDS[1]) gem = HC.giveGift(run, b, GEMS[(run.rand() >> 2) % 6]);
  HC.addHostGoal(b, gem, HC.CURSOR);
}

// 0x10001290: every 14th tick, 25%: one of six sounds, each tried in turn.
function ambient(run) {
  if (run.tick % 14) return;
  if (pct(run) >= 25) return;
  if (pct(run) < 8) {
    areaSound(run, ((run.rand() >> 2) % 3) + 0xF7, 0, 100, 0, 0);
    return;
  }
  for (const [a, b, n, base] of [[6, 10, 4, 0x105], [6, 1, 3, 0xFA], [6, 10, 5, 0xFD], [6, 10, 2, 0x102], [6, 1, 2, 0x104]]) {
    if (pct(run) < a && pct(run) < b) {
      const r = run.rand() >> 2;
      areaSound(run, (r % n) + base, 0, 100, run.rand2(-100, 100), 0);
      return;
    }
  }
}

// RunUpdate 0x10001520, after Area::RunUpdate.
export function update(run) {
  const v = run.vars;
  if (run.tick % 14 === 0 && !v.h918 && run.tick > 50) spawnHost(run);
  ambient(run);
}

export const PROPS = {};
export const MAKES_TOYS = GEMS;   // the host's gift

// RealInitArea 0x10001780: no rand().
export function initArea(run) {
  run.vars.h918 = null;
  run.vars.h924 = false;
}
export function init(run) { initArea(run); }              // a first visit on its own (no session)

// RealExitArea 0x10001A40: DismissHost 0x10001FC0
export function realExitArea(run) { HC.dismissHost(run); }
