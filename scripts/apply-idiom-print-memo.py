#!/usr/bin/env python3
"""Decorate measured free space at the bottom of each native Crossover idiom column.

Only the final native C/2-column A4->JIS B5 PDF is accepted. Anchors are the exact
printed idiom number -> stable ID map from the same pinned source. Never reflow,
replace an input, add a rule, change the word-MEMO script, or write assignments to
the registered pool. Verify source geometry/content and every outside-slot pixel.
"""
import argparse
import collections
import hashlib
import importlib.util
import json
import math
import re
from pathlib import Path

import fitz
from PIL import Image, ImageChops, ImageDraw

_spec=importlib.util.spec_from_file_location('crossover_word_memo',Path(__file__).with_name('apply-print-memo.py'))
word=importlib.util.module_from_spec(_spec);_spec.loader.exec_module(word)
PT=word.PT
GAP=5.6*min(182/210,257/297)*PT

def sha(path):
    h=hashlib.sha256()
    with open(path,'rb') as f:
        for data in iter(lambda:f.read(1<<20),b''): h.update(data)
    return h.hexdigest()

def slots(doc,anchors):
    """Fail closed on wrong edition/layout/number sequence; use actual column ink."""
    numbers=[]; result=[]
    for i,page in enumerate(doc,1):
        if page.rotation!=0 or abs(page.rect.width-182*PT)>.1 or abs(page.rect.height-257*PT)>.1:
            raise ValueError('Expected upright JIS B5')
        header=page.get_text(clip=fitz.Rect(0,0,page.rect.width,13*PT))
        if 'Crossover' not in header or '熟語編' not in header:
            raise ValueError(f'Not the continuous native idiom PDF: page {i}')
        f=word.footer_line(page)
        if f is None: raise ValueError(f'Missing native footer: page {i}')
        footer,color=f; midpoint=(footer.x0+footer.x1)/2
        rails=[(footer.x0,midpoint-GAP/2),(midpoint+GAP/2,footer.x1)]
        # Check the actual center rule before making a two-column region claim.
        if not any(abs((d['rect'].x0+d['rect'].x1)/2-midpoint)<1.5 and d['rect'].width<2 and d['rect'].height>20
                   for d in page.get_drawings()):
            raise ValueError(f'Missing center rule: page {i}')
        words=page.get_text('words')
        for col,(x0,x1) in enumerate(rails,1):
            found=sorted(((t[1],t[4]) for t in words if t[4].isdigit() and t[4] in anchors and abs(t[0]-x0)<1
                          and 13*PT-12<t[1]<footer.y0 and t[2]<x0+8*PT),key=lambda t:t[0])
            numbers.extend(n for _,n in found)
            # Empty/minimally populated columns are not guessed; a valid anchor
            # must be physically visible in this very column.
            if not found: continue
            n=found[-1][1]
            clip=fitz.Rect(x0,26,x1,footer.y0-1.5)
            pix=page.get_pixmap(matrix=fitz.Matrix(2,2),clip=clip,alpha=False)
            im=Image.frombytes('RGB',(pix.width,pix.height),pix.samples)
            box=im.convert('L').point(lambda v:255 if v<=244 else 0).getbbox()
            if not box: raise ValueError(f'Number without ink: {i}/{col}')
            bottom=clip.y0+box[3]/2
            if bottom<=found[-1][0] or footer.y0<=bottom: raise ValueError(f'Invalid body boundary: {i}/{col}')
            result.append({'page':i,'column':col,'number':n,'anchorId':anchors[n],
                           'bottom':bottom,'footer':[x0,footer.y0,x1,footer.y1],
                           'sharedFooter':list(footer),'color':list(color),'gapMm':round((footer.y0-bottom)/PT,2),
                           'pageHeight':page.rect.height})
    expected=[str(n) for n in range(1,len(anchors)+1)]
    if numbers!=expected: raise ValueError('Printed idiom numbers do not exactly match anchors')
    return result

def fit_memo(s,a,clips):
    m=clips[a['file']];f=fitz.Rect(s['footer']);center=(f.y0+f.y1)/2;ratio=m['pixelHeight']/m['pixelWidth'];b=m['baseline']
    top=s['bottom']+3*PT
    width=min(a['widthMm'],word.MAX_WIDTH_MM,word.HEAD_MM*m['pixelWidth']/m['headDiameterPx'])*PT
    width=min(width,(center-top-1.5*PT)/(ratio*b),(s['pageHeight']-center-2*PT)/(ratio*(1-b)))
    if width<8*PT:return None
    y=center-width*ratio*b
    return fitz.Rect(f.x1-width-PT,y,f.x1-PT,y+width*ratio)

