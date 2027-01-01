#!/usr/bin/env python3
"""Close the top blank strip in completed canonical JIS B5 Crossover PDFs.

Run after A4-to-B5 vector scaling and before adding MEMO overlays, never on
browser print data. Only a precisely matched numbered word row at the top of
an otherwise white strip qualifies. The first page, heading pages, partial
continued rows and ambiguous geometry are skipped. Default final extension is
1.00 mm; a smaller positive --extension-mm shortens the extension, and a
value above the measured strip skips that page rather than clipping content.
No text, font, illustration or body content is transformed. Original input is
never overwritten. Requires PyMuPDF; output saved with garbage=1 (no merging
of font objects). Atomic output after per-page text and pixel validation.
"""
from __future__ import annotations
import argparse
import math
import os
import re
import tempfile
from pathlib import Path
import fitz

MM = 72 / 25.4
B5 = (182*MM, 257*MM)
# Six production chapter tones, measured in canonical B5 PDFs and cross-checked
# against the chapter-tone CSS. Values are (dark rail/header, 12%, 3% shade).
CHAPTER_TONES=(
    ((.0706,.2314,.3882),(.8946,.9322,.9548),(.9736,.9831,.9887)),
    ((.0784,.3373,.3608),(.8965,.9412,.9393),(.9741,.9853,.9848)),
    ((.2078,.2431,.4627),(.9233,.9285,.9576),(.9808,.9821,.9894)),
    ((.3647,.2118,.3725),(.9435,.9219,.9435),(.9859,.9805,.9859)),
    ((.4431,.2431,.1882),(.9591,.9233,.9115),(.9898,.9808,.9779)),
    ((.1922,.3373,.2471),(.9233,.9412,.9275),(.9808,.9853,.9819)),
)
RULE=(.5294,.6431,.7059)
WHITE=(1.,1.,1.)

def close(a,b,tol=.20): return abs(a-b)<=tol

def rgb(a,b,tol=.008): return a is not None and len(a)==3 and all(abs(x-y)<=tol for x,y in zip(a,b))

def rect_fill(d):
    return d.get('type')=='f' and len(d.get('items',[]))==1 and d['items'][0][0]=='re' and d.get('fill_opacity',1)==1

def inside(r, x0,y0,x1,y1): return r.x0>=x0 and r.y0>=y0 and r.x1<=x1 and r.y1<=y1

def detect(p):
    """Return exactly the vector pieces to extend, or None. Never infer from text alone."""
    if p.number == 0 or p.rotation != 0 or not all(close(a,b,.10) for a,b in zip((p.rect.width,p.rect.height),B5)): return None
    ds = p.get_drawings()
    header=sorted([d for d in ds if rect_fill(d) and any(rgb(d.get('fill'),t[0],.002) for t in CHAPTER_TONES) and close(d['rect'].y0,22.713) and close(d['rect'].y1,24.011) and d['rect'].width>30],key=lambda d:d['rect'].x0)
    if not 1<=len(header)<=3: return None
    color=header[0]['fill']
    if not all(rgb(d['fill'],color,.0002) for d in header): return None
    tones=[t for t in CHAPTER_TONES if rgb(color,t[0],.002)]
    if len(tones)!=1: return None
    shades_for_tone=tones[0][1:]
    h=fitz.Rect(header[0]['rect']);
    for d in header[1:]:
        if not close(d['rect'].x0,h.x1,.03): return None
        h |= d['rect']
    if not close(h.x0,29.75) or not close(h.x1,486.623): return None
    matches=lambda d,target: rect_fill(d) and rgb(d.get('fill'),RULE) and close(d['rect'].x0,target,.15) and close(d['rect'].width,.649,.12) and close(d['rect'].y0,29.203,.15) and d['rect'].height>10
    lines=[]
    for target in (42.081,166.033,302.965):
        choices=[d for d in ds if matches(d,target)]
        if len(choices)!=1: return None
        lines.append(choices[0])
    y=lines[0]['rect'].y0; bottom=lines[0]['rect'].y1
    if not all(close(d['rect'].y0,y,.04) and close(d['rect'].y1,bottom,.12) for d in lines): return None
    shades=[d for d in ds if rect_fill(d) and any(rgb(d.get('fill'),c,.002) for c in shades_for_tone) and close(d['rect'].x0,166.682,.12) and close(d['rect'].x1,303.614,.12) and close(d['rect'].y0,y,.04) and close(d['rect'].y1,bottom,.12)]
    if len(shades)!=1 or not close((y-h.y1)/MM,1.832,.10): return None
    # A page continuing an earlier word may begin with shade and rule but lacks
    # the dark number rail and numeric text. Require both plus headword text.
    badges=[d for d in ds if rgb(d.get('fill'),color,.0002) and inside(d['rect'],28,y+1,57,y+22) and 19<d['rect'].width<30 and 12<d['rect'].height<19 and d.get('fill_opacity',1)==1]
    if len(badges)!=1: return None
    b=badges[0]['rect']; words=p.get_text('words')
    digits=[w for w in words if fitz.Rect(w[:4]) in b and re.fullmatch(r'\d{1,4}(?:[-.]\d+)?',w[4])]
    if len(digits)!=1: return None
    heads=[w for w in words if 57<=w[0]<166 and y+2<w[1]<y+12 and re.match(r"[A-Za-z]",w[4])]
    if not heads: return None
    # No title/heading/text can occupy the blank strip. Pixel guard sees
    # vector glyphs, drawings, and image ink that text extraction may miss.
    if any(h.y1 < (w[1]+w[3])/2 < y for w in words): return None
    strip=fitz.Rect(h.x0,h.y1+.32,h.x1,y-.32)
    if min(p.get_pixmap(matrix=fitz.Matrix(4,4),clip=strip,alpha=False).samples)<249: return None
    # Guard the narrow anti-aliasing erase margin on all sides of the old line.
    for guard in (fitz.Rect(h.x0-.5,h.y0-.9,h.x1+.5,h.y0-.4), fitz.Rect(h.x0-.9,h.y0-.5,h.x0-.4,h.y1+.5), fitz.Rect(h.x1+.4,h.y0-.5,h.x1+.9,h.y1+.5)):
        if min(p.get_pixmap(matrix=fitz.Matrix(6,6),clip=guard,alpha=False).samples)<249: return None
    return h,header,y,shades[0],lines,digits[0][4]

