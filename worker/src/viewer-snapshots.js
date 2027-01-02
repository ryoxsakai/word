import { markChapters, buildChapter, buildHomePage, chapterKey } from './viewer-snapshot-chapters.js';
import { buildSnapshotScope, scopeKey, indexKey, wordSection, idiomSection } from './viewer-snapshot-build.js';
import { verifyMcpAccess, MCP_WRITE_SCOPE } from './mcp-oauth.js';
import { LIVE_CACHE, PINNED_CACHE, ViewerReadError, isViewerVersionPath, readViewerManifest, readViewerVersion, viewerChapterDescriptors, viewerRevisionFields } from './viewer-version.js';

const json = (data, status = 200, headers = {}) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'access-control-allow-origin': '*', ...headers } });
const enabled = env => !!env.VIEWER_SNAPSHOTS && !!env.VIEWER_PUBLISHER;
const publisher = env => env.VIEWER_PUBLISHER.get(env.VIEWER_PUBLISHER.idFromName('viewer'));
// Bump only when a renderer-only release changes prebuilt Chapter HTML.
// Data shards and the previous published manifest are kept until the rebuild completes.
export const VIEWER_RENDERER_VERSION = 'crossover-meaning-parenthetical-v8';
async function digest(text) { return [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))].map(b=>b.toString(16).padStart(2,'0')).join(''); }
async function putJson(bucket, data) {
  const body = JSON.stringify(data), hash = await digest(body), key = `objects/${hash}.json`;
  await bucket.put(key, body, { httpMetadata: { contentType: 'application/json; charset=utf-8' } });
  return { key, hash };
}

