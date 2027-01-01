#!/usr/bin/env python3
"""Local regression for the canonical Crossover print conversion (PyMuPDF)."""
import importlib.util
from pathlib import Path
import tempfile
import unittest

import fitz

spec = importlib.util.spec_from_file_location("scale_crossover", Path(__file__).with_name("scale-crossover-a4-to-b5.py"))
scale = importlib.util.module_from_spec(spec)
spec.loader.exec_module(scale)


class CanonicalB5(unittest.TestCase):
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