def apply_page(p,extension_mm):
    found=detect(p)
    if found is None: return None
    h,header,y,shade,lines,number=found
    shift=y-h.y1-extension_mm*MM
    if shift < -0.02: return None
    shift=max(0,shift)
    if shift>0.02:
        p.draw_rect(fitz.Rect(h.x0-.35,h.y0-.35,h.x1+.35,h.y1+.35),fill=WHITE,color=None,overlay=True)
        for d in header:
            r=fitz.Rect(d['rect']);r.y0+=shift;r.y1+=shift
            p.draw_rect(r,fill=d['fill'],color=None,overlay=True)
    for d in [shade,*lines]:
        r=d['rect']; p.draw_rect(fitz.Rect(r.x0,h.y1+shift,r.x1,y),fill=d['fill'],color=None,overlay=True)
    return {'page':p.number+1,'number':number,'extension_mm':round((y-h.y1-shift)/MM,6),'header_shift_mm':round(shift/MM,6),'band':list((h.x0,h.y0 if shift>0.02 else h.y1,h.x1,y))}

def verify(a,b,allowed):
    """Confirm equal text positions and raster outside changed top strip."""
    if a.rect!=b.rect or a.get_text('words')!=b.get_text('words'): raise ValueError(f'page {a.number+1}: text/size changed')
    # Image identity and locations: digest over decoded pixels, independent of xref.
    def imgs(p): return [(r['digest'],r['bbox'],r['transform']) for r in p.get_image_info(hashes=True)]
    if imgs(a)!=imgs(b): raise ValueError(f'page {a.number+1}: image content/position changed')
    if a.get_fonts(full=True)!=b.get_fonts(full=True): raise ValueError(f'page {a.number+1}: font references changed')
    if allowed is None:
        if a.get_pixmap(alpha=False).samples!=b.get_pixmap(alpha=False).samples: raise ValueError(f'page {a.number+1}: unexpected pixel change')
        return
    x0,y0,x1,y1=allowed
    # Bounding pixel coverage can straddle fractional vector edges. Compare
    # everything strictly outside the one-pixel boundary at 2x rendering.
    mat=fitz.Matrix(2,2)
    clips=[fitz.Rect(0,0,a.rect.width,math.floor(y0*2)/2),fitz.Rect(0,math.ceil(y1*2)/2,a.rect.width,a.rect.height),fitz.Rect(0,y0,math.floor(x0*2)/2,y1),fitz.Rect(math.ceil(x1*2)/2,y0,a.rect.width,y1)]
    for clip in clips:
        if a.get_pixmap(matrix=mat,clip=clip,alpha=False).samples!=b.get_pixmap(matrix=mat,clip=clip,alpha=False).samples: raise ValueError(f'page {a.number+1}: pixels changed outside approved strip')

def process(src:Path,dst:Path,extension_mm=1.0):
    if not 0 < extension_mm<=3: raise ValueError('extension must be greater than 0 and at most 3 mm')
    if src.resolve()==dst.resolve(): raise ValueError('input and output must differ')
    if dst.exists(): raise FileExistsError(dst)
    dst.parent.mkdir(parents=True,exist_ok=True)
    fd,tmp=tempfile.mkstemp(suffix='.pdf',dir=dst.parent); os.close(fd)
    try:
        with fitz.open(src) as d:
            report=[x for p in d if (x:=apply_page(p,extension_mm)) is not None]
            d.save(tmp,garbage=1,deflate=True)
        allowed={x['page']:x['band'] for x in report}
        with fitz.open(src) as a, fitz.open(tmp) as b:
            if len(a)!=len(b): raise ValueError('page count changed')
            for i in range(len(a)): verify(a[i],b[i],allowed.get(i+1))
        os.replace(tmp,dst); return report
    finally:
        if os.path.exists(tmp): os.unlink(tmp)

def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('source',type=Path);p.add_argument('target',type=Path);p.add_argument('--extension-mm',type=float,default=1.0);args=p.parse_args()
    import json
    found=process(args.source,args.target,args.extension_mm)
    print(json.dumps({'changed_pages':len(found),'pages':found},ensure_ascii=False))
if __name__=='__main__': main()
