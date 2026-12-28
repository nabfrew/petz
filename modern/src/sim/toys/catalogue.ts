// The toys that are data: what kind of thing each is, what it is like and what it sounds like.
//
// `nature` are its properties when it is new (nature.ts): a number, or any from the first to the last, drawn in the
// order they stand here. `sounds` are the numbers of those in its own files (sounds.ts); for the rest it sounds
// like what it is made of.
import { Attr, Kind, Stuff } from '@/sim/mind/words';
import { Ball, BeachBall } from './ball';
import { BALLOONS } from './balloon';
import { Bone, MilkBottle, Stick, TugToy } from './bones';
import { Bowl } from './bowl';
import { CATNIP } from './catnip';
import { Box, CARDBOARD, Treat } from './box';
import { BRUSHES } from './brush';
import { BOOMERANGS } from './boomerang';
import { CRAWLERS } from './crawlers';
import { PLANES } from './plane';
import { VASES } from './vase';
import { SURPRISES } from './surprise';
import { PAINT_CANS } from './paint-can';
import { XMAS_TREES } from './xmas-tree';
import { CANNONS } from './cannon';
import { CARPETS } from './carpet';
import { CARS } from './car';
import { CAT_DANCERS } from './cat-dancer';
import { CHESTS } from './chest';
import { CLOCKS } from './clock';
import { COAL_BAGS } from './coal';
import { classOf, toy, type Description, type ToyModule } from './describe';
import { FISH_THINGS } from './fish';
import { FLAGS } from './flag';
import { FLOWER_TUBS } from './flowers';
import { DISKS } from './flying-disk';
import { Hoop } from './hoop';
import { INSECTS } from './insects';
import { MUSIC_BOXES } from './music-box';
import { ROLLING_BALLS } from './rolling-ball';
import { SLEDS } from './sled';
import { SNOWBALLS } from './snowball';
import { MAGIC } from './magic';
import { MESSAGE_BOTTLES } from './message-bottle';
import { Mug } from './mug';
import { Color, type Nature } from './nature';
import { PICTURE_FRAMES } from './picture-frame';
import { PUMPKINS } from './pumpkin';
import { diceOf, type OwnSounds } from './sounds';
import { PILLOWS, chewDoll, feather, scratchingPost } from './soft';
import { SNACKS } from './snacks';
import { STOOLS } from './stool';
import { BASKETS } from './basket';
import { PLUSH_ANIMALS } from './plush';
import { SPRAYS } from './spray';
import { SEEDS } from './plant';
import { MEDICINES } from './tipped';
import { Toy } from './toy';
import { TREASURES } from './treasure';
import { TUMBLEWEEDS } from './tumbleweed';
import type { ToyRun, ToySprite } from './types';
import { WATERING_CANS } from './watering-can';
import { XMAS_BOXES } from './xmas';
import { YARN } from './yarn';

// ---------------------------------------------------------------- finds

const SMALL_HAND = { GRAB_CURS: 5 };
const ONE_OF_A_KIND = { arrowhead: 56, fossil: 55, skull: 57, rattle: 58, shell: Kind.shell };
const PLAIN = 15;
const find = (kind: number, size: Pick<Nature, 'size' | 'weight'>, more: Partial<Description> = {}): ToyModule =>
  toy(Toy, { nature: { kind, color: Color.white, stuff: PLAIN, ...size, roughness: [28, 32], bouncy: [15, 25] }, ...more });
const SMALL = { size: [15, 25], weight: [15, 25] } as const, HUGE = { size: 100, weight: 100 };
const shell = (sounds?: OwnSounds): ToyModule => find(ONE_OF_A_KIND.shell, SMALL, { fields: SMALL_HAND, ...(sounds && { sounds }) });
const RATTLES = { own: [0, 6] } as const;

