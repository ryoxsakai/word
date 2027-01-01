import { getAlphabeticalIndexKey } from "../shared/word-index.js";

// Keep the ordinary viewer's original consecutive letter groups. Crossover
// book print collects non-A–Z entries at the end, preserving their source order.
export function groupIndexEntriesByLetter(entries, { collectOther = false } = {}) {
  const groups = [];
  const other = [];
  let current = null;
  for (const entry of entries) {
    const letter = (getAlphabeticalIndexKey(entry.spelling)[0] || "").toUpperCase();
    if (collectOther && !/^[A-Z]$/.test(letter)) {
      other.push(entry);
      continue;
    }
    if (!current || current.letter !== letter) {
      current = { letter, items: [] };
      groups.push(current);
    }
    current.items.push(entry);
  }
  if (other.length) groups.push({ letter: "その他", items: other });
  return groups;
}

export function renderIndexGroupsHtml(groups, renderEntry, escapeHtml, { balancedPrint = false } = {}) {
  return groups.map((group, index) => {
    const heading = `<h2 class="index-letter">${escapeHtml(group.letter)}</h2>`;
    // The heading belongs to column one, not a full-width band. Keep its
    // first actual entry in one small block so short groups do not orphan it.
    const contents = balancedPrint
      ? `<div class="index-columns"><div class="index-opening">${heading}${renderEntry(group.items[0])}</div>${group.items.slice(1).map(renderEntry).join("")}</div>`
      : `${heading}\n      <div class="index-columns">${group.items.map(renderEntry).join("")}</div>`;
    return `
    <div class="index-group" id="index-group-${index}" data-index-key="${index}">
      ${contents}
    </div>`;
  }).join("");
}
