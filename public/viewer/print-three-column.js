// Crossover booklet layout, adapted from the approved 2026-09-28 print design.
// Only the dedicated print view is transformed. The shared renderer remains
// the source of all text, explicit markup, badge SVGs and illustration assets.
// A published R2 home snapshot may predate this print-only UI control.
// Add it idempotently without invalidating or rebuilding vocabulary snapshots.
export function ensurePrintLayoutControl(doc) {
  const existing = doc.getElementById("printLayout");
  if (existing) return existing;
  const pagination = doc.getElementById("printPagination");
  if (!pagination) return null;
  const anchor = doc.querySelector('label[for="printPagination"]') || pagination;
  const label = doc.createElement("label");
  label.htmlFor = "printLayout";
  label.textContent = "単語のレイアウト";
  const select = doc.createElement("select");
  select.id = "printLayout";
  for (const [value, text] of [["three", "3カラム（Crossover標準）"], ["vertical", "従来の縦配置"]]) {
    const option = doc.createElement("option");
    option.value = value;
    option.textContent = text;
    select.append(option);
  }
  anchor.before(label, select);
  return select;
}

// The published Crossover-v3 chapter keys are stable IDs, not display order.
const COMPACT_WORD_CHAPTER_KEYS = new Set(["18", "17"]);

export function prepareCrossoverThreeColumn(wordList) {
  if (!wordList || wordList.classList.contains("print-three-column")) return;
  const doc = wordList.ownerDocument;
  const compactChapters = doc.body.dataset.printPagination === "standard";
  wordList.classList.add("print-three-column");
  const make = (name) => {
    const node = doc.createElement("div");
    node.className = name;
    return node;
  };
  for (const entry of wordList.querySelectorAll(".entry[data-word-id]")) {
    const number = entry.querySelector(":scope > .entry-no");
    const body = entry.querySelector(":scope > .entry-body");
    const head = body?.querySelector(":scope > .entry-head");
    const content = body?.querySelector(":scope > .entry-content");
    const card = content?.querySelector(":scope > .entry-card");
    if (!number || !head || !card) throw new Error("印刷に必要な単語の表示構造が見つかりません。");
    const left = make("cv-print-main");
    const middle = make("cv-print-phrases");
    const right = make("cv-print-detail");
    const badges = make("cv-print-badges");
    badges.append(...head.querySelectorAll(":scope > .learning-badge, :scope > .caution-badge"));
    if (badges.childElementCount) head.append(badges);
    // Keep the actual number and first headword line on the same CSS baseline.
    // Move the original text into an inline box (no regenerated data).
    const heading = make("cv-print-heading");
    const numberText = doc.createElement("span");
    numberText.className = "cv-print-number-text";
    numberText.append(...number.childNodes);
    number.append(numberText);
    heading.append(number, head);
    left.append(heading);
    // Keep optional family/extra nodes, even when a word is missing senses,
    // phrases, supplemental fields or an illustration. No HTML regeneration.
    for (const node of [...body.children]) {
      if (node !== content) left.append(node);
    }
    for (const node of [...card.childNodes]) {
      if (node.nodeType === 1 && node.matches(".entry-illustration, .entry-notes")) right.append(node);
      else if (node.nodeType === 1 && node.matches(".example-list")) middle.append(node);
      else left.append(node);
    }
    for (const node of [...content.children]) if (node !== card) left.append(node);
    entry.dataset.printParity = Number.parseInt(entry.dataset.no, 10) % 2 ? "odd" : "even";
    number.dataset.digits = String(number.textContent.trim().length);
    entry.replaceChildren(left, middle, right);
    const chapter = entry.closest(".section-group[data-chapter-key]")?.dataset.chapterKey;
    if (compactChapters && COMPACT_WORD_CHAPTER_KEYS.has(chapter)) {
      entry.classList.add("cv-print-compact-entry");
      // Preserve every original semantic/rendered node. The sole paper-only
      // omission is the phrase/example list; it remains in this print DOM.
      middle.setAttribute("aria-hidden", "true");
      right.setAttribute("aria-hidden", "true");
      const compact = make("cv-print-compact-content");
      const figure = right.querySelector(":scope > .entry-illustration");
      if (figure) compact.append(figure);
      compact.append(...[...left.childNodes].filter(node => node !== heading));
      compact.append(...right.childNodes);
      left.append(compact);
    }
  }
  for (const group of wordList.querySelectorAll(".section-entries")) {
    group.querySelector(".entry")?.classList.add("cv-print-section-first");
  }
  if (compactChapters) prepareCrossoverCompactChapters(wordList);
}

