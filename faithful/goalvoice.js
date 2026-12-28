// What a pet does with a voice command: function
// for function.
//
//   pet     HandleVoiceRecognition 0x0056C3D0 (vslot 0x610), ReactToVoiceInterpretation 0x0056C510
//           (vslot 0x614), GetRandomNewTrickForThisGesture 0x00517200 (vslot 0x894),
//           LookAtUserEarCock 0x0048F170 (vslot 0x6B0)
//   goals   0x4C GoalReactToSound::Execute 0x004E59C0, 0x4D GoalReactToYesNo::Execute 0x004E5B90,
//           7 GoalBringSpriteToSprite::Execute 0x004D55B0
//   plans   0x48 PlanReactToSound::Execute 0x00502B60

import { cDiv, cRem, GoalToken, rand2 } from './goalmanager.js';
import { crand, planTail, rewardAndSucceed } from './goalexec.js';
import { petBrains } from './petsensors.js';
import { normAngle } from './locomote.js';
import { TRICK_TABLES } from './breedinit.js';
import * as SS from './spritesearch.js';
import * as VO from './voice.js';

const EMPTY = null;                 // g_EmptySprite (as in petbrain)

export const GOAL_BRING_SPRITE_TO_SPRITE = 7;
export const GOAL_REACT_TO_SOUND = 0x4C;
export const GOAL_REACT_TO_YES_NO = 0x4D;
export const PLAN_REACT_TO_SOUND = 0x48;
const PLAN_EMOTIONAL = 0x1A, PLAN_METASCRIPT = 0x36, PLAN_SPRAYED = 0x59, PLAN_BRING_SPRITE_TO_SPRITE = 6;
const PLAN_PICK_UP_SPRITE = 0x41, PLAN_SNAG_HANG_FROM_SPRITE = 0x54, PLAN_SWAT_SPRITE = 0x61;
const DETACH_ALL = 0x29A;
const UA_HEARD = 0x190, UA_TOY_HEARD = 0x192, UA_REACT_DEFAULT = 0x191, UA_YES = 0x193, UA_NO = 0x1FE;  // [ORIG-BUG OB-50]
// concept numbers as literals: voice.js imports shellmenu.js, which reaches this module before voice.js's
// constants exist (a circular import); 9 sit, 0xB playDead, 0xC hold, 0xD speak, 0x11 beg
const TRICK_UA = new Map([[9, 0x1B], [0xB, 0x227], [0xC, 0x185], [0xD, 0x1CF], [0x11, 0x20D]]);
const UA_ROLL = [0x228, 0x229];
const UA_TRICK_0x69 = 0x213;
const TOY_CONCEPTS = [0x13, 0x14, 0x15, 0x16, 0x17, 0x18, 0x1A, 0x1B];   // ball .. brush, clothes, shell (not 0x19 chewMan)

// The voice focus, NULL once its pet is gone (PORT: gone = not among the pets of the pet's run)
function focusOf(b) {
  const vr = VO.voiceOf(b.pet.run);
  let f = vr.focus;
  if (f !== null && !petBrains(b.pet.run).includes(f)) vr.focus = f = null;
  return f;
}

class VoiceMixin {
  // HandleEvents' event 0x35: g_VoiceRec+0xC
  voicePhrase0x35() { return VO.voiceOf(this.pet.run).phrase; }
  // the pet's name, +0x369A (its LoadInfo's): the adopted entry's, by the LoadInfo id (+0x3698) when
  // the pet has no entry (a fixture's LNZ pet)
  voicePetName() {
    let e = this.entry ?? null;
    if (e === null) {
      const ses = this.pet.run.session;
      const sid = this.pet.s.sid;
      e = (ses ? ses.adopted : []).find((x) => x.id === sid) ?? null;
    }
    return e ? (e.name ?? '') : '';
  }

  // PetSprite::HandleVoiceRecognition 0x0056C3D0 (vslot 0x610)
  handleVoiceRecognition() {
    let reacted = false;
    for (let i = this.voice.length - 1; i >= 0; i--) {
      const v = this.voice[i];
      if (cDiv(this.frame() - v.frame, 14) >= 0x14 && i >= 3) {
        this.voice.splice(i, 1);
      } else if (!v.handled) {
        const vr = VO.voiceOf(this.pet.run);
        const c = vr.dict.conceptForPhrase(v.phrase, this.voicePetName(), vr.adopted());
        this.ev('voiceConcept', v.phrase, c);
        this.reactToVoiceInterpretation(c);
        v.handled = 1;
        reacted = true;
      }
    }
    if (!reacted && this.f4917) this.reactToVoiceInterpretation(-2);
  }

