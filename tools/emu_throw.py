"""C++ exceptions under Unicorn: what __CxxThrowException 0x00584F90 and __CxxFrameHandler (Msvcrt) do for the game's
frames (MSVC 6, x86), so that a throw reaches its catch.  Used by tools/emu_session.py; docs/reverse-engineering/notes/toylayer.md.

A frame of a function with destructors or a try block is a node of the fs:[0] chain: {next, handler, state}, its ebp =
node + 0xC (also where ebp is no frame pointer), the esp of its body at ebp - 0x10 if it has a try.  The handler is
`mov eax, FuncInfo; jmp __CxxFrameHandler`.  FuncInfo: magic, states, unwind map [(to state, funclet)], tries, try map
[(low, high, catch high, catches, handlers [(adjectives, type, object offset, funclet)])].

A throw looks for the first frame with a try around its state whose type matches; the frames inside it are unwound (their
funclets, innermost first), then that frame down to the try; the catch funclet returns where to go on."""
import struct

from emu import TEB

THROW, MAGIC = 0x00584F90, 0x19930520


class Uncaught(Exception):
    """No frame catches it: terminate() in the original."""


class Dispatcher:
    """`install()` puts it in the place of __CxxThrowException.  `caught`: [(type name, address of the catch)]."""

    def __init__(self, e, on_uncaught=None):
        self.e, self.on_uncaught, self.live, self.caught = e, on_uncaught, [], []

    def install(self):
        e = self.e
        self.next = e.stub(self._next, 0)
        at = e.stub(self._throw, 2, 'stdcall')
        e.write(THROW, b'\xe9' + struct.pack('<i', at - THROW - 5))
        return self

    # -- the tables ------------------------------------------------------------------------
    def _info(self, node):
        e, h = self.e, self.e.u32(node + 4)
        if e.u8(h) != 0xB8 or e.u32(e.u32(h + 1)) != MAGIC:
            raise Uncaught('a frame handler 0x%08X that is not C++' % h)
        return e.u32(h + 1)

    def _name(self, td):
        return self.e.read_cstr(td + 8)

    def _types(self, info):
        """The CatchableTypes of a ThrowInfo: [(name, size)]."""
        e = self.e
        arr = e.u32(info + 12)
        cts = [e.u32(arr + 4 + 4 * i) for i in range(e.u32(arr))]
        return [(self._name(e.u32(c + 4)), e.u32(c + 0x14)) for c in cts]

    def _match(self, node, types):
        """-> (low, high, object offset, adjectives, size, funclet) of the first catch around the node's state"""
        e, fi, state = self.e, self._info(node), self.e.s32(node + 8)
        tries = e.u32(fi + 16)
        for t in range(e.u32(fi + 12)):
            low, high, _, n, hs = e.s32s(tries + 20 * t, 5)
            if not low <= state <= high:
                continue
            for i in range(n):
                adj, td, disp, go = e.s32s((hs & 0xFFFFFFFF) + 16 * i, 4)
                if not td:
                    return low, high, 0, adj, 0, go
                for nm, size in types:
                    if nm == self._name(td):
                        return low, high, disp, adj, size, go
        return None

    def _unwind(self, node, to):
        """The funclets that take the node's state down to `to`: [(ebp, funclet, node, state then)]."""
        e, fi, state, out = self.e, self._info(node), self.e.s32(node + 8), []
        while state != to and state >= 0:
            nxt, go = e.s32s(e.u32(fi + 8) + 8 * state, 2)
            if go:
                out.append((node + 12, go, node, nxt))
            state = nxt
        return out

    # -- running ---------------------------------------------------------------------------
    def _goto(self, va, esp, pop):
        """The stub's `ret pop` goes to va with this esp."""
        self.e.w32(esp - pop - 4, va)
        self.e.reg('esp', esp - pop - 4)

    def _throw(self, e, a):
        sp = e.reg('esp')
        if a[1]:
            obj, types = a[0], self._types(a[1])
        else:                                            # `throw;` in a catch
            if not self.live:
                raise Uncaught('a rethrow outside a catch')
            t = self.live.pop()
            obj, types = t['obj'], t['types']
        todo, node = [], e.u32(TEB)
        while True:
            if node == 0xFFFFFFFF:
                ex = Uncaught(b' '.join(n for n, _ in types).decode('latin1'))
                if self.on_uncaught:
                    self.on_uncaught(e, ex)
                raise ex
            m = self._match(node, types)
            if m:
                break
            todo += self._unwind(node, -1)
            node = e.u32(node)
        low, high, disp, adj, size, go = m
        todo += self._unwind(node, low)
        self.live.append({'obj': obj, 'types': types, 'todo': todo, 'node': node, 'high': high, 'sp': sp,
                          'catch': (disp, adj, size, go), 'in': False})
        self._step(8)
        return 0

    def _next(self, e, a):
        t = self.live[-1]
        if t['in']:                                      # the catch funclet's answer: where to go on
            go, sp = e.reg('eax'), e.u32(t['node'] + 12 - 0x10)
            self.live = [x for x in self.live[:-1] if x['sp'] > t['sp'] and x['sp'] < sp]
            e.reg('ebp', t['node'] + 12)
            self._goto(go, sp, 0)
            return 0
        self._step(0)
        return 0

    def _step(self, pop):
        """The next unwind funclet, or the catch."""
        e, t = self.e, self.live[-1]
        esp = t['sp'] - 0x20
        if t['todo']:
            ebp, go, node, state = t['todo'].pop(0)
            e.w32(TEB, node)
            e.w32(node + 8, state)
        else:
            node, (disp, adj, size, go) = t['node'], t['catch']
            ebp = node + 12
            e.w32(TEB, node)
            e.w32(node + 8, t['high'] + 1)
            if disp:
                e.write(ebp + disp, struct.pack('<I', t['obj']) if adj & 8 else e.read(t['obj'], size))
            t['in'] = True
            self.caught.append((t['types'][0][0].decode('latin1'), go & 0xFFFFFFFF))
        e.w32(esp, self.next)
        e.reg('ebp', ebp)
        self._goto(go & 0xFFFFFFFF, esp, pop)
