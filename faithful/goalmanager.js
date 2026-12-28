// GoalManager (pet +0x3D54) and the pet-side goal generation: The 10 stack slots never move: CopyGoal / DeleteGoal copy
// fields, so a token reference held across a call aliases as the original's pointers do.

export const EMPTY_SPRITE = null;    // g_EmptySprite (merged with NULL)
export const NUM_SLOTS = 10;

const GOAL_ACT_NEGLECTED = 0x00, GOAL_CARRY_PET = 0x0A, GOAL_EAT = 0x18, GOAL_ENTER_PET_DOOR = 0x1A;
const GOAL_GO_TO_SPRITE = 0x23, GOAL_GREET_USER = 0x25, GOAL_INVESTIGATE_SPRITE = 0x30;
const GOAL_LOOK_AROUND_AT_TOYS = 0x34, GOAL_PAUSE = 0x45, GOAL_RUN_AWAY_FROM_SPRITE = 0x52;
const GOAL_SLEEP = 0x57, GOAL_SLEEP_TOGETHER = 0x58, GOAL_SLEEP_WALK = 0x59, GOAL_SS_BRING_PROP = 0x5F;
const GOAL_STALK_ATTACK_SPRITE = 0x61, GOAL_SUCKLE_SPRITE = 0x63, GOAL_TUG_ON_SPRITE = 0x68;
const SECONDS_TO_DAYS = 1.1574074074074073e-05;
const ATTITUDE_SLOPE = 0.02;
const DETACH_ALL = 0x29A;

// Goal object bytes +0x14..+0x1B per registry id
export const GOAL_BYTES = [
  [0, 0, 1, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0, 0, 0], [1, 1, 1, 0, 0, 0, 0, 0], [0, 0, 1, 0, 0, 1, 0, 0],
  [1, 1, 1, 0, 0, 1, 0, 0], [0, 0, 1, 1, 0, 0, 0, 0], [1, 1, 1, 0, 0, 1, 0, 0], [1, 0, 1, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0], [0, 0, 1, 0, 0, 0, 0, 0], [1, 0, 1, 1, 0, 1, 0, 0], [1, 0, 1, 0, 0, 0, 0, 0],
  [0, 0, 1, 0, 0, 0, 0, 0], [1, 0, 1, 0, 0, 0, 0, 0], [1, 0, 1, 0, 0, 0, 0, 0], [0, 0, 1, 0, 0, 0, 0, 0],
  [1, 0, 1, 0, 0, 0, 0, 0], [0, 0, 1, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0, 0, 0], [1, 0, 1, 0, 0, 1, 0, 1],
  [1, 1, 1, 0, 0, 1, 0, 0], [0, 0, 1, 0, 0, 0, 1, 0], [1, 0, 1, 0, 0, 0, 0, 0], [0, 0, 1, 0, 0, 0, 0, 0],
  [0, 0, 1, 0, 0, 1, 0, 1], [0, 0, 0, 0, 0, 0, 0, 0], [0, 0, 1, 1, 0, 0, 0, 0], [0, 0, 1, 0, 0, 0, 0, 0],
  [0, 0, 1, 0, 0, 0, 0, 1], [0, 0, 1, 0, 0, 0, 0, 1], [0, 0, 1, 0, 0, 1, 0, 0], [1, 1, 1, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0], [0, 0, 1, 0, 0, 0, 0, 0], [1, 1, 1, 1, 0, 1, 0, 1], [0, 0, 1, 0, 0, 0, 0, 0],
  [0, 0, 1, 1, 0, 1, 0, 1], [0, 0, 1, 1, 0, 0, 0, 0], [0, 0, 1, 0, 0, 1, 0, 0], [0, 0, 1, 0, 0, 1, 0, 0],
  [1, 1, 1, 0, 0, 1, 0, 0], [0, 0, 0, 0, 0, 0, 0, 0], [0, 0, 1, 0, 0, 0, 0, 0], [0, 0, 1, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 1, 0, 1], [1, 1, 1, 0, 0, 1, 0, 1], [0, 0, 1, 0, 0, 0, 0, 0], [0, 0, 1, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0], [0, 0, 1, 0, 0, 0, 0, 0], [1, 1, 1, 0, 0, 1, 0, 0], [0, 0, 1, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0], [0, 0, 1, 0, 0, 1, 0, 0], [1, 1, 1, 0, 0, 1, 0, 0], [0, 0, 1, 1, 0, 0, 0, 0],
  [0, 0, 1, 0, 0, 0, 0, 0], [1, 1, 1, 1, 0, 0, 0, 0], [0, 0, 1, 0, 0, 0, 0, 0], [1, 0, 1, 0, 0, 1, 0, 0],
  [1, 0, 1, 0, 0, 1, 0, 0], [1, 0, 1, 0, 0, 0, 0, 0], [0, 0, 1, 0, 0, 0, 0, 0], [0, 0, 1, 0, 0, 1, 0, 0],
  [1, 0, 1, 0, 0, 0, 1, 0], [1, 1, 1, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0, 0, 0], [1, 0, 0, 0, 0, 1, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0, 0, 0], [1, 0, 1, 0, 0, 0, 0, 0], [0, 0, 1, 0, 0, 0, 0, 1],
  [1, 1, 1, 1, 0, 0, 0, 0], [0, 0, 1, 0, 0, 1, 0, 0], [0, 0, 1, 0, 0, 0, 0, 1], [1, 0, 1, 0, 0, 1, 0, 0],
  [0, 0, 1, 0, 0, 0, 0, 0], [0, 0, 1, 0, 0, 0, 0, 0], [0, 0, 1, 0, 0, 0, 0, 0], [0, 0, 1, 0, 0, 0, 0, 0],
  [0, 0, 1, 0, 0, 0, 0, 0], [1, 0, 1, 0, 0, 0, 0, 0], [0, 0, 1, 0, 0, 0, 0, 0], [1, 0, 1, 0, 0, 0, 0, 0],
  [0, 0, 1, 0, 0, 0, 0, 0], [1, 1, 1, 0, 0, 0, 0, 0], [0, 0, 1, 1, 0, 0, 0, 0], [0, 0, 1, 0, 0, 1, 0, 1],
  [0, 0, 1, 0, 0, 0, 0, 0], [0, 0, 1, 1, 0, 0, 0, 0], [1, 1, 1, 0, 0, 1, 0, 1], [0, 0, 1, 0, 0, 0, 0, 1],
  [0, 0, 1, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0, 0, 0], [1, 0, 1, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 1, 0, 0],
  [0, 0, 0, 0, 0, 1, 0, 1], [0, 0, 1, 0, 0, 0, 0, 0], [1, 0, 1, 0, 0, 0, 0, 0], [0, 0, 1, 0, 0, 1, 1, 1],
  [0, 0, 1, 0, 0, 0, 0, 0], [0, 0, 1, 0, 0, 0, 0, 0], [1, 0, 1, 0, 0, 0, 0, 0], [0, 0, 1, 0, 0, 0, 0, 0],
  [1, 0, 1, 0, 0, 0, 0, 0], [0, 0, 1, 0, 0, 0, 0, 1], [0, 0, 1, 0, 0, 0, 0, 1], [0, 0, 1, 0, 0, 0, 0, 1],
  [1, 0, 1, 0, 0, 0, 0, 0],
];

