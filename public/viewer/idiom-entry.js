import { idiomSelectionRelations, idiomRelationKey } from "../shared/idiom-selection-relations.js";
import { compactCrossoverPrintIdiomHeading } from "./idiom-print-headings.js";
import { compactCrossoverPrintIdiomMemo } from "./idiom-print-memos.js";
import { idiomAlternateForms } from '../shared/idiom-forms.js';
import { renderIdiomPrepositions } from '../shared/idiom-prepositions.js';
import { escapeHtml, renderMeaningMarkup, renderWordListMarkup, parseWordListItems, createMemoRenderer } from "../shared/markup.js";
import { renderWordIllustration } from "../shared/illustrations.js";

// Wrap balanced parentheses after preposition markup so the context outside them is retained.
function renderIdiomHeading(phrase, compactSlotNumbers = false) {
  let html = renderIdiomPrepositions(phrase);
  const stack = [], ranges = [];
  for (const match of html.matchAll(/[()（）]/g)) {
    const char = match[0];
    if (char === '(' || char === '（') stack.push({char, start: match.index});
    else {
      const open = stack.at(-1);
      if (!open || (open.char === '(' ? ')' : '）') !== char) continue;
      stack.pop();
      if (!stack.length) ranges.push([open.start, match.index + 1]);
    }
  }
  for (const [start, end] of ranges.reverse()) {
    html = html.slice(0, start) + '<span class="idiom-parenthetical">' +
      html.slice(start, end) + '</span>' + html.slice(end);
  }
  if (compactSlotNumbers) {
    // Only V1/V2 immediately following a grammar-marker node.
    html = html.replace(/(<span class="idiom-(?:verb|subject)">V<\/span>)([12])(?![A-Za-z0-9])/g,
      '<span class="cv-idiom-indexed-slot">$1<span class="cv-idiom-slot-index">$2</span></span>');
  }
  return html;
}

const RELATION_STYLE = Object.freeze({
  synonym:["類","選定類義語"], antonym:["反","選定反義語"], alternate:["別形","選定別形"]
});
function renderSelectionRelations(relations, resolve) {
  return Object.entries(RELATION_STYLE).map(([kind,[label,full]])=>{
    const items=relations.filter(r=>r.kind===kind);
    if (!items.length) return "";
    const list=items.map(r=>{
      const name=escapeHtml(r.relatedPhrase);
      const hit=kind==="antonym" ? resolve?.("idiom:"+r.relatedId) : null;
      const body=hit?.found && !hit.archived && hit.id===r.relatedId && hit.no!=null
        ? `<a href="#idiom-${escapeHtml(encodeURIComponent(hit.id))}" class="ref idiom-selection-ref" data-idiom-id="${escapeHtml(hit.id)}">${name}<span class="ref-no"> (熟 ${escapeHtml(hit.no)})</span></a>`
        : name;
      const note=typeof r.note==="string" && r.note.trim() ? `<span class="idiom-selection-note"> (${escapeHtml(r.note.trim())})</span>` : "";
      return `<span class="idiom-selection-item" data-related-id="${escapeHtml(r.relatedId)}">${body}${note}</span>`;
    }).join('<span class="idiom-selection-separator">；</span>');
    return `<div class="notes-block notes-selection-relation notes-selection-${kind}" data-relation-kind="${kind}"><span class="notes-label selection-relation-badge" aria-label="${full}" title="${full}">${label}</span><span class="notes-content">${list}</span></div>`;
  }).join("");
}
function rawDetailForDisplay(item, field, relations) {
  const kind=field==="synonyms"?"synonym":field==="antonyms"?"antonym":null;
  const duplicates=relations.filter(r=>r.kind===kind).flatMap(r=>[idiomRelationKey(r.relatedId),idiomRelationKey(r.relatedPhrase)]);
  if (!duplicates.length || !item[field]) return item[field];
  const list=parseWordListItems(item[field]);
  const kept=list.filter(part=>part.gloss || !duplicates.includes(idiomRelationKey(part.target.replace(/^idiom:/i,""))));
  if (kept.length===list.length) return item[field];
  return kept.map(part=>part.markup+(part.gloss?" ("+part.gloss+")":"")).join("; ");
}

