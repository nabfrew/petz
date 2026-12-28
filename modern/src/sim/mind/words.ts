// The words of a pet's mind: names for the numbers that goals, needs, traits, events and the like go
// by. The faithful version's modules use the same numbers, bare.

/** What a pet can be up to. The numbers are the places in the goal registry; scenes and toys add their own after these. */
export const Goal = {
  ActNeglected: 0, AdoptionKitFaceoff: 1, AdultAndChildTogether: 2, AffectionToCursor: 3, BattEyes: 4, BeOnLedge: 5, BondWithBuddy: 6,
  BringSpriteToSprite: 7, BringToyInShame: 8, BurySprite: 9, CarryPet: 10, CatFight: 11, CatNap: 12, ChaseFlirt: 13, ChaseSprite: 14,
  ChewOnSprite: 15, CircleTogether: 16, ClimbWall: 17, Clothed: 18, ComfortPet: 19, DealWithEnemy: 20, DefendMe: 21, DefendToy: 22,
  DigUpSprite: 23, Eat: 24, Emotional: 25, EnterPetDoor: 26, ExploreOceanWaves: 27, FierceInfant: 28, FollowSprite: 29, GiveGiftSolo: 30,
  GivingGiftsTogether: 31, GoToOpenFullscreenArea: 32, GravityGame: 33, GreetPet: 34, GoToSprite: 35, GreetNewSpecies: 36, GreetUser: 37,
  Groom: 38, GroomCapturedSprite: 39, GroomOther: 40, Hairball: 41, HoardSprites: 42, HostPassThrough: 43, Idle: 44, IdleWithPet: 45,
  InBasket: 46, Insanity: 47, InvestigateSprite: 48, JumpThroughHoop: 49, LickNoses: 50, Lonely: 51, LookAroundAtToys: 52,
  LookAtLover: 53, LoveEyes: 54, LureMouse: 55, MarkTerritory: 56, Mate: 57, Metascript: 58, Mothering: 59, MotheringGroom: 60,
  MountSprite: 61, Naughty: 62, Nesting: 63, NewbornWriggle: 64, NipAtPet: 65, Nudged: 66, Nurse: 67, Painted: 68, Pause: 69,
  PlayFetch: 70, PlayWithSprite: 71, PostMating: 72, PropUsed: 73, PushWithNose: 74, PutToBed: 75, ReactToSound: 76, ReactToYesNo: 77,
  RideOnSprite: 78, RollOnGround: 79, RunAround: 80, RunAwayFlirt: 81, RunAwayFromSprite: 82, ScarePet: 83, SharpenClawsOnSprite: 84,
  ShowOff: 85, SinkDrink: 86, Sleep: 87, SleepTogether: 88, SleepWalk: 89, SniffPet: 90, SniffSprite: 91, SnubSprite: 92, Sprayed: 93,
  SpraySprite: 94, SSBringProp: 95, SSIdle: 96, StalkAttackSprite: 97, StealToy: 98, SuckleSprite: 99, SunYourself: 100,
  SwitchSprite: 101, TossSpriteWithPet: 102, TrainTricks: 103, TugOnSprite: 104, VoiceBringSprite: 105, WatchClouds: 106,
  WatchObject: 107, WrestlePet: 108,
} as const;