def fit_accent(s,a):
    f=fitz.Rect(s['footer']);center=(f.y0+f.y1)/2;ratio=a['pixelHeight']/a['pixelWidth']
    w=min(a['widthMm']*PT,word.ACCENT_MAX_WIDTH,min(a['heightMm']*PT,word.ACCENT_MAX_HEIGHT,center-s['bottom']-word.ACCENT_CLEARANCE)/ratio)
    if w*ratio<word.ACCENT_MIN_HEIGHT:return None
    return fitz.Rect(f.x1-w-PT,center-w*ratio,f.x1-PT,center)

def plan(all_slots,assets,accents,clips):
    """Deterministic large-to-small fit: hardest MEMO slots get first choice.
    MEMO motifs are unique; tiny accents can repeat only with separation.
    No permanent assignments.
    """
    eligible=[s for s in all_slots if s['footer'][1]-s['bottom']>=word.MIN_GAP-word.GAP_EPSILON]
    others=[s for s in all_slots if s not in eligible and s['footer'][1]-s['bottom']>=5*PT-word.GAP_EPSILON]
    tight=[s for s in all_slots if s['footer'][1]-s['bottom']<5*PT-word.GAP_EPSILON]
    used=set();results=[{**s,'kind':'seamless'} for s in tight]
    # Smallest gap first. Pick the largest visible head among fitting reviewed assets.
    for s in sorted(eligible,key=lambda s:s['gapMm']):
        out={**s,'kind':'memo'}; choices=[]
        for a in assets:
            if a['file'] in used:continue
            r=fit_memo(s,a,clips)
            if r is not None:
                m=clips[a['file']];choices.append((r.width*m['headDiameterPx']/m['pixelWidth'],r.width,a['file'],a,r))
        if choices:
            _,_,_,a,r=max(choices,key=lambda q:q[:3]);used.add(a['file']);out.update(asset=a['file'],rect=list(r),assetData=a)
        else:out['hold']='No unused reviewed MEMO art fits; label only'
        results.append(out)
    # Start with six distinct small motifs. Reuse only when separated by at
    # least three physical pages, never on both columns of one page or in
    # consecutive decorated slots. If no fitting reviewed motif exists, hold.
    last={}; previous=None
    for s in sorted(others,key=lambda s:(s['page'],s['column'])):
        out={**s,'kind':'none'};choices=[]
        for a in accents:
            name=a['file'];prior=last.get(name)
            if name==previous or (prior is not None and s['page']-prior<3):continue
            r=fit_accent(s,a)
            if r is not None:choices.append((prior is None, s['page']-prior if prior is not None else 1000,r.height,r.width,name,a,r))
        if choices:
            *_,a,r=max(choices,key=lambda q:q[:5]);name=a['file'];out.update(kind='accent',asset=name,rect=list(r),assetData=a,reused=name in last)
            last[name]=s['page'];previous=name
        else:out['hold']='No fitting reviewed short accent at required separation; leave blank'
        results.append(out)
    return sorted(results,key=lambda s:(s['page'],s['column']))

# Exact native Chromium border color (#dce1e7) and a filled horizontal
# rectangle. The canonical scale wraps the original page content in a unique
# fullpage Form. Replace only its paint operator, never redraw/white out a rule.
_BORDER_FILL=(220/255,225/255,231/255)
_BORDER_OP=re.compile(rb'\.8627 \.8824 \.9059 RG \.8627 \.8824 \.9059 rg\s+([-\d.]+) ([-\d.]+) ([-\d.]+) ([-\d.]+) re\s+(f)(?=\s)')

def draw_without_seq(d):return {k:v for k,v in d.items() if k!='seqno'}