const PRIMARY_LIST = 'crossover-v3';
const WATCHDOG_MS = 120_000;
const catalogKey = indexKey('', 'catalog');
const firstListOrder = `CASE WHEN list_id='' THEN 0 WHEN list_id='crossover-v3' THEN 1 ELSE 2 END,list_id,kind,section_key`;
const internalFields = ['pendingLists', 'pendingChapters', 'cleanupFragments', 'initialPublication', 'targetRendererVersion', 'activeList', 'listStats'];
const listOfFile = key => JSON.parse(key)[0];
function sameEntry(a,b) { return JSON.stringify(a)===JSON.stringify(b); }
function listsIn(manifest) {
  return [...new Set(Object.keys(manifest?.files||{}).map(listOfFile).filter(Boolean))];
}
function addPending(stage,list) {
  stage.pendingLists ||= [];
  if (!stage.pendingLists.includes(list)) stage.pendingLists.push(list);
  stage.listStats ||= {}; stage.listStats[list] ||= {startedAt:new Date().toISOString(),shards:0,chapters:0};
}
function discardProgress(stage,job) {
  const p=job?.progress;
  if(!p&&!job?.fragmentId)return;
  stage.cleanupFragments ||= [];
  stage.cleanupFragments.push(...(p?.parts||[]),...(p?.searchParts||[]));
  // Include the deterministic key of a chunk that may have been written
  // before an interrupted alarm persisted its progress. Deleting a missing
  // object is harmless.
  if(job.fragmentId){const at=p?.next||0;stage.cleanupFragments.push(`fragments/${job.fragmentId}/${at}.html`,`fragments/${job.fragmentId}/${at}.json`);}
}
function queueChapter(stage,job) {
  const key=chapterKey(job.list,job.kind,job.chapter);
  stage.pendingChapters ||= {};
  discardProgress(stage,stage.pendingChapters[key]);
  stage.pendingChapters[key]={list:job.list,kind:job.kind,chapter:String(job.chapter)};
  addPending(stage,job.list);
}
function migrateStage(stage,current) {
  // Old deployments acknowledged D1 jobs into a *global* durable stage. Do
  // not discard it when introducing scoped publication. Recover all changed
  // lists, including a completed chapter whose pointer was not published yet.
  if (Array.isArray(stage.pendingLists)) return;
  stage.initialPublication=!current;
  stage.pendingLists=[];
  for (const key of new Set([...Object.keys(stage.files||{}),...Object.keys(current?.files||{})])) {
    if (!sameEntry(stage.files?.[key],current?.files?.[key])) addPending(stage,listOfFile(key));
  }
  for (const key of new Set([...Object.keys(stage.chapters||{}),...Object.keys(current?.chapters||{})])) {
    const a=stage.chapters?.[key],b=current?.chapters?.[key];
    if (!sameEntry(a,b) && (a||b)?.list) addPending(stage,(a||b).list);
  }
  for (const c of Object.values(stage.pendingChapters||{})) if(c.list) addPending(stage,c.list);
}
function publicManifest(stage) {
  const result={...stage,files:{...stage.files},chapters:{...stage.chapters}};
  for(const field of internalFields) delete result[field];
  delete result.search; // Retire the initial legacy aggregate.
  return result;
}
async function currentManifest(env) {
  const object=await env.VIEWER_SNAPSHOTS.get('current.json');
  return object?object.json():null;
}
function cleanDeletedList(manifest,list) {
  if(manifest.files[indexKey(list,'viewer-index')]) return;
  for(const key of Object.keys(manifest.files)) if(listOfFile(key)===list) delete manifest.files[key];
  for(const [key,c] of Object.entries(manifest.chapters||{})) if(c.list===list) delete manifest.chapters[key];
}
async function mergeCatalog(env,stage,current,candidate,list,wholeCatalog) {
  if(wholeCatalog) {
    if(stage.files[catalogKey]) candidate.files[catalogKey]=stage.files[catalogKey];
    else delete candidate.files[catalogKey];
    return;
  }
  if(!stage.pendingLists.includes('') || !stage.files[catalogKey]) return;
  // Only release a new/renamed/deleted list's catalog row with that list.
  const read=async entry=>entry?(await env.VIEWER_SNAPSHOTS.get(entry.key))?.json():null;
  const before=await read(current.files[catalogKey]),after=await read(stage.files[catalogKey]);
  if(!Array.isArray(before)||!Array.isArray(after)) throw new Error('Catalog snapshot missing');
  const selected=after.find(row=>row.id===list);
  const merged=before.filter(row=>row.id!==list);
  if(selected) merged.push(selected);
  // Catalog order is source order; retain uncommitted rows' old ordering on ties.
  const rank=new Map(after.map((row,i)=>[row.id,i]));
  merged.sort((a,b)=>(a.sort_order??0)-(b.sort_order??0)||
    ((rank.get(a.id)??Infinity)-(rank.get(b.id)??Infinity))||0);
  if(!sameEntry(before,merged)) candidate.files[catalogKey]={...await putJson(env.VIEWER_SNAPSHOTS,merged),media:{}};
}
function mergeList(current,stage,list) {
  const candidate=publicManifest({...current,files:{...current.files},chapters:{...current.chapters}});
  for(const key of Object.keys(candidate.files)) if(listOfFile(key)===list) delete candidate.files[key];
  for(const [key,entry] of Object.entries(stage.files)) if(listOfFile(key)===list) candidate.files[key]=entry;
  for(const [key,c] of Object.entries(candidate.chapters)) if(c.list===list) delete candidate.chapters[key];
  for(const [key,c] of Object.entries(stage.chapters||{})) if(c.list===list) candidate.chapters[key]=c;
  cleanDeletedList(candidate,list);
  return candidate;
}
function stampManifest(candidate,current,changedLists) {
  candidate.revision=crypto.randomUUID(); candidate.generatedAt=new Date().toISOString();
  const listRevisions={...current?.listRevisions};
  for(const list of listsIn(current)) if(!listRevisions[list]) listRevisions[list]={revision:current.revision,generatedAt:current.generatedAt};
  for(const list of changedLists) {
    if(candidate.files[indexKey(list,'viewer-index')]) listRevisions[list]={revision:candidate.revision,generatedAt:candidate.generatedAt};
    else delete listRevisions[list];
  }
  candidate.listRevisions=listRevisions;
  const now=Date.now(), cutoff=now-2*60*60*1000;
  const history=Array.isArray(current?.recentRevisions)?current.recentRevisions:[];
  const retired=current?.revision?[{revision:current.revision,retiredAt:new Date(now).toISOString()},...history.filter(r=>r.revision!==current.revision)]:history;
  candidate.recentRevisions=retired.filter(r=>typeof r?.revision==='string'&&Date.parse(r.retiredAt)>=cutoff).slice(0,128);
}
async function rebuildHome(env,candidate) {
  const home=env.ASSETS&&await buildHomePage(env,candidate);
  if(!home) {delete candidate.home;return;}
  const hash=await digest(home),key=`objects/home-${hash}.html`;
  await env.VIEWER_SNAPSHOTS.put(key,home,{httpMetadata:{contentType:'text/html; charset=utf-8'}});
  candidate.home={key,hash};
}
function sameMap(a={},b={}) {return Object.keys(a).length===Object.keys(b).length&&Object.keys(a).every(k=>sameEntry(a[k],b[k]));}
function visibleEqual(a,b) {
  return !!a && sameMap(a.files,b.files) && sameMap(a.chapters||{},b.chapters||{}) && a.rendererVersion===b.rendererVersion;
}