// Share the word card's structure, typography and registered illustration placement.
// No placeholder is shown until an illustration is supplied.
// edit（編集ページのみ）: 各欄にdata-edit属性を付け、選択中は空欄の入力位置も表示する。
export function renderIdiomEntry(item, origin, {resolve, renderNotes, edit = null, compactPrintHeading = false, compactPrintMemo = false} = {}) {
  const selected = !!edit?.selected;
  const showFields = edit?.showFields || new Set();
  const ed = path => edit ? ` data-edit="${escapeHtml(path)}"` : "";
  const relations = edit ? [] : idiomSelectionRelations(item);
  const details = [
    ["synonyms", "synonym", "同義語"], ["antonyms", "antonym", "対義語"], ["notes", "memo", "メモ"],
  ].map(([field,type,label])=>[field,type,label,edit?item[field]:field==="notes"&&compactPrintMemo?compactCrossoverPrintIdiomMemo(item):rawDetailForDisplay(item,field,relations)]).filter(([field,,,value]) => value || (edit && showFields.has(field))).map(([field,type,label,value]) => {
    const html = !value ? "" : field === "notes"
      ? (renderNotes || createMemoRenderer({resolve}))(value).replace(/\n/g,"<br>")
      : renderWordListMarkup(value, {resolve});
    const content = value ? `<span class="notes-content"${ed(field)}>${html}</span>` : `<span class="notes-content edit-empty" data-edit="${field}">${label}を入力</span>`;
    return `<div class="notes-block notes-${type}"${edit ? ` data-field="${field}"` : ""}><span class="notes-label ${type}-badge"${edit ? ` data-edit-field-badge="${field}"` : ""}><span class="notes-label-text">${label}</span></span>${content}</div>`;
  }).join("");
  const illustration = renderWordIllustration({ spelling: item.phrase, illustration: item.illustration }, origin);
  const forms = idiomAlternateForms(item).filter(form=>edit || !relations.some(r=>r.kind==="alternate"&&idiomRelationKey(r.relatedPhrase)===idiomRelationKey(form)));
  const compactHeading = !edit && compactPrintHeading ? compactCrossoverPrintIdiomHeading(item, forms) : null;
  const formsHtml = compactHeading ? "" : edit
    ? (forms.length || selected ? `<span class="idiom-alternate-forms" data-edit="alternateForms">${forms.length ? forms.map(form => `<span class="idiom-alternate-form"> / ${escapeHtml(form)}</span>`).join("") : '<span class="idiom-alternate-form edit-empty"> / 別形</span>'}</span>` : "")
    : forms.map(form => `<span class="idiom-alternate-form"> / ${escapeHtml(form)}</span>`).join("");
  const phraseHtml = edit
    ? (String(item.phrase || "").trim() ? `<span class="idiom-phrase-text" data-edit="phrase">${renderIdiomHeading(item.phrase)}</span>` : '<span class="edit-empty" data-edit="phrase">熟語を入力</span>')
    : renderIdiomHeading(compactHeading || item.phrase, compactPrintHeading);
  const meaningHtml = (sense, index) => edit && !String(sense.meaning || "").trim()
    ? `<span class="sense-meaning edit-empty" data-edit="meanings.${index}.meaning">意味を入力</span>`
    : `<span class="sense-meaning"${ed(`meanings.${index}.meaning`)}>${renderMeaningMarkup(sense.meaning, {resolve})}</span>`;
  return `<article class="entry idiom-entry${selected ? " is-edit-selected" : ""}${edit && item.hidden ? " is-hidden-idiom" : ""}" id="idiom-${escapeHtml(encodeURIComponent(item.key))}" data-idiom-no="${escapeHtml(item.no)}"${edit ? ` data-idiom-key="${escapeHtml(item.key)}"` : ""}>
    <div class="entry-no idiom-no" aria-label="熟語番号${escapeHtml(item.no)}">${escapeHtml(item.no)}</div>
    <div class="entry-body">
      ${illustration}
      <div class="entry-head"><h3 class="headword idiom-phrase">${phraseHtml}${formsHtml}</h3></div>
      <div class="entry-content${illustration ? " has-illustration" : ""}"><div class="entry-card">
        ${item.meanings.map((sense, index) => `<div class="idiom-sense"${edit ? ` data-meaning-index="${index}"` : ""}>
          <div class="sense-line${(sense.no || index + 1) === 1 ? " sense-primary" : ""}"><span class="sense-item${(sense.no || index + 1) === 1 ? " sense-item-primary" : ""}">${(item.senseCount || item.meanings.length) > 1 || sense.no > 1 ? `<span class="sense-number">${(sense.no || index + 1) <= 20 ? String.fromCodePoint(0x245f + (sense.no || index + 1)) : `(${sense.no || index + 1})`}</span>` : ""}${meaningHtml(sense, index)}</span></div>
        </div>`).join("")}
        <div class="entry-notes">${renderSelectionRelations(relations,resolve)}${details}</div>
      </div></div>
    </div>
  </article>`;
}
