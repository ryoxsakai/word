import { readIdioms } from './idioms.js';
import { catalogueFromIdioms } from './idiom-selection.js';
import { groupIdiomEntries } from '../../public/shared/idioms.js';
import { MCP_READ_SCOPE, MCP_WRITE_SCOPE } from './mcp-oauth.js';

const LIST='crossover-v3', OWNER='crossover-owner';
const BEFORE=1201, TOTAL=1657, AFTER=500, OLD_HIDDEN=456, SECS=44, CHAPTERS=7, RELS=44;
const APPLY='APPLY_CROSSOVER_IDIOM_500', ROLLBACK='ROLLBACK_CROSSOVER_IDIOM_500';
const str={type:'string',minLength:1,maxLength:200}, num={type:'integer',minimum:1}, revisionSchema={type:'integer',minimum:0};
const obj=(properties,required=Object.keys(properties))=>({type:'object',properties,required,additionalProperties:false});
const sectionSchema=obj({section_key:str,subtitle:str,chapter_key:str,chapter_subtitle:str,chapter_rank:num,sort_order:num,group_key:str,group_subtitle:str,group_order:num});
const placementSchema=obj({id:str,section_key:str,sort_order:num});
const relationSchema=obj({source_id:str,target_id:str,kind:{type:'string',enum:['synonym','alternate','antonym']},note:{type:'string',maxLength:2000},sort_order:num});
const arr=(items,n)=>({type:'array',items,minItems:n,maxItems:n});
const planSchema=obj({expected_revision:revisionSchema,expected_shared_revision:num,visible_ids:{...arr(str,BEFORE),uniqueItems:true},sections:arr(sectionSchema,SECS),placements:arr(placementSchema,AFTER),relations:arr(relationSchema,RELS)});
const hashSchema={type:'string',pattern:'^[a-f0-9]{64}$'};
function tool(name,description,inputSchema,write=false) {
  return {name,description,inputSchema,securitySchemes:[{type:'oauth2',scopes:write?[MCP_READ_SCOPE,MCP_WRITE_SCOPE]:[MCP_READ_SCOPE]}],
    annotations:{readOnlyHint:!write,destructiveHint:write,openWorldHint:false}};
}
export const IDIOM_REORGANIZATION_READ_TOOLS=[
  tool('preview_crossover_idiom_reorganization','本人承認のCrossover可視1201→500・7章44節・44関係を元stable ID/共有revision/全欄保全付きで読み取り専用プレビュー。変更は一切行わない。',obj({plan:planSchema}))
];
export const IDIOM_REORGANIZATION_WRITE_TOOLS=[
  tool('apply_crossover_idiom_reorganization','専用previewのplanとpreview_hash・明示確認を使い、Crossover500の配置/非表示/型付き関係のみを1トランザクションで反映。元語義・メモ・alias・参照・図版は編集しない。',obj({plan:planSchema,preview_hash:hashSchema,confirm:{type:'string',enum:[APPLY]}}),true),
  tool('rollback_crossover_idiom_reorganization','専用履歴の直後revisionに限り元1201配置・可視性へ正確に復元。後続編集がある場合は拒否する。明示確認が必要。',obj({history_id:str,expected_revision:revisionSchema,confirm:{type:'string',enum:[ROLLBACK]}}),true)
];
export function isIdiomReorganizationTool(name){return [...IDIOM_REORGANIZATION_READ_TOOLS,...IDIOM_REORGANIZATION_WRITE_TOOLS].some(t=>t.name===name);}
const fail=(msg)=>{throw new Error(msg);};
function validate(v,s,p='arguments') {
  if(s.type==='object'){
    if(!v||typeof v!=='object'||Array.isArray(v))fail('Invalid '+p);
    for(const k of s.required||[])if(v[k]===undefined)fail('Missing '+p+'.'+k);
    for(const [k,val] of Object.entries(v)){if(!Object.hasOwn(s.properties,k))fail('Unknown '+p+'.'+k);validate(val,s.properties[k],p+'.'+k);}
  }else if(s.type==='array'){
    if(!Array.isArray(v)||v.length<s.minItems||v.length>s.maxItems)fail('Invalid '+p);
    if(s.uniqueItems&&new Set(v).size!==v.length)fail('Duplicate '+p);
    v.forEach((x,i)=>validate(x,s.items,p+'['+i+']'));
  }else if(s.type==='integer'){
    if(!Number.isSafeInteger(v)||v<(s.minimum??-Infinity))fail('Invalid '+p);
  }else if(typeof v!==s.type||
    (s.enum&&!s.enum.includes(v))||(s.pattern&&!new RegExp(s.pattern).test(v))||
    (s.minLength&&v.trim().length<s.minLength)||(s.maxLength!==undefined&&v.length>s.maxLength))fail('Invalid '+p);
}
const rows=async(db,q,...a)=>(await db.prepare(q).bind(...a).all()).results;
const first=async(db,q,...a)=>db.prepare(q).bind(...a).first();
const rev=async db=>(await first(db,'SELECT revision FROM idiom_mcp_revision WHERE id=1')).revision;
const canonical=v=>{
  if(Array.isArray(v))return '['+v.map(canonical).join(',')+']';
  if(v&&typeof v==='object')return '{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canonical(v[k])).join(',')+'}';
  return JSON.stringify(v);
};
const hash=async v=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(canonical(v))))).map(n=>n.toString(16).padStart(2,'0')).join('');
const same=(a,b)=>canonical(a)===canonical(b);
const place=e=>({id:e.id,section_key:e.section_key,sort_order:e.sort_order,label_key:e.label_key??null,hidden:Number(e.hidden)});
const originalContent=e=>Object.fromEntries(Object.entries(e).filter(([k])=>!['section_key','sort_order','label_key','hidden'].includes(k)));
async function snapshot(db,{includeShare=false,visibleOrder=false}={}){
  const revision=await rev(db);
  const sections=await rows(db,'SELECT * FROM idiom_sections WHERE list_id=? ORDER BY section_key',LIST);
  const entries=await rows(db,'SELECT * FROM idioms WHERE list_id=? ORDER BY id',LIST);
  const senses=await rows(db,'SELECT s.* FROM idiom_senses s JOIN idioms i ON i.id=s.idiom_id WHERE i.list_id=? ORDER BY s.id',LIST);
  const refs=await rows(db,'SELECT r.* FROM idiom_word_refs r JOIN idiom_senses s ON s.id=r.sense_id JOIN idioms i ON i.id=s.idiom_id WHERE i.list_id=? ORDER BY r.sense_id,r.word_id',LIST);
  const illustrations=await rows(db,'SELECT a.* FROM idiom_illustrations a JOIN idioms i ON i.id=a.idiom_id WHERE i.list_id=? ORDER BY a.idiom_id',LIST);
  const relations=await rows(db,'SELECT list_id,source_id,target_id,kind,note,sort_order FROM crossover_idiom_relations WHERE list_id=? ORDER BY source_id,target_id,kind',LIST);
  const share=includeShare?await first(db,'SELECT revision,shared_revision,shared_json FROM crossover_idiom_selection_draft WHERE owner_key=?',OWNER):null;
  const managed=visibleOrder?await readIdioms(db,LIST):null;
  const visibleIds=managed?catalogueFromIdioms(managed).map(e=>e.id):null;
  const visibleChapters=managed?groupIdiomEntries(managed.entries,managed.chapters).map(c=>({key:c.key,name:c.name,tone:c.tone})):null;
  if(revision!==await rev(db))fail('Idiom revision changed during read; retry');
  return {revision,sections,entries,relations,share,visibleIds,visibleChapters,
    contentHash:await hash({entries:entries.map(originalContent),senses,refs,illustrations}),
    contentCounts:{idioms:entries.length,senses:senses.length,references:refs.length,illustrations:illustrations.length}};
}
function validatePlan(plan,snap) {
  validate(plan,planSchema,'plan');
  if(plan.expected_revision!==snap.revision)fail('Idiom revision conflict; preview again');
  if(!snap.share||snap.share.shared_revision!==plan.expected_shared_revision)fail('Shared selection revision conflict; preview again');
  if(snap.entries.length!==TOTAL||snap.entries.filter(x=>x.hidden).length!==OLD_HIDDEN||snap.visibleIds.length!==BEFORE||
    !same(snap.visibleIds,plan.visible_ids))fail('Original full visible ID order/count mismatch');
  if(snap.relations.length)fail('Existing curated relationships require a distinct migration plan');
  const visible=new Set(plan.visible_ids), selected=new Set(plan.placements.map(p=>p.id));
  if(selected.size!==AFTER||[...selected].some(id=>!visible.has(id)))fail('Selected IDs must be an exact unique subset of the original visible catalogue');
  const share=JSON.parse(snap.share.shared_json||'{}');
  const included=plan.visible_ids.filter(id=>share[id]==='include');
  const excluded=plan.visible_ids.filter(id=>share[id]==='exclude');
  if(included.length!==AFTER||excluded.length!==119||BEFORE-included.length-excluded.length!==582||
     Object.keys(share).some(id=>!visible.has(id)||!['include','exclude'].includes(share[id])))fail('Shared 373 selection counts/IDs do not match the approved source');
  const removed=included.filter(id=>!selected.has(id)),added=plan.placements.map(p=>p.id).filter(id=>!included.includes(id));
  if(removed.length!==42||added.length!==42)fail('Approved replacement count is 42 in/out');
  const sectionMap=new Map(), chapters=new Map(), ranks=new Map(), groups=new Map(), sectionOrders=new Map(), groupOrders=new Map();
  const existingKeys=new Set(snap.sections.map(s=>s.section_key));
  const existingChapters=new Set(snap.sections.map(s=>s.chapter_key));
  const existingGroups=new Set(snap.sections.map(s=>s.group_key).filter(Boolean));
  for(const s of plan.sections){
    for(const k of [s.section_key,s.chapter_key,s.group_key])if(!/^cv-curated-v373-(?:ch|group|sec)-[a-f0-9]{16}$/.test(k))fail('Unexpected curated structural key');
    if(existingKeys.has(s.section_key)||existingChapters.has(s.chapter_key)||existingGroups.has(s.group_key)||sectionMap.has(s.section_key))fail('Curated structure would overwrite an existing key');
    if(chapters.has(s.chapter_key)&&!same(chapters.get(s.chapter_key),[s.chapter_subtitle,s.chapter_rank]))fail('Inconsistent new Chapter');
    if(ranks.has(s.chapter_rank)&&ranks.get(s.chapter_rank)!==s.chapter_key)fail('Duplicate new Chapter rank');
    chapters.set(s.chapter_key,[s.chapter_subtitle,s.chapter_rank]); ranks.set(s.chapter_rank,s.chapter_key);
    if(groups.has(s.group_key)&&!same(groups.get(s.group_key),[s.chapter_key,s.group_subtitle,s.group_order]))fail('Inconsistent new Group');
    groups.set(s.group_key,[s.chapter_key,s.group_subtitle,s.group_order]);
    const so=s.chapter_key+'|'+s.sort_order,go=s.chapter_key+'|'+s.group_order;
    if(sectionOrders.has(so))fail('Duplicate new Section order');
    if(groupOrders.has(go)&&groupOrders.get(go)!==s.group_key)fail('Duplicate new Group order');
    sectionOrders.set(so,s.section_key); groupOrders.set(go,s.group_key);
    sectionMap.set(s.section_key,s);
  }
  if(chapters.size!==CHAPTERS||[...ranks.keys()].sort((a,b)=>a-b).some((n,i)=>n!==i+1))fail('Expected seven consecutive Chapters');
  for(const [ch] of chapters){
    const orders=plan.sections.filter(s=>s.chapter_key===ch).map(s=>s.sort_order).sort((a,b)=>a-b);
    const gos=[...new Set(plan.sections.filter(s=>s.chapter_key===ch).map(s=>s.group_order))].sort((a,b)=>a-b);
    if(orders.some((n,i)=>n!==i+1)||gos.some((n,i)=>n!==i+1))fail('Non-consecutive Section or Group order');
  }
  const counts=new Map();
  for(const p of plan.placements){
    if(!sectionMap.has(p.section_key))fail('Unknown new placement Section');
    if(!counts.has(p.section_key))counts.set(p.section_key,[]);
    counts.get(p.section_key).push(p.sort_order);
  }
  for(const s of plan.sections){
    const values=(counts.get(s.section_key)||[]).sort((a,b)=>a-b);
    if(values.length<5||values.length>19||values.some((n,i)=>n!==i+1))fail('New Section must have 5-19 consecutive items');
  }
  const expectedOrder=[...plan.placements].sort((a,b)=>{
    const x=sectionMap.get(a.section_key),y=sectionMap.get(b.section_key);
    return x.chapter_rank-y.chapter_rank||x.sort_order-y.sort_order||a.sort_order-b.sort_order;
  });
  if(!same(expectedOrder,plan.placements))fail('Placement array must be in final visible display order');
  const relationKeys=new Set(), aliasSources=new Set(), relCounts={synonym:0,alternate:0,antonym:0}, relationOrder=new Map();
  for(const r of plan.relations){
    const k=r.source_id+'|'+r.target_id+'|'+r.kind;
    if(relationKeys.has(k)||r.source_id===r.target_id||!visible.has(r.source_id)||!visible.has(r.target_id))fail('Duplicate, self, foreign relation');
    relationKeys.add(k);relCounts[r.kind]++;
    const ant=r.kind==='antonym',owner=ant?r.source_id:r.target_id;
    if(ant?(!selected.has(r.source_id)||!selected.has(r.target_id)):(selected.has(r.source_id)||!selected.has(r.target_id)))fail('Relation visibility orientation mismatch');
    if(!ant){if(aliasSources.has(r.source_id))fail('Ambiguous hidden alias canonical target');aliasSources.add(r.source_id);}
    if(!relationOrder.has(owner))relationOrder.set(owner,[]);
    relationOrder.get(owner).push(r.sort_order);
  }
  if(relCounts.synonym!==28||relCounts.alternate!==2||relCounts.antonym!==14||aliasSources.size!==30)fail('Approved relation counts mismatch');
  for(const r of plan.relations.filter(r=>r.kind==='antonym'))if(!relationKeys.has(r.target_id+'|'+r.source_id+'|antonym'))fail('Antonym relationships must be reciprocal');
  for(const v of relationOrder.values())if(v.sort((a,b)=>a-b).some((n,i)=>n!==i+1))fail('Relation order is not consecutive');
  return {selected,visible,removed,added,relCounts,counts,hidden:plan.visible_ids.filter(id=>!selected.has(id))};
}
async function prepare(db,plan){
  const s=await snapshot(db,{includeShare:true,visibleOrder:true}),valid=validatePlan(plan,s);
  const planHash=await hash(plan),beforeEntries=s.entries.map(place),beforeJson={entries:beforeEntries,sections:s.sections,
    contentCounts:s.contentCounts,contentHash:s.contentHash};
  const maxOrder=Math.max(-1,...s.sections.map(x=>Number(x.chapter_order)));
  const sections=plan.sections.map(({chapter_rank,...x})=>({...x,chapter_order:maxOrder+chapter_rank,display_number:null,labels:'[]'}));
  const previewHash=await hash({planHash,revision:s.revision,sharedRevision:s.share.shared_revision,
    sharedJson:s.share.shared_json,beforeJson});
  const summary={list_id:LIST,expected_revision:s.revision,shared_revision:s.share.shared_revision,
    total_before:s.entries.length,total_after:TOTAL,visible_before:BEFORE,visible_after:AFTER,
    newly_hidden:valid.hidden.length,previous_hidden_preserved:OLD_HIDDEN,retained_from_shared:AFTER-valid.removed.length,
    replaced_from_shared:valid.removed.length,added_from_shared:valid.added.length,chapters:CHAPTERS,sections:SECS,
    relation_counts:valid.relCounts,content_counts:s.contentCounts,content_hash:s.contentHash};
  return {s,valid,planHash,previewHash,beforeJson,sections,summary};
}
function previewResult(p,plan){
  return {ok:true,read_only:true,plan_hash:p.planHash,preview_hash:p.previewHash,summary:p.summary,
    sections:p.sections.map(s=>({...s,visible_count:p.valid.counts.get(s.section_key).length})),
    selected_ids:plan.placements.map(x=>x.id),newly_hidden_ids:p.valid.hidden,
    removed_from_shared_ids:p.valid.removed,added_from_shared_ids:p.valid.added,
    previous_hidden_ids:p.s.entries.filter(x=>x.hidden).map(x=>x.id),relations:plan.relations,
    fields_changed:['section_key','sort_order','label_key','hidden'],fields_preserved:['id','phrase','synonyms','antonyms','alternate_forms','aliases','notes','meanings','word_refs','illustrations','updated_at']};
}
const relationsSorted=r=>r.map(x=>({list_id:LIST,source_id:x.source_id,target_id:x.target_id,kind:x.kind,note:x.note,sort_order:x.sort_order}))
  .sort((a,b)=>a.source_id.localeCompare(b.source_id)||a.target_id.localeCompare(b.target_id)||a.kind.localeCompare(b.kind));
