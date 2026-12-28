// What class each thing belongs to, as a number. Pets remember things by it, so these numbers are in what players
// have saved: they never change, and a new thing gets a new one.

/** Toys and clothes, by the names of their files, numbered on from the first. */
const NUMBERED: readonly (readonly [first: number, names: string])[] = [
  [10000, `Red Toy Car, Auto-Rolling Ball, Beach Ball, Rubber Duo Ball, Hair Ball, Jingle Ball, Rubber Star Ball, Yarn Ball,
    Wicker Basket, Fish Bone, Bone, Red Cat Food Bowl, Green Cat Food Bowl, Gray Dog Food Bowl, Blue Dog Food Bowl, Flowers,
    Butterfly, Catnip Plant, Plate of Leftovers, White Water Bowl, Brown Water Bowl, Wood Cat Brush, Blue Dog Brush, Catz Plush,
    Dogz Plush, Wool Chew Doll, Cuckoo Clock, Hermit Crab, Yellow Cat Dancer, Pom-Pom, Cheese, Cheese Crumb, Music Box,
    Milk Bottle, Paint Can, Paint Brush, Blue Picture Frame, Red Picture Frame, Yellow Picture Frame, Blue Pillow, Satin Pillow,
    Red Pillow, White Pillow, Burlap Scratching Post, Wool Scratching Post, Surprise, Surprise Lid, Bubble Maker, Bubble,
    Daisy Seeds, Daisy, Rose Seeds, Rose, Tulip Seeds, Tulip, Green Shell, Purple Shell, Red Shell, White Shell, Flea Spray Bottle,
    Flea Mist, Perfume Spray Bottle, Perfume Mist, Water Spray Bottle, Water Mist, Driftwood, Stick, Beef Treat Box, Beef Treat,
    Chicken Treat Box, Chicken Treat, Fish Treat Box, Fish Treat, Candy Hearts, Candy Heart, Bone Treat Box, Bone Treat,
    Red Boomerang, Green Flying Disk, Yellow Flying Disk, Tug Toy, Watering Can, Goldfish Bowl, Goldfish, Fish Food, Sled,
    Hearts Mug, Stars Mug, Striped Mug, Coal Bag, Coal, Carrot Seeds, Carrot, Snowballz, Arrowhead, Fossil, Longhorn Skull,
    Rattlesnake Tail, Red And Yellow Circus Ball, Striped Circus Ball, Gold Hoop, Silver Hoop, Soccer Ball, Tennis Ball, Bug Barn,
    Chewy Sneaker, Leprechaun, Art Deco Clock, School Clock, Jack O'Lantern, Brown Picture Frame, Green Picture Frame,
    Propeller Plane, Carnation Seeds, Carnation, Violet Seeds, Violet, Love Potion Bottle, Love Mist`],
  [10120, `Xmas Ornament Box, Xmas Ornament, Xmas Light Box, Xmas Light, Xmas Tree, Short Stool, Tall Stool, Flea Circus, Red Balloon,
    Green Balloon, Blue Balloon, Confetti Ball, Healthy Treat Box, Healthy Treat, Marble Vase, Circus Cannon, Treasure Chest,
    Beetle, Blue Butterfly, Red Butterfly, Snake Basket, Mosquito, Brown Message Bottle, Clear Message Bottle,
    Green Message Bottle, Flute, Blue Carpet, Green Carpet, Genie Lamp, Desert Tortoise, Red Round Pillow, Blue Tasselled Pillow,
    Olive Treat Dish, Olive Treat, Cotton Candy Treat Box, Cotton Candy Treat, Popcorn Treat Box, Popcorn Treat, Coconut,
    DoubloonA, DoubloonB, DoubloonC, Medicine Bottle, Parrot Plush, Pirate Flag, ScarabA, ScarabB, Diamond, Emerald, Ruby,
    Sapphire, Pirate Skull, Tumbleweedz, Red Feather, Blue Feather, Purple Feather`],
  [15000, `Glasses, Sunglasses, Arrow Hat, Blue Baseball Cap, Pink Bow, Black Cap, Crown, White Fedora, Flower Hat, Party Hat,
    Wedding Veil, Sorcerer Hat, Plaid Pants`],
  [15014, `Sorcerer Pants, Pink Socks, Red Socks, White Socks, Argyle Sweater, Black Sweater, Flower Shirt, Gray Sweater, Hawaiian Shirt,
    Maroon Sweater, Orange Sweater, Pink Sweater, Plaid Sweater, Clown Shirt, Red Sweater, Sorcerer Shirt, Blue Mittens,
    Green Mittens, Red Mittens, Tan Rib Mittens, Blue Socks, Cotton Socks, Plaid Socks, Red Winter Socks, Blue Ski Goggles,
    Dark Ski Goggles, Red Ski Goggles, Yellow Ski Goggles, Earmuffs SnowHost, Glasses SnowHost, Hat SnowHost, Sox Dark SnowHost,
    Sox Preppy SnowHost, Sweater Pink SnowHost, Sweater Plaid SnowHost, Spur Left WestHost, Spur Right WestHost,
    Cowboy Hat WestHost, Sombrero WestHost, Mustache WestHost, Sherrif Star WestHost, Mexican Shirt WestHost, Cowboy Vest WestHost,
    Cowboy Boots WestHost`],
  [15059, `Santa Beard, Uncle Sam Beard, Funky Glasses, Antennae, Antlers, Grey Beret, Bunny Ears, Desert Camouflage Cap,
    Jungle Camouflage Cap, Coyboy Hat, Devil Horns, Fez, Easter Hat, Golf Hat, Halo, Knight Helmet, Knit Cap, Mohawk, Pilgrim Hat,
    Santa Hat, Scout Hat, Tie Dye Hat, Top Hat, Uncle Sam Hat, Viking Helmet, Witch Hat, Ameoba Pants, Bunny Pants,
    Desert Camouflage Pants, Jungle Camouflage Pants, Chainmail Pants, Golf Pants, Heart Pants, Buckskin Pants, Leopard Pants,
    Pilgrim Pants, Easter Pants, Duck PJ Pants, Reindeer Pants, Santa Pants`],
  [15117, `Jughead Hat CircHost, RingMaster Hat CircHost, Clown Pants CircHost, Sox Dark CircHost, Clown Sweater CircHost,
    RingMaster Sweater CircHost, Epaulets Left SouthHost, Epaulets Right SouthHost, Admiral Hat SouthHost, Pirate Hat SouthHost,
    Admiral Shirt SouthHost, Pirate Shirt SouthHost, Giraffe Sweater, Blue Vest, Clown Sweater`],
  [15133, `Daredevil Sweater, Explorer Sweater, Circus Sweater, Chaps, Clown Pants, Daredevil Pants, Denim Pants, Elephant Pants,
    Explorer Pants, Giraffe Pants, Lion Pants, Princess Pants, Tiger Pants, Wrap Pants, Zebra Pants, Elephant Sweater,
    Lion Sweater, Pirate Shirt, Princess Shirt, Red Vest, Tiger Sweater, Zebra Sweater, Sheriff Badge, Eye Patch, Bowler Hat,
    Clown Hat, Daredevil Hat, Feather Hat, Fedora Hat, Giraffe Hat, Flowered Kerchief, Red Kerchief, Mate Hat, Orange Hat,
    Outlaw Hat, Pirate Hat`],
  [15170, 'Princess Hat, Sheriff Hat'],
  [15173, `Turban, Lion Mane, Zebra Mane, Clown Nose, Elephant Nose, Sphinx Beard ArabHost, Jones Hat ArabHost, Sphinx Hat ArabHost,
    Jones Knife ArabHost, Jones Pants ArabHost, Sphinx Pants ArabHost, Jones Shirt ArabHost, Elephant Ears, Circus Pants,
    Leather Pants, Ripped Pants, Camping Socks, Sheriff Vest`],
];
const things = new Map(NUMBERED.flatMap(([first, names]) => names.split(/,\s+/).map((name, i): [string, number] => [name, first + i])));

