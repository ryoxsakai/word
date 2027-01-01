#!/usr/bin/env python3
"""Regression tests for native print memo badge detection."""
import importlib.util
from pathlib import Path
import unittest

import fitz

spec = importlib.util.spec_from_file_location("memo", Path(__file__).with_name("apply-print-memo.py"))
memo = importlib.util.module_from_spec(spec)
spec.loader.exec_module(memo)


def add_obj(doc, source, stream=None):
    xref = doc.get_new_xref()
    doc.update_object(xref, source)
    if stream is not None:
        doc.update_stream(xref, stream)
    return xref


def insert_type3_number(doc, page, x, y):
    # Synthetic unnamed Type3 font like a Chromium-generated badge subset.
    # The arbitrary vector glyph maps to the digit 1 via its ToUnicode stream.
    glyph = add_obj(doc, "<<>>", b"600 0 0 0 600 700 d1\n240 0 120 700 re f")
    cmap = add_obj(doc, "<<>>", b"""/CIDInit /ProcSet findresource begin
12 dict begin
begincmap
/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def
/CMapName /Adobe-Identity-UCS def
/CMapType 2 def
1 begincodespacerange
<00> <FF>
endcodespacerange
1 beginbfchar
<14> <0031>
endbfchar
endcmap
CMapName currentdict /CMap defineresource pop
end
end
""")
    font = add_obj(doc, f"""<< /Type /Font /Subtype /Type3 /FontBBox [0 0 600 700] /FontMatrix [.001 0 0 .001 0 0]
/CharProcs << /g {glyph} 0 R >> /Encoding << /Type /Encoding /Differences [20 /g] >>
/FirstChar 20 /LastChar 20 /Widths [600] /Resources <<>> /ToUnicode {cmap} 0 R >>""")
    resources = doc.xref_get_key(page.xref, "Resources")[1].split()[0]
    doc.xref_set_key(int(resources), "Font/Fsubset", f"{font} 0 R")
    stream = add_obj(doc, "<<>>", f"BT 1 1 1 rg /Fsubset 10 Tf 1 0 0 1 {x} {page.rect.height-y} Tm <141414> Tj ET".encode())
    doc.xref_set_key(page.xref, "Contents", "[" + " ".join(f"{r} 0 R" for r in [*page.get_contents(), stream]) + "]")


class MemoBadge(unittest.TestCase):
    def make_page(self, doc, badge=None, fill=(.2,.2,.2), text_x=35, legacy=False):
        page = doc.new_page(width=182*memo.PT, height=257*memo.PT)
        page.insert_text((60, 20), "Chapter 1 Section 1", fontsize=10)
        footer = fitz.Rect(30, page.rect.height-30, page.rect.width-30, page.rect.height-29)
        page.draw_rect(footer, color=None, fill=(.2,.2,.2))
        if badge:
            page.draw_rect(fitz.Rect(*badge), color=None, fill=fill)
        if legacy:
            page.insert_text((text_x,110),"111",fontname="hebo",fontsize=10)
        else:
            insert_type3_number(doc,page,text_x,110)
            # A later left-rail number that has no badge: never pick it.
            page.insert_text((35,180),"222",fontsize=10)
        return page, footer

    def test_dark_badge_accepts_type3_and_ignores_later_unbadged_number(self):
        with fitz.open() as doc:
            page, footer = self.make_page(doc, (30,100,55,115))
            self.assertTrue(any(font[2]=="Type3" for font in page.get_fonts()))
            spans = [s for b in page.get_text("dict")["blocks"] if b["type"]==0 for l in b["lines"] for s in l["spans"] if s["text"]=="111"]
            self.assertEqual(len(spans), 1)
            self.assertNotIn("Bold", spans[0]["font"])
            self.assertEqual(memo.headword_no(page,footer),"111")
            self.assertEqual([s["anchorWordId"] for s in memo.candidates(doc,{"111":"known","222":"wrong"})],["known"])
            self.assertEqual(list(memo.candidates(doc,{"222":"wrong"})),[])

    def test_badge_shape_and_left_rail_exclusions(self):
        bad = [
            (None, (.2,.2,.2), 35),               # no fill behind number
            ((30,100,55,115),(.9,.9,.9),35),       # light background
            ((30,100,80,115),(.2,.2,.2),35),       # wide shading
            ((30,100,55,130),(.2,.2,.2),35),       # tall shading
            ((30,109,55,124),(.2,.2,.2),35),       # partial text containment
            ((90,100,115,115),(.2,.2,.2),95),      # outside left rail
            ((25,100,55,115),(.2,.2,.2),35),       # left of rail
        ]
        for badge, fill, x in bad:
            with self.subTest(badge=badge,fill=fill,x=x), fitz.open() as doc:
                page, footer = self.make_page(doc,badge,fill,x)
                self.assertIsNone(memo.headword_no(page,footer))
                self.assertEqual(list(memo.candidates(doc,{"111":"known","222":"wrong"})),[])

    def test_legacy_bold_still_supported(self):
        with fitz.open() as doc:
            page,footer = self.make_page(doc,legacy=True)
            self.assertEqual(memo.headword_no(page,footer),"111")
            self.assertEqual(len(list(memo.candidates(doc,{"111":"known"}))),1)


if __name__ == "__main__":
    unittest.main()
