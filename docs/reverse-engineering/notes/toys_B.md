# Toys group B: bowls, balls, 3D toys

Ported: Python `tools/toybeh/<Name>.py`, JS `faithful/toybeh/<Name>.js`, shared bases
`_sprite_bowl`, `_sprite_ball`, `_toy_sprite3d` (.py/.js). Sounds and surfaces go through
`_foley` (another group's).

Verification: `FIXTURES` cases (Kitchen bowls; Adoption Center Bone, Milk Bottle, Rubber Star
Ball x2, Yarn Ball) pass Python vs JS. These cases leave the toys at rest. A scratch harness also
set speed, heading, bounce and height on every toy at tick 0 and compared 250 ticks of state,
events and the rand state. Python and JS matched for Adoption Center products 0/1/2 and Kitchen 0/2.
That run covered the roll groups, kind-5 foley, landing foley (surface contact, toy-bank sounds),
the 3D bounce rand pair and the Yarn trail box.

## Bowls (Brown Water, White Water, Green Cat Food, Gray Dog Food): shared code
All four are thin DLLs over the exe's Sprite_Bowl. The DLL code is only InitToyExtraCode and
PlayFoleySound:
- Brown vs White: only adj[6] (9 / 0) and the adj[10] base (30 / 28) differ.
- Green vs Gray: only adj[6] (3 / 10) and adj[7] (2 / 1) differ.
- Water foley picks the sound with `(rand()>>2)%2`; food foley always plays sound 0. Food bowls
  set capacity 5 on both paths.

Each bowl draws 1 rand() in the Sprite_Bowl ctor 0x00571640 (refill timer), then 8 in
InitToyExtraCode, so 9 rand() at creation.

RunAlways 0x005718A0 counts the refill timer down. A refill only happens when the bowl is filled
and its level is above 0, so an untouched bowl never draws there. **The framework has no per-toy
RunAlways hook:** `run_always` / `runAlways` is written, but nothing calls it yet.

Pet-driven methods, not ported:
- Eat / Fill / Drink handlers
- RunClicksGrabbed 0x00571A90, RunClicksDropped 0x00571AB0
- AddInHostExtraCode 0x00571D40, RemInHostExtraCode 0x00571DE0
- Draw mode 2 (FrontA): written as `draw_front_items`, but nothing calls it

All of these are listed in `_sprite_bowl.py`'s docstring.

## Rubber Star Ball (Sprite_Ball)
InitToyExtraCode draws 10 or 11 rand(). The 11th happens when the jump-table roll is 5..99.
PlayFoleySound 0x10001300 handles kinds 1 and 4. RunUpdate is Sprite_Ball::RunUpdate 0x0056FB60,
which is in `_sprite_ball` and reusable by the other Sprite_Ball toys (Rubber Duo, Hair, Jingle,
Soccer, Tennis, Circus balls).

## Yarn Ball (Sprite_Ball + thread)
- The ctor draws no rand(). InitToyExtraCode draws 11.
- RunUpdate 0x10001470 is ported: trail shift, phase, the dirty box (`vars['dirty']`).
- Draw 0x100017A0 draws the thread pixels (`scene.draw_thread`), then the frame. The trail comes from the draw rect log
  +0x3BA4 that AlpoSprite::RunAlways fills every frame (sceneleft.md).
- XSprite+0x138 = 1 makes XStage redraw the toy every frame. It is stored as `vars['s138']`.

## Bone, Milk Bottle (ToySprite3D: ballz toys)
Each DLL's InitToyExtraCode calls ToySprite3D::InitToyLnzAndScp 0x005686A0 first, then draws 7
rand() when `first`.

InitToyLnzAndScp loads the LNZ with seed 0. LinezCache::_parseFile then calls **srand(0)**, which
**reseeds the global rand stream**. After that come 150 ScriptRand draws and 1 LoadScripts draw;
PopScript draws 0 here (scriptvm). The LNZ parse adds no draws for BONE/MILK.

Ported as srand(0) + 151 draws (PORT): no Linez, XBallz, BallState or fudgers are built. The
reseed assumes the LNZ loads on the main thread. MSVCRT rand state is per thread; to confirm.

RunUpdate 0x005688F0 is ported as far as adj[10] and the bounce rand pair. The drift target is
kept in vars; the fudgers, rest pose and PopScriptOnHoldPoint are not modelled.

Draw is ScriptSprite::Draw (ballz). PORT: the port blits the 2D <base>.flm frame instead. In the
original, ToySprite3D::InitToyResources loads no main strip at all.

Foley:
- Bone: kind 2 plays `(rand()>>2)%13`.
- Milk: jump table on kinds 0, 1/4, 5.

Milk's RunUpdate adds RunUpdateTugging, which returns unless the bottle is grabbed.

## Framework requests
1. A per-toy RunAlways hook (bowls): in `step()`'s RunAlways pass, call `b.run_always(run, p)`
   when it is defined. The hook re-arms itself.
2. ToySprite3D / ScriptSprite toy support:
   - ballz drawing and the rect (the toys now use a 2D strip stand-in)
   - BallState / fudgers
   - script stack
   - the srand(0) reseed belongs there too
3. A pixel-run draw hook for Yarn Ball's thread (only once pets can hold toys).
4. Resting toys keep empty rects (frame 0, l==r) and are never drawn. This affects all toys.

## Open questions
- Area +0x10C, read by the bowl RunAlways refill push (stand-in `None`).
- s_SoundInit timing (the `_foley` stand-in sets it on the first foley).
- Whether MSVCRT's per-thread rand state matters for the LNZ reseed.
