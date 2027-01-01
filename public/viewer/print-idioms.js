// Print only: move existing chapter headings to a full-width band and keep
// Section/Group/Label nodes and every entry in document order. Native print
// fragments the two columns without re-creating any learning content.
export function prepareCompactIdiomPrint(panel, size, dimensions) {
  const document = panel?.ownerDocument;
  if (!panel || panel.classList.contains("print-idioms-compact")) return;
  panel.classList.add("print-idioms-compact");
  const rules = document.createElement("style");
  rules.id = "compactIdiomPageStyle";
  const cssString = value => JSON.stringify(String(value || "").replace(/[\r\n\f]/g, " "));
  let chapter, columns, pageRules = [];
  for (const section of [...panel.querySelectorAll(":scope > .section-group")]) {
    const heading = section.querySelector(":scope > .chapter-divider");
    if (heading || !columns) {
      chapter = document.createElement("div");
      chapter.className = "cv-idiom-print-chapter";
      const tone = [...section.classList].find(name => name.startsWith("chapter-tone-"));
      if (tone) chapter.classList.add(tone);
      const style = document.defaultView.getComputedStyle(section);
      const deep = style.getPropertyValue("--chapter-color-deep").trim();
      const color = /^#[0-9a-f]{6}$/i.test(deep) ? deep : "#123b63";
      chapter.style.setProperty("--chapter-color-deep", color);
      chapter.style.setProperty("--chapter-color", style.getPropertyValue("--chapter-color").trim() || color);
      chapter.style.setProperty("--hierarchy-copy-column", "17mm");
      const name = "cv-idiom-" + (pageRules.length + 1);
      chapter.style.setProperty("page", name);
      const title = heading ? heading.innerText.replace(/\s+/g," ").trim() : "Crossover 熟語編";
      pageRules.push(`@page ${name} {
        size: ${dimensions[size]}; margin: 12mm 12mm 14mm;
        @top-left { content: ${cssString(title)}; width: 80%; color: ${color}; font-family: "Kosugi Parentheses", "Roboto Condensed", "M PLUS 2", sans-serif; font-size: 7.5pt; font-weight: 700; vertical-align: bottom; padding-bottom: 1.5mm; margin-bottom: 2mm; border-bottom: 0.7mm solid ${color}; }
        @top-right { content: "熟語編"; width:20%; color: ${color}; font-family:"M PLUS 2",sans-serif; font-size:7.5pt; font-weight:700; vertical-align:bottom; text-align:right; padding-bottom:1.5mm; margin-bottom:2mm; border-bottom:0.7mm solid ${color}; }
        @bottom-center { content: counter(page); width:100%; color:${color}; font-family:"Roboto Condensed","M PLUS 2",sans-serif; font-size:8pt; margin-top:4mm; border-top:0.7mm solid ${color}; }
      }`);
      columns = document.createElement("div");
      columns.className = "cv-idiom-print-columns";
      section.before(chapter);
      if (heading) chapter.append(heading);
      chapter.append(columns);
    }
    // Keep a Section/Group/Label heading with its first entry. A small wrapper
    // is a stronger native-column break guarantee than break-after alone.
    const entries = section.querySelector(":scope > .idiom-entries");
    if (entries) {
      let pending = [...section.children].filter(node => node !== entries);
      for (const node of [...entries.children]) {
        if (!node.matches(".idiom-entry")) { pending.push(node); continue; }
        if (!pending.length) continue;
        const keep = document.createElement("div");
        keep.className = "cv-idiom-heading-keep";
        node.before(keep);
        keep.append(...pending, node);
        pending = [];
      }
      for (const entry of entries.querySelectorAll(".idiom-entry")) {
        entry.dataset.printParity = Number.parseInt(entry.dataset.idiomNo, 10) % 2 ? "odd" : "even";
      }
    }
    columns.append(section);
  }
  rules.textContent = pageRules.join("\n");
  document.head.append(rules);
}

