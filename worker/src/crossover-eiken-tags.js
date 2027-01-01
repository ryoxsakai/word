// The EX source list is supplied by the authorized editor, never stored here.
// Only a missing eiken tag on an exact current Crossover headword can be added.
const LIST = "crossover-v3";
const ACTION = "assign_crossover_eiken_ex_tags";
const ESTIMATE_ACTION="assign_crossover_eiken_estimate_tags";
const CEFR_GRADES={A2:"準2級",B1:"2級",B2:"準1級",C1:"1級",C2:"1級"};
const MAX = 100;
const LIMITS = {"準2級":1450,"2級":2020,"準1級":2412};
const own=(o,k)=>Object.hasOwn(o,k);
const str=(n)=>({type:"string",minLength:1,maxLength:n});
export const eikenAssignmentSchema = {
  type:"object", additionalProperties:false, required:["phase","source_digest","items"],
  properties:{
    phase:{type:"string",enum:["preview","apply"]},
    kind:{type:"string",enum:["actual","estimate"]},
    source_digest:{type:"string",minLength:64,maxLength:64},
    proposal_hash:{type:"string",minLength:64,maxLength:64},
    confirm_shared:{type:"boolean"},
    items:{type:"array",minItems:1,maxItems:MAX,items:{type:"object",additionalProperties:false,
      required:["word_id","spelling","no","grade"],
      anyOf:[{required:["source_numbers"]},{required:["cefr","cefr_source"]}],
      properties:{word_id:str(200),spelling:str(200),no:{type:"integer",minimum:1,maximum:3000},
        grade:{type:"string",enum:[...Object.keys(LIMITS),"1級"]},
        cefr:{type:"string",enum:Object.keys(CEFR_GRADES)},cefr_source:{type:"string",enum:["oxford5000","cefr_provisional"]},
        source_numbers:{type:"array",minItems:1,maxItems:10,uniqueItems:true,items:{type:"integer",minimum:1,maximum:2412}}}}}
  }
};
const validHash=v=>typeof v==="string"&&/^[a-f0-9]{64}$/.test(v);
const validText=v=>typeof v==="string"&&v.trim()===v&&v.length>0&&v.length<=200;
function validate(args){
  if(!args||Object.keys(args).join(",")!=="eiken_assignment")throw Error("Only eiken_assignment is permitted");
  const o=args.eiken_assignment;
  if(!o||typeof o!=="object"||Array.isArray(o)||Object.keys(o).some(k=>!own(eikenAssignmentSchema.properties,k)))throw Error("Invalid assignment fields");
  if(!["preview","apply"].includes(o.phase)||!validHash(o.source_digest)||!Array.isArray(o.items)||o.items.length<1||o.items.length>MAX)throw Error("Invalid phase, digest or batch size");
  if(o.phase==="preview"&&(own(o,"proposal_hash")||own(o,"confirm_shared")))throw Error("Confirmation belongs to apply only");
  if(o.phase==="apply"&&(o.confirm_shared!==true||!validHash(o.proposal_hash)))throw Error("Explicit shared confirmation and proposal hash required");
  const kind=o.kind??"actual";
  if(!["actual","estimate"].includes(kind))throw Error("Invalid assignment kind");
  const ids=new Set(),numbers=new Set();
  for(const r of o.items){
    const keys=kind==="actual"?"grade,no,source_numbers,spelling,word_id":"cefr,cefr_source,grade,no,spelling,word_id";
    if(!r||Object.keys(r).sort().join(",")!==keys||
       !validText(r.word_id)||!validText(r.spelling)||!Number.isInteger(r.no)||r.no<1||r.no>3000||
       ids.has(r.word_id)||numbers.has(r.no))throw Error("Invalid or duplicate assignment item");
    if(kind==="actual"&&(!own(LIMITS,r.grade)||!Array.isArray(r.source_numbers)||r.source_numbers.length<1||r.source_numbers.length>10||
       new Set(r.source_numbers).size!==r.source_numbers.length||r.source_numbers.some(n=>!Number.isInteger(n)||n<1||n>LIMITS[r.grade])))throw Error("Invalid or duplicate assignment item");
    if(kind==="estimate"&&(!own(CEFR_GRADES,r.cefr)||CEFR_GRADES[r.cefr]!==r.grade||!["oxford5000","cefr_provisional"].includes(r.cefr_source)))throw Error("Estimate grade must match supported CEFR");
    ids.add(r.word_id);numbers.add(r.no);
  }
  return o;
}
const rowsSQL=`SELECT w.id AS word_id,w.spelling,li.no,li.branch,
  COALESCE(cr.revision,0) AS revision,CASE WHEN t.word_id IS NULL THEN 0 ELSE 1 END AS has_eiken,t.tag_value AS before_grade,
  CASE WHEN actual.word_id IS NULL THEN 0 ELSE 1 END AS has_actual,actual.tag_value AS actual_grade,
  ox.tag_value AS oxford_level,provisional.tag_value AS provisional_level,
  (SELECT json_group_array(ml.list_id) FROM (SELECT l.list_id FROM list_items l WHERE l.word_id=w.id ORDER BY l.list_id) ml) AS membership
  FROM json_each(?) req
  JOIN words w ON w.id=json_extract(req.value,'$.word_id')
  JOIN list_items li ON li.word_id=w.id AND li.list_id='crossover-v3'
  LEFT JOIN crossover_content_revisions cr ON cr.word_id=w.id
  LEFT JOIN tags t ON t.word_id=w.id AND t.tag_key=?
  LEFT JOIN tags actual ON actual.word_id=w.id AND actual.tag_key='eiken'
  LEFT JOIN tags ox ON ox.word_id=w.id AND ox.tag_key='oxford5000'
  LEFT JOIN tags provisional ON provisional.word_id=w.id AND provisional.tag_key='cefr_provisional'
  ORDER BY li.no,w.id`;
