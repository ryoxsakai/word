import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { Miniflare } from "miniflare";
import { build } from "esbuild";
import { handleMcpRoute } from "../src/mcp.js";
const mf = new Miniflare({ modules:true,
  script:'export default { fetch() { return new Response("ok"); } }',
  compatibilityDate:"2024-11-01", d1Databases:["DB"], r2Buckets:["VIEWER_SNAPSHOTS"] });
const origin="https://audit-test.example";
const secret="synthetic-crossover-audit-test-only";
function token(scope,client_id="fixture") {
  const header=Buffer.from(JSON.stringify({alg:"HS256",typ:"at+jwt"})).toString("base64url");
  const payload=Buffer.from(JSON.stringify({iss:origin,aud:"vocab-mcp",client_id,scope,exp:Math.floor(Date.now()/1000)+600})).toString("base64url");
  return header+"."+payload+"."+createHmac("sha256",secret).update(header+"."+payload).digest("base64url");
}
const read=token("vocab:read"),write=token("vocab:read vocab:write");
function normalizeSql(sql) {
  const triggers=[];
  return sql.replace(/^\s*--.*$/gm,"").replace(/CREATE\s+TRIGGER[\s\S]*?END\s*;/gi,t=>{
    const marker="__TRIGGER_"+triggers.length+"__";triggers.push(t.replace(/;\s*$/,"").replace(/\s+/g," "));return marker+";";
  }).split(";").map(s=>s.trim().replace(/\s+/g," ")).filter(Boolean)
    .map(s=>s.replace(/__TRIGGER_(\d+)__/g,(_,i)=>triggers[Number(i)])+";").join("\n");
}
try {
  const db=await mf.getD1Database("DB");
  const env={DB:db,VOCAB_MCP_SESSION_SECRET:secret};
  const dir=new URL("../migrations/",import.meta.url);
  const selected=["0001","0002","0003","0004","0005","0006","0007","0008","0009","0010","0011","0012","0013","0014","0015","0016","0024","0025","0026","0028","0030","0031","0035","0036","0037","0048","0051","0052","0053","0055"];
  for(const prefix of selected) {
    let sql=readFileSync(new URL(readdirSync(dir).find(x=>x.startsWith(prefix+"_")),dir),"utf8");
    // Only needed schema, not production seed data.
    if(prefix==="0030") sql=sql.slice(0,sql.indexOf("-- crossover Chapter"));
    if(prefix==="0053") sql=sql.split("CREATE TABLE")[0];
    await db.exec(normalizeSql(sql));
  }
  await db.exec(normalizeSql(`
    INSERT INTO lists(id,name) VALUES('crossover-v3','crossover'),('legacy','crossover legacy');
    INSERT INTO chapters(id,list_id,subtitle,sort_order) VALUES(1,'crossover-v3','C1',1);
    INSERT INTO sections(id,list_id,name,chapter_id) VALUES(3,'crossover-v3','S3',1);
    INSERT INTO words(id,spelling,pronunciation) VALUES('a','alpha','/æ/');
    INSERT INTO list_items(list_id,word_id,no,branch,section_id,label_id) VALUES('crossover-v3','a',1,0,3,null);
    INSERT INTO senses(word_id,pos,meaning,is_primary) VALUES('a','名','意味',1);
  `));
  // Migration adds only revision metadata; pre-existing notes remain at rev0.
  await db.exec(normalizeSql(readFileSync(new URL("0062_crossover_note_revisions.sql",dir),"utf8")));
  await db.exec(normalizeSql(readFileSync(new URL("0063_crossover_content_revisions.sql",dir),"utf8")));
  await db.exec(normalizeSql(readFileSync(new URL("0064_crossover_reference_membership.sql",dir),"utf8")));
  await db.exec(normalizeSql(readFileSync(new URL("0057_viewer_snapshot_journal.sql",dir),"utf8")));
  async function rpc(name,args={},access=read,path="/mcp",overrideEnv=env) {
    const response=await handleMcpRoute(new Request(origin+path,{
      method:"POST",headers:{"Content-Type":"application/json",...(access?{Authorization:"Bearer "+access}:{})},
      body:JSON.stringify({jsonrpc:"2.0",id:1,method:"tools/call",params:{name,arguments:args}})
    }),overrideEnv);
    return {status:response.status,body:await response.json()};
  }
  const trackedRpc=(name,args)=>rpc(name,args,write);
  function ok(r){assert.equal(r.status,200);assert.equal(r.body.result?.isError,false,JSON.stringify(r));return r.body.result.structuredContent;}
  async function fail(name,args,pattern,access=write){
    const r=await rpc(name,args,access);assert.equal(r.body.result?.isError,true,JSON.stringify(r));assert.match(r.body.result.content[0].text,pattern);
  }
  await db.exec(normalizeSql(`
    INSERT INTO words(id,spelling,notes) VALUES ('b','beta','keep beta'),('legacy-only','legacy only','not current');
    INSERT INTO senses(word_id,pos,meaning,is_primary) VALUES('b','名','keep sense',1);
    INSERT INTO examples(word_id,sentence,translation,type,sort_order) VALUES('b','keep phrase','keep translation','phrase',0);
    INSERT INTO derivatives(word_id,word,pos,meaning,sort_order) VALUES('b','beta-like','形','keep deriv',0);
    INSERT INTO list_items(list_id,word_id,no,branch,section_id,label_id) VALUES('crossover-v3','b',2,0,3,null),('legacy','b',1,0,null,null),('legacy','legacy-only',2,0,null,null);
    INSERT INTO tags(word_id,tag_key,tag_value) VALUES('a','oxford5000','B1'),('b','awl','4'),('b','custom:fixture','keep');
  `));
  const rows=async sql=>(await db.prepare(sql).all()).results;
  const getUnchanged=async()=>({words:await rows("SELECT * FROM words ORDER BY id"),senses:await rows("SELECT * FROM senses ORDER BY id"),phrases:await rows("SELECT * FROM examples ORDER BY id"),derivatives:await rows("SELECT * FROM derivatives ORDER BY id"),memberships:await rows("SELECT * FROM list_items ORDER BY word_id,list_id"),other_tags:await rows("SELECT * FROM tags WHERE tag_key NOT IN('eiken','eiken_estimate') ORDER BY word_id,tag_key")});
  const original=await getUnchanged();
  const itemA={word_id:"a",spelling:"alpha",no:1,grade:"準2級",source_numbers:[11]}, itemB={word_id:"b",spelling:"beta",no:2,grade:"準1級",source_numbers:[803,2256]};
  const args={eiken_assignment:{phase:"preview",source_digest:"a".repeat(64),items:[itemA,itemB]}};
  const makeApply=(v,p)=>({eiken_assignment:{...v.eiken_assignment,phase:"apply",proposal_hash:p.proposal_hash,confirm_shared:true}});
  const p=ok(await rpc("update_word",args,write));
  assert.equal(p.changed_count,2);
  assert.deepEqual(p.affected_notebooks,{"crossover-v3":2,legacy:1});
  assert.equal((await rows("SELECT * FROM tags WHERE tag_key='eiken'")).length,0);
  assert.deepEqual(await getUnchanged(),original);
  await fail("update_word",{...args,notes:"no"},/Only eiken_assignment/);
  await fail("update_word",{eiken_assignment:{...args.eiken_assignment,items:[{...itemA,no:2}]}},/position changed/);
  await fail("update_word",{eiken_assignment:{...args.eiken_assignment,items:[{...itemA,source_numbers:[1451]}]}},/Invalid or duplicate/);
  await fail("update_word",{eiken_assignment:{...args.eiken_assignment,items:[{...itemA,word_id:"legacy-only",spelling:"legacy only"}]}},/Missing or duplicate/);
  await fail("update_word",{eiken_assignment:{...args.eiken_assignment,items:[itemA,itemA]}},/Invalid or duplicate/);
  await fail("update_word",{eiken_assignment:{...makeApply(args,p).eiken_assignment,confirm_shared:false}},/Explicit shared/);
  await fail("update_word",{eiken_assignment:{...makeApply(args,p).eiken_assignment,items:[{...itemA,grade:"2級"},itemB]}},/Proposal hash conflict/);
  // Revision changes after preview invalidate all items, even when tag remains blank.
  await db.prepare("UPDATE words SET notes=notes WHERE id='a'").run();
  await fail("update_word",makeApply(args,p),/Proposal hash conflict/);
  const fresh=ok(await rpc("update_word",args,write));
  const result=ok(await rpc("update_word",makeApply(args,fresh),write));
  assert.equal(result.updated,2);assert.equal(result.verified,2);
  assert.deepEqual((await rows("SELECT word_id,tag_value FROM tags WHERE tag_key='eiken' ORDER BY word_id")).map(x=>[x.word_id,x.tag_value]),[["a","準2級"],["b","準1級"]]);
  assert.deepEqual(await getUnchanged(),original);
  const replay=ok(await rpc("update_word",args,write));
  assert.equal(replay.changed_count,0);
  assert.equal(ok(await rpc("update_word",makeApply(args,replay),write)).already_present,2);
  await fail("update_word",{eiken_assignment:{...args.eiken_assignment,items:[{...itemA,grade:"2級"}]}},/Existing eiken tag conflicts/);
  assert.equal((await rows("SELECT * FROM mcp_audit_log WHERE action='assign_crossover_eiken_ex_tags'")).length,1);
  assert.ok((await rows("SELECT * FROM viewer_snapshot_dirty WHERE list_id='crossover-v3'")).some(r=>r.kind==="viewer-index"));
  await db.exec(normalizeSql(`
    INSERT INTO words(id,spelling,notes) VALUES ('c','gamma','keep gamma'),('d','delta','keep delta'),('e','epsilon','basic');
    INSERT INTO list_items(list_id,word_id,no,branch,section_id,label_id) VALUES('crossover-v3','c',3,0,3,null),('crossover-v3','d',4,0,3,null),('crossover-v3','e',5,0,3,null);
    INSERT INTO tags(word_id,tag_key,tag_value) VALUES('c','cefr_provisional','C1'),('d','oxford5000','B2'),('e','oxford5000','A1');
  `));
  const beforeEstimate=await getUnchanged();
  const c={word_id:"c",spelling:"gamma",no:3,grade:"1級",cefr:"C1",cefr_source:"cefr_provisional"};
  const d={word_id:"d",spelling:"delta",no:4,grade:"準1級",cefr:"B2",cefr_source:"oxford5000"};
  const es={eiken_assignment:{kind:"estimate",phase:"preview",source_digest:"b".repeat(64),items:[c,d]}};
  const epr=ok(await rpc("update_word",es,write));
  assert.equal(epr.tag_key,"eiken_estimate");assert.equal(epr.changed_count,2);
  await fail("update_word",{eiken_assignment:{...es.eiken_assignment,items:[{...c,grade:"準1級"}]}},/must match supported CEFR/);
  await fail("update_word",{eiken_assignment:{...es.eiken_assignment,items:[{...d,cefr_source:"cefr_provisional"}]}},/CEFR source or level changed/);
  await fail("update_word",{eiken_assignment:{...es.eiken_assignment,items:[{word_id:"a",spelling:"alpha",no:1,grade:"2級",cefr:"B1",cefr_source:"oxford5000"}]}},/Actual EX tag exists/);
  await fail("update_word",{eiken_assignment:{...es.eiken_assignment,items:[{...c,word_id:"e",spelling:"epsilon",no:5,cefr:"A1",grade:"準2級",cefr_source:"oxford5000"}]}},/must match supported CEFR/);
  await fail("update_word",{eiken_assignment:{...args.eiken_assignment,items:[{...itemA,grade:"1級"}]}},/Invalid or duplicate/);
  assert.equal(ok(await rpc("update_word",makeApply(es,epr),write)).updated,2);
  assert.deepEqual(await getUnchanged(),beforeEstimate);
  assert.deepEqual((await rows("SELECT word_id,tag_value FROM tags WHERE tag_key='eiken_estimate' ORDER BY word_id")).map(x=>[x.word_id,x.tag_value]),[["c","1級"],["d","準1級"]]);
  assert.equal((await rows("SELECT * FROM mcp_audit_log WHERE action='assign_crossover_eiken_estimate_tags'")).length,1);
  const ixBundle=await build({stdin:{contents:"export {getViewerIndex} from './src/index.js';",resolveDir:new URL("../",import.meta.url).pathname},bundle:true,write:false,format:"esm",platform:"browser"});
  const {getViewerIndex}=await import("data:text/javascript;base64,"+Buffer.from(ixBundle.outputFiles[0].contents).toString("base64"));
  const current=await (await getViewerIndex(db,"crossover-v3",new Request(origin+"/"))).json();
  assert.deepEqual(current.words.map(w=>[w.id,w.tags.eiken??null,w.tags.eiken_estimate??null]),[["a","準2級",null],["b","準1級",null],["c",null,"1級"],["d",null,"準1級"],["e",null,null]]);
  const legacy=await (await getViewerIndex(db,"legacy",new Request(origin+"/"))).json();
  assert.ok(legacy.words.every(w=>!Object.hasOwn(w.tags,"eiken")&&!Object.hasOwn(w.tags,"eiken_estimate")));
  console.log("Eiken tag-only batch preview/apply, strict scope, conflicts, replay, history and unchanged rows passed");
} finally { await mf.dispose(); }
