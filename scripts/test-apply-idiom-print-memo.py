#!/usr/bin/env python3
"""Column-specific MEMO guards and unchanged-region regressions."""
from pathlib import Path
import importlib.util
import json
import subprocess
import tempfile
import unittest
import fitz
from PIL import Image
from io import BytesIO

spec=importlib.util.spec_from_file_location('idiom_memo',Path(__file__).with_name('apply-idiom-print-memo.py'))
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)

class ColumnMemo(unittest.TestCase):
    def fixture(self,path):
        d=fitz.open();p=d.new_page(width=182*m.PT,height=257*m.PT)
        p.insert_text((30,20),'Crossover',fontsize=8)
        p.insert_text((450,20),'熟語編',fontname='japan',fontsize=8)
        f=fitz.Rect(30,704,p.rect.width-30,705.2);mid=(f.x0+f.x1)/2
        p.draw_rect(f,color=None,fill=(.07,.23,.38));p.draw_rect(fitz.Rect(mid-.2,29,mid+.2,692),color=None,fill=(.67,.71,.77))
        # Left column gap large, right short. A unique rail number is required.
        for x,n,y in [(f.x0,1,460),(mid+m.GAP/2,2,680)]:
            p.insert_text((x,y),str(n),fontname='hebo',fontsize=9)
            p.insert_text((x+25,y),f'ENTRY_{n}',fontsize=10)
        # Chromium native output already has transparent SVG/image resources.
        # Match that compositing path in the synthetic fixture, so the strict
        # pixel comparison is not confounded by MuPDF switching alpha modes.
        png=BytesIO(); im=Image.new('RGBA',(3,3),(0,0,0,0));im.putpixel((1,1),(80,80,80,128));im.save(png,format='PNG')
        p.insert_image(fitz.Rect(100,100,103,103),stream=png.getvalue())
        d.save(path);d.close()

    def test_slots_and_region_preservation(self):
        with tempfile.TemporaryDirectory() as tmp:
            tmp=Path(tmp);src=tmp/'source.pdf';dst=tmp/'out.pdf';report=tmp/'report.json';anchors=tmp/'anchors.json';self.fixture(src)
            anchors.write_text(json.dumps({'1':'idiom-a','2':'idiom-b'}))
            with fitz.open(src) as d:
                slots=m.slots(d,{'1':'idiom-a','2':'idiom-b'})
                self.assertEqual([(x['column'],x['number']) for x in slots],[(1,'1'),(2,'2')]);self.assertGreater(slots[0]['gapMm'],12);self.assertLess(slots[1]['gapMm'],12)
                with self.assertRaises(ValueError):m.slots(d,{'1':'idiom-a','3':'wrong'})
            run=subprocess.run(['python',str(Path(m.__file__)),str(src),str(dst),'--anchors',str(anchors),'--report',str(report)],capture_output=True,text=True)
            self.assertEqual(run.returncode,0,run.stderr)
            r=json.loads(report.read_text());self.assertEqual(r['summary']['memo'],1);self.assertEqual(r['summary']['accents'],1);self.assertEqual(r['summary']['outsideAllowedPixelsChanged'],0)
            self.assertEqual(m.sha(src),r['inputSha256']);self.assertEqual(m.sha(dst),r['outputSha256'])

    def test_exact_terminal_rule_removes_only_paint_operator(self):
        # Mimic Skia's simple filled rectangles inside the canonical Form.
        with fitz.open() as source, fitz.open() as out:
            p=source.new_page(width=210*m.PT,height=297*m.PT)
            raw=b".8627 .8824 .9059 RG .8627 .8824 .9059 rg\n20 120 200 1 re\nf\n.8627 .8824 .9059 RG .8627 .8824 .9059 rg\n20 80 200 1 re\nf\n"
            x=source.get_new_xref();source.update_object(x,'<<>>');source.update_stream(x,raw);source.xref_set_key(p.xref,'Contents',f'{x} 0 R')
            q=out.new_page(width=182*m.PT,height=257*m.PT);q.show_pdf_page(q.rect,source,0,keep_proportion=True)
            before=q.get_drawings();self.assertEqual(len(before),2);target=before[-1]['rect'];slot={'footer':[target.x0,target.y1+8,target.x1,target.y1+9],'bottom':target.y1}
            removed=m.remove_terminal_rule(out,q,slot);self.assertEqual(removed,list(target));self.assertEqual([m.draw_without_seq(x) for x in q.get_drawings()],[m.draw_without_seq(before[0])])

    def test_nearby_accents_distinct_and_memo_unique(self):
        assets=json.loads((m.word.ASSETS/'pool.json').read_text())['illustrations'];clips=json.loads((m.word.ASSETS/'floor-clips.json').read_text())['assets'];accents=json.loads((m.word.ASSETS/'accent-manifest.json').read_text())['illustrations'];assets=[x for x in assets if x['file'] in clips]
        ss=[]
        for page in range(1,7):
            for col in (1,2):
                ss.append({'page':page,'column':col,'footer':[30,704,250,705.2],'bottom':685,'gapMm':19/m.PT,'pageHeight':728.5})
        out=m.plan(ss,assets,accents,clips)
        last={};previous=None
        for x in out:
            if x['kind']!='accent':continue
            self.assertNotEqual(previous,x['asset']);self.assertGreaterEqual(x['page']-last.get(x['asset'],-100),3);last[x['asset']]=x['page'];previous=x['asset']
        self.assertEqual(len([x for x in out if x['kind']=='accent']),12)

if __name__=='__main__':unittest.main()