async function readRows(db,items,tagKey){
  return (await db.prepare(rowsSQL).bind(JSON.stringify(items),tagKey).all()).results;
}
async function digest(value){
  const b=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(JSON.stringify(value)));
  return [...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,"0")).join("");
}
async function proposal(db,o,auth){
  const kind=o.kind??"actual",tagKey=kind==="estimate"?"eiken_estimate":"eiken";
  const rows=await readRows(db,o.items,tagKey);
  if(rows.length!==o.items.length)throw Error("Missing or duplicate current Crossover membership");
  const byId=new Map(o.items.map(r=>[r.word_id,r]));
  const records=rows.map(row=>{
    const input=byId.get(row.word_id);
    if(!input||row.spelling!==input.spelling||row.no!==input.no||row.branch!==0)throw Error("Crossover headword or position changed: "+row.word_id);
    if(row.has_eiken&&row.before_grade!==input.grade)throw Error("Existing eiken tag conflicts: "+row.word_id);
    if(kind==="estimate"){
      if(row.has_actual)throw Error("Actual EX tag exists: "+row.word_id);
      const src=row.oxford_level?"oxford5000":"cefr_provisional";
      if(src!==input.cefr_source||(row.oxford_level||row.provisional_level)!==input.cefr)throw Error("CEFR source or level changed: "+row.word_id);
    }
    return {...input,revision:row.revision,has_eiken:row.has_eiken,before_grade:row.before_grade,has_actual:row.has_actual,actual_grade:row.actual_grade,oxford_level:row.oxford_level,provisional_level:row.provisional_level,affected_notebooks:JSON.parse(row.membership)};
  });
  const p={list_id:LIST,kind,tag_key:tagKey,source:kind==="estimate"?"Crossover CEFR 学習目安（EX未収録）":"Works 単語Ⅰ 英検EX",source_digest:o.source_digest,records};
  const affected_notebooks={};
  for(const r of records)for(const id of r.affected_notebooks)affected_notebooks[id]=(affected_notebooks[id]||0)+1;
  return {...p,affected_notebooks,changed_count:records.filter(r=>!r.has_eiken).length,proposal_hash:await digest({...p,actor:auth.actor})};
}
export async function assignCrossoverEikenTags(db,args,auth){
  if(!auth?.actor||!auth.scopes?.includes("vocab:read")||!auth.scopes?.includes("vocab:write"))throw Error("OAuth required");
  const o=validate(args),p=await proposal(db,o,auth);
  if(o.phase==="preview")return p;
  if(p.proposal_hash!==o.proposal_hash)throw Error("Proposal hash conflict; nothing saved");
  const toInsert=p.records.filter(r=>!r.has_eiken);
  if(!toInsert.length)return {updated:0,already_present:p.records.length,affected_notebooks:p.affected_notebooks};
  const guardId=crypto.randomUUID(), payload=JSON.stringify(p.records);
  // Recheck all rows and per-word revisions inside one D1 transaction. The guard
  // CHECK aborts the whole batch even on an ABA or membership/position change.
  const guard=db.prepare(`INSERT INTO crossover_audit_guard(id,valid)
    SELECT ?,CASE WHEN NOT EXISTS (
      SELECT 1 FROM json_each(?) j WHERE NOT EXISTS(
        SELECT 1 FROM words w JOIN list_items li ON li.word_id=w.id AND li.list_id='crossover-v3'
        LEFT JOIN crossover_content_revisions cr ON cr.word_id=w.id
        LEFT JOIN tags t ON t.word_id=w.id AND t.tag_key=?
        LEFT JOIN tags actual ON actual.word_id=w.id AND actual.tag_key='eiken'
        LEFT JOIN tags ox ON ox.word_id=w.id AND ox.tag_key='oxford5000'
        LEFT JOIN tags provisional ON provisional.word_id=w.id AND provisional.tag_key='cefr_provisional'
        WHERE w.id=json_extract(j.value,'$.word_id') AND w.spelling=json_extract(j.value,'$.spelling')
          AND li.no=json_extract(j.value,'$.no') AND li.branch=0
          AND COALESCE(cr.revision,0)=json_extract(j.value,'$.revision')
          AND (CASE WHEN t.word_id IS NULL THEN 0 ELSE 1 END)=json_extract(j.value,'$.has_eiken')
          AND t.tag_value IS json_extract(j.value,'$.before_grade')
          AND (CASE WHEN actual.word_id IS NULL THEN 0 ELSE 1 END)=json_extract(j.value,'$.has_actual')
          AND actual.tag_value IS json_extract(j.value,'$.actual_grade')
          AND ox.tag_value IS json_extract(j.value,'$.oxford_level')
          AND provisional.tag_value IS json_extract(j.value,'$.provisional_level')
          AND (SELECT json_group_array(ml.list_id) FROM (SELECT l.list_id FROM list_items l WHERE l.word_id=w.id ORDER BY l.list_id) ml)=json_extract(j.value,'$.affected_notebooks')
      )
    ) THEN 1 ELSE 0 END`).bind(guardId,payload,p.tag_key);
  const insert=db.prepare(`INSERT INTO tags(word_id,tag_key,tag_value)
    SELECT json_extract(value,'$.word_id'),?,json_extract(value,'$.grade') FROM json_each(?)`).bind(p.tag_key,JSON.stringify(toInsert));
  const log=db.prepare("INSERT INTO mcp_audit_log(actor,action,target_type,target_id,details) VALUES(?,?,'notebook',?,?)")
    .bind(auth.actor,p.kind==="estimate"?ESTIMATE_ACTION:ACTION,LIST,JSON.stringify(p));
  let result;
  try{result=await db.batch([guard,insert,log,db.prepare("DELETE FROM crossover_audit_guard WHERE id=?").bind(guardId)])}
  catch(e){if(/CHECK constraint failed/i.test(String(e?.message)))throw Error("Revision, tag or membership conflict; nothing saved");throw e}
  const saved=await readRows(db,o.items,p.tag_key);
  const byId=new Map(p.records.map(r=>[r.word_id,r]));
  if(saved.length!==p.records.length||saved.some(r=>{const b=byId.get(r.word_id);return !b||r.spelling!==b.spelling||r.no!==b.no||r.branch!==0||r.before_grade!==b.grade||(p.kind==="estimate"&&r.has_actual)||r.revision!==b.revision+(b.has_eiken?0:1)||r.membership!==JSON.stringify(b.affected_notebooks);}))
    throw Error("Saved batch needs reconciliation before retry");
  return {updated:toInsert.length,already_present:p.records.length-toInsert.length,change_id:result[2].meta.last_row_id,
    affected_notebooks:p.affected_notebooks,verified: saved.length};
}
