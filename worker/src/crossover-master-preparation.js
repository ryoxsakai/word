// Only additive, CAS-protected preparation of an existing master entry
// not yet enrolled in the current Crossover. Existing child IDs are retained.
import { normalizeSenseMeaning } from "./sense-normalization.js";
import { validateMarkup } from "../../public/shared/markup.js";

const LIST = "crossover-v3";
const ACTION = "prepare_crossover_master_word";
const own = (o,k)=>Object.hasOwn(o,k);
const nonempty = (v,max)=>typeof v==="string" && v.trim() && v.length<=max;
const str=(maxLength,minLength=1)=>({type:"string",maxLength,minLength});
export const preparationSchema={
  type:"object",additionalProperties:false,required:["phase","reason","evidence"],
  properties:{
    phase:{type:"string",enum:["preview","apply"]},
    senses:{type:"array",maxItems:8,items:{type:"object",additionalProperties:false,required:["pos","meaning"],properties:{pos:str(50),meaning:str(1000)}}},
    primary_new_index:{type:"integer",minimum:0,maximum:7},
    fill_pronunciation:str(500),
    reason:str(300),evidence:str(500),
    proposal_hash:{type:"string",minLength:64,maxLength:64},
    confirm_shared:{type:"boolean"},
  }
};
const membershipSQL=`SELECT json_group_array(json_object('list_id',x.list_id,'name',x.name,'no',x.no,'branch',x.branch,'section_id',x.section_id,'label_id',x.label_id)) AS memberships
 FROM (SELECT li.list_id,l.name,li.no,li.branch,li.section_id,li.label_id FROM list_items li JOIN lists l ON l.id=li.list_id WHERE li.word_id=? ORDER BY li.list_id) x`;