/** How a goal is carried out: the numbers of the plans. */
export const Plan = {
  ActNeglected: 0, AdoptionKitFaceoff: 1, AffectionToCursor: 2, AmbushPet: 3, BattEyes: 4, BeOnLedge: 5, BringSpriteToSprite: 6,
  BringToyInShame: 7, BounceOffShelf: 8, CaptureSprite: 9, CarryPet: 10, CatFight: 11, CatMoment: 12, CatNap: 13, ChaseFlirt: 14,
  ChaseSprite: 15, ChewOnSprite: 16, CircleTogether: 17, ClimbWall: 18, ComfortPet: 19, DefendMe: 20, DefendToy: 21, Dig: 22,
  DropZone: 23, EatCapturedSprite: 24, EatDrinkFromBowl: 25, Emotional: 26, EnterPetDoor: 27, ExploreOceanWaves: 28,
  FierceInfant: 29, FollowSprite: 30, GetFaceToFace: 31, GivingGifts: 32, GoToOpenArea: 33, GoToOpenFullscreenArea: 34,
  GoToSprite: 35, GroomCapturedSprite: 36, GuardSprites: 37, Hairball: 38, HideBehindSprite: 39, HoardSprites: 40, InBasket: 41,
  Insanity: 42, InvestigateSprite: 43, JumpThroughHoop: 44, JumpToCeiling: 45, LeanOnLedge: 46, Lonely: 47, LookAroundAtToys: 48,
  LookAtLover: 49, LureMouse: 50, Maltoscript: 51, MarkTerritory: 52, Mate: 53, Metascript: 54, Mothering: 55, MountSprite: 56,
  NaughtyHideAllToys: 57, NaughtyMetascript: 58, NaughtyMakeAMess: 59, NewbornCrawl: 60, NipAtPet: 61, Nudged: 62, Nurse: 63,
  Painted: 64, PickUpSprite: 65, PlayFetch: 66, PlayWithCapturedSprite: 67, PostMating: 68, PotatoBug: 69, PushWithNose: 70,
  PutToBed: 71, ReactToSound: 72, RideOnSprite: 73, RollOnGround: 74, RunAround: 75, RunAwayFlirt: 76, RunAwayFromSprite: 77,
  ScarePet: 78, SharpenClawsOnSprite: 79, SinkDrink: 80, SleepOnSprite: 81, SleepTogether: 82, SleepWalk: 83,
  SnagHangFromSprite: 84, SniffPet: 85, SniffSprite: 86, SnubSprite: 87, SnubSpriteFinicky: 88, Sprayed: 89, SpraySprite: 90,
  SSBringProp: 91, SSIdle: 92, StalkAttackSprite: 93, StealToy: 94, SuckleSprite: 95, SunYourself: 96, SwatSprite: 97,
  SwitchSprite: 98, TossSpriteWithPet: 99, TrickBounceOnSprite: 100, TrickFetchSprite: 101, TrickPerformLeftOrRight: 102,
  TrickPerformMetascript: 103, TrickPreWait: 104, TrickSlideOnWall: 105, TrickToyBalance: 106, TugOnSprite: 107, WantAttention: 108,
  WatchClouds: 109, WrestlePet: 110,
} as const;

/**
 * What a goal is asked for (GoalManager.searchAndAddGoal). A goal's filter answers only on some of them.
 * event: something happened. need: the regular look at how the pet feels, every few seconds.
 * between: nothing to do now, though something waits. idle: nothing to do at all.
 */
export const Occasion = { event: 0, need: 1, between: 2, idle: 3 } as const;

/** How pressing a goal is. From `urgent` on, a new goal goes before an older one that is as pressing. */
export const Priority = {
  whim: 25,
  /** What was set aside for something else, twice and once. Back at `normal` when its turn comes. */
  shelvedTwice: 50, shelved: 60,
  normal: 75, urgent: 98, must: 99, now: 100,
} as const;

/** The pet's needs and its condition, 0..100: indices of `Brain.bio`. */
export const Need = { energy: 0, fullness: 1, fatness: 2, sickness: 3, catnip: 4, fleas: 5, love: 6, neglect: 7, age: 8 } as const;
export type Need = (typeof Need)[keyof typeof Need];

/** Ages, as the need `age` counts them: newborn, then infant, then young, then adult. */
export const Age = { infant: 6, juvenile: 12, adult: 30 } as const;

/** What a pet is born with, 0..100 each. */
export const Trait = {
  energy: 0, playfulness: 1, independence: 2, confidence: 3, naughtiness: 4, acrobatics: 5, patience: 6, kindness: 7, nurturing: 8,
  finickiness: 9, intelligence: 10, messiness: 11, quirkiness: 12, insanity: 13, constitution: 14, metabolism: 15, dogginess: 16,
  loveDestiny: 17, fertility: 18, loyalty: 19, libido: 20, offspringSex: 21,
} as const;

/** A pet feels these about somebody. Odd and even ones that follow each other are opposites. */
export const Emotion = { happy: 1, sad: 2, angry: 4, craving: 5, afraid: 6, jealous: 8, ashamed: 10 } as const;