def remove_terminal_rule(doc,page,slot):
    f=fitz.Rect(slot['footer']);before=page.get_drawings();candidates=[]
    for d in before:
        r=d['rect'];color=d.get('fill')
        if (color and len(color)==3 and all(abs(a-b)<.002 for a,b in zip(color,_BORDER_FILL))
                and abs(r.x0-f.x0)<1.5 and abs(r.x1-f.x1)<1.5 and 0<r.height<1.5
                and abs(r.y1-slot['bottom'])<1.5 and r.y1<f.y0
                and len(d.get('items',[]))==1 and d['items'][0][0]=='re'):
            candidates.append(d)
    if not candidates:
        # Some renderer versions may already have no terminal line. Only
        # allow an absence; never guess at a different path or touch ink.
        slot['hold']='No exact terminal entry rule identified';return None
    if len(candidates)!=1:raise ValueError('Ambiguous terminal entry rule')
    target=candidates[0];r=target['rect'];forms=[x for x in page.get_xobjects() if x[1]=='fullpage']
    if len(forms)!=1:raise ValueError('Need canonical unique native fullpage form')
    xref=forms[0][0]
    if sum(any(x[0]==xref for x in p.get_xobjects()) for p in doc)!=1:raise ValueError('Cannot edit a shared page form')
    original=doc.xref_stream(xref);desired=[draw_without_seq(d) for d in before if d is not target]
    # Exact source operator matching validated against decoded vector result.
    # Try last rectangles first, as they are the terminal candidates.
    for match in reversed(list(_BORDER_OP.finditer(original))):
        if float(match[4])>2 or float(match[3])<100:continue
        doc.update_stream(xref,original[:match.start(5)]+b'n'+original[match.end(5):])
        if [draw_without_seq(d) for d in page.get_drawings()]==desired:
            slot['removedRule']=list(r);return list(r)
    doc.update_stream(xref,original)
    raise ValueError('Could not verify exact terminal paint operator removal')

def decorate(doc,planned,clips):
    for s in planned:
        p=doc[s['page']-1];f=fitz.Rect(s['footer']);allowed=[]
        if s['kind']=='seamless':
            r=remove_terminal_rule(doc,p,s)
            if r is not None:allowed.append(r)
        elif s['kind']=='memo':
            top=s['bottom']+3*PT
            p.insert_text((f.x0,top+8),'M E M O',fontname='hebo',fontsize=8,color=tuple(s['color']),overlay=True)
            # Label's explicit conservative bounding box; never span to other column.
            allowed.append([f.x0-0.3,top-1,f.x0+40,top+11])
            if s.get('asset'):
                m,png=word.reviewed_asset(s['assetData'],clips)
                word.insert_clipped_image(p,fitz.Rect(s['rect']),png,m);allowed.append(s['rect'])
        elif s['kind']=='accent':
            raw=word.reviewed_accent(s['assetData']);p.insert_image(fitz.Rect(s['rect']),stream=raw,overlay=True);allowed.append(s['rect'])
        s['allowedRects']=allowed
        for r in allowed:
            if s['kind']=='seamless':
                if r[0]<f.x0-1.5 or r[2]>f.x1+1.5 or abs(r[3]-s['bottom'])>=1.5:raise ValueError('Removed rule outside measured boundary')
            elif r[0]<f.x0-.5 or r[2]>f.x1+.5 or r[1]<s['bottom']+word.ACCENT_CLEARANCE-.5:raise ValueError('Decoration outside measured column gap')