const FINDS: Record<string, ToyModule> = {
  Arrowhead: find(ONE_OF_A_KIND.arrowhead, SMALL),
  Fossil: find(ONE_OF_A_KIND.fossil, HUGE),
  'Longhorn Skull': find(ONE_OF_A_KIND.skull, HUGE),
  'Rattlesnake Tail': find(ONE_OF_A_KIND.rattle, SMALL, { sounds: { pickedUp: RATTLES, putDown: { ...RATTLES, onGround: true }, hits: { ...RATTLES, onGround: true } } }),
  // for the pets a ball
  Coconut: toy(Toy, { nature: { kind: Kind.ball, color: Color.brown, stuff: PLAIN, size: [15, 25], weight: [15, 25], roughness: [28, 32], bouncy: [15, 25] }, fields: SMALL_HAND }),
  'Green Shell': shell(), 'Purple Shell': shell(), 'Red Shell': shell(),
  // now and then one hears the sea in it
  'White Shell': shell({ pickedUp: { own: [0, 2], extraPercent: 25 } }),
};

// ---------------------------------------------------------------- balls

const HAIR = 17, METAL = 13;
const circusBall = (color: number): ToyModule => toy(Ball, { nature: { kind: Kind.ball, color, stuff: Stuff.plastic, size: [35, 45], weight: [15, 25], roughness: [4, 8],
  treat: [25, 35], food: [15, 25], soft: [35, 45], throwable: [75, 85], bouncy: [15, 25], rideable: [50, 60] } });

/** Most have next to no grip; a few of them a lot. */
class RubberBall extends Ball {
  override initExtra(run: ToyRun, t: ToySprite, first: boolean): void {
    super.initExtra(run, t, first);
    if (!first) return;
    const dice = diceOf(run, t, 'nature'), luck = dice.int(100);
    this.setAdj(t, Attr.roughness, luck < 2 ? 1 : luck < 4 ? 33 : luck < 5 ? 99 : dice.range(1, 2));
  }
}
const rubberBall = (color: number, size: Pick<Nature, 'size' | 'weight'>): ToyModule => toy(RubberBall, {
  nature: { kind: Kind.ball, color, stuff: Stuff.rubber, ...size, treat: [45, 55], chewy: [55, 65], soft: [15, 25], throwable: [90, 100], bouncy: [90, 100],
    rolls: [15, 25], rideable: [50, 60] },
  sounds: { putDown: { own: 0, onGround: true }, hits: { own: 0, onGround: true } } });

const BALLS: Record<string, ToyModule> = {
  'Hair Ball': toy(Ball, { nature: { kind: Kind.ball, color: Color.brown, stuff: HAIR, size: [35, 45], weight: [15, 25], roughness: [4, 8], treat: [55, 65], food: [15, 25],
    soft: [35, 45], cuddly: [55, 65], throwable: [75, 85], bouncy: [15, 25], rideable: [50, 60] },
  sounds: { pickedUp: { own: [2, 3] }, putDown: { own: [0, 1], onGround: true }, hits: { own: [0, 1], onGround: true } } }),
  'Red And Yellow Circus Ball': circusBall(Color.blue),                         // (as the original has it)
  'Striped Circus Ball': circusBall(Color.red),
  'Soccer Ball': toy(Ball, { nature: { kind: Kind.ball, color: Color.white, stuff: Stuff.rubber, size: [40, 50], weight: [30, 40], treat: [45, 55], chewy: [40, 50], soft: [5, 10],
    throwable: [90, 100], bouncy: [80, 90], rolls: [15, 25], rideable: [50, 60], roughness: [2, 6] },
  sounds: { pickedUp: { own: [0, 1] }, putDown: { own: [2, 3], onGround: true }, chewed: { own: [0, 1] }, hits: { own: [2, 3], onGround: true } } }),
  'Tennis Ball': toy(Ball, { nature: { kind: Kind.ball, color: Color.yellow, stuff: Stuff.rubber, size: [20, 30], weight: [15, 25], treat: [45, 55], chewy: [50, 60], soft: [20, 25],
    throwable: [90, 100], bouncy: [90, 100], rolls: [15, 25], rideable: [5, 15], roughness: [4, 8] },
  sounds: { putDown: { own: 0, onGround: true }, hits: { own: 0, onGround: true } } }),
  'Jingle Ball': toy(Ball, { nature: { kind: Kind.ball, color: Color.white, stuff: METAL, size: [15, 25], weight: [35, 45], roughness: [2, 6], chewy: [35, 45], throwable: [90, 100],
    bouncy: [75, 85], rolls: [45, 55], noisy: [90, 100] },
  sounds: { putDown: { own: [2, 5], onGround: true }, hits: { own: [0, 1] }, used: { own: [2, 5] } } }),
  'Rubber Star Ball': rubberBall(Color.yellow, { size: [40, 50], weight: [40, 50] }),
  'Rubber Duo Ball': rubberBall(Color.purple, { size: [35, 45], weight: [35, 45] }),
  'Beach Ball': toy(BeachBall, { nature: { kind: Kind.ball, color: Color.white, stuff: Stuff.plastic, size: 100, weight: [15, 25], roughness: 10, chewy: [45, 55], soft: [45, 55],
    throwable: [90, 100], bouncy: [90, 100], rolls: [90, 100], rideable: [90, 100], fall: 30 },
  sounds: { pickedUp: { own: [0, 1] }, putDown: { own: [2, 3], onGround: true }, chewed: { own: [0, 1] }, hits: { own: [2, 3], onGround: true } } }),
};

