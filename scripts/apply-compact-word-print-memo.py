#!/usr/bin/env python3
"""Decorate native JIS B5 compact Crossover chapter 5/6 column endings.

The same pinned chapter's complete printed-number -> stable-ID map is mandatory.
The idiom geometry/asset/pixel verification machinery is shared. No source or
registered manifest is changed. A missing/ambiguous terminal rule is held, not
painted over. Use a fresh output; direct browser printing is not modified.
"""
import argparse, collections, importlib.util, json, math, re
from pathlib import Path
import fitz
from PIL import Image

_here=Path(__file__).resolve().parent
_spec=importlib.util.spec_from_file_location('idiom_memo',_here/'apply-idiom-print-memo.py')
memo=importlib.util.module_from_spec(_spec);_spec.loader.exec_module(memo)
word=memo.word; PT=word.PT; SCALE=min(182/210,257/297); GAP=5*SCALE*PT
CHAPTERS={(1841,2760):5,(2761,3000):6}
RAIL_OFFSET=4.35*SCALE*PT
_DASH_COLOR=(154/255,162/255,166/255)
_DASH_OP=re.compile(rb'\.6039 \.6353 \.651 RG \.6039 \.6353 \.651 rg\s+(?:/G\d+ gs\s+)?(?:[-\d.]+ [-\d.]+ [ml]\s+){20,}(f)(?=\s)')

def slots(doc,anchors):
    if not anchors:raise ValueError('Empty anchor set')
    expected=sorted(anchors,key=int); chapter=CHAPTERS.get((int(expected[0]),int(expected[-1])))
    if chapter is None or list(map(int,expected))!=list(range(int(expected[0]),int(expected[-1])+1)):
        raise ValueError('Provide a complete compact chapter 5 or 6 anchor map')
    numbers=[]; result=[]
    for i,p in enumerate(doc,1):
        if p.rotation!=0 or abs(p.rect.width-182*PT)>.1 or abs(p.rect.height-257*PT)>.1:
            raise ValueError('Expected upright JIS B5')
        header=p.get_text(clip=fitz.Rect(0,0,p.rect.width,13*PT))
        if f'Chapter {chapter}' not in header: raise ValueError(f'Unexpected chapter/header: {i}')
        f=word.footer_line(p)
        if f is None: raise ValueError(f'No native footer: {i}')
        footer,color=f; mid=(footer.x0+footer.x1)/2
        drawings=p.get_drawings()
        if not any(abs((d['rect'].x0+d['rect'].x1)/2-mid)<1.5 and d['rect'].width<2 and d['rect'].height>20
                   for d in drawings):raise ValueError(f'No center rule: {i}')
        for col,(x0,x1) in enumerate([(footer.x0,mid-GAP/2),(mid+GAP/2,footer.x1)],1):
            # The invisible accessible number is centred inside the actual
            # vector badge; confirm the nearby vertical rail and badge path.
            found=[]
            for t in p.get_text('words'):
                r=fitz.Rect(t[:4]);n=t[4]
                if n not in anchors or abs((r.x0+r.x1)/2-(x0+RAIL_OFFSET))>1.3 or not 25<r.y0<footer.y0:continue
                if not any(d.get('fill') and len(d['items'])>=4 and d['rect'].contains(r) and
                           15<d['rect'].width<28 and 9<d['rect'].height<18 and
                           all(abs(a-b)<.025 for a,b in zip(d['fill'],color)) for d in drawings):
                    raise ValueError(f'No corresponding vector number badge: {i}/{col}/{n}')
                found.append((r.y0,n))
            found.sort(); numbers.extend(n for _,n in found)
            if not found:
                # Only a demonstrably empty final right column following the
                # last numbered left row may receive writing space. Derive the
                # exact columns from the shared footer + a measured terminal
                # left rule; verify all interior pixels are white. No fake word
                # ID: record the preceding anchor separately.
                prior=result[-1] if result else None
                if i==len(doc) and col==2 and numbers==expected and prior and prior['page']==i and prior['column']==1:
                    left=fitz.Rect(prior['footer'])
                    left_rule=any(abs(d['rect'].x0-left.x0)<1.5 and abs(d['rect'].x1-left.x1)<1.5
                        and abs(d['rect'].y1-prior['bottom'])<1.5 and 0<d['rect'].height<1.5
                        and d.get('fill') and all(abs(a-b)<.002 for a,b in zip(d['fill'],_DASH_COLOR))
                        for d in drawings)
                    empty_clip=fitz.Rect(x0,29.25,x1,footer.y0-1.5); px=p.get_pixmap(matrix=fitz.Matrix(2,2),clip=empty_clip,alpha=False)
                    # Native PDF antialiasing can produce neutral RGB254 on an
                    # otherwise white region; accept only that rounding floor,
                    # plus no extracted glyphs or illustration intersection.
                    rgb=Image.frombytes('RGB',(px.width,px.height),px.samples)
                    white=all(lo>=254 for lo,hi in rgb.getextrema())
                    empty_text=not p.get_text(clip=empty_clip).strip()
                    empty_ill=not any(fitz.Rect(im['bbox']).intersects(empty_clip) for im in p.get_image_info())
                    white=white and empty_text and empty_ill
                    if left_rule and white:
                        bottom=empty_clip.y0
                        result.append({'page':i,'column':col,'number':None,'anchorId':None,'emptyColumn':True,'precedingAnchorId':prior['anchorId'],
                            'bottom':bottom,'footer':[x0,footer.y0,x1,footer.y1],'sharedFooter':list(footer),'color':list(color),
                            'gapMm':round((footer.y0-bottom)/PT,2),'pageHeight':p.rect.height})
                continue
            clip=fitz.Rect(x0,26,x1,footer.y0-1.5)
            pix=p.get_pixmap(matrix=fitz.Matrix(2,2),clip=clip,alpha=False)
            bounds=Image.frombytes('RGB',(pix.width,pix.height),pix.samples).convert('L').point(lambda v:255 if v<=244 else 0).getbbox()
            if not bounds:raise ValueError('Missing visible body')
            bottom=clip.y0+bounds[3]/2
            if not found[-1][0]<bottom<footer.y0:raise ValueError('Invalid measured body end')
            n=found[-1][1]
            result.append({'page':i,'column':col,'number':n,'anchorId':anchors[n],'bottom':bottom,
                'footer':[x0,footer.y0,x1,footer.y1],'sharedFooter':list(footer),'color':list(color),
                'gapMm':round((footer.y0-bottom)/PT,2),'pageHeight':p.rect.height})
    if numbers!=expected:raise ValueError('Visible rail-number sequence differs from pinned anchors')
    return result

