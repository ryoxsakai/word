import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const source=readFileSync(new URL('../../public/viewer/static-client.js',import.meta.url),'utf8').replaceAll('export ','');
const bootstrap=(hash,revision=hash,listRevision=hash)=>({revision,listRevision,index:{list:{id:'book'}},firstChapter:'1',chapters:{one:{kind:'viewer',chapter:'1',sections:['a'],hash:'stable'},two:{kind:'viewer',chapter:'2',sections:['b'],hash}}});
let current=bootstrap('old'),calls=[],held,release,online=true,pendingStatus=false;
const cached=new Map(),versions=new Map([[current.revision,current]]);
const sandbox={document:{getElementById:id=>id==='static-viewer-bootstrap'?{textContent:JSON.stringify(current)}:{innerHTML:'FIRST READY'}},location:{origin:'https://vocab.lrnr.jp',hostname:'vocab.lrnr.jp'},localStorage:{getItem:()=>null},Request,Response,URL,Map,JSON,
 caches:{open:async()=>({match:async key=>cached.get(key.url)?.clone(),put:async(key,response)=>cached.set(key.url,response)}),delete:async()=>cached.clear()},
 fetch:async raw=>{const url=new URL(raw);calls.push(raw);if(!online)throw new Error('offline');if(url.pathname.endsWith('/version'))return Response.json({revision:current.revision,listRevision:current.listRevision,chapters:current.chapters,pending:pendingStatus});const selected=versions.get(url.searchParams.get('revision'))||current;if(url.pathname.endsWith('/bootstrap'))return Response.json(selected,{headers:{'x-viewer-revision':selected.revision}});if(held){const wait=held;held=null;await wait;}return new Response('CHAPTER READY',{headers:{'x-chapter-hash':url.pathname.endsWith('/1')?selected.chapters.one.hash:selected.chapters.two.hash,'x-viewer-revision':selected.revision}});}};
vm.createContext(sandbox);vm.runInContext(source,sandbox);
const run=code=>vm.runInContext(code,sandbox);
assert.equal(await run("staticChapterHtml('book','viewer','a')"),'FIRST READY');assert.equal(calls.length,0,'embedded first chapter requires no request');
assert.equal(await run("staticChapterHtml('book','viewer','b')"),'CHAPTER READY');
assert.ok(calls.at(-1).endsWith('revision=old'),'chapter reads pin the global manifest');
await run("staticBootstrap('book',{force:true})");calls=[];
assert.equal(await run("staticChapterHtml('book','viewer','b')"),'CHAPTER READY');assert.equal(calls.length,0,'unchanged chapter comes from device cache');
current=bootstrap('old','global-new','old');versions.set(current.revision,current);
assert.equal(await run("(async()=>sameListVersion(activeStaticBootstrap(),await staticVersion('book')))()"),true);
assert.equal(await run("(async()=>adoptStaticVersion('book',await staticVersion('book')))()"),true);
assert.equal(run('activeStaticBootstrap().revision'),'global-new');
assert.ok(calls.every(url=>url.endsWith('/version')),'other list publication only probes the lightweight status');
current=bootstrap('new');versions.set(current.revision,current);await run("staticBootstrap('book',{force:true,revision:'new'})");calls=[];
assert.equal(await run("staticChapterHtml('book','viewer','a')"),'FIRST READY');assert.equal(calls.length,0,'stable unchanged chapter is reused across publication');
await run("staticChapterHtml('book','viewer','b')");assert.equal(calls.length,1,'updated chapter bypasses old hash cache');
assert.ok(calls[0].endsWith('revision=new'));
await run('clearStaticChapterCache()');held=new Promise(r=>release=r);
const old=run("staticChapterHtml('book','viewer','b')");
await new Promise(r=>setTimeout(r,0));
current=bootstrap('newer');versions.set(current.revision,current);await run("staticBootstrap('book',{force:true,revision:'newer'})");release();assert.equal(await old,null,'stale request may not apply to a newer visible revision');calls=[];
await run("staticChapterHtml('book','viewer','b')");assert.equal(calls.length,1,'in-flight old response cannot repopulate refreshed memory');
await run('bootstrapWrites');
run('boot=null');online=false;calls=[];
assert.equal((await run("staticBootstrap('book')")).revision,'newer','cold document restores persistent bootstrap even offline');
assert.equal(calls.length,0,'offline cache startup makes no full bootstrap request');
online=true;pendingStatus=true;
assert.equal((await run("staticVersion('book')")).pending,true,'pending status is not a completed publication');
console.log('Static chapters: embedded content, persistent startup, list revision, targeted cache, pinning and races passed');