  // PetSprite::ReactToVoiceInterpretation 0x0056C510 (vslot 0x614)(concept)
  reactToVoiceInterpretation(c) {
    const gm = this.gm;
    const flag = gm.activeGoalToken().f139;
    const vr = VO.voiceOf(this.pet.run);
    if (c > 0x12 && !vr.dict.getConcept(c)) return;
    const focus = focusOf(this);
    if (focus === this && c !== -2 && c !== 0 && c !== 2) { vr.focus = this; vr.focusFrame = this.frame(); }
    if (c !== 1 && focus !== null && focus !== this) return;
    const sound = (ua, sp1 = EMPTY, sp2 = EMPTY, a2c = 0, a30 = 0) => gm.addGoal(new GoalToken(GOAL_REACT_TO_SOUND, 100, sp1, sp2, ua, a2c, a30));
    if (c === VO.C_MY_NAME) {
      vr.focus = this;
      vr.focusFrame = this.frame();
      if (flag) sound(UA_HEARD);
    } else if (c === -2 || c === VO.C_OTHER_NAME) {
      if (flag && this.f3EA4) sound(UA_HEARD);
    } else if (c === VO.C_GENERAL_SOUND) {
      if (flag) sound(UA_HEARD);
    } else if (c === VO.C_POSITIVE || c === VO.C_NEGATIVE) {
      if (c === VO.C_NEGATIVE) gm.deleteAllGoalsBeyondIndex(-1, false);
      if (flag) gm.addGoal(new GoalToken(GOAL_REACT_TO_YES_NO, 100, EMPTY, EMPTY, UA_HEARD, c === VO.C_POSITIVE ? 1 : 0, 0));
    } else if (c >= VO.C_SIT && c <= VO.C_BEG) {
      let ua;
      if (c === VO.C_ROLLOVER) ua = this.percentChance(0x32) ? UA_ROLL[0] : UA_ROLL[1];
      else if (c === VO.C_UP || c === VO.C_DOWN || c === VO.C_HIDE) {
        ua = null;
        if (c === VO.C_UP) {
          const r = this.getRandomNewTrickForThisGesture(1);
          if (r[0] === 0x69) ua = UA_TRICK_0x69;
          else if (r[1] !== -1) ua = r[1];
        }
        if (ua === null) {
          const r = this.getRandomNewTrickForThisGesture(1);
          ua = r[0] === 0x69 ? UA_TRICK_0x69 : (r[1] !== -1 ? r[1] : 0x20D);
        }
      } else ua = TRICK_UA.get(c);
      if (flag) sound(ua);
    } else if (TOY_CONCEPTS.includes(c)) {
      if (flag) {
        const m = new SS.AdjMatch(SS.M_ALL);             // AdjMatch::Append 0x004C11A0 (adj 2 == 0x1A) [ORIG-BUG OB-57]
        m.append(2, 0, 0x1A);
        const t = this.genericFindToyMatch(m, false);
        if (t !== null && t !== undefined) {
          if (this.percentChance(this.mapTraitToRange(10, 0x1E, 0x55)) && this.getAdjValueOf(t, 8) < 100
              && !this.getRootedOf(t) && this.getSpriteHoldingSprite1(t) === null) {
            gm.addGoal(new GoalToken(GOAL_BRING_SPRITE_TO_SPRITE, 100, t, this.cursorSprite, 0, -1, -1));
          } else sound(UA_TOY_HEARD, t);
        } else sound(UA_HEARD);
      }
    } else if (c === VO.C_COME_HERE) {
      if (flag) {
        const a30 = this.percentChance(this.getAdjValue(1) === 0 ? 0x32 : 0x50) ? 1 : 0x1B;
        const a28 = this.percentChance(0x28) ? 0x1E : 2;
        const cur = this.cursorSprite;
        sound(a28, cur, cur, cDiv(this.f3E08, 2), a30);
      }
    }
  }

