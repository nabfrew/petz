#!/usr/bin/env python3
"""Session cases of tools/gen_sceneanim_fixtures.py for how the playscenes set themselves up: RealInitArea once
at start-up, RealGoToArea / InitTempAlpo at every entry, RealExitArea (DismissHost) / KillTempAlpo at every
exit (docs/reverse-engineering/notes/sceneinit.md).

A travel scene is reached through its transition scene twice (57 updates on the Trn's first visit, 29 on the
second) and left with its host there.  A host comes on 15 % x 15 % of the tries (every 14th tick once the
counter is over 50), so each case has a `reseed` that brings one before the exit (--seek)."""

HOST = 'hostchar:dismiss_host > goalexec:detach_sprites'                       # only with a host in the scene


def _twice(scene, reseed, exit_at=132, host=HOST, **calls):
    mod = scene.replace(' ', '_')
    n = {'%s:spawn_host' % mod: 1, '%s:real_exit_area' % mod: 1, host: 1}
    n.update({'%s:%s' % (mod, k): v for k, v in calls.items()})
    return {'name': 'sceneinit: %s through its transition twice, its host dismissed' % scene, 'seed': 1,
            'reseed': reseed, 'frames': exit_at + 58, 'registry': {'First Time Run': 0}, 'adopted': [],
            'goto': {'3': scene + 'Trn', str(exit_at): 'Family Room', str(exit_at + 4): scene + 'Trn'},
            'expect': {'calls': n}}


FIXTURES = [
    _twice('Arabia', 4),
    _twice('Gypsy Circus', 9, init_temp_alpo=2),
    _twice('Wild West', 4, init_temp_alpo=2, kill_temp_alpo=1),
    _twice('South Seas Island', 1, init_temp_alpo=2, kill_temp_alpo=1),
    _twice('Snow Scene', 9, init_temp_alpo=2,
           host='hostchar:dismiss_host > hostchar:area_set_host_character_info'),
    # the last area of the session before is the Beach: InitOberon's GoToArea enters it, the first frame
    # leaves it for the Adoption Center (no pet yet); then two more visits, the Back Yard between and after.
    # Each entry has RealGoToArea's 4 draws and the crab / shell rolls; the crab is deleted at the exit
    # (`calls` are counted from the first frame on: the entry at start-up is not among them)
    {'name': 'sceneinit: started at the Beach, Beach and Back Yard twice more', 'seed': 1, 'reseed': 1, 'frames': 90,
     'registry': {'First Time Run': 0, "Oberon's Area": 'Beach'}, 'adopted': [],
     'goto': {'3': 'Beach', '25': 'Back Yard', '47': 'Beach', '69': 'Back Yard'},
     'expect': {'calls': {'Beach:real_go_to_area': 2, 'Beach:init_temp_alpo': 2, 'Beach:kill_temp_alpo': 3,
                          'Beach:make_beach_toy': 3, 'Beach:kill_temp_alpo > sceneanim:delete_alpo': 1,
                          'Beach:kill_temp_alpo > _toy:set_should_i_be_deleted': 1}}},
    # eight short visits: the western toy (5 %), the tortoise and the tumbleweed (10 % each) all come; the first
    # two are deleted at the exit, the tumbleweed stays (KillTempAlpo 0x10003FC0 does not name +0x93C)
    {'name': 'sceneinit: Wild West eight times, its toys made and deleted', 'seed': 1, 'reseed': 4, 'frames': 70,
     'registry': {'First Time Run': 0}, 'adopted': [],
     'goto': {str(3 + 4 * k): ('Family Room' if k % 2 else 'Wild West') for k in range(16)},
     'expect': {'calls': {'Wild_West:kill_temp_alpo > sceneanim:delete_alpo': 1,
                          'Wild_West:kill_temp_alpo > _toy:set_should_i_be_deleted': 1},
                'sprites': ['Tumbleweedz']}},
]
