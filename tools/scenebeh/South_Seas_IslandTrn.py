"""South_Seas_IslandTrn.env: TransitionArea to South_Seas_Island (see scenebeh/_transition.py); sounds 240 + (rand()>>2) % 10
(0x10001261..0x10001274)."""
from scenebeh._transition import make, real_exit_area  # noqa: F401

init, update = make('South_Seas_Island', 240, 10)
real_go_to_area = init     # TransitionArea::RealGoToArea 0x0052A2A0, every visit
PROPS = {}

FIXTURES = [
    {'name': 'first visit', 'ticks': 60, 'seed': 5},
    {'name': 'later visit', 'ticks': 32, 'seed': 6, 'flags': {'firstVisit': False}},
]
