// What the faithful version calls the fields that have names of their own here.
//
// The faithful version calls them by where they are in the original program (`f4B34`). Whoever plays both engines, or compares an
// object of ours with the faithful version's, uses our names for both: `namePort` gives the faithful version's kinds of object the same names, beside those
// they have, and `asPort` makes an object by hand that the faithful version can read. The game itself never loads this
// (tests/unit/port-names.test.ts).

/** Our name -> the faithful version's, by the kind of object. Of several the first is the one that is kept. */
export const PORT_NAMES = {
  /** Options (session/options.ts), the faithful version's ShlGlobals. */
  shell: {
    firstRun: 'f1C', screenSaver: ['f2B', 'b2B'], fullGame: 'f30', saves: 'f2C', ending: 'f2D', focused: 'f28', place: 'f274', product: 'f278', lastPet: 'f2C8', petsOut: 'f348',
    frame: 'f360', lastCameAt: 'f364', nextPetIn: 'f368', gameRect: 'r2AC', dialogsOpen: 'f4D8', menuOpen: 'f4DC', noPetsInSaver: 'fF', clickedOn: 'f49C',
    leftDown: 'b2DA', leftBefore: 'b2DB', left2Before: 'b2DC', left3Before: 'b2DD', rightDown: 'b2D0', rightBefore: 'b2D1', leftTwice: 'b2EE', rightTwice: 'b2E4',
    handX: 'f2F8', handY: 'f2FC', handXBefore: 'f300', handYBefore: 'f304', showsHourglass: 'f2C4', paintCan: 'f498', newDay: 'f35C', installedAt: 'f24', conceptions: 'f20', timesRun: 'f350',
    doorLocked: 'f386', coversHoles: 'f383', noHosts: 'f384', wantsTips: 'f385', playsSounds: 'f380', playsRoomSounds: 'f381', onlyInFront: 'f382', autoSavesPhotos: 'f378', photoBackground: 'f379',
    fullscreen: 'f387', wallpaper: 'f388', movieMode: 'f37A', mostMovies: 'f37C', playerName: 'f240',
  },
  /** DialogOptions, the faithful version's DlgGlobals. */
  dialogOptions: {
    skipFrames: 'f34', adoptPicked: 'f60', photoThere: 'f24', photoOpen: 'f28', photoAsked: 'f29', noPhotoNow: 'f30', photoOf: 'f38', filesChanged: 'f168', filesDamaged: 'f169', filesOfNoBreed: 'f16A',
    mostAutoPhotos: 'f2C', photoDialogAt: 'f3C', starterDialogAt: 'f4C', familyTreeRect: 'f14', confirmsWebLaunch: 'f166', warnsUsedNametag: 'f167', warnsMonitor: 'f16B', warnsSoundInit: 'f16C',
    warnsNoSoundCodec: 'f16D', warnsBadSoundCodec: 'f16E', warns8BitSound: 'f16F', warnsMakingPet: 'f170', warnsPerformance: 'f171', warnsWorkspace: 'f172', warnsNoBreed: 'f173', warnsDamaged: 'f174',
    warnsNoVoice: 'f175', warnsNoFamilyModel: 'f176',
  },
  /** SaverOptions, the faithful version's SSvGlobals. */
  saver: { mode: 'f0', seconds: 'f4', sound: 'f8', wallpaper: 'f9', couldAdopt: 'f14', showcaseMessage: 'f11' },
  /** PetInfo and PetzInfo (port/pet-record.ts): what is remembered of a pet. */
  petInfo: {
    newDay: 'f4', slights: 'f8', unplayedStep: 'fC', unfedStep: 'f10', scoldedStep: 'f14', playedStep: 'f18', sulksAt: 'f1C', unplayedBelow: 'f20', unfedBelow: 'f24', leavesAt: 'f28', lastPlayed: 'f30',
    unplayedAt: 'f34', lastFed: 'f38', unfedAt: 'f3C', lastStrike: 'f40', aloneSince: 'f44', savedAt: 'f48', coat: 'f4C', stamp: 'f9BC',
    female: 'f5BBA0', neutered: 'f5BBA1', dependent: 'f5BBA2', litterGenes: 'f5BB8C', litterTree: 'f5BB90', conceivedAt: 'f5BB94', litterFemale: 'f5BB98', litterLooks: 'f5BB9C', baby: 'f5BC00',
    registration: 'f5BBBC', loveGrewAt: 'f5BBC0', loveShrankAt: 'f5BBC4', matchmakerNumber: 'f5BBF0', young: 'f5BBDC',
  },
  /** One of the player's pets in the list of them (Entry, family/household.ts). */
  entry: { sulksAt: 'f1C', labelFlags: 'f314' },
  /** How a pet walks and docks (WalkOrders and Brain in mind/): what a plan says before it, and what comes of it. */
  walk: {
    nearEnough: 'f3D60', byMiddles: 'f3D80', facesFrom: 'f3D64', facesTo: 'f3D68', offBy: 'f3D6C', screenPart: 'f3D70', touching: 'f3D79', noFasterThan: 'f3D7C', atLeastAStep: 'f3D78', setsOff: 'f3D74',
    looksAround: 'f3D75', runs: 'f3D76', runsAfterFast: 'f3D77', waitsForNothing: 'f3D81', says: 'f3D84', walkFor: 'f3D88', headFollows: 'f3DA8', aside: 'f3DAC', along: 'f3DB0', theirBall: 'f3DB4', ownBall: 'f3CB8',
    mayPose: 'f3DB8', posture: 'f3DBC',
    walksTo: 'f3DD8', walksToPlace: 'f3DD8Null', target: 'f3CCC', looksAtOnWay: 'f3DE8', mayGlide: 'f3D8C', endsWith: 'f3D90', gait: 'f3DC4', poseNow: 'f3DC0', walkFrames: 'f3E24',
    turnsTo: 'f3CD4', dockBall: 'f3C80', dockAtBall: 'f3C84', dockWas: 'f3CA0', dockFacing: 'f3C88', dockMove: 'f3C74', dockTakes: 'f3C7C', dockAside: 'f3C8C', dockBelow: 'f3C90', dockNear: 'f3C78',
    walkSpot: 'f4AE0', caseSpot: 'f4B00', dockSpot: 'f4AF0', neckX: 'f3CB0', neckY: 'f3CB4', takesWith: 'f3CC8', takesByEnd: 'f3CC4',
  },
  /** What a pet is, knows and feels, and whom it is with (Brain in mind/brain.ts). */
  pet: {
    framesOut: 'f3E20', sinceBirthday: 'f3E40', bodyAge: 'f3E48', feelsIn: 'f3E44', shownFatness: 'f3E4C', content: 'f3E39', purring: 'f3EA0', drowsiness: 'f3E84', hasEaten: 'f4914', gotCatnip: 'f3ED8', catnip: 'f3F38',
    spokenTo: 'f4917', knowsNothing: 'f3EA5', glancesAt: 'f48D0', lookedAt: 'f48E0', eyesOn: 'f3384', shaken: 'f3ED4', numbSince: 'f3ED0', isShown: 'f491C', hoardAt: 'f4908', babyId: 'f4904', motherId: 'f4906',
    carries: 'f3EF8', carriedBy: 'f3EE8', behindDoor: 'f3E10', settlesIn: 'f492C', trick: 'f3E30', treatShown: 'f3E28', gestureShown: 'f3E2C', partner: 'f3CE4', mayLook: 'f3EA4', hairballs: 'f3ED9', earth: 'f4AD0',
    scripts: 'f338C', scriptMayEnd: 'f3388', scriptEnds: 'f3389', scriptGoal: 'f3CE8', bottle: 'f4A90',
    comesByItself: 'f4912', isOut: 'f4913', tookPlace: 'f491B',
  },
  /** Its body among the other things in the scene, on ledges, at the case and in the hand (Brain and HandledPet in mind/brain.ts). */
  body: {
    depth: 'f3B70', depthBefore: 'f3B74', rotation: 'f31F8', reach: 'f3E08', height: 'f3E0C', holdsBy: 'f3310', hangsFrom: 'f330C', getHangingSprite: 'vmSprite330C', getCursorWiggles: 'cursorF3cc4', setDockSpot: 'targetSpriteVslot38', gripBall: 'f3CBC', gripEnd: 'f3CC0', drawnWith: ['f3B8C', 'f3B80'], drawnHow: 'f3B90',
    toSort: 'f3B7C', letGoOf: 'f4940', headsForCase: 'f3F08', heldBy: 'f3C40', strokedBalls: 'f4A50', ruffled: 'f4A5C', fellAsleep: 'f4A78', handPauses: 'f4A7A', strokedSpot: 'f4A7C', strokedInBasket: 'f4A80', justTaught: 'f491A',
    tugged: 'f4970', justLetGo: 'f4919', wasDropped: 'f4910', fedUp: 'f4918', shakenInHand: 'f4915', ledgeEvent: 'f3EAC', ledgeThing: 'f3EBC', ledge: 'f496C', standsOn: 'f367C', jumpedTo: 'f4BCC', edge: 'f495C', climbs: 'f4958',
    pullsAt: 'f4AA0', attendsTo: 'f4BBC', painted: 'f4916', mindsCase: 'f4924', atCaseEdge: 'f4928', cameToCase: 'f4930', wrestling: 'f4989', onTop: 'f498A', shakes: 'f498C', fighting: 'f499C', fightTurn: 'f49A0', snatches: 'f4AC0',
    basketHow: 'f3E88', basketSide: 'f3E8C',
  },
  /** What a state of the body keeps for itself from one frame to the next: each has its own use for them (State in mind/words.ts). */
  state: { move: 'f4B34', about: 'f4B20', other: 'f4B30', count: 'f4B78', happened: 'f4B7C', variant: 'f4B98', noted: 'f4B99', notedToo: 'f4B9A', number: 'f4B9C', number2: 'f4BA0', number3: 'f4BA4', place: 'f4B80', region: 'f4B88' },
  /** GoalToken (mind/goal-tokens.ts). */
  goal: { order: 'a28', order2: 'a2c', order3: 'a30', stage: 'f3C', tries: 'f134', givesWay: 'f138', listens: 'f139', wishedAgain: 'f13C' },
  /** PlanToken, by the names of its places; what a single plan calls them besides is only ours (ALSO_PLAN there). */
  plan: {
    order: 'a28', order2: 'a2c', order3: 'a30', number: 'f50', number2: 'f54', times: 'f58', holdsWith: 'f5C', staysFor: 'f60', number3: 'f64', flag: 'f6C', wantsChase: 'f6D', isUp: 'f6E', x: 'f70', y: 'f74', x2: 'f78', y2: 'f7C',
    toyX: 'f80', toyY: 'f84', throwerX: 'f88', throwerY: 'f8C', screenLeft: 'f90', screenTop: 'f94', screenRight: 'f98', screenBottom: 'f9C', thingLeft: 'fA0', thingTop: 'fA4', thingRight: 'fA8', thingBottom: 'fAC',
    nextMove: 'fB0', chewMove: 'fB4', watchMove: 'fB8', edge: 'fBC', gesture: 'fE0',
  },
  /** What there is between a pet and somebody (Relationship in mind/feelings.ts). */
  relationship: { liking: 'f0', knows: 'f4', bond: 'f8', courtship: 'fC' },
  /** EmotionToken (mind/emotions.ts). */
  emotion: { felt: 'f28' },
  /** GoalEntry (mind/goal-registry.ts). */
  goalEntry: { remembered: 'f16', engrossing: 'f17' },
  /** An edge that things and pets can be on (rooms/ledges.ts, PetLedge in mind/brain.ts). */
  ledge: { reachDown: 'f28', forPets: 'f29', petsOn: 'f2C' },
  /** What the scene is drawn into (Stage in stage/stage.ts). */
  stage: { redoAll: 'f10', redoFromSave: 'f11', noBackground: 'fB4' },
  /** What a sprite has in `vars`: a toy, the carrying case, a mouse, what a pet holds (toys/state.ts). */
  thing: {
    speed: 's3BD8', heading: 's3BE0', restX: 's3BE8', restY: 's3BF0', depth: 's3BF8', depthStep: 's3C00', ground: 's3C08',
    motion: 's3C18', fresh: 's3C1C', bounces: 's3C20', ledge: 's367C', ledgeRect: 's3680', bounced: 's3BA0', thud: 's3BA1',
    wasInAir: 's3BA2', landsOnLedges: 's3663', mayLeave: 's3664', grabRect: 's3BB4', order: 's3B98', trail: 's3BA4', holder: 's3C40',
    lastHolder: 'f3C50', releasedBy: 'f3C60', carrier: 's3320', depthBefore: 'f3B74', zNeighbour: 's3B8C', zMode: 's3B90', grabbable: 'f3667',
    animated: 'f3666', baskable: 'f365C', holeable: 'f365E', presentable: 'f3660', holdingBall: 's3310', hanging: 's330C', swingsIn: 's3364',
    puller: 's3CA8', carriedHow: 's3CAC', fitsInto: 's3670', takes: 's3674', inPhotos: 'f3668', handKnown: 'f3BC4', inHandAt: 'f3BC8',
    onlyVisiting: 'f39AC_200',
  },
  /** Of single kinds of toys, which share places in the faithful version: the cat teaser, the hermit crab. */
  teaser: { pom: 's3C70' }, crab: { out: 's3C74' },
  /** In a pet's file (files/original-file.ts): an ancestor, its paint, one of its medical records, a comment of the player's. */
  ancestor: { adopted: 'i18', born: 'i14', generations: 'i2c' },
  paint: { isThere: 'b0', unseen: 'b1', lids: 'u4', painted: 'bytes_008', furs: 'words_208', balls: 'words_244' },
  medicalRecord: { kept: 'u4' }, comment: { time: 'i0c' },
  /** ScriptPlayer (body/script-player.ts). */
  scriptPlayer: { turnsByItself: 'f214' },
} as const satisfies Record<string, Record<string, string | readonly string[]>>;
export type Kind = keyof typeof PORT_NAMES;