/** The properties of a sprite ("adjectives"), -1 for one that does not have it. Most toys have them from 0 to 100. */
export const Attr = {
  type: 0,
  /** Of a pet: Species. */
  species: 1,
  /** Kind of thing: Kind. */
  kind: 2,
  /** What it is made of or tastes of: Stuff. */
  stuff: 7,
  color: 6,
  /** 100 for what cannot be picked up. */
  size: 8,
  weight: 9, roughness: 10,
  /** How good a reward it is. */
  treat: 11,
  food: 12,
  /** How fattening. */
  nutritious: 13,
  wet: 14,
  /** How fast it falls; how far below the edge of the ground it comes to rest. */
  fall: 21, sink: 22,
  /** Good to have between the teeth. */
  forHolding: 20,
  hurtsFeelings: 18, medicine: 16, clothing: 15, love: 17, chewy: 19, soft: 23, cuddly: 24, throwable: 25, bouncy: 26,
  rolls: 27, pretty: 28, scented: 29, paint: 30, grooming: 31, messy: 32, noisy: 33, flies: 34, rideable: 35, alive: 36,
  /** 100 for toys drawn as balls, like the pets. */
  body: 5,
  /** 100 for what is no solid thing: a mist. */
  airy: 4,
} as const;

export const Type = { pet: 0, prop: 4, marker: 5, toy: 6 } as const;
export const Species = { cat: 0, dog: 1, mouse: 2 } as const;
/** Things a mind treats in a way of their own. */
export const Kind = {
  ball: 1, basket: 2, critter: 3, bone: 4, bowl: 5, brush: 6, shell: 26, nap: 7, picture: 21, teaser: 11, quirk: 12, hole: 16, bottle: 18, post: 23, perfume: 27, stick: 29,
  pillow: 22, planted: 33, treatBox: 32, frisbee: 34, tug: 35, scary: 36, wateringCan: 37, hoop: 40,
  paintBrush: 19, paintCan: 20,
  mist: 28, seedPacket: 30, seed: 31, nose: 47,
} as const;
export const Stuff = {
  dogFood: 1, catFood: 2, milk: 4, catnip: 6, mouse: 7, plastic: 8, rubber: 9, cloth: 10, bone: 11, wood: 12, water: 14, hair: 17, medicine: 25, fleaPowder: 26, seeds: 27,
} as const;

/** What a pet hears of. Most come with two sprites: the thing, and who did it. */
export const Event = {
  /** It, or another pet, comes out. */
  comesOut: 0,
  /** Put into the carrying case, picked up, let go, held out, thrown, shaken. */
  putAway: 1, pickedUp: 2, letGo: 3, held: 4, thrown: 5, shaken: 6, ignored: 8,
  loudNoise: 9, eaten: 10,
  /** The sprite is gone: at once, or when the event is read. */
  destroyed: 11, destroyedLater: 12,
  sight: 13, sprayed: 14, dressed: 15, undressed: 16, propOn: 17, propOff: 18,
  /** It is near. offered: in the hand (or it is a mouse). dropIn: seen by a pet that is being let go. */
  noticed: 19, offered: 20, dropIn: 21,
  unfamiliar: 22, overDisciplined: 23,
  /** What one pet says to another, from the first to the last. */
  petFirst: 24, petLast: 37, meets: 26, nipsAt: 27, givesPresents: 28, comeAndSleep: 36, comeAndSleepDeeply: 37, chaseMe: 35, stealing: 33, scared: 34, beScared: 30, throwForMe: 24, throwsTo: 29, comfortMe: 31, followed: 32,
  /** Another pet runs into it. */
  runInto: 38,
  /** Another pet leaps on it, wrestles with it, fights it. */
  leaptOn: 39, wrestledWith: 40, foughtWith: 41,
  /** Its playmate is with another pet. */
  forsaken: 43,
  /** Two pets that cannot get at each other, in the Adoption Center. */
  faceOff: 46,
  toyThreatened: 42, petTalkLast: 42,
  /** Another pet has been scolded. */
  scolded: 44,
  /** The hand: a click on the bare ground, shaken to and fro, in another scene now. */
  clickNothing: 47, waggle: 49, areaChanged: 50,
  camera: 48, adoptionIdle: 51, voice: 52, voicePhrase: 53, voiceFirst: 54, voiceLast: 56,
  backgroundChange: 59, clickOnDirt: 60, rollHere: 61, clickOnLedge: 62, ledgesRemoved: 63,
} as const;