// ---------------------------------------------------------------- hoops, mugs and bowls

const hoop = (): ToyModule => toy(Hoop, { nature: { kind: Kind.hoop, color: Color.yellow, stuff: Stuff.plastic, size: 100, weight: [40, 50], roughness: [28, 32] } });

/** Crockery clinks where it is put down hard. */
const clinks = (own: number | readonly [number, number]): OwnSounds => ({ putDown: { own, onGround: true, ifHard: true }, hits: { own, onGround: true, ifHard: true } });
const mug = (color: number, own: number | readonly [number, number] = 0): ToyModule => toy(Mug, { nature: { kind: Kind.bowl, color, stuff: Stuff.milk, size: [55, 65], weight: [70, 80],
  roughness: [26, 30], treat: [90, 100], food: [75, 85], nutritious: [5, 15], bouncy: [15, 25] }, sounds: clinks(own) });

const LEFTOVERS = 3;
const foodBowl = (color: number, stuff: number, roughness: readonly [number, number]): ToyModule => toy(Bowl, { servings: 5, nature: { kind: Kind.bowl, color, stuff, size: [75, 85],
  weight: [90, 100], roughness, treat: [90, 100], food: [75, 85], nutritious: [5, 15], bouncy: [15, 25], messy: [15, 25] }, sounds: clinks(0) });
const waterBowl = (color: number, roughness: readonly [number, number]): ToyModule => toy(Bowl, { nature: { kind: Kind.bowl, color, stuff: Stuff.water, size: [75, 85], weight: [90, 100],
  roughness, treat: [45, 55], food: [75, 85], wet: [90, 100], bouncy: [15, 25], messy: [15, 25] }, sounds: clinks([0, 1]) });

const CROCKERY: Record<string, ToyModule> = {
  'Gold Hoop': hoop(), 'Silver Hoop': hoop(),
  'Stars Mug': mug(Color.blue), 'Striped Mug': mug(Color.green), 'Hearts Mug': mug(Color.gray, [0, 1]),
  'Blue Dog Food Bowl': foodBowl(Color.blue, Stuff.dogFood, [30, 34]), 'Gray Dog Food Bowl': foodBowl(Color.gray, Stuff.dogFood, [28, 32]),
  'Green Cat Food Bowl': foodBowl(Color.green, Stuff.catFood, [28, 32]), 'Red Cat Food Bowl': foodBowl(Color.red, LEFTOVERS, [26, 30]),
  'Plate of Leftovers': foodBowl(Color.red, LEFTOVERS, [26, 30]),
  'Brown Water Bowl': waterBowl(Color.brown, [30, 34]), 'White Water Bowl': waterBowl(Color.white, [28, 32]),
};

