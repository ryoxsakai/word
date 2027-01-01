// Typed relationships are separate from the original idiom content. Hidden
// aliases retain their own stable IDs, senses, notes and illustrations.
export async function readIdiomSelectionRelations(db,listId) {
  const map=new Map();
  if(listId!=='crossover-v3')return map;
  let rows;
  try {
    rows=(await db.prepare(`SELECT r.source_id,r.target_id,r.kind,r.note,r.sort_order,
      s.phrase AS sourcePhrase,t.phrase AS targetPhrase,s.hidden AS sourceHidden,t.hidden AS targetHidden,
      (SELECT group_concat(meaning,' ／ ') FROM (SELECT meaning FROM idiom_senses WHERE idiom_id=s.id ORDER BY sort_order,id)) AS sourceMeaning,
      (SELECT group_concat(meaning,' ／ ') FROM (SELECT meaning FROM idiom_senses WHERE idiom_id=t.id ORDER BY sort_order,id)) AS targetMeaning
      FROM crossover_idiom_relations r JOIN idioms s ON s.id=r.source_id AND s.list_id=r.list_id
      JOIN idioms t ON t.id=r.target_id AND t.list_id=r.list_id
      WHERE r.list_id=? ORDER BY r.sort_order,r.source_id,r.target_id,r.kind`).bind(listId).all()).results;
  } catch(e) {
    // Pre-migration fixture/rollout compatibility only, never suppress
    // other query failures or silently hide existing relationships.
    if(/no such table:\s*(?:main\.)?crossover_idiom_relations/i.test(String(e?.message||e)))return map;
    throw e;
  }
  for(const r of rows) {
    const antonym=r.kind==='antonym';
    if(antonym?(r.sourceHidden||r.targetHidden):(!r.sourceHidden||r.targetHidden))continue;
    const owner=antonym?r.source_id:r.target_id,relatedId=antonym?r.target_id:r.source_id;
    const item={kind:r.kind,sourceId:r.source_id,sourcePhrase:r.sourcePhrase,targetId:r.target_id,targetPhrase:r.targetPhrase,
      relatedId,relatedPhrase:antonym?r.targetPhrase:r.sourcePhrase,relatedMeaning:antonym?r.targetMeaning:r.sourceMeaning,
      note:r.note,direction:antonym?'outbound':'inbound',sortOrder:r.sort_order};
    if(!map.has(owner))map.set(owner,[]);map.get(owner).push(item);
  }
  return map;
}
export async function attachIdiomSelectionRelations(db,listId,entries) {
  const map=await readIdiomSelectionRelations(db,listId);
  return entries.map(e=>map.has(e.key)?{...e,selectionRelations:map.get(e.key)}:e);
}
