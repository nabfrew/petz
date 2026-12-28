#!/usr/bin/env python3
"""Steps for a session case's `follow` (tools/gen_sceneanim_fixtures.py class Follow): input that waits for the pet, so
that a change of the random streams moves it along."""

FREE = {'below': 99}               # the pet's goal gives way: ActNeglected, a caught mouse, fetch .. are 0x63


def onto(toy, when=FREE, after=0, dx=0, dy=0, **k):
    """The toy (an area id) taken where it is, carried to the pet and let go there."""
    p = ('pet', dx, dy)
    when = {'has': toy, **when}                 # (no such sprite in the area: wait)
    return {'when': when, 'after': after, 'mouse': {0: [['press', (toy, 0, 0)]], 2: [['move', p]], 4: [['release', p]]}, **k}


def held_at(target, n, f0=0):
    """{offset: ops}: the hand (what it holds) kept at `target`, a point or (id, dx, dy), for n frames."""
    return {f0 + k: [['move', target]] for k in range(n)}


def carry(x, y, target, f0, n):
    """Pressed at (x, y), lifted a little, then from f0 on kept at `target` and let go there at n."""
    return {0: [['press', x, y]], **{k: [['move', x, y - 10 * k]] for k in range(1, 7)}, **held_at(target, n - f0, f0=f0),
            n: [['release', target]]}


def take(toy, to, after=0):
    """The toy (once it is in the area), taken where it is and held at the point `to`."""
    return {'when': {'has': toy}, 'after': after, 'mouse': {0: [['press', (toy, 0, 0)]], 3: [['move', *to]]}}


def fling(p, v, when={}, after=0):
    """The held toy moved from p by v each of 3 frames and let go: it keeps the hand's speed."""
    q = [(p[0] + v[0] * k, p[1] + v[1] * k) for k in (1, 2, 3)]
    return {'when': when, 'after': after, 'mouse': {0: [['move', *q[0]]], 1: [['move', *q[1]]], 2: [['release', *q[2]]]}}
