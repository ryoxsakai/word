// Print only: approved C. Keep one continuous two-column flow, start each
// subsequent chapter at the next column, and keep chapter/group/section/label
// headings with their first entry. The shared learning nodes remain intact.
export function prepareCompactIdiomPrint(panel, size, dimensions) {
  const document = panel?.ownerDocument;
  if (!panel || panel.classList.contains("print-idioms-compact")) return;
  const sections = [...panel.querySelectorAll(":scope > .section-group")];
  if (!sections.length) return;
  panel.classList.add("print-idioms-compact");
  const rules = document.createElement("style");
  rules.id = "compactIdiomPageStyle";
  const outer = document.createElement("div");
  outer.className = "cv-idiom-print-chapter cv-idiom-continuous";
  // A single named page avoids forcing physical page breaks at chapter changes
  // and isolates these margin rules from word pages in the native whole book.
  outer.style.setProperty("page", "cv-idiom-continuous");
  const columns = document.createElement("div");
  columns.className = "cv-idiom-print-columns";
  sections[0].before(outer);
  outer.append(columns);
  let chapterCount = 0;
  for (const section of sections) {
    const heading = section.querySelector(":scope > .chapter-divider");
    if (heading) {
      heading.classList.add("cv-idiom-inline-chapter");
      chapterCount++;
    }
    const entries = section.querySelector(":scope > .idiom-entries");
    if (entries) {
      let pending = [...section.children].filter(node => node !== entries);
      for (const node of [...entries.children]) {
        if (!node.matches(".idiom-entry")) { pending.push(node); continue; }
        if (!pending.length) continue;
        const keep = document.createElement("div");
        keep.className = "cv-idiom-heading-keep";
        if (pending.includes(heading) && chapterCount > 1) keep.classList.add("cv-idiom-force-column");
        node.before(keep);
        keep.append(...pending, node);
        pending = [];
      }
      for (const entry of entries.querySelectorAll(".idiom-entry")) {
        entry.dataset.printParity = Number.parseInt(entry.dataset.idiomNo, 10) % 2 ? "odd" : "even";
        // Preserve the existing sense nodes, number badges, order and markup.
        // CSS only places consecutive complete senses alongside one another
        // when their natural widths fit; a long sense can occupy a whole row.
        const card = entry.querySelector(".entry-card");
        const senses = card ? [...card.querySelectorAll(":scope > .idiom-sense")] : [];
        if (senses.length > 1) {
          const flow = document.createElement("div");
          flow.className = "cv-idiom-sense-flow";
          senses[0].before(flow);
          flow.append(...senses);
        }
      }
    }
    columns.append(section);
  }
  const color = "#123b63";
  rules.textContent = `@page cv-idiom-continuous {
    size: ${dimensions[size]}; margin: 12mm 12mm 14mm;
    @top-left { content: "Crossover"; width:80%; color:${color}; font:700 7.5pt "Roboto Condensed","M PLUS 2",sans-serif; vertical-align:bottom; padding-bottom:1.5mm; margin-bottom:2mm; border-bottom:.7mm solid ${color}; }
    @top-right { content:"熟語編"; width:20%; color:${color}; font:700 7.5pt "M PLUS 2",sans-serif; vertical-align:bottom; text-align:right; padding-bottom:1.5mm; margin-bottom:2mm; border-bottom:.7mm solid ${color}; }
    @bottom-center { content:counter(page); width:100%; color:${color}; font:8pt "Roboto Condensed","M PLUS 2",sans-serif; margin-top:4mm; border-top:.7mm solid ${color}; }
  }`;
  document.head.append(rules);
}