export const HAND = 0x64, CASE = 0xC9, MOUSE = 0x12C;
/** Nobody, or a mere place. */
export const NOTHING = 0xD3;
things.set('Dirt', 0xCB).set('Hole', 0xCF);

/** What scenes have by themselves, wherever it is ... */
const SCENERY: Readonly<Record<string, number>> = { adpt: 0xC8, 'case:door': 0xCC, hart: 0xCE, banner: 0x65,
  ...Object.fromEntries(['DistantDog', 'ActCold', 'RunAndSlide', 'distantDog', 'actCold', 'runAndSlide'].map((name) => [name, NOTHING])) };
const MOUSE_HOLE = 0xD0, TOY_CLOSET = 0xD2, CLOTHES_CLOSET = 0xCA, FURNITURE = 0xD1;

/** All that a pet can have met before it was born: every toy, every piece of clothing, and mice. */
export const ALL: readonly number[] = [...things.values(), MOUSE];
/** A toy or piece of clothing. */
export const numberOfThing = (name: string | null | undefined): number | null => things.get(name!) ?? null;
export const isScenery = (id: string): boolean => Object.hasOwn(SCENERY, id);
/** Something that belongs to a scene, by its name there. */
export function numberOfScenery(id: string, scene: string | null): number {
  if (id.startsWith('lair')) return MOUSE_HOLE;
  if (id === 'closet') return scene === 'Toy_Closet' ? TOY_CLOSET : CLOTHES_CLOSET;
  return SCENERY[id] ?? FURNITURE;
}