// Compact chapters flow continuously, left column then right, across their
// Section boundaries. Keep actual headings with their first word, rather than
// wrapping an entire Section (which would leave unnecessary blank columns).
function prepareCrossoverCompactChapters(wordList) {
  const doc = wordList.ownerDocument;
  const groups = [...wordList.querySelectorAll(":scope > .section-group[data-chapter-key]")];
  for (let i = 0; i < groups.length;) {
    const key = groups[i].dataset.chapterKey;
    let j = i + 1;
    while (j < groups.length && groups[j].dataset.chapterKey === key) j++;
    const chapterGroups = groups.slice(i, j);
    i = j;
    if (!COMPACT_WORD_CHAPTER_KEYS.has(key)) continue;
    const first = chapterGroups[0];
    const wrapper = doc.createElement("div");
    wrapper.className = "cv-print-compact-chapter";
    wrapper.dataset.chapterKey = key;
    const columns = doc.createElement("div");
    columns.className = "cv-print-compact-columns";
    first.before(wrapper);
    // The chapter band is a full-width sibling of the flow. Its tone is copied
    // from the actual chapter group, not inferred from a display ordinal.
    const band = first.querySelector(":scope > .chapter-divider");
    if (band) {
      const style = doc.defaultView.getComputedStyle(first);
      for (const prop of ["--chapter-color", "--chapter-color-deep"]) {
        wrapper.style.setProperty(prop, style.getPropertyValue(prop));
      }
      wrapper.append(band);
      first.classList.remove("has-chapter-divider");
    }
    wrapper.append(columns);
    for (const group of chapterGroups) {
      group.classList.add("cv-print-compact-section");
      columns.append(group);
      const entries = group.querySelector(":scope > .section-entries");
      const entry = entries?.querySelector(":scope > .entry[data-word-id]");
      const headings = [...group.children].filter(node => node.matches(".group-divider, .section-divider, .print-heading-stack"));
      if (!entry || !headings.length) continue;
      const keep = doc.createElement("div");
      keep.className = "cv-print-compact-heading-keep";
      const label = entry.previousElementSibling?.matches(".label-divider") ? entry.previousElementSibling : null;
      (label || entry).before(keep);
      keep.append(...headings);
      if (label) keep.append(label);
      keep.append(entry);
    }
  }
}

