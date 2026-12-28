#!/usr/bin/env python3
"""Session fixtures for the Music Box's pet side (tools/toybeh/Music_Box.py: its goal, plan and
state, PatchDownloadedScripts and tools/scriptvm.py's downloaded scripts), for tools/oberon.py
FIXTURES / tools/gen_sceneanim_fixtures.py (as tools/fixtures_born.py).

The Music Box (both products' shelf slot 1) dragged to the Family Room floor at frame 200 and its
lid clicked open at 215 (OpenA, a song: PushEventToAllPetz 0x11, then 0xD every 42 ticks), a pet
left out (Pets in Playpen):
  1. a Calico: the MusicBox goal (registry 109) taken once the lid is open (the click waits until no goal of 99 is active); its Execute loads
     _CAT_MBOX_H1.scp (13 actions appended, 776 / 825 replaced), the plan (111) and
     StateMusicMetascript (86) plays the dance (actions 100000.., the base 210 / 192 / 194 /
     1428.. and the replaced 825) until another goal takes over (630): UpdateGoals sets
     the removal request and actionDone unloads the scripts after two safe actions.
  2. a Bulldog: the goal taken, but _DOG_MBOX_H1.bhd is a version 14 file: the frames' load
     throws (XApex error 9, the three log lines), LoadDownloadedScripts unloads and the goal
     ends at status 5: the dog does not dance [ORIG-BUG OB-69].
(`reseed` 2 both.)"""
import fixtures_follow as FW
from oberon import _drag

NOW = 946684800
_REG = {'First Time Run': 0, 'Pets in Playpen': [3000, 0]}
_MOUSE = {**_drag(200, (207, 468), (400, 640), 3), '215': [['click', 400, 625]]}

FIXTURES = [
    {'name': 'Music Box: a Calico hears it and dances (the downloaded scripts)', 'knows_toys': True,
     'expect': {'states': (0x56,)},
     'seed': 1, 'reseed': 2, 'now': NOW, 'timer': True, 'frames': 830, 'registry': _REG,
     'adopted': [{'id': 3000, 'species': 0, 'lnz': 'Catz/Calico/LNZ/CA.lnz', 'age': 100, 'played': 1}],
     'mouse': {k: v for k, v in _MOUSE.items() if k != '215'}, 'follow': [{'when': FW.FREE, 'from': 215, 'mouse': {0: [['click', 400, 625]]}}]},
    {'name': 'Music Box: a Bulldog hears it, its version 14 BHD fails the load (no dance)', 'knows_toys': True,
     'expect': {'events': {'pushEvent:17': 1}},
     'seed': 1, 'reseed': 2, 'now': NOW, 'timer': True, 'frames': 600, 'registry': _REG,
     'adopted': [{'id': 3000, 'species': 1, 'lnz': 'Dogz/Bulldog/LNZ/BD.lnz'}], 'mouse': _MOUSE},
]