// Durable Objects serialize publication; D1 journals are durable. A public
// revision contains a complete index/section/chapter/search set for each list.
// One notebook may finish independently of other lists' staged work.
export class ViewerSnapshotPublisher {
  constructor(ctx,env) { this.ctx=ctx; this.env=env;this.publishing=false;this.activeList=null; }
  async status({recover=true}={}) {
    const [leases,stage,alarm,stored]=await Promise.all([
      this.ctx.storage.get('leases'),this.ctx.storage.get('stage'),this.ctx.storage.getAlarm(),this.ctx.storage.get('status'),
    ]);
    const activeLeases=Object.values(leases||{}).some(expiry=>expiry>Date.now());
    const staleAlarm=alarm&&alarm<Date.now()-60_000;
    // Work left in durable stage must recover even if an alarm was lost or
    // an older deployment stopped after having acknowledged the D1 journal.
    let scheduledAt=alarm;
    if(recover&&!this.publishing&&((!alarm||staleAlarm)&&(stage||stored?.state==='building'||stored?.state==='failed'))) {
      scheduledAt=Date.now()+1000;await this.ctx.storage.setAlarm(scheduledAt);
    }
    const pending=this.publishing||!!stage||!!scheduledAt||activeLeases||stored?.state==='failed'||stored?.state==='building';
    const globalPending=activeLeases||!stage||stage.initialPublication||stage.targetRendererVersion||!Array.isArray(stage.pendingLists)||(this.publishing&&this.activeList===null);
    const pendingLists=!pending?[]:globalPending?null:[...new Set([...stage.pendingLists,...(this.activeList!==null?[this.activeList]:[])])];
    return {...stored||{state:'uninitialized'},pending,pendingLists,pendingListStats:stage?.listStats||{},currentlyPublishingList:this.activeList||stage?.activeList||null,scheduledAt};
  }
  async fetch(request) {
    const path=new URL(request.url).pathname;
    if(path==='/status'||path==='/editor-status'||path==='/public-status')return json(await this.status({recover:path!=='/public-status'}));
    if(path==='/renderer-upgrade') {
      return this.ctx.blockConcurrencyWhile(async()=>{
        const alarm=await this.ctx.storage.getAlarm();
        if(!this.publishing&&(!alarm||alarm<Date.now()-60_000)) {
          const stage=await this.ctx.storage.get('stage');
          const manifest=stage||await currentManifest(this.env);
          if(manifest&&manifest.rendererVersion!==VIEWER_RENDERER_VERSION) await this.ctx.storage.setAlarm(Date.now()+1000);
        }
        return json({queued:true});
      });
    }
    return this.ctx.blockConcurrencyWhile(async()=>{
      if(path==='/editor-upgrade') {
        const list=new URL(request.url).searchParams.get('list');
        if(!list)return json({error:'Notebook is required'},400);
        const queued=await this.ctx.storage.get('editorUpgrades')||[];
        if(!queued.includes(list)) {
          await this.env.DB.prepare(`INSERT INTO viewer_snapshot_dirty(list_id,kind,section_key,revision)
            VALUES(?,'viewer-index','',?) ON CONFLICT(list_id,kind,section_key)
            DO UPDATE SET revision=excluded.revision`).bind(list,crypto.randomUUID()).run();
          await this.ctx.storage.put('editorUpgrades',[...queued,list]);
        }
      }
      const leases=await this.ctx.storage.get('leases')||{};
      const id=request.headers.get('x-edit-id');
      if(path==='/begin'&&id)leases[id]=Date.now()+120000;
      else if(path==='/end'&&id)delete leases[id];
      await this.ctx.storage.put('leases',leases);
      const next=Date.now()+2000,alarm=await this.ctx.storage.getAlarm();
      if(!alarm||alarm>next)await this.ctx.storage.setAlarm(next);
      return json({queued:true});
    });
  }
  async alarm() {
    // Alarms may be re-delivered while an earlier handler is awaiting I/O.
    if(this.publishing){await this.ctx.storage.setAlarm(Date.now()+WATCHDOG_MS);return;}
    this.publishing=true;
    try {
      // Install a watchdog before expensive work. If an isolate dies without
      // reaching catch, the persisted stage/journal will still be resumed.
      await this.ctx.storage.setAlarm?.(Date.now()+WATCHDOG_MS);
      const leases=await this.ctx.storage.get('leases')||{};
      const liveLeases=Object.fromEntries(Object.entries(leases).filter(([,expiry])=>expiry>Date.now()));
      if(Object.keys(liveLeases).length!==Object.keys(leases).length)await this.ctx.storage.put('leases',liveLeases);
      if(Object.keys(liveLeases).length) {await this.ctx.storage.setAlarm(Date.now()+2000);return;}
      const bucket=this.env.VIEWER_SNAPSHOTS;
      let stage=await this.ctx.storage.get('stage');
      let current;
      if(!stage||!Array.isArray(stage.pendingLists)) current=await currentManifest(this.env);
      if(!stage)stage=current?structuredClone(current):{files:{},chapters:{}};
      stage.files ||= {};stage.chapters ||= {};stage.pendingChapters ||= {};
      migrateStage(stage,current);
      // A renderer upgrade is global because older HTML remains coherent with
      // its renderer metadata until all newly rendered chapters are ready.
      if(stage.rendererVersion!==VIEWER_RENDERER_VERSION&&stage.targetRendererVersion!==VIEWER_RENDERER_VERSION&&
         (Object.keys(stage.chapters).length||Object.keys(stage.pendingChapters).length)) {
        for(const c of Object.values(stage.chapters))if(c.kind==='viewer'||c.kind==='idioms')queueChapter(stage,c);
        for(const c of Object.values(stage.pendingChapters))queueChapter(stage,c);
        stage.targetRendererVersion=VIEWER_RENDERER_VERSION;
      }
      for(const [key,c]of Object.entries(stage.chapters))if(c.kind==='viewer'&&!c.search&&!stage.pendingChapters[key])queueChapter(stage,c);
      // Drain cleanup with fixed bounds, only after the containing stage was
      // persisted in a previous turn. Fragment deletion is safe to repeat.
      await this.ctx.storage.put?.('stage',stage);
      if(stage.cleanupFragments?.length) {
        const remove=stage.cleanupFragments.slice(0,50);
        await bucket.delete(remove);
        stage.cleanupFragments.splice(0,remove.length);
        await this.ctx.storage.put('stage',stage);
      }
      const firstResult=await this.env.DB.prepare(`SELECT * FROM viewer_snapshot_dirty ORDER BY ${firstListOrder} LIMIT 1`).all();
      const first=firstResult.results[0];
      const global=stage.initialPublication||!!stage.targetRendererVersion;
      let activeList;
      if(first?.list_id==='')activeList='';
      else if(global)activeList=first?.list_id??Object.values(stage.pendingChapters)[0]?.list??null;
      else if(first?.list_id===PRIMARY_LIST||stage.pendingLists.includes(PRIMARY_LIST))activeList=PRIMARY_LIST;
      else if(stage.activeList&&stage.pendingLists.includes(stage.activeList))activeList=stage.activeList;
      else activeList=stage.pendingLists.find(list=>!!list)??first?.list_id??(stage.pendingLists.includes('')?'':null);
      this.activeList=activeList;stage.activeList=activeList;
      if(!first&&!stage.pendingLists.length&&!Object.keys(stage.pendingChapters).length&&!stage.targetRendererVersion) {
        if(stage.cleanupFragments?.length){await this.ctx.storage.setAlarm(Date.now()+1000);return;}
        const committed=current||await currentManifest(this.env);
        if(committed)await this.ctx.storage.put?.('status',{state:'ready',revision:committed.revision,generatedAt:committed.generatedAt,files:Object.keys(committed.files).length});
        await this.ctx.storage.delete?.('stage');await this.ctx.storage.delete?.('failures');await this.ctx.storage.deleteAlarm?.();return;
      }
      const building=async()=>{
        await this.ctx.storage.put('status',{state:'building',revision:stage.revision,generatedAt:stage.generatedAt,
          files:Object.keys(stage.files).length,remainingChapters:Object.keys(stage.pendingChapters).length,
          chapterProgress:Object.values(stage.pendingChapters).map(c=>({chapter:c.chapter,kind:c.kind,completedSections:c.progress?.next||0})),updatedAt:new Date().toISOString()});
        await this.ctx.storage.setAlarm(Date.now()+1000);
      };
      let jobs=[];
      if(activeList!==null&&first) {
        if(global&&activeList!==first.list_id) jobs=[];
        else {
          const result=await this.env.DB.prepare('SELECT * FROM viewer_snapshot_dirty WHERE list_id=? ORDER BY kind,section_key LIMIT 3').bind(activeList).all();
          const kind=result.results[0]?.kind;
          // An index rebuild is relatively heavy. Run a single index, or at
          // most three independent same-kind sections with bounded concurrency.
          jobs=kind?.endsWith('-section')?result.results.filter(j=>j.kind===kind):result.results.slice(0,1);
        }
      }
      const builtScopes=await Promise.all(jobs.map(job=>buildSnapshotScope(this.env,job)));
      for(const [i,job] of jobs.entries()) {
        const id=scopeKey(job),old=stage.files[id],result=builtScopes[i];
        addPending(stage,job.list_id);stage.listStats[job.list_id].shards++;
        if(result) {
          const hash=await digest(JSON.stringify(result.data));
          if(old?.hash!==hash)await markChapters(this.env,stage,job,old,result);
          const object=old?.hash===hash?{key:old.key,hash}:await putJson(bucket,result.data);
          stage.files[id]={...object,media:result.media};
        } else {
          if(old)await markChapters(this.env,stage,job,old,result);
          delete stage.files[id];
        }
        // Persist new list ownership and shard/fragment invalidations before
        // acknowledging this exact revision. Newer edits keep their journal.
        await this.ctx.storage.put('stage',stage);
        await this.env.DB.prepare('DELETE FROM viewer_snapshot_dirty WHERE list_id=? AND kind=? AND section_key=? AND revision=?')
          .bind(job.list_id,job.kind,job.section_key,job.revision).run();
      }
      const scopeDirty=async()=>global
        ?this.env.DB.prepare('SELECT 1 FROM viewer_snapshot_dirty LIMIT 1').first()
        :this.env.DB.prepare('SELECT 1 FROM viewer_snapshot_dirty WHERE list_id=? OR list_id=\'\' LIMIT 1').bind(activeList).first();
      if(await scopeDirty()) {await building();return;}
      // Catalog is committed only alongside its corresponding lists, or when
      // no other journal/staged list remains. It cannot block an unrelated
      // completed notebook on slowly rendered HTML elsewhere.
      if(activeList===''&&!global&&(stage.pendingLists.some(Boolean)||await this.env.DB.prepare('SELECT 1 FROM viewer_snapshot_dirty LIMIT 1').first())) {
        await this.ctx.storage.put('stage',stage);await building();return;
      }
      const chapterJobs=Object.entries(stage.pendingChapters).filter(([,j])=>global||j.list===activeList).slice(0,1);
      for(const [key,job] of chapterJobs) {
        if(!job.fragmentId){job.fragmentId=crypto.randomUUID();await this.ctx.storage.put('stage',stage);}
        const built=await buildChapter(this.env,stage,job);
        if(built?.pending){await this.ctx.storage.put('stage',stage);break;}
        if(built) {
          const hash=await digest(built.html),objectKey=`objects/${hash}.html`;
          if(stage.chapters[key]?.hash!==hash)await bucket.put(objectKey,built.html,{httpMetadata:{contentType:'text/html; charset=utf-8'}});
          const {html,search,...metadata}=built;
          stage.chapters[key]={...metadata,hash,key:objectKey,...(search?{search:await putJson(bucket,search)}:{})};
        } else delete stage.chapters[key];
        discardProgress(stage,job);
        addPending(stage,job.list);stage.listStats[job.list].chapters++;
        delete stage.pendingChapters[key];
        await this.ctx.storage.put('stage',stage);
      }
      if(Object.values(stage.pendingChapters).some(j=>global||j.list===activeList)) {await building();return;}
      await this.ctx.blockConcurrencyWhile(async()=>{
        const active=await this.ctx.storage.get('leases')||{};
        if(Object.values(active).some(expiry=>expiry>Date.now())){await this.ctx.storage.setAlarm(Date.now()+2000);return;}
        if(await scopeDirty()){await building();return;}
        const previous=await currentManifest(this.env);
        const allDirty=await this.env.DB.prepare('SELECT 1 FROM viewer_snapshot_dirty LIMIT 1').first();
        const wholeCatalog=global||(!allDirty&&!stage.pendingLists.some(list=>!!list&&list!==activeList));
        let candidate;
        if(global||!previous) {
          candidate=publicManifest(stage);
          for(const list of listsIn(candidate))cleanDeletedList(candidate,list);
          candidate.rendererVersion=VIEWER_RENDERER_VERSION;
        } else if(activeList==='') {
          candidate=publicManifest({...previous,files:{...previous.files},chapters:{...previous.chapters}});
          await mergeCatalog(this.env,stage,previous,candidate,'',true);
        } else {
          candidate=mergeList(previous,stage,activeList);
          await mergeCatalog(this.env,stage,previous,candidate,activeList,wholeCatalog);
        }
        const changedLists=global?[...new Set([...listsIn(previous),...listsIn(candidate)])]:activeList?[activeList]:[];
        let committed=previous;
        // Idempotent after a crash between current.json and stage cleanup.
        // The candidate's data/HTML is already published if maps are equal.
        if(!visibleEqual(previous,candidate)) {
          stampManifest(candidate,previous,changedLists);
          // Only Crossover data or a global renderer upgrade changes home.
          // A client may rebase an unchanged listRevision to the current
          // global pin even if its originally embedded revision has retired.
          if(global||activeList===PRIMARY_LIST)await rebuildHome(this.env,candidate);
          if(await scopeDirty()){await building();return;}
          await bucket.put(`manifests/${candidate.revision}.json`,JSON.stringify(candidate));
          await bucket.put('current.json',JSON.stringify(candidate),{httpMetadata:{contentType:'application/json'}});
          committed=candidate;
        }
        const completedLists=global?[...stage.pendingLists]:stage.pendingLists.filter(list=>list===activeList||(wholeCatalog&&list===''));
        for(const list of completedLists){const stats=stage.listStats?.[list];if(stats){console.log('Viewer list published',JSON.stringify({list,revision:committed?.revision,elapsedMs:Date.now()-Date.parse(stats.startedAt),shards:stats.shards,chapters:stats.chapters}));delete stage.listStats[list];}}
        stage.pendingLists=global?[]:stage.pendingLists.filter(list=>list!==activeList&&!(wholeCatalog&&list===''));
        stage.activeList=null;
        // Keep unfinished list checkpoints, plus temporary object cleanup.
        if(global){delete stage.targetRendererVersion;stage.initialPublication=false;}
        if(committed){stage.rendererVersion=committed.rendererVersion;stage.revision=committed.revision;stage.generatedAt=committed.generatedAt;}
        await this.ctx.storage.put('stage',stage);
        // Flush bounded fragment cleanup after the stage was saved. Retain
        // leftovers in stage for the next watchdog/alarm, never discard them.
        if(stage.cleanupFragments?.length) {
          const remove=stage.cleanupFragments.slice(0,50);await bucket.delete(remove);stage.cleanupFragments.splice(0,remove.length);
          await this.ctx.storage.put('stage',stage);
        }
        if(stage.pendingLists.length||Object.keys(stage.pendingChapters).length||stage.cleanupFragments?.length||
           await this.env.DB.prepare('SELECT 1 FROM viewer_snapshot_dirty LIMIT 1').first()) {
          await this.ctx.storage.delete('failures');await building();return;
        }
        await this.ctx.storage.delete('stage');await this.ctx.storage.delete('editorUpgrades');
        await this.ctx.storage.put('status',{state:'ready',revision:committed?.revision,generatedAt:committed?.generatedAt,files:Object.keys(committed?.files||{}).length});
        await this.ctx.storage.delete('failures');await this.ctx.storage.deleteAlarm?.();
      });
    } catch(error) {
      const failures=(await this.ctx.storage.get('failures')||0)+1;
      await this.ctx.storage.put('failures',failures);
      const previous=await currentManifest(this.env).catch(()=>null);
      await this.ctx.storage.put('status',{state:'failed',revision:previous?.revision,generatedAt:previous?.generatedAt,error:String(error.message||error).slice(0,500),failures});
      console.error('Viewer snapshot publication failed',error);
      await this.ctx.storage.setAlarm(Date.now()+Math.min(15*60*1000,2000*2**Math.min(failures,9)));
    } finally {this.publishing=false;this.activeList=null;}
  }
}