function verifyApplied(after,plan,before,sections){
  const map=new Map(after.entries.map(e=>[e.id,place(e)])),old=new Map(before.entries.map(e=>[e.id,e])), placements=new Map(plan.placements.map(x=>[x.id,x]));
  const priorSections=new Map(before.sections.map(s=>[s.section_key,s])), currentSections=new Map(after.sections.map(s=>[s.section_key,s]));
  const oldSectionsUnchanged=[...priorSections].every(([k,v])=>same(v,currentSections.get(k)));
  const newSectionsMatch=sections.every(s=>{const actual=currentSections.get(s.section_key);return actual&&Object.entries(s).every(([k,v])=>actual[k]===v);});
  const idsUnchanged=map.size===old.size&&[...old.keys()].every(id=>map.has(id));
  const placementMatch=plan.placements.every(p=>same(map.get(p.id),{id:p.id,section_key:p.section_key,label_key:null,sort_order:p.sort_order,hidden:0}));
  const hiddenMatch=before.entries.filter(e=>!placements.has(e.id)).every(e=>same(map.get(e.id),{...e,hidden:1}));
  return {total:after.entries.length,visible:after.entries.filter(e=>!e.hidden).length,ids_unchanged:idsUnchanged,
    old_sections_unchanged:oldSectionsUnchanged,new_sections_match:newSectionsMatch,placements_match:placementMatch,excluded_and_old_hidden_match:hiddenMatch,
    content_unchanged:after.contentHash===before.contentHash,relation_match:same(relationsSorted(after.relations),relationsSorted(plan.relations))};
}
const allVerified=v=>v.total===TOTAL&&v.visible===AFTER&&Object.entries(v).filter(([k])=>!['total','visible'].includes(k)).every(([,v])=>v===true);
function guard(db,id,condition,...args){return db.prepare('INSERT INTO idiom_mcp_guard(id,valid) SELECT ?, CASE WHEN '+condition+' THEN 1 ELSE 0 END').bind(id,...args);}
const asJson=JSON.stringify;
function sectionInsert(db,sections){
  return db.prepare(`INSERT INTO idiom_sections(list_id,section_key,subtitle,chapter_key,chapter_subtitle,chapter_order,sort_order,group_key,group_subtitle,group_order,display_number,labels)
    SELECT ?,json_extract(j.value,'$.section_key'),json_extract(j.value,'$.subtitle'),json_extract(j.value,'$.chapter_key'),json_extract(j.value,'$.chapter_subtitle'),
      json_extract(j.value,'$.chapter_order'),json_extract(j.value,'$.sort_order'),json_extract(j.value,'$.group_key'),json_extract(j.value,'$.group_subtitle'),json_extract(j.value,'$.group_order'),NULL,'[]'
    FROM json_each(?) j`).bind(LIST,asJson(sections));
}
function updatePlacements(db,placements,restore=false){
  return db.prepare(`UPDATE idioms AS i SET section_key=json_extract(j.value,'$.section_key'),sort_order=json_extract(j.value,'$.sort_order'),
    label_key=${restore?"json_extract(j.value,'$.label_key')":"NULL"},hidden=${restore?"json_extract(j.value,'$.hidden')":"0"}
    FROM json_each(?) j WHERE i.id=json_extract(j.value,'$.id') AND i.list_id=?`).bind(asJson(placements),LIST);
}
function relationInsert(db,relations){
  return db.prepare(`INSERT INTO crossover_idiom_relations(list_id,source_id,target_id,kind,note,sort_order)
    SELECT ?,json_extract(j.value,'$.source_id'),json_extract(j.value,'$.target_id'),json_extract(j.value,'$.kind'),
    json_extract(j.value,'$.note'),json_extract(j.value,'$.sort_order') FROM json_each(?) j`).bind(LIST,asJson(relations));
}
async function apply(db,args,auth){
  validate(args,IDIOM_REORGANIZATION_WRITE_TOOLS[0].inputSchema);
  const plan=args.plan,planHash=await hash(plan);
  const oldHistory=await first(db,'SELECT id,preview_hash,applied_revision,rolled_back_revision,applied_at FROM crossover_idiom_reorganization_history WHERE plan_hash=?',planHash);
  if(oldHistory){
    if(oldHistory.preview_hash!==args.preview_hash)fail('Preview hash conflict');
    return {ok:!oldHistory.rolled_back_revision,already_applied:!oldHistory.rolled_back_revision,already_rolled_back:!!oldHistory.rolled_back_revision,
      history_id:oldHistory.id,applied_revision:oldHistory.applied_revision,current_revision:await rev(db),message:'No additional write'};
  }
  const p=await prepare(db,plan);
  if(p.previewHash!==args.preview_hash)fail('Preview hash conflict; obtain a fresh read-only preview');
  const id='cv-idiom-reorg-'+p.planHash;
  const g=crypto.randomUUID(), g2=crypto.randomUUID(), now=new Date().toISOString(), actor=auth?.actor||'mcp';
  const sqlBefore=`(SELECT revision FROM idiom_mcp_revision WHERE id=1)=?
    AND EXISTS(SELECT 1 FROM crossover_idiom_selection_draft WHERE owner_key=? AND shared_revision=? AND shared_json=?)
    AND (SELECT count(*) FROM idioms WHERE list_id=?)=?
    AND (SELECT count(*) FROM idioms WHERE list_id=? AND hidden=0)=?
    AND NOT EXISTS(SELECT 1 FROM crossover_idiom_reorganization_history WHERE plan_hash=?)
    AND NOT EXISTS(SELECT 1 FROM crossover_idiom_relations WHERE list_id=?)`;
  const sqlAfter=`(SELECT count(*) FROM idioms WHERE list_id=?)=?
    AND (SELECT count(*) FROM idioms WHERE list_id=? AND hidden=0)=?
    AND (SELECT count(*) FROM crossover_idiom_relations WHERE list_id=?)=?
    AND NOT EXISTS(SELECT 1 FROM json_each(?) j LEFT JOIN idioms i ON i.id=json_extract(j.value,'$.id') AND i.list_id=?
       WHERE i.id IS NULL OR i.section_key<>json_extract(j.value,'$.section_key') OR i.sort_order<>json_extract(j.value,'$.sort_order') OR i.hidden<>0 OR i.label_key IS NOT NULL)
    AND NOT EXISTS(SELECT 1 FROM json_each(?) j LEFT JOIN idioms i ON i.id=json_extract(j.value,'$.id') AND i.list_id=?
       WHERE i.id IS NULL OR i.section_key<>json_extract(j.value,'$.section_key') OR i.sort_order<>json_extract(j.value,'$.sort_order') OR i.hidden<>1 OR i.label_key IS NOT json_extract(j.value,'$.label_key'))
    AND (SELECT count(*) FROM idiom_sections WHERE list_id=? AND section_key IN(SELECT json_extract(value,'$.section_key') FROM json_each(?)))=?`;
  const hiddenBefore=p.beforeJson.entries.filter(e=>!p.valid.selected.has(e.id));
  await db.batch([
    guard(db,g,sqlBefore,p.s.revision,OWNER,p.s.share.shared_revision,p.s.share.shared_json,LIST,TOTAL,LIST,BEFORE,p.planHash,LIST),
    sectionInsert(db,p.sections),
    updatePlacements(db,plan.placements),
    db.prepare('UPDATE idioms SET hidden=1 WHERE list_id=? AND hidden=0 AND id IN(SELECT value FROM json_each(?))').bind(LIST,asJson(p.valid.hidden)),
    relationInsert(db,plan.relations),
    guard(db,g2,sqlAfter,LIST,TOTAL,LIST,AFTER,LIST,RELS,asJson(plan.placements),LIST,asJson(hiddenBefore),LIST,LIST,asJson(p.sections),SECS),
    db.prepare(`INSERT INTO crossover_idiom_reorganization_history(id,list_id,plan_hash,preview_hash,expected_revision,shared_revision,applied_revision,actor,plan_json,before_json,content_hash,applied_at)
      SELECT ?,?,?,?,?,?,revision,?,?,?,?,? FROM idiom_mcp_revision WHERE id=1`).bind(id,LIST,p.planHash,p.previewHash,p.s.revision,p.s.share.shared_revision,actor,asJson(plan),asJson(p.beforeJson),p.s.contentHash,now),
    db.prepare('INSERT INTO mcp_audit_log(actor,action,target_type,target_id,details) VALUES(?,?,?,?,?)').bind(actor,'apply_crossover_idiom_reorganization','idiom_collection',LIST,asJson({history_id:id,plan_hash:p.planHash,summary:p.summary})),
    db.prepare('DELETE FROM idiom_mcp_guard WHERE id IN(?,?)').bind(g,g2)
  ]);
  const after=await snapshot(db,{visibleOrder:true});
  const verification=verifyApplied(after,plan,p.beforeJson,p.sections);
  verification.visible_order_matches=same(after.visibleIds,plan.placements.map(x=>x.id));
  verification.visible_chapter_numbers_match=same(after.visibleChapters.map(c=>c.name),Array.from({length:CHAPTERS},(_,i)=>'Chapter '+(i+1)));
  return {ok:allVerified(verification),applied:true,history_id:id,plan_hash:p.planHash,preview_hash:p.previewHash,
    prior_revision:p.s.revision,applied_revision:after.revision,summary:p.summary,verification};
}
async function rollback(db,args,auth){
  validate(args,IDIOM_REORGANIZATION_WRITE_TOOLS[1].inputSchema);
  const h=await first(db,'SELECT * FROM crossover_idiom_reorganization_history WHERE id=? AND list_id=?',args.history_id,LIST);
  if(!h)fail('Reorganization history not found');
  if(h.rolled_back_revision)return {ok:true,already_rolled_back:true,history_id:h.id,rolled_back_revision:h.rolled_back_revision};
  const plan=JSON.parse(h.plan_json),before=JSON.parse(h.before_json),current=await snapshot(db,{visibleOrder:true});
  if(args.expected_revision!==h.applied_revision||current.revision!==h.applied_revision||current.contentHash!==h.content_hash)fail('Current revision/content changed after reorganization; rollback would overwrite later edits');
  const oldKeys=new Set(before.sections.map(s=>s.section_key)),newKeys=plan.sections.map(s=>s.section_key);
  const newOrderBase=Math.max(-1,...before.sections.map(s=>s.chapter_order));
  const sections=plan.sections.map(({chapter_rank,...s})=>({...s,chapter_order:newOrderBase+chapter_rank,display_number:null,labels:'[]'}));
  const v=verifyApplied(current,plan,before,sections);
  if(!allVerified(v)||!same(current.visibleIds,plan.placements.map(x=>x.id)))fail('Current structure does not match recorded applied state');
  const restore=before.entries.filter(e=>!e.hidden),g=crypto.randomUUID(),g2=crypto.randomUUID(),actor=auth?.actor||'mcp';
  await db.batch([
    guard(db,g,'(SELECT revision FROM idiom_mcp_revision WHERE id=1)=? AND EXISTS(SELECT 1 FROM crossover_idiom_reorganization_history WHERE id=? AND rolled_back_revision IS NULL)',h.applied_revision,h.id),
    db.prepare('DELETE FROM crossover_idiom_relations WHERE list_id=?').bind(LIST),
    updatePlacements(db,restore,true),
    guard(db,g2,'NOT EXISTS(SELECT 1 FROM idioms WHERE list_id=? AND section_key IN(SELECT value FROM json_each(?)))',LIST,asJson(newKeys)),
    db.prepare('DELETE FROM idiom_sections WHERE list_id=? AND section_key IN(SELECT value FROM json_each(?))').bind(LIST,asJson(newKeys)),
    db.prepare(`UPDATE crossover_idiom_reorganization_history SET rolled_back_revision=(SELECT revision FROM idiom_mcp_revision WHERE id=1),rolled_back_by=?,rolled_back_at=? WHERE id=?`).bind(actor,new Date().toISOString(),h.id),
    db.prepare('INSERT INTO mcp_audit_log(actor,action,target_type,target_id,details) VALUES(?,?,?,?,?)').bind(actor,'rollback_crossover_idiom_reorganization','idiom_collection',LIST,asJson({history_id:h.id,plan_hash:h.plan_hash})),
    db.prepare('DELETE FROM idiom_mcp_guard WHERE id IN(?,?)').bind(g,g2)
  ]);
  const restored=await snapshot(db,{visibleOrder:true});
  const ok=restored.contentHash===before.contentHash&&same(restored.entries.map(place),before.entries)&&same(restored.sections,before.sections)&&
    restored.relations.length===0&&same(restored.visibleIds,plan.visible_ids);
  return {ok,rolled_back:true,history_id:h.id,revision:restored.revision,visible:restored.visibleIds.length,total:restored.entries.length,content_unchanged:restored.contentHash===before.contentHash};
}
export async function callIdiomReorganization(name,args,db,auth){
  if(!auth?.scopes?.includes(MCP_READ_SCOPE))fail('OAuth read scope required');
  if(name==='preview_crossover_idiom_reorganization'){
    validate(args,IDIOM_REORGANIZATION_READ_TOOLS[0].inputSchema);
    return previewResult(await prepare(db,args.plan),args.plan);
  }
  if(!auth.scopes.includes(MCP_WRITE_SCOPE))fail('OAuth write scope required');
  if(name==='apply_crossover_idiom_reorganization')return apply(db,args,auth);
  if(name==='rollback_crossover_idiom_reorganization')return rollback(db,args,auth);
  fail('Unknown idiom reorganization tool');
}