/** All that is in a brain. */
export const BRAIN = ['walk', 'pet', 'body', 'state'] as const satisfies readonly Kind[];

/** One kind, or several that are parts of one object. */
export type Kinds = Kind | readonly Kind[];

/** Tables of several kinds as one. */
const tables = new Map<string, Record<string, readonly string[]>>();
/** The same by the very list that was asked with: comparisons ask for the same few millions of times. */
const tablesAsked = new Map<Kinds, Record<string, readonly string[]>>();
function tableOf(kinds: Kinds): Record<string, readonly string[]> {
  const known = tablesAsked.get(kinds);
  if (known) return known;
  const all = [kinds].flat() as Kind[], key = all.join();
  let table = tables.get(key);
  if (!table) tables.set(key, table = Object.fromEntries(all.flatMap((kind) => Object.entries(PORT_NAMES[kind] as Record<string, string | readonly string[]>).map(([ours, its]) => [ours, [its].flat() as string[]]))));
  if (typeof kinds === 'string' || kinds === BRAIN) tablesAsked.set(kinds, table);
  return table;
}
/** What the faithful version calls a field of ours; one that has no name of its own here is called the same there. */
export const portName = (kinds: Kinds, ours: string): string => { const table = tableOf(kinds); return Object.hasOwn(table, ours) ? table[ours]![0]! : ours; };
/** All of a kind, ours and the faithful version's, for a test to go through. */
export const namesOf = (kinds: Kinds): (readonly [ours: string, port: string])[] => Object.keys(tableOf(kinds)).map((ours) => [ours, portName(kinds, ours)] as const);

