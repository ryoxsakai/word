"""Synthetic regression tests for canonical JIS B5 header-gap processing."""
import importlib.util
from pathlib import Path
import tempfile
import unittest
import fitz

SPEC=importlib.util.spec_from_file_location('extend_header',Path(__file__).with_name('extend-crossover-b5-header.py'))
M=importlib.util.module_from_spec(SPEC);SPEC.loader.exec_module(M)

def draw(p,rect,fill): p.draw_rect(fitz.Rect(rect),color=None,fill=fill)

def build(doc,*,badge=True,number=True,head=True,ink=False,ambiguous=False,shade=0,wrong_size=False,tone=0,badge_tone=None,header_tone=None,shade_tone=None):
    p=doc.new_page(width=M.B5[0] if not wrong_size else 595,height=M.B5[1] if not wrong_size else 842)
    dark=M.CHAPTER_TONES[tone][0]
    draw(p,(29.75,22.713,395.119,24.011),dark)
    draw(p,(395.119,22.713,486.623,24.011),dark if header_tone is None else M.CHAPTER_TONES[header_tone][0])
    p.insert_text((29.75,17.5),'Chapter 1',fontsize=6)
    draw(p,(166.682,29.203,303.614,105.132),M.CHAPTER_TONES[tone if shade_tone is None else shade_tone][1+shade]);
    for x in (42.081,166.033,302.965): draw(p,(x,29.203,x+.649,105.132),M.RULE)
    if badge:
        draw(p,(30.075,32.772,54.086,47.698),dark if badge_tone is None else M.CHAPTER_TONES[badge_tone][0])
        if number: p.insert_text((37.5,43),'14',fontsize=8,color=M.WHITE)
    if head:p.insert_text((59.2,45),'remain',fontsize=8,color=(.05,.05,.05))
    if ink: draw(p,(100,26,120,27),(0,0,0))
    if ambiguous: draw(p,(166.033,29.203,166.682,105.132),M.RULE)
    p.insert_text((190,44),'remain to be seen',fontsize=7)
    return p

class HeaderTests(unittest.TestCase):
    def test_positive_and_negative(self):
        with tempfile.TemporaryDirectory() as t:
            src=Path(t)/'src.pdf';dst=Path(t)/'dst.pdf';d=fitz.open()
            build(d) # first page always preserved
            build(d,shade=0);build(d,shade=1)
            build(d,badge=False);build(d,number=False);build(d,head=False)
            build(d,ink=True);build(d,ambiguous=True);build(d,wrong_size=True)
            d.save(src);d.close(); report=M.process(src,dst)
            self.assertEqual([x['page'] for x in report],[2,3]);self.assertTrue(all(abs(x['extension_mm']-1)<1e-6 for x in report))
            a=fitz.open(src);b=fitz.open(dst)
            self.assertEqual(len(a),len(b));self.assertEqual(a[1].get_text('words'),b[1].get_text('words'))
            self.assertNotEqual(a[1].get_pixmap().samples,b[1].get_pixmap().samples)
            # No ghost of the original line, and a dark new line in its measured position.
            old_line=b[1].get_pixmap(matrix=fitz.Matrix(8,8),clip=fitz.Rect(200,22.9,250,23.6));self.assertGreater(min(old_line.samples),249)
            new_line=b[1].get_pixmap(matrix=fitz.Matrix(8,8),clip=fitz.Rect(200,25.2,250,25.8));self.assertLess(min(new_line.samples),100)
            for i in (0,3,4,5,6,7,8):self.assertEqual(a[i].get_pixmap().samples,b[i].get_pixmap().samples)
            a.close();b.close()
            again=Path(t)/'again.pdf';self.assertEqual(M.process(dst,again),[])
    def test_six_chapter_colors_and_mismatches(self):
        with tempfile.TemporaryDirectory() as t:
            src=Path(t)/'src.pdf';dst=Path(t)/'dst.pdf';d=fitz.open();build(d)
            for tone in range(6):
                build(d,tone=tone,shade=0);build(d,tone=tone,shade=1)
            build(d,tone=3,badge_tone=2);build(d,tone=3,header_tone=2);build(d,tone=3,shade_tone=2)
            d.save(src);d.close(); report=M.process(src,dst)
            self.assertEqual([x['page'] for x in report],list(range(2,14)))
    def test_refuse_overwrite_or_excessive_extension(self):
        with tempfile.TemporaryDirectory() as t:
            src=Path(t)/'src.pdf';dst=Path(t)/'dst.pdf';d=fitz.open();build(d);build(d);d.save(src);d.close()
            self.assertEqual(M.process(src,dst,2.5),[])
            with self.assertRaises(FileExistsError):M.process(src,dst)
            with self.assertRaises(ValueError):M.process(src,src)
            with self.assertRaises(ValueError):M.process(src,Path(t)/'zero.pdf',0)
if __name__=='__main__':unittest.main()
