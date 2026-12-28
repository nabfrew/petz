// South Seas Island.env: the pirate ship (Sprite_Ship 0x10005640, never launched in normal play)
// and the area's RunUpdate 0x100018D0 (host visit + ambient sounds).
import { PLAYPEN, areaSound, choice, intersects, pct, setDrawPoint } from './_engine.js';
import { toyRect } from './Beach.js';
import { AdjMatch, M_ALL, T_EQ } from '../spritesearch.js';
import { areaAdjXRegion } from '../xregion.js';
import { makeHoleHere } from '../digsprites.js';
import * as HC from '../hostchar.js';

const SHIP_GROUPS = ['OnscreenA', 'WaitA', 'OffscreenA'];   // 0x10007144
const TREASURE = ['DoubloonA', 'DoubloonB', 'DoubloonC', 'Coconut', null];   // 0x10007190; the fifth has no ".toy" [ORIG-BUG OB-251]
const BEACH_TOYS = ['Purple Feather', 'Red Feather', 'Blue Feather', 'DoubloonA', 'DoubloonB', 'DoubloonC',   // 0x10007150
  'Coconut', 'Pirate Skull', 'Treasure Chest', 'Mosquito', 'Beetle', 'Blue Butterfly', 'Red Butterfly',
  'Green Message Bottle', 'Clear Message Bottle', 'Brown Message Bottle'];
export const MAKES_TOYS = [...BEACH_TOYS, 'Ruby', 'Diamond', 'Emerald', 'Sapphire'];   // + the host's gifts (GIFTS)
const GIFTS = ['Ruby', 'Diamond', 'Emerald', 'Sapphire', 'DoubloonA', 'DoubloonB', 'DoubloonC'];   // 0x100071A4

class Ship {
  constructor(run, p) { p.vars.h838 = 0; }

  static launch(run, p) {   // 0x100014A0
    if (run.area.includes(p)) return;
    const fp = p.player, st = p.strip;
    p.vars.h838 = 0;
    p.flag = true;
    fp.reset(false);
    const i = st.commentIndex(SHIP_GROUPS[0]);
    if (i >= 0) fp.jumpCut(i);
    fp.pushGroup(SHIP_GROUPS[0]);
    p.frame = fp.cur;
    run.moveToArea(p);
  }

  update(run, p) {          // RunUpdate 0x10001360
    const v = p.vars, fp = p.player;
    if (fp.empty()) {
      if (v.h838 === 0) {
        v.h838 = 1;
        fp.pushGroup(SHIP_GROUPS[1]);
      } else if (v.h838 === 1) {
        if (run.percentChance(15)) v.h838 = 2;
        fp.pushGroup(SHIP_GROUPS[v.h838]);
      } else if (v.h838 === 2) {
        if (!intersects(p.rect, PLAYPEN)) run.moveToCrib(p);
      }
    }
    if (run.tick % 2 === 0) run.updateFilmstripAndRect(p);
  }
}

export const PROPS = { pirateShip: Ship };

// CreateHostCharacter's entries: [breed, LNZ, BEvent, info key, flag]
const DOG = [0x3F2, 'bd-southhost.lnz', 'BEvent_Dog_bd_southhost.txt', 'SouthSeas DogHostInfo Key', 0];
const CAT = [0x3EE, 'ta-southhost.lnz', 'BEvent_Cat_Ta_southhost.txt', 'SouthSeas CatHostInfo Key', 0];
export const HOSTS = [DOG, CAT];

export const ODDS = [50, 10];   // of 100: the host passes through, with a gift (a test raises them)

// SpawnHost 0x10002380 (vslot +0x134)
function spawnHost(run) {
  const v = run.vars;
  if (v.h924 && pct(run) < 80) return;
  const b = HC.createHostCharacter(run, DOG, CAT);
  v.h918 = b;
  if (b === null) return;
  HC.dismissOnDelete(run, b);
  v.h924 = true;
  if (pct(run) >= ODDS[0]) return;
  let gift = null;
  if (pct(run) < ODDS[1]) gift = HC.giveGift(run, b, GIFTS[(run.rand() >> 2) % 7]);
  HC.addHostGoal(b, gift, HC.CURSOR);
}

