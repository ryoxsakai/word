import assert from 'node:assert/strict';
import { test } from 'node:test';
import { build } from 'esbuild';

const bundle=await build({stdin:{contents:"export { serveViewerSnapshot } from './src/viewer-snapshots.js'",resolveDir:new URL('../',import.meta.url).pathname},bundle:true,format:'esm',platform:'browser',write:false});
const {serveViewerSnapshot}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].text).toString('base64'));
const R1='11111111-1111-4111-8111-111111111111', R2='22222222-2222-4222-8222-222222222222';
const list='scope-a', other='scope-b';
const key=(kind,sec='',scope=list)=>JSON.stringify([scope,kind,sec]);
const base='/mcp-viewer/api/lists/'+list;
function fixture() {
 const objects=new Map();
 const state={dirty:null,status:{state:'ready',pending:false,pendingLists:[],revision:R2},dbReads:0,statusReads:0,wakes:0,failStatus:false,failDB:false,hangStatus:false};
 function manifest(revision, text, listRevision=revision) {
  const files={}, chapters={};
  const save=(id,data)=>{const object=`objects/${revision}-${id}`;objects.set(object,data);return {key:object};};
  files[key('viewer-index')]=save('index',{list:{id:list,name:text},sections:[{key:'1'}]});
  files[key('viewer-index','',other)]=save('other-index',{list:{id:other},sections:[]});
  files[key('word-section','1')]=save('section',{words:[{id:text}]});
  files[key('idiom-index')]=save('idiom-index',{managed:true,entries:[{id:'i',sectionKey:'s'}],chapters:[{key:'c',sections:[{key:'s'}]}]});
  files[key('idiom-section','s')]=save('idiom-section',{entries:[{id:text+'-idiom'}]});
  chapters[key('viewer-chapter','c')]={...save('chapter','<p>'+text+'</p>'),hash:text+'-hash',list,kind:'viewer',chapter:'c',sections:['1'],search:save('search',[{text,wordId:text,sectionKey:'1'}])};
  chapters[key('idioms-chapter','c')]={...save('idiom-chapter','<p>'+text+'-idiom</p>'),hash:text+'-idiom-hash',list,kind:'idioms',chapter:'c',sections:['s']};
  return {revision,generatedAt:'2026-12-27T00:00:00Z',listRevisions:{[list]:{revision:listRevision,generatedAt:'2026-12-26T00:00:00Z'}},rendererVersion:'crossover-compact-print-front-v9',files,chapters};
 }
 const old=manifest(R1,'old'), current=manifest(R2,'new',R1);
 current.recentRevisions=[{revision:R1,retiredAt:new Date().toISOString()}];
 objects.set('current.json',current);objects.set('manifests/'+R1+'.json',old);objects.set('manifests/'+R2+'.json',current);
 function bucketGet(id){const data=objects.get(id);return data==null?null:{json:async()=>structuredClone(data),body:typeof data==='string'?data:JSON.stringify(data)};}
 const env={VIEWER_STATIC_ENABLED:'true',VIEWER_SNAPSHOTS:{get:async(id)=>bucketGet(id)},DB:{prepare(sql){state.dbReads++;if(state.failDB)throw Error('unavailable');assert.match(sql,/WHERE list_id IN \(\?, ''\) LIMIT 1/);return {bind(id){assert.equal(id,list);return {first:async()=>state.dirty};}};}},VIEWER_PUBLISHER:{idFromName:id=>id,get:()=>({fetch:async(url)=>{if(new URL(url).pathname==='/renderer-upgrade'){state.wakes++;return Response.json({queued:true});}if(new URL(url).pathname!=='/public-status'){throw Error('unexpected publisher path');}state.statusReads++;if(state.failStatus)throw Error('unavailable');if(state.hangStatus)return new Promise(()=>{});return Response.json(state.status);}})}};
 const get=(path,options)=>serveViewerSnapshot(new Request('https://test'+path,options),env);
 return {state,env,objects,old,current,get};
}

