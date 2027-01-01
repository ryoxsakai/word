import { reviewReplacement } from "./crossover-reference-review.js";
import { validateMarkup,renderMarkup,renderWordListMarkup,createMemoRenderer,parseWordListItems } from "../../public/shared/markup.js";
import { chapterContext } from "../../public/viewer/static-chapter.js";
import { readIdiomIndex } from "./idioms.js";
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
const SHARED_EDITORIAL = "shared_editorial";
const SHARED_FIELDS = {
  word:["pronunciation"], sense:["meaning","pronunciation"],
  derivative:["meaning"], phrase:["translation"],
};
// Editorial refinement is a different, explicit mode; it cannot modify IPA
// or change aliases through the simple field patch path.
const EDITORIAL_FIELDS = {
  word:Object.keys(FIELDS.word).filter(f=>f!=="pronunciation"),
  sense:["meaning","pos"], derivative:["meaning","pos"], phrase:["translation"],
};
const phraseChangeSchema={type:"object",additionalProperties:false,required:["operation"],properties:{
  operation:{type:"string",enum:["add","remove","replace"]},
  row_id:{type:"integer",minimum:1},
  sentence:text(2000,1),translation:text(2000,1),
  position:{type:"string",enum:["first","last"]}
}};
const evidenceSchema={type:"object",additionalProperties:false,required:["kind","source","finding"],properties:{
  kind:{type:"string",enum:["dictionary","exam_source","verified_typo","editorial_review"]},
  source:text(500,1),finding:text(500,1)
}};
const requiredArgs=["word_id","expected_revision","patches","reason"];
const argsFields={word_id:text(200,1),expected_revision:revision,
  patches:{type:"array",minItems:0,maxItems:5,items:schemaPatch},
  phrase_changes:{type:"array",minItems:1,maxItems:5,items:phraseChangeSchema},
  phrase_order:{type:"array",minItems:2,maxItems:40,uniqueItems:true,items:{type:"integer",minimum:1}},
  reason:text(300,1),mode:{type:"string",enum:[CURRENT_ONLY,SHARED_OBJECTIVE,SHARED_EDITORIAL]},
  evidence:evidenceSchema};
