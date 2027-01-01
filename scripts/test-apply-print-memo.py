#!/usr/bin/env python3
"""Regression tests for native print memo badge detection."""
import importlib.util
from pathlib import Path
import unittest
from unittest.mock import patch
import json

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

    def test_memo_gap_boundaries_and_no_writing_lines(self):
        manifest = {"illustrations":[{"anchorWordId":"last","file":"theater-mask.webp","baseline":json.loads((memo.ASSETS/"floor-clips.json").read_text())["assets"]["theater-mask.webp"]["baseline"],"widthMm":19}]}
        for gap, label, image in [(11.99, False, False), (12, True, True), (12.01, True, True), (14.99, True, True), (15, True, True),
                                  (15.01, True, True), (24.99, True, True),
                                  (25, True, True), (25.001, True, True),
                                  (25.5, True, True), (50, True, True)]:
            with self.subTest(gap=gap), fitz.open() as doc:
                page, footer = self.make_page(doc,legacy=True)
                original_text = page.get_text()
                actual_footer = memo.footer_line(page)[0]
                drawings_before = page.get_drawings()
                with patch.object(memo, "last_ink",
                                  return_value=actual_footer.y0-gap*memo.PT):
                    slots = list(memo.candidates(doc, {"111":"last"}))
                self.assertEqual(bool(slots),label)
                memo.decorate(doc,slots,manifest)
                self.assertEqual("M E M O" in page.get_text(),label)
                self.assertEqual(page.get_text().replace("M E M O\n",""),original_text)
                self.assertEqual(bool(page.get_images()),image)
                # Existing footer survives; decoration adds no horizontal lines.
                self.assertEqual(page.get_drawings(),drawings_before)
                
                if label:
                    label_rect = page.search_for("M E M O")[0]
                    self.assertGreater(label_rect.y0,slots[0]["bottom"])
                    self.assertLess(label_rect.y1,actual_footer.y0)
                    if image:
                        self.assertEqual(slots[0]["illustration"],"theater-mask.webp")
                    else:
                        self.assertNotIn("illustration",slots[0])

    def test_registered_illustration_is_unique_and_unknown_gets_label(self):
        manifest = {"illustrations":[{"anchorWordId":"last","file":"theater-mask.webp","baseline":json.loads((memo.ASSETS/"floor-clips.json").read_text())["assets"]["theater-mask.webp"]["baseline"],"widthMm":19}]}
        with fitz.open() as doc:
            for _ in range(3):
                self.make_page(doc,legacy=True)
            slots = list(memo.candidates(doc,{"111":"last"}))
            self.assertEqual(len(slots),3)
            slots[2]["anchorWordId"] = "unknown"
            memo.decorate(doc,slots,manifest)
            self.assertEqual([bool(p.get_images()) for p in doc],[True,False,False])
            self.assertTrue(all("M E M O" in p.get_text() for p in doc))

    def test_assigned_unreviewed_or_changed_asset_stops_before_decorating(self):
        clips=json.loads((memo.ASSETS/"floor-clips.json").read_text())["assets"]
        a={"anchorWordId":"last","file":"theater-mask.webp","baseline":clips["theater-mask.webp"]["baseline"],"widthMm":19}
        for bad in ({}, {a["file"]:{**clips[a["file"]],"sourceSha256":"0"*64}}):
            with fitz.open() as doc:
                page,footer=self.make_page(doc,legacy=True)
                slots=list(memo.candidates(doc,{"111":"last"}))
                before=page.get_text()
                with self.assertRaises(ValueError):
                    memo.decorate(doc,slots,{"illustrations":[a]},bad)
                self.assertEqual(page.get_text(),before)
                self.assertFalse(page.get_images())

    def test_every_current_manifest_asset_has_valid_individual_review(self):
        manifest=json.loads((memo.ASSETS/"manifest.json").read_text())
        clips=json.loads((memo.ASSETS/"floor-clips.json").read_text())["assets"]
        for a in manifest["illustrations"]:
            with self.subTest(asset=a["file"]):
                m,png=memo.reviewed_asset(a,clips)
                self.assertTrue(png.startswith(b"\x89PNG"))

    def test_reviewed_head_target_and_original_footer_vector(self):
        clips=json.loads((memo.ASSETS/"floor-clips.json").read_text())["assets"]
        for name in ("theater-mask.webp","jump-rope.webp"):
            with self.subTest(name=name),fitz.open() as doc:
                page,footer=self.make_page(doc,legacy=True)
                m=clips[name]
                a={"anchorWordId":"last","file":name,"baseline":m["baseline"],"widthMm":19}
                original=page.get_drawings()
                slots=list(memo.candidates(doc,{"111":"last"}))
                memo.decorate(doc,slots,{"illustrations":[a]},clips)
                self.assertEqual(page.get_drawings(),original)
                self.assertLessEqual(slots[0]["illustrationWidthMm"],19)
                self.assertAlmostEqual(slots[0]["headDiameterMm"],min(4.3,19*m["headDiameterPx"]/m["pixelWidth"]))
                r=fitz.Rect(slots[0]["illustrationRect"])
                self.assertAlmostEqual(r.y0+r.height*m["baseline"],(footer.y0+footer.y1)/2,places=4)

    def test_tall_art_that_cannot_fit_remains_label_only(self):
        clips=json.loads((memo.ASSETS/"floor-clips.json").read_text())["assets"]
        name="tightrope.webp";m=clips[name]
        a={"anchorWordId":"last","file":name,"baseline":m["baseline"],"widthMm":19}
        with fitz.open() as doc:
            page,footer=self.make_page(doc,legacy=True)
            f=memo.footer_line(page)[0]
            with patch.object(memo,"last_ink",return_value=f.y0-12*memo.PT):
                slots=list(memo.candidates(doc,{"111":"last"}))
            memo.decorate(doc,slots,{"illustrations":[a]},clips)
            self.assertIn("M E M O",page.get_text())
            self.assertFalse(page.get_images())
            self.assertIn("illustrationHold",slots[0])


    def test_accent_only_no_memo_and_native_footer_preserved(self):
        accent=json.loads((memo.ASSETS/"accent-manifest.json").read_text())["illustrations"][0]
        manifest={"schemaVersion":1,"illustrations":[{**accent,"anchorWordId":"last"}]}
        for gap, art in [(2.0,False),(3.0,False),(5.04,True),(11.99,True),(12,False),(15,False)]:
            with self.subTest(gap=gap),fitz.open() as doc:
                page,footer=self.make_page(doc,legacy=True)
                original=page.get_text();vectors=page.get_drawings()
                actual=memo.footer_line(page)[0]
                with patch.object(memo,"last_ink",return_value=actual.y0-gap*memo.PT):
                    slots=list(memo.page_slots(doc,{"111":"last"}))
                report=memo.decorate_accents(doc,slots,manifest)
                self.assertEqual(bool(report),art)
                self.assertEqual(bool(page.get_images()),art)
                self.assertEqual(page.get_text(),original)
                self.assertEqual(page.get_drawings(),vectors)
                if art:
                    r=fitz.Rect(report[0]["accentRect"])
                    self.assertLessEqual(r.width/memo.PT,7+1e-6)
                    self.assertLessEqual(r.height/memo.PT,2.8+1e-6)
                    self.assertGreaterEqual((r.y0-slots[0]["bottom"])/memo.PT,1.5-1e-6)

    def test_all_registered_accents_have_unique_anchors_and_valid_sha(self):
        m=json.loads((memo.ASSETS/"accent-manifest.json").read_text())
        self.assertEqual(len({a["file"] for a in m["illustrations"]}),len(m["illustrations"]))
        self.assertEqual(len({a["anchorWordId"] for a in m["illustrations"]}),len(m["illustrations"]))
        for a in m["illustrations"]:
            self.assertTrue(memo.reviewed_accent(a).startswith(b"\x89PNG"))
            with self.assertRaises(ValueError):
                memo.reviewed_accent({**a,"sourceSha256":"0"*64})


if __name__ == "__main__":
    unittest.main()