export const cDiv = (a, b) => Math.trunc(a / b);
export const cRem = (a, b) => a - b * cDiv(a, b);
const isEmpty = (sp) => sp === null || sp === EMPTY_SPRITE;
// AlpoSprite::percentChance 0x00520D10
export const percentChance = (pet, n) => ((pet.rng.rand() >> 2) % 100) < n;
// rand2 0x0046C0E0
export function rand2(pet, lo, hi) {
  if (hi - lo <= 0) return lo;
  return lo + ((pet.rng.rand() >> 2) % (hi - lo + 1));
}
const ev = (pet, ...a) => { if (pet && pet.ev) pet.ev(...a); };

// The NULL of an XTSmartPtr<AlpoSprite>, where a pointer is compared with others or stored
export const NULL = Object.freeze({ toString: () => 'NULL' });
// What a lookup returned (NULL when nothing was found), to be stored in a token
export const nullIfNone = (sp) => ((sp ?? null) === null ? NULL : sp);

// InteractionToken's two XTSmartPtr<AlpoSprite>. sp1 / sp2 read null for NULL and for g_EmptySprite alike, as
// the callees take them; sp1Null / sp2Null say which of the two it is. Storing NULL makes a NULL, storing null
// g_EmptySprite; p1 / p2 are the pointers as they are, for the places that compare them
export class SpritePair {
  constructor() { this._sp1 = null; this._sp2 = null; this.sp1Null = true; this.sp2Null = true; }
  get sp1() { return this._sp1; }
  set sp1(sp) { this.sp1Null = sp === NULL; this._sp1 = sp === NULL ? null : sp; }
  get sp2() { return this._sp2; }
  set sp2(sp) { this.sp2Null = sp === NULL; this._sp2 = sp === NULL ? null : sp; }
  get p1() { return this.sp1Null ? NULL : this._sp1; }
  get p2() { return this.sp2Null ? NULL : this._sp2; }
  // Both pointers as they are (XTSmartPtr::operator= 0x00491100)
  copySprites(o) { this._sp1 = o._sp1; this._sp2 = o._sp2; this.sp1Null = o.sp1Null; this.sp2Null = o.sp2Null; }
  // sp was freed: XTSmartPtr<AlpoSprite>::vf00 0x004910D0 stores NULL
  forgetSprite(sp) { if (this._sp1 === sp) this.sp1 = NULL; if (this._sp2 === sp) this.sp2 = NULL; }
}

const PT_SCRATCH = [0x50, 0x54, 0x58, 0x5C, 0x60, 0x64, 0x68, 0x6C, 0x6D, 0x6E];
for (let o = 0x70; o < 0xC0; o += 4) PT_SCRATCH.push(o);
const SCRATCH_NAMES = PT_SCRATCH.map((o) => `f${o.toString(16).toUpperCase()}`);