/** The parts of a scene that mean something to a pet. */
export const Region = { dirt: 0, runAround: 4, sniff: 5, clouds: 6, sun: 7, roll: 8, scratch: 9, hoop: 10 } as const;

/** What a pet's body is doing (Brain.sm.cur). Scenes and toys add their own after these. */
export const State = {
  none: 0, metascript: 1, maltoscript: 2, locomote: 3, performLocomote: 4, newbornCrawl: 5, spinOnAFoot: 6, tripAndSkid: 7,
  waitBelowHorizon: 8, held: 9, dropped: 10, gimmeSpace: 11, sleepWalk: 12, enterDoor: 13, preExitDoor: 14, waitBehindDoor: 15,
  exitDoor: 16, droppedInBasket: 17, blendDock: 18, bounceDock: 19, skidorJumpDock: 20, bounceContactDock: 21, carryPetDock: 22,
  bounceToRotation: 23, pickUp: 24, dropSprite: 25, throwSprite: 26, regrab: 27, jumpOnAndRideSprite: 28, leanOnLedge: 29,
  preStalking: 30, catStalking: 31, pouncing: 32, snagPouncing: 33, snagHanging: 34, lookAroundAtToys: 35, eatCapturedSprite: 36,
  eatDrinkFromBowl: 37, eatFromHand: 38, jumpIntoBasket: 39, peekFromBasket: 40, endPeekFromBasket: 41, jumpOutOfBasket: 42,
  prepareForJump: 43, jumpToEdge: 44, crawlUpEdge: 45, crawlAlongCeiling: 46, jumpToLedge: 47, onLedge: 48, droppedOntoLedge: 49,
  catJumpToCeiling: 50, catMoment: 51, petting: 52, mayEndPetting: 53, afterPetting: 54, upsetPetting: 55, tuggingToSnagging: 56,
  stealToyAttempt: 57, tugger: 58, tuggee: 59, tugEnd: 60, userTugToyTugging: 61, swatting: 62, mayEndSwatting: 63, sprayed: 64,
  potatoBug: 65, painted: 66, sucklingStand: 67, sucklingOnBack: 68, mounter: 69, sniffer: 70, contactee: 71, conceive: 72,
  wrestler: 73, wrestlee: 74, wrestleSwitch: 75, nipper: 76, nippee: 77, nipToWrestle: 78, tosser: 79, tossee: 80, tosseeCatch: 81,
  catFighter: 82, catFightee: 83, catFightEnd: 84, failSafe: 85,
} as const;

/** What a pet shows with its whole body, for the goal Emotional: actions of its scripts. */
export const Show = {
  delight: 302, sick: 408, smitten: 409, growl: 497, hurt: 498, shame: 500, fright: 502, shakesOff: 510, pose: 514, lookAround: 515,
  /** At what another pet comes to. */
  sorrow: 501, gloats: 508, triumph: 509,
} as const;

/** Whose part it is when a baby is put to bed (part, in the goal PutToBed). */
export const BedPart = { baby: 0, mother: 1 } as const;

/** Whose part it is in nursing (part, in the plan Nurse). */
export const NursePart = { baby: 0, mother: 1 } as const;

/** The balls of a body that a mind goes by; which ones they are depends on the species (mapFromUBall). -1 for none. */
export const Ball = { none: 0, head: 1, neck: 2, mouth: 3, brow: 4, frontFoot: 6, otherFrontFoot: 7, hindFoot: 8, nose: 10, chest: 15, belly: 16, butt: 17, sniffs: 18, lips: 19, frontPaw: 20, docking: 22, snatching: 23, pounceSpot: 24, digsWith: 25, fillsWith: 26, hindPaw: 27, putsDownAt: 28, /** No ball: the place dockSpot of the brain. */ place: 29 } as const;

/**
 * What a pet can do with its body, for cats and dogs alike: numbers that each species has a movement of its own for
 * (mapFromUAction).
 */