// 0x10001710: every 14th tick, 25%: one of four sounds, each tried in turn.
function ambient(run) {
  if (run.tick % 14) return;
  if (pct(run) >= 25) return;
  if (pct(run) < 20) {
    areaSound(run, ((run.rand() >> 2) % 8) + 0xF2, 0, 100, 0, 0);
    return;
  }
  if (pct(run) < 6 && pct(run) < 10) {
    areaSound(run, ((run.rand() >> 2) % 2) + 0xF0, 0, 100, 0, 0);
    return;
  }
  for (const [b, base] of [[7, 0xFC], [5, 0xFA]]) {
    if (pct(run) < 6 && pct(run) < b) {
      const r = run.rand() >> 2;
      areaSound(run, (r % 2) + base, 0, 100, run.rand2(-100, 100), 0);
      return;
    }
  }
}

// RunUpdate 0x100018D0, after Area::RunUpdate.
export function update(run) {
  const v = run.vars;
  if (run.tick % 14 === 0 && !v.h918 && run.tick > 50) spawnHost(run);
  ambient(run);
}

// RealInitArea 0x10001BA0, InitTempAlpo 0x10001C10 (beach toy draws, 0x10001E80 treasure draws).
// PORT: 'shipLaunch' is a test hook.
export function initArea(run) { Object.assign(run.vars, { h918: null, h924: false }); }

export function init(run) {                                // a first visit on its own (no session)
  initArea(run);
  initTempAlpo(run);
}

// InitTempAlpo 0x10001C10, every visit: the ship, the beach toy, the buried treasure
export function initTempAlpo(run) {
  const v = run.vars;
  pct(run);                                       // gate < 100 (0x10001D24)
  const t = run.makeToy(choice(run, 'beachToy', BEACH_TOYS[(run.rand() >> 2) & 15]) ?? 'Purple Feather');   // 0x10001D2C
  const R = toyRect(run);
  let x, y;
  if (t.vars.adj[2] === 0x42) { x = R[0] + ((run.rand() >> 2) % 100); y = R[3] - R[1] - 50; }   // a height as y: original bug [ORIG-BUG OB-48]
  else { x = R[0] + ((run.rand() >> 2) % (R[2] - R[0])); y = R[1] + ((run.rand() >> 2) % (R[3] - R[1])); }
  run.placeToy(t, x, y);
  v.h93C = t;
  (t.dlinks ??= []).push(() => { if (v.h93C === t) v.h93C = null; });
  buryTreasure(run);
  const p = run.props.pirateShip;
  if (p && run.st.flags.shipLaunch) Ship.launch(run, p);
}

// 0x10001E80: fewer than 2 holes, 25 %, a point in GetAdjRegion(0) -> MakeHoleHere and a toy in it
function buryTreasure(run) {
  const holes = new AdjMatch(M_ALL, [[2, T_EQ, 0x10]]).countMatch(run.area);
  const gate = pct(run) < 25;                     // 0x10001FA4
  const x = (run.rand() >> 2) % 0x3FF;            // 0x10001FB9
  const y = (run.rand() >> 2) % 0x193 + 0x12C;
  if (!(choice(run, 'buriedTreasure', gate) && holes < 2)) return;
  const inside = (r) => r[0] <= x && x < r[2] && r[1] <= y && y < r[3];
  const reg = areaAdjXRegion(run.sc, 0);
  if (!(inside(reg.bound) && reg.rectList().some(inside))) return;
  const hole = makeHoleHere(run, x, y);
  if (hole === null) return;
  const name = TREASURE[(run.rand() >> 2) % 5];   // 0x10002040
  if (name === null) return;
  const t = run.makeToy(name);
  run.beh[hole.id].moveAlpoInside(run, hole, t, null);
  setDrawPoint(t, x, y);
}

// KillTempAlpo 0x100021F0 after the ship: the beach toy, when it is this area's child
// the toy killTempAlpo would delete now (toyguard.js)
export function visitToys(run) { return [run.vars.h93C].filter((t) => t != null && run.inArea(t)); }

export function killTempAlpo(run) {
  const t = run.vars.h93C;
  if (t != null && run.inArea(t)) {
    run.beh[t.id].setShouldIBeDeleted(run, t);
    run.vars.h93C = null;
  }
}

// RealExitArea 0x10001BF0: DismissHost 0x10002810
export function realExitArea(run) { HC.dismissHost(run); }