// PlanToken (vtable 0x0059A974; GoalToken +0x40)
export class PlanToken extends SpritePair {
  constructor() {
    super();                                           // both NULL
    this.plan = -1;
    this.a28 = -1; this.a2c = -1; this.a30 = -1;
    this.ledge1 = null; this.ledge2 = null;
    this.internalInitialize();
  }

  // InternalInitialize 0x004B7540
  internalInitialize() {
    this.status = 0; this.step = -1;
    this.ticks14 = 0; this.stepTicks14 = 0; this.ticks = 0; this.stepTicks = 0;
    this.goto = -1;
    for (const n of SCRATCH_NAMES) this[n] = 0;
    this.ledge1 = null; this.ledge2 = null;
    this.fE0 = -1; this.sp3 = null;
  }

  // Initialize 0x004B76F0
  initialize() {
    this.plan = -1; this.sp1 = NULL; this.sp2 = NULL;
    this.a28 = -1; this.a2c = -1; this.a30 = -1;
    this.internalInitialize();
  }

  // operator= 0x004B7770 (the Ledge pointers are not copied)
  assign(o) {
    this.plan = o.plan; this.copySprites(o);
    this.a28 = o.a28; this.a2c = o.a2c; this.a30 = o.a30;
    this.status = o.status; this.step = o.step;
    this.ticks14 = o.ticks14; this.stepTicks14 = o.stepTicks14; this.ticks = o.ticks; this.stepTicks = o.stepTicks;
    this.goto = o.goto;
    for (const n of SCRATCH_NAMES) this[n] = o[n];
    this.fE0 = o.fE0; this.sp3 = o.sp3;
    return this;
  }
}

// GoalToken (vtable 0x0059A980)
export class GoalToken extends SpritePair {
  constructor(goal = -1, priority = 0, sp1 = null, sp2 = null, a28 = -1, a2c = -1, a30 = -1) {
    super();
    this.goal = goal; this.sp1 = sp1; this.sp2 = sp2;
    this.a28 = a28; this.a2c = a2c; this.a30 = a30;
    this.status = 0; this.priority = priority; this.f3C = 0;
    this.pt = new PlanToken();
    this.f134 = 0; this.f138 = 0; this.f139 = 0; this.f13C = 0;
  }

  static fromRequest(r) {
    const t = new GoalToken(r.goal, 0, r.p1, r.p2, r.a28, r.a2c, r.a30);
    t.priority = r.priority;
    return t;
  }

  // Initialize 0x004B7F10 (+0x139 left alone)
  initialize() {
    this.goal = -1; this.sp1 = NULL; this.sp2 = NULL;
    this.a28 = -1; this.a2c = -1; this.a30 = -1;
    this.priority = 0; this.status = 0; this.f3C = 0; this.f134 = 0; this.f138 = 0; this.f13C = 0;
    this.pt.initialize();
  }

  // operator= 0x004B7FD0 (all but +0x139)
  assign(o) {
    this.goal = o.goal; this.copySprites(o);
    this.a28 = o.a28; this.a2c = o.a2c; this.a30 = o.a30;
    this.status = o.status; this.priority = o.priority; this.f3C = o.f3C;
    this.pt.assign(o.pt);
    this.f134 = o.f134; this.f138 = o.f138; this.f13C = o.f13C;
    return this;
  }
}

export class GoalRequestToken extends SpritePair {
  constructor(weight = -1, goal = -1, priority = 0, sp1 = null, sp2 = null, a28 = -1, a2c = -1, a30 = -1) {
    super();
    Object.assign(this, { goal, sp1, sp2, a28, a2c, a30, weight, priority });
  }
}

export class GoalEntry {
  constructor(index, name, bytes = [0, 0, 1, 0, 0, 0, 0, 0], filter = null, execute = null) {
    this.index = index; this.name = name; this.b = bytes;
    this.f15 = bytes[1]; this.f16 = bytes[2]; this.f17 = bytes[3];
    this.filterFn = filter; this.executeFn = execute;
  }
  filter(pet, context, event, sp1, sp2) { return this.filterFn ? this.filterFn(pet, context, event, sp1, sp2) : null; }
  execute(pet, token) {
    if (!this.executeFn) { ev(pet, 'goal.unported', this.index, this.name); return; }
    this.executeFn(pet, token);
  }
}

export class PlanEntry {
  constructor(index, name, execute = null) { this.index = index; this.name = name; this.executeFn = execute; }
  execute(pet, pt) {
    if (!this.executeFn) { ev(pet, 'plan.unported', this.index, this.name); return; }
    this.executeFn(pet, pt);
  }
}

export class Registry {
  constructor(goals, plans) { this.goals = goals; this.plans = plans; }
  goalCount() { return this.goals.length; }
  goal(i) { return i >= 0 && i < this.goals.length ? this.goals[i] : null; }
}

export const N_EXE_GOALS = 109;   // the goals SBehaviorRegistry::Initialize 0x004A85D0 registers