const named = new WeakMap<object, Kind[]>();
/** From now on the faithful version's objects of this kind answer to our names too: `prototype` is that of their class. Their own fields stay what they are. */
export function namePort(kinds: Kinds, prototype: object): void {
  for (const kind of [kinds].flat() as Kind[]) {
    const before = named.get(prototype) ?? [];
    if (before.includes(kind)) continue;
    named.set(prototype, [...before, kind]);
    for (const [ours, port] of namesOf(kind)) {
      if (ours in prototype) throw new Error(`the faithful version has a '${ours}' of its own, which is not ${port}`);
      Object.defineProperty(prototype, ours, { get(this: Record<string, unknown>) { return this[port]; }, set(this: Record<string, unknown>, value: unknown) { this[port] = value; }, configurable: true });
    }
  }
}

const bases = new Map<string, object>();
/** The same for a class that is made anew for each of thousands of cases: the names are made once and stand behind it. */
export function nameMade(kinds: Kinds, prototype: object): void {
  const key = [kinds].flat().join();
  let base = bases.get(key);
  if (!base) { bases.set(key, base = {}); namePort(kinds, base); }
  const own = namesOf(kinds).find(([ours]) => ours in prototype);
  if (own) throw new Error(`there is a '${own[0]}' already, which is not ${own[1]}`);
  Object.setPrototypeOf(prototype, base);
}