// ---------------------------------------------------------------- treats

const TREAT_BOX = 32, TREAT = 33;
const MEAT = 0, SWEET = 5, HEALTHY = 28;
interface TreatDescription {
  readonly color: number;
  readonly stuff: number;
  readonly sounds?: OwnSounds;
  /** Its opening, if it is not as deep as others. */
  readonly opening?: { readonly CASE: number; readonly FLOOR: number };
  readonly treat: { readonly name: string; readonly strip: string; readonly stuff?: number; readonly good?: readonly [number, number]; readonly nutritious?: readonly [number, number] };
}
const treats = ({ color, stuff, sounds = CARDBOARD, opening, treat }: TreatDescription): ToyModule => ({
  T: classOf(Box, { nature: { kind: TREAT_BOX, color, stuff, size: [55, 65], weight: [55, 65], roughness: [28, 32], treat: [90, 100], chewy: [15, 25], bouncy: [5, 15] }, sounds,
    ...(opening && { fields: opening }) }),
  CLASSES: { 1: classOf(Treat, { nature: { kind: TREAT, color, stuff: treat.stuff ?? stuff, size: [5, 10], weight: [5, 15], roughness: [28, 32], treat: treat.good ?? [90, 100], food: 100,
    nutritious: treat.nutritious ?? [90, 100], soft: [15, 25], bouncy: [15, 25] }, fields: { TITLE: treat.name, STRIP: treat.strip } }) },
});
const WIDE_OPEN = { CASE: 5, FLOOR: 10 };

const TREATS: Record<string, ToyModule> = {
  'Bone Treat Box': treats({ color: Color.white, stuff: Stuff.dogFood, treat: { name: 'Bone Treat', strip: 'TREA_O1' } }),
  'Beef Treat Box': treats({ color: Color.brown, stuff: Stuff.dogFood, treat: { name: 'Beef Treat', strip: 'TREA_B1' } }),
  'Chicken Treat Box': treats({ color: Color.brown, stuff: MEAT, treat: { name: 'Chicken Treat', strip: 'TREA_C1' } }),
  'Fish Treat Box': treats({ color: Color.yellow, stuff: Stuff.catFood, treat: { name: 'Fish Treat', strip: 'TREA_F1' } }),
  'Healthy Treat Box': treats({ color: Color.brown, stuff: HEALTHY, treat: { name: 'Healthy Treat', strip: 'TREA_L1', stuff: MEAT, good: [70, 80] } }),
  'Popcorn Treat Box': treats({ color: Color.white, stuff: SWEET, opening: WIDE_OPEN, treat: { name: 'Popcorn Treat', strip: 'TREA_P1', nutritious: [10, 20] } }),
  'Cotton Candy Treat Box': treats({ color: Color.pink, stuff: SWEET, sounds: {}, opening: WIDE_OPEN, treat: { name: 'Cotton Candy Treat', strip: 'TREA_C2', nutritious: [10, 20] } }),
  'Olive Treat Dish': treats({ color: Color.green, stuff: Stuff.catFood, sounds: clinks(0), opening: { CASE: 5, FLOOR: 5 }, treat: { name: 'Olive Treat', strip: 'TREA_O2' } }),
};

// ---------------------------------------------------------------- bones and other bodies of balls

const boneNature: Nature = { kind: Kind.bone, color: Color.white, stuff: Stuff.bone, size: [40, 50], weight: [55, 65], roughness: 40, treat: [70, 80], food: [15, 25], chewy: [90, 100],
  forHolding: [75, 85], bouncy: [45, 55] };
const stick = (LNZ: string): ToyModule => toy(Stick, { fields: { LNZ }, nature: { kind: Kind.stick, color: Color.brown, stuff: Stuff.wood, size: [55, 65], weight: [55, 65], roughness: 40,
  treat: [90, 100], chewy: [90, 100], forHolding: [75, 85], bouncy: [75, 85], flies: [55, 65], sink: 30 },
sounds: { ...clinks([0, 3]), pickedUp: { own: [4, 7] } } });

