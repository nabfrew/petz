"""The AlpoSprite flags the toy classes' ctors leave (mirror: faithful/toybeh/_flags.js).

The AlpoSprite ctor 0x00520110 sets +0x365C baskable, +0x365D caseable, +0x365E holeable = 0 and
+0x3667 grabable, +0x366A saveable = 1 (0x005202A6..0x00520301); the exe's Sprite_* ctors and the
toy DLLs' own ctors set the others.  The lists: the toys (class 0 of their DLL) whose last ctor
write leaves the flag 0; every other toy has it 1.  Read by the carrying case (tools/caseshelf.py
get_drop_test), the closets (tools/closet.py), Cleanup (tools/shellmenu.py), the Wicker Basket
(toybeh/_sprite_bask.py) and the holes (tools/digsprites.py)."""

# +0x365C (GetBaskable, vslot 0x140) = 0
NOT_BASKABLE = {
    'Arrowhead', 'Beetle', 'Blue Balloon', 'Blue Butterfly', 'Blue Carpet',
    'Blue Picture Frame', 'Blue Pillow', 'Blue Tasselled Pillow', 'Brown Picture Frame',
    'Burlap Scratching Post', 'Circus Cannon', 'Confetti Ball', 'Desert Tortoise',
    'Flea Circus', 'Flute', 'Fossil', 'Goldfish Bowl', 'Green Balloon', 'Green Carpet',
    'Green Picture Frame', 'Hermit Crab', 'Longhorn Skull', 'Mosquito', 'Pirate Flag',
    'Rattlesnake Tail', 'Red Balloon', 'Red Butterfly', 'Red Picture Frame', 'Red Pillow',
    'Red Round Pillow', 'Satin Pillow', 'Short Stool', 'Sled', 'Snake Basket', 'Snowballz',
    'Surprise', 'Tall Stool', 'Treasure Chest', 'Tumbleweedz', 'Watering Can', 'White Pillow',
    'Wicker Basket', 'Wool Scratching Post', 'Xmas Tree', 'Yellow Picture Frame'}
# +0x365D (GetCaseable, vslot 0x144) = 0
NOT_CASEABLE = {
    'Beetle', 'Blue Balloon', 'Blue Butterfly', 'Circus Cannon', 'Desert Tortoise',
    'Green Balloon', 'Hermit Crab', 'Mosquito', 'Pirate Flag', 'Red Balloon', 'Red Butterfly',
    'Sled', 'Snowballz', 'Treasure Chest', 'Tumbleweedz'}
# +0x365E (GetHoleable, vslot 0x14C) = 0
NOT_HOLEABLE = {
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
    'Yellow Picture Frame'}
# +0x366A (GetSaveable, vslot 0x178) = 0
NOT_SAVEABLE = {
    'Beetle', 'Blue Balloon', 'Blue Butterfly', 'Green Balloon', 'Mosquito', 'Red Balloon',
    'Red Butterfly', 'Snowballz', 'Tumbleweedz'}

# +0x3660 (GetPresable, vslot 0x154; what goes in the Surprise: toybeh/Surprise.py) = 0
NOT_PRESABLE = {
    'Arrowhead', 'Beetle', 'Blue Balloon', 'Blue Butterfly', 'Blue Carpet', 'Blue Picture Frame',
    'Blue Pillow', 'Blue Tasselled Pillow', 'Brown Message Bottle', 'Brown Picture Frame',
    'Burlap Scratching Post', 'Circus Cannon', 'Clear Message Bottle', 'Confetti Ball',
    'Desert Tortoise', 'Flea Circus', 'Flute', 'Fossil', 'Goldfish Bowl', 'Green Balloon',
    'Green Carpet', 'Green Message Bottle', 'Green Picture Frame', 'Hermit Crab', 'Longhorn Skull',
    'Mosquito', 'Pirate Flag', 'Rattlesnake Tail', 'Red Balloon', 'Red Butterfly',
    'Red Picture Frame', 'Red Pillow', 'Red Round Pillow', 'Satin Pillow', 'Short Stool', 'Sled',
    'Snake Basket', 'Snowballz', 'Surprise', 'Tall Stool', 'Treasure Chest', 'Tumbleweedz',
    'Watering Can', 'White Pillow', 'Wicker Basket', 'Wool Scratching Post', 'Xmas Tree',
    'Yellow Picture Frame'}


def apply(t, index, clothes=False):
    """The flags after the class ctor, on a sprite just made (SceneRun.dll_new).  A DLL's other
    classes (index 1: a box's treats, a packet's seeds 0x0057ED30, the Cheese's crumbs 0x00578380)
    are not caseable unless their module says so (the paint brush: +0x365D = 1).  Sprite_Clot_Flat
    0x00573A10 / _More 0x00573E10: +0x365C..+0x365E are the ctor's 0, +0x3668 = +0x366A = 0
    (0x00573AF7, 0x00573AFD)."""
    v, name = t['vars'], t['toy']
    if clothes:
        v.update(f365C=False, caseable=False, f365E=False, saveable=False)
    elif index:
        v.setdefault('caseable', v.get('f365D', False))
        v.setdefault('saveable', v.get('f366A', True))
    else:
        v.update(f365C=name not in NOT_BASKABLE, caseable=name not in NOT_CASEABLE,
                 f365E=name not in NOT_HOLEABLE, saveable=name not in NOT_SAVEABLE,
                 f3660=name not in NOT_PRESABLE)