  // PetSprite::GetRandomNewTrickForThisGesture 0x00517200 (vslot 0x894)
  getRandomNewTrickForThisGesture(g) {
    let plus = false;
    if ((this.shl.f274 ?? 0) && !this.amIHostChar() && this.getIsAdult()) plus = this.percentChance(this.mapTraitToRange(5, 0x19, 0x4B));
    const t = TRICK_TABLES[g];
    const rows = this.getAdjValue(1) === 1 ? (plus ? t.dogPlus : t.dog) : t.cat;
    return rows[rand2(this, 0, rows.length - 1)];
  }

  // PetSprite::LookAtUserEarCock 0x0048F170 (vslot 0x6B0)
  lookAtUserEarCock() {
    this.vm.headTrackAcuteness = 4;                             // +0x303C
    this.setHeadTracking(0, EMPTY, 0, 0x9C4, 0);
    let s = this.percentChance(0x32) ? 1 : -1;
    const rot = s * rand2(this, 10, 0x14);
    const tilt = rand2(this, 0, 0xF);
    s = this.percentChance(0x32) ? 1 : -1;
    const cock = s * rand2(this, 5, 0x16);
    this.ev('fudger.setAimTarget', 0x408, normAngle(rot - (this.f31F8 ?? 0)));
    this.ev('fudger.setAimTarget', 0x4C0, tilt);
    this.ev('fudger.setAimTarget', 0x578, cock);
    this.vm.lookMode = 2;                                 // [0x3240]
    this.vm.f3230 = 0;                                    // [0x3230]
  }
}

const OVERRIDES = ['voicePhrase0x35', 'handleVoiceRecognition'];

// -- goals ------------------------------------------------------------------------------------------

// GoalReactToSound::Execute 0x004E59C0 (goal 0x4C)
export function goalReactToSoundExecute(b, g) {
  g.f139 = 0;
  if (g.status === 0) {
    if (g.f3C === 0) {
      b.detachSprites(rand2(b, 5, 0xA), DETACH_ALL);
      const p = b.mapTraitToRange(10, 10, 0x32);
      if (crand(b.rng, 100) < p && g.sp1 !== EMPTY) g.f3C += 1;
    }
    if (g.f3C === 0) {
      b.detachSprites(rand2(b, 5, 0xA), DETACH_ALL);
      g.pt.plan = PLAN_REACT_TO_SOUND;
      g.pt.a28 = g.a2c ? UA_REACT_DEFAULT : g.a28;
      return;
    }
    if (g.f3C === 1) {
      b.lookAtSprite1(g.sp1);
      g.pt.plan = g.a28;
      g.pt.a28 = g.a2c;
      g.pt.a2c = g.a30;
      return;
    }
    reactToSoundStatus3(b, g);
    return;
  }
  if (g.status === 3) reactToSoundStatus3(b, g);
  else if (g.status === 4) b.gm.activeGoalToken().status = 5;
}

function reactToSoundStatus3(b, g) {
  if (g.a2c && g.f3C < 1 && g.sp1 !== EMPTY) {
    g.f3C += 1;
    b.gm.activeGoalToken().status = 0;
    b.gm.updateGoals();
  } else g.status = 5;
}

// GoalReactToYesNo::Execute 0x004E5B90 (goal 0x4D; a28 1 yes / 0 no)
export function goalReactToYesNoExecute(b, g) {
  g.f139 = 0;
  if (g.status === 0) {
    if (g.f3C === 0) {
      if (g.a28) { g.pt.plan = PLAN_METASCRIPT; g.pt.a28 = UA_YES; } else {
        b.detachSprites(rand2(b, 0xA, 0x14), DETACH_ALL);
        g.pt.plan = PLAN_SPRAYED;
        g.pt.a28 = UA_NO;
        g.pt.a2c = 0;
      }
      return;
    }
    // UAction 1: it only stands; a30 stays -1, no eyes [ORIG-BUG OB-630]
    if (g.f3C === 1) { g.pt.plan = PLAN_EMOTIONAL; g.pt.a28 = 1; g.pt.a2c = 0; return; }
  }
  if (g.status === 0 || g.status === 3) {
    if (g.a28 && g.f3C === 0) {
      g.f3C = 1;
      b.gm.activeGoalToken().status = 0;
      b.gm.updateGoals();
    } else g.status = 5;
  } else if (g.status === 4) b.gm.activeGoalToken().status = 5;
}