const BODIES: Record<string, ToyModule> = {
  Bone: toy(Bone, { fields: { LNZ: 'Bone' }, nature: boneNature, sounds: { chewed: { own: [0, 12] } } }),
  'Fish Bone': toy(Bone, { fields: { LNZ: 'Bone_F1' }, nature: boneNature }),
  Stick: stick('Stic'), Driftwood: stick('Stic_D1'),
  'Tug Toy': toy(TugToy, { fields: { LNZ: 'Tugs' }, nature: { kind: Kind.tug, color: Color.red, stuff: Stuff.rubber, size: [55, 65], weight: [55, 65], roughness: [28, 32], treat: [90, 100],
    chewy: [75, 85], forHolding: [90, 100], bouncy: [55, 65] }, sounds: { putDown: { own: 0, onGround: true } } }),
  'Milk Bottle': toy(MilkBottle, { fields: { LNZ: 'Milk' }, nature: { kind: Kind.bottle, color: Color.white, stuff: Stuff.milk, size: [55, 65], weight: [55, 65], roughness: 40,
    treat: [90, 100], chewy: [90, 100], forHolding: [75, 85], bouncy: [75, 85], wet: [90, 100] },
  sounds: { pickedUp: { own: [0, 2] }, putDown: { own: [3, 5], onGround: true }, hits: { own: [3, 5], onGround: true }, used: { own: 6 } } }),
};

// ---------------------------------------------------------------- soft things (pillows: soft.ts)

const SOFT: Record<string, ToyModule> = {
  'Purple Feather': feather(Color.black), 'Red Feather': feather(Color.red), 'Blue Feather': feather(Color.blue),      // (purple: as the original has it)
  'Wool Chew Doll': chewDoll({ color: Color.white, stuff: Stuff.cloth, roughness: [28, 32], soft: [15, 25], bouncy: [15, 25], sounds: { pickedUp: { own: [0, 1] }, used: { own: [0, 1] } } }),
  Leprechaun: chewDoll({ color: Color.green, stuff: Stuff.rubber, roughness: [60, 64], soft: [15, 25], bouncy: [30, 40], sounds: { pickedUp: { own: [0, 7] }, used: { own: [0, 7] } } }),
  'Chewy Sneaker': chewDoll({ color: Color.green, stuff: Stuff.cloth, roughness: [50, 54], soft: [35, 45], bouncy: [20, 30],
    sounds: { pickedUp: { own: [2, 3] }, putDown: { own: [0, 1] }, used: { own: [0, 1] } } }),
  'Wool Scratching Post': scratchingPost(Color.white, Stuff.cloth), 'Burlap Scratching Post': scratchingPost(Color.brown, Stuff.wood),
};

/** Every toy that is data, by its name. */
export const CATALOGUE: Readonly<Record<string, ToyModule>> = {
  ...FINDS, ...BALLS, ...CROCKERY, ...TREATS, ...BODIES, ...PILLOWS, ...SOFT, ...TREASURES,
  ...BRUSHES, ...DISKS, ...PICTURE_FRAMES, ...MESSAGE_BOTTLES, ...CARPETS, ...STOOLS, ...BALLOONS, ...SPRAYS, ...SEEDS, ...BASKETS, ...PLUSH_ANIMALS,
  ...FLAGS, ...CHESTS, ...COAL_BAGS, ...CARS, ...CAT_DANCERS, ...FLOWER_TUBS, ...XMAS_BOXES,
  ...CLOCKS, ...INSECTS, ...YARN, ...SNACKS, ...CATNIP, ...FISH_THINGS, ...MEDICINES, ...MAGIC, ...PUMPKINS, ...WATERING_CANS, ...TUMBLEWEEDS, ...CANNONS, ...BOOMERANGS, ...PLANES, ...CRAWLERS, ...VASES, ...SURPRISES, ...PAINT_CANS, ...XMAS_TREES,
  ...MUSIC_BOXES, ...SLEDS, ...SNOWBALLS, ...ROLLING_BALLS,
};
