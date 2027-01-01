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

export function prepareCrossoverThreeColumn(wordList) {
  if (!wordList || wordList.classList.contains("print-three-column")) return;
  const doc = wordList.ownerDocument;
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
  }
  for (const group of wordList.querySelectorAll(".section-entries")) {
    group.querySelector(".entry")?.classList.add("cv-print-section-first");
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