def remove_terminal_rule(doc,page,slot):
    f=fitz.Rect(slot['footer']);before=page.get_drawings()
    targets=[d for d in before if d.get('fill') and all(abs(a-b)<.002 for a,b in zip(d['fill'],_DASH_COLOR))
         and abs(d['rect'].x0-f.x0)<1.5 and abs(d['rect'].x1-f.x1)<1.5 and 0<d['rect'].height<1.5
         and abs(d['rect'].y1-slot['bottom'])<1.5 and d['rect'].y1<f.y0
         and len(d['items'])>=20 and all(it[0]=='l' for it in d['items'])]
    if len(targets)!=1:
        slot['hold']='No unique exact dashed terminal rule';return None
    target=targets[0];r=target['rect'];forms=[x for x in page.get_xobjects() if x[1]=='fullpage']
    if len(forms)!=1:raise ValueError('Need unique canonical fullpage form')
    xref=forms[0][0]
    if sum(any(x[0]==xref for x in p.get_xobjects()) for p in doc)!=1:raise ValueError('Shared page form')
    original=doc.xref_stream(xref);desired=[memo.draw_without_seq(d) for d in before if d is not target]
    for match in reversed(list(_DASH_OP.finditer(original))):
        doc.update_stream(xref,original[:match.start(1)]+b'n'+original[match.end(1):])
        if [memo.draw_without_seq(d) for d in page.get_drawings()]==desired:
            slot['removedRule']=list(r);return list(r)
    doc.update_stream(xref,original)
    slot['hold']='Exact terminal paint operator not proved';return None