export const Move = {
  stand: 1, look: 2,
  // ways of walking: `Slow` when it is close or tired, `Fat` when it is fat or expecting
  walkSlow: 4, stumbleSlow: 5, creep: 6, slink: 7, sniffAlong: 8, walkFatSlow: 9, toddleSlow: 11, walk: 12, stumble: 13, walkFat: 15, toddle: 17, run: 19, scamper: 20,
  dashAway: 21, charge: 31, trotOut: 53,
  tripAndSkid: 22, tumble: 23, rollOver: 24, hopAlong: 25, bump: 62,
  spinRight: 37, spinRightFar: 38, spinLeft: 39, spinLeftFar: 40,
  // leaps and slides after a toy: grown and young
  slide: 49, leap: 50, leapLeft: 51, leapRight: 52, slideYoung: 59, leapYoung: 60, leapYoungFar: 61,
  /** At the very start of a walk. */
  setOff: 480,
  // on the way
  sulk: 476, scratch: 407, cough: 408, hairball: 411, burp: 512, catnip: 303, sadPosture: 114,
  /** Little things on top of the rest: the first also at the sight of food. */
  fidget: 523, fidgetWithHead: 524, chew: 611, swallow: 612, purr: 615, purrLoudly: 616,
  /** Its baby is out of sight. */
  fetchBaby: 54,
  /** A newborn that is pushed; one that is frightened out of what it was doing. */
  tumbleAway: 32, startle: 510,
  // of a cat that lets the time pass: it yawns or stretches
  idleCat: 27, stretch: 28, crouch: 29,
  // to rest a while: as usual, sadly, in a temper; and when nothing is on its mind, once and several times over
  rest: 489, restSadly: 490, restAngrily: 491, idle: 389, idleOn: 390, idleInSaver: 601,
  catchNow: 83,
  /** Drenched with a spray; backs off from what is too much for it. */
  shakeOff: 473, recoil: 503, shrinkBack: 96, puzzled: 501,
  // of a cat at the top of a wall
  jumpToCeiling: 150, dangle: 151, hang: 152,
  /** Out of its mind. */
  rave: 486, calmDown: 485,
  // it rolls itself up: lies down for it, sets off, goes on, on the spot, and turns over once
  lieDownToRoll: 482, rollOnTheSpot: 483, roll: 484, rollOff: 487, turnOver: 488,
  // at something new
  watch: 477, watchWarily: 478, sniffHand: 386,
  /** What it holds. */
  shake: 154,
  // two pets play or fight: it hisses, asks for a game, gets ready, leaps, throws itself at the other, who jumps; it grabs it
  hiss: 97, playBow: 93, getReady: 41, pounce: 224, pounceOn: 225, ambushed: 227, grab: 228, isGrabbed: 229,
  // pushed from there, and what a dog says to that
  staggerAhead: 492, staggerBack: 493, staggerLeft: 494, staggerRight: 495, glare: 496,
  // a mother: takes her baby by the neck, puts it down, holds it down with a paw, takes it up from there, licks it; calls after it, sniffs behind it
  takeByNeck: 76, putDown: 78, takeBabyByNeck: 77, putBabyDown: 79, holdDown: 92, takeFromPaw: 90, lick: 405, speak: 463, watchChild: 432, groomChild: 433,
  /** What a grown pet and a child do together: its half, and that of the child. */
  withChild: [[325, 326], [327, 328], [343, 344], [345, 346], [347, 348]],
  // a baby: crawls, looks up, lies where it was put
  crawlRight: 33, crawlLeft: 34, lookUpNewborn: 429, wriggle: 42, /** Dozes, and gets up after a while. */ dozeOff: 455,
  // she nurses it: sits down, lies down on that side (on her belly, on her side), waits for it, nurses it; the baby waits, smells the milk, drinks
  sitForNursing: 434, lieForNursingRight: [438, 440], lieForNursingLeft: [437, 439], waitForNurslingRight: 436, waitForNurslingLeft: 435, nurseRight: 358, nurseLeft: 357,
  waitForMother: 430, smellsMilk: 427, isNursed: 359,
  // drinks from a bottle: standing, as a newborn, a step after it, on the back; and washes itself, as cats do after a fight too
  suck: 280, suckNewborn: 431, stepAfter: 281, suckOnBack: 282, wash: 404,
  // two in love: looks over, bats its eyes, plays coy, follows with a swing, asks for more; they look deep into each other's eyes, lick noses;
  // (linger: stands about meanwhile)
  linger: 27, flirt: 470, batEyes: 471, playCoy: 476, strut: 94, follow: 506, loveEyes: [329, 330], lickNoses: [309, 310],
  // they mate: their greeting, she (or he) sniffs, stays close
  matingDance: [335, 336], waitForMate: 389, stayClose: 472,
  // it lies in wait for another pet and startles it, who sits with its back turned and wonders
  startleThem: 469, suspectNothing: 446,
  // two cats fight: how it ends
  endFight: 273,
  snatch: 214,
  // the player is there again: a greeting, and one in the screen saver; two pets in the Adoption Center show off at each other
  greet: 398, greetNewSpecies: 399, greetInSaver: 600, faceOff: 609,
  // to a word: that it heard something, that it was meant to come, that it knows the toy, praise; and tricks
  pricksEars: 400, isCalled: 401, knowsToy: 402, isPraised: 403, playDead: 551, rollOverLeft: 552, rollOverRight: 553, beg: 525, slideOnWall: 531, turnRound: 35,
  // it digs, puts something into the hole, takes it out, fills the hole; hangs its head; bad manners
  dig: 274, dropInHole: 276, takeOutOfHole: 277, fillHole: 275, hangHead: 500, badManners1: 575, badManners2: 576, badManners3: 577, badManners4: 578,
  // a child has at a toy; anybody pushes one with the nose
  playFight: 465, pushWithNose: 86,
  // the last hop to a thing, or round to another way: grown and young; leaning over, to pick something up; it opens its mouth for it
  hop: 69, hopYoung: 70, stepUpTo: 73, leanIn: 74, snap: 521,
  // it takes things as it takes a baby: with its mouth from the ground (takeByNeck) or from its paw (takeFromPaw, also lying), or puts a paw on them (holdDown)
  takeFromPawLying: 91, waitForIt: 610, toss: 81, tossOver: 80,
  // it leaps at something: far, near, or off to one side; hangs from the hand; leaps up to catch a thing from the air, and comes down without it
  leapAt: 141, leapNear: 142, leapNearToo: 143, leapAside: 144, dangleFromHand: 145, leapToCatch: 57, landAfterMiss: 58,
  // what it plays with what it has caught (and `shake`)
  triumph: 153, shakeHard: 155, kickIt: 156, rollWithIt: 157, batAtIt: 158, playOddly: 159, chewInMouth: 160, chewBetweenPaws: 161, chewHard: 162,
  // the hand: it rubs against it, looks after it, asks for it; or for a throw
  rubAgainstHand: 384, missHand: 385, askForAttention: 201, begForThrow: 466, begForThrowYoung: 467, wait: 3, lookUp: 30,
  mark: 417, sniffAt: 418, sharpenClaws: 419, reachUp: 75,
  /** Sits about on a ledge; is wet there. */
  sitOnLedge: 421, shudder: 474,
  // it settles down; naps, not yet asleep; sleeps on a bed or beside somebody, or on the floor; deeply when it is very tired
  settle: 441, drowse: 442, sleep: 446, sleepDeeply: 449, sleepOnFloor: 445, sleepDeeplyOnFloor: 448,
  // in the sun, at clouds, on ground to roll on; about to cough up a hairball, waits for more of it
  bask: 424, watchClouds: 425, rollAbout: 426, retch: 410,
  // it eats and drinks from a bowl; liked it; asks somebody for the bowl; has tried in vain to get at food
  eat: 412, drink: 413, enjoyedIt: 414, /** Of a thing in the hand too: for the first time, and once more. */ asksForIt: 528, asksForItAgain: 530, givesUpFood: 499,
  // to food it does not care for: sniffs, turns up its nose
  sniffsFood: 304, turnsUpNose: 305, refusesFood: 306,
  // two that love each other give each other presents: gives, thanks, looks at it
  givesPresent: 507, thanks: 505, looksAtPresent: 504,
  // it waits for another pet to come up to it, and twitches when that one's nose is there
  // a cat's nap: it yawns and looks round first; naps, and in the end sleeps
  yawnBeforeNap: 443, nap: 454,
  // it walks in its sleep
  walkAsleep: 450, getUpAsleep: 451, lieDownAsleep: 452,
  // to clothes that were put on it, by what it thinks of them; to their being taken off; to a new scene
  likesClothes: 380, hatesClothes: 381, bearsClothes: 382, isUndressed: 383, looksRoundScene: 379,
  // turns back to us when it has no heart for it, to the right and to the left
  turnBackSadly: 66, turnBackSadlyLeft: 67,
  // a child calls for help, and ducks; anybody guards what is his, and admires something
  callForHelp: 481, cower: 427, guard: 420, admire: 462,
  // at a mouse hole: sniffs there, shows the cheese, scratches at it, lies in wait
  sniffAtHole: 146, showBait: 147, scratchAtHole: 148, lieInWait: 149,
  // on something that rolls (it gets on it with catchNow); through a hoop
  ride: 84, leapOff: 85, jumpThrough: 526,
  // two pets throw a toy: sits up with it, throws, catches, sits down with it; the last is the whole of a throw
  sitUpToThrow: 516, throwUp: 518, catchToss: 519, sitDownWithIt: 517, wholeToss: 520,
  // it is taught a trick (to the treat it goes with a swing, `strut`): sees what the hand means, has no mind to; leaps onto a toy for one
  understandsGesture: 529, refusesTrick: 511, leapOnto: 82,
  // it is tickled by paint: at once, and once more
  tickled: 377, tickledOn: 378,
  // it waits to get its teeth into what is held out; pulls, by how strong the pull of the hand is; has won, has lost
  waitsToBite: 222, pulls: 205, pullsSlack: 206, isPulled: 203, isPulledHard: 211, tugWon: 213, tugLost: 209,
  straighten: 479,
  waitCoolly: 468, waitGladly: 266, twitch: 522,
} as const;

