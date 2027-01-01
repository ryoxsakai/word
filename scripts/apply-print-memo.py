#!/usr/bin/env python3
"""Decorate a *finished native Crossover three-column PDF* without reflow.

Usage: python scripts/apply-print-memo.py input.pdf output.pdf --anchors anchors.json
anchors.json maps printed headword numbers to stable vocabulary IDs and is
generated from the same version as the PDF. --scan only reports candidate slots.
The source PDF remains unchanged. Requires PyMuPDF and Pillow.
"""
import argparse
import json
from pathlib import Path
import re

import fitz
from PIL import Image
from io import BytesIO

PT = 72 / 25.4
MIN_GAP = 25 * PT
ASSETS = Path(__file__).resolve().parents[1] / "public/assets/print-memo"


def footer_line(page):
    # Exact geometry of the native Crossover running footer; reject other PDFs.
    candidates = []
    for draw in page.get_drawings():
        r = draw["rect"]
        color = draw.get("fill") or draw.get("color")
        if (color and r.width >= page.rect.width * .72 and 0 < r.height <= 3
                and page.rect.height - 15*PT < r.y0 < page.rect.height - 5*PT
                and max(color) < .65):
            candidates.append((r, color))
    return max(candidates, key=lambda x:x[0].y0) if candidates else None


def last_ink(page, footer):
    """Render a small analysis image; don't rasterize the output PDF."""
    clip = fitz.Rect(footer.x0, 13*PT, footer.x1, footer.y0-1.5)
    pix = page.get_pixmap(matrix=fitz.Matrix(2, 2), clip=clip, alpha=False)
    im = Image.frombytes("RGB",(pix.width,pix.height),pix.samples)
    # Includes colored fills, dashed separators and illustrations, not only text.
    mask = im.convert("L").point(lambda v:255 if v <= 244 else 0)
    # Ignore isolated single-pixel antialiasing artifacts, but not actual ink.
    # (False positives reduce memo space and are harmless.)
    box = mask.getbbox()
    return clip.y0 + box[3]/2 if box else None


def headword_no(page, footer):
    """Native layout: printed entry number is inside the left rail badge."""
    matches = []
    # Browser PDFs can encode a visible badge number as an unnamed Type3
    # font. Recognize the actual dark badge shape rather than its font name.
    colored_badges = [
        d["rect"] for d in page.get_drawings()
        if d.get("fill") and max(d["fill"]) < .65
        and footer.x0-1 <= d["rect"].x0 <= footer.x0+3*PT
        and 12 <= d["rect"].width <= 40
        and 8 <= d["rect"].height <= 25
    ]
    for block in page.get_text("dict")["blocks"]:
        if block.get("type") != 0:
            continue
        for line in block["lines"]:
            text = "".join(s["text"] for s in line["spans"]).strip()
            x0, y0, x1, y1 = line["bbox"]
            # Require a number in the narrow left rail, below the running
            # header and above the footer, with legacy bold or badge evidence.
            if (re.fullmatch(r"[0-9]{1,4}", text) and footer.x0 <= x0 <= footer.x0+10*PT
                    and x1 <= footer.x0+13*PT and y0 > 13*PT and y1 < footer.y0
                    and (all("Bold" in span["font"] for span in line["spans"])
                         or any(r.contains(fitz.Rect(x0, y0, x1, y1)) for r in colored_badges))):
                matches.append((y0, text))
    return max(matches)[1] if matches else None


def candidates(doc, anchors):
    for i, page in enumerate(doc):
        if page.rotation != 0:
            continue
        # Require a running Chapter header and a printed headword label. Do not
        # decorate title/index/idiom/other book pages or continuation-only pages.
        header = page.get_text(clip=fitz.Rect(0,0,page.rect.width,13*PT))
        if not ("Chapter" in header and "Section" in header):
            continue
        f = footer_line(page)
        if f is None:
            continue
        rect, color = f
        no = headword_no(page,rect)
        if no is None or no not in anchors:
            continue
        bottom = last_ink(page,rect)
        if bottom is None or rect.y0-bottom < MIN_GAP:
            continue
        yield {"page":i+1,"anchorWordId":anchors[no],"number":no,
               "gapMm":round((rect.y0-bottom)/PT,2),"bottom":bottom,
               "footer":list(rect),"color":list(color)}


