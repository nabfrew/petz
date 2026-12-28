"""Gives .pet files to the original's own code: does Petz 4 take what "Copy Petz" writes (modern/src/sim/files/to-original.ts)?

It runs the machine code of the user's own Petz 4 under emulation (tools/emu_family.py): the original
loads each file as from its folder "Adopted Petz", brings the pet out and saves it again. Windows and drawing are not part
of that, so it does not show that the real program is content with the pet, only that its loading code is.

Needs game/ (tools/unpack.py) and Python with `unicorn` (tools/requirements.txt). It writes nothing.

    cd modern; PETZ_COPIES=<an empty folder outside the project> npx vitest run tests/sim/copy-pet.test.ts; cd ..
    python tools/original_loads.py <that folder, or some .pet files>

Ends with 0 when every file was taken and came out with the same looks and clothes, and one that was spoilt on purpose was
not. No part of `npm test`: it takes a minute or two.
"""
import glob
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
LOOKS = ('linez_1e274', 'linez_3c4e8', 'clothing_specs')
# Where the portrait is in memory; the name, which the original takes from the file's; and whether it is a new day.
OF_THE_MOMENT = ('.thumb_ptr', '.ancestry.name', '.pod.flag_04')
AS = 'Zorro'


def main(args):
    files = [os.path.abspath(f) for a in args for f in (sorted(glob.glob(os.path.join(glob.escape(a), '*.pet'))) if os.path.isdir(a) else [a])]
    if not files:
        sys.exit(__doc__)
    sys.dont_write_bytecode = True
    sys.path.insert(0, HERE)
    import emu_family as family
    import petfile
    world = family.FamilyWorld(family.ALL)

    def states(data, steps):
        """What there is after loading, and after each step."""
        now = petfile.read_pet(data)['petzinfo']['pod']['time_saved'] + 60
        return world.family({'files': {AS + '.pet': (data, now)}, 'steps': steps, 'now': now, 'tick': 5000, 'seed': 1234, 'f274': 2, 'new_day': 0})

    def verdict(data):
        was = petfile.read_pet(data)['petzinfo']
        first, *_, last = states(data, [['out', 0], ['save', 0]])
        household = 2 if was['dependent_pet'] else 1
        if len(first['adopted']) != household:
            return '%d pets instead of %d' % (len(first['adopted']), household)
        other = [d for d in family.differences(first['adopted'][0][1], was) if not d.startswith(OF_THE_MOMENT) and not d.startswith('.dependent_pet.thumb_ptr')]
        if other:
            return 'loaded with other values: ' + '; '.join(other[:5])
        saved = last['files'][AS.lower() + '.pet']['petzinfo']
        changed = [name for name in LOOKS if saved['lnz'][name] != was['lnz'][name]]
        return 'saved with other ' + ', '.join(changed) if changed else None

    bad = 0
    for f in files:
        with open(f, 'rb') as opened:
            data = opened.read()
        try:
            wrong = verdict(data)
        except Exception as e:                      # (the emulator stops where the original shows a message)
            wrong = '%s: %s' % (type(e).__name__, str(e)[:200])
        bad += wrong is not None
        print('%-50s %s' % (os.path.basename(f), wrong or 'taken, came out, saved with the same looks and clothes'), flush=True)
    # would it have been noticed?
    half = len(data) // 2
    try:
        noticed = not states(data[:half] + bytes([data[half] ^ 1]) + data[half + 1:], [])[0]['adopted']
    except Exception:
        noticed = True
    print('%-50s %s' % ('(the last one with one byte changed)', 'refused, as it should be' if noticed else 'TAKEN: this check shows nothing'))
    return 1 if bad or not noticed else 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
