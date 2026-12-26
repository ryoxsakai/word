import { reviewReplacement } from "./crossover-reference-review.js";
import { validateMarkup } from "../../public/shared/markup.js";
import { MCP_READ_SCOPE, MCP_WRITE_SCOPE } from "./mcp-oauth.js";

const LIST_ID = "crossover-v3";
const ACTION = "apply_crossover_content_change";
const own = (o,k) => Object.hasOwn(o,k);
const text = (maxLength, minLength=0) => ({type:"string",maxLength,minLength});
const bool = {type:"boolean"};
const revision = {type:"integer",minimum:0};
const stringOrNull = max => ({anyOf:[text(max),{type:"null"}]});
const badgeFields = ["ergative","pronunciation_caution","accent_caution","polysemous_caution",
  "spelling_caution","conjugation_caution","usage_caution"];
const FIELDS = {
  word:{ pronunciation:text(500,1), notes:stringOrNull(5000), etymology:stringOrNull(5000),
    synonyms:stringOrNull(2000),antonyms:stringOrNull(2000),related_words:stringOrNull(2000),
    irregular_forms:stringOrNull(1000), ...Object.fromEntries(badgeFields.map(f=>[f,bool])) },
  sense:{meaning:text(1000,1),pos:text(50,1),pronunciation:stringOrNull(500)},
  derivative:{word:text(200,1),pos:text(50,1),meaning:text(1000,1)},
  phrase:{sentence:text(2000,1),translation:text(2000,1)},
};
const tables={word:"words",sense:"senses",derivative:"derivatives",phrase:"examples"};
const childArrays={sense:"senses",derivative:"derivatives",phrase:"phrases"};
const schemaPatch={type:"object",additionalProperties:false,required:["scope","field","value"],properties:{
  scope:{type:"string",enum:Object.keys(FIELDS)}, row_id:{type:"integer",minimum:1},
  field:{type:"string",enum:[...new Set(Object.values(FIELDS).flatMap(Object.keys))]},
  value:{anyOf:[text(5000),{type:"boolean"},{type:"null"}]}
}};
const CURRENT_ONLY = "current_only";
const SHARED_OBJECTIVE = "shared_objective";
const SHARED_FIELDS = {
  word:["pronunciation"], sense:["meaning","pronunciation"],
  derivative:["meaning"], phrase:["translation"],
};
const evidenceSchema={type:"object",additionalProperties:false,required:["kind","source","finding"],properties:{
  kind:{type:"string",enum:["dictionary","exam_source","verified_typo"]},
  source:text(500,1),finding:text(500,1)
}};
const requiredArgs=["word_id","expected_revision","patches","reason"];
const argsFields={word_id:text(200,1),expected_revision:revision,
  patches:{type:"array",minItems:1,maxItems:5,items:schemaPatch},
  reason:text(300,1),mode:{type:"string",enum:[CURRENT_ONLY,SHARED_OBJECTIVE]},
  evidence:evidenceSchema};
