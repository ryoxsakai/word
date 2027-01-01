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
// Only rows excluded by the active, recorded Crossover selection can be
// opened through explicit archived references. Pre-existing hidden records
// have no archive flag; rollback removes eligibility without modifying rows.
export async function readIdiomSelectionArchiveIds(db,listId) {
  const ids=new Set();
  if(listId!=='crossover-v3')return ids;
  let history;
  try {
    history=(await db.prepare(`SELECT plan_json FROM crossover_idiom_reorganization_history
      WHERE list_id=? AND rolled_back_revision IS NULL`).bind(listId).all()).results;
  } catch(e) {
    if(/no such table:\s*(?:main\.)?crossover_idiom_reorganization_history/i.test(String(e?.message||e)))return ids;
    throw e;
  }
  for(const row of history) {
    const plan=JSON.parse(row.plan_json),selected=new Set(plan.placements.map(p=>p.id));
    for(const id of plan.visible_ids)if(!selected.has(id))ids.add(id);
  }
  return ids;
}
export async function attachIdiomSelectionRelations(db,listId,entries) {
  const [map,archiveIds]=await Promise.all([readIdiomSelectionRelations(db,listId),readIdiomSelectionArchiveIds(db,listId)]);
  return entries.map(e=>({
    ...e,
    ...(map.has(e.key)?{selectionRelations:map.get(e.key)}:{}),
    ...(e.hidden&&archiveIds.has(e.key)?{selectionArchived:true}:{}),
  }));
}
