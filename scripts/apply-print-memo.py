#!/usr/bin/env python3
"""Decorate a *finished native Crossover three-column PDF* without reflow.

Usage: python scripts/apply-print-memo.py input.pdf output.pdf --anchors anchors.json
anchors.json maps printed headword numbers to stable vocabulary IDs and is
generated from the same version as the PDF. --scan only reports candidate slots.
The source PDF remains unchanged. Requires PyMuPDF and Pillow.
"""
import argparse
import json
import hashlib
import math
from pathlib import Path
import re

import fitz
from PIL import Image
from io import BytesIO

PT = 72 / 25.4
MIN_GAP = 12 * PT
ACCENT_MAX_WIDTH = 7 * PT
ACCENT_MAX_HEIGHT = 2.8 * PT
ACCENT_MIN_HEIGHT = 1.8 * PT
ACCENT_CLEARANCE = 1.5 * PT
# Allow only floating-point arithmetic noise at the exact physical boundaries.
GAP_EPSILON = 1e-7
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


def page_slots(doc, anchors):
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
        if bottom is None or rect.y0 <= bottom:
            continue
        yield {"page":i+1,"anchorWordId":anchors[no],"number":no,
               "gapMm":round((rect.y0-bottom)/PT,2),"bottom":bottom,
               "footer":list(rect),"color":list(color)}



def candidates(doc, anchors):
    return (s for s in page_slots(doc,anchors)
            if s["footer"][1]-s["bottom"] >= MIN_GAP-GAP_EPSILON)


def accent_candidates(slots):
    return (s for s in slots if s["footer"][1]-s["bottom"] < MIN_GAP-GAP_EPSILON
            and (s["footer"][1]+s["footer"][3])/2-s["bottom"]
            >= ACCENT_MIN_HEIGHT+ACCENT_CLEARANCE)


HEAD_MM = 4.3
MAX_WIDTH_MM = 19


def reviewed_asset(a, clips):
    """Fail closed for assigned artwork with unreviewed or changed geometry."""
    name = a["file"]
    if not re.fullmatch(r"[a-z0-9-]+\.webp", name):
        raise ValueError(f"Invalid MEMO asset: {name}")
    m = clips.get(name)
    if not m or not m.get("review"):
        raise ValueError(f"MEMO asset requires individual floor review: {name}")
    file = ASSETS / name
    data = file.read_bytes()
    if hashlib.sha256(data).hexdigest() != m["sourceSha256"]:
        raise ValueError(f"MEMO asset SHA-256 mismatch: {name}")
    with Image.open(BytesIO(data)) as image:
        w, h = image.size
        if (w, h) != (m["pixelWidth"], m["pixelHeight"]):
            raise ValueError(f"MEMO asset dimensions mismatch: {name}")
        buffer = BytesIO()
        image.convert("RGBA").save(buffer, format="PNG", optimize=True)
    b, diameter = m["baseline"], m["headDiameterPx"]
    lo, hi = m["floorBandPx"]
    if not (0 < b < 1 and 0 < diameter <= w and 0 <= lo < hi <= h
            and lo <= b*h <= hi and abs(b-a["baseline"]) < 1e-7
            and 0 < a["widthMm"] <= MAX_WIDTH_MM):
        raise ValueError(f"MEMO asset geometry mismatch: {name}")
    contacts = m["keepRectsPx"]
    if len(contacts) > 4096 or not all(
            len(r) == 4 and all(math.isfinite(v) for v in r)
            and 0 <= r[0] < r[2] <= w and lo <= r[1] < r[3] <= hi
            for r in contacts):
        raise ValueError(f"Invalid reviewed contact rectangles: {name}")
    return m, buffer.getvalue()