test('version reports current immutable token, notebook token and only public chapter descriptors',async()=>{
 const f=fixture();const response=await f.get(base+'/viewer/version');const data=await response.json();
 assert.equal(response.status,200);assert.equal(response.headers.get('cache-control'),'no-store');
 assert.deepEqual(Object.keys(data).sort(),['chapters','generatedAt','listRevision','pending','revision']);
 assert.equal(data.revision,R2);assert.equal(data.listRevision,R1);assert.equal(data.pending,false);assert.equal(data.generatedAt,'2026-12-26T00:00:00Z');
 assert.deepEqual(data.chapters[key('viewer-chapter','c')],{hash:'new-hash',kind:'viewer',chapter:'c',sections:['1']});
 assert.equal(f.state.dbReads,1);assert.equal(f.state.statusReads,1);assert.equal(f.state.wakes,0);
 const head=await f.get(base+'/viewer/version',{method:'HEAD'});assert.equal(await head.text(),'');assert.equal(head.headers.get('cache-control'),'no-store');
});

test('pending never clears on journal, staged build, unscoped lease, revision race, unknown status or errors',async()=>{
 const f=fixture(); const pending=async()=> (await(await f.get(base+'/viewer/version')).json()).pending;
 f.state.dirty={pending:1};assert.equal(await pending(),true);f.state.dirty=null;
 f.state.status={state:'building',pending:true,pendingLists:[list],revision:R2};assert.equal(await pending(),true,'journal may already be empty');
 f.state.status={state:'building',pending:true,pendingLists:[other],revision:R2};assert.equal(await pending(),false,'unrelated known scoped stage');
 f.state.status.pendingLists=null;assert.equal(await pending(),true,'active lease or unknown scope');
 f.state.status={state:'ready',pending:false,revision:R1};assert.equal(await pending(),true,'old pointer race');
 f.state.status={state:'ready',revision:R2};assert.equal(await pending(),true,'old status without live pending bit');
 f.state.status={state:'ready',pending:false,revision:R2};f.state.failStatus=true;assert.equal(await pending(),true);f.state.failStatus=false;
 f.state.failDB=true;assert.equal(await pending(),true);assert.equal(f.state.wakes,0);
});

test('all pinned routes serve historical data without touching D1 or publisher, and use immutable cache',async()=>{
 const f=fixture();for(const [tail,value] of [
  ['viewer/bootstrap?',x=>x.index.list.name],['viewer/index?initial=1&',x=>x.initialSection.words[0].id],['viewer/sections/1?',x=>x.words[0].id],
  ['viewer/search?q=old&',x=>x.matches[0].wordId],['words/full?',x=>x.words[0].id],['idioms/index?initial=1&',x=>x.initialSection.entries[0].id.slice(0,3)],
  ['idioms/sections/s?',x=>x.entries[0].id.slice(0,3)],['idioms?',x=>x.entries[0].id.slice(0,3)]] ) {
  const response=await f.get(base+'/'+tail+'revision='+R1); assert.equal(response.status,200,tail);
  assert.match(response.headers.get('cache-control'),/^private,max-age=\d+,immutable$/);assert.equal(response.headers.get('x-viewer-revision'),R1);
  const body=await response.json();assert.equal(value(body),'old',tail);
  if(tail==='viewer/bootstrap?') assert.equal(body.listRevision,R1);
 }
 for(const kind of ['viewer','idioms']) {const response=await f.get(base+'/'+kind+'/chapters/c?revision='+R1);assert.equal(response.status,200);assert.match(await response.text(),/old/);assert.match(response.headers.get('cache-control'),/immutable/);}
 const live=await f.get(base+'/viewer/sections/1');assert.equal((await live.json()).words[0].id,'new');assert.doesNotMatch(live.headers.get('cache-control'),/immutable/);
 const resp=await f.get(base+'/viewer/sections/1?revision='+R1);const repeated=await f.get(base+'/viewer/sections/1?revision='+R1,{headers:{'if-none-match':resp.headers.get('etag')}});assert.equal(repeated.status,304);assert.match(repeated.headers.get('cache-control'),/immutable/);
 assert.equal(f.state.dbReads,0);assert.equal(f.state.statusReads,0);assert.equal(f.state.wakes,0);
});