// Reducing the regex dictionary must preserve visible cross-reference markup.
const {chapterContext}=await import('../../public/viewer/static-chapter.js');
const index={words:[{id:'a',spelling:'alpha',branch:0,seqNo:'1',phrases:['alpha beta']},{id:'b',spelling:'beta',branch:0,seqNo:'2',derivatives:[{word:'betas'}]},...Array.from({length:300},(_,n)=>({id:`unused-${n}`,spelling:`unused${n}`,branch:0,seqNo:String(n+3)}))]};
for(const note of ['betaも参照。','alpha beta is related to betas.','##beta## and ##beta|別表記##','**beta** and /beta/','unrelated text']) {
 const full=chapterContext(index,null),scoped=chapterContext(index,null,{spelling:'alpha',notes:note});
 assert.equal(scoped.renderNotesMarkup(note,{currentHeadword:'alpha'}),full.renderNotesMarkup(note,{currentHeadword:'alpha'}));
}
console.log('Scoped cross-reference dictionary preserves complete-renderer output');

const idiomIndex={entries:[{key:'carry',phrase:'carry O out',sectionKey:'carry-section',meanings:[{meaning:'実行する',refs:[]}]}],chapters:[{key:'verbs',sections:[{key:'carry-section'}]}]};
const spacedNote='[ref]carry   out A[/ref]も参照。';
const scopedObject=chapterContext(index,idiomIndex,{notes:spacedNote});
assert.match(scopedObject.renderNotesMarkup(spacedNote),/<strong>carry O out<\/strong>/);
assert.match(scopedObject.renderNotesMarkup(spacedNote),/data-idiom-id="carry"/);
assert.equal(scopedObject.renderNotesMarkup('carry   out Aも参照。'),'carry   out Aも参照。');

// An idiom rename must rebuild chapters with explicit references to its alternate spellings.
const {idiomReferenceNames}=await import('../../public/shared/idiom-forms.js');
const publicationSource=readFileSync(new URL('../../worker/src/viewer-snapshot-chapters.js',import.meta.url),'utf8').split('export async function buildChapter')[0].replace(/^import .*;$/gm,'').replaceAll('export ','');
const scopeKey=({list_id,kind,section_key=''})=>JSON.stringify([list_id,kind,section_key]);
const {groupIdiomEntries}=await import('../../public/shared/idioms.js');
const publication=vm.createContext({idiomReferenceNames,scopeKey,groupIdiomEntries});
vm.runInContext(publicationSource+'\nthis.markChapters=markChapters;this.chapterKey=chapterKey;',publication);
const {markChapters,chapterKey}=publication;
const oldIdioms={...idiomIndex,entries:idiomIndex.entries.map(e=>({...e,sectionKey:'carry-section'}))};
const newIdioms={...oldIdioms,entries:oldIdioms.entries.map(e=>({...e,phrase:'carry O off'}))};
const chapterId=chapterKey('book','viewer','1');
const stage={chapters:{[chapterId]:{list:'book',kind:'viewer',chapter:'1',sections:['a'],dependencies:['idiom:carry out a'],search:{key:'search'}}}};
const objects=new Map([['old',oldIdioms],['search',[{text:'carry   out A'.toLowerCase()}]]]);
await markChapters({VIEWER_SNAPSHOTS:{get:async key=>({json:async()=>objects.get(key)})}},stage,{list_id:'book',kind:'idiom-index'},{key:'old'},{data:newIdioms});
assert.ok(stage.pendingChapters[chapterId], 'explicit references must be rebuilt after a heading changes');
console.log('Static chapters: explicit idiom links and targeted reference invalidation passed');

const {renderWordEntry} = await import('../../public/viewer/word-entry.js');
const lead = {id:'lead', spelling:'lead', senses:[
  {pos:'動', meaning:'案内する', pronunciation:' /liːd/ '},
  {pos:'動', meaning:'導く', pronunciation:'liːd', isPrimary:true},
  {pos:'名', meaning:'鉛', pronunciation:'led'},
  {pos:'名', meaning:'先頭', pronunciation:' '}
]};
for (const edit of [null, {selected:true}]) {
  const html = renderWordEntry(lead, {...chapterContext(index,null), edit});
  for (const [i, sense] of lead.senses.slice(0,3).entries()) {
    const attr = edit ? ` data-edit="senses.${i}.pronunciation"` : '';
    const ipa = i === 2 ? 'led' : 'liːd';
    assert.ok(html.includes(`${sense.meaning}</span><span class="pronunciation-inline sense-pron"${attr}>/${ipa}/</span>`));
  }
  assert.equal(html.match(/class="pronunciation-inline sense-pron"/g).length,3);
}
