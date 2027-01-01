import { idiomAlternateForms, idiomAliasNames, idiomObjectVariants } from "./idiom-forms.js";
import { idiomSelectionAliases, idiomRelationKey as normalize } from "./idiom-selection-relations.js";

// Exact independent records win over newly curated aliases. Legacy registered
// form/alias collisions retain the existing ambiguous, unresolved behavior.
// Hidden selected sources redirect by stable ID; other hidden exact explicit
// refs remain accessible as archived records without a new booklet number.
export function createIdiomReferenceResolver(groups, resolveWord = () => ({found:false}), allEntries = []) {
  const registered = new Map(), directIds = new Map(), curated = new Map(), curatedIds = new Map(), legacyIds = new Map(), inferred = new Map(), archiveNames = new Map(), archiveIds = new Map();
  const add = (map, key, result) => {
    if (!key) return;
    if (map.has(key) && map.get(key)?.id !== result.id) map.set(key, null);
    else if (!map.has(key)) map.set(key, result);
  };
  const entries = (groups || []).flatMap(c=>c.sections.flatMap(s=>s.items)).filter(e=>!e.hidden);
  for (const e of entries) {
    const ref = {found:true, type:"idiom", id:e.key, no:e.no, canonicalLabel:e.phrase};
    directIds.set(e.key,ref);
    add(registered,normalize(e.phrase),ref);
  }
  for (const e of entries) {
    const ref=directIds.get(e.key);
    for (const name of [e.phrase,...idiomAlternateForms(e),...idiomAliasNames(e.aliases)]) {
      for (const variant of idiomObjectVariants(name)) add(inferred,normalize(variant),ref);
    }
    for (const relation of idiomSelectionAliases(e)) {
      // Preserve the source label in existing self-closing explicit references.
      const target={...ref,canonicalLabel:relation.relatedPhrase};
      add(curated,normalize(relation.relatedPhrase),target);
      add(curatedIds,relation.relatedId,target);
    }
    for (const form of idiomAlternateForms(e)) add(registered,normalize(form),ref);
    for (const name of idiomAliasNames(e.aliases)) {
      add(registered,normalize(name),ref);
      add(legacyIds,name,ref);
    }
  }
  for (const e of allEntries || []) {
    if (!e.hidden || e.selectionArchived !== true || typeof e.key !== "string" || !e.phrase) continue;
    const ref={found:true,type:"idiom",id:e.key,no:null,canonicalLabel:e.phrase,archived:true,sectionKey:e.sectionKey};
    archiveIds.set(e.key,ref);
    add(archiveNames,normalize(e.phrase),ref);
  }
  const lookupName = (name,maps) => {
    const key=normalize(name);
    for (const map of maps) if (map.has(key)) return map.get(key) || {found:false};
    return null;
  };
  const visibleName=name=>lookupName(name,[registered,curated,inferred]);
  const byId=id=>directIds.get(id)||curatedIds.get(id)||legacyIds.get(id)||archiveIds.get(id);
  const resolve=raw=>{
    const text=String(raw).trim();
    if (/^word:/i.test(text)) return resolveWord(text.slice(5).trim());
    if (/^idiom:/i.test(text)) {
      const name=text.slice(6).trim();
      // Stable IDs must be exact; canonical phrase priority otherwise.
      // Exact archived phrases must beat inferred object-slot variants. The
      // latter are a convenience for visible references, not an authorization
      // to silently substitute a different stored learning record.
      return directIds.get(name)||curatedIds.get(name)||lookupName(name,[registered,curated])
        ||legacyIds.get(name)||archiveIds.get(name)||lookupName(name,[archiveNames,inferred])||{found:false};
    }
    const word=resolveWord(text);
    return word?.found ? word : visibleName(text)||{found:false};
  };
  resolve.id=byId;
  resolve.phrases=[...new Set([...registered.keys(),...curated.keys(),...inferred.keys()])].filter(key=>visibleName(key)?.found);
  return resolve;
}
