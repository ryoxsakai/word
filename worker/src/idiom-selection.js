import { readIdioms } from './idioms.js';
import { orderIdiomLabels } from '../../public/shared/idioms.js';
import { stripMarkup } from '../../public/shared/markup.js';
import { MCP_READ_SCOPE, MCP_WRITE_SCOPE } from './mcp-oauth.js';

const LIST_ID = 'crossover-v3';
// This deployment has exactly one owner API key, not individual user accounts.
// OAuth client IDs identify delegated devices/clients, not different owners.
// Never derive this owner namespace from request data or expose it publicly.
const OWNER = 'crossover-owner';
const TARGET = 500;
const MAX_BODY = 256000;
const STATES = new Set(['include', 'exclude', 'pending']);
const fail = (message, status=400) => Object.assign(new Error(message), {status});

function requireScope(auth, write=false) {
  if (!auth?.scopes?.includes(MCP_READ_SCOPE) || (write && !auth.scopes.includes(MCP_WRITE_SCOPE)))
    throw fail('認証・権限が必要です', 403);
}

function clean(value) { return stripMarkup(String(value ?? '')).trim(); }
export function catalogueFromIdioms(data) {
  const bySection = new Map();
  for (const e of data.entries || []) {
    if (e.hidden) continue;
    const arr = bySection.get(e.sectionKey) || [];
    arr.push(e); bySection.set(e.sectionKey, arr);
  }
  const entries = [], ids = new Set();
  for (const chapter of data.chapters || []) for (const section of chapter.sections || []) {
    for (const item of orderIdiomLabels(bySection.get(section.key) || [], section.labels || [])) {
      if (!item.key || ids.has(item.key)) throw fail('熟語IDが重複または未取得です', 500);
      ids.add(item.key);
      const memo=clean(item.notes);
      entries.push({ id:item.key, no:entries.length+1, phrase:clean(item.phrase),
        meanings:(item.meanings || []).map(s=>clean(s.meaning)),
        alternate_forms:(item.alternateForms || []).map(clean), memo:memo.length>200?memo.slice(0,200)+'…':memo,
        section:section.subtitle || '' });
    }
  }
  const visibleCount=(data.entries || []).filter(e=>!e.hidden).length;
  if (entries.length!==visibleCount) throw fail('表示対象の熟語に所属不明があります',500);
  return entries;
}
async function sourceRevision(db) {
  const row=await db.prepare('SELECT revision FROM idiom_mcp_revision WHERE id=1').first();
  if (!Number.isSafeInteger(row?.revision)) throw fail('熟語版を取得できません',500);
  return row.revision;
}
async function catalogue(db) {
  // Reject a moving catalogue rather than assigning a decision against a mixed list.
  for(let n=0;n<3;n++){
    const rev=await sourceRevision(db);
    const entries=catalogueFromIdioms(await readIdioms(db,LIST_ID));
    if(await sourceRevision(db)===rev)return {source_revision:rev,entries};
  }
  throw fail('熟語の版が更新中です。再読み込みしてください',409);
}
function parseStored(raw) {
  const data=JSON.parse(raw || '{}');
  return Object.assign(Object.create(null),Object.fromEntries(Object.entries(data).filter(([id,state])=>id && (state==='include'||state==='exclude'))));
}
function summarize(entries, all) {
  const decisions=Object.create(null), included_ids=[], excluded_ids=[];
  for(const e of entries){const s=all[e.id];if(s==='include'){decisions[e.id]=s;included_ids.push(e.id);}else if(s==='exclude'){decisions[e.id]=s;excluded_ids.push(e.id);}}
  return {decisions,included_ids,excluded_ids,counts:{total:entries.length,include:included_ids.length,exclude:excluded_ids.length,pending:entries.length-included_ids.length-excluded_ids.length,target:TARGET},
    no_longer_visible_count:Object.keys(all).length-Object.keys(decisions).length};
}
async function readDraft(db) {
  return await db.prepare('SELECT revision,decisions_json,updated_at,shared_revision,shared_json,shared_at FROM crossover_idiom_selection_draft WHERE owner_key=?').bind(OWNER).first();
}
function shape(cat,row,includeEntries) {
  const result={list_id:LIST_ID,source_revision:cat.source_revision,revision:row?.revision || 0,
    updated_at:row?.updated_at || null,shared_revision:row?.shared_revision || null,shared_at:row?.shared_at || null,
    ...summarize(cat.entries,parseStored(row?.decisions_json))};
  if(row?.shared_revision)result.shared=summarize(cat.entries,parseStored(row.shared_json));
  if(includeEntries)result.entries=cat.entries;
  return result;
}
export async function readIdiomSelection(db,auth,{includeEntries=true}={}) {
  requireScope(auth);
  return shape(await catalogue(db),await readDraft(db),includeEntries);
}
export async function saveIdiomSelection(db,auth,input) {
  requireScope(auth,true);
  if(!input || typeof input!=='object' || Array.isArray(input) ||
    !Number.isSafeInteger(input.expected_revision)||input.expected_revision<0 ||
    !Number.isSafeInteger(input.source_revision)||input.source_revision<0 ||
    !Array.isArray(input.changes)||input.changes.length>2000 ||
    (input.share!==undefined && typeof input.share!=='boolean') ||
    Object.keys(input).some(k=>!['expected_revision','source_revision','changes','share'].includes(k)))throw fail('選定データの形式が不正です');
  if(!input.changes.length && !input.share)throw fail('変更がありません');
  const cat=await catalogue(db),row=await readDraft(db);
  if(cat.source_revision!==input.source_revision || (row?.revision||0)!==input.expected_revision)throw fail('別の端末または熟語の版が更新されました。再読込してください',409);
  const allowed=new Set(cat.entries.map(e=>e.id)), touched=new Set(), decisions=parseStored(row?.decisions_json);
  for (const ch of input.changes) {
    if(!ch||typeof ch.id!=='string'||!allowed.has(ch.id)||!STATES.has(ch.state)||touched.has(ch.id)||
      Object.keys(ch).some(k=>!['id','state'].includes(k)))throw fail('表示中の熟語ID・状態を確認してください');
    touched.add(ch.id);
    if(ch.state==='pending')delete decisions[ch.id];else decisions[ch.id]=ch.state;
  }
  const next=input.expected_revision+1,now=new Date().toISOString(),json=JSON.stringify(decisions);
  const sharedRev=input.share?next:(row?.shared_revision??null), sharedJson=input.share?json:(row?.shared_json??null), sharedAt=input.share?now:(row?.shared_at??null);
  // One statement uses both draft and source revisions; no catalogue write or
  // side effects. A racing writer cannot overwrite a newer draft.
  const statement=input.expected_revision===0
    ? db.prepare(`INSERT INTO crossover_idiom_selection_draft(owner_key,revision,decisions_json,updated_at,shared_revision,shared_json,shared_at)
        SELECT ?,?,?,?,?,?,? WHERE (SELECT revision FROM idiom_mcp_revision WHERE id=1)=?
        ON CONFLICT(owner_key) DO NOTHING`).bind(OWNER,next,json,now,sharedRev,sharedJson,sharedAt,input.source_revision)
    : db.prepare(`UPDATE crossover_idiom_selection_draft SET revision=?,decisions_json=?,updated_at=?,shared_revision=?,shared_json=?,shared_at=?
        WHERE owner_key=? AND revision=? AND (SELECT revision FROM idiom_mcp_revision WHERE id=1)=?`)
        .bind(next,json,now,sharedRev,sharedJson,sharedAt,OWNER,input.expected_revision,input.source_revision);
  const result=await statement.run();
  if((result.meta?.changes ?? result.changes)!==1)throw fail('保存の競合が発生しました。再読み込みしてください',409);
  return shape(cat,{revision:next,decisions_json:json,updated_at:now,shared_revision:sharedRev,shared_json:sharedJson,shared_at:sharedAt},false);
}

export const IDIOM_SELECTION_READ_TOOL={
  name:'get_crossover_idiom_selection_draft', title:'Crossover 熟語選定の下書き',
  description:'本人が選定ページで採用・除外した現行の可視熟語ID全件、集計、共有済みスナップショットとrevisionを取得する読み取り専用ツール。元の熟語・所属・表示設定は変更しない。初期状態は全件未判定。',
  inputSchema:{type:'object',properties:{},additionalProperties:false},
  securitySchemes:[{type:'oauth2',scopes:[MCP_READ_SCOPE]}],
  annotations:{readOnlyHint:true,destructiveHint:false,openWorldHint:false}
};
export async function handleIdiomSelection(request,env,auth) {
  if(request.method==='GET')return readIdiomSelection(env.DB,auth);
  if(request.method==='PUT'){
    const raw=await request.text();
    if(raw.length>MAX_BODY)throw fail('選定データが大きすぎます',413);
    let input;try{input=JSON.parse(raw);}catch{throw fail('JSON形式が不正です');}
    return saveIdiomSelection(env.DB,auth,input);
  }
  throw fail('method not allowed',405);
}
