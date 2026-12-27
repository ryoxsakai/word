const prefix=(/^(localhost|127\.0\.0\.1)$/.test(location.hostname)?'/mcp-viewer':'https://vocab.lrnr.jp/mcp-viewer')+'/api/lists/';
const CACHE_NAME='vocab-static-chapters-v1';
let boot,epoch=0,bootstrapWrites=Promise.resolve();
try {boot=JSON.parse(document.getElementById('static-viewer-bootstrap')?.textContent||'null');} catch {}
const embedded=document.getElementById('wordList')?.innerHTML||'';
const memory=new Map(),pending=new Map();
function chapterKey(list,chapter){return `${list}:${chapter.kind}:${chapter.chapter}:${chapter.hash}`;}
function keyRequest(url){return new Request(new URL(url,location.origin));}
function persistentEnabled(){try{return localStorage.getItem('vocab-viewer-cache-enabled')!=='0';}catch{return false;}}
async function getCache(){try{if(persistentEnabled())return await caches.open(CACHE_NAME);}catch{}return null;}
function descriptor(snapshot,kind,section){return Object.values(snapshot?.chapters||{}).find(c=>c.kind===kind&&c.sections.map(String).includes(String(section)));}
function remember(key,html){memory.delete(key);memory.set(key,html);if(memory.size>64)memory.delete(memory.keys().next().value);}
if(boot?.firstChapter!=null){const chapter=Object.values(boot.chapters||{}).find(c=>c.kind==='viewer'&&String(c.chapter)===String(boot.firstChapter));if(chapter)remember(chapterKey(boot.index.list.id,chapter),embedded);}
export const hasEmbeddedChapter=()=>boot?.firstChapter!=null;
export const activeStaticBootstrap=()=>boot;
export function restoreStaticBootstrap(snapshot){epoch++;boot=snapshot;if(snapshot?.revision&&snapshot.index?.list?.id)persistBootstrap(snapshot.index.list.id,snapshot);}
export function revisionPath(path,revision){if(!revision)return path;return `${path}${path.includes('?')?'&':'?'}revision=${encodeURIComponent(revision)}`;}
export async function staticVersion(list){
 const options={cache:'no-store'};
 if(typeof AbortSignal!=='undefined'&&typeof AbortSignal.timeout==='function')options.signal=AbortSignal.timeout(10000);
 const response=await fetch(`${prefix}${encodeURIComponent(list)}/viewer/version`,options);
 if(!response.ok)throw new Error(`更新確認 HTTP ${response.status}`);
 const status=await response.json();
 if(!status?.revision||typeof status.pending!=='boolean')throw new Error('更新状況を確認できませんでした');
 return status;
}
export function sameListVersion(snapshot,status){
 if(!snapshot?.revision||(snapshot.listRevision||snapshot.revision)!==(status?.listRevision||status?.revision))return false;
 const hashes=value=>Object.entries(value?.chapters||{}).sort(([a],[b])=>a.localeCompare(b)).map(([key,chapter])=>[key,chapter.hash,chapter.sections]);
 return JSON.stringify(hashes(snapshot))===JSON.stringify(hashes(status));
}
function persistBootstrap(list,snapshot){
 const generation=epoch;
 bootstrapWrites=bootstrapWrites.catch(()=>{}).then(async()=>{
  if(generation!==epoch||boot!==snapshot||!persistentEnabled())return;
  const cache=await getCache();if(!cache||generation!==epoch||boot!==snapshot)return;
  await cache.put(keyRequest(`${prefix}${encodeURIComponent(list)}/viewer/bootstrap?device=last`),new Response(JSON.stringify(snapshot),{headers:{'content-type':'application/json'}}));
 }).catch(()=>{});
}
// When other notebooks publish, rebase this unchanged list to a newer manifest
// without downloading the same index or chapter data again.
export function adoptStaticVersion(list,status){
 if(!sameListVersion(boot,status)||boot.index?.list?.id!==list)return false;
 if(boot.revision===status.revision)return true;
 boot.revision=status.revision;
 persistBootstrap(list,boot);
 return true;
}
const validBoot=(value,list)=>value?.index?.list?.id===list&&!!value.chapters&&!!value.revision;
export async function staticBootstrap(list,{force=false,revision=null}={}) {
 if(validBoot(boot,list)&&!force&&(!revision||boot.revision===revision)){persistBootstrap(list,boot);return boot;}
 if(validBoot(boot,list)&&revision&&boot.revision===revision)return boot;
 const generation=++epoch;
 const existing=boot?.index?.list?.id===list?boot:null;
 const base=`${prefix}${encodeURIComponent(list)}/viewer/bootstrap`;
 const cache=await getCache(), cacheKey=keyRequest(`${base}?device=last`);
 if(generation!==epoch)return null;
 if(!force&&!revision&&cache){try{const saved=await cache.match(cacheKey);const value=saved&&await saved.json();if(generation!==epoch)return null;if(validBoot(value,list)){boot=value;return boot;}}catch{}}
 // A pre-version embedded page may remain during deployment. Reuse its first paint,
 // but do not use its old index with live unpinned requests.
 if(!revision&&existing&&!existing.revision){try{revision=(await staticVersion(list)).revision;}catch{}}
 try{
  const response=await fetch(revisionPath(base,revision),{cache:force?'reload':'default'});
  if(!response.ok)throw new Error(`閲覧情報 HTTP ${response.status}`);
  const next=await response.json();
  if(generation!==epoch)return null;
  if(!validBoot(next,list)||(revision&&(next.revision!==revision||response.headers.get('x-viewer-revision')!==revision)))throw new Error('閲覧版を確認できませんでした');
  boot=next;
  persistBootstrap(list,boot);
  return boot;
 }catch(error){if(!force&&existing)return existing;throw error;}
}
export function staticChapterDescriptor(kind,section) {return descriptor(boot,kind,section);}
// Raw JSON may contain fields that are not rendered in chapter HTML. Cache the
// JSON by complete list revision, independent of the HTML content hash.
export function staticSectionCacheToken(){return boot?.listRevision||boot?.revision||null;}
export async function staticChapterHtml(list,kind,section,{force=false}={}) {
 const snapshot=boot,chapter=descriptor(snapshot,kind,section);
 if(!chapter||snapshot.index?.list?.id!==list)return null;
 const key=chapterKey(list,chapter),generation=epoch;
 const current=()=>generation===epoch&&boot===snapshot;
 if(!force&&memory.has(key))return memory.get(key);
 const pendingKey=`${generation}:${key}:${force?'force':'normal'}`;
 if(pending.has(pendingKey))return pending.get(pendingKey);
 const task=(async()=>{
  const url=`${prefix}${encodeURIComponent(list)}/${kind}/chapters/${encodeURIComponent(chapter.chapter)}`;
  const cacheKey=keyRequest(`${url}?v=${encodeURIComponent(chapter.hash)}`);
  const cache=await getCache();
  if(!current())return null;
  if(!force&&cache){try{const saved=await cache.match(cacheKey);if(saved){const html=await saved.text();if(!current())return null;remember(key,html);return html;}}catch{}}
  // Without the manifest revision only already-cached/embedded bodies are safe.
  if(!snapshot.revision)throw new Error('閲覧版を確認できません。最新版を読み込んでください。');
  let revision=snapshot.revision;
  let response=await fetch(revisionPath(url,revision),{cache:force?'reload':'default'});
  if(response.status===410&&current()) {
   // Historical pins expire. An unchanged list is safely rebased to the newer
   // global manifest; a changed list must be adopted as a full new index.
   const status=await staticVersion(list);
   if(current()&&adoptStaticVersion(list,status)){revision=status.revision;response=await fetch(revisionPath(url,revision),{cache:'reload'});}
  }
  if(!response.ok){const error=new Error(`Chapter ${response.status}`);error.status=response.status;throw error;}
  if(response.headers.get('x-chapter-hash')!==chapter.hash||response.headers.get('x-viewer-revision')!==revision)throw new Error('閲覧版が一致しません');
  const html=await response.text();if(!current())return null;
  remember(key,html);
  if(cache&&persistentEnabled())await cache.put(cacheKey,new Response(html,{headers:{'content-type':'text/html'}})).catch(()=>{});
  return current()?html:null;
 })();pending.set(pendingKey,task);try{return await task;}finally{if(pending.get(pendingKey)===task)pending.delete(pendingKey);}
}
export function applyStaticWordChapter(root,html,onLoaded) {
 const template=document.createElement('template');template.innerHTML=html;
 for(const entry of template.content.querySelectorAll('[data-section-entries]')) {
  const key=entry.dataset.sectionEntries,target=root.querySelector(`[data-section-entries="${CSS.escape(key)}"]`);
  if(target){target.replaceWith(entry);entry.closest('.section-group')?.classList.add('is-loaded');onLoaded(key);}
 }
}
export async function clearStaticChapterCache(){epoch++;pending.clear();memory.clear();await bootstrapWrites;try{await caches.delete(CACHE_NAME);}catch{}}