// Measure the dedicated print DOM at its paper width, not the screen width.
// The browser's beforeprint event fires before print media applies; temporarily
// activate the existing same-origin print rules synchronously in their original
// cascade order, then restore every rule and inline style before returning.
function withCrossoverPrintGeometry(wordList, pageSize, measure) {
  const doc = wordList.ownerDocument;
  const view = doc.defaultView;
  if (!view) return;
  const size = ["a4", "b5", "a5"].includes(pageSize) ? pageSize : "a4";
  const width = {a4: 210, b5: 182, a5: 148}[size] - 24;
  const height = ({a4: 297, b5: 257, a5: 210}[size] - 26) * 96 / 25.4;
  const changed = [];
  const oldStyle = wordList.getAttribute("style");
  const activate = rules => {
    for (const rule of rules) {
      if (rule.media) {
        const media = rule.media.mediaText;
        if (media === "print") {
          rule.media.mediaText = "all";
          changed.push([rule, media]);
        } else if (/^screen(?:\s|$)/i.test(media)) {
          rule.media.mediaText = "not all";
          changed.push([rule, media]);
        }
      }
      if (rule.cssRules) activate(rule.cssRules);
    }
  };
  try {
    if (!view.matchMedia("print").matches) {
      for (const sheet of doc.styleSheets) {
        // Cross-origin font stylesheets may be inaccessible; the app's print
        // stylesheet is same-origin. Skip inaccessible sheets, not print rules.
        try { activate(sheet.cssRules); } catch (error) {
          if (error.name !== "SecurityError") throw error;
        }
      }
    }
    wordList.setAttribute("style", `${oldStyle || ""};width:${width}mm !important;max-width:none !important`);
    const first = wordList.querySelector(".entry[data-word-id]");
    if (!first || view.getComputedStyle(first).display !== "grid") return;
    measure(height);
  } finally {
    if (oldStyle === null) wordList.removeAttribute("style");
    else wordList.setAttribute("style", oldStyle);
    for (const [rule, media] of changed.reverse()) rule.media.mediaText = media;
  }
}

// Repeated preparation (for instance after a paper-size change) restores the
// original sibling geometry before measuring phrase placement and page fit.
// The wrapper contains only the existing two nodes; no rendered word is rebuilt.
function unwrapCrossoverPrintLabelKeeps(wordList) {
  for (const group of wordList.querySelectorAll(".section-entries > .cv-print-label-entry-keep")) {
    group.replaceWith(...group.childNodes);
  }
}

// Chromium can ignore break-after + break-before on adjacent grid rows. A
// single block keeps each label and its first entry together. Measure the
// actual pair after phrase distribution at the selected paper width. Oversize
// entries/pairs remain unwrapped so the existing fragmentation fallback wins.
function keepCrossoverPrintLabels(wordList, bodyHeight) {
  const view = wordList.ownerDocument.defaultView;
  const margin = (element, side) => Math.max(0, Number.parseFloat(view.getComputedStyle(element)[side]) || 0);
  const pairs = [];
  for (const label of wordList.querySelectorAll(".section-entries > .label-divider")) {
    const entry = label.nextElementSibling;
    if (!label.textContent.trim() || !entry?.matches(".entry[data-word-id]") || entry.classList.contains("cv-print-entry-oversize")) continue;
    const labelRect = label.getBoundingClientRect();
    const entryRect = entry.getBoundingClientRect();
    const height = entryRect.bottom - labelRect.top + margin(label, "marginTop") + margin(entry, "marginBottom");
    if (labelRect.height <= 0 || entryRect.height <= 0 || height > bodyHeight - 1) continue;
    pairs.push({label, entry});
  }
  // Batch the geometry reads above; wrapping one pair must not reflow the
  // remaining measurements or turn large chapters into per-row layout work.
  for (const {label, entry} of pairs) {
    const group = wordList.ownerDocument.createElement("div");
    group.className = "cv-print-label-entry-keep";
    label.before(group);
    group.append(label, entry);
  }
}