// SBehaviorRegistry::RegisterGoal 0x004A87F0 for a goal a DLL registers at run time (same fourcc
// +0x24 and class word +0x28 -> its index, else appended).  The run keeps them (run.dllGoals).
// The exe's 109 goals first, then the areas' (areagoals.js) and the toys' in run order.  `filter`: the
// Goal's vslot 0xC (null: Goal::Filter 0x004B8690, 0).
// The run's list of DLL-registered goals / plans / states: in a session's run.statics (shared by its
// areas, as the original's one global registry), else the run's own.
export function regList(run, key) {
  if (!run) return [];
  const d = run.statics && typeof run.statics === 'object' ? run.statics : run;
  if (!d[key]) d[key] = [];
  return d[key];
}

export function registerGoal(run, fourcc, cls, name, bytes, execute, filter = null) {
  const lst = regList(run, 'dllGoals');
  for (let i = 0; i < lst.length; i++) {
    if (lst[i].fourcc === fourcc && lst[i].cls === cls) return N_EXE_GOALS + i;
  }
  lst.push({ fourcc, cls, name, bytes, execute, filter });
  return N_EXE_GOALS + lst.length - 1;
}

export const N_EXE_PLANS = 111;    // the plans SBehaviorRegistry::Initialize registers
export const N_EXE_STATES = 86;    // and its states

// SBehaviorRegistry::RegisterPlan 0x004A88C0: same +0x10 fourcc and +8 name -> its index, else
// appended (run.dllPlans).
export function registerPlan(run, fourcc, name, execute) {
  const lst = regList(run, 'dllPlans');
  for (let i = 0; i < lst.length; i++) if (lst[i].fourcc === fourcc && lst[i].name === name) return N_EXE_PLANS + i;
  lst.push({ fourcc, name, execute });
  return N_EXE_PLANS + lst.length - 1;
}

// SBehaviorRegistry::RegisterState 0x004A8990: same +0x10 class short and +0xC fourcc -> its
// index, else appended (run.dllStates; petbrain.js Brain.dispatch runs an id >= 86 from there).
export function registerState(run, cls, fourcc, name, execute) {
  const lst = regList(run, 'dllStates');
  for (let i = 0; i < lst.length; i++) if (lst[i].cls === cls && lst[i].fourcc === fourcc) return N_EXE_STATES + i;
  lst.push({ cls, fourcc, name, execute });
  return N_EXE_STATES + lst.length - 1;
}

// s_registeredStates[idx] for a DLL-registered state (null: not registered).
export function dllState(run, idx) {
  const lst = regList(run, 'dllStates'), k = idx - N_EXE_STATES;
  return k >= 0 && k < lst.length ? lst[k] : null;
}

// Give a pet's registry the run's DLL-registered goals (with their Filter) and plans.
export function extendRegistry(reg, run) {
  if (!run || reg.goals.length < N_EXE_GOALS) return;    // (the self-tests' fake registries)
  regList(run, 'dllGoals').forEach((e, i) => {
    const idx = N_EXE_GOALS + i;
    if (idx >= reg.goals.length) reg.goals.push(new GoalEntry(idx, e.name, e.bytes, e.filter ?? null, e.execute));
  });
  if (reg.plans.length >= N_EXE_PLANS) {
    regList(run, 'dllPlans').forEach((e, i) => {
      const idx = N_EXE_PLANS + i;
      if (idx >= reg.plans.length) reg.plans.push(new PlanEntry(idx, e.name, e.execute));
    });
  }
}

const petRun = (pet) => pet?.pet?.run ?? null;

function callFilter(entry, pet, context, event, sp1, sp2) {
  const r = entry.filter(pet, context, event, sp1, sp2);
  if (r === null || r === undefined) return [0, 0, sp1, sp2, -1, -1, -1];
  if (r.length === 2) return [r[0], r[1], sp1, sp2, -1, -1, -1];
  return r;
}

export class GoalManager {
  constructor(registry, clock = () => Math.floor(Date.now() / 1000), trace = null) {
    this.registry = registry;
    this.clock = clock;
    this.trace = trace;
    this.todo = [];
    this.pet = null;
    this.goals = Array.from({ length: NUM_SLOTS }, () => new GoalToken());
    this.processing = false;
    this.saved = new GoalToken();
    this.savedTime = this.clock();
    this.history = [];
  }

  log(s) { if (this.trace) this.trace(s); }

  // InitGoalManager 0x004B8C40
  initGoalManager(pet) { this.pet = pet; this.printOutGoals(); }

  // GetCurrentGoalOf 0x004B9310
  getCurrentGoalOf(goal, sp1, sp2, minPriority) {
    if (goal === -1 && minPriority === 0 && isEmpty(sp1) && isEmpty(sp2)) return null;
    for (const s of this.goals) {
      if ((s.sp1 === sp1 || isEmpty(sp1)) && (s.sp2 === sp2 || isEmpty(sp2))
          && (s.goal === goal || goal === -1) && s.priority >= minPriority) return s;
    }
    return null;
  }

