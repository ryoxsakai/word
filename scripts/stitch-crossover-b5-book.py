#!/usr/bin/env python3
"""Left-bound Crossover native JIS B5 book assembly, after part-level QA.

Input manifest is a local, frozen, verified edition, not a live renderer:
{"revision":"...","parts":[{"key":"front","title":"前付","file":"...pdf",
  "sha256":"...","pages":4,"proofRevision":"...","verified":true}, ...]}.
Part order is front, six word Chapters in stable-key order, idioms, index.
Only minimum completely blank B5 parity pages are inserted. The source PDFs,
their visible printed numbers/references, and registered data are immutable.
"""
import argparse, hashlib, json, os, tempfile
from pathlib import Path
import fitz

PT=72/25.4
ORDER=['front','chapter12','chapter16','chapter13','chapter14','chapter18','chapter17','idioms','index']
SIDES={k:('left' if k.startswith('chapter') else 'right') for k in ORDER}
MAX_PAGES=500

def sha(path):
    h=hashlib.sha256()
    with open(path,'rb') as f:
        for data in iter(lambda:f.read(1<<20),b''):h.update(data)
    return h.hexdigest()

def plan(parts):
    if [x.get('key') for x in parts]!=ORDER:raise ValueError('Unexpected chapter/part order')
    cursor=0;rows=[]
    for p in parts:
        pages=p.get('pages')
        if type(pages) is not int or pages<=0:raise ValueError('Invalid page count')
        side=SIDES[p['key']]
        blank=int(((cursor+1)%2==1)!=(side=='right'))
        start=cursor+blank+1;cursor=start+pages-1
        rows.append({**p,'physicalSide':side,'blankBefore':blank,'startPage':start,'endPage':cursor})
    if cursor>MAX_PAGES:raise ValueError(f'Edition exceeds {MAX_PAGES} physical B5 pages')
    return rows

def page_geometry(pg):
    return pg.rotation==0 and abs(pg.rect.width-182*PT)<.01 and abs(pg.rect.height-257*PT)<.01

def signature(pg):
    return (pg.rect,pg.rotation,pg.get_text(),pg.get_text('words'),pg.get_drawings(),
        [(i['digest'],i['bbox'],i['transform'],i['width'],i['height']) for i in pg.get_image_info(hashes=True)])

def links(pg,offset=0):
    rows=[]
    for l in pg.get_links():
        z={k:v for k,v in l.items() if k not in ('xref','id')}
        if z['kind']==fitz.LINK_GOTO and z.get('page',-1)>=0:z['page']+=offset
        rows.append(z)
    return rows

def digest(pg):
    return hashlib.sha256(repr((signature(pg),links(pg))).encode()).hexdigest()

def check_blank(pg):
    if (not page_geometry(pg) or pg.get_contents() or pg.get_text().strip() or pg.get_drawings()
        or pg.get_image_info() or pg.get_links() or set(pg.get_pixmap(matrix=fitz.Matrix(.5,.5),alpha=False).samples)!={255}):
        raise ValueError('Parity page is not completely blank')

def stitch(manifest,output):
    output=Path(output).resolve()
    if output.exists() or not manifest.get('revision') or manifest.get('publicationPending') is not False:raise ValueError('Choose fresh output and published frozen edition')
    revision=manifest['revision']; rows=plan(manifest['parts'])
    for p in rows:
        f=Path(p['file']).resolve()
        if f==output or not p.get('verified') or p.get('proofRevision')!=revision or sha(f)!=p.get('sha256'):
            raise ValueError('Unverified, stale or changed part: '+p['key'])
    # New unique temporary file; no source or existing output can be replaced.
    with tempfile.NamedTemporaryFile(suffix='.pdf',dir=output.parent,delete=False) as t:tmp=Path(t.name)
    tmp.unlink()
    cursor=0;proof=[]
    try:
        for p in rows:
            offset=p['startPage']-1
            with fitz.open(p['file']) as src:
                if len(src)!=p['pages'] or not all(page_geometry(q) for q in src):raise ValueError('Part geometry mismatch: '+p['key'])
                doc=fitz.open(tmp) if cursor else fitz.open()
                if len(doc)!=cursor:raise ValueError('Rolling assembly page count mismatch')
                if p['blankBefore']:doc.new_page(width=182*PT,height=257*PT)
                doc.insert_pdf(src,links=True,annots=True,widgets=True)
                doc.set_toc([[1,q.get('title',q['key']),q['startPage']] for q in rows if q['startPage']<=p['endPage']])
                doc.set_page_labels([{'startpage':0,'style':'D','firstpagenum':1,'prefix':''}])
                if cursor:doc.saveIncr()
                else:doc.save(tmp,garbage=1,deflate=True)
                doc.close()
                with fitz.open(tmp) as result:
                    if p['blankBefore']:check_blank(result[cursor])
                    sig=[]
                    for j,q in enumerate(src):
                        target=result[offset+j]
                        if signature(q)!=signature(target) or links(q,offset)!=links(target):raise ValueError(f'Part page changed: {p["key"]}/{j+1}')
                        sig.append(digest(target))
                    if len(result)!=p['endPage']:raise ValueError('Part boundary mismatch')
                if sha(p['file'])!=p['sha256']:raise ValueError('Source changed during assembly')
                proof.append({**p,'pageSignatures':sig})
            cursor=p['endPage']
        # Recheck every physical page after the last incremental append.
        with fitz.open(tmp) as result:
            cursor=0
            for p in proof:
                if p['blankBefore']:check_blank(result[cursor]);cursor+=1
                if cursor+1!=p['startPage'] or ((cursor+1)%2==1)!=(p['physicalSide']=='right'):raise ValueError('Physical start side mismatch')
                for j,h in enumerate(p['pageSignatures']):
                    if digest(result[cursor+j])!=h:raise ValueError('Final page signature mismatch')
                cursor+=p['pages']
            if len(result)!=cursor or cursor>MAX_PAGES or [x[2] for x in result.get_toc()]!=[x['startPage'] for x in proof]:
                raise ValueError('Final page count/bookmark mismatch')
            labels=result.get_page_labels()
            if labels!=[{'startpage':0,'style':'D','prefix':'','firstpagenum':1}]:raise ValueError('Physical page labels mismatch')
        # Same-directory hard link is atomic and never overwrites an existing file.
        os.link(tmp,output);tmp.unlink()
    except Exception:
        tmp.unlink(missing_ok=True);raise
    return {'revision':revision,'pages':cursor,'blankPages':sum(p['blankBefore'] for p in proof),'leftBound':True,
        'allOriginalPagesExact':True,'visibleFolioChanges':False,'sha256':sha(output),'sizeBytes':output.stat().st_size,'parts':proof}

def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('--manifest',type=Path,required=True);p.add_argument('--output',type=Path,required=True);p.add_argument('--report',type=Path,required=True)
    a=p.parse_args()
    if a.report.exists() or a.report.resolve() in {a.manifest.resolve(),a.output.resolve()}:p.error('Choose a new report path')
    manifest=json.loads(a.manifest.read_text());r=stitch(manifest,a.output)
    with a.report.open('x') as report:json.dump(r,report,ensure_ascii=False,indent=2)
    print(json.dumps({k:v for k,v in r.items() if k!='parts'},ensure_ascii=False))
if __name__=='__main__':main()
