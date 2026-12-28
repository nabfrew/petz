# Toys group A: beach and South Seas toys, the default foley

Ported: Python `tools/toybeh/<Name>.py`, JS `faithful/toybeh/<Name>.js` for Beach Ball, Green Flying
Disk (Dogz CD only), Coconut, Parrot Plush, Pirate Flag, Red Butterfly and Hermit Crab. Also
`tools/toybeh/_foley.py` / `faithful/toybeh/_foley.js`, the exe's default `AlpoSprite::PlayFoleySound`
0x00522EC0 and the helpers the toys share.

## rand() draws at creation

| toy | ctor | InitToyExtraCode (first) | total |
|---|---|---|---|
| Beach Ball | 0 | 8 | 8 |
| Green Flying Disk | 0 | 7 | 7 |
| Coconut | 0 | 4 | 4 |
| Parrot Plush | 0 | 8 | 8 |
| Pirate Flag | 0 | 2 | 2 |
| Red Butterfly | 0 | 1 | 1 |
| Hermit Crab | 1 (Sprite_Crab ctor: hiding timer) | 4 | 5 |

When `first` is false, InitToyExtraCode draws nothing. Parrot Plush still clears +0x3C80..+0x3C94
and registers its Plan and Goal on that path.

## _foley: AlpoSprite::PlayFoleySound 0x00522EC0 and helpers
- On the first call it sets `s_SoundInit` 0x00643238, which is process-global. PORT: the port
  keeps it per run (`run.alpo_sound_init` / `run.alpoSoundInit`). Until it is set,
  PlaySurfaceContactSound does nothing and draws no rand().
- kind 1 first calls PlaySurfaceContactSound 0x00523500, which plays a global-bank sound by the
  surface-adjacency value at the draw point:
  - adj 0: sound 0x4F + r%7
  - adj 1..2: sound 0x48 + r%7
  - anything else: no sound and no draw
- flavor -1 is replaced by adj[7]. The flavor then picks a table:
  - 8
  - 10/17/19/21
  - 11/12/23
  - 13
  - the default
- The table maps the kind to (n, base), which plays global sound base + rand()%n. Some entries
  are a fixed sound instead. Kinds 17/18 stop all sounds first. A kind the table does not list
  plays nothing.
- Shared helpers, all exe code:
  - `surface_at` / `surface_adj_at` / `horizon_at`: Area vslots 0x64/0x68/0x6C. No area DLL
    overrides them, so they read the SurfaceMap; the horizon is 0.
  - `world_boundary`: Area vslot 0xA4. The base is the playpen ± 200. Beach and South Seas
    Island also move the top up by 1000. PORT: the other areas' overrides (Adoption Center,
    Arabia, Back Yard, Gypsy Circus, Snow Scene, Wild West) are not transcribed.
  - `clip_to_playpen` 0x00522540 and `set_draw_rect` 0x005221C0.
- Sounds are logged three ways:
  - toy-bank `PlaySoundIndex` (vslot 0x2A8) → `run.sound(t, idx, loop, vol, a, b)`
  - global bank → `run.event(t, 'sound_global', idx)`
  - XSoundStopAll → `run.event(t, 'sound_stop_all')`

## Per toy
- **Beach Ball** (Sprite_Ball): InitToyExtraCode 0x100012C0, RunUpdate 0x10001400 and
  PlayFoleySound 0x100016E0 are ported.
  - RunUpdate picks the roll group from the speed level (≤1, ≤10, more) and a heading class.
  - The heading class is `n = (int)(2(PI+angle)/PI)`, then `max(n, 3)`. Bug, kept: it should
    clamp with min. Because it uses max, the class is always 3, so a rolling ball only ever
    pushes UsedG or UsedH. The one exception is angle ≥ PI, which gives class 4. Class 4
    indexes past the 9-entry table into the two pointers after it, 'Sprite_Ball_B2' and
    'XDownload'. Neither is a group in the strip, so nothing is pushed.
  - A counter +0x3C78 moves one step a tick towards the level; it restarts when the class
    changes.
- **Green Flying Disk** (Sprite_Toss): InitToyExtraCode 0x10001120 and PlayFoleySound 0x10001230
  are ported.
  - Sprite_Toss::RunUpdate 0x00582480: the physical path is ported. The flight path
    0x005824B0.. (throw countdown, bobbing, DroppedA/RestingA on landing, PushEventToAllPetz(5)) is
    reached only after `RunClicksDropped` 0x00582950 (cursor) clears GetPhysical. PORT: it is
    not transcribed; the port raises if it is ever reached.
  - Slot 0x2F0 = Sprite_Toss::SetFlyingLoop 0x00582AB0.
