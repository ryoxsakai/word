import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {createHmac} from 'node:crypto';
import {build} from 'esbuild';
const bundle=await build({entryPoints:[new URL('../src/index.js',import.meta.url).pathname],bundle:true,format:'esm',platform:'browser',write:false});
const {default:app}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].contents).toString('base64'));
import {MCP_READ_SCOPE,MCP_WRITE_SCOPE} from '../src/mcp-oauth.js';

const sql=new DatabaseSync(':memory:');
sql.exec(`PRAGMA foreign_keys=ON;
CREATE TABLE lists(id TEXT PRIMARY KEY);
CREATE TABLE words(id TEXT PRIMARY KEY);
INSERT INTO lists VALUES ('crossover-v3'),('other');
`);
for(const n of ['0037_independent_idioms.sql','0044_idiom_group_hierarchy.sql','0048_idiom_editor_fields.sql','0051_idiom_mcp_revision.sql','0055_idiom_labels.sql'])
  sql.exec(readFileSync(new URL('../migrations/'+n,import.meta.url),'utf8'));
sql.exec("ALTER TABLE idiom_sections ADD COLUMN display_number INTEGER; ALTER TABLE idioms ADD COLUMN alternate_forms TEXT NOT NULL DEFAULT '[]';");
sql.exec(readFileSync(new URL('../migrations/0065_crossover_idiom_selection_draft.sql',import.meta.url),'utf8'));
for(const list of ['crossover-v3','other'])sql.prepare("INSERT INTO idiom_sections(list_id,section_key,subtitle,chapter_key,chapter_subtitle,chapter_order,sort_order) VALUES (?,?,?,?,?,?,?)").run(list,'sec','Group','ch','Chapter',1,1);
for(let i=1;i<=50;i++){
 sql.prepare("INSERT INTO idioms(id,list_id,phrase,section_key,sort_order,hidden,notes) VALUES (?,?,?,?,?,?,?)").run('id-'+i,'crossover-v3','phrase '+i,'sec',i,i===50?1:0,'sample note');
 sql.prepare("INSERT INTO idiom_senses(id,idiom_id,meaning) VALUES (?,?,?)").run('sense-'+i,'id-'+i,'和訳 '+i);
}
sql.exec("INSERT INTO idioms(id,list_id,phrase,section_key,sort_order) VALUES ('other-id','other','other','sec',1); INSERT INTO idiom_senses(id,idiom_id,meaning) VALUES ('other-sense','other-id','別帳');");
let intercept=null;
const db={prepare(query){let bind=[];return {bind(...x){bind=x;return this},async first(){return sql.prepare(query).get(...bind)||null},async all(){return{results:sql.prepare(query).all(...bind)}},async run(){if(intercept && /(?:INSERT INTO|UPDATE) crossover_idiom_selection_draft/.test(query)){const f=intercept;intercept=null;f();}const r=sql.prepare(query).run(...bind);return{meta:{changes:Number(r.changes)}}}}}};
const origin='https://vocab.lrnr.jp',secret='synthetic-only-secret-for-selection-fixtures';
const env={DB:db,VOCAB_MCP_SESSION_SECRET:secret,VOCAB_MCP_API_KEY:'synthetic-fixture-key'};
function token(client,scope){
 const enc=v=>Buffer.from(JSON.stringify(v)).toString('base64url');
 const body=enc({alg:'HS256',typ:'at+jwt'})+'.'+enc({iss:origin,aud:'vocab-mcp',sub:client,client_id:client,exp:Math.floor(Date.now()/1000)+3600,scope});
 return body+'.'+createHmac('sha256',secret).update(body).digest('base64url');
}
const browser=token('iphone',MCP_READ_SCOPE+' '+MCP_WRITE_SCOPE),pc=token('pc',MCP_READ_SCOPE+' '+MCP_WRITE_SCOPE),dot=token('dot',MCP_READ_SCOPE);
async function request(path,method='GET',body,auth=browser){
 const headers={'Content-Type':'application/json'};if(auth)headers.Authorization='Bearer '+auth;
 const r=await app.fetch(new Request(origin+path,{method,headers,...(body===undefined?{}:{body:JSON.stringify(body)})}),env);
 return {status:r.status,headers:r.headers,body:await r.json()};
}
const path='/mcp-editor/api/idiom-selection',get=async auth=>(await request(path,'GET',undefined,auth)).body;
const rpc=(auth)=>request('/mcp','POST',{jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'get_crossover_idiom_selection_draft',arguments:{}}},auth);
const state=()=>JSON.stringify({i:sql.prepare('SELECT * FROM idioms ORDER BY id').all(),s:sql.prepare('SELECT * FROM idiom_senses ORDER BY id').all(),r:sql.prepare('SELECT * FROM idiom_mcp_revision').all()});
let before=state();
assert.equal((await request(path,'GET',undefined,null)).status,401);
assert.equal((await request('/mcp-viewer/api/idiom-selection','GET',undefined,null)).status,404);
assert.equal((await request('/api/idiom-selection','GET',undefined,null)).status,404);
assert.equal((await rpc(null)).status,401);
let q=await request(path);assert.equal(q.status,200);assert.match(q.headers.get('cache-control'),/no-store/);
assert.deepEqual(q.body.counts,{total:49,include:0,exclude:0,pending:49,target:500});
assert.equal(q.body.revision,0);assert.equal(q.body.entries[0].id,'id-1');assert.equal(q.body.entries.at(-1).no,49);
assert(!q.body.entries.some(e=>e.id==='id-50'||e.id==='other-id'));
const save=(base,changes,share=false,auth=browser)=>request(path,'PUT',{expected_revision:base.revision,source_revision:base.source_revision,changes,share},auth);
for(const id of ['id-50','other-id','not-real'])assert.equal((await save(q.body,[{id,state:'include'}])).status,400);
assert.equal((await save(q.body,[{id:'id-1',state:'include'}],false,dot)).status,403);
const first=await save(q.body,[{id:'id-1',state:'include'},{id:'id-2',state:'exclude'}]);
assert.equal(first.status,200);assert.equal(first.body.revision,1);assert.equal(first.body.counts.pending,47);
assert.equal((await save(q.body,[{id:'id-3',state:'include'}],false,pc)).status,409);
let other=await get(pc);assert.equal(other.decisions['id-1'],'include','authorized second device shares owner draft');
const second=await save(other,[{id:'id-1',state:'pending'},{id:'id-2',state:'include'}],true,pc);
assert.equal(second.status,200);assert.equal(second.body.shared_revision,2);assert.deepEqual(second.body.shared.included_ids,['id-2']);
const read=await rpc(dot);assert.equal(read.status,200);assert.equal(read.body.result.isError,false);assert.deepEqual(read.body.result.structuredContent.included_ids,['id-2']);assert.equal(read.body.result.structuredContent.counts.total,49);
const third=await save(second.body,[{id:'id-3',state:'exclude'}]);assert.equal(third.status,200);assert.equal(third.body.revision,3);assert.deepEqual(third.body.shared.included_ids,['id-2']);assert.deepEqual(third.body.shared.excluded_ids,[]);
assert.equal(state(),before,'draft edits leave all source rows/revision unchanged');
// Race against another draft writer after the GET and validations.
intercept=()=>sql.prepare('UPDATE crossover_idiom_selection_draft SET revision=revision+1 WHERE owner_key=?').run('crossover-owner');
assert.equal((await save(third.body,[{id:'id-4',state:'include'}])).status,409);
assert.equal((await get()).decisions['id-4'],undefined);
// Source catalogue changes must also invalidate the old selection base.
const base=await get();sql.prepare('UPDATE idioms SET hidden=1 WHERE id=?').run('id-2');
assert.equal((await save(base,[{id:'id-4',state:'include'}])).status,409);
other=await get();assert.equal(other.counts.total,48);assert.equal(other.no_longer_visible_count,1);assert(!other.included_ids.includes('id-2'));
assert.equal((await save(other,[{id:'id-2',state:'include'}])).status,400);
assert.equal(sql.prepare('SELECT count(*) n FROM crossover_idiom_selection_draft').get().n,1);
console.log('Idiom selection: auth, draft CAS, source revision CAS, cross-device owner, hidden/foreign IDs, share snapshot, read-only MCP, source unchanged passed');
