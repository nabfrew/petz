"""Dogz Plush (Toyz/Dogz Plush.toy; washed up on the Beach): tools/toybeh/_plush.py's DogzPlush.
Mirror: faithful/toybeh/Dogz_Plush.js."""
from toybeh._plush import DogzPlush as T  # noqa: F401

# the Beach's wave washes a Dogz Plush up at tick 590 (re-timed: seed 17's at tick 897 moved
# with the clock reseed of the Fish Bone that washes up before it, a ToySprite3D)
FIXTURES = [{'scene': 'Beach', 'name': 'washed up, seed 496', 'seed': 496, 'tick0': 100, 'ticks': 700}]