def insert_clipped_image(page, rect, png, m):
    """Clip only the original raster floor lane, retaining reviewed contacts."""
    w, h = m["pixelWidth"], m["pixelHeight"]
    lo, hi = m["floorBandPx"]
    rects = [[0, 0, w, lo], [0, hi, w, h], *m["keepRectsPx"]]
    inv = ~page.transformation_matrix
    def xy(x, y):
        p = fitz.Point(rect.x0 + rect.width*x/w, rect.y0 + rect.height*y/h)*inv
        return f"{p.x:.5f} {p.y:.5f}"
    path = []
    for x0, y0, x1, y1 in rects:
        if x0 == x1 or y0 == y1:
            continue
        path.extend([xy(x0,y0)+" m", xy(x1,y0)+" l", xy(x1,y1)+" l",
                     xy(x0,y1)+" l", "h"])
    before = set(page.get_contents())
    page.insert_image(rect, stream=png, overlay=True)
    added = [x for x in page.get_contents() if x not in before]
    if len(added) != 1:
        raise ValueError("MEMO image must have an independent content stream")
    doc = page.parent
    original = doc.xref_stream(added[0])
    if b" Do" not in original:
        raise ValueError("Unexpected MEMO image stream")
    doc.update_stream(added[0], ("q\n"+"\n".join(path)+"\nW n\n").encode()
                      + original + b"\nQ\n")


def decorate(doc, slots, manifest, clips=None):
    art = {a["anchorWordId"]:a for a in manifest["illustrations"]}
    if len(art)!=len(manifest["illustrations"]) or len({a["file"] for a in art.values()})!=len(art):
        raise ValueError("Duplicate MEMO illustration assignment")
    used = set()
    # Preflight all selected art before modifying a page. Unassigned pages
    # remain label-only; assigned but unreviewed/changed art is an explicit hold.
    prepared = {}
    for slot in slots:
        f = fitz.Rect(slot["footer"])
        a = art.get(slot["anchorWordId"])
        if (f.y0-slot["bottom"] >= MIN_GAP-GAP_EPSILON and a
                and a["file"] not in used):
            if clips is None:
                clip_doc = json.loads((ASSETS/"floor-clips.json").read_text())
                if clip_doc.get("schemaVersion") != 1:
                    raise ValueError("Unknown MEMO clip schema")
                clips = clip_doc["assets"]
            prepared[slot["page"]] = (a, *reviewed_asset(a, clips))
            used.add(a["file"])
    for slot in slots:
        page = doc[slot["page"]-1]
        f = fitz.Rect(slot["footer"])
        top = slot["bottom"] + 3*PT
        page.insert_text((f.x0,top+8),"M E M O",fontname="hebo",fontsize=8,
                         color=tuple(slot["color"]),overlay=True)
        if slot["page"] not in prepared:
            continue
        a,m,png = prepared[slot["page"]]
        ratio = m["pixelHeight"]/m["pixelWidth"]
        baseline = m["baseline"]
        center = (f.y0+f.y1)/2
        requested = min(a["widthMm"], MAX_WIDTH_MM,
                        HEAD_MM*m["pixelWidth"]/m["headDiameterPx"])
        width = min(requested*PT,(center-top-1.5*PT)/(ratio*baseline),
                    (page.rect.height-center-2*PT)/(ratio*(1-baseline)))
        if width < 8*PT:
            slot["illustrationHold"] = "cannot fit reviewed art at minimum width"
            continue
        y = center-width*ratio*baseline
        rect = fitz.Rect(f.x1-width,y,f.x1,y+width*ratio)
        insert_clipped_image(page, rect, png, m)
        slot["illustration"] = a["file"]
        slot["illustrationWidthMm"] = width/PT
        slot["headDiameterMm"] = width/PT*m["headDiameterPx"]/m["pixelWidth"]
        slot["illustrationRect"] = list(rect)
    return slots



def reviewed_accent(a):
    name=a["file"]
    if not re.fullmatch(r"[a-z0-9-]+\.png",name) or not a.get("review"):
        raise ValueError(f"Unreviewed footer accent: {name}")
    raw=(ASSETS/"accents"/name).read_bytes()
    if hashlib.sha256(raw).hexdigest()!=a["sourceSha256"]:
        raise ValueError(f"Footer accent SHA-256 mismatch: {name}")
    with Image.open(BytesIO(raw)) as im:
        if (im.mode!="RGBA" or im.size!=(a["pixelWidth"],a["pixelHeight"])
                or im.getchannel("A").getextrema()[0]!=0):
            raise ValueError(f"Footer accent geometry/transparency mismatch: {name}")
    if not (0 < a["widthMm"] <= 7 and 0 < a["heightMm"] <= 2.8):
        raise ValueError(f"Footer accent size out of range: {name}")
    return raw


