#!/usr/bin/env python3
"""Local regression for the canonical Crossover print conversion (PyMuPDF)."""
import importlib.util
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
import json

import fitz

spec = importlib.util.spec_from_file_location("scale_crossover", Path(__file__).with_name("scale-crossover-a4-to-b5.py"))
scale = importlib.util.module_from_spec(spec)
spec.loader.exec_module(scale)


def add_obj(doc, s, stream=None):
    x=doc.get_new_xref(); doc.update_object(x,s)
    if stream is not None: doc.update_stream(x,stream)
    return x

def subset(doc, codepoint, shape):
    glyph=add_obj(doc,'<<>>',f'600 0 0 0 600 700 d1\n{shape}\n'.encode())
    cmap=add_obj(doc,'<<>>',f'''/CIDInit /ProcSet findresource begin
12 dict begin
begincmap
/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def
/CMapName /Adobe-Identity-UCS def
/CMapType 2 def
1 begincodespacerange
<00> <FF>
endcodespacerange
1 beginbfchar
<14> <{codepoint:04X}>
endbfchar
endcmap
CMapName currentdict /CMap defineresource pop
end
end
'''.encode())
    return add_obj(doc,f'''<< /Type /Font /Subtype /Type3 /FontBBox [0 0 600 700] /FontMatrix [.001 0 0 .001 0 0]
/CharProcs << /g {glyph} 0 R >>
/Encoding << /Type /Encoding /Differences [20 /g] >>
/FirstChar 20 /LastChar 20 /Widths [600] /Resources <<>> /ToUnicode {cmap} 0 R >>''')

def fixture(path):
    with fitz.open() as d:
        for codepoint,shape in [(0x5B57,'0 0 200 700 re f'),(0x5F62,'0 0 600 200 re f'),(0x5B57,'0 0 200 700 re f')]:
            p=d.new_page(width=210*72/25.4,height=297*72/25.4)
            p.insert_text((72,30),'Chapter 1 Section 1')
            p.insert_text((30,100),'1',fontname='hebo')
            p.draw_rect(fitz.Rect(30,810,560,811),fill=(.2,.2,.2),color=None)
            f=subset(d,codepoint,shape)
            r=d.xref_get_key(p.xref,'Resources')[1].split()[0]
            d.xref_set_key(int(r),'Font/Fsubset',f'{f} 0 R')
            p.wrap_contents()
            c=add_obj(d,'<<>>',b'BT /Fsubset 24 Tf 1 0 0 1 72 700 Tm <14> Tj ET')
            old=p.get_contents()
            d.xref_set_key(p.xref,'Contents','['+' '.join(f'{x} 0 R' for x in [*old,c])+']')
        d.save(path)

class CanonicalB5(unittest.TestCase):
    def test_distinct_type3_subsets_and_memo_save(self):
        # Self-contained synthetic browser-style font subsets: the same encoded
        # byte maps to different Unicode characters and different vector glyphs.
        # A third independent subset has duplicate streams; retaining distinct
        # objects prevents the aggressive merging that corrupted real PDFs.
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            source = root / "a4.pdf"
            fixture(source)
            before = source.read_bytes()
            with fitz.open(source) as doc:
                original = [page.get_text() for page in doc]
                self.assertEqual([text.splitlines()[-1] for text in original], ["字", "形", "字"])
                original_pixels = [page.get_pixmap(clip=fitz.Rect(70, 115, 90, 145)).samples for page in doc]
                self.assertNotEqual(original_pixels[0], original_pixels[1])
            scaled = root / "b5.pdf"
            self.assertEqual(scale.scale_a4_to_b5(source, scaled), 3)
            with fitz.open(scaled) as doc:
                self.assertEqual([page.get_text() for page in doc], original)
                subset_xrefs = [next(f[0] for f in p.get_fonts() if f[2]=="Type3") for p in doc]
                self.assertEqual(len(set(subset_xrefs)), 3)
                zoom = min(scale.B5[0]/scale.A4[0], scale.B5[1]/scale.A4[1])
                dx = (scale.B5[0]-scale.A4[0]*zoom)/2
                dy = (scale.B5[1]-scale.A4[1]*zoom)/2
                clip = fitz.Rect(70*zoom+dx,115*zoom+dy,90*zoom+dx,145*zoom+dy)
                pixels = [p.get_pixmap(clip=clip).samples for p in doc]
                self.assertNotEqual(pixels[0], pixels[1])
                self.assertEqual(pixels[0], pixels[2])
            memo_spec = importlib.util.spec_from_file_location("print_memo", Path(__file__).with_name("apply-print-memo.py"))
            memo = importlib.util.module_from_spec(memo_spec)
            memo_spec.loader.exec_module(memo)
            anchors = root / "anchors.json"
            anchors.write_text(json.dumps({"1": "synthetic-id"}))
            (root / "manifest.json").write_text('{"illustrations":[]}')
            decorated = root / "decorated.pdf"
            with patch.object(memo, "ASSETS", root), patch("sys.argv", ["apply-print-memo.py", str(scaled), str(decorated), "--anchors", str(anchors)]):
                memo.main()
            with fitz.open(decorated) as doc:
                self.assertEqual(len(doc), 3)
                self.assertEqual([p.get_text().replace("M E M O\n", "") for p in doc], original)
                self.assertTrue(all("M E M O" in p.get_text() for p in doc))
                self.assertEqual([p.get_pixmap(clip=clip).samples for p in doc], pixels)
                subset_xrefs = [next(f[0] for f in p.get_fonts() if f[2]=="Type3") for p in doc]
                self.assertEqual(len(set(subset_xrefs)), 3)
            self.assertEqual(source.read_bytes(), before)

    def test_exact_paper_no_reflow_and_blank_page(self):
        with tempfile.TemporaryDirectory() as folder:
            source, target = Path(folder) / "a4.pdf", Path(folder) / "b5.pdf"
            with fitz.open() as doc:
                p = doc.new_page(width=scale.A4[0], height=scale.A4[1])
                p.insert_text((72, 72), "Selectable vector text")
                p.insert_link({"kind": fitz.LINK_URI, "from": fitz.Rect(72, 60, 220, 76), "uri": "https://vocab.lrnr.jp/"})
                doc.new_page(width=scale.A4[0], height=scale.A4[1])
                doc.save(source)
            original_bytes = source.read_bytes()
            self.assertEqual(scale.scale_a4_to_b5(source, target), 2)
            self.assertEqual(source.read_bytes(), original_bytes)
            with fitz.open(target) as doc:
                self.assertEqual(len(doc), 2)
                for p in doc:
                    self.assertAlmostEqual(p.rect.width, scale.B5[0], places=3)
                    self.assertAlmostEqual(p.rect.height, scale.B5[1], places=3)
                self.assertEqual(doc[0].get_text().strip(), "Selectable vector text")
                self.assertEqual(doc[0].get_links()[0]["uri"], "https://vocab.lrnr.jp/")
                self.assertEqual(doc[1].get_text(), "")
            with self.assertRaises(ValueError):
                scale.scale_a4_to_b5(target, Path(folder) / "double.pdf")


if __name__ == "__main__":
    unittest.main()