// Observe every D1 mutation entry point (REST, MCP, bulk imports and uploads).
// D1 triggers determine affected shards; this wrapper only wakes the publisher.
export function trackViewerEdits(env, { editorWordUpdate = false, waitUntil } = {}) {
  if (!enabled(env)) return { env, finish: async()=>{} };
  const id = crypto.randomUUID(); let began;
  const notify = async path => {
    // Retry only the idempotent lease notification, never the database write.
    for (let attempt = 0; ; attempt++) {
      try {
        const response = await publisher(env).fetch(`https://publisher${path}`, {method:'POST',headers:{'x-edit-id':id}});
        if (!response.ok) throw new Error('Viewer publisher unavailable');
        return;
      } catch (error) {
        if (attempt >= 2 || !/CPU time limit|reset|temporarily|unavailable/i.test(String(error.message || error))) throw error;
        await new Promise(resolve => setTimeout(resolve, 250 * (attempt + 1)));
      }
    }
  };
  const begin = () => began ||= notify('/begin');
  const relevant = sql => /\b(?:INSERT\s+(?:OR\s+\w+\s+)?INTO|REPLACE\s+INTO|UPDATE|DELETE\s+FROM)\s+["`\[]?(?:words|senses|derivatives|examples|tags|lists|list_items|chapters|sections|section_groups|section_labels|word_audio|word_illustrations|illustration_jobs|idioms|idiom_sections|idiom_senses|idiom_word_refs|idiom_illustrations|idiom_illustration_jobs|crossover_idiom_relations)\b/i.test(sql);
  const raw = new WeakMap();
  const wrap = (statement, sql) => {
    const proxy = new Proxy(statement, {get(target, key) {
      if (key === 'bind') return (...args)=>wrap(target.bind(...args),sql);
      if (['run','all','first','raw'].includes(key)) return async (...args)=>{ if(relevant(sql)) await begin(); return target[key](...args); };
      const value = target[key]; return typeof value === 'function' ? value.bind(target) : value;
    }});
    raw.set(proxy,{statement,sql}); return proxy;
  };
  const db = new Proxy(env.DB, {get(target,key) {
    if (key === 'prepare') return sql=>wrap(target.prepare(sql),sql);
    if (key === 'batch') return async statements=>{
      if(statements.some(s=>relevant(raw.get(s)?.sql || ''))) await begin();
      return target.batch(statements.map(s=>raw.get(s)?.statement || s));
    };
    if (key === 'exec') return async sql=>{ if(relevant(sql)) await begin(); return target.exec(sql); };
    const value=target[key];return typeof value==='function'?value.bind(target):value;
  }});
  const trackedEnv = {...env, DB:db};
  let wakeAfterCommit;
  if (editorWordUpdate) {
    // The word, its collections and their publication journal entries commit together.
    // Only multi-step mutations need a lease before their first statement.
    trackedEnv.commitWordBatch = async statements => {
      const result = await env.DB.batch(statements.map(s => raw.get(s).statement));
      wakeAfterCommit = notify('/wake').catch(error => console.error("Word publication notification failed", error));
      waitUntil?.(wakeAfterCommit);
      return result;
    };
  }
  return {env:trackedEnv, finish:async()=>{
    try {
      if (began) { await began; await notify('/end'); }
    } finally {
      await wakeAfterCommit;
    }
  }};
}

export async function handleSnapshotAdmin(request,env) {
  if (!/^\/mcp-viewer-publish\/?$/.test(new URL(request.url).pathname)) return null;
  if (!enabled(env)) return json({error:'Snapshots unavailable'},503);
  const token=request.headers.get('Authorization')?.slice(7);
  if (!env.VIEWER_PUBLISH_TOKEN || token !== env.VIEWER_PUBLISH_TOKEN) {
    try { await verifyMcpAccess(request,env,[MCP_WRITE_SCOPE]); } catch { return json({error:'Unauthorized'},401); }
  }
  if (!['GET','POST'].includes(request.method)) return json({error:'Method not allowed'},405);
  return publisher(env).fetch(`https://publisher/${request.method==='GET'?'status':'wake'}`,{method:request.method});
}

async function readFile(env,manifest,id) {
  const entry=manifest.files[id];
  if(!entry)return null;
  const object=await env.VIEWER_SNAPSHOTS.get(entry.key);
  if(!object)throw new Error('Published snapshot object missing');
  return object.json();
}
export async function serveViewerSnapshot(request,env,ctx) {
  const url=new URL(request.url), path=url.pathname.replace(/\/$/,'');
  if (!enabled(env) || env.VIEWER_STATIC_ENABLED !== 'true') {
    // The old live-data fallback cannot honor a pinned revision.
    if (path.startsWith('/mcp-viewer/api/') && (url.searchParams.has('revision') || isViewerVersionPath(path))) {
      return json({error:'Viewer snapshots unavailable'},503,{'cache-control':'no-store'});
    }
    return null;
  }
  if(path.startsWith('/mcp-viewer-assets/')) {
    const assetUrl=new URL(request.url);assetUrl.pathname=path.slice('/mcp-viewer-assets'.length);
    const asset=await env.ASSETS.fetch(new Request(assetUrl,request));
    const headers=new Headers(asset.headers);headers.set('cache-control','no-cache');
    return new Response(asset.body,{status:asset.status,headers});
  }
  const homePath=path===''||path==='/index.html';
  if(!homePath&&!path.startsWith('/mcp-viewer/api/'))return null;
  if(!['GET','HEAD','OPTIONS'].includes(request.method))return json({error:'Read only'},405);
  if(request.method==='OPTIONS')return new Response(null,{status:204,headers:{'access-control-allow-origin':'*'}});
  try {
    const {manifest,pinned,pinMaxAge}=await readViewerManifest(env,url,path);
    const cacheControl=pinned?PINNED_CACHE(pinMaxAge):LIVE_CACHE;
    if(!manifest)return json({error:'閲覧データを準備しています。少し待って再読み込みしてください。'},503,{'retry-after':'5','cache-control':'no-store'});
    if(isViewerVersionPath(path)) {
      const data=await readViewerVersion(env,manifest,path,()=>publisher(env).fetch('https://publisher/public-status'));
      const response=json(data,200,{'cache-control':'no-store','x-viewer-source':'r2','x-viewer-revision':data.revision,'access-control-expose-headers':'x-viewer-revision'});
      return request.method==='HEAD'?new Response(null,{status:response.status,headers:response.headers}):response;
    }
    // Home/Chapter HTML is prebuilt. Only a stale renderer version triggers
    // this idempotent, bounded, asynchronous rebuild; normal reads remain R2-only.
    const chapterPath=/^\/mcp-viewer\/api\/lists\/[^/]+\/(?:viewer|idioms)\/chapters\/[^/]+$/.test(path);
    if(!pinned && request.method==='GET' && (homePath||chapterPath) && manifest.rendererVersion!==VIEWER_RENDERER_VERSION &&
       Object.keys(manifest.chapters || {}).length) {
      const wake=publisher(env).fetch('https://publisher/renderer-upgrade',{method:'POST'})
        .catch(error=>console.error('Renderer upgrade wake failed',error));
      if(ctx?.waitUntil)ctx.waitUntil(wake);else await wake;
    }
    if(homePath) {
      const object=manifest.home&&await env.VIEWER_SNAPSHOTS.get(manifest.home.key);
      return object?new Response(request.method==='HEAD'?null:object.body,{headers:{'content-type':'text/html; charset=utf-8','cache-control':'no-cache','x-viewer-source':'r2-html','x-viewer-renderer-version':manifest.rendererVersion||'legacy','x-viewer-revision':manifest.revision||''}}):json({error:'HTML is being prepared'},503);
    }
    let data;
    if (/\/api\/(audio|illustrations|idiom-illustrations)\//.test(path)) {
      const normalized = /\/api\/audio\/[^/]+$/.test(path)?`${path}/primary`:path;
      const resource=Object.values(manifest.files).map(f=>f.media?.[normalized]).find(Boolean);
      if(!resource)return json({error:'Media not found'},404);
      const object=await env[resource.bucket].get(resource.key);
      if(!object)return json({error:'Media not found'},404);
      const headers={'content-type':resource.type,'cache-control':'public,max-age=0,must-revalidate','etag':object.httpEtag,'access-control-allow-origin':'*','x-viewer-source':'r2'};
      return new Response(request.method==='HEAD'||request.headers.get('if-none-match')===object.httpEtag?null:object.body,{status:request.headers.get('if-none-match')===object.httpEtag?304:200,headers});
    }
    if(path==='/mcp-viewer/api/lists')data=await readFile(env,manifest,indexKey('','catalog'));
    else {
      const match=path.match(/^\/mcp-viewer\/api\/lists\/([^/]+)\/(.+)$/);
      if(!match)return json({error:'No such viewer route'},404);
      const list=decodeURIComponent(match[1]), tail=match[2];
      const chapterMatch=tail.match(/^(viewer|idioms)\/chapters\/([^/]+)$/);
      if(chapterMatch) {
        const c=manifest.chapters?.[chapterKey(list,chapterMatch[1],decodeURIComponent(chapterMatch[2]))];
        const object=c&&await env.VIEWER_SNAPSHOTS.get(c.key);
        if(!object)return json({error:'Chapter not found'},404);
        return new Response(request.method==='HEAD'?null:object.body,{headers:{'content-type':'text/html; charset=utf-8','cache-control':cacheControl,'x-viewer-source':'r2-html','x-chapter-hash':c.hash,'x-viewer-renderer-version':manifest.rendererVersion||'legacy','x-viewer-revision':manifest.revision||'','access-control-allow-origin':'*','access-control-expose-headers':'x-chapter-hash, x-viewer-renderer-version, x-viewer-revision'}});
      }
      if(tail==='viewer/bootstrap') {
        const index=await readFile(env,manifest,indexKey(list,'viewer-index'));
        if(index)data={index,idioms:await readFile(env,manifest,indexKey(list,'idiom-index')),chapters:viewerChapterDescriptors(manifest,list),...viewerRevisionFields(manifest,list)};
      } else if(tail==='viewer/index'||tail==='idioms/index') {
        const kind=tail==='viewer/index'?'viewer-index':'idiom-index';
        data=await readFile(env,manifest,indexKey(list,kind));
        if(data && url.searchParams.get('initial')==='1') {
          if(kind==='viewer-index'&&data.sections[0]) {
            const section=data.sections[0].key;
            data.initialSection={key:section,...await readFile(env,manifest,wordSection(list,section))};
          } else if(kind==='idiom-index') {
            const visible=new Set(data.entries.filter(e=>!e.hidden).map(e=>e.sectionKey));
            const first=data.chapters.flatMap(c=>c.sections).find(s=>visible.has(s.key));
            if(first)data.initialSection=await readFile(env,manifest,idiomSection(list,first.key));
          }
        }
      } else if(tail.startsWith('viewer/sections/'))data=await readFile(env,manifest,wordSection(list,decodeURIComponent(tail.slice(16))));
      else if(tail.startsWith('idioms/sections/'))data=await readFile(env,manifest,idiomSection(list,decodeURIComponent(tail.slice(16))));
      else if(tail==='viewer/search') {
        const q=(url.searchParams.get('q')||'').trim().replace(/[A-Z]/g,c=>c.toLowerCase());
        const chapters=q?Object.values(manifest.chapters||{}).filter(c=>c.list===list&&c.kind==='viewer'&&c.search):[];
        const corpus=await Promise.all(chapters.map(async c=>(await env.VIEWER_SNAPSHOTS.get(c.search.key)).json()));
        data={matches:corpus.flat().filter(w=>w.text.includes(q)).map(({wordId,sectionKey})=>({wordId,sectionKey}))};
      } else if(tail==='words/full'||tail==='idioms') {
        const words=tail==='words/full', index=await readFile(env,manifest,indexKey(list,words?'viewer-index':'idiom-index'));
        if(index) {
          const keys=words?index.sections.map(s=>s.key):index.chapters.flatMap(c=>c.sections.map(s=>s.key));
          const entries=[];
          // Bound concurrent R2 reads while preserving section order. Serial reads
          // across a whole notebook can exceed the production request timeout.
          for(let offset=0;offset<keys.length;offset+=6) {
            const shards=await Promise.all(keys.slice(offset,offset+6).map(key=>
              readFile(env,manifest,words?wordSection(list,key):idiomSection(list,key))));
            for(const shard of shards)entries.push(...(shard?.[words?'words':'entries']||[]));
          }
          data=words?{list:index.list,words:entries}:{managed:index.managed,chapters:index.chapters,entries};
        }
      }
    }
    if(data==null)return json({error:'Not found'},404);
    const body=JSON.stringify(data), etag=`"${await digest(body)}"`;
    const headers={'content-type':'application/json; charset=utf-8','access-control-allow-origin':'*','cache-control':cacheControl,etag,'x-viewer-source':'r2','x-viewer-revision':manifest.revision||'','access-control-expose-headers':'x-viewer-revision'};
    return new Response(request.method==='HEAD'||request.headers.get('if-none-match')===etag?null:body,{status:request.headers.get('if-none-match')===etag?304:200,headers});
  } catch(error) { if(error instanceof ViewerReadError) return json({error:error.message},error.status,{'cache-control':'no-store'}); console.error('Static viewer read failed',error);return json({error:'閲覧データを読み込めませんでした'},503,{'cache-control':'no-store'}); }
}