  // GetActiveGoalToken 0x004B93A0
  activeGoalToken() { return this.goals[0]; }

  // AddGoal 0x004B8EF0
  addGoal(tok) {
    const pet = this.pet;
    let replaced = false;
    if (areWeAsleep(pet) && tok.priority !== 100) return;
    let prio = tok.priority;
    if (prio === 0) return;
    for (const s of this.goals) if (s.goal === tok.goal && s.p1 === tok.p1 && s.priority >= prio) return;
    prio = filterGoal(pet, tok.goal, prio, tok.p1, tok.p2);
    for (let i = 0; i < NUM_SLOTS; i++) {
      const s = this.goals[i];
      if (s.goal === tok.goal && s.p1 === tok.p1 && s.goal !== GOAL_CARRY_PET) {
        if (s.priority >= prio) return;
        this.deleteGoal(i, false);
      }
    }
    let idx = NUM_SLOTS;
    for (let i = 0; i < NUM_SLOTS; i++) {
      const p = this.goals[i].priority;
      if ((prio >= 0x62 && prio >= p) || prio > p) { idx = i; break; }
    }
    if (idx >= NUM_SLOTS) {
      this.log(`## WARNING: Cannot add goal ${tok.goal}, all other goals are of higher priority`);
      return;
    }
    let s = this.goals[idx];
    if (s.status === 1) {
      s.status = 2;
      const entry = this.registry.goal(s.goal);
      if (entry === null) ev(pet, 'goal.null_registry', s.goal);
      else if (entry.f16) { this.saved.assign(s); this.savedTime = this.clock(); }
    }
    if (idx === 0 && this.goals[0].f138) replaced = true;
    else if (idx <= 8) for (let j = 8; j >= idx; j--) this.copyGoal(j, j + 1);
    this.clearGoal(idx);
    s = this.goals[idx];
    s.goal = tok.goal; s.priority = prio; s.sp1 = tok.sp1; s.sp2 = tok.sp2;
    s.a28 = tok.a28; s.a2c = tok.a2c; s.a30 = tok.a30;
    this.trimGoals(0x32, 2);
    this.trimGoals(0x19, 2);
    this.printOutGoals();
    if (idx !== 0) return;
    cleanUpAfterPreviousGoal(pet);
    if (replaced && maybeAddPauseGoal(pet, this.goals[0].goal)) return;
    this.updateGoals();
  }

  // UpdateGoals 0x004B8C50
  updateGoals() {
    if (!this.processing) return;
    const pet = this.pet;
    const g = this.goals[0];
    if (g.goal === -1) generateNewGoal(pet);
    else if (g.priority === 0x3C || g.priority === 0x32) g.priority = 0x4B;
    if (g.goal !== -1 && pet.f338C > 0 && g.goal !== pet.f3CE8) {
      if (!pet.f3389) { pet.f3388 = 0; pet.f3389 = 1; pet.f3CE8 = -1; }
    }
    if (g.status === 0) {
      g.pt.initialize();
      g.pt.copySprites(g);
      this.setGoalHistory(g.goal, this.clock());
    } else if (g.status === 2) {
      g.status = 1;
      if (g.pt.goto !== -1) g.pt.step = g.pt.goto;
      g.pt.status = 2;
    }
    if (g.status !== 1) { dispatchGoals(pet, g.goal, g); this.printOutGoals(); }
    if (g.status === 0) g.status = 1;
    if (g.status === 5) {
      const old = g.goal;
      this.deleteGoal(0, true);
      maybeAddPauseGoal(pet, old);
      this.updateGoals();
      return;
    }
    if (g.status === 1) this.updatePlan(g.pt);
  }

  setActiveGoalStatus(status) { this.goals[0].status = status; }
  clearGoal(i) { this.goals[i].initialize(); }
  copyGoal(src, dst) { this.goals[dst].assign(this.goals[src]); }

  // DeleteGoal 0x004B9250
  deleteGoal(i, print) {
    while (i < 9) { this.copyGoal(i + 1, i); i++; }
    this.clearGoal(9);
    if (print) this.printOutGoals();
  }

  printOutGoals() {
    if (!this.trace) return;
    const live = this.goals.filter((s) => s.goal !== -1).map((s) => `${s.goal} p${s.priority} s${s.status}`);
    this.trace('    stack: ' + (live.join(' | ') || 'empty'));
  }

  // SetGoalProcessing 0x004B95F0
  setGoalProcessing(on) {
    on = !!on;
    if (on === this.processing) return;
    this.processing = on;
    if (!on) return;
    if (this.goals[0].f138) { this.deleteGoal(0, true); this.updateGoals(); return; }
    if (this.goals[0].goal !== -1) this.setPlanStepStatus(2);
  }

  // DeleteAllGoalsWithSprite 0x004B9640
  deleteAllGoalsWithSprite(sprite, force) {
    if (isEmpty(sprite)) return;
    const pet = this.pet;
    if (pet.isSpriteInContainer1(pet.sprite) && !force) return;
    let i = 0, deleted = 0;
    while (i < NUM_SLOTS) {
      const s = this.goals[i];
      if (s.goal === -1 || deleted > 10) break;
      if (s.sp1 === sprite || s.sp2 === sprite || s.pt.sp1 === sprite || s.pt.sp2 === sprite) {
        this.deleteGoal(i, false); i = -1; deleted++;
      }
      i++;
    }
  }

