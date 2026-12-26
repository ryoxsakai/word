import { reviewReplacement } from "./crossover-reference-review.js";
import { MCP_READ_SCOPE, MCP_WRITE_SCOPE } from "./mcp-oauth.js";
const LIST_ID = "crossover-v3";
const ACTION = "apply_crossover_slot_change";
const string = { type: "string", minLength: 1, maxLength: 200 };
const fields = {
  kind: { type: "string", enum: ["swap","replace"] },
  word_id: string,
  other_word_id: string,
  expected_revision: { type: "integer", minimum: 0 },
  reason: { type: "string", minLength: 1, maxLength: 300 },
};
const required = ["kind","word_id","other_word_id","expected_revision","reason"];
function tool(name,description,properties,required,write=false) {
  return {
    name,description,inputSchema:{type:"object",additionalProperties:false,properties,required},
    securitySchemes:[{type:"oauth2",scopes:write ? [MCP_READ_SCOPE,MCP_WRITE_SCOPE] : [MCP_READ_SCOPE]}],
    annotations:{readOnlyHint:!write,destructiveHint:write,openWorldHint:false},
  };
}
export const CROSSOVER_SLOT_READ_TOOLS = [
  tool("preview_crossover_slot_change",
    "現行Crossoverの単独見出し語の入替(swap)または差替(replace)の差分を確認。swapは両者掲載済み、replaceは既存マスターの未掲載語へ差替。章・Section・Label・番号は枠に保持する。枝番号・Crossover内派生依存・差替元に熟語参照がある場合は禁止。単語マスターは変更しない。expected_revisionはaudit_crossover_wordsのmembership_revision。",
    fields,required),
  tool("list_crossover_slot_history", "現行Crossoverの専用入替・差替履歴の変更前後を取得。before_change_idで過去へ続行。",
    { before_change_id:{type:"integer",minimum:1},limit:{type:"integer",minimum:1,maximum:20,default:10} },[]),
];
export const CROSSOVER_SLOT_WRITE_TOOLS = [
  tool("apply_crossover_slot_change",
    "プレビューと同じrevision・proposal_hashを使い、Crossoverだけで単独見出し語の入替・差替を1件ずつアトミック実行。差替時は本人が確認した除外対象word_idをconfirm_remove_word_idに完全一致で指定すること。単語マスター・他単語帳は変更しない。競合や再送は拒否。",
    { ...fields, proposal_hash:{type:"string",minLength:64,maxLength:64},
      confirm_remove_word_id:{...string,description:"差替時のみ。利用者が除外を承認した正確な元word_id。"},
      confirm_reference_review:{type:"boolean",description:"差替プレビューに参照先がある場合、本人がリンクへの影響を確認して承認した時のみtrue。"} },
    [...required,"proposal_hash"],true),
];
const names = new Set([...CROSSOVER_SLOT_READ_TOOLS,...CROSSOVER_SLOT_WRITE_TOOLS].map(t=>t.name));
export const isSlotAuditTool = name=>names.has(name);