def decorate(doc, slots, manifest):
    art = {a["anchorWordId"]:a for a in manifest["illustrations"]}
    used = set()
    for slot in slots:
        page = doc[slot["page"]-1]
        f = fitz.Rect(slot["footer"])
        top = slot["bottom"] + 3 * PT
        color = tuple(slot["color"])
        page.insert_text((f.x0,top+8),"M E M O",fontname="hebo",fontsize=8,color=color,overlay=True)
        a = art.get(slot["anchorWordId"])
        art_rect=None
        img=None
        if a and a["file"] not in used and re.fullmatch(r"[a-z0-9-]+\.webp",a["file"]):
            file=ASSETS/a["file"]
            if file.is_file():
                with Image.open(file) as image:
                    buffer=BytesIO()
                    image.convert("RGBA").save(buffer,format="PNG",optimize=True)
                    img=buffer.getvalue()
                    ratio=image.height/image.width
                baseline=a["baseline"]
                if 0<baseline<1 and 0<a["widthMm"]<=19:
                    width=min(a["widthMm"]*PT,(f.y0-top-1.5*PT)/(ratio*baseline),
                              (page.rect.height-f.y0-2*PT)/(ratio*(1-baseline)))
                    if width>=8*PT:
                        y=f.y0-width*ratio*baseline
                        art_rect=fitz.Rect(f.x1-width,y,f.x1,y+width*ratio)
        # Two lines minimum, 7 mm spacing; don't occupy the footer itself.
        ys=[]
        y=top+12*PT
        while y < f.y0-2*PT:
            ys.append(y)
            y+=7*PT
        if len(ys)<2:
            ys=[top+(f.y0-top)*.62,top+(f.y0-top)*.87]
        for y in ys:
            end=art_rect.x0-3*PT if art_rect and y>=art_rect.y0-1*PT else f.x1
            page.draw_line((f.x0,y),(end,y),color=(.73,.77,.80),width=.5,overlay=True)
        if art_rect and img:
            page.draw_rect(fitz.Rect(art_rect.x0,f.y0-.4,f.x1,f.y1+.4),color=None,fill=(1,1,1),overlay=True)
            page.insert_image(art_rect,stream=img,overlay=True)
            used.add(a["file"])
            slot["illustration"]=a["file"]
    return slots


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("input",type=Path)
    parser.add_argument("output",type=Path,nargs="?")
    parser.add_argument("--anchors",type=Path,required=True)
    parser.add_argument("--scan",action="store_true")
    args=parser.parse_args()
    if not args.scan and (not args.output or args.input.resolve()==args.output.resolve() or args.output.exists()):
        parser.error("choose a new output PDF; input is never overwritten")
    anchors=json.loads(args.anchors.read_text())
    if not isinstance(anchors,dict) or not all(re.fullmatch(r"[0-9]{1,4}",k) and isinstance(v,str) and v for k,v in anchors.items()):
        parser.error("anchors must map exact printed numbers to stable IDs")
    with fitz.open(args.input) as doc:
        slots=list(candidates(doc,anchors))
        if not args.scan:
            manifest=json.loads((ASSETS/"manifest.json").read_text())
            decorate(doc,slots,manifest)
            # Avoid duplicate-stream merging: distinct Type3 font subsets can lose glyphs.
            doc.save(args.output,garbage=1,deflate=True)
        print(json.dumps(slots,ensure_ascii=False,indent=2))


if __name__=="__main__":
    main()