// Keep the initial phrase order. Only move a suffix where actual print
// wrapping yields a shorter row; ties keep more items in the middle.
export function distributeCrossoverPrintPhrases(wordList, pageSize) {
  if (!wordList?.classList.contains("print-three-column")) return;
  const doc = wordList.ownerDocument;
  unwrapCrossoverPrintLabelKeeps(wordList);
  const entries = [...wordList.querySelectorAll(".entry[data-word-id]")];
  const reset = ({middle, right}) => {
    const continuation = right?.querySelector(":scope > .cv-print-phrase-continuation");
    if (!continuation) return;
    middle.append(...continuation.childNodes);
    continuation.remove();
    const content = right.querySelector(":scope > .cv-print-detail-content");
    if (content) {
      right.append(...content.childNodes);
      content.remove();
    }
  };
  const candidates = [];
  for (const entry of entries) {
    // Compact words intentionally retain their hidden phrase DOM unchanged.
    if (entry.classList.contains("cv-print-compact-entry")) continue;
    const middle = entry.querySelector(":scope > .cv-print-phrases > .example-list");
    const right = entry.querySelector(":scope > .cv-print-detail");
    if (!middle || !right) continue;
    const target = {entry, middle, right};
    reset(target);
    const lines = [...middle.querySelectorAll(":scope > .example-line")];
    // The shared renderer marks formal type=phrase rows with .bullet.hollow.
    // Keep mixed phrase/example/blank lists intact rather than reorder or move
    // a non-phrase. Two formal rows are the minimum for retaining the first;
    // the actual paper row height, not the count, decides whether to move.
    if (lines.length >= 2 && lines.every(line => line.querySelector(":scope > .bullet.hollow"))) {
      candidates.push({...target, lines, max: Math.floor(lines.length / 2), best: 0});
    }
  }
  const distribute = (target, count) => {
    if (!count) return;
    const continuation = doc.createElement("div");
    continuation.className = "cv-print-phrase-continuation";
    continuation.append(...target.lines.slice(-count));
    const content = doc.createElement("div");
    content.className = "cv-print-detail-content";
    content.append(...target.right.childNodes);
    target.right.append(continuation, content);
  };
  withCrossoverPrintGeometry(wordList, pageSize, bodyHeight => {
    const height = target => target.entry.getBoundingClientRect().height;
    const fits = target => [...target.entry.children].every(column => column.scrollWidth <= column.clientWidth + 2);
    for (const target of candidates) target.minHeight = height(target);
    const max = candidates.reduce((n, target) => Math.max(n, target.max), 0);
    // Batch across the entire chapter/book to avoid a layout per entry.
    for (let count = 1; count <= max; count++) {
      const active = candidates.filter(target => target.max >= count);
      for (const target of active) distribute(target, count);
      for (const target of active) {
        const h = height(target);
        if (h < target.minHeight - 1 && fits(target)) {
          target.minHeight = h;
          target.best = count;
        }
      }
      for (const target of active) reset(target);
    }
    for (const target of candidates) distribute(target, target.best);
    // CSS keep is best effort; rows too tall for an empty page can fragment
    // without shrinking or deleting any content.
    for (const entry of entries) {
      entry.classList.toggle("cv-print-entry-oversize", entry.getBoundingClientRect().height > bodyHeight - 1);
    }
    keepCrossoverPrintLabels(wordList, bodyHeight);
  });
}

