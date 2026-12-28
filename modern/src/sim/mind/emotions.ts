// What a pet feels about others. Something that happens leaves a feeling, which fades by one every
// half a second; while it is strong it makes the pet do things.
import { petDraws, type Brain } from './brain';
import { Bond } from './feelings';
import { GoalToken } from './goal-tokens';
import type { Thing } from './sprites';
import { ANY_WAY, Emotion, Event, Goal, Need, Occasion, Priority, Show, Species, State, Trait } from './words';

/** One feeling: about sp1, because of sp2. */
export class EmotionToken {
  /** felt: 1 once the pet has taken it in. value: how strong it is, 0..100. */
  constructor(public id = -1, public sp1: Thing = null, public sp2: Thing = null, public felt = 0, public value = 0) {}
}

const LIMIT = 30;
/** Frames before the first look at them, and from one to the next. */
const FIRST = 28, EVERY = 14;

export class EmotionManager {
  /** The oldest first. */
  readonly tokens: EmotionToken[] = [];
  private countdown = FIRST;
  private pet!: Brain;

  initEmotions(pet: Brain): void {
    this.pet = pet;
    this.countdown = FIRST;
    this.tokens.length = 0;
  }

  updateEmotions(): void {
    if (--this.countdown > 0) return;
    this.countdown = EVERY;
    for (let i = 0; i < this.tokens.length; i++) {
      const t = this.tokens[i]!;
      if (t.value <= 0) this.tokens.splice(i, 1);            // (the one after it waits for the next time)
      else feel(this.pet, t);
    }
  }

  /** Feels something; the same feeling again only makes it as strong as the new one. */
  addEmotion({ id, sp1, sp2, value }: EmotionToken): void {
    const same = this.tokens.find((t) => t.id === id && t.sp1 === sp1 && t.sp2 === sp2);
    if (same) same.value = Math.max(same.value, value);
    else if (this.tokens.length < LIMIT && this.pet.sm.cur !== State.onLedge) this.tokens.push(new EmotionToken(id, sp1, sp2, 0, value));
  }

  deleteAllEmotionsWithSprite(gone: Thing): void {
    for (let i = this.tokens.length - 1; i >= 0; i--) if (this.tokens[i]!.sp1 === gone || this.tokens[i]!.sp2 === gone) this.tokens.splice(i, 1);
  }

  getEmotionValueTowardsSprite(emotion: number, about: Thing): number { return this.tokens.find((t) => t.id === emotion && t.sp1 === about)?.value ?? 0; }

  /** How it feels by and large, 0..100: 50, more for all there is of a feeling and less for all of its opposite. */
  overall(emotion: number): number {
    if (emotion < 1 || emotion > 10) return 0;
    const odd = emotion % 2 ? emotion : emotion - 1;
    let balance = 50;
    for (const t of this.tokens) balance += t.id === odd ? t.value : t.id === odd + 1 ? -t.value : 0;
    balance = Math.max(0, Math.min(100, balance));
    return emotion === odd ? balance : 100 - balance;
  }
}

/** From this strength on a new feeling makes it forget whatever it was up to with those it is about. */
const STRONG = 75, STRONG_CRAVING = 90;
const DAY = 86400;

/** One feeling at work; it fades by one. */
function feel(b: Brain, t: EmotionToken): void {
  if (b.sm.cur === State.onLedge || Math.trunc(b.timeNow() - b.numbSince) < 5) return;
  const act = ACTS[t.id];
  if (!act) return;
  if (!t.felt) {
    t.felt = 1;
    if (t.value > (t.id === Emotion.craving ? STRONG_CRAVING : STRONG)) for (const about of [t.sp1, t.sp2]) b.gm.deleteAllGoalsWithSprite(about, false);
  }
  if (act(b, t) !== 'stays') t.value--;
}

const busyWith = (b: Brain, goal: number, sp1: Thing, sp2: Thing = null): boolean => b.gm.getCurrentGoalOf(goal, sp1, sp2, 0) !== null;
/** Shows it, unless it does so already: `how`, a Show; the last two numbers are the goal's own. */
function show(b: Brain, { sp1, sp2 }: EmotionToken, how: number, order2: number, order3: number): void {
  if (!busyWith(b, Goal.Emotional, sp1)) b.gm.addGoal(new GoalToken(Goal.Emotional, Priority.urgent, sp1, sp2, how, order2, order3));
}

const ACTS: Record<number, (b: Brain, t: EmotionToken) => 'stays' | void> = {
  [Emotion.happy]: () => {},
  [Emotion.sad]: () => {},
  [Emotion.angry]: (b, t) => { if (t.value >= 90) show(b, t, Show.growl, 1, 1); },
  [Emotion.craving]: (b, t) => {
    if (t.value > 85 && !busyWith(b, -1, t.sp1) && !busyWith(b, -1, null, t.sp2)) b.gm.searchAndAddGoal(Occasion.event, Event.offered, t.sp1, t.sp2, false);
  },
  [Emotion.afraid]: fear,
  [Emotion.jealous]: (b, t) => {
    if (t.value !== 100 || busyWith(b, Goal.Emotional, t.sp1)) return;
    const between = b.sensorRelationship(t.sp1);
    show(b, t, between.bond === Bond.enemies ? Show.growl : Show.hurt, 1, between.liking === 0 ? 1 : 0);
  },
  [Emotion.ashamed]: (b, t) => { if (t.value === 100 && b.adjSpecies === Species.dog) show(b, t, Show.shame, 1, 0); },
};

function fear(b: Brain, t: EmotionToken): 'stays' | void {
  if (t.value <= STRONG) return;
  const { gm, shl, petzinfo } = b, add = (goal: number, priority: number, about: Thing = null, order = -1): void => gm.addGoal(new GoalToken(goal, priority, about, null, order));
  // for one that has been neglected for days this is the last straw: it leaves
  if (shl.place !== 0 && !shl.screenSaver && b.getPetBiorhythm2(Need.neglect) >= petzinfo.sulksAt && b.timeNow() - petzinfo.aloneSince >= DAY) {
    if (!b.amIHostChar()) add(Goal.EnterPetDoor, Priority.must);
    else {
      b.place = b.getAnyOffEdgePoint(b.sprite);
      b.setDockSpot(...b.place);
      gm.deleteAllGoalsBeyondIndex(-1, false);
      b.detachSprites(5, ANY_WAY);
      b.notedToo = 1;
      add(Goal.GoToSprite, Priority.must, b.dockSpot, b.reach);
    }
    return 'stays';
  }
  if (petDraws(b, 'fear').percent(b.mapTraitToRange(Trait.insanity, 0, 100))) {
    if (!busyWith(b, Goal.Insanity, null)) add(Goal.Insanity, Priority.must);
    return;
  }
  // the bold let it come close first, but not when they are really scared
  if (t.value <= 85 && b.getDistanceToSprite1(t.sp1) >= b.mapTraitToRange(Trait.confidence, 5, 1) * b.reach) return;
  const panic = t.value === 100;
  if (!busyWith(b, Goal.RunAwayFromSprite, t.sp1)) add(Goal.RunAwayFromSprite, panic ? Priority.must : Priority.urgent, t.sp1, panic ? 1 : 0);
}