  // DeleteAllGoalsBeyondIndex 0x004B96C0
  deleteAllGoalsBeyondIndex(index, force) {
    const pet = this.pet;
    if (pet.isSpriteInContainer1(pet.sprite) && !force) return;
    for (let i = 9; i > index; i--) if (this.goals[i].goal !== -1) this.deleteGoal(i, false);
    this.printOutGoals();
  }

  // TrimGoals 0x004B9720 (deletes every other slot from the first match: the original's quirk) [ORIG-BUG OB-13]
  trimGoals(priority, keep) {
    let first = -1, n = 0;
    for (let i = 1; i < NUM_SLOTS; i++) {
      if (this.goals[i].priority === priority) { if (first === -1) first = i; n++; }
    }
    const end = n - keep + first;
    for (let i = first; i < end; i++) this.deleteGoal(i, true);
  }

  getGoalFromHistory(goal) {
    for (const h of this.history) if (h[0] === goal) return h[1];
    return null;
  }
  setGoalHistory(goal, t) {
    for (const h of this.history) if (h[0] === goal) { h[1] = t; return; }
    this.history.push([goal, t]);
  }
  didGoalRecently(goal, seconds) {
    const t = this.getGoalFromHistory(goal);
    if (t === null) return false;
    return Math.trunc(this.clock() - t) < seconds;
  }

  // SearchAndAddGoal 0x004B9940
  searchAndAddGoal(context, event, sp1, sp2, flag) {
    const pet = this.pet;
    const g = getActiveGoal(pet);
    if (g !== null && g.f17) return;
    if (!isEmpty(sp1) && !flag && !pet.doIKnowOfSprite(sp1)) return;
    if (!isEmpty(sp2) && !pet.doIKnowOfSprite(sp2)) return;
    this.newResetToDoList();
    this.searchGoals(context, event, sp1, sp2);
    this.newAddGoalFromToDoList(false);
  }

  // SearchGoals 0x004B9B30
  searchGoals(context, event, sp1, sp2) {
    const pet = this.pet;
    let found = false;
    if (sp1 === pet.sprite) sp1 = EMPTY_SPRITE;
    if (sp2 === pet.sprite) sp2 = EMPTY_SPRITE;
    if (pet !== null) extendRegistry(this.registry, petRun(pet));   // the global registry's DLL goals
    const n = this.registry.goalCount();
    for (let i = 0; i < n; i++) {
      const goal = this.registry.goal(i);
      if (goal === null || pet === null) continue;
      const [w, prio, o1, o2, a, b, c] = callFilter(goal, pet, context, event, sp1, sp2);
      if (w === 0) continue;
      found = true;
      const att = pet.attitudeTowardsGoal(new GoalToken(goal.index, prio, o1, o2, a, b, c));
      const f = Math.trunc((att - 50) * ATTITUDE_SLOPE + 1.0);
      const weight = f * w;
      this.log(`##### ${this.todo.length} Adding ${goal.name} (${weight}) to ToDoList`);
      this.todo.push(new GoalRequestToken(weight, goal.index, prio, o1, o2, a, b, c));
    }
    if (!found) this.log('##### No goals found');
  }

  // NewAlreadyDoingSomethingOnToDoList 0x004B9F50
  newAlreadyDoingSomethingOnToDoList() {
    let result = false;
    for (const r of this.todo) {
      if (r.priority > this.goals[0].priority) return false;
      for (const s of this.goals) {
        if (r.goal === s.goal && r.priority <= s.priority && s.p1 === r.p1 && r.p2 === s.p2) result = true;
      }
    }
    return result;
  }

  // NewAddGoalFromToDoList 0x004B9FE0
  newAddGoalFromToDoList() {
    const n = this.todo.length;
    if (n === 0) return;
    let s = 0;
    for (const r of this.todo) s += r.weight;
    if (s <= 0) return;
    let r = rand2(this.pet, 0, s);
    let pick = -1;
    for (let j = 0; pick === -1 && j < n; j++) {
      const w = this.todo[j].weight;
      if (r <= w && w !== 0) pick = j; else r -= w;
    }
    if (pick === -1) { ev(this.pet, 'todo.no_pick', s); return; }
    this.addGoal(GoalToken.fromRequest(this.todo[pick]));
    this.log(`#####->Chose goal ${pick}`);
  }

  newResetToDoList() { this.todo = []; }