def verify(original,output,planned):
    """Text/drawings/links remain unchanged; outside only new art/label rects.
    The raster check is analysis only; actual output retains original vectors.
    """
    bypage=collections.defaultdict(list)
    for s in planned:bypage[s['page']].append(s)
    with fitz.open(original) as a,fitz.open(output) as b:
        if len(a)!=len(b):raise ValueError('Page count changed')
        for j,(p,q) in enumerate(zip(a,b),1):
            ss=bypage[j]; labels=sum(s['kind']=='memo' for s in ss)
            if q.get_text().replace('M E M O\n','',labels)!=p.get_text():raise ValueError(f'Text content/order changed: {j}')
            # Preserve all old glyph span positions, not merely text content.
            def spans(page):
                return [(s['text'],s['bbox'],s['font'],s['size']) for b in page.get_text('dict')['blocks'] if b.get('type')==0 for l in b['lines'] for s in l['spans']]
            before=spans(p);after=spans(q)
            if after[:len(before)]!=before or any(t[0]!='M E M O' for t in after[len(before):]) or len(after)-len(before)!=labels:
                raise ValueError(f'Text geometry changed: {j}')
            removed=[fitz.Rect(s['removedRule']) for s in ss if s.get('removedRule')]
            prior=p.get_drawings();later=q.get_drawings()
            if removed:
                if len([d for d in prior if d['rect'] in removed])!=len(removed):raise ValueError('Terminal rule proof mismatch')
                equal=[draw_without_seq(d) for d in prior if d['rect'] not in removed]==[draw_without_seq(d) for d in later]
            else:equal=prior==later
            if not equal:raise ValueError(f'Other vector drawings changed: {j}')
            if p.rect!=q.rect or p.get_links()!=q.get_links():raise ValueError(f'Page geometry/links changed: {j}')
            oldimgs=[(x['digest'],x['bbox']) for x in p.get_image_info(hashes=True)]
            newimgs=[(x['digest'],x['bbox']) for x in q.get_image_info(hashes=True)]
            if newimgs[:len(oldimgs)]!=oldimgs or len(newimgs)-len(oldimgs)!=sum(bool(s.get('asset')) for s in ss):raise ValueError(f'Image digest/geometry changed: {j}')
            pa=p.get_pixmap(matrix=fitz.Matrix(2,2),alpha=False);pb=q.get_pixmap(matrix=fitz.Matrix(2,2),alpha=False)
            diff=ImageChops.difference(Image.frombytes('RGB',(pa.width,pa.height),pa.samples),Image.frombytes('RGB',(pb.width,pb.height),pb.samples))
            draw=ImageDraw.Draw(diff)
            for s in ss:
                for r in s['allowedRects']:draw.rectangle((math.floor(r[0]*2)-2,math.floor(r[1]*2)-2,math.ceil(r[2]*2)+2,math.ceil(r[3]*2)+2),fill=(0,0,0))
            if diff.getbbox():raise ValueError(f'Pixels changed outside allowed column slots: {j}')
    return {'pages':len(bypage),'allTextLinksImagesAndNonterminalDrawingsExact':True,'outsideAllowedPixelsChanged':0}

def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('input',type=Path);p.add_argument('output',type=Path,nargs='?');p.add_argument('--anchors',type=Path,required=True);p.add_argument('--scan',action='store_true');p.add_argument('--report',type=Path);a=p.parse_args()
    if not a.scan and (not a.output or a.output.exists() or a.output.resolve()==a.input.resolve() or not a.report or a.report.exists() or a.report.resolve() in {a.input.resolve(),a.output.resolve()}):p.error('Choose a fresh output PDF and report')
    anchors=json.loads(a.anchors.read_text());assert isinstance(anchors,dict) and all(isinstance(k,str) and k.isdigit() and isinstance(v,str) and v for k,v in anchors.items()) and len(set(anchors.values()))==len(anchors)
    oldsha=sha(a.input)
    with fitz.open(a.input) as doc:
        ss=slots(doc,anchors)
        if a.scan:print(json.dumps(ss,ensure_ascii=False,indent=2));return
        pool=json.loads((word.ASSETS/'pool.json').read_text());clipdoc=json.loads((word.ASSETS/'floor-clips.json').read_text());adoc=json.loads((word.ASSETS/'accent-manifest.json').read_text())
        if any(x.get('schemaVersion')!=1 for x in (pool,clipdoc,adoc)):raise ValueError('Unknown reviewed asset schema')
        clips=clipdoc['assets'];assets=[a for a in pool['illustrations'] if a['file'] in clips]
        # Fail closed if any reviewed candidate differs; never invent new art.
        for q in assets:word.reviewed_asset(q,clips)
        for q in adoc['illustrations']:word.reviewed_accent(q)
        planned=plan(ss,assets,adoc['illustrations'],clips);decorate(doc,planned,clips)
        doc.save(a.output,garbage=1,deflate=True)
    try:
        checked=verify(a.input,a.output,planned)
        if sha(a.input)!=oldsha:raise ValueError('Input changed')
    except Exception:
        a.output.unlink(missing_ok=True);raise
    for s in planned:s.pop('assetData',None)
    result={'inputSha256':oldsha,'outputSha256':sha(a.output),'anchors':len(anchors),'slots':planned,'summary':{'memo':sum(s['kind']=='memo' for s in planned),'memoIllustrations':sum(s['kind']=='memo' and bool(s.get('asset')) for s in planned),'accents':sum(s['kind']=='accent' for s in planned),'accentReuses':sum(bool(s.get('reused')) for s in planned),'undecorated':sum(s['kind']=='none' for s in planned),'seamless':sum(s['kind']=='seamless' for s in planned),'removedTerminalRules':sum(bool(s.get('removedRule')) for s in planned),**checked}}
    a.report.write_text(json.dumps(result,ensure_ascii=False,indent=2));print(json.dumps(result['summary'],ensure_ascii=False))

if __name__=='__main__':main()
