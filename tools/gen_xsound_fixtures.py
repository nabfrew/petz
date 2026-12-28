#!/usr/bin/env python3
"""Fixtures for tests/xsound.test.mjs: every sound bank in res/ parsed and resolved by
tools/xsound.py, and the XSoundFX -> DirectSound conversion on a grid.
-> fixtures/xsound/cases.json (gitignored with data)."""
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import xsound as X  # noqa: E402

OUT = os.path.join(X.ROOT, 'fixtures', 'xsound', 'cases.json')


def main():
    names = X.wav_index(X.res_files)
    banks = []
    for module, bank in X.all_banks():
        b = X.load_bank(module, bank)
        banks.append({'module': module, 'bank': bank,
                      'root': b and b[0], 'names': b and b[1],
                      'resolved': b and [X.resolve(n, module, names) for n in b[1]]})
    fx = []
    for vol in (0, 1, 50, 99, 100, 120):
        for pan in (-100, -77, -40, -1, 0, 1, 40, 50, 99, 100):
            for pitch in (0, 2205, 1102):
                for loop in (0, 1):
                    f = X.fx(vol, pan, pitch, loop)
                    fx.append({'in': [vol, pan, pitch, loop], 'fx': list(f), 'gains': list(X.gains(f[0], f[1]))})
    evs = [[1, i, w, [0]] for i, w in ((None, 'sound'), ('case', 'sound'), ('case', 'sound_global'), ('toy:Music Box:0', 'sound_file'),
                                       (None, 'user_sound'), (None, 'cursor.playSoundIndex'), ('toy:Bone:0', 'cursor.playSoundIndex'), (None, 'cursor.sound'), (None, 'XSoundMuteAll'), (None, 'sound_stop_all'))]
    gate = []
    for n in range(32):
        shl = {'f380': n & 1, 'f381': n >> 1 & 1, 'f382': n >> 2 & 1, 'f28': n >> 3 & 1, 'f274': (2, 5)[n >> 4 & 1]}
        gate.append({'shl': shl, 'evs': evs, 'out': X.audible(shl, evs)})
        for play in (0, 1):                             # in the screen saver
            s = dict(shl, f2B=1)
            gate.append({'shl': s, 'ssv': play, 'evs': evs, 'out': X.audible(s, evs, play)})
    mute = [X.mute_volume(on) for on in (0, 1)]
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, 'w') as f:
        json.dump({'banks': banks, 'fx': fx, 'gate': gate, 'mute': mute}, f, separators=(',', ':'))
    print('%d banks, %d fx cases -> %s' % (len(banks), len(fx), OUT))


if __name__ == '__main__':
    main()
