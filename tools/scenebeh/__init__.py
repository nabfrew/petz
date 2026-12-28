"""Per-scene prop behaviour: the Area DLLs' RunUpdate / RunClicks overrides, one module per
scene (tools/sceneanim.py loads scenebeh.<Scene>; faithful/scenebeh/<Scene>.js mirrors each).

Module interface:
  init(run)        after the static build, in the DLL's creation order: the filmstrip state
                   and fields each Init leaves, including any rand() it draws
  update(run)      optional: the area's RunUpdate tail (runs after the props each tick)
  PROPS            {sprite id: class}; the class is built as cls(run, p) and has
                   update(run, p) (the Host-vtable RunUpdate override) and optionally
                   click(run, p) (RunClicks: run.mouse is (x, y) for the tick of a click)

Sprite fields named hNNN are the DLL's Host-sub-object offsets (sprite + 0x3430 + NNN), the
offsets the RunUpdate/RunClicks code uses; sNNNN are sprite offsets.
"""
