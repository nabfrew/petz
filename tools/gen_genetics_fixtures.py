#!/usr/bin/env python3
"""fixtures/genetics/cases.json for tests/genetics.test.mjs (tools/genetics.py
write_fixture: the looks chromosomes and LnzInfo::Mate of a few breed pairs)."""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import genetics  # noqa: E402

if __name__ == '__main__':
    sys.exit(genetics.write_fixture())