def decorate_accents(doc, slots, manifest):
    """Only independently assigned tiny motifs on native pages without MEMO."""
    if manifest.get("schemaVersion")!=1:
        raise ValueError("Unknown footer accent schema")
    art={a["anchorWordId"]:a for a in manifest["illustrations"]}
    if len(art)!=len(manifest["illustrations"]) or len({a["file"] for a in art.values()})!=len(art):
        raise ValueError("Duplicate footer accent assignment")
    used=set()
    prepared=[]
    for slot in accent_candidates(slots):
        a=art.get(slot["anchorWordId"])
        if not a or a["file"] in used:
            continue
        raw=reviewed_accent(a)
        f=fitz.Rect(slot["footer"]); center=(f.y0+f.y1)/2
        ratio=a["pixelHeight"]/a["pixelWidth"]
        width=min(a["widthMm"]*PT,ACCENT_MAX_WIDTH,
                  min(a["heightMm"]*PT,ACCENT_MAX_HEIGHT,
                      center-slot["bottom"]-ACCENT_CLEARANCE)/ratio)
        height=width*ratio
        if height<ACCENT_MIN_HEIGHT:
            slot["accentHold"]="cannot fit reviewed accent with body clearance"
            continue
        rect=fitz.Rect(f.x1-width-PT,center-height,f.x1-PT,center)
        prepared.append((slot,a,raw,rect))
        used.add(a["file"])
    report=[]
    for slot,a,raw,rect in prepared:
        doc[slot["page"]-1].insert_image(rect,stream=raw,overlay=True)
        report.append({**slot,"accent":a["file"],"accentRect":list(rect),
                       "accentWidthMm":rect.width/PT,"accentHeightMm":rect.height/PT})
    return report


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("input",type=Path)
    parser.add_argument("output",type=Path,nargs="?")
    parser.add_argument("--anchors",type=Path,required=True)
    scan=parser.add_mutually_exclusive_group()
    scan.add_argument("--scan",action="store_true")
    scan.add_argument("--scan-accents",action="store_true")
    parser.add_argument("--accent-report",type=Path)
    args=parser.parse_args()
    if not (args.scan or args.scan_accents) and (not args.output or args.input.resolve()==args.output.resolve() or args.output.exists()):
        parser.error("choose a new output PDF; input is never overwritten")
    if args.accent_report and (args.scan or args.scan_accents or args.accent_report.exists()
            or args.accent_report.resolve() in {args.input.resolve(),args.output.resolve()}):
        parser.error("choose a new separate accent report file")
    anchors=json.loads(args.anchors.read_text())
    if not isinstance(anchors,dict) or not all(re.fullmatch(r"[0-9]{1,4}",k) and isinstance(v,str) and v for k,v in anchors.items()):
        parser.error("anchors must map exact printed numbers to stable IDs")
    with fitz.open(args.input) as doc:
        all_slots=list(page_slots(doc,anchors))
        slots=[s for s in all_slots if s["footer"][1]-s["bottom"]>=MIN_GAP-GAP_EPSILON]
        if args.scan_accents:
            print(json.dumps(list(accent_candidates(all_slots)),ensure_ascii=False,indent=2))
            return
        if not args.scan:
            manifest=json.loads((ASSETS/"manifest.json").read_text())
            decorate(doc,slots,manifest)
            accent_file=ASSETS/"accent-manifest.json"
            accents=decorate_accents(doc,all_slots,json.loads(accent_file.read_text())) if accent_file.is_file() else []
            # Avoid duplicate-stream merging: distinct Type3 font subsets can lose glyphs.
            doc.save(args.output,garbage=1,deflate=True)
            if args.accent_report:
                args.accent_report.write_text(json.dumps(accents,ensure_ascii=False,indent=2))
        print(json.dumps(slots,ensure_ascii=False,indent=2))


if __name__=="__main__":
    main()


