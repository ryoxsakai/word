import { idiomAlternateForms } from "./idiom-forms.js";
import { idiomSelectionRelations, idiomRelationKey } from "./idiom-selection-relations.js";
import { parseWordListItems, stripMarkup } from "./markup.js";

export function getAlphabeticalIndexKey(spelling) {
  const displaySpelling = String(spelling || "").trim();
  const spellingWithoutOptionalPrefix = displaySpelling.replace(/^(?:\([^)]*\)\s*)+/, "");
  return spellingWithoutOptionalPrefix || displaySpelling;
}

export async function fetchCompleteWordIndex(fetchPage, pageSize = 300) {
  const index = new Map();
  let offset = 0;
  while (true) {
    const result = await fetchPage(offset, pageSize);
    for (const word of result.words) {
      index.set(word.spelling.toLowerCase(), { id: word.id, no: null });
    }
    if (!result.hasMore || result.words.length === 0) break;
    offset += result.words.length;
  }
  return index;
}

/**
 * 見出し語と、派生語・類義語・対義語・関連語から見出し語へ戻る参照をまとめた索引を作る。
 * 同じ参照語が複数の見出し語に属する場合は、派生語・類義語・対義語・関連語の順で
 * 参照先を1件に絞る。同じ種類では、単語帳で先に現れる見出し語を優先する。
 * 独立した見出し語がある場合は、その見出し語だけを表示する。
 */
export function buildAlphabeticalIndexEntries(words, idioms = []) {
  const sourceWords = words || [];
  const entries = [];
  const headwordKeys = new Set();

  for (const word of sourceWords) {
    const spelling = String(word?.spelling || "").trim();
    if (!spelling) continue;
    headwordKeys.add(spelling.toLowerCase());
    entries.push({
      spelling,
      loc: word.seqNo,
      targetId: word.id,
      isRef: false,
      kind: Number(word.branch) > 0 ? "derivative" : "word",
    });
  }

  // First reserve all genuine visible phrases. Curated reverse aliases may
  // not replace or duplicate another independent item's own number.
  const displayedIdioms = idioms.filter(i=>!i.hidden && i.phrase);
  const independent = new Set(displayedIdioms.map(i=>idiomRelationKey(i.phrase)));
  const independentWords = new Set(sourceWords.map(w=>idiomRelationKey(w.spelling)));
  const relationRows = new Map();
  for (const idiom of displayedIdioms) {
    entries.push({ spelling: idiom.phrase, loc: `熟 ${idiom.no}`, targetId: idiom.key, isRef: false, kind: "idiom" });
    headwordKeys.add(idiom.phrase.toLowerCase());
  }
  for (const idiom of displayedIdioms) {
    const addForm = (spelling, relationKind) => {
      const key=idiomRelationKey(spelling);
      if (!key || independent.has(key) || (relationKind && independentWords.has(key))) return;
      const unique=key+"\0"+idiom.key;
      if (relationRows.has(unique)) return;
      const entry={spelling,loc:`熟 ${idiom.no}`,targetId:idiom.key,isRef:false,kind:"idiom"};
      if (relationKind) entry.relationKind=relationKind;
      relationRows.set(unique,entry);
      headwordKeys.add(spelling.toLowerCase());
    };
    // An explicit typed relationship takes precedence over an identical raw
    // alternate form. Antonyms that are independent retain their own row.
    for (const r of idiomSelectionRelations(idiom)) addForm(r.relatedPhrase,r.kind);
    for (const spelling of idiomAlternateForms(idiom)) addForm(spelling);
  }
  entries.push(...relationRows.values());

  const referencePriority = {
    derivative: 0,
    synonyms: 1,
    antonyms: 2,
    relatedWords: 3,
  };
  const bestReferenceBySpelling = new Map();

  const addReferenceCandidate = (rawSpelling, targetWord, kind) => {
    const spelling = stripMarkup(rawSpelling).trim();
    const targetSpelling = String(targetWord?.spelling || "").trim();
    if (!spelling || !targetSpelling || !targetWord?.id) return;

    const key = spelling.toLowerCase();
    if (headwordKeys.has(key)) return;

    const candidate = {
      spelling,
      targetWord,
      priority: referencePriority[kind],
      kind,
    };
    const existing = bestReferenceBySpelling.get(key);
    if (!existing || candidate.priority < existing.priority) {
      bestReferenceBySpelling.set(key, candidate);
    }
  };

  for (const word of sourceWords) {
    for (const derivative of word?.derivatives || []) {
      addReferenceCandidate(
        typeof derivative === "string" ? derivative : derivative?.word,
        word,
        "derivative"
      );
    }
    for (const field of ["synonyms", "antonyms", "relatedWords"]) {
      for (const item of parseWordListItems(word?.[field])) {
        addReferenceCandidate(item.target, word, field);
      }
    }
  }

  for (const { spelling, targetWord, kind } of bestReferenceBySpelling.values()) {
    const targetSpelling = String(targetWord.spelling).trim();
    const targetLocation = targetWord.seqNo != null ? " " + targetWord.seqNo : "";
    entries.push({
      spelling,
      loc: "→ " + targetSpelling + targetLocation,
      targetId: targetWord.id,
      isRef: true,
      kind: kind === "derivative" ? "derivative" : "related",
    });
  }

  entries.sort((a, b) => {
    const spellingOrder = getAlphabeticalIndexKey(a.spelling).localeCompare(
      getAlphabeticalIndexKey(b.spelling),
      "en",
      { sensitivity: "base" }
    );
    if (spellingOrder !== 0) return spellingOrder;
    const displaySpellingOrder = a.spelling.localeCompare(b.spelling, "en", { sensitivity: "base" });
    if (displaySpellingOrder !== 0) return displaySpellingOrder;
    return String(a.loc || "").localeCompare(String(b.loc || ""), "en", {
      numeric: true,
      sensitivity: "base",
    });
  });
  return entries;
}
