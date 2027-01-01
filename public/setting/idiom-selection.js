import { EDITOR_API_BASE } from '../shared/config.js';
import { editorFetch, startEditorLogin } from './auth.js';

const $=id=>document.getElementById(id);
const KEY='crossover-idiom-selection-pending-v1',PAGE=100;
const STATES=['include','exclude','pending'];
const LABEL={include:'入れる',exclude:'入れない',pending:'未判定'};
const API=EDITOR_API_BASE+'/api/idiom-selection';
let state=null, pending=new Map(), page=0, busy=null, blocked=false, retryPaused=false, needsLogin=false, timer, persisted=true, entriesById=new Map();
function toast(text,error=false){$('status').textContent=text;$('status').dataset.error=String(error);}
function validState(s){return STATES.includes(s);}
function normalize(s){return String(s??'').normalize('NFKC').toLowerCase().replace(/[’‘]/g,"'");}
function effective(id){return pending.get(id)??state?.decisions?.[id]??'pending';}
function setControls(){
  $('save').disabled=!state||!pending.size||!!busy||blocked||needsLogin;
  $('share').disabled=!state||!!busy||blocked||needsLogin;
  $('recover').hidden=!blocked||!pending.size;
  $('discard').hidden=!blocked||!pending.size;
  $('reload').hidden=needsLogin||!!state&&!blocked;
  $('loginPanel').hidden=!needsLogin;
  $('loginTop').hidden=!needsLogin;
}
function preserve(){
  try{
    if(pending.size)localStorage.setItem(KEY,JSON.stringify({revision:state?.revision,source:state?.source_revision,blocked,changes:[...pending]}));
    else localStorage.removeItem(KEY);
    persisted=true;
  }catch{persisted=false;toast('端末への保留保存ができません。再読み込み前にJSONを出力してください。',true);}
}
function readLocal(){
  try{const raw=JSON.parse(localStorage.getItem(KEY)||'null');if(!raw||!Array.isArray(raw.changes))return null;
    return {...raw,changes:raw.changes.filter(x=>Array.isArray(x)&&typeof x[0]==='string'&&validState(x[1]))};
  }catch{return null;}
}
async function api(init={}){
  const r=await editorFetch(API,{...init,cache:'no-store',headers:{'content-type':'application/json'}},{autoAuthorize:false});
  const body=await r.json().catch(()=>({}));
  if(!r.ok)throw Object.assign(new Error(body.error||`HTTP ${r.status}`),{status:r.status});
  return body;
}
function setState(data){
  if(!Array.isArray(data.entries)||data.list_id!=='crossover-v3')throw new Error('熟語一覧の読み込みに失敗しました');
  state=data;entriesById=new Map(data.entries.map(e=>[e.id,{...e,search:normalize([e.no,e.phrase,...(e.meanings||[]),...(e.alternate_forms||[]),e.memo,e.section].join(' '))}]));
}
function updateCounts(){
  if(!state)return;
  const c={include:0,exclude:0,pending:0};
  for(const e of entriesById.values())c[effective(e.id)]++;
  const total=entriesById.size,target=state.counts.target||500;
  $('included').textContent=c.include;$('excluded').textContent=c.exclude;$('unjudged').textContent=c.pending;
  $('targetText').textContent=`全${total.toLocaleString()}件 ・ 判定済み ${c.include+c.exclude}件 ・ ${target}件まで${c.include>target?`${c.include-target}件超過`:`あと${target-c.include}件`}`;
  if(state.no_longer_visible_count)$('targetText').textContent+=` ・ 対象外になった過去判定 ${state.no_longer_visible_count}件`;
  $('progressIncluded').style.width=`${100*c.include/Math.max(1,total)}%`;$('progressExcluded').style.width=`${100*c.exclude/Math.max(1,total)}%`;
}
function make(tag,cls,text){const el=document.createElement(tag);if(cls)el.className=cls;if(text!==undefined)el.textContent=text;return el;}
function row(entry){
  const r=make('div','selection-row');r.dataset.id=entry.id;r.dataset.state=effective(entry.id);r.setAttribute('role','listitem');
  const content=make('div','selection-row-content'),heading=make('div','selection-phrase');
  heading.append(make('span','selection-number',String(entry.no)),document.createTextNode(entry.phrase));
  content.append(heading,make('div','selection-meaning',(entry.meanings||[]).join(' ／ ')));
  if(entry.alternate_forms?.length)content.append(make('div','selection-alt',entry.alternate_forms.join(' / ')));
  if(entry.memo){const note=make('details','selection-note');note.append(make('summary','','メモ'),make('p','',entry.memo));content.append(note);}
  const buttons=make('div','selection-choices');buttons.setAttribute('role','group');buttons.setAttribute('aria-label',entry.phrase+'の選定');
  for(const s of ['include','exclude']){const b=make('button','selection-choice',LABEL[s]);b.type='button';b.dataset.state=s;b.setAttribute('aria-pressed',String(effective(entry.id)===s));buttons.append(b);}
  r.append(content,buttons);return r;
}
function filtered(){
  const q=normalize($('query').value).trim().split(/\s+/).filter(Boolean),filter=$('filter').value;
  return [...entriesById.values()].filter(x=>(filter==='all'||effective(x.id)===filter)&&q.every(w=>x.search.includes(w)));
}
function paint(){
  if(!state)return;
  const list=filtered(),pages=Math.max(1,Math.ceil(list.length/PAGE));page=Math.min(page,pages-1);
  const visible=list.slice(page*PAGE,(page+1)*PAGE),f=document.createDocumentFragment();visible.forEach(e=>f.append(row(e)));
  $('rows').replaceChildren(f);$('empty').hidden=!!visible.length;$('results').textContent=`${list.length.toLocaleString()}件該当`;
  $('pageInfo').textContent=visible.length?`${page*PAGE+1}–${page*PAGE+visible.length} / ${list.length}`:'0件';$('previous').disabled=page===0;$('next').disabled=page+1>=pages;
  updateCounts();setControls();
}
function refreshRow(r,id){r.dataset.state=effective(id);r.querySelectorAll('.selection-choice').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.state===effective(id))));}
function schedule(){clearTimeout(timer);if(!blocked&&!retryPaused&&!needsLogin)timer=setTimeout(()=>flush().catch(()=>{}),450);}
function choose(id,choice,r){
  const next=effective(id)===choice?'pending':choice;
  // Keep even if this equals the last server value: a pending request may be
  // saving an earlier value for this same ID.
  pending.set(id,next);preserve();updateCounts();setControls();
  if($('filter').value==='all')refreshRow(r,id);else paint();
  if(!blocked){retryPaused=false;toast('保存待ち…');schedule();}
}
async function load({reapply=false,discard=false}={}){
  try{
    const data=await api();
    needsLogin=false;
    retryPaused=false;
    if(discard)pending.clear();
    else if(!state){const saved=readLocal();if(saved){pending=new Map(saved.changes);blocked=!!saved.blocked||saved.revision!==data.revision||saved.source!==data.source_revision;}}
    else if(reapply||!pending.size)blocked=false;
    else if(data.revision!==state.revision||data.source_revision!==state.source_revision)blocked=true;
    setState(data);
    const unknown=[...pending.keys()].filter(id=>!entriesById.has(id));
    // Never silently discard no-longer-visible decisions.
    if(unknown.length){blocked=true;toast(`${unknown.length}件が現在の閲覧対象から外れています。JSONを出力してから保留を破棄できます。`,true);}
    else if(blocked)toast('別の端末で更新されました。保留変更を確認して再適用してください。',true);
    else if(pending.size){toast('復元した保留変更を保存します…');preserve();schedule();}
    else toast(data.revision?`保存済み ・ 版 ${data.revision}`:'全件未判定 ・ 自動保存');
    if(!blocked)preserve();
    paint();
  }catch(e){if(e.code==='editor_auth_required'){showLogin(e.message);}else{toast(`読み込みに失敗：${e.message}`,true);$('reload').hidden=false;}}
}
function showLogin(message){needsLogin=true;retryPaused=true;clearTimeout(timer);$('loginHelp').textContent=message+' いつもの編集ページと同じ認証を使います。';toast('ログインが必要です。',true);setControls();}
async function flush(share=false){
  clearTimeout(timer);
  if(busy){await busy;if(blocked)throw new Error('保存の競合');if(share||pending.size)return flush(share);return state;}
  if(!state||blocked||needsLogin)throw new Error('再読み込みまたはログインが必要です');
  if(!pending.size&&!share)return state;
  retryPaused=false;
  const sent=new Map(pending);
  const input={expected_revision:state.revision,source_revision:state.source_revision,changes:[...sent].map(([id,s])=>({id,state:s})),share};
  const task=(async()=>{
    try{
      toast('保存中…');
      const answer=await api({method:'PUT',body:JSON.stringify(input)});
      state={...state,...answer};
      for(const [id,s] of sent)if(pending.get(id)===s)pending.delete(id);
      preserve();updateCounts();
      for(const r of $('rows').children)refreshRow(r,r.dataset.id);
      toast(`保存済み ・ 版 ${state.revision}${state.shared_revision===state.revision?' ・ 共有済み':''}`);
      return state;
    }catch(e){
      blocked=e.status===409;retryPaused=true;
      preserve();
      if(e.code==='editor_auth_required'){showLogin(e.message);throw e;}
      toast(blocked?'別端末または熟語データの更新を検出。保留変更を保持しています。':`保存失敗：${e.message}。端末の下書きを保持しています。`,true);
      throw e;
    }
  })();
  busy=task;setControls();
  try{return await task;}finally{busy=null;setControls();if(pending.size&&!blocked&&!retryPaused)schedule();}
}
$('rows').addEventListener('click',e=>{const b=e.target.closest('.selection-choice'),r=b?.closest('.selection-row');if(b&&r)choose(r.dataset.id,b.dataset.state,r);});
$('query').addEventListener('input',()=>{page=0;paint();});$('filter').addEventListener('change',()=>{page=0;paint();});
function pageMove(delta){page+=delta;paint();window.scrollTo({top:0,behavior:'instant'});}
$('previous').addEventListener('click',()=>pageMove(-1));$('next').addEventListener('click',()=>pageMove(1));
$('theme').addEventListener('click',()=>{const dark=document.documentElement.dataset.theme==='dark'||(!document.documentElement.dataset.theme&&matchMedia('(prefers-color-scheme:dark)').matches);document.documentElement.dataset.theme=dark?'light':'dark';try{localStorage.setItem('vocab-setting-theme',document.documentElement.dataset.theme)}catch{}});
$('save').addEventListener('click',()=>flush().catch(()=>{}));
$('reload').addEventListener('click',()=>load());
async function loginFromSelection(){const buttons=[$('login'),$('loginTop')];if(buttons.some(b=>b.disabled))return;buttons.forEach(b=>b.disabled=true);toast('認証ページを開いています…');try{await startEditorLogin();}catch(e){buttons.forEach(b=>b.disabled=false);showLogin(e.message||'ログインを開始できませんでした。');}}
$('login').addEventListener('click',loginFromSelection);$('loginTop').addEventListener('click',loginFromSelection);
// OAuth navigation never resolves on the departing page. Back/forward-cache
// can restore that exact page (including disabled controls).
window.addEventListener('pageshow',event=>{
  if(!event.persisted)return;
  $('login').disabled=false;$('loginTop').disabled=false;
  if(needsLogin)load();
});
$('recover').addEventListener('click',async()=>{if(confirm('他端末の最新の版へ、保留中の選定変更を再適用しますか？同じ熟語の変更はこの端末の判定が優先されます。'))await load({reapply:true});});
$('discard').addEventListener('click',async()=>{if(confirm('この端末に残っている保留変更を破棄しますか？保存済みの他端末の判定は維持されます。')){blocked=false;await load({discard:true});}});
function exportRows(){return [...entriesById.values()].map(e=>({id:e.id,no:e.no,phrase:e.phrase,meanings:e.meanings,alternate_forms:e.alternate_forms,memo:e.memo,state:effective(e.id)}));}
function download(content,type,name){const url=URL.createObjectURL(new Blob([content],{type})),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),3000);}
function csvCell(value){let s=String(value??'');if(/^[\s]*[=+\-@]/.test(s))s="'"+s;return '"'+s.replaceAll('"','""')+'"';}
$('exportCsv').addEventListener('click',()=>{if(!state)return;const lines=[['番号','熟語','和訳','状態','stable_id','別形','短メモ'],...exportRows().map(e=>[e.no,e.phrase,e.meanings.join(' ／ '),LABEL[e.state],e.id,(e.alternate_forms||[]).join(' / '),e.memo])];download('\uFEFF'+lines.map(r=>r.map(csvCell).join(',')).join('\r\n'),'text/csv;charset=utf-8','crossover-idiom-selection.csv');});
$('exportJson').addEventListener('click',()=>{if(!state)return;download(JSON.stringify({format:'crossover-idiom-selection-v1',list_id:state.list_id,revision:state.revision,source_revision:state.source_revision,rows:exportRows(),unapplied:[...pending]},null,2),'application/json','crossover-idiom-selection.json');});
$('importJson').addEventListener('change',async()=>{
  const f=$('importJson').files[0];$('importJson').value='';if(!f||!state)return;
  try{if(f.size>3000000)throw new Error('ファイルが大きすぎます');const data=JSON.parse(await f.text());
    if(data.format!=='crossover-idiom-selection-v1'||data.list_id!==state.list_id||!Array.isArray(data.rows)||data.rows.length>2000)throw new Error('選定JSON形式ではありません');
    const proposed=new Map();let unknown=0;
    for(const r of data.rows){if(typeof r.id!=='string'||!validState(r.state)||proposed.has(r.id))throw new Error('IDまたは状態が不正です');proposed.set(r.id,r.state);if(!entriesById.has(r.id))unknown++;}
    if(unknown)throw new Error(`現行にない${unknown}件があります。安全のため復元を保留しました`);
    const changed=[...proposed].filter(([id,s])=>effective(id)!==s);
    if(changed.length&&confirm(`現在表示中の熟語の判定 ${changed.length}件をJSONの内容に置き換えますか？元の教材は変更しません。`)){
      for(const [id,s] of changed)pending.set(id,s);retryPaused=false;preserve();paint();toast('復元した判定を保存します…');schedule();
    }
  }catch(e){toast(`復元できません：${e.message}`,true);}
});
$('share').addEventListener('click',async()=>{
  try{
    const data=await flush(true);const c=data.shared?.counts||data.counts;
    $('shareText').value=`Crossoverの熟語選定結果を確認してください。共有版 ${data.shared_revision}（入れる ${c.include}件、入れない ${c.exclude}件、未判定 ${c.pending}件）。まだ熟語帳は変更せず、まず整理案を確認したいです。`;
    $('copyStatus').textContent='';$('sharedDialog').showModal();
  }catch{}
});
$('copy').addEventListener('click',async()=>{try{await navigator.clipboard.writeText($('shareText').value);$('copyStatus').textContent='コピーしました。dotのチャットに貼り付けてください。';}catch{$('shareText').focus();$('shareText').select();$('copyStatus').textContent='文章を選択しました。コピーしてください。';}});
$('closeDialog').addEventListener('click',()=>$('sharedDialog').close());
window.addEventListener('beforeunload',event=>{if(pending.size&&!persisted){event.preventDefault();event.returnValue='';}});
load();