test('pin must be syntactically valid, available, matching and currently authorized',async()=>{
 const f=fixture();for(const suffix of ['?revision=../current','?revision=','?revision='+R1+'&revision='+R2]) assert.equal((await f.get(base+'/viewer/sections/1'+suffix)).status,400);
 assert.equal((await f.get(base+'/viewer/version?revision='+R1)).status,400);
 assert.equal((await f.get('/mcp-viewer/api/audio/w?revision='+R1)).status,400);
 assert.equal((await f.get('/mcp-viewer/api/lists?revision='+R1)).status,400);
 assert.equal((await f.get(base+'/viewer/bootstrap?revision=33333333-3333-4333-8333-333333333333')).status,410);
 const unpublished='33333333-3333-4333-8333-333333333333';f.objects.set('manifests/'+unpublished+'.json',{...f.old,revision:unpublished});
 assert.equal((await f.get(base+'/viewer/bootstrap?revision='+unpublished)).status,410,'unallowlisted history cannot be recovered');
 f.current.recentRevisions[0].retiredAt=new Date(Date.now()-2*60*60*1000).toISOString();
 assert.equal((await f.get(base+'/viewer/bootstrap?revision='+R1)).status,410,'retired snapshot expires even if object remains');
 f.current.recentRevisions[0].retiredAt=new Date(Date.now()-60*60*1000).toISOString();
 let within=await f.get(base+'/viewer/bootstrap?revision='+R1);assert.equal(within.status,200);assert.ok(Number(within.headers.get('cache-control').match(/max-age=(\d+)/)[1])<=3600,'browser cache expires with retirement grace');
 f.current.recentRevisions.push({revision:unpublished,retiredAt:new Date().toISOString()});f.objects.delete('manifests/'+unpublished+'.json');
 assert.equal((await f.get(base+'/viewer/bootstrap?revision='+unpublished)).status,404,'allowlisted but missing is unavailable');
 f.objects.set('manifests/'+R1+'.json',f.current);assert.equal((await f.get(base+'/viewer/bootstrap?revision='+R1)).status,409);
 f.objects.set('manifests/'+R1+'.json',f.old);delete f.current.files[key('viewer-index')];
 assert.equal((await f.get(base+'/viewer/bootstrap?revision='+R1)).status,404,'deleted notebook inaccessible even from old manifest');
 assert.equal((await f.get(base+'/viewer/version')).status,404);
 f.env.VIEWER_STATIC_ENABLED='false';assert.equal((await f.get(base+'/viewer/bootstrap?revision='+R1)).status,503,'never fall back to live D1 reads with a pin');
});

test('status timeout is conservative and bounded',async()=>{const f=fixture();f.state.hangStatus=true;const start=Date.now();const r=await f.get(base+'/viewer/version');assert.equal((await r.json()).pending,true);assert.ok(Date.now()-start<2500);});

test('v8 prebuilt home is preserved and queues the v9 renderer-only rebuild; pinned data stays unchanged',async()=>{
 const f=fixture();f.current.rendererVersion='crossover-meaning-parenthetical-v8';
 f.current.home={key:'old-home'};f.objects.set('old-home','<p>previous published front guide</p>');
 const old=await f.get('/');assert.equal(old.status,200);assert.equal(old.headers.get('x-viewer-renderer-version'),'crossover-meaning-parenthetical-v8');
 assert.match(await old.text(),/previous published front guide/);assert.equal(f.state.wakes,1);
 const pinned=await f.get(base+'/viewer/sections/1?revision='+R1);
 assert.equal((await pinned.json()).words[0].id,'old');assert.equal(f.state.wakes,1);assert.equal(f.state.dbReads,0);
 const live=await f.get(base+'/viewer/sections/1');assert.equal((await live.json()).words[0].id,'new');assert.equal(f.state.wakes,1);
 f.current.rendererVersion='crossover-compact-print-front-v9';
 const now=await f.get('/');assert.equal(now.headers.get('x-viewer-renderer-version'),'crossover-compact-print-front-v9');assert.equal(f.state.wakes,1);
});