// GoalBringSpriteToSprite::Execute 0x004D55B0 (goal 7)
export function goalBringSpriteToSpriteExecute(b, g) {
  g.f139 = 1;
  if (g.status === 0) {
    if (b.isSpriteInStrongContainer1(g.sp1)) { g.status = 5; return; }
    if (b.isSpriteInContainer1(g.sp1)) g.f3C = 0;
    else g.f3C = b.vmSprite330C() === g.sp1 ? 2 : 1;
    if (g.f3C === 0) g.pt.plan = PLAN_SWAT_SPRITE;
    else if (g.f3C === 1) {
      if (b.canISnagHang() && b.isSpriteBeingHeldByCursor1(g.sp1) && b.vm.env.shl30) g.pt.plan = PLAN_SNAG_HANG_FROM_SPRITE;
      else g.pt.plan = PLAN_PICK_UP_SPRITE;
      g.pt.a28 = 0;
      g.pt.a2c = 0;
    } else g.pt.plan = PLAN_BRING_SPRITE_TO_SPRITE;
    return;
  }
  if (g.status === 3) {
    if (g.f3C < 2) { b.gm.activeGoalToken().status = 0; b.gm.updateGoals(); } else g.status = 5;
  } else if (g.status === 4) g.status = 5;
}

// -- plans ------------------------------------------------------------------------------------------

// PlanReactToSound::Execute 0x00502B60 (plan 0x48; a28 the UAction)
export function planReactToSound(b, pt) {
  const before = pt.plan;
  if (pt.status === 0) {
    pt.status = 1;
    pt.f50 = rand2(b, 5, 0xC);
    b.eyesWideOpen();
    const r = b.getSpriteRotation1(b.sprite);
    if (Math.abs(r) > 0x5F && crand(b.rng, 100) < 0x46) { b.gm.setupGoToStep(pt, 8); return; }
  }
  let n = pt.ticks14 + 1;
  if (b.voice.length) n = cDiv(b.frame() - b.voice[0].frame, 14);
  pt.f58 -= 1;
  const s = pt.step;
  if (s === 0) {
    b.lookAtUserEarCock();
    b.playUAction4(pt.a28, 1, pt.sp1, pt.sp2, 1);
  } else if (s === 4) {
    rewardAndSucceed(b);
    return;
  } else if (s === 8) {
    b.lookAtUser();
    if (crand(b.rng, 100) < 0x32) {
      const rot = b.getSpriteRotation1(b.sprite) < 0 ? rand2(b, -0x40, 0) : rand2(b, 0, 0x40);
      b.bounceToRotation1(rot);
    } else b.playUAction4(0x23, 1, pt.sp1, pt.sp2, 1);
  } else if (s === 10) {
    b.gm.setupGoToStep(pt, 0);
    return;
  }
  if (before !== pt.plan) return;
  if (cRem(pt.step, 4) === 1 && n > 7) { b.gm.planFailure(); return; }
  planTail(b, pt, before);
}

export const STATES = {};
export const PLANS = { [PLAN_REACT_TO_SOUND]: planReactToSound };
export const GOAL_EXECUTES = {
  [GOAL_REACT_TO_SOUND]: goalReactToSoundExecute,
  [GOAL_REACT_TO_YES_NO]: goalReactToYesNoExecute,
  [GOAL_BRING_SPRITE_TO_SPRITE]: goalBringSpriteToSpriteExecute,
};

export function installGoalVoice(cls, registries = {}) {
  const proto = cls.prototype;
  const src = VoiceMixin.prototype;
  for (const k of Object.getOwnPropertyNames(src)) {
    if (k === 'constructor') continue;
    if (OVERRIDES.includes(k) || !(k in proto)) Object.defineProperty(proto, k, Object.getOwnPropertyDescriptor(src, k));
  }
  const { STATES: st, PLANS: pl, GOAL_EXECUTES: ge } = registries;
  if (st) Object.assign(st, STATES);
  if (pl) Object.assign(pl, PLANS);
  if (ge) Object.assign(ge, GOAL_EXECUTES);
}
