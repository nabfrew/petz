#!/bin/sh
# compact disassembly of a function (drop raw bytes)
python tools/x86dis.py "$@" | sed -E 's/^  ([0-9A-F]{8})  ([0-9a-f ]{25})/\1 /'