const validateArgs = (name,args,auth) => {
  const def=[...CROSSOVER_SLOT_READ_TOOLS,...CROSSOVER_SLOT_WRITE_TOOLS].find(t=>t.name===name);
  if (!def || !auth?.actor || !def.securitySchemes[0].scopes.every(s=>auth.scopes?.includes(s))) throw new Error("OAuth required");
  if (!args || typeof args !== "object" || Array.isArray(args)) throw new Error("Invalid arguments");
  for (const key of def.inputSchema.required) if (!Object.hasOwn(args,key)) throw new Error("Missing "+key);
  for (const [key,value] of Object.entries(args)) {
    if (!Object.hasOwn(def.inputSchema.properties,key)) throw new Error("Unknown argument: "+key);
    const s=def.inputSchema.properties[key];
    if (s.type==="string" && (typeof value!=="string" || value.length<s.minLength || value.length>s.maxLength || !value.trim() || (s.enum&&!s.enum.includes(value)))) throw new Error("Invalid "+key);
    if (s.type==="boolean" && typeof value!=="boolean") throw new Error("Invalid "+key);
    if (s.type==="integer" && (!Number.isSafeInteger(value) || value<s.minimum || value>(s.maximum??Infinity))) throw new Error("Invalid "+key);
  }
};
const slot = row => ({word_id:row.id,spelling:row.spelling,no:row.no,branch:row.branch,section_id:row.section_id,label_id:row.label_id});
const hash = async data => [...new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(JSON.stringify(data))))].map(x=>x.toString(16).padStart(2,"0")).join("");
async function readPair(db,args) {
  const rows=await db.prepare(`SELECT w.id,w.spelling,w.derived_from_id,m.no,m.branch,m.section_id,m.label_id,
    EXISTS(SELECT 1 FROM list_items sibling WHERE sibling.list_id=? AND sibling.no=m.no AND sibling.word_id<>w.id) AS family_slot,
    EXISTS(SELECT 1 FROM words child JOIN list_items li ON li.word_id=child.id AND li.list_id=? WHERE child.derived_from_id=w.id) AS crossover_child,
    EXISTS(SELECT 1 FROM idiom_word_refs r JOIN idiom_senses s ON s.id=r.sense_id JOIN idioms i ON i.id=s.idiom_id AND i.list_id=? WHERE r.word_id=w.id) AS idiom_ref,
    (SELECT revision FROM crossover_membership_revision WHERE id=1) AS revision
    FROM words w LEFT JOIN list_items m ON m.word_id=w.id AND m.list_id=?
    WHERE w.id IN (?,?)`).bind(LIST_ID,LIST_ID,LIST_ID,LIST_ID,args.word_id,args.other_word_id).all();
  const a=rows.results.find(r=>r.id===args.word_id),b=rows.results.find(r=>r.id===args.other_word_id);
  if (!a||!b||a.id===b.id) throw new Error("Distinct existing master word IDs are required");
  if (a.revision!==args.expected_revision || b.revision!==args.expected_revision) throw new Error("Membership revision conflict; read Crossover again");
  if (a.no===null || (args.kind==="swap" ? b.no===null : b.no!==null)) throw new Error("Unexpected Crossover membership");
  if ([a,b].some(r=>r.derived_from_id || r.branch || r.family_slot || r.crossover_child)) throw new Error("Family or branch slot requires separate editorial review");
  if (args.kind==="replace"&&a.idiom_ref) throw new Error("Replacement source is referenced by a Crossover idiom; review references first");
  return {a,b};
}
async function propose(db,args,auth) {
  const {a,b}=await readPair(db,args);
  const before= [slot(a),...(args.kind==="swap"?[slot(b)]:[])];
  const after= [{...slot(a),word_id:b.id,spelling:b.spelling},
    ...(args.kind==="swap"?[{...slot(b),word_id:a.id,spelling:a.spelling}]:[])];
  const proposal={
    list_id:LIST_ID,kind:args.kind,word_id:a.id,other_word_id:b.id,
    before_revision:a.revision,after_revision:a.revision+(args.kind==="swap"?4:2),
    reason:args.reason.trim(),before,after,
    ...(args.kind==="replace"?{reference_review:await reviewReplacement(db,a.id,b.id)}:{}),
  };
  return {...proposal,proposal_hash:await hash({...proposal,actor:auth.actor})};
}
const insert = (db,r)=>db.prepare("INSERT INTO list_items(list_id,word_id,no,branch,section_id,label_id) VALUES (?,?,?,?,?,?)")
  .bind(LIST_ID,r.word_id,r.no,r.branch,r.section_id,r.label_id);
