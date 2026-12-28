"""Catz Plush (Toyz/Catz Plush.toy; washed up on the Beach): tools/toybeh/_plush.py's CatzPlush.
Mirror: faithful/toybeh/Catz_Plush.js."""
from toybeh._plush import CatzPlush as T  # noqa: F401

# the Beach's wave washes a Catz Plush up at tick 325 (Wave.wash: SetUsed(wave) -> a Chew group)
FIXTURES = [{'scene': 'Beach', 'name': 'washed up, seed 381', 'seed': 381, 'tick0': 100, 'ticks': 450}]