- **Coconut** (Sprite_Shel): InitToyExtraCode only. Foley passes through to the default.
- **Parrot Plush** (Sprite_Chew):
  - The DLL ctor sets +0x3C7C to -1.
  - InitToyExtraCode 0x100012C0 writes adj[11] by pushing the divisor register (ecx = 0xB) as
    the index.
  - RunUpdate 0x10001610 scans the area's sprites (self included, last first) for one that
    touches the parrot. It counts 14 bumps, then squawks: an own sound r%6, a cooldown from
    0x100044C8, a group r%11 from 0x10006144 and PushEventToAllPetz(0xD).
  - PlayFoleySound 0x100018D0 squawks too (pc20 when idle), then runs the default.
  - Pet-driven, not ported: SetUsed 0x10001830, PatchDownloadedScripts 0x10001970, and the
    Plan/Goal registration.
- **Pirate Flag** (own class on ToySprite):
  - It has two strips. JS loads `<base>_FLAPLARGE` in `static preload`.
  - The flap state machine 0x10001710 is a percentChance chain. Two bugs are kept:
    - States 2 and 3 push 'Resting', which the strip does not have, so nothing is pushed and the
      state still becomes 0.
    - Entering state 4 pushes 'FlappingLarge' onto the base strip, which does not have it. The
      FlapLarge strip becomes current only at the next pick.
  - Sound delay table: 0x10003468.
  - RunClicksDropped 0x100016A0 (cursor) is not ported.
- **Red Butterfly** (Sprite_FBug, exe): the whole flight is ported as class `FBug`. Blue
  Butterfly and Beetle (other groups) can reuse it.
  - The ctor makes it non-physical.
  - On the first tick it flies towards the playpen centre (FlyLeft/FlyRight).
  - States: 1 FlyLeft, 2 FlyRight, 3 RightToFront, 4 LeftToFront, 5 FrontToRight,
    6 FrontToLeft, 7 FlyFront, 8 Land, 9 landed, 10 Takeoff. The transitions are in
    0x00577BC0; the motion is in 0x00577770. The turns interpolate dx over the group's frame
    count.
  - Leaving the playpen above or below it, or 3% of the time sideways, calls
    SetShouldIBeDeleted(1): the sprite moves to the Crib.
  - The DLL's slot 0x2F0 is empty. The 188-slot vtable survey missed slot 0x2F0: Sprite_FBug
    and Sprite_Toss have 189 slots.
  - SetUsed 0x00578260 (pet: sets +0x3C8C, so a landed bug takes off): tools/toybeh/Red_Butterfly.py.
- **Hermit Crab** (Sprite_Crab, exe): the ctor (1 rand), InitToyExtraCode, and RunUpdate 0x00574730
  are fully ported.
  - In the shell: the timer is 210 + r%1400. When it runs out, the crab comes out (CrabA,
    SetGrabable(0)).
  - Walking:
    - The crab hides when a pet touches it, when the cursor is inside its rect, or when the
      timer reaches 0.
    - Slow mode decelerates by 0.2 a tick and pushes WalkA at pc5. Scuttle mode is speed
      0.5..6, WalkA/B/C by speed.
    - Off-playpen it heads for the playpen centre (atan2). Then SmoothPolarOffset and a
      horizon floor.
  - After a pet-touch hide, the code falls into the walking tail, so the new timer is one less.
    This is kept, though the port has no pets.
  - GetNonGrabbableFlyingSprite 0x10001360 returns true (pet/cursor query).

## Verification
- Every toy has `FIXTURES` (Beach: Beach Ball ×2, Green Flying Disk, Hermit Crab ×3 including a
  click; South Seas Island: Coconut, Parrot Plush, Pirate Flag ×2 including a FlapLarge turn, Red
  Butterfly ×2). Generated to scratch, Python and JS agree (`node --test` with
  `SCENEANIM_FIX`). The Beach and South_Seas_Island scene fixtures, regenerated to scratch, pass
  too.
- What the fixtures do not reach, because the port has no pets or cursor:
  - Parrot squawks: the scene props carry no adj list and toys have adj2 ∉ {5, 6, 0x3F}.
  - The disk's kind-1 foley.
  - The ball's rolling groups, except under a scratch harness that sets speed and heading.
