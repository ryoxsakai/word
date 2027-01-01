import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync,writeFileSync } from 'node:fs';
import { callIdiomReorganization as run } from '../src/crossover-idiom-reorganization.js';
import { readIdioms,readIdiomIndex,readIdiomSection } from '../src/idioms.js';
import { callIdiomRead } from '../src/idiom-mcp.js';
import { catalogueFromIdioms } from '../src/idiom-selection.js';
import { MCP_READ_SCOPE,MCP_WRITE_SCOPE } from '../src/mcp-oauth.js';

const sql=new DatabaseSync(':memory:');
sql.exec(`PRAGMA foreign_keys=ON;
CREATE TABLE lists(id TEXT PRIMARY KEY); CREATE TABLE words(id TEXT PRIMARY KEY);
CREATE TABLE list_items(list_id TEXT,word_id TEXT,section_id INTEGER);
INSERT INTO lists VALUES('crossover-v3'),('other');
`);
for(const f of ['0037_independent_idioms.sql','0044_idiom_group_hierarchy.sql','0048_idiom_editor_fields.sql','0051_idiom_mcp_revision.sql','0055_idiom_labels.sql','0014_mcp_audit_log.sql','0065_crossover_idiom_selection_draft.sql'])sql.exec(readFileSync(new URL('../migrations/'+f,import.meta.url),'utf8'));
sql.exec("ALTER TABLE idiom_sections ADD COLUMN display_number INTEGER; ALTER TABLE idioms ADD COLUMN alternate_forms TEXT NOT NULL DEFAULT '[]'; CREATE TABLE idiom_illustrations(idiom_id TEXT PRIMARY KEY,job_id TEXT NOT NULL); CREATE TABLE viewer_snapshot_dirty(list_id TEXT,kind TEXT,section_key TEXT,revision TEXT,PRIMARY KEY(list_id,kind,section_key));");
// Include the production idiom mutation journal triggers, not just the
// journal table, to exercise the real ordering/dirty-snapshot path.
const snapshotMigration=readFileSync(new URL('../migrations/0057_viewer_snapshot_journal.sql',import.meta.url),'utf8');
for(const t of snapshotMigration.matchAll(/CREATE TRIGGER viewer_snapshot_(?:idiom_sections|idioms|idiom_senses|idiom_word_refs)_(?:insert|update|delete)[\s\S]*?END;/g))sql.exec(t[0]);
sql.exec(readFileSync(new URL('../migrations/0066_crossover_idiom_reorganization.sql',import.meta.url),'utf8'));
const LIST='crossover-v3';
const addSection=sql.prepare("INSERT INTO idiom_sections(list_id,section_key,subtitle,chapter_key,chapter_subtitle,chapter_order,sort_order,group_key,group_subtitle,group_order,display_number,labels)VALUES(?,?,?,?,?,?,?,?,?,?,?,?)");
const addEntry=sql.prepare("INSERT INTO idioms(id,list_id,phrase,section_key,sort_order,hidden,synonyms,antonyms,notes,aliases,alternate_forms,label_key,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)");
const addSense=sql.prepare("INSERT INTO idiom_senses(id,idiom_id,meaning,sort_order) VALUES(?,?,?,?)");
const addRef=sql.prepare("INSERT INTO idiom_word_refs(sense_id,word_id,source) VALUES(?,?,?)");
const addWord=sql.prepare("INSERT OR IGNORE INTO words(id) VALUES(?)");
const addIll=sql.prepare("INSERT INTO idiom_illustrations(idiom_id,job_id) VALUES(?,?)");
let plan,share={};
if(process.env.IDIOM_REORG_PLAN&&process.env.IDIOM_ORIGINAL_FIXTURE&&process.env.IDIOM_ORIGINAL_SHARE){
 plan=JSON.parse(readFileSync(process.env.IDIOM_REORG_PLAN,'utf8'));
 const data=JSON.parse(readFileSync(process.env.IDIOM_ORIGINAL_FIXTURE,'utf8'));
 const shared=readFileSync(process.env.IDIOM_ORIGINAL_SHARE,'utf8').trim().split('\n').map(JSON.parse);
 for(const e of shared)if(e.state!=='pending')share[e.id]=e.state;
 for(const [ci,ch] of data.chapters.entries())for(const [si,s] of ch.sections.entries())addSection.run(LIST,s.key,s.subtitle,ch.key,ch.subtitle,ci,si,s.groupKey??null,s.groupSubtitle??null,s.groupOrder??null,s.number??null,JSON.stringify(s.labels||[]));
 for(const [i,e] of data.entries.entries()){
   addEntry.run(e.key,LIST,e.phrase,e.sectionKey,i+1,Number(!!e.hidden),e.synonyms||'',e.antonyms||'',e.notes||'',JSON.stringify(e.aliases||[]),JSON.stringify(e.alternateForms||[]),e.labelKey??null,'2000-01-01');
   for(const [si,s] of e.meanings.entries()){
     addSense.run(s.id,e.key,s.meaning,si);for(const r of s.refs||[]){addWord.run(String(r.wordId));addRef.run(s.id,String(r.wordId),r.source||'idiom');}
   }
   if(e.illustration?.jobId)addIll.run(e.key,e.illustration.jobId);
 }
}else{
 const id=n=>'idiom-'+String(n).padStart(4,'0');
 // Original source: visible 1..1201 plus 456 pre-existing hidden rows, with
 // stable labels, meanings/references, notes, alternate forms, aliases/images.
 for(let s=1;s<=20;s++)addSection.run(LIST,'old-'+s,'Old '+s,'old-ch-'+Math.ceil(s/5),'Old Chapter',Math.ceil(s/5),s,null,null,null,s,JSON.stringify([{key:'label',name:'Label'}]));
 for(let i=1;i<=1657;i++){
   const sec='old-'+Math.min(20,Math.ceil(i/100));
   addEntry.run(id(i),LIST,'phrase '+i,sec,i,i>1201?1:0,'syn '+i,'ant '+i,'note '+i,JSON.stringify(['alias '+i]),JSON.stringify(['form '+i]),i%2?'label':null,'2000-01-01');
   addSense.run('sense-'+i,id(i),'訳 '+i,0);if(i%19===0){addWord.run('word-'+i);addRef.run('sense-'+i,'word-'+i,'source');}
   if(i%3===0)addIll.run(id(i),'image-'+i);
   if(i<=500)share[id(i)]='include';else if(i<=619)share[id(i)]='exclude';
 }
 const keys=(kind,n)=>'cv-curated-v373-'+kind+'-'+String(n).padStart(16,'0');
 const sections=[],placements=[],relations=[];
 const chosen=[...Array.from({length:458},(_,i)=>id(i+43)),...Array.from({length:42},(_,i)=>id(501+i))];
 let k=0;
 for(let s=1;s<=44;s++){
   // 16 sections of 12, 28 of 11 = 500. Separate seven chapters.
   const n=s<=16?12:11,ch=Math.min(7,Math.ceil(s/7)); // ch7 has two sections
   sections.push({section_key:keys('sec',s),subtitle:'New '+s,chapter_key:keys('ch',ch),chapter_subtitle:'New Chapter '+ch,chapter_rank:ch,
     sort_order:s-(ch-1)*7,group_key:keys('group',ch),group_subtitle:'New Group '+ch,group_order:1});
   for(let j=1;j<=n;j++)placements.push({id:chosen[k++],section_key:keys('sec',s),sort_order:j});
 }
 assert.equal(k,500);
 for(let i=0;i<30;i++)relations.push({source_id:id(i+1),target_id:chosen[0],kind:i<28?'synonym':'alternate',note:'relation '+i,sort_order:i+1});
 for(let i=0;i<7;i++){
   const a=chosen[2+i*2],b=chosen[3+i*2];relations.push({source_id:a,target_id:b,kind:'antonym',note:'contrast',sort_order:1},{source_id:b,target_id:a,kind:'antonym',note:'contrast',sort_order:1});
 }
 plan={expected_revision:31731,expected_shared_revision:373,visible_ids:Array.from({length:1201},(_,i)=>id(i+1)),sections,placements,relations};
}
for(const s of ['other-sec'])addSection.run('other',s,'Other','other-ch','Other',0,0,null,null,null,null,'[]');
addEntry.run('other-id','other','other','other-sec',1,0,'','','','[]','[]',null,'2000-01-01');addSense.run('other-sense','other-id','other meaning',0);
sql.prepare("INSERT INTO crossover_idiom_selection_draft(owner_key,revision,decisions_json,updated_at,shared_revision,shared_json,shared_at)VALUES(?,?,?,?,?,?,?)").run('crossover-owner',373,JSON.stringify(share),'2000-01-01',373,JSON.stringify(share),'2000-01-01');
sql.prepare('UPDATE idiom_mcp_revision SET revision=? WHERE id=1').run(plan.expected_revision);
sql.exec('DELETE FROM viewer_snapshot_dirty');
let injectBefore=null,failAt=-1;
const db={prepare(q){let args=[];return {bind(...x){args=x;return this},async first(){return sql.prepare(q).get(...args)||null},async all(){return{results:sql.prepare(q).all(...args)}},async run(){return{meta:{changes:Number(sql.prepare(q).run(...args).changes)}}}}},async batch(stmts){
 if(injectBefore){const f=injectBefore;injectBefore=null;f();}
 sql.exec('BEGIN');
 try{for(let i=0;i<stmts.length;i++){if(i===failAt){failAt=-1;throw Error('simulated late DB failure');}await stmts[i].run();}sql.exec('COMMIT');}
 catch(e){sql.exec('ROLLBACK');throw e;}
}};
const auth={actor:'fixture-owner',scopes:[MCP_READ_SCOPE,MCP_WRITE_SCOPE]},readOnly={scopes:[MCP_READ_SCOPE]};
const read=(name,args)=>run(name,args,db,readOnly),write=(name,args)=>run(name,args,db,auth);
const PRE='preview_crossover_idiom_reorganization',APP='apply_crossover_idiom_reorganization',ROLL='rollback_crossover_idiom_reorganization';
const source=()=>JSON.stringify({idioms:sql.prepare('SELECT * FROM idioms ORDER BY id').all(),sections:sql.prepare('SELECT * FROM idiom_sections ORDER BY list_id,section_key').all(),senses:sql.prepare('SELECT * FROM idiom_senses ORDER BY id').all(),refs:sql.prepare('SELECT * FROM idiom_word_refs ORDER BY sense_id,word_id').all(),images:sql.prepare('SELECT * FROM idiom_illustrations ORDER BY idiom_id').all(),relations:sql.prepare('SELECT * FROM crossover_idiom_relations ORDER BY source_id,target_id,kind').all()});
// Optional workerd / Miniflare run: preserve the original SQLite fixture as a
// baseline, seed a real D1 fixture from its table data, and call the same
// production tool code through D1's actual prepare/batch transaction API.
if(process.env.IDIOM_REORG_D1==='1'){
 const {Miniflare}=await import('miniflare');
 const mf=new Miniflare({modules:true,script:"export default {fetch(){return new Response('ok')}}",compatibilityDate:'2024-11-01',d1Databases:['DB']});
 try{
   const d1=await mf.getD1Database('DB');
   const schema=sql.prepare("SELECT type,name,sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY rowid").all();
   const runSchema=async x=>d1.exec(x.sql.replace(/\s*\n\s*/g,' '));
   for(const x of schema.filter(x=>x.type==='table'))await runSchema(x);
   for(const x of schema.filter(x=>x.type==='table')){
      const records=sql.prepare('SELECT * FROM "'+x.name+'"').all();
      if(!records.length)continue;
      const keys=Object.keys(records[0]),q='INSERT INTO "'+x.name+'" ('+keys.map(k=>'"'+k+'"').join(',')+') VALUES ('+keys.map(()=>'?').join(',')+')';
      for(let i=0;i<records.length;i+=100)await d1.batch(records.slice(i,i+100).map(r=>d1.prepare(q).bind(...keys.map(k=>r[k]))));
   }
   for(const x of schema.filter(x=>x.type!=='table'))await runSchema(x);
   if(!process.env.IDIOM_REORG_PLAN)plan.visible_ids=catalogueFromIdioms(await readIdioms(d1,LIST)).map(e=>e.id);
   const preview=await run(PRE,{plan},d1,readOnly);
   const result=await run(APP,{plan,preview_hash:preview.preview_hash,confirm:'APPLY_CROSSOVER_IDIOM_500'},d1,auth);
   assert(result.ok,JSON.stringify(result.verification));
   assert.equal((await d1.prepare('SELECT count(*) n FROM crossover_idiom_relations').first()).n,44);
   assert.equal((await d1.prepare("SELECT count(*) n FROM viewer_snapshot_dirty WHERE list_id='crossover-v3' AND kind='idiom-index'").first()).n,1);
   const restore=await run(ROLL,{history_id:result.history_id,expected_revision:result.applied_revision,confirm:'ROLLBACK_CROSSOVER_IDIOM_500'},d1,auth);
   assert(restore.ok,JSON.stringify(restore));
   console.log('Real D1 / workerd 1657 source, 1201→500, read-only preview, atomic apply, exact rollback verified');
 }finally{await mf.dispose();}
}
const before=source(),revision=()=>sql.prepare('SELECT revision FROM idiom_mcp_revision').get().revision;
const currentIds=catalogueFromIdioms(await readIdioms(db,LIST)).map(e=>e.id);
if(!process.env.IDIOM_REORG_PLAN)plan.visible_ids=currentIds;
assert.deepEqual(currentIds,plan.visible_ids);
const p=await read(PRE,{plan});if(process.env.IDIOM_REORG_PREVIEW_OUT)writeFileSync(process.env.IDIOM_REORG_PREVIEW_OUT,JSON.stringify(p,null,2));assert.equal(p.read_only,true);assert.equal(p.summary.total_before,1657);assert.equal(p.summary.newly_hidden,701);
assert.equal(p.summary.previous_hidden_preserved,456);assert.equal(p.summary.chapters,7);assert.equal(p.summary.sections,44);assert.equal(p.summary.replaced_from_shared,42);
assert.deepEqual(p.summary.relation_counts,{synonym:28,alternate:2,antonym:14});
assert.deepEqual(p.selected_ids,plan.placements.map(x=>x.id));assert.equal(source(),before);assert.equal(revision(),plan.expected_revision);
const bad=structuredClone(plan);bad.placements[1].id=bad.placements[0].id;await assert.rejects(read(PRE,{plan:bad}),/unique subset/);
const bad2=structuredClone(plan);bad2.relations[0].target_id='other-id';await assert.rejects(read(PRE,{plan:bad2}),/foreign relation/);
await assert.rejects(read(PRE,{plan:{...plan,expected_shared_revision:374}}),/Shared selection revision conflict/);
await assert.rejects(read(APP,{plan,preview_hash:p.preview_hash,confirm:'APPLY_CROSSOVER_IDIOM_500'}),/write scope/);
const args={plan,preview_hash:p.preview_hash,confirm:'APPLY_CROSSOVER_IDIOM_500'};
await assert.rejects(write(APP,{...args,preview_hash:'a'.repeat(64)}),/Preview hash conflict/);
injectBefore=()=>sql.prepare('UPDATE crossover_idiom_selection_draft SET shared_revision=374 WHERE owner_key=?').run('crossover-owner');
await assert.rejects(write(APP,args),/CHECK constraint/);assert.equal(source(),before);assert.equal(revision(),plan.expected_revision);
sql.prepare('UPDATE crossover_idiom_selection_draft SET shared_revision=373 WHERE owner_key=?').run('crossover-owner');
failAt=5;await assert.rejects(write(APP,args),/simulated late DB failure/);assert.equal(source(),before);assert.equal(revision(),plan.expected_revision);assert.equal(sql.prepare('SELECT count(*) n FROM crossover_idiom_reorganization_history').get().n,0);
const applied=await write(APP,args);assert.equal(applied.ok,true,JSON.stringify(applied.verification));assert.equal(applied.verification.visible,500);assert.equal(applied.verification.total,1657);
console.log('apply result',JSON.stringify(applied.verification),'revision',applied.applied_revision);
assert.equal(sql.prepare("SELECT count(*) n FROM idioms WHERE list_id='other'").get().n,1);
assert.equal(sql.prepare('SELECT count(*) n FROM crossover_idiom_relations').get().n,44);
assert.equal(sql.prepare("SELECT count(*) n FROM viewer_snapshot_dirty WHERE list_id='crossover-v3' AND kind='idiom-index'").get().n,1);
for(const sec of plan.sections)assert(sql.prepare("SELECT 1 FROM viewer_snapshot_dirty WHERE list_id=? AND kind='idiom-section' AND section_key=?").get(LIST,sec.section_key));
assert.equal(sql.prepare('SELECT count(*) n FROM crossover_idiom_reorganization_history').get().n,1);
const index=await readIdiomIndex(db,LIST);assert.equal(index.entries.length,1657);assert.equal(index.entries.filter(e=>!e.hidden).length,500);
// The pre-existing raw index includes hidden flags; preserve that contract,
// but guarantee the ordinary catalogue and search still exclude hidden IDs.
const formerVisible=new Set(plan.visible_ids),selectedIds=new Set(plan.placements.map(x=>x.id));
const hiddenIndex=index.entries.filter(e=>e.hidden);
assert.equal(hiddenIndex.length,1157);
assert.equal(hiddenIndex.filter(e=>!formerVisible.has(e.key)).length,456);
assert.equal(hiddenIndex.filter(e=>formerVisible.has(e.key)).length,701);
assert(hiddenIndex.every(e=>!e.selectionRelations?.length));
assert(hiddenIndex.filter(e=>!formerVisible.has(e.key)).every(e=>e.selectionArchived!==true));
assert(hiddenIndex.filter(e=>formerVisible.has(e.key)).every(e=>e.selectionArchived===true));
const normalIds=[];
for(let offset=0;offset<500;offset+=100){
 const listing=await callIdiomRead('list_idioms',{list_id:LIST,limit:100,offset},db);
 assert.equal(listing.pagination.totalCount,500);
 assert(listing.entries.every(e=>!e.hidden&&selectedIds.has(e.id)));
 normalIds.push(...listing.entries.map(e=>e.id));
}
assert.equal(new Set(normalIds).size,500);
const structure=await callIdiomRead('get_idiom_structure',{list_id:LIST},db);
assert.deepEqual(structure.chapters.filter(c=>c.display).map(c=>c.display),Array.from({length:7},(_,i)=>'Chapter '+(i+1)));
assert.equal(structure.sections.filter(s=>s.display).length,44);
assert(structure.chapters.some(c=>c.display===null),'archived chapter metadata survives without a display number');
assert.equal(applied.verification.visible_chapter_numbers_match,true);
const explicitHidden=await callIdiomRead('list_idioms',{list_id:LIST,include_hidden:true,limit:1},db);
assert.equal(explicitHidden.pagination.totalCount,1657);