/** What a pet says, by its mood; each species has its own sounds for them (mapPetSound). */
export const Voice = {
  stuffed: 4, content: 10, tender: 5,
  fond: 1, yelp: 33,
  /** In its sleep. */
  snore: 19, snort: 20, sigh: 8,
  sing: 3, mean: 7, warn: 9, whimper: 22, yawn: 23, growl: 25, chat: 27, chatter: 28, purr: 31, pant: 40, moan: 42, whine: 46, bark: 47, snarl: 48, howl: 51,
  hiss: 54, screech: 55, caterwaul: 56, cry: 57,
  // (in the hand, or stroked by it)
  babyMurmur: 13, babyMurmurToo: 14, murmur: 15, grumble: 21, wail: 24, pleased: 26, delighted: 29, greeting: 30, yip: 32, tugs: 38, dogPleased: 39, dogSighs: 45, dogHappy: 52,
} as const;

// ---- the hand and the pet (pick-up.ts, petting.ts, tugging.ts)

/** What a pet's body is doing (Brain.sm.cur) while the hand has to do with it; the rest is in State. */
export const HandState = {
  givesWay: 11, sleepWalk: 12, droppedInBasket: 17, hangsOnToy: 34, droppedOnLedge: 49, petted: 52, waitsForMore: 53, afterPetting: 54, upset: 55,
  startsToHang: 56, tugs: 58, isTugged: 59, tugEnds: 60, toyIsTugged: 61, suckles: 67,
} as const;

