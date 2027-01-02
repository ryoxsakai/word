#!/usr/bin/env python3
import importlib.util
import json
import unittest
from pathlib import Path
import fitz
s=importlib.util.spec_from_file_location('compact_memo',Path(__file__).with_name('apply-compact-word-print-memo.py'))
m=importlib.util.module_from_spec(s);s.loader.exec_module(m)

class CompactWordMemo(unittest.TestCase):
    def test_exact_dashed_terminal_and_other_vectors_unchanged(self):
        def rule(y,color=b'.6039 .6353 .651'):
            paths=b''.join(f'{x} {y} m\n{x+3} {y} l\n{x+3} {y+1} l\n{x} {y+1} l\n'.encode() for x in range(20,220,5))
            return color+b' RG '+color+b' rg\n'+paths+b'f\n'
        with fitz.open() as source,fitz.open() as out:
            p=source.new_page(width=210*m.PT,height=297*m.PT)
            raw=rule(120)+rule(80)+rule(40,b'.3 .3 .3')
            x=source.get_new_xref();source.update_object(x,'<<>>');source.update_stream(x,raw);source.xref_set_key(p.xref,'Contents',f'{x} 0 R')
            q=out.new_page(width=182*m.PT,height=257*m.PT);q.show_pdf_page(q.rect,source,0,keep_proportion=True)
            before=q.get_drawings();self.assertEqual(len(before),3);target=before[1]['rect'];slot={'footer':[target.x0,target.y1+8,target.x1,target.y1+9],'bottom':target.y1}
            self.assertEqual(m.remove_terminal_rule(out,q,slot),list(target))
            self.assertEqual([m.memo.draw_without_seq(d) for d in q.get_drawings()],[m.memo.draw_without_seq(before[0]),m.memo.draw_without_seq(before[2])])
            bad=before[-1]['rect'];prior=q.get_drawings();self.assertIsNone(m.remove_terminal_rule(out,q,{'footer':[bad.x0,bad.y1+8,bad.x1,bad.y1+9],'bottom':bad.y1}))
            self.assertEqual(prior,q.get_drawings())
    def test_reject_incomplete_anchors(self):
        with fitz.open() as doc:
            doc.new_page(width=182*m.PT,height=257*m.PT)
            with self.assertRaises(ValueError):m.slots(doc,{'2761':'only-one'})
    def test_eligible_thresholds_and_reuse_separation(self):
        assets=json.loads((m.word.ASSETS/'pool.json').read_text())['illustrations']
        clips=json.loads((m.word.ASSETS/'floor-clips.json').read_text())['assets']
        accents=json.loads((m.word.ASSETS/'accent-manifest.json').read_text())['illustrations']
        assets=[x for x in assets if x['file'] in clips]
        ss=[]
        for p in range(1,60):
            for col in (1,2):
                gap=4 if p==1 else 8 if p<=5 else 30
                ss.append({'page':p,'column':col,'footer':[30,704,250,705.2],'bottom':704-gap*m.PT,'gapMm':gap,'pageHeight':728.5})
        out=m.plan(ss,assets,accents,clips);last={};previous=None
        self.assertEqual([x['kind'] for x in out[:2]],['seamless','seamless'])
        for x in out:
            if not x.get('asset'):continue
            self.assertNotEqual(previous,x['asset']);self.assertGreaterEqual(x['page']-last.get(x['asset'],-100),3)
            last[x['asset']]=x['page'];previous=x['asset']
        self.assertEqual(len([x for x in out if x['kind']=='accent']),8)
        self.assertEqual(len([x for x in out if x['kind']=='memo' and x.get('asset')]),108)

if __name__=='__main__':unittest.main()
