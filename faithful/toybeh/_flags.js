// The AlpoSprite flags the toy classes' ctors leave (mirror): the toys (class 0 of their DLL) whose last ctor write leaves the flag 0.
// +0x365C (GetBaskable, vslot 0x140) = 0
const NOT_BASKABLE = new Set([
  'Arrowhead', 'Beetle', 'Blue Balloon', 'Blue Butterfly', 'Blue Carpet',
  'Blue Picture Frame', 'Blue Pillow', 'Blue Tasselled Pillow', 'Brown Picture Frame',
  'Burlap Scratching Post', 'Circus Cannon', 'Confetti Ball', 'Desert Tortoise',
  'Flea Circus', 'Flute', 'Fossil', 'Goldfish Bowl', 'Green Balloon', 'Green Carpet',
  'Green Picture Frame', 'Hermit Crab', 'Longhorn Skull', 'Mosquito', 'Pirate Flag',
  'Rattlesnake Tail', 'Red Balloon', 'Red Butterfly', 'Red Picture Frame', 'Red Pillow',
  'Red Round Pillow', 'Satin Pillow', 'Short Stool', 'Sled', 'Snake Basket', 'Snowballz',
  'Surprise', 'Tall Stool', 'Treasure Chest', 'Tumbleweedz', 'Watering Can', 'White Pillow',
  'Wicker Basket', 'Wool Scratching Post', 'Xmas Tree', 'Yellow Picture Frame']);
// +0x365D (GetCaseable, vslot 0x144) = 0
const NOT_CASEABLE = new Set([
  'Beetle', 'Blue Balloon', 'Blue Butterfly', 'Circus Cannon', 'Desert Tortoise',
  'Green Balloon', 'Hermit Crab', 'Mosquito', 'Pirate Flag', 'Red Balloon', 'Red Butterfly',
  'Sled', 'Snowballz', 'Treasure Chest', 'Tumbleweedz']);
// +0x365E (GetHoleable, vslot 0x14C) = 0
const NOT_HOLEABLE = new Set([
  'Arrowhead', 'Beetle', 'Blue Balloon', 'Blue Butterfly', 'Blue Carpet',
  'Blue Picture Frame', 'Blue Pillow', 'Blue Tasselled Pillow', 'Brown Message Bottle',
  'Brown Picture Frame', 'Burlap Scratching Post', 'Circus Cannon', 'Clear Message Bottle',
  'Confetti Ball', 'Desert Tortoise', 'Fish Food', 'Flea Circus', 'Flute', 'Fossil',
  'Goldfish Bowl', 'Green Balloon', 'Green Carpet', 'Green Message Bottle',
  'Green Picture Frame', 'Hermit Crab', 'Longhorn Skull', 'Marble Vase', 'Mosquito',
  'Pirate Flag', 'Rattlesnake Tail', 'Red Balloon', 'Red Butterfly', 'Red Picture Frame',
  'Red Pillow', 'Red Round Pillow', 'Satin Pillow', 'Short Stool', 'Sled', 'Snake Basket',
  'Snowballz', 'Surprise', 'Tall Stool', 'Treasure Chest', 'Tumbleweedz', 'Watering Can',
  'White Pillow', 'Wicker Basket', 'Wool Scratching Post', 'Xmas Tree',
  'Yellow Picture Frame']);
// +0x366A (GetSaveable, vslot 0x178) = 0
const NOT_SAVEABLE = new Set([
  'Beetle', 'Blue Balloon', 'Blue Butterfly', 'Green Balloon', 'Mosquito', 'Red Balloon',
  'Red Butterfly', 'Snowballz', 'Tumbleweedz']);
// +0x3660 (GetPresable, vslot 0x154) = 0
const NOT_PRESABLE = new Set([
  'Arrowhead', 'Beetle', 'Blue Balloon', 'Blue Butterfly', 'Blue Carpet', 'Blue Picture Frame',
  'Blue Pillow', 'Blue Tasselled Pillow', 'Brown Message Bottle', 'Brown Picture Frame',
  'Burlap Scratching Post', 'Circus Cannon', 'Clear Message Bottle', 'Confetti Ball',
  'Desert Tortoise', 'Flea Circus', 'Flute', 'Fossil', 'Goldfish Bowl', 'Green Balloon',
  'Green Carpet', 'Green Message Bottle', 'Green Picture Frame', 'Hermit Crab', 'Longhorn Skull',
  'Mosquito', 'Pirate Flag', 'Rattlesnake Tail', 'Red Balloon', 'Red Butterfly',
  'Red Picture Frame', 'Red Pillow', 'Red Round Pillow', 'Satin Pillow', 'Short Stool', 'Sled',
  'Snake Basket', 'Snowballz', 'Surprise', 'Tall Stool', 'Treasure Chest', 'Tumbleweedz',
  'Watering Can', 'White Pillow', 'Wicker Basket', 'Wool Scratching Post', 'Xmas Tree',
  'Yellow Picture Frame']);

// The flags after the class ctor, on a sprite just made (SceneRun.dllNew).
export function applyFlags(t, index, clothes = false) {
  const v = t.vars, name = t.toy;
  if (clothes) Object.assign(v, { f365C: false, caseable: false, f365E: false, saveable: false });
  else if (index) {
    v.caseable ??= v.f365D ?? false;
    v.saveable ??= v.f366A ?? true;
  } else {
    Object.assign(v, { f365C: !NOT_BASKABLE.has(name), caseable: !NOT_CASEABLE.has(name),
      f365E: !NOT_HOLEABLE.has(name), saveable: !NOT_SAVEABLE.has(name),
      f3660: !NOT_PRESABLE.has(name) });
  }
}
