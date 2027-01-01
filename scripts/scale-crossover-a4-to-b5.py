#!/usr/bin/env python3
"""Convert completed A4 portrait Crossover pages into the canonical JIS B5 PDF.

One uniform vector scale, no reflow or rasterization. The input stays intact.
Requires PyMuPDF. Print the resulting 182 x 257 mm PDF at actual size (100%).
"""
import argparse
from pathlib import Path

import fitz

PT = 72 / 25.4
A4 = (210 * PT, 297 * PT)
B5 = (182 * PT, 257 * PT)


def scale_a4_to_b5(source, target):
    source, target = Path(source).resolve(), Path(target).resolve()
    if source == target or target.exists():
        raise ValueError("Choose a new output path; the A4 original must remain intact.")
    with fitz.open(source) as original:
        if not original.is_pdf or not len(original):
            raise ValueError("The source must be a nonempty A4 portrait PDF.")
        for page in original:
            if page.rotation or any(abs(x-y) > 1 for x, y in zip((page.rect.width, page.rect.height), A4)):
                raise ValueError(f"Page {page.number + 1} is not unrotated A4 portrait. Do not scale B5 twice.")
        with fitz.open() as result:
            for page in original:
                dest = result.new_page(width=B5[0], height=B5[1])
                # keep_proportion centers the submillimetre residual and retains
                # selectable text, vector badges, images and the A4 pagination.
                if page.get_contents():
                    dest.show_pdf_page(dest.rect, original, page.number, keep_proportion=True)
            # Preserve ordinary web and internal PDF links (not printer artifacts).
            for page in original:
                scale = min(B5[0] / page.rect.width, B5[1] / page.rect.height)
                dx = (B5[0] - page.rect.width * scale) / 2
                dy = (B5[1] - page.rect.height * scale) / 2
                def point(p):
                    return fitz.Point(p.x * scale + dx, p.y * scale + dy)
                for link in page.get_links():
                    rect = link.get("from")
                    if not rect:
                        continue
                    r = fitz.Rect(point(rect.tl), point(rect.br))
                    if link.get("kind") == fitz.LINK_URI and link.get("uri"):
                        result[page.number].insert_link({"kind": fitz.LINK_URI, "from": r, "uri": link["uri"]})
                    elif link.get("kind") == fitz.LINK_GOTO and 0 <= link.get("page", -1) < len(original):
                        dest_no = link["page"]
                        dest_pg = original[dest_no]
                        ds = min(B5[0] / dest_pg.rect.width, B5[1] / dest_pg.rect.height)
                        target_pt = link.get("to")
                        if isinstance(target_pt, fitz.Point):
                            target_pt = fitz.Point(target_pt.x * ds + (B5[0] - dest_pg.rect.width * ds) / 2,
                                                  target_pt.y * ds + (B5[1] - dest_pg.rect.height * ds) / 2)
                        else:
                            target_pt = fitz.Point(0, 0)
                        result[page.number].insert_link({"kind": fitz.LINK_GOTO, "from": r, "page": dest_no, "to": target_pt})
            metadata = {k: v for k, v in original.metadata.items() if k in {
                "title", "author", "subject", "keywords", "creator", "producer",
                "creationDate", "modDate", "trapped"} and v is not None}
            result.set_metadata(metadata)
            # Avoid duplicate-stream merging: distinct Type3 font subsets can lose glyphs.
            result.save(target, garbage=1, deflate=True)
        return len(original)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source")
    parser.add_argument("target")
    args = parser.parse_args()
    pages = scale_a4_to_b5(args.source, args.target)
    print(f"{pages} pages, exact JIS B5 portrait (182 × 257 mm); print at 100%.")