  // UpdatePlan 0x004BA290
  updatePlan(pt) {
    const oldStep = pt.step;
    pt.ticks += 1; pt.ticks14 = cDiv(pt.ticks, 14);
    pt.stepTicks += 1; pt.stepTicks14 = cDiv(pt.stepTicks, 14);
    const st = pt.status;
    if (st === 0) pt.step = 0;
    else if (st === 2) {
      pt.status = 1;
      if (pt.goto !== -1) { pt.step = pt.goto; pt.stepTicks = 0; pt.stepTicks14 = 0; } else this.moveToPhase(pt, 0);
    } else if (st === 3) this.moveToPhase(pt, 2);
    else if (st === 4) this.moveToPhase(pt, 3);
    else if (st === 5) { this.advanceToNextStep(pt); pt.status = 1; pt.goto = -1; }
    dispatchPlans(this.pet, pt);
    if (cRem(pt.step, 4) === 0) this.moveToPhase(pt, 1);
    if (cDiv(oldStep, 4) + 1 !== cDiv(pt.step, 4) + 1) this.printOutGoals();
  }

  // PlanSuccess 0x004B92B0 / PlanFailure 0x004B92E0
  planSuccess() { cleanUpAfterPreviousGoal(this.pet); this.goals[0].status = 3; this.updateGoals(); }
  planFailure() { cleanUpAfterPreviousGoal(this.pet); this.goals[0].status = 4; this.updateGoals(); }
  // SetPlanStepStatus 0x004B9290
  setPlanStepStatus(status) { this.goals[0].pt.status = status; this.updateGoals(); }
  advanceToNextStep(pt) { pt.step = pt.step - cRem(pt.step, 4) + 4; pt.stepTicks = 0; pt.stepTicks14 = 0; }
  moveToPhase(pt, phase) { pt.step = pt.step - cRem(pt.step, 4) + phase; }
  // SetupGoToStep 0x004BA410
  setupGoToStep(pt, step) {
    if (cDiv(step, 4) + 1 !== cDiv(pt.step, 4) + 1) { pt.stepTicks = 0; pt.stepTicks14 = 0; }
    pt.step = step; pt.status = 2; pt.goto = -1;
    this.updatePlan(pt);
  }
}

// PetSprite::GenerateNewGoal 0x004BCC70
export function generateNewGoal(pet) {
  const gm = pet.gm;
  let shl = pet.shl;
  if (shl !== null && shl.b2B) {
    const prop = pet.myGet1AlpoByAdj(0, 0, 0, 0, 6, -1);
    const cur = gm.activeGoalToken();
    const bringing = cur !== null && cur.goal === GOAL_SS_BRING_PROP;
    let go = true;
    if (prop !== null && !percentChance(pet, 30)) go = false;
    if (go && !bringing) gm.addGoal(new GoalToken(GOAL_SS_BRING_PROP, 0x63, EMPTY_SPRITE, EMPTY_SPRITE, prop === null ? 1 : 0, -1, -1));
  }
  shl = pet.shl;
  if (shl.f274 !== 0 && !(shl !== null && shl.b2B)) {
    const bio7 = pet.getPetBiorhythm2(7);
    if (bio7 >= pet.petzinfo.f1C) {
      const days = Math.trunc((gm.clock() - pet.petzinfo.f44) * SECONDS_TO_DAYS);
      if (days > 0) {
        if (percentChance(pet, cDiv(bio7, 5))) {
          if (pet.amIHostChar()) {
            pet.f4B80 = pet.getAnyOffEdgePoint(gm.pet.sprite);
            pet.targetSpriteVslot38(pet.f4B80[0], pet.f4B80[1]);
            gm.deleteAllGoalsBeyondIndex(-1, false);
            pet.detachSprites(5, DETACH_ALL);
            pet.f4B9A = 1;
            gm.addGoal(new GoalToken(GOAL_GO_TO_SPRITE, 0x63, pet.f4AF0, EMPTY_SPRITE, pet.f3E08, -1, -1));
          } else {
            gm.addGoal(new GoalToken(GOAL_ENTER_PET_DOOR, 0x63, EMPTY_SPRITE, EMPTY_SPRITE));
          }
        } else {
          gm.addGoal(new GoalToken(GOAL_ACT_NEGLECTED, 0x63, EMPTY_SPRITE, EMPTY_SPRITE));
        }
      }
    }
  }
  if (pet.shl.f274 === 0 && percentChance(pet, 3) && pet.shl.f4D8 === 0) {
    gm.addGoal(new GoalToken(GOAL_ENTER_PET_DOOR, 0x62, EMPTY_SPRITE, EMPTY_SPRITE));
  }
  if (pet.f4904 !== -1 && pet.f3EF8 !== 0 && pet.f3E20 < 0x46) {
    const dep = nullIfNone(pet.findPetByDependentId(pet.f4904));
    gm.addGoal(new GoalToken(GOAL_CARRY_PET, 0x63, EMPTY_SPRITE, dep, 1, -1, -1));
    return;
  }
  const g = getActiveGoal(pet);
  if (g !== null && g.f17) return;
  let context;
  if (percentChance(pet, 50)) context = 3;
  else context = gm.goals[0].goal !== -1 ? 2 : 3;
  gm.searchAndAddGoal(context, -1, EMPTY_SPRITE, EMPTY_SPRITE, false);
}