const prototypes = new Map<string, object>();
/** An object by hand, with our names, as one of the faithful version's: it has the faithful version's names, and answers to ours. */
export function asPort<T extends object>(kinds: Kinds, fields: T): T {
  const key = [kinds].flat().join();
  let prototype = prototypes.get(key);
  if (!prototype) {
    prototypes.set(key, prototype = {});
    namePort(kinds, prototype);
    // (what the faithful version keeps under two names)
    for (const [first, ...others] of Object.values(tableOf(kinds)))
      for (const other of others) Object.defineProperty(prototype, other, { get(this: Record<string, unknown>) { return this[first!]; }, set(this: Record<string, unknown>, value: unknown) { this[first!] = value; }, configurable: true });
  }
  return Object.assign(Object.create(prototype) as T, fields);
}
/** The same for one of the two, whichever it is. */
export const madeFor = <T extends object>(whose: 'ours' | 'port', kinds: Kinds, fields: T): T => (whose === 'port' ? asPort(kinds, fields) : fields);

/** What an object of the faithful version's holds, by our names, for a comparison of all there is in it. */
export function inOurNames(kinds: Kinds, its: object): Record<string, unknown> {
  const back = new Map(namesOf(kinds).map(([ours, port]) => [port, ours]));
  return Object.fromEntries(Object.entries(its).map(([field, value]) => [back.get(field) ?? field, value]));
}
/** The other way round: what one of ours holds, for the faithful version to read. */
export const inPortNames = (kinds: Kinds, its: object): Record<string, unknown> => Object.fromEntries(Object.entries(its).map(([field, value]) => [portName(kinds, field), value]));

/** Which of the faithful version's classes is which kind. */
const CLASSES: Record<string, Kinds> = { ShlGlobals: 'shell', DlgGlobals: 'dialogOptions', SSvGlobals: 'saver', PetzInfo: 'petInfo', Brain: BRAIN, GoalToken: 'goal', PlanToken: 'plan',
  Relationship: 'relationship', EmotionToken: 'emotion', GoalEntry: 'goalEntry', Ledge: 'ledge', XStage: 'stage' };
/** Gives our names to all of the faithful version's classes among these: hand over whole modules of it. */
export function namePortClasses(...modules: object[]): void {
  for (const module of modules) for (const [name, its] of Object.entries(module)) if (Object.hasOwn(CLASSES, name)) namePort(CLASSES[name]!, (its as { prototype: object }).prototype);
}