def plan(ss,assets,accents,clips):
    # Each chapter is read left then right. First use unique motifs; after
    # exhaustion choose the most distant prior use, at least 3 pages away.
    def allocate(s,options,fit,last,previous,kind):
        choices=[]
        for a in options:
            name=a['file'];prior=last.get(name)
            if name==previous or prior is not None and s['page']-prior<3:continue
            r=fit(s,a)
            if r is not None:choices.append((prior is None, s['page']-prior if prior is not None else 10**6, r.width,name,a,r))
        if not choices:return None
        *_,a,r=max(choices,key=lambda q:q[:4]);name=a['file'];out={**s,'kind':kind,'asset':name,'rect':list(r),'assetData':a,'reused':name in last}
        last[name]=s['page'];return out
    result=[];memlast={};acclast={};prev_mem=None;prev_acc=None
    for s in sorted(ss,key=lambda z:(z['page'],z['column'])):
        gap=s['footer'][1]-s['bottom']
        if gap<5*PT-word.GAP_EPSILON:result.append({**s,'kind':'seamless'})
        elif gap>=word.MIN_GAP-word.GAP_EPSILON:
            picked=allocate(s,assets,lambda s,a:memo.fit_memo(s,a,clips),memlast,prev_mem,'memo')
            if picked:prev_mem=picked['asset'];result.append(picked)
            else:result.append({**s,'kind':'memo','hold':'No reviewed MEMO art fits with separation'})
        else:
            picked=allocate(s,accents,memo.fit_accent,acclast,prev_acc,'accent')
            if picked:prev_acc=picked['asset'];result.append(picked)
            else:result.append({**s,'kind':'none','hold':'No reviewed accent fits with separation'})
    return result

def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('input',type=Path);p.add_argument('output',type=Path,nargs='?')
    p.add_argument('--anchors',type=Path,required=True);p.add_argument('--scan',action='store_true');p.add_argument('--report',type=Path)
    a=p.parse_args()
    if not a.scan and (not a.output or a.output.exists() or a.output.resolve()==a.input.resolve() or not a.report or a.report.exists() or a.report.resolve() in {a.input.resolve(),a.output.resolve()}):p.error('Choose fresh output and report')
    anchors=json.loads(a.anchors.read_text())
    if not isinstance(anchors,dict) or not all(isinstance(k,str) and k.isdigit() and isinstance(v,str) and v for k,v in anchors.items()) or len(set(anchors.values()))!=len(anchors):raise ValueError('Invalid anchor map')
    oldsha=memo.sha(a.input)
    with fitz.open(a.input) as doc:
        ss=slots(doc,anchors)
        if a.scan:print(json.dumps(ss,ensure_ascii=False,indent=2));return
        pool=json.loads((word.ASSETS/'pool.json').read_text());clipdoc=json.loads((word.ASSETS/'floor-clips.json').read_text());adoc=json.loads((word.ASSETS/'accent-manifest.json').read_text())
        if any(x.get('schemaVersion')!=1 for x in (pool,clipdoc,adoc)):raise ValueError('Unknown asset schema')
        clips=clipdoc['assets'];assets=[x for x in pool['illustrations'] if x['file'] in clips]
        for x in assets:word.reviewed_asset(x,clips)
        for x in adoc['illustrations']:word.reviewed_accent(x)
        planned=plan(ss,assets,adoc['illustrations'],clips);memo.remove_terminal_rule=remove_terminal_rule
        memo.decorate(doc,planned,clips);doc.save(a.output,garbage=1,deflate=True)
    try:
        checked=memo.verify(a.input,a.output,planned)
        if memo.sha(a.input)!=oldsha:raise ValueError('Input changed')
    except Exception:
        a.output.unlink(missing_ok=True);raise
    for s in planned:s.pop('assetData',None)
    summary={k:sum(s['kind']==k for s in planned) for k in ('memo','accent','seamless','none')}
    summary.update(memoIllustrations=sum(s['kind']=='memo' and bool(s.get('asset')) for s in planned),removedTerminalRules=sum(bool(s.get('removedRule')) for s in planned),**checked)
    a.report.write_text(json.dumps({'inputSha256':oldsha,'outputSha256':memo.sha(a.output),'anchors':len(anchors),'slots':planned,'summary':summary},ensure_ascii=False,indent=2));print(json.dumps(summary,ensure_ascii=False))

if __name__=='__main__':main()