// PetSprite::MaybeAddPauseGoal 0x004EFD10
export function maybeAddPauseGoal(pet, oldGoal) {
  const gm = pet.gm;
  if (oldGoal === GOAL_PAUSE || oldGoal === GOAL_LOOK_AROUND_AT_TOYS) return false;
  if (pet.newborn) return false;
  const g = getActiveGoal(pet);
  if (g !== null && g.f17) return false;
  if (pet.f3310 !== pet.mapFromUBall(3)) pet.detachSprites(-1, DETACH_ALL);
  const tok = gm.activeGoalToken();
  const cursor = pet.cursorSprite, grab = pet.userGrabSprite;
  let near;
  if (tok.sp1 === cursor || tok.sp2 === cursor) near = true;
  else if (grab !== null && pet.getDistanceToSprite1(grab) < pet.f3E08 * 2) near = true;
  else near = false;
  if (tok.priority >= 0x62) return false;
  const gid = tok.goal;
  if (gid !== -1) {
    const e = gm.registry.goal(gid);
    if (e === null) ev(pet, 'goal.null_registry', gid);
    else if (e.f15) return false;
  }
  if ([GOAL_GREET_USER, GOAL_RUN_AWAY_FROM_SPRITE, GOAL_SUCKLE_SPRITE, GOAL_TUG_ON_SPRITE,
    GOAL_STALK_ATTACK_SPRITE].includes(gid)) return false;
  if (near && percentChance(pet, 90)) return false;
  if (percentChance(pet, 20)) {
    gm.addGoal(new GoalToken(GOAL_LOOK_AROUND_AT_TOYS, 0x4B, EMPTY_SPRITE, EMPTY_SPRITE));
    return true;
  }
  gm.addGoal(new GoalToken(GOAL_PAUSE, 0x63, EMPTY_SPRITE, EMPTY_SPRITE));
  return true;
}

// PetSprite::CleanUpAfterPreviousGoal 0x004F0130
export function cleanUpAfterPreviousGoal(pet) {
  pet.f3B8C = null; pet.f3B90 = -1; pet.f3F08 = null;
  if (pet.f3EF8 !== 0 && pet.f4904 === -1 && pet.f3E20 < 0x8C) pet.detachSprites(-1, DETACH_ALL);
}

// PetSprite::FilterGoal 0x004BD4C0 -> the new priority
export function filterGoal(pet, goal, priority, sp1, sp2) {
  if (priority !== 0x4B) return priority;
  const gm = pet.gm;
  for (const s of gm.goals) {
    if (s.p1 === sp1 && s.p2 === sp2 && s.goal === goal && s.priority < 0x4B) { s.f13C += 1; break; }
  }
  // NULL when the hand is empty, which is not a goal's g_EmptySprite (0x004BD56E, 0x004BD58C)
  const held = nullIfNone(pet.getWhatThisSpriteIsHolding1(pet.cursorSprite));
  for (let idx = 0; idx < NUM_SLOTS; idx++) {
    const s = gm.goals[idx];
    if (s.priority !== 0x4B) continue;
    const eatLike = goal === GOAL_EAT || goal === GOAL_INVESTIGATE_SPRITE;
    let demote;
    if (held === sp1) demote = true;
    else if (sp1 === EMPTY_SPRITE && sp2 === pet.cursorSprite && s.p1 !== held) demote = true;
    else if (eatLike) { priority = 0x32; demote = false; } else demote = true;
    if (demote) {
      s.priority = 0x3C;
      for (let j = idx + 1; j < NUM_SLOTS; j++) if (gm.goals[j].priority === 0x3C) gm.goals[j].priority = 0x32;
    }
  }
  return priority;
}

// PetSprite::DispatchGoals 0x004EFCD0
export function dispatchGoals(pet, goal, token) {
  const reg = pet.gm.registry;
  if (goal >= reg.goalCount()) extendRegistry(reg, petRun(pet));
  if (!(goal >= 0 && goal < reg.goalCount())) { ev(pet, 'goal.dispatch_out_of_range', goal); return; }
  const entry = reg.goals[goal];
  if (entry !== null) entry.execute(pet, token);
}

// PetSprite::DispatchPlans 0x0050B130
export function dispatchPlans(pet, pt) {
  const reg = pet.gm.registry;
  if (pt.plan >= reg.plans.length) extendRegistry(reg, petRun(pet));
  if (!(pt.plan >= 0 && pt.plan < reg.plans.length)) { ev(pet, 'plan.dispatch_out_of_range', pt.plan); return; }
  const entry = reg.plans[pt.plan];
  if (entry !== null) entry.execute(pet, pt);
}

// PetSprite::AreWeAsleep 0x0051B4B0
export function areWeAsleep(pet) {
  const t = pet.gm.activeGoalToken();
  if ((t.goal === GOAL_SLEEP || t.goal === GOAL_SLEEP_TOGETHER) && t.a28 === 1) return true;
  return t.goal === GOAL_SLEEP_WALK;
}

// PetSprite::GetActiveGoal 0x0051B400
export function getActiveGoal(pet) { return pet.gm.registry.goal(pet.gm.activeGoalToken().goal); }
