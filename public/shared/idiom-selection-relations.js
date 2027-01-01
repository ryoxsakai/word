// Approved, typed selection relationships are distinct from the raw historical
// synonyms/antonyms/alternateForms fields. Never infer or resurrect raw aliases.
const LABELS = Object.freeze({synonym:"類", antonym:"反", alternate:"別形"});
export const idiomRelationLabel = kind => Object.hasOwn(LABELS,kind) ? LABELS[kind] : "";
export const idiomRelationKey = value => String(value || "").replace(/V-ed/gi,"Vpp").replace(/’/g,"'").trim().replace(/\s+/g," ").toLowerCase();
export function idiomSelectionRelations(entry) {
  const seen = new Set();
  return (Array.isArray(entry?.selectionRelations) ? entry.selectionRelations : [])
    .filter(r => {
      if (!r || !Object.hasOwn(LABELS,r.kind) || typeof r.relatedId !== "string" || !r.relatedId ||
          typeof r.relatedPhrase !== "string" || !r.relatedPhrase.trim() || r.relatedId === entry.key) return false;
      if (r.kind === "antonym" ? r.direction !== "outbound" : r.direction !== "inbound") return false;
      const key = r.kind + ":" + r.relatedId;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .sort((a,b) => (Number(a.sortOrder)||0)-(Number(b.sortOrder)||0));
}
export const idiomSelectionAliases = entry => idiomSelectionRelations(entry).filter(r=>r.kind==="synonym" || r.kind==="alternate");
export const idiomSelectionSearchText = entry => idiomSelectionRelations(entry).map(r=>r.relatedPhrase).join(" ");