async function snapshot(db,wordId){
  const w=await db.prepare(`SELECT id,spelling,pronunciation,audio_url,
    COALESCE((SELECT revision FROM crossover_content_revisions WHERE word_id=w.id),0) AS revision,
    EXISTS(SELECT 1 FROM word_audio WHERE word_id=w.id AND variant_key='primary' AND is_stale=0) AS audio_current,
    (SELECT status FROM word_audio_jobs WHERE word_id=w.id AND variant_key='primary') AS audio_job,
    EXISTS(SELECT 1 FROM crossover_audio_holds WHERE word_id=w.id) AS audio_held
    FROM words w WHERE id=?`).bind(wordId).first();
  if(!w)throw Error("Word not found");
  const memberships=JSON.parse((await db.prepare(membershipSQL).bind(wordId).first()).memberships);
  if(memberships.some(m=>m.list_id===LIST))throw Error("Already in current Crossover; use its scoped content audit");
  const senses=(await db.prepare("SELECT id,pos,meaning,pronunciation,is_primary,sort_order FROM senses WHERE word_id=? ORDER BY sort_order,id").bind(wordId).all()).results;
  if(!senses.length||senses.length>20)throw Error("Existing senses unavailable or outside preparation limit");
  const revision=(await db.prepare("SELECT COALESCE((SELECT revision FROM crossover_content_revisions WHERE word_id=?),0) AS revision").bind(wordId).first()).revision;
  if(revision!==w.revision)throw Error("Word changed during read; retry preview");
  return {...w,memberships,senses};
}
function verifyArgs(args){
  if(!args||Object.keys(args).sort().join(",")!=="preparation,word_id"||!nonempty(args.word_id,200))throw Error("Preparation must contain only word_id and preparation");
  const o=args.preparation;
  if(!o||typeof o!=="object"||Array.isArray(o)||Object.keys(o).some(k=>!own(preparationSchema.properties,k)))throw Error("Invalid preparation fields");
  if(!["preview","apply"].includes(o.phase)||!nonempty(o.reason,300)||!nonempty(o.evidence,500))throw Error("Explicit reason and evidence required");
  if(o.senses!==undefined&&(!Array.isArray(o.senses)||o.senses.length>8))throw Error("Invalid additive senses");
  for(const s of o.senses??[]){
    if(!s||Object.keys(s).sort().join(",")!=="meaning,pos"||!nonempty(s.meaning,1000)||!nonempty(s.pos,50)||!validateMarkup(s.meaning).valid)throw Error("Invalid sense");
  }
  if(own(o,"primary_new_index")&&(!Number.isSafeInteger(o.primary_new_index)||o.primary_new_index<0||o.primary_new_index>=(o.senses??[]).length))throw Error("Primary index must select a new sense");
  if(own(o,"fill_pronunciation")&&(!nonempty(o.fill_pronunciation,500)||!/^\/[^/\r\n]+\/$/u.test(o.fill_pronunciation)))throw Error("Invalid IPA");
  if(o.phase==="preview"&&(own(o,"proposal_hash")||own(o,"confirm_shared")))throw Error("Confirmation belongs to apply only");
  if(o.phase==="apply"&&(o.confirm_shared!==true||!(/^[a-f0-9]{64}$/u.test(o.proposal_hash??""))))throw Error("Explicit shared confirmation and proposal hash required");
  return o;
}
async function digest(v){const buf=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(JSON.stringify(v)));return [...new Uint8Array(buf)].map(n=>n.toString(16).padStart(2,"0")).join("")}
async function makeProposal(db,args,auth){
  const o=verifyArgs(args), before=await snapshot(db,args.word_id);
  const values=new Set(before.senses.map(s=>JSON.stringify([s.pos,s.meaning])));
  if(before.senses.length+(o.senses?.length??0)>20)throw Error("Sense limit exceeded");
  const max=Math.max(-1,...before.senses.map(s=>s.sort_order)),min=Math.min(0,...before.senses.map(s=>s.sort_order));
  let upper=max;
  const senses=(o.senses??[]).map((s,i)=>{
    const pos=s.pos.trim(),meaning=normalizeSenseMeaning(s.meaning.trim()),key=JSON.stringify([pos,meaning]);
    if(values.has(key))throw Error("Existing or duplicate sense");
    values.add(key);
    const primary=i===o.primary_new_index;
    return {pos,meaning,pronunciation:null,is_primary:primary?1:0,sort_order:primary?min-1:++upper};
  });
  if(own(o,"fill_pronunciation")&&String(before.pronunciation??"").trim())throw Error("Existing IPA is not changed by preparation");
  // A blank IPA may be filled while preserving a legacy URL only after an
  // independent preparation has already held automatic audio. A current
  // generated recording still requires separate pronunciation review.
  if(own(o,"fill_pronunciation")&&(before.audio_current||(before.audio_url&&!before.audio_held)))throw Error("Existing audio requires separate pronunciation review and hold");
  if(before.audio_job)throw Error("Existing audio job requires separate review");
  // Hold before enrolment so filling an IPA or membership insertion never queues
  // a paid generation. Existing audio and existing holds stay unchanged.
  const hold=!before.audio_current&&!before.audio_held;
  const p={word_id:before.id,spelling:before.spelling,before_revision:before.revision,affected_notebooks:before.memberships,
    existing_senses:before.senses,append_senses:senses,promote_new:own(o,"primary_new_index"),before_pronunciation:before.pronunciation,
    fill_pronunciation:o.fill_pronunciation??null,hold_audio:hold,audio_before:{current:before.audio_current,url:before.audio_url,held:before.audio_held,job:before.audio_job},
    reason:o.reason.trim(),evidence:o.evidence.trim()};
  if(!senses.length&&!p.fill_pronunciation&&!hold)throw Error("No additive change needed");
  return {...p,proposal_hash:await digest({...p,actor:auth.actor})};
}
export async function prepareCrossoverMasterWord(db,args,auth){
  if(!auth?.actor||!auth.scopes?.includes("vocab:read")||!auth.scopes?.includes("vocab:write"))throw Error("OAuth required");
  const p=await makeProposal(db,args,auth);
  if(args.preparation.phase==="preview")return p;
  if(p.proposal_hash!==args.preparation.proposal_hash)throw Error("Proposal hash conflict; nothing saved");
  const id=crypto.randomUUID(),stmts=[];
  // Membership and per-word revisions are checked atomically, including ABA.
  stmts.push(db.prepare(`INSERT INTO crossover_audit_guard(id,valid)
    SELECT ?,CASE WHEN EXISTS(SELECT 1 FROM words w WHERE w.id=? AND w.spelling=? AND w.pronunciation IS ?
      AND COALESCE((SELECT revision FROM crossover_content_revisions WHERE word_id=w.id),0)=?
      AND NOT EXISTS(SELECT 1 FROM list_items WHERE word_id=w.id AND list_id=?)
      AND NOT EXISTS(SELECT 1 FROM word_audio_jobs WHERE word_id=w.id AND variant_key='primary')
      AND w.audio_url IS ?
      AND EXISTS(SELECT 1 FROM word_audio WHERE word_id=w.id AND variant_key='primary' AND is_stale=0)=?
      AND EXISTS(SELECT 1 FROM crossover_audio_holds WHERE word_id=w.id)=?
    ) AND (${membershipSQL.replace(" AS memberships","")})=? THEN 1 ELSE 0 END`)
    .bind(id,p.word_id,p.spelling,p.before_pronunciation,p.before_revision,LIST,p.audio_before.url,p.audio_before.current,p.audio_before.held,p.word_id,JSON.stringify(p.affected_notebooks)));
  if(p.hold_audio)stmts.push(db.prepare("INSERT INTO crossover_audio_holds(word_id,reason) VALUES(?,?)").bind(p.word_id,p.reason));
  if(p.fill_pronunciation){
    stmts.push(db.prepare("UPDATE words SET pronunciation=?,updated_at=datetime('now') WHERE id=?").bind(p.fill_pronunciation,p.word_id));
    // The audio invalidation trigger clears the legacy URL on any IPA change.
    // In this narrow blank-IPA + verified prior hold path, restore the exact
    // captured URL inside the same guarded batch, not a replacement audio.
    if(p.audio_before.url&&p.audio_before.held&&!p.audio_before.current)
      stmts.push(db.prepare("UPDATE words SET audio_url=? WHERE id=?").bind(p.audio_before.url,p.word_id));
  }
  if(p.promote_new)stmts.push(db.prepare("UPDATE senses SET is_primary=0 WHERE word_id=? AND is_primary<>0").bind(p.word_id));
  for(const s of p.append_senses)stmts.push(db.prepare("INSERT INTO senses(word_id,pos,meaning,pronunciation,is_primary,sort_order) VALUES(?,?,?,?,?,?)").bind(p.word_id,s.pos,s.meaning,s.pronunciation,s.is_primary,s.sort_order));
  const logAt=stmts.length;
  stmts.push(db.prepare("INSERT INTO mcp_audit_log(actor,action,target_type,target_id,details) VALUES(?,?,'word',?,json_set(?,'$.after_revision',COALESCE((SELECT revision FROM crossover_content_revisions WHERE word_id=?),0)))").bind(auth.actor,ACTION,p.word_id,JSON.stringify(p),p.word_id));
  stmts.push(db.prepare("DELETE FROM crossover_audit_guard WHERE id=?").bind(id));
  let r;
  try{r=await db.batch(stmts)}catch(e){if(/CHECK constraint failed/i.test(String(e?.message)))throw Error("Revision or membership conflict; nothing saved");throw e}
  const change_id=r[logAt].meta.last_row_id;
  const log=await db.prepare("SELECT details FROM mcp_audit_log WHERE id=? AND action=? AND target_id=?").bind(change_id,ACTION,p.word_id).first();
  const saved=await snapshot(db,p.word_id);
  if(!log||saved.revision!==JSON.parse(log.details).after_revision||saved.senses.length!==p.existing_senses.length+p.append_senses.length||JSON.stringify(saved.memberships)!==JSON.stringify(p.affected_notebooks)||p.existing_senses.some(s=>!saved.senses.some(t=>t.id===s.id&&t.meaning===s.meaning&&t.pos===s.pos&&t.pronunciation===s.pronunciation&&t.sort_order===s.sort_order&&t.is_primary===(p.promote_new?0:s.is_primary)))||
    p.append_senses.some(s=>!saved.senses.some(t=>!p.existing_senses.some(o=>o.id===t.id)&&t.pos===s.pos&&t.meaning===s.meaning&&t.sort_order===s.sort_order&&t.is_primary===s.is_primary))||
    saved.pronunciation!==(p.fill_pronunciation??p.before_pronunciation)||saved.audio_url!==p.audio_before.url||saved.audio_current!==p.audio_before.current||saved.audio_job||((p.hold_audio||p.audio_before.held)&&!saved.audio_held))throw Error("Saved result needs reconciliation before retry");
  return {updated:true,word_id:p.word_id,change_id,revision:saved.revision,affected_notebooks:saved.memberships,senses:saved.senses,pronunciation:saved.pronunciation,audio_held:!!saved.audio_held};
}