function tool(name,description,properties,required,write=false) {
  return {name,description,inputSchema:{type:"object",additionalProperties:false,properties,required},
    securitySchemes:[{type:"oauth2",scopes:write?[MCP_READ_SCOPE,MCP_WRITE_SCOPE]:[MCP_READ_SCOPE]}],
    annotations:{readOnlyHint:!write,destructiveHint:false,openWorldHint:false}};
}
export const CROSSOVER_CONTENT_READ_TOOLS=[
  tool("preview_crossover_content_change","現行Crossoverの既存1語・既存行IDを指定し、最大5項目の差分、影響単語帳のstable ID・掲載位置、音声保留、revision・proposal_hashを提示。既定は現行専用で共有語を拒否。共有語の確実な発音・訳の訂正のみ mode=shared_objective と根拠 evidence(kind/source/finding) を明示してプレビュー。追加・削除・移動・配列置換なし。本人承認前の書込なし。",argsFields,requiredArgs),
  tool("list_crossover_content_history","指定単語の専用差分変更履歴（変更前後値・stable ID・revision・影響単語帳・音声保留）を取得。",{
    word_id:argsFields.word_id,before_change_id:{type:"integer",minimum:1},limit:{type:"integer",minimum:1,maximum:20}
  },["word_id"])
];
export const CROSSOVER_CONTENT_WRITE_TOOLS=[
  tool("apply_crossover_content_change","本人承認範囲の差分のみ、プレビューと同一の引数・proposal_hash・confirm=trueで既存1語に保存。共有訂正は mode=shared_objective、evidence、confirm_shared=true が必須。影響単語帳・旧値・revisionの競合や再送は拒否。音声生成・外部APIを呼ばない。主IPAは旧音声を非表示・自動再生成を保留。履歴・再取得確認付き。",{
    ...argsFields,proposal_hash:text(64,64),confirm:bool,confirm_shared:bool
  },[...requiredArgs,"proposal_hash","confirm"],true)
];
const defs=[...CROSSOVER_CONTENT_READ_TOOLS,...CROSSOVER_CONTENT_WRITE_TOOLS];
export const isCrossoverContentTool=name=>defs.some(t=>t.name===name);
function validate(value,s,path="arguments"){
  if(s.anyOf){if(!s.anyOf.some(x=>{try{validate(value,x,path);return true}catch{return false}}))throw Error("Invalid "+path);return}
  if(s.type==="null"){if(value!==null)throw Error("Invalid "+path);return}
  if(s.type==="object"){
    if(!value||typeof value!=="object"||Array.isArray(value))throw Error("Invalid "+path);
    for(const k of s.required||[])if(!own(value,k))throw Error("Missing "+path+"."+k);
    for(const [k,v] of Object.entries(value)){if(!own(s.properties,k))throw Error("Unknown argument: "+path+"."+k);validate(v,s.properties[k],path+"."+k)}
  }else if(s.type==="array"){
    if(!Array.isArray(value)||value.length<s.minItems||value.length>s.maxItems)throw Error("Invalid "+path);
    value.forEach((v,i)=>validate(v,s.items,path+"["+i+"]"));
  }else if(s.type==="string"){
    if(typeof value!=="string"||value.length<(s.minLength??0)||value.length>(s.maxLength??Infinity)||((s.minLength??0)>0&&!value.trim()))throw Error("Invalid "+path);
  }else if(s.type==="integer"){
    if(!Number.isSafeInteger(value)||value<(s.minimum??-Infinity)||value>(s.maximum??Infinity))throw Error("Invalid "+path);
  }else if(s.type==="boolean"&&typeof value!=="boolean")throw Error("Invalid "+path);
  if(s.enum&&!s.enum.includes(value))throw Error("Invalid "+path);
}
const json=s=>JSON.parse(s||"[]");
async function current(db,id){
  const row=await db.prepare(`SELECT w.id,w.spelling,w.audio_url,${Object.keys(FIELDS.word).map(f=>"w."+f).join(",")},
    COALESCE((SELECT revision FROM crossover_content_revisions WHERE word_id=w.id),0) AS revision,
    (SELECT json_group_array(json_object('list_id',x.id,'name',x.name,'no',x.no,'branch',x.branch,'section_id',x.section_id,'label_id',x.label_id))
      FROM (SELECT l.id,l.name,li.no,li.branch,li.section_id,li.label_id FROM list_items li JOIN lists l ON l.id=li.list_id WHERE li.word_id=w.id ORDER BY l.id) x) AS memberships,
    (SELECT json_group_array(json_object('id',x.id,'pos',x.pos,'meaning',x.meaning,'pronunciation',x.pronunciation))
      FROM (SELECT * FROM senses WHERE word_id=w.id ORDER BY sort_order,id) x) AS senses,
    (SELECT json_group_array(json_object('id',x.id,'word',x.word,'pos',x.pos,'meaning',x.meaning))
      FROM (SELECT * FROM derivatives WHERE word_id=w.id ORDER BY sort_order,id) x) AS derivatives,
    (SELECT json_group_array(json_object('id',x.id,'sentence',x.sentence,'translation',x.translation,'type',x.type))
      FROM (SELECT * FROM examples WHERE word_id=w.id ORDER BY sort_order,id) x) AS phrases,
    EXISTS(SELECT 1 FROM crossover_audio_holds WHERE word_id=w.id) AS audio_held,
    (SELECT reason FROM crossover_audio_holds WHERE word_id=w.id) AS audio_hold_reason,
    (SELECT status FROM word_audio_jobs WHERE word_id=w.id AND variant_key='primary') AS audio_job,
    EXISTS(SELECT 1 FROM word_audio WHERE word_id=w.id AND variant_key='primary' AND is_stale=0) AS audio_current
    FROM words w WHERE w.id=?`).bind(id).first();
  if(!row)throw Error("Word not found");
  for(const k of ["memberships","senses","derivatives","phrases"])row[k]=json(row[k]);
  if(!row.memberships.some(m=>m.list_id===LIST_ID))throw Error("Word is not in current Crossover");
  return row;
}
function correctionMode(row,args){
  const mode=args.mode??CURRENT_ONLY;
  const shared=row.memberships.length!==1;
  if(mode===CURRENT_ONLY){
    if(shared)throw Error("Shared word master entry; changes could affect another notebook");
    if(own(args,"evidence"))throw Error("Shared objective evidence requires mode=shared_objective");
    return {mode,evidence:null};
  }
  if(!shared)throw Error("Shared objective mode requires an actually shared current Crossover word");
  if(!args.evidence)throw Error("Shared objective correction requires evidence");
  // This is an explicit, bounded caller assertion, not an automatic
  // dictionary verifier. A source and a specific finding are recorded.
  return {mode,evidence:{kind:args.evidence.kind,source:args.evidence.source.trim(),finding:args.evidence.finding.trim()}};
}
function valueFor(row,patch) {
  const target=patch.scope==="word"?row:row[childArrays[patch.scope]].find(x=>x.id===patch.row_id);
  if(!target)throw Error("Stable row ID not found for this word");
  return patch.scope==="word"&&badgeFields.includes(patch.field)?!!target[patch.field]:target[patch.field];
}
async function hash(value){
  const buf=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(JSON.stringify(value)));
  return [...new Uint8Array(buf)].map(x=>x.toString(16).padStart(2,"0")).join("");
}
async function proposal(db,args,auth){
  const row=await current(db,args.word_id);
  const {mode,evidence}=correctionMode(row,args);
  if(row.revision!==args.expected_revision)throw Error("Revision conflict; audit the word again");
  const diffs=[],seen=new Set();
  for(const patch of args.patches){
    const {scope,field,row_id,value}=patch;
    if(!own(FIELDS,scope)||!own(FIELDS[scope],field))throw Error("Field not allowed for scope");
    if((scope==="word"&&own(patch,"row_id"))||(scope!=="word"&&!own(patch,"row_id")))throw Error("Stable row ID required only for child fields");
    if(mode===SHARED_OBJECTIVE&&!SHARED_FIELDS[scope].includes(field))throw Error("Shared objective mode permits only existing pronunciation and meaning/translation corrections");
    validate(value,FIELDS[scope][field],"patch.value");
    if(scope==="word"&&["notes","etymology","synonyms","antonyms","related_words","irregular_forms"].includes(field)&&value!==null&&!validateMarkup(value).valid)throw Error("Invalid markup; correct the tags first");
    const key=[scope,row_id??null,field].join(":");
    if(seen.has(key))throw Error("Duplicate field patch");seen.add(key);
    const before=valueFor(row,patch);
    if(mode===SHARED_OBJECTIVE&&(typeof before!=="string"||!before.trim()||typeof value!=="string"||!value.trim()))throw Error("Shared objective mode cannot add missing content or clear a value");
    if(before===value)throw Error("No change in "+key);
    diffs.push({scope,row_id:row_id??null,field,before,after:value});
  }
  const getAfter=f=>diffs.find(d=>d.scope==="word"&&d.field===f)?.after??row[f];
  if(diffs.some(d=>d.scope==="word"&&["conjugation_caution","irregular_forms"].includes(d.field))){
    const forms=diffs.find(d=>d.scope==="word"&&d.field==="irregular_forms");
    const val=forms?forms.after:row.irregular_forms;
    if(Boolean(getAfter("conjugation_caution"))!==Boolean(String(val??"").trim()))throw Error("Conjugation badge and irregular forms must agree");
  }
  const ipa=diffs.some(d=>d.scope==="word"&&d.field==="pronunciation");
  if(ipa&&row.audio_job==="processing")throw Error("Audio job processing; wait for it to finish before IPA correction");
  const audio=ipa?{automatic_generation:"held",current_audio_hidden:!!row.audio_current||!!row.audio_url,previous_hold:!!row.audio_held,previous_hold_reason:row.audio_hold_reason??null,
    previous_job:row.audio_job??null,primary_audio_not_deleted:true,external_api_called:false}:null;
  // Editing a phrase/derivative spelling may invalidate a rendered alias.
  // Reuse the existing bounded reference scan conservatively: if any incoming
  // link targets this word (or an own alias is mentioned elsewhere), defer to
  // a dedicated reference-preserving edit. Never silently repair other words.
  const aliasDiffs=diffs.filter(d=>(d.scope==="phrase"&&d.field==="sentence")||(d.scope==="derivative"&&d.field==="word"));
  let alias_review=null;
  if(aliasDiffs.length){
    const membershipBefore=(await db.prepare("SELECT revision FROM crossover_membership_revision WHERE id=1").first()).revision;
    const review=await reviewReplacement(db,row.id,row.id);
    const membership_revision=(await db.prepare("SELECT revision FROM crossover_membership_revision WHERE id=1").first()).revision;
    if(membership_revision!==membershipBefore)throw Error("Reference membership changed; preview again");
    const ownFields=[...Object.keys(FIELDS.word).map(field=>({scope:"word",row_id:null,field,value:row[field]})),
      ...Object.entries(childArrays).flatMap(([scope,array])=>row[array].flatMap(x=>Object.keys(FIELDS[scope]).map(field=>({scope,row_id:x.id,field,value:x[field]}))))];
    const own_mentions=ownFields.filter(f=>aliasDiffs.some(d=>!(f.scope===d.scope&&f.row_id===d.row_id&&f.field===d.field)&&
      typeof f.value==="string"&&String(d.before??"").trim()&&f.value.toLowerCase().includes(String(d.before).toLowerCase())))
      .map(({value,...f})=>f);
    alias_review={reference_revision:review.reference_revision,membership_revision,truncated:review.truncated,
      incoming_references:review.references,own_mentions,eligible:!review.truncated&&!review.references.length&&!own_mentions.length};
  }
  const payload={list_id:LIST_ID,word_id:row.id,spelling:row.spelling,before_revision:row.revision,
    mode,evidence,affected_notebooks:row.memberships,diffs,reason:args.reason.trim(),audio,alias_review};
  return {...payload,proposal_hash:await hash({...payload,actor:auth.actor})};
}
const guardSql="INSERT INTO crossover_audit_guard(id,valid) VALUES (?, CASE WHEN changes()=1 THEN 1 ELSE 0 END)";
const dbval=v=>typeof v==="boolean"?Number(v):v;
async function apply(db,args,auth){
  if(args.confirm!==true)throw Error("Explicit confirmation required");
  const shared=args.mode===SHARED_OBJECTIVE;
  if(shared&&args.confirm_shared!==true)throw Error("Explicit shared correction confirmation required");
  if(!shared&&own(args,"confirm_shared"))throw Error("Shared confirmation requires mode=shared_objective");
  if(!/^[a-f0-9]{64}$/.test(args.proposal_hash))throw Error("Invalid proposal_hash");
  const p=await proposal(db,args,auth);
  if(p.proposal_hash!==args.proposal_hash)throw Error("Proposal hash conflict; review the preview again");
  if(p.alias_review&&!p.alias_review.eligible)throw Error("Alias has incoming references or incomplete scan; separate reference-preserving correction required");
  // Atomic transaction: verify the exact word revision and exact membership
  // snapshot, including list IDs, names and placement; the current-only
  // path independently checks exclusivity. Membership row ABA is covered by
  // the per-word revision triggers, including writes in other notebooks.
  // Then verify each stable row and prior field value. Each no-op rolls
  // back via the CHECK guard. Triggers cover alternate edits and ABA.
  const statements=[],guards=[];
  const addGuard=sql=>{const id=crypto.randomUUID();guards.push(id);statements.push(sql(id))};
  addGuard(id=>db.prepare(`INSERT INTO crossover_audit_guard(id,valid) VALUES (?,CASE WHEN EXISTS(
    SELECT 1 FROM words w WHERE w.id=? AND w.spelling=? AND COALESCE((SELECT revision FROM crossover_content_revisions WHERE word_id=w.id),0)=?
      AND EXISTS(SELECT 1 FROM list_items WHERE word_id=w.id AND list_id=?)
      AND (?=1 OR NOT EXISTS(SELECT 1 FROM list_items WHERE word_id=w.id AND list_id<>?))
      AND (SELECT COUNT(*) FROM list_items WHERE word_id=w.id)=?
      AND NOT EXISTS(SELECT 1 FROM list_items li LEFT JOIN lists l ON l.id=li.list_id
        WHERE li.word_id=w.id AND NOT EXISTS(
          SELECT 1 FROM json_each(?) j WHERE
            li.list_id IS json_extract(j.value,'$.list_id') AND l.name IS json_extract(j.value,'$.name')
            AND li.no IS json_extract(j.value,'$.no') AND li.branch IS json_extract(j.value,'$.branch')
            AND li.section_id IS json_extract(j.value,'$.section_id') AND li.label_id IS json_extract(j.value,'$.label_id')
        ))
      AND (?=0 OR NOT EXISTS(SELECT 1 FROM word_audio_jobs WHERE word_id=w.id AND variant_key='primary' AND status='processing'))
      AND (? IS NULL OR (SELECT revision FROM crossover_reference_revision WHERE id=1)=?)
      AND (? IS NULL OR (SELECT revision FROM crossover_membership_revision WHERE id=1)=?)
    ) THEN 1 ELSE 0 END)`).bind(id,p.word_id,p.spelling,p.before_revision,LIST_ID,shared?1:0,LIST_ID,
      p.affected_notebooks.length,JSON.stringify(p.affected_notebooks),p.audio?1:0,
      p.alias_review?.reference_revision??null,p.alias_review?.reference_revision??null,p.alias_review?.membership_revision??null,p.alias_review?.membership_revision??null));
  if(p.audio){
    statements.push(db.prepare("INSERT INTO crossover_audio_holds(word_id,reason) VALUES (?,?) ON CONFLICT(word_id) DO UPDATE SET reason=excluded.reason").bind(p.word_id,p.reason));
    // An existing pending/retry job cannot be claimed after this transaction.
    statements.push(db.prepare("DELETE FROM word_audio_jobs WHERE word_id=? AND variant_key='primary' AND status<>'processing'").bind(p.word_id));
  }
  for(const d of p.diffs){
    const table=tables[d.scope]; // all identifiers validated against fixed allowlist above
    const where=d.scope==="word"?"id=?":"id=? AND word_id=?";
    const ids=d.scope==="word"?[p.word_id]:[d.row_id,p.word_id];
    statements.push(db.prepare(`UPDATE ${table} SET ${d.field}=?${d.scope==="word"?",updated_at=datetime('now')":""} WHERE ${where} AND ${d.field} IS ?`).bind(dbval(d.after),...ids,dbval(d.before)));
    addGuard(id=>db.prepare(guardSql).bind(id));
  }
  if(p.audio)addGuard(id=>db.prepare(`INSERT INTO crossover_audit_guard(id,valid) VALUES (?,CASE WHEN
    EXISTS(SELECT 1 FROM crossover_audio_holds WHERE word_id=?)
    AND NOT EXISTS(SELECT 1 FROM word_audio_jobs WHERE word_id=? AND variant_key='primary')
    AND NOT EXISTS(SELECT 1 FROM word_audio WHERE word_id=? AND variant_key='primary' AND is_stale=0)
    AND EXISTS(SELECT 1 FROM words WHERE id=? AND audio_url IS NULL)
    THEN 1 ELSE 0 END)`).bind(id,p.word_id,p.word_id,p.word_id,p.word_id));
  const logIndex=statements.length;
  statements.push(db.prepare(`INSERT INTO mcp_audit_log(actor,action,target_type,target_id,details)
    VALUES (?,?,'word',?,json_set(?,'$.after_revision',(SELECT revision FROM crossover_content_revisions WHERE word_id=?)))`)
    .bind(auth.actor,ACTION,p.word_id,JSON.stringify(p),p.word_id));
  statements.push(db.prepare("DELETE FROM crossover_audit_guard WHERE id IN ("+guards.map(()=>"?").join(",")+")").bind(...guards));
  let results;
  try{results=await db.batch(statements)}
  catch(error){if(/CHECK constraint failed/i.test(String(error?.message)))throw Error("Revision, membership or row conflict; nothing saved");throw error}
  const change_id=results[logIndex].meta.last_row_id;
  const log=await db.prepare("SELECT details FROM mcp_audit_log WHERE id=? AND action=? AND target_id=?").bind(change_id,ACTION,p.word_id).first();
  if(!log)throw Error("Saved change history unavailable; reconcile before retrying");
  const saved=await current(db,p.word_id),history=JSON.parse(log.details);
  if(saved.revision!==history.after_revision||JSON.stringify(saved.memberships)!==JSON.stringify(p.affected_notebooks)||
    p.diffs.some(d=>valueFor(saved,d)!==d.after)||
    (p.audio&&(!saved.audio_held||saved.audio_job!==null||saved.audio_current||saved.audio_url!==null)))throw Error("Word changed again after commit; reconcile via history before retrying");
  return {updated:true,word_id:p.word_id,change_id,revision:saved.revision,
    before_revision:p.before_revision,mode:p.mode,evidence:p.evidence,diffs:p.diffs,affected_notebooks:p.affected_notebooks,audio:p.audio,alias_review:p.alias_review};
}
async function listHistory(db,args){
  const limit=args.limit??10;
  const r=await db.prepare("SELECT id,actor,details,created_at FROM mcp_audit_log WHERE action=? AND target_type='word' AND target_id=? AND id<? ORDER BY id DESC LIMIT ?")
    .bind(ACTION,args.word_id,args.before_change_id??Number.MAX_SAFE_INTEGER,limit+1).all();
  const changes=r.results.slice(0,limit).map(x=>({change_id:x.id,actor:x.actor,created_at:x.created_at,...JSON.parse(x.details)}));
  return {word_id:args.word_id,changes,next_before_change_id:r.results.length>limit?changes.at(-1).change_id:null};
}
export async function callCrossoverContent(name,args,db,auth){
  const def=defs.find(t=>t.name===name);
  if(!def||!auth?.actor||!def.securitySchemes[0].scopes.every(s=>auth.scopes?.includes(s)))throw Error("OAuth required");
  validate(args,def.inputSchema);
  if(name==="preview_crossover_content_change")return proposal(db,args,auth);
  if(name==="apply_crossover_content_change")return apply(db,args,auth);
  return listHistory(db,args);
}