const typed=index.entries.flatMap(e=>e.selectionRelations||[]);assert.equal(typed.length,44);assert.equal(typed.filter(x=>x.kind==='antonym'&&x.direction==='outbound').length,14);
const rel=plan.relations.find(x=>x.kind==='synonym'),target=index.entries.find(x=>x.key===rel.target_id),alias=index.entries.find(x=>x.key===rel.source_id);
assert(alias.hidden);assert.equal(target.selectionRelations.find(x=>x.relatedId===alias.key).direction,'inbound');
assert.equal(target.selectionRelations.find(x=>x.relatedId===alias.key).relatedPhrase,alias.phrase);
const full=await readIdiomSection(db,LIST,target.sectionKey);assert(full.entries.find(x=>x.key===target.key).selectionRelations.some(x=>x.relatedId===alias.key));
const archived=await readIdiomSection(db,LIST,alias.sectionKey);assert(archived.entries.find(x=>x.key===alias.key).hidden);assert.equal(archived.entries.find(x=>x.key===alias.key).selectionArchived,true);
const readAlias=await callIdiomRead('get_idiom',{list_id:LIST,idiom_id:alias.key},db);assert.equal(readAlias.idiom.selection_canonical_id,target.key);assert.equal(readAlias.idiom.selection_archived,true);
const hits=await callIdiomRead('search_idioms',{list_id:LIST,query:alias.phrase},db);assert(hits.entries.some(e=>e.id===target.key));assert(hits.entries.every(e=>!e.hidden&&selectedIds.has(e.id)));
const afterRevision=revision(),again=await write(APP,args);assert(again.already_applied);assert.equal(revision(),afterRevision);
await assert.rejects(write(ROLL,{history_id:applied.history_id,expected_revision:afterRevision-1,confirm:'ROLLBACK_CROSSOVER_IDIOM_500'}),/rollback would overwrite/);
const restored=await write(ROLL,{history_id:applied.history_id,expected_revision:afterRevision,confirm:'ROLLBACK_CROSSOVER_IDIOM_500'});assert.equal(restored.ok,true,JSON.stringify(restored));assert.equal(source(),before);assert((await readIdiomIndex(db,LIST)).entries.every(e=>e.selectionArchived!==true));
const secondRollback=await write(ROLL,{history_id:applied.history_id,expected_revision:afterRevision,confirm:'ROLLBACK_CROSSOVER_IDIOM_500'});assert(secondRollback.already_rolled_back);
assert.equal(sql.prepare('SELECT count(*) n FROM idiom_mcp_guard').get().n,0);
assert.equal(sql.prepare('PRAGMA foreign_key_check').all().length,0);
console.log('Crossover idiom 1201→500: exact order/44 sections/44 typed relations, CAS/atomic rollback/idempotency, all 1657 source IDs/content/hidden/refs/images preserved; rollback exact');
