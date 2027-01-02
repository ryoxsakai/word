#!/usr/bin/env python3
import fitz,importlib.util,tempfile,unittest
from pathlib import Path
s=importlib.util.spec_from_file_location('stitch',Path(__file__).with_name('stitch-crossover-b5-book.py'))
m=importlib.util.module_from_spec(s);s.loader.exec_module(m)
class BookParity(unittest.TestCase):
    def test_real_plan_and_cap(self):
        rows=m.plan([{'key':k,'pages':n} for k,n in zip(m.ORDER,[4,75,122,45,59,70,18,17,22])])
        self.assertEqual([r['startPage'] for r in rows],[1,6,82,204,250,310,380,399,417])
        self.assertEqual(rows[-1]['endPage'],438)
        self.assertEqual(sum(x['blankBefore'] for x in rows),6)
        bad=[{'key':k,'pages':100} for k in m.ORDER]
        with self.assertRaises(ValueError):m.plan(bad)
    def test_actual_blank_pages_links_labels_and_immutable_parts(self):
        with tempfile.TemporaryDirectory() as td:
            d=Path(td);parts=[]
            for i,k in enumerate(m.ORDER):
                f=d/(k+'.pdf')
                with fitz.open() as doc:
                    page=doc.new_page(width=182*m.PT,height=257*m.PT)
                    page.insert_text((30,50),k)
                    page.insert_link({'kind':fitz.LINK_URI,'from':fitz.Rect(30,38,120,53),'uri':'https://example.com/'+k})
                    if i%2==0:doc.new_page(width=182*m.PT,height=257*m.PT).insert_text((30,50),k+' second')
                    doc.save(f);n=len(doc)
                parts.append({'key':k,'title':k,'file':str(f),'pages':n,'proofRevision':'frozen-test','verified':True,'sha256':m.sha(f)})
            out=d/'book.pdf';r=m.stitch({'revision':'frozen-test','publicationPending':False,'parts':parts},out)
            self.assertTrue(r['allOriginalPagesExact'])
            with fitz.open(out) as book:
                self.assertEqual(len(book),r['pages'])
                for p in r['parts']:
                    self.assertEqual((p['startPage']%2==1),p['physicalSide']=='right')
                    if p['blankBefore']:m.check_blank(book[p['startPage']-2])
                    self.assertEqual(book[p['startPage']-1].get_text().strip(),p['key'])
                    self.assertEqual(book[p['startPage']-1].get_links()[0]['uri'],'https://example.com/'+p['key'])
                    self.assertEqual(m.sha(p['file']),p['sha256'])
            with self.assertRaises(ValueError):m.stitch({'revision':'frozen-test','publicationPending':False,'parts':parts},out)
if __name__=='__main__':unittest.main()
