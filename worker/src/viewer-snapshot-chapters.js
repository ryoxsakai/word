import { idiomReferenceNames } from '../../public/shared/idiom-forms.js';
import { indexKey, wordSection, idiomSection, scopeKey, searchWords } from './viewer-snapshot-build.js';
import { groupIdiomEntries } from '../../public/shared/idioms.js';
import { renderWordChapter, renderIdiomChapter } from '../../public/viewer/static-chapter.js';
export const chapterKey=(list,kind,chapter)=>scopeKey({list_id:list,kind:`${kind}-chapter`,section_key:String(chapter)});
const read=async(env,entry)=>entry?(await env.VIEWER_SNAPSHOTS.get(entry.key))?.json():null;
function chapterFor(index,kind,section) {
 if(kind==='viewer')return index?.sections.find(s=>String(s.key)===String(section))?.chapterKey;
 return index?.chapters.find(c=>c.sections.some(s=>String(s.key)===String(section)))?.key;
}
export async function markChapters(env,stage,job,old,result) {
 stage.chapters ||= {}; stage.pendingChapters ||= {};
 const {list_id:list,kind,section_key:section}=job;
 const clear=key=>{const job=stage.pendingChapters[key],prior=job?.progress;if(prior||job?.fragmentId){stage.cleanupFragments ||= [];stage.cleanupFragments.push(...(prior?.parts||[]),...(prior?.searchParts||[]));if(job.fragmentId){const at=prior?.next||0;stage.cleanupFragments.push(`fragments/${job.fragmentId}/${at}.html`,`fragments/${job.fragmentId}/${at}.json`);}}delete stage.pendingChapters[key];};
 const mark=(type,key)=>{if(key!=null){const id=chapterKey(list,type,key);clear(id);stage.pendingChapters[id]={list,kind:type,chapter:String(key)};}};
 if(kind==='word-section'||kind==='idiom-section') {
  const type=kind==='word-section'?'viewer':'idioms';
  const index=await read(env,stage.files[indexKey(list,type==='viewer'?'viewer-index':'idiom-index')]);
  mark(type,chapterFor(index,type,section));
  // Existing HTML also identifies the old chapter when a section moves/deletes.
  for(const descriptor of Object.values(stage.chapters))if(descriptor.list===list&&descriptor.kind===type&&descriptor.sections.includes(section))mark(type,descriptor.chapter);
  return;
 }
 if(!['viewer-index','idiom-index'].includes(kind))return;
 const type=kind==='viewer-index'?'viewer':'idioms';
 const before=await read(env,old), after=result?.data;
 if(!after){for(const [key,c]of Object.entries(stage.chapters))if(c.list===list)delete stage.chapters[key];for(const [key,c]of Object.entries(stage.pendingChapters))if(c.list===list)clear(key);return;}
 const previousItems=new Map((before?.[type==='viewer'?'words':'entries']||[]).map(w=>[w.id||w.key,w]));
 const nextItems=new Map((after[type==='viewer'?'words':'entries']||[]).map(w=>[w.id||w.key,w]));
 const changedTerms=new Set();
 // The viewer index contains editorial metadata (synonyms/antonyms etc.)
 // as well as reference identity. An editorial change rebuilds its own
 // chapter, but is not a new reference target for every chapter in the book.
 const wordReferenceFields=w=>w&&[w.spelling,w.branch,w.seqNo,w.phrases,w.derivatives,w.tags];
 const numberedIdioms=index=>new Map(groupIdiomEntries(index?.entries||[],index?.chapters||[]).flatMap(c=>c.sections.flatMap(s=>s.items.map(e=>[e.key,e.no]))));
 const oldNumbers=type==='idioms'?numberedIdioms(before):new Map();
 const newNumbers=type==='idioms'?numberedIdioms(after):new Map();
 for(const id of new Set([...previousItems.keys(),...nextItems.keys()])) {
  const a=previousItems.get(id),b=nextItems.get(id);
  if(JSON.stringify(a)===JSON.stringify(b)&&oldNumbers.get(id)===newNumbers.get(id))continue;
  for(const [item,index]of [[a,before],[b,after]])if(item){
   mark(type,chapterFor(index,type,item.sectionKey));
   // Headword numbers also appear through phrase, derivative and typed
   // references in other chapters. Rebuild them when either old/new owner
   // or placement changes, including an alias that has become ambiguous.
   if(type==='viewer'&&JSON.stringify(wordReferenceFields(a))===JSON.stringify(wordReferenceFields(b)))continue;
   const terms=type==='idioms'?[item.key,...idiomReferenceNames(item)]:
    [item.spelling,...(item.phrases||[]),...(item.derivatives||[]).map(d=>typeof d==='string'?d:d.word)];
   for(const t of terms)if(typeof t==='string'&&t){
    const key=t.toLowerCase().trim();changedTerms.add(key);
    if(type==='idioms')changedTerms.add(key.replace(/v-ed/g,'vpp').replace(/’/g,"'").replace(/\s+/g,' '));
    changedTerms.add((type==='idioms'?'idiom:':'word:')+key);
   }
  }
 }
 const oldChapters=new Map((before?.chapters||[]).map(c=>[String(c.key),c]));
 for(const c of after.chapters)if(JSON.stringify(oldChapters.get(String(c.key)))!==JSON.stringify(c))mark(type,c.key);
 if(type==='viewer') {
  const oldSections=new Map((before?.sections||[]).map(s=>[s.key,s]));
  for(const s of after.sections)if(JSON.stringify(oldSections.get(s.key))!==JSON.stringify(s))mark(type,s.chapterKey);
  if(JSON.stringify(before?.groups)!==JSON.stringify(after.groups))for(const g of after.groups)mark(type,g.chapterKey);
 }
 for(const c of Object.values(stage.chapters))if(c.list===list&&(c.dependencies||[]).some(t=>changedTerms.has(t)||changedTerms.has(t.replace(/v-ed/g,'vpp').replace(/’/g,"'").replace(/\s+/g,' '))))mark(c.kind,c.chapter);
 // Keep conservative invalidation for structural fields and older manifests.
 // Plain memo text never acquires links; explicit references register dependencies above.
 if(changedTerms.size)for(const chapter of Object.values(stage.chapters)) {
  if(chapter.list!==list||chapter.kind!=='viewer'||!chapter.search)continue;
  const words=await read(env,chapter.search);
  if(words?.some(w=>[...changedTerms].some(term=>w.text.replace(/\s+/g,' ').includes(term))))mark('viewer',chapter.chapter);
 }

}
export async function buildChapter(env,stage,job) {
 const index=await read(env,stage.files[indexKey(job.list,'viewer-index')]);
 const idioms=await read(env,stage.files[indexKey(job.list,'idiom-index')]);
 if(!index)return null;
 const sections=job.kind==='viewer'?index.sections.filter(s=>String(s.chapterKey)===job.chapter).map(s=>s.key):idioms?.chapters.find(c=>String(c.key)===job.chapter)?.sections.map(s=>s.key)||[];
 if(!sections.length)return null;
 const progress=job.progress ||= {next:0,parts:[],dependencies:[],searchParts:[]};
 const resumedLegacy=job.kind==='viewer'&&progress.next>0&&!progress.searchParts;
 if(resumedLegacy)progress.legacySearch=true;
 progress.searchParts ||= [];
 // Bound CPU per alarm, including expensive note/cross-reference rendering.
 const selected=sections.slice(progress.next,progress.next+2);
 const loaded=await Promise.all(selected.map(key=>read(env,stage.files[job.kind==='viewer'?wordSection(job.list,key):idiomSection(job.list,key)])));
 const shards=Object.fromEntries(selected.map((key,i)=>[key,loaded[i]||{words:[],entries:[]} ]));
 const rendered=job.kind==='viewer'?renderWordChapter(index,idioms,job.chapter,shards,new Set(selected)):renderIdiomChapter(index,idioms,job.chapter,shards,new Set(selected));
 const fragmentId=job.fragmentId ||= crypto.randomUUID();
 const partKey=`fragments/${fragmentId}/${progress.next}.html`;
 const searchKey=`fragments/${fragmentId}/${progress.next}.json`;
 await env.VIEWER_SNAPSHOTS.put(partKey,rendered.html,{httpMetadata:{contentType:'text/html; charset=utf-8'}});
 progress.parts.push(partKey);progress.next+=selected.length;
 if(job.kind==='viewer'&&!progress.legacySearch){await env.VIEWER_SNAPSHOTS.put(searchKey,JSON.stringify(searchWords(loaded.flatMap(s=>s?.words||[]))),{httpMetadata:{contentType:'application/json'}});progress.searchParts.push(searchKey);}
 progress.dependencies=[...new Set([...progress.dependencies,...rendered.dependencies])];
 if(progress.next<sections.length)return {pending:true};
 // Bound final assembly as well; a large chapter may have dozens of shards.
 const gather=async(keys,load)=>{const values=[];for(let offset=0;offset<keys.length;offset+=6)values.push(...await Promise.all(keys.slice(offset,offset+6).map(load)));return values;};
 const html=(await gather(progress.parts,async key=>(await env.VIEWER_SNAPSHOTS.get(key)).text())).join('');
 let search=null;
 if(job.kind==='viewer') {
  if(progress.legacySearch) {const bodies=await gather(sections,key=>read(env,stage.files[wordSection(job.list,key)]));search=searchWords(bodies.flatMap(s=>s?.words||[]));}
  else search=(await gather(progress.searchParts,async key=>(await env.VIEWER_SNAPSHOTS.get(key)).json())).flat();
 }
 return {html,dependencies:progress.dependencies,list:job.list,kind:job.kind,chapter:job.chapter,sections,search};

}
export async function buildHomePage(env,stage) {
 const list='crossover-v3',index=await read(env,stage.files[indexKey(list,'viewer-index')]);
 if(!index)return null;
 const idioms=await read(env,stage.files[indexKey(list,'idiom-index')]);
 const first=stage.chapters[chapterKey(list,'viewer',index.chapters[0]?.key)];
 if(!first)return null;
 const object=await env.VIEWER_SNAPSHOTS.get(first.key),html=await object.text();
 const chapters=Object.fromEntries(Object.entries(stage.chapters).filter(([,c])=>c.list===list).map(([key,c])=>[key,{hash:c.hash,kind:c.kind,chapter:c.chapter,sections:c.sections}]));
 const bootstrap={index,idioms,chapters,firstChapter:index.chapters[0].key,revision:stage.revision,listRevision:stage.listRevisions?.[list]?.revision||stage.revision};
 const template=await env.ASSETS.fetch(new Request('https://assets/'));
 if(!template.ok)throw new Error('Viewer HTML template unavailable');
 return (await template.text()).replace(/<link rel="preload" as="fetch"[^>]+>/,'')
  .replace(/(src|href)="\.\/(viewer|shared)\/([^"]+)"/g,'$1="/mcp-viewer-assets/$2/$3"')
  .replace(/(<main[^>]+id="wordList"[^>]*>)[\s\S]*?(<\/main>)/,(all,start,end)=>start+html+end)
  .replace('</head>',`<script id="static-viewer-bootstrap" type="application/json">${JSON.stringify(bootstrap).replace(/</g,'\\u003c')}</script></head>`);
}