/** Actions of a pet's body while the hand has to do with it, for pushUAction. Some come in twos: calm, and one more for lively. */
export const Act = {
  stand: 1, stepForward: 0x13, childStepsForward: 0x14, bumpIntoDoor: 0x3e,
  /** After it was put down facing away: turned back to us, to the right (or one more: left); the same when tired; and settled. */
  turnBack: 0x40, turnBackTired: 0x42, settle: 0x44, straighten: 0x1df,
  attention: 0x61, attentionToo: 0x62,

  takenUp: 0x73, hang: 0x74, babyHangs: 0x75, babyPutDown: 0x76, babyTakenUp: 0x77, wriggle: 0x78, reachForBaby: 0x79, struggle: 0x7b, hangTired: 0x7c,
  landOnFeet: 0x7d, landBadly: 0x7e, fromHandToDoor: 0x7f, takenUpAsleep: 0x80, hangAsleep: 0x81, putDownAsleep: 0x83, fall: 0x84, landFromFall: 0x85, walkToDoor: 0x86,

  /** Stroked: at a place it likes, in a mood it has come to, or too fast. (petting.ts says when.) */
  waitHappily: 0xa4, waitLazily: 0xa5, bliss: 0xa6, happy: 0xa9, headPetted: 0xaf, chinPetted: 0xb1, rumpPetted: 0xb3, rumpPettedFast: 0xb4, shrinkBack: 0xb5, tooFast: 0xb6,
  bodyPettedFast: 0xb8, bodyPetted: 0xb9, lollAbout: 0xba, loll: 0xbb, fidget: 0xbc, afterPetting: 0xbd, pullPawAway: 0xbe, pullFootAway: 0xc1,
  rumpPettedToo: 0xc2, rumpPettedFastToo: 0xc3, rumpPettedFastest: 0xc4, lollToo: 0xc5, lollMore: 0xc6, waitLazilyToo: 0xc8, babyCarried: 0xa7, babyPetted: 0x1ac, babyLeaves: 0x1ad,

  tug: 0xcb, letGoAndHang: 0xcc, tugTheOther: 0xce, takeOverTug: 0xd0, tugLoose: 0xd2, tugWon: 0xd4, riseToTug: 0xd8, tugHarder: 0xdb,

  /** On a layer of its own: it starts to purr, and stops. */
  purr: 0x266, stopPurring: 0x269,
} as const;