async function apply(db,args,auth) {
  if (!/^[a-f0-9]{64}$/.test(args.proposal_hash)) throw new Error("Invalid proposal_hash");
  if (args.kind==="replace" && args.confirm_remove_word_id!==args.word_id) throw new Error("Explicit confirmation of removed word ID required");
  if (args.kind==="swap" && (Object.hasOwn(args,"confirm_remove_word_id")||Object.hasOwn(args,"confirm_reference_review"))) throw new Error("Removal confirmation is only for replacement");
  const p=await propose(db,args,auth);
  if (p.proposal_hash!==args.proposal_hash) throw new Error("Proposal hash conflict; review preview again");
  if (p.reference_review?.truncated) throw new Error("Reference scan exceeded its safe bound; separate editorial review is required");
  if (p.reference_review?.references.length && args.confirm_reference_review!==true) throw new Error("Explicit confirmation of incoming reference review required");
  const guard=crypto.randomUUID();
  // Recheck independent master data, family and idiom dependencies at commit
  // as well as membership revision. DELETE only deletes links, not words.
  const check=db.prepare(`INSERT INTO crossover_audit_guard(id,valid)
    SELECT ?,CASE WHEN
      (SELECT revision FROM crossover_membership_revision WHERE id=1)=?
      AND (? IS NULL OR (SELECT revision FROM crossover_reference_revision WHERE id=1)=?)
      AND (SELECT COUNT(*) FROM words WHERE id IN (?,?) AND derived_from_id IS NULL)=2
      AND EXISTS(SELECT 1 FROM words WHERE id=? AND spelling=?)
      AND EXISTS(SELECT 1 FROM words WHERE id=? AND spelling=?)
      AND NOT EXISTS(SELECT 1 FROM words w JOIN list_items li ON li.word_id=w.id AND li.list_id=?
        WHERE w.derived_from_id IN (?,?))
      AND (?=0 OR NOT EXISTS(SELECT 1 FROM idiom_word_refs r JOIN idiom_senses s ON s.id=r.sense_id
        JOIN idioms i ON i.id=s.idiom_id AND i.list_id=? WHERE r.word_id=?))
      THEN 1 ELSE 0 END`).bind(guard,p.before_revision,p.reference_review?.reference_revision??null,p.reference_review?.reference_revision??null,p.word_id,p.other_word_id,
      p.word_id,p.before[0].spelling,p.other_word_id,p.after[0].spelling,
      LIST_ID,p.word_id,p.other_word_id,args.kind==="replace"?1:0,LIST_ID,p.word_id);
  const batch=[
    check,
    ...p.before.map(r=>db.prepare("DELETE FROM list_items WHERE list_id=? AND word_id=?").bind(LIST_ID,r.word_id)),
    ...p.after.map(r=>insert(db,r)),
    db.prepare("INSERT INTO mcp_audit_log(actor,action,target_type,target_id,details) VALUES (?,?,'notebook',?,?)")
      .bind(auth.actor,ACTION,LIST_ID,JSON.stringify(p)),
    db.prepare("DELETE FROM crossover_audit_guard WHERE id=?").bind(guard),
  ];
  let result;
  try { result=await db.batch(batch); }
  catch(error) {
    if (/CHECK constraint failed/i.test(String(error?.message))) throw new Error("Membership or dependency conflict; nothing saved");
    throw error;
  }
  const changeId=result.at(-2).meta.last_row_id;
  const observed = await db.prepare(`SELECT w.id,w.spelling,m.no,m.branch,m.section_id,m.label_id,
    (SELECT revision FROM crossover_membership_revision WHERE id=1) AS revision
    FROM words w LEFT JOIN list_items m ON m.word_id=w.id AND m.list_id=?
    WHERE w.id IN (?,?)`).bind(LIST_ID,p.word_id,p.other_word_id).all();
  const matches = p.after.every(r => {
    const found=observed.results.find(x=>x.id===r.word_id);
    return found && found.revision===p.after_revision && JSON.stringify(slot(found))===JSON.stringify(r);
  });
  if (!matches || (args.kind==="replace" && observed.results.find(x=>x.id===p.word_id)?.no!==null)) {
    throw new Error("Membership changed after commit; reconcile via history before retrying");
  }
  return {updated:true,list_id:LIST_ID,revision:p.after_revision,change_id:changeId,after:p.after};
}
async function history(db,args) {
  const limit=args.limit??10;
  const rows=await db.prepare(`SELECT id,actor,details,created_at FROM mcp_audit_log
    WHERE action=? AND target_type='notebook' AND target_id=? AND id<?
    ORDER BY id DESC LIMIT ?`).bind(ACTION,LIST_ID,args.before_change_id??Number.MAX_SAFE_INTEGER,limit+1).all();
  const changes=rows.results.slice(0,limit).map(r=>({change_id:r.id,actor:r.actor,created_at:r.created_at,...JSON.parse(r.details)}));
  return {list_id:LIST_ID,changes,next_before_change_id:rows.results.length>limit?changes.at(-1).change_id:null};
}

export async function callCrossoverSlotAudit(name,args,db,auth) {
  validateArgs(name,args,auth);
  if (name==="preview_crossover_slot_change") return propose(db,args,auth);
  if (name==="apply_crossover_slot_change") return apply(db,args,auth);
  if (name==="list_crossover_slot_history") return history(db,args);
}
