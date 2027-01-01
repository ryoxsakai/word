import { CROSSOVER_PRINT_INDEX_CANDIDATES } from "./index-print-candidates.js";

// Crossover's printed index is a non-destructive projection of the complete
// index. Exact identities include the role, owner ID, and the original number.
const key = e => JSON.stringify([e.spelling, e.kind, e.targetId, e.loc,
  e.isRef === true, e.relationKind || null]);
const numberOf = e => String(e.loc || "").match(/(?:^| )(\d+(?:-\d+)?)$/)?.[1] || null;
const sameOwner = (a, b) => a.targetId === b.targetId && numberOf(a) !== null &&
  numberOf(a) === numberOf(b) && (a.kind === "idiom") === (b.kind === "idiom");

function uniqueMap(items, getKey) {
  const result = new Map();
  for (const item of items) {
    const id = getKey(item);
    result.set(id, result.has(id) ? null : item);
  }
  return result;
}

export function selectCrossoverPrintIndex(entries, visibleIdioms, candidates = CROSSOVER_PRINT_INDEX_CANDIDATES) {
  const rows = uniqueMap(entries, key);
  const idioms = uniqueMap((visibleIdioms || []).filter(e => !e.hidden && e.phrase && e.no != null), e => e.key);
  const canonicalIdiom = item => {
    const owner = idioms.get(item.targetId);
    if (!owner) return null;
    return rows.get(key({spelling: owner.phrase, kind: "idiom", targetId: owner.key,
      loc: `熟 ${owner.no}`, isRef: false})) || null;
  };
  const drops = new Set();
  // Explicit user policy for the typed synonym reverse-entry badge. The
  // canonical independently listed idiom itself must still be present.
  for (const entry of entries) {
    if (entry.kind !== "idiom" || entry.isRef || entry.relationKind !== "synonym" ||
        rows.get(key(entry)) !== entry) continue;
    const representative = canonicalIdiom(entry);
    if (representative && representative.spelling !== entry.spelling && sameOwner(entry, representative)) {
      drops.add(entry);
    }
  }
  // Other omissions are only the approved exact review set. A stale number,
  // absent representative, new independent heading or ambiguity preserves the
  // old row for renewed editorial review rather than guessing.
  const candidateSourceKeys = new Set(candidates.map(([spelling, kind, targetId, loc]) =>
    key({spelling, kind, targetId, loc, isRef: kind === "derivative"})));
  for (const [spelling, kind, targetId, loc, repSpelling, repKind, repLoc] of candidates) {
    const source = rows.get(key({spelling, kind, targetId, loc, isRef: kind === "derivative"}));
    const rep = rows.get(key({spelling: repSpelling, kind: repKind, targetId, loc: repLoc, isRef: false}));
    if (!source || !rep || source === rep || drops.has(rep) || candidateSourceKeys.has(key(rep)) || !sameOwner(source, rep)) continue;
    if (source.kind === "derivative") {
      if (!source.isRef || rep.kind !== "word" || rep.isRef) continue;
    } else if (source.kind === "idiom") {
      const canonical = canonicalIdiom(source);
      if (!canonical || canonical.spelling === source.spelling || source.isRef || rep.kind !== "idiom" || rep.isRef) continue;
    } else continue;
    drops.add(source);
  }
  return entries.filter(entry => !drops.has(entry));
}