/** The same for actions that only cats have, or only dogs. */
export const CatAct = { twistInAir: 0x20b, twistInAirToo: 0x181, hitWall: 0x20c, slideDownWall: 0x130, swipe: 0x6c, swipeToo: 0x257,
  // on the hunt: crouches at the sight, waits, creeps, sneaks to one side, wriggles before the leap, turns round and crouches again, gets up from where it lay
  crouch: 0x13a, lieInWait: 0x16, creepLow: 0x69, creep: 0x14b, sneakLeft: 0xae, sneakRight: 0xaf, wiggle: 0x102, turnRound: 0x103, crouchAgain: 0x350, getUpToLeap: 0x353,
  // up a wall: crouches, leaps, climbs one way or the other, slips, hangs on and looks round; along the top: crawls, swings, dangles, and lands from there
  crouchToClimb: 0x12e, leapUpWall: 0x3a8, climbUp: 0x1d0, climbRight: 0x34d, climbLeft: 0x34e, climbDown: 0x34f, slipDown: 0x12f, hangOn: 0x1ea, hangOnToo: 0x1eb, looksRoundOnWall: 0x18a,
  crawlOnTop: 0x1d3, swingFromTop: 0x1bd, dangleFromTop: 0x28d, landFromTop: 0xd2,
  /** From its hind legs. */
  comeDown: 0x135,
  // up to a ledge: turns to it, crouches, lands (or on a narrow one), sits there on tiptoe, turns round, down again, in a hurry or off a narrow one; drinks from the tap
  turnRightToJump: 0x142, turnLeftToJump: 0x143, crouchToJump: 0x3a6, landOnLedge: 0x11e, landOnNarrow: 0x589, balance: 0x585, turnOnLedge: 0x67a, downFromLedge: 0x149, downFromNarrow: 0x58a, drinkFromTap: 0x665,
} as const;
export const DogAct = {
  // up a wall; growls with something in its mouth
  leapUpWall: 0xc4, scrambleUp: 0xc3, growlWithMouthFull: 0x2d3,
  snap: 0xdb,
  // fetch: hops for the toy in the hand; asks to be chased for it
  hopForIt: 0x144, tease: 0x149,
  // from a ledge: bends down, snaps at what lies there, paws at it, looks
  leanDown: 0x355, snapDown: 0x63f, pawDown: 0x63e, lookDown: 0x63d,
  // up to one, down again, wants to but does not dare; stays there, at ease or not
  upToLedge: 0x63b, downFromLedge: 0x63c, daresNotJump: 0x631, atEaseOnLedge: 0x5ad, uneasyOnLedge: 0x5ae,
  /** To the player. */
  showWhatItHas: 0x5c2,
} as const;

/** Where the hand strokes a pet. Paws, feet and the tail it does not like. */
export const Spot = { nowhere: 0, head: 1, chin: 2, paw: 3, foot: 4, tail: 5, body: 6, rump: 7 } as const;
export type Spot = (typeof Spot)[keyof typeof Spot];

/** What to say to detachSprites: it only lets go, the thing does not fly off; or that flies in some direction or other. */
export const NO_THROW = -1, ANY_WAY = 666;