function tool(name,description,properties,required,write=false) {
  return {name,description,inputSchema:{type:"object",additionalProperties:false,properties,required},
    securitySchemes:[{type:"oauth2",scopes:write?[MCP_READ_SCOPE,MCP_WRITE_SCOPE]:[MCP_READ_SCOPE]}],
    annotations:{readOnlyHint:!write,destructiveHint:false,openWorldHint:false}};
}
export const CROSSOVER_CONTENT_READ_TOOLS=[
  tool("preview_crossover_content_change","現行Crossoverの既存1語・既存行IDを指定し、最大5項目の差分、影響単語帳のstable ID・掲載位置、音声保留、revision・proposal_hashを提示。既定は現行専用で共有語を拒否。共有語の客観訂正は mode=shared_objective と根拠、本人承認済み教材最適化は mode=shared_editorial と evidence.kind=editorial_review を明示。後者はIPA・見出し語削除・所属変更不可。既存欄の編集、または独立した phrase_changes（追加/削除/置換、既存ID・全列差分と参照安全性確認）を計5件以内でプレビュー。順序だけの変更は mode=shared_editorial、patches=[]、全既存type=phrase行のIDを希望順に並べた phrase_order（2〜40行、他変更との併用不可）を指定。行ID・英文・訳・type・answer・非フレーズ行を維持。配列データ置換なし。本人承認前の書込なし。",argsFields,requiredArgs),
  tool("list_crossover_content_history","指定単語の専用差分変更履歴（変更前後値・stable ID・revision・影響単語帳・音声保留）を取得。",{
    word_id:argsFields.word_id,before_change_id:{type:"integer",minimum:1},limit:{type:"integer",minimum:1,maximum:20}
  },["word_id"])
];
export const CROSSOVER_CONTENT_WRITE_TOOLS=[
  tool("apply_crossover_content_change","本人承認範囲の差分のみ、プレビューと同一の引数・proposal_hash・confirm=trueで既存1語に保存。共有編集は mode=shared_objective または shared_editorial、evidence、confirm_shared=true が必須。教材編集は明示差分と参照保護付き、IPA・所属変更・見出し語削除不可。phrase_orderはプレビュー済みの全既存フレーズ行IDの順列のみを変更し、履歴に前後の行を記録。影響単語帳・旧値・revisionの競合や再送は拒否。音声生成・外部APIを呼ばない。主IPAは旧音声を非表示・自動再生成を保留。履歴・再取得確認付き。",{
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
    (SELECT json_group_array(json_object('id',x.id,'sentence',x.sentence,'translation',x.translation,'type',x.type,'answer',x.answer,'sort_order',x.sort_order))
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
    if(own(args,"evidence"))throw Error("Shared evidence requires explicit shared mode");
    return {mode,evidence:null};
  }
  if(mode===SHARED_OBJECTIVE&&!shared)throw Error("Shared objective mode requires an actually shared current Crossover word");
  if(!args.evidence)throw Error("Shared correction requires evidence");
  if(mode===SHARED_OBJECTIVE&&args.evidence.kind==="editorial_review")throw Error("Shared objective correction requires objective evidence");
  if(mode===SHARED_EDITORIAL&&args.evidence.kind!=="editorial_review")throw Error("Shared editorial mode requires editorial_review evidence");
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
const plainAlias=s=>typeof s==="string"&&s===s.trim()&&/^[ -~’]+$/u.test(s)&&!/[#|<>]/.test(s)&&!!s.trim()&&validateMarkup(s).valid&&!validateMarkup(s).hasLegacy&&!/\[(?:\/?(?:ref|bold|italic|highlight|nolink|ipa)(?:\s|\/|\]))/i.test(s);
const aliasKey=s=>String(s??"").trim().toLowerCase();
const refRevision=async db=>(await db.prepare("SELECT revision FROM crossover_reference_revision WHERE id=1").first()).revision;
function buildPhrasePlan(row,args){
  const plan=[],seen=new Set(),result=row.phrases.map(p=>({...p}));
  let lower=Math.min(0,...result.map(p=>p.sort_order)),upper=Math.max(-1,...result.map(p=>p.sort_order));
  for(const change of args.phrase_changes??[]){
    const {operation,row_id,sentence,translation,position}=change;
    const add=operation==="add",remove=operation==="remove";
    if((add&&own(change,"row_id"))||(!add&&!own(change,"row_id")))throw Error("Phrase row ID required only for existing rows");
    if(!add&&own(change,"position"))throw Error("Existing phrase position is preserved");
    if(remove&&(own(change,"sentence")||own(change,"translation")))throw Error("Remove by stable phrase row ID only");
    if(!remove&&(!plainAlias(sentence)||typeof translation!=="string"||!translation.trim()||!validateMarkup(translation).valid))throw Error("Phrase sentence must be plain, single-line ASCII English (curly apostrophe allowed); provide valid translation");
    if(!add&&seen.has(row_id))throw Error("Duplicate phrase row operation");
    if(!add)seen.add(row_id);
    const index=add?-1:result.findIndex(p=>p.id===row_id);
    const before=add?null:result[index];
    if(!add&&(!before||before.type!=="phrase"))throw Error("Stable phrase row ID not found for this word");
    if(before&&(!plainAlias(before.sentence)||String(before.answer??"").trim()))throw Error("Phrase has special markup or legacy answer; separate preservation review required");
    if(operation==="replace"&&before.sentence===sentence&&before.translation===translation)throw Error("No change in phrase row");
    const after=remove?null:{id:add?null:before.id,sentence,translation,type:"phrase",answer:add?null:before.answer,sort_order:add?(position==="first"?--lower:++upper):before.sort_order};
    if(after&&!Number.isSafeInteger(after.sort_order))throw Error("Phrase sort order out of bounds");
    if(add)result.push(after);else if(remove)result.splice(index,1);else result[index]=after;
    plan.push({operation,row_id:add?null:row_id,before,after});
  }
  const aliasChanged=plan.filter(x=>aliasKey(x.before?.sentence)!==aliasKey(x.after?.sentence));
  const added=aliasChanged.filter(x=>x.after).map(x=>aliasKey(x.after.sentence));
  for(const key of added)if(result.filter(p=>aliasKey(p.sentence)===key).length!==1)throw Error("Duplicate phrase alias in this word");
  // A phrase row may not simultaneously be edited via the field-patch path.
  for(const patch of args.patches)if(patch.scope==="phrase"&&seen.has(patch.row_id))throw Error("Phrase row cannot have both field and phrase operations");
  return plan;
}
// A reorder is a permutation of existing phrase rows, never a replacement
// of their IDs/content. Non-phrase rows remain in the same ordered slots.
function buildPhraseOrder(row, order){
  const before=row.phrases;
  const phrases=before.filter(p=>p.type==="phrase");
  const byId=new Map(phrases.map(p=>[p.id,p]));
  if(order.length!==phrases.length||new Set(order).size!==order.length||order.some(id=>!byId.has(id)))
    throw Error("Phrase order must be an exact permutation of all existing phrase row IDs");
  if(order.every((id,i)=>id===phrases[i].id))throw Error("No change in phrase order");
  if(before.some(p=>!Number.isSafeInteger(p.sort_order)))throw Error("Phrase sort order out of bounds");
  let next=0;
  const expected=before.map(p=>p.type==="phrase"?order[next++]:p.id);
  next=0;
  let after=before.map(p=>p.type==="phrase"?{...byId.get(order[next++]),sort_order:p.sort_order}:{...p});
  const sorted=rows=>[...rows].sort((a,b)=>a.sort_order-b.sort_order||a.id-b.id);
  const matches=rows=>sorted(rows).every((p,i)=>p.id===expected[i]);
  // Tied old ranks can prevent a permutation. If every row is a phrase,
  // assigning contiguous phrase ranks is safe. Never move non-phrase rows
  // or silently alter their rank to resolve ambiguous legacy interleaving.
  if(!matches(after)){
    if(phrases.length!==before.length)throw Error("Ambiguous mixed example ranks; separate preservation review required");
    after=order.map((id,i)=>({...byId.get(id),sort_order:i}));
  }
  return {before_ids:phrases.map(p=>p.id),after_ids:[...order],
    before_rows:before,after_rows:sorted(after)};
}
// Only rendered references are protected from changing destination. Plain text,
// duplicate declarations in an independent idiom mode or other word, and a
// newly resolved previously missing reference are not a reason to reject an
// addition. Resolve each eligible field in the actual affected notebook before
// and after the proposed phrase rows using the viewer's own resolver; preserve
// existing stable IDs, authorization, revision and transaction guards.
const structuralFields=new Set(["synonyms","antonyms","related_words"]);
const renderedFields=new Set(["notes","etymology","irregular_forms","synonyms","antonyms","related_words",
  "sense.meaning","derivative.meaning","phrase.sentence","phrase.translation","phrase.answer"]);
function resolvedTargets(row,context){
  const hits=new Map();
  const resolve=target=>{
    const hit=context.resolveRef(target);
    hits.set(target,hit?.found?{type:hit.type==="idiom"?"idiom":"word",id:hit.id}:null);
    return hit;
  };
  if(row.field==="notes")createMemoRenderer({resolve})(row.value);
  else if(structuralFields.has(row.field))renderWordListMarkup(row.value,{resolve});
  else renderMarkup(row.value,{resolve});
  return hits;
}
async function notebookPhraseContexts(db,listId,wordId,plan){
  const [index,idioms]=await Promise.all([
    db.prepare(`SELECT w.id,w.spelling,li.branch,li.no,
      (SELECT json_group_array(word) FROM derivatives WHERE word_id=w.id) AS derivatives,
      (SELECT json_group_array(sentence) FROM examples WHERE word_id=w.id AND type='phrase') AS phrases
      FROM list_items li JOIN words w ON w.id=li.word_id
      LEFT JOIN sections s ON s.id=li.section_id LEFT JOIN chapters c ON c.id=s.chapter_id
      LEFT JOIN section_labels sl ON sl.id=li.label_id WHERE li.list_id=?
      ORDER BY COALESCE(c.sort_order,-1),COALESCE(s.sort_order,-1),COALESCE(sl.sort_order,-1),li.no,li.branch`).bind(listId).all(),
    readIdiomIndex(db,listId)
  ]);
  const words=index.results.map(r=>({...r,seqNo:String(r.no),derivatives:json(r.derivatives),phrases:json(r.phrases)}));
  const after=words.map(w=>{
    if(w.id!==wordId)return w;
    const phrases=[...w.phrases];
    for(const c of plan){
      if(c.before){const i=phrases.indexOf(c.before.sentence);if(i>=0)phrases.splice(i,1);}
      if(c.after)phrases.push(c.after.sentence);
    }
    return {...w,phrases};
  });
  return {before:chapterContext({words},idioms),after:chapterContext({words:after},idioms),
    wordIds:new Set(words.map(w=>w.id)),idiomIds:new Set(idioms.entries.filter(e=>!e.hidden).map(e=>e.key))};
}
async function editorialPhraseReferenceReview(db,row,plan){
  const changed=plan.filter(x=>aliasKey(x.before?.sentence)!==aliasKey(x.after?.sentence));
  if(!changed.length)return null;
  const terms=[...new Set(changed.flatMap(x=>[x.before?.sentence,x.after?.sentence]).filter(Boolean).map(aliasKey))].sort();
  const changedIds=changed.filter(x=>x.before).map(x=>x.before.id);
  const reference_revision=await refRevision(db);
  const wordsQuery=await db.prepare(`WITH sources(owner_type,owner_id,row_id,field,value) AS (
    SELECT 'word',w.id,NULL,f.key,f.value FROM words w,
      json_each(json_object('spelling',w.spelling,'notes',w.notes,'etymology',w.etymology,'irregular_forms',w.irregular_forms,
        'synonyms',w.synonyms,'antonyms',w.antonyms,'related_words',w.related_words)) f
    UNION ALL SELECT 'word',s.word_id,s.id,'sense.meaning',s.meaning FROM senses s
    UNION ALL SELECT 'word',d.word_id,d.id,f.key,f.value FROM derivatives d,
      json_each(json_object('derivative.word',d.word,'derivative.meaning',d.meaning)) f
    UNION ALL SELECT 'word',e.word_id,e.id,f.key,f.value FROM examples e,
      json_each(json_object('phrase.sentence',e.sentence,'phrase.translation',e.translation,'phrase.answer',e.answer)) f
      WHERE NOT(e.word_id=?1 AND e.id IN (SELECT value FROM json_each(?2)))
  )
  SELECT * FROM sources WHERE value IS NOT NULL AND (
    field IN ('synonyms','antonyms','related_words') OR instr(value,'[')>0 OR instr(value,'#')>0
    OR (field IN ('spelling','derivative.word','phrase.sentence','phrase') AND lower(trim(value)) IN (SELECT value FROM json_each(?3)))
  ) AND EXISTS(SELECT 1 FROM json_each(?3) t WHERE (instr(lower(sources.value),t.value)>0
    OR (sources.field IN ('synonyms','antonyms','related_words')
      AND (instr(sources.value,'[')>0 OR instr(sources.value,'#')>0 OR instr(sources.value,'*')>0)
      AND instr(lower(sources.value),CASE WHEN instr(t.value,' ')>0 THEN substr(t.value,1,instr(t.value,' ')-1) ELSE t.value END)>0)))
  ORDER BY owner_type,owner_id,row_id,field LIMIT 301`).bind(row.id,JSON.stringify(changedIds),JSON.stringify(terms)).all();
  const idiomsQuery=await db.prepare(`WITH sources(owner_type,owner_id,row_id,field,value) AS (
    SELECT 'idiom',i.id,NULL,f.key,f.value FROM idioms i,
      json_each(json_object('phrase',i.phrase,'notes',i.notes,'synonyms',i.synonyms,'antonyms',i.antonyms,
        'aliases',i.aliases,'alternate_forms',i.alternate_forms)) f
    UNION ALL SELECT 'idiom',i.id,NULL,'sense.meaning',s.meaning FROM idioms i JOIN idiom_senses s ON s.idiom_id=i.id
  )
  SELECT * FROM sources WHERE value IS NOT NULL AND (
    field IN ('synonyms','antonyms','related_words') OR instr(value,'[')>0 OR instr(value,'#')>0
    OR (field IN ('spelling','derivative.word','phrase.sentence','phrase') AND lower(trim(value)) IN (SELECT value FROM json_each(?1)))
  ) AND EXISTS(SELECT 1 FROM json_each(?1) t WHERE (instr(lower(sources.value),t.value)>0
    OR (sources.field IN ('synonyms','antonyms','related_words')
      AND (instr(sources.value,'[')>0 OR instr(sources.value,'#')>0 OR instr(sources.value,'*')>0)
      AND instr(lower(sources.value),CASE WHEN instr(t.value,' ')>0 THEN substr(t.value,1,instr(t.value,' ')-1) ELSE t.value END)>0)))
  ORDER BY owner_type,owner_id,row_id,field LIMIT 301`).bind(JSON.stringify(terms)).all();
  const contexts={results:[...wordsQuery.results,...idiomsQuery.results]};
  const truncated=contexts.results.length>300,references=[],aliases=[],newly_resolved=[];
  const candidates=[];
  for(const r of contexts.results.slice(0,300)){
    const key=aliasKey(r.value);
    const aliasDeclaration=terms.includes(key)&&plainAlias(r.value)&&
      ["spelling","derivative.word","phrase.sentence","phrase"].includes(r.field);
    const detail={owner_type:r.owner_type,owner_id:r.owner_id,row_id:r.row_id,field:r.field,text:String(r.value).slice(0,240)};
    if(aliasDeclaration)aliases.push(detail);
    if(!renderedFields.has(r.field))continue;
    // Without a structural field or explicit ref markup, the actual renderer
    // has no reference to resolve. Keep such plain mentions out of the safety gate.
    const markup=validateMarkup(r.value);
    const targets=[...markup.refs,...(structuralFields.has(r.field)?parseWordListItems(r.value).map(x=>x.target):[])];
    if(!targets.some(target=>terms.includes(aliasKey(target))))continue;
    candidates.push({row:r,detail});
  }
  if(!truncated&&candidates.length){
    for(const membership of row.memberships){
      const ctx=await notebookPhraseContexts(db,membership.list_id,row.id,plan);
      for(const {row:r,detail} of candidates){
        if(!(r.owner_type==="word"?ctx.wordIds:ctx.idiomIds).has(r.owner_id))continue;
        const before=resolvedTargets(r,ctx.before),after=resolvedTargets(r,ctx.after);
        for(const [target,old] of before){
          const next=after.get(target)??null;
          if(old&&(!next||old.id!==next.id||old.type!==next.type))
            references.push({...detail,list_id:membership.list_id,target,before:old,after:next});
          else if(!old&&next)newly_resolved.push({...detail,list_id:membership.list_id,target,after:next});
        }
      }
    }
  }
  if(await refRevision(db)!==reference_revision)throw Error("Reference data changed; preview again");
  return {reference_revision,truncated,terms,possible_references:references,other_alias_declarations:aliases,
    newly_resolved,eligible:!truncated&&!references.length};
}
async function proposal(db,args,auth){
  const row=await current(db,args.word_id);
  const {mode,evidence}=correctionMode(row,args);
  if(row.revision!==args.expected_revision)throw Error("Revision conflict; audit the word again");
  const reorder=own(args,"phrase_order");
  if((own(args,"phrase_changes")||reorder)&&mode!==SHARED_EDITORIAL)throw Error("Phrase operations require mode=shared_editorial");
  if(reorder&&(args.patches.length||own(args,"phrase_changes")))throw Error("Phrase order is an independent order-only operation; no other changes");
  if(!reorder&&(args.patches.length+(args.phrase_changes?.length??0)<1||args.patches.length+(args.phrase_changes?.length??0)>5))throw Error("Provide 1–5 total field patches and phrase operations");
  const phraseOrder=reorder?buildPhraseOrder(row,args.phrase_order):null;
  const phrasePlan=mode===SHARED_EDITORIAL?buildPhrasePlan(row,args):[];
  const diffs=[],seen=new Set();
  for(const patch of args.patches){
    const {scope,field,row_id,value}=patch;
    if(!own(FIELDS,scope)||!own(FIELDS[scope],field))throw Error("Field not allowed for scope");
    if((scope==="word"&&own(patch,"row_id"))||(scope!=="word"&&!own(patch,"row_id")))throw Error("Stable row ID required only for child fields");
    if(mode===SHARED_OBJECTIVE&&!SHARED_FIELDS[scope].includes(field))throw Error("Shared objective mode permits only existing pronunciation and meaning/translation corrections");
    if(mode===SHARED_EDITORIAL&&!EDITORIAL_FIELDS[scope].includes(field))throw Error("Shared editorial mode excludes pronunciation and alias field patches; use distinct phrase operations");
    validate(value,FIELDS[scope][field],"patch.value");
    if(scope==="word"&&["notes","etymology","synonyms","antonyms","related_words","irregular_forms"].includes(field)&&value!==null&&!validateMarkup(value).valid)throw Error("Invalid markup; correct the tags first");
    if(mode===SHARED_EDITORIAL&&scope!=="word"&&typeof value==="string"&&!validateMarkup(value).valid)throw Error("Invalid child markup; correct tags first");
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
  const phrase_reference_review=phrasePlan.length?await editorialPhraseReferenceReview(db,row,phrasePlan):null;
  const payload={list_id:LIST_ID,word_id:row.id,spelling:row.spelling,before_revision:row.revision,
    mode,evidence,affected_notebooks:row.memberships,diffs,reason:args.reason.trim(),audio,alias_review,
    ...(mode===SHARED_EDITORIAL?{phrase_changes:phrasePlan,phrase_reference_review}:{}),
    ...(phraseOrder?{phrase_order:phraseOrder}:{})};
  return {...payload,proposal_hash:await hash({...payload,actor:auth.actor})};
}
const guardSql="INSERT INTO crossover_audit_guard(id,valid) VALUES (?, CASE WHEN changes()=1 THEN 1 ELSE 0 END)";
const dbval=v=>typeof v==="boolean"?Number(v):v;
async function apply(db,args,auth){
  if(args.confirm!==true)throw Error("Explicit confirmation required");
  const shared=args.mode===SHARED_OBJECTIVE||args.mode===SHARED_EDITORIAL;
  if(shared&&args.confirm_shared!==true)throw Error("Explicit shared correction confirmation required");
  if(!shared&&own(args,"confirm_shared"))throw Error("Shared confirmation requires an explicit shared mode");
  if(!/^[a-f0-9]{64}$/.test(args.proposal_hash))throw Error("Invalid proposal_hash");
  const p=await proposal(db,args,auth);
  if(p.proposal_hash!==args.proposal_hash)throw Error("Proposal hash conflict; review the preview again");
  if(p.alias_review&&!p.alias_review.eligible)throw Error("Alias has incoming references or incomplete scan; separate reference-preserving correction required");
  if(p.phrase_reference_review&&!p.phrase_reference_review.eligible)throw Error("Phrase has changed existing references or incomplete scan; separate reference-preserving edit required");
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
      (p.alias_review??p.phrase_reference_review)?.reference_revision??null,(p.alias_review??p.phrase_reference_review)?.reference_revision??null,p.alias_review?.membership_revision??null,p.alias_review?.membership_revision??null));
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
  for(const c of p.phrase_changes??[]){
    if(c.operation==="add")statements.push(db.prepare("INSERT INTO examples(word_id,sentence,translation,type,answer,sort_order) VALUES(?,?,?,?,?,?)").bind(p.word_id,c.after.sentence,c.after.translation,c.after.type,c.after.answer,c.after.sort_order));
    else if(c.operation==="remove")statements.push(db.prepare("DELETE FROM examples WHERE word_id=? AND id=? AND sentence IS ? AND translation IS ? AND type IS ? AND answer IS ? AND sort_order IS ?").bind(p.word_id,c.row_id,c.before.sentence,c.before.translation,c.before.type,c.before.answer,c.before.sort_order));
    else statements.push(db.prepare("UPDATE examples SET sentence=?,translation=? WHERE word_id=? AND id=? AND sentence IS ? AND translation IS ? AND type IS ? AND answer IS ? AND sort_order IS ?").bind(c.after.sentence,c.after.translation,p.word_id,c.row_id,c.before.sentence,c.before.translation,c.before.type,c.before.answer,c.before.sort_order));
    addGuard(id=>db.prepare(guardSql).bind(id));
  }
  if(p.phrase_order){
    const beforeById=new Map(p.phrase_order.before_rows.map(r=>[r.id,r]));
    for(const after of p.phrase_order.after_rows){
      const before=beforeById.get(after.id);
      if(before.sort_order===after.sort_order)continue;
      statements.push(db.prepare("UPDATE examples SET sort_order=? WHERE word_id=? AND id=? AND sentence IS ? AND translation IS ? AND type IS ? AND answer IS ? AND sort_order IS ?")
        .bind(after.sort_order,p.word_id,before.id,before.sentence,before.translation,before.type,before.answer,before.sort_order));
      addGuard(id=>db.prepare(guardSql).bind(id));
    }
    // Verify the entire set, including unchanged and non-phrase rows, inside
    // the same transaction before writing the audit log.
    addGuard(id=>db.prepare(`INSERT INTO crossover_audit_guard(id,valid) VALUES (?,CASE WHEN
      (SELECT COUNT(*) FROM examples WHERE word_id=?)=?
      AND NOT EXISTS(SELECT 1 FROM examples x WHERE x.word_id=? AND NOT EXISTS(
        SELECT 1 FROM json_each(?) j WHERE
        x.id IS json_extract(j.value,'$.id') AND x.sentence IS json_extract(j.value,'$.sentence')
        AND x.translation IS json_extract(j.value,'$.translation') AND x.type IS json_extract(j.value,'$.type')
        AND x.answer IS json_extract(j.value,'$.answer') AND x.sort_order IS json_extract(j.value,'$.sort_order')
      )) THEN 1 ELSE 0 END)`).bind(id,p.word_id,p.phrase_order.after_rows.length,p.word_id,JSON.stringify(p.phrase_order.after_rows)));
  }
  if(p.audio)addGuard(id=>db.prepare(`INSERT INTO crossover_audit_guard(id,valid) VALUES (?,CASE WHEN
    EXISTS(SELECT 1 FROM crossover_audio_holds WHERE word_id=?)
    AND NOT EXISTS(SELECT 1 FROM word_audio_jobs WHERE word_id=? AND variant_key='primary')
    AND NOT EXISTS(SELECT 1 FROM word_audio WHERE word_id=? AND variant_key='primary' AND is_stale=0)
    AND EXISTS(SELECT 1 FROM words WHERE id=? AND audio_url IS NULL)
    THEN 1 ELSE 0 END)`).bind(id,p.word_id,p.word_id,p.word_id,p.word_id));
  const logIndex=statements.length;
  const phraseHistory=(p.phrase_changes?.length||p.phrase_order)?`,'$.phrase_after_rows',json((SELECT json_group_array(json_object('id',x.id,'sentence',x.sentence,'translation',x.translation,'type',x.type,'answer',x.answer,'sort_order',x.sort_order)) FROM (SELECT * FROM examples WHERE word_id=? ORDER BY sort_order,id) x))`:"";
  statements.push(db.prepare(`INSERT INTO mcp_audit_log(actor,action,target_type,target_id,details)
    VALUES (?,?,'word',?,json_set(?,'$.after_revision',(SELECT revision FROM crossover_content_revisions WHERE word_id=?)${phraseHistory}))`)
    .bind(auth.actor,ACTION,p.word_id,JSON.stringify(p),p.word_id,...(phraseHistory?[p.word_id]:[])));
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
    (p.phrase_changes?.length&&(
      JSON.stringify(saved.phrases)!==JSON.stringify(history.phrase_after_rows)||
      p.phrase_changes.some(c=>c.operation==="remove"?saved.phrases.some(q=>q.id===c.row_id):
        !saved.phrases.some(q=>(c.operation==="add"||q.id===c.row_id)&&q.sentence===c.after.sentence&&q.translation===c.after.translation&&q.type===c.after.type&&q.answer===c.after.answer&&q.sort_order===c.after.sort_order))
    ))||
    (p.phrase_order&&(JSON.stringify(saved.phrases)!==JSON.stringify(p.phrase_order.after_rows)||
      JSON.stringify(saved.phrases)!==JSON.stringify(history.phrase_after_rows)))||
    (p.audio&&(!saved.audio_held||saved.audio_job!==null||saved.audio_current||saved.audio_url!==null)))throw Error("Word changed again after commit; reconcile via history before retrying");
  return {updated:true,word_id:p.word_id,change_id,revision:saved.revision,
    before_revision:p.before_revision,mode:p.mode,evidence:p.evidence,diffs:p.diffs,affected_notebooks:p.affected_notebooks,audio:p.audio,alias_review:p.alias_review,
    ...(p.mode===SHARED_EDITORIAL?{phrase_changes:p.phrase_changes,phrase_reference_review:p.phrase_reference_review,phrase_after_rows:history.phrase_after_rows??null}:{}),
    ...(p.phrase_order?{phrase_order:p.phrase_order}:{})};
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
