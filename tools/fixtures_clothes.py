#!/usr/bin/env python3
"""Session fixtures for dressing (tools/clothes.py), for tools/oberon.py FIXTURES /
tools/gen_sceneanim_fixtures.py (as tools/fixtures_solo2.py)."""


def _drag(f0, a, b, n=8):
    """A left-button drag for a fixture's `mouse` (tools/oberon.py _drag)."""
    m = {str(f0): [['press', a[0], a[1]]]}
    for k in range(1, n + 1):
        m[str(f0 + k)] = [['move', a[0] + (b[0] - a[0]) * k // n, a[1] + (b[1] - a[1]) * k // n]]
    m[str(f0 + n + 1)] = [['release', b[0], b[1]]]
    return m


NOW = 946684800

FIXTURES = [
    # a Calico out, Ctrl+C at frame 5 (it comes out in the Clothes Closet at frame 60 and walks onto
    # the rug); the Giraffe Sweater (Sprite_Clot_Flat) dragged from the shelf onto it at frame 107:
    # Clot::DropOnPet -> PutOnNearestEmptySlot (the Flat records recolour its body), CreateHeadShot,
    # PushEvent(0xF) -> PetSprite::EventClothed: AddGoal(GoalClothed 0x12, 0x63) -> GoalClothed
    # (Metascript UAction 0x17C..0x17E); the item SetShouldIBeDeleted.  The Witch Hat
    # (Sprite_Clot_More: the CLOTHES ballz wearing the hat, tools/toyballz.py) taken out at frame 145 and
    # dropped on its head at 152 (an Add item: 32 added balls, event 0xF again); pulled off by a hat ball
    # at frame 175 (PetSprite::RunClicks' HitTestForClothes branch: RemoveItemFromPet, a new item
    # DLLNew'ed on the cursor, PushEvent(0x10)) and dropped on the floor at 182
    # (ToySprite3D::RunClicksDropped: the resting rotation into its fudgers), where it lies as ballz.
    # Re-timed: loading the CLZ / LNZ reseeds rand() from the clock, the Calico sits elsewhere at 175
    # (all three drags follow where it sits; tools/gen_sceneanim_fixtures.py `expect` says when they miss)
    {'name': 'Clothes Closet: a sweater and a hat land on a Calico, the hat pulled off onto the floor',
     'expect': {'events': {'pushEvent:15': 2, 'pushEvent:16': 1}},
     'seed': 1, 'now': NOW, 'timer': True, 'frames': 230,
     'registry': {'First Time Run': 0, 'Pets in Playpen': [3000, 0]},
     'adopted': [{'id': 3000, 'species': 0, 'lnz': 'Catz/Calico/LNZ/CA.lnz', 'age': 100}],
     'mouse': {**_drag(100, (248, 139), (72, 637), 6), **_drag(145, (380, 139), (86, 682), 6),
               **_drag(175, (91, 637), (520, 650), 6)},
     'keys': {'5': [3]}},
]
