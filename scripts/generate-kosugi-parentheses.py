#!/usr/bin/env python3
"""Build the two-glyph Crossover font from Kosugi Regular 4.002.
Usage: python scripts/generate-kosugi-parentheses.py Kosugi-Regular.ttf
Requires fontTools and Brotli; source: Google Fonts apache/kosugi/Kosugi-Regular.ttf.
The original Apache-2.0 license and attribution are retained in badge-licenses.
"""
import sys
from pathlib import Path
from fontTools import subset
from fontTools.ttLib import TTFont

font = TTFont(sys.argv[1], recalcTimestamp=False)
if font["name"].getBestFamilyName() != "Kosugi" or font["name"].getDebugName(2) != "Regular":
    raise ValueError("Expected Kosugi Regular")
options = subset.Options()
options.name_IDs = [0, 1, 2, 4, 5, 6, 13, 14]
options.name_legacy = True
options.name_languages = ["*"]
subsetter = subset.Subsetter(options=options)
subsetter.populate(unicodes=[0x28, 0x29])
subsetter.subset(font)
font.flavor = "woff2"
out = Path(__file__).resolve().parents[1] / "public/shared/fonts/kosugi-parentheses.woff2"
font.save(out)
assert set(TTFont(out).getBestCmap()) == {0x28, 0x29}