// The number and spelling share their first baseline through the print grid.
// Their font sizes and the actual ink heights differ, so shift the entire number
// box by the difference between the ink centers. Measure with the selected print
// geometry (also when the dedicated view is still using screen media).
export function alignCrossoverHeadwordNumbers(wordList, pageSize, fontSizePt) {
  if (!wordList?.classList.contains("print-three-column")) return;
  const doc = wordList.ownerDocument;
  const view = doc.defaultView;
  const canvas = doc.createElement("canvas");
  const context = canvas.getContext("2d");
  if (!context || !view) return;
  const size = ["a4", "b5", "a5"].includes(pageSize) ? pageSize : "a4";
  const raw = Number(fontSizePt);
  const remPx = (Number.isFinite(raw) && raw >= 8 && raw <= 14 ? raw : 10) * 4 / 3;
  const mm = 96 / 25.4;
  const pageWidth = {a4: 210, b5: 182, a5: 148}[size];
  // Same as the 30% left column, 12mm page margins and cell/rail padding.
  // Subtract the 1px column rule; use the first printable spelling line on
  // narrow paper, not a screen viewport or the entire multiline word.
  const available = ((pageWidth - 24) * .30 - (size === "a5" ? 12 : 15)) * mm - 1;
  const compactAvailable = ((pageWidth - 24 - 5) / 2 - 10) * mm;
  const measure = (element, scale, value, maxWidth = Infinity) => {
    const style = view.getComputedStyle(element);
    context.font = `${style.fontWeight} ${scale * remPx}px ${style.fontFamily}`;
    if ("letterSpacing" in context) context.letterSpacing = "0px";
    let text = value;
    if (context.measureText(text).width > maxWidth) {
      let line = "", breakAt = -1;
      for (const ch of text) {
        if (context.measureText(line + ch).width > maxWidth && line) break;
        line += ch;
        if (/\s|[-‐‑]/u.test(ch)) breakAt = line.length;
      }
      text = (breakAt > 0 && line.length < value.length ? line.slice(0, breakAt) : line).trimEnd();
    }
    const metrics = context.measureText(text);
    return (metrics.actualBoundingBoxDescent - metrics.actualBoundingBoxAscent) / 2;
  };
  // Read measurements first, then update DOM in a batch; full-book printing
  // can contain 3,000 entries. Use the unchanged A design's headword size.
  const offsets = [...wordList.querySelectorAll(".cv-print-heading")].map(heading => {
    const number = heading.querySelector(".entry-no");
    const label = number?.querySelector(".cv-print-number-text");
    const head = heading.querySelector(".headword");
    if (!label || !head) return null;
    const digits = Number(number.dataset.digits || label.textContent.trim().length);
    const headScale = 1.5;
    const numberScale = size === "a5" ? (digits >= 5 ? .55 : digits === 4 ? .7 : .82)
      : (digits >= 5 ? .72 : digits === 4 ? .92 : 1);
    const center = measure(head, headScale, head.textContent, heading.closest(".cv-print-compact-entry") ? compactAvailable : available)
      - measure(label, numberScale, label.textContent);
    // Stay inside the row's 2mm top padding even at the largest print size.
    return {number, offset: Number.isFinite(center) ? Math.max(-1.6 * mm, Math.min(1.6 * mm, center)) : 0};
  });
  for (const item of offsets) {
    if (item) item.number.style.setProperty("--cv-print-number-center-y", `${item.offset}px`);
  }
}

// CSS strings are constructed from plain data, never executable HTML.
const cssString = (value) => JSON.stringify(String(value ?? "").replace(/[\r\n\f]/g, " "));
export function installCrossoverChapterMarginRule(doc, pageSize, dimensions, chapter, sections, color) {
  const name = ["a4", "b5", "a5"].includes(pageSize) ? pageSize : "a4";
  const size = dimensions[name];
  const safeColor = /^#[0-9a-f]{6}$/i.test(color || "") ? color : "#123b63";
  const left = [chapter?.name, chapter?.subtitle].filter(Boolean).join(" ");
  const first = sections[0]?.name || "";
  const last = sections.at(-1)?.name || "";
  const right = first && last && first !== last ? first + "–" + last.replace(/^Section\s+/i, "") : first;
  const pageStyle = doc.createElement("style");
  pageStyle.id = "crossoverChapterMarginStyle";
  pageStyle.textContent = `@page print-${name} {
    size: ${size}; margin: 12mm 12mm 14mm;
    @top-left { content: ${cssString(left)}; width: 80%; color: ${safeColor};
      font-family: "Kosugi Parentheses", "Roboto Condensed", "M PLUS 2", sans-serif; font-size: 7.5pt;
      font-weight: 700; vertical-align: bottom; text-align: left;
      padding-bottom: 1.5mm; margin-bottom: 2mm; border-bottom: 0.7mm solid ${safeColor}; }
    @top-right { content: ${cssString(right)}; width: 20%; color: ${safeColor};
      font-family: "Kosugi Parentheses", "Roboto Condensed", "M PLUS 2", sans-serif; font-size: 7.5pt;
      font-weight: 700; vertical-align: bottom; text-align: right;
      padding-bottom: 1.5mm; margin-bottom: 2mm; border-bottom: 0.7mm solid ${safeColor}; }
    @bottom-center { content: ""; width: 100%; margin-top: 4mm;
      border-top: 0.7mm solid ${safeColor}; }
  }`;
  doc.getElementById(pageStyle.id)?.remove();
  doc.head.append(pageStyle);
}
