import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { Miniflare } from "miniflare";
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
  {
  // Additive candidate preparation: existing shared sense/phrase IDs survive,
  // no membership is changed and no audio job is queued, including enrolment.
  await db.exec(normalizeSql(`
    INSERT INTO words(id,spelling,notes) VALUES('prepare-fixture','prepare fixture','keep old memo');
    INSERT INTO senses(word_id,pos,meaning,is_primary,sort_order) VALUES('prepare-fixture','副','existing meaning',1,0);
    INSERT INTO examples(word_id,sentence,translation,type,sort_order) VALUES('prepare-fixture','existing phrase','old translation','phrase',0);
    INSERT INTO list_items(list_id,word_id,no,branch,section_id,label_id) VALUES('legacy','prepare-fixture',999,0,null,null);
  `));
  const oldS=await db.prepare("SELECT * FROM senses WHERE word_id='prepare-fixture'").first();
  const oldP=await db.prepare("SELECT * FROM examples WHERE word_id='prepare-fixture'").first();
  const oldM=(await db.prepare("SELECT * FROM list_items WHERE word_id='prepare-fixture'").all()).results;
  const prep={word_id:"prepare-fixture",preparation:{phase:"preview",reason:"fixture editorial preparation",evidence:"fixture source",senses:[{pos:"接",meaning:"new conjunction sense"}],primary_new_index:0,fill_pronunciation:"/wen/"}};
  await fail("update_word",{...prep,notes:"must not overwrite legacy"},/only word_id and preparation/);
  await fail("update_word",{...prep,word_id:"a"},/Already in current Crossover/);
  await fail("update_word",{...prep,preparation:{...prep.preparation,senses:[{pos:"副",meaning:"existing meaning"}]}},/duplicate sense/i);
  const pp=ok(await rpc("update_word",prep,write));
  assert.equal(pp.affected_notebooks[0].list_id,"legacy");
  assert.equal(pp.existing_senses[0].id,oldS.id);
  assert.equal(pp.hold_audio,true);
  assert.equal((await db.prepare("SELECT pronunciation FROM words WHERE id='prepare-fixture'").first()).pronunciation,null);
  const applyPrep={...prep,preparation:{...prep.preparation,phase:"apply",proposal_hash:pp.proposal_hash,confirm_shared:true}};
  await fail("update_word",{...applyPrep,preparation:{...applyPrep.preparation,confirm_shared:false}},/Explicit shared/);
  await fail("update_word",{...applyPrep,preparation:{...applyPrep.preparation,senses:[{pos:"接",meaning:"tampered"}]}},/Proposal hash conflict/);
  await db.prepare("UPDATE words SET notes=? WHERE id='prepare-fixture'").bind("concurrent edit").run();
  await fail("update_word",applyPrep,/Proposal hash conflict/);
  const pp2=ok(await rpc("update_word",prep,write));
  const savedPrep=ok(await trackedRpc("update_word",{...applyPrep,preparation:{...applyPrep.preparation,proposal_hash:pp2.proposal_hash}}));
  assert.equal(savedPrep.updated,true);
  assert.deepEqual(savedPrep.senses.map(s=>[s.pos,s.meaning,s.is_primary]),[["接","new conjunction sense",1],["副","existing meaning",0]]);
  assert.deepEqual(await db.prepare("SELECT * FROM senses WHERE id=?").bind(oldS.id).first(),{...oldS,is_primary:0});
  assert.deepEqual(await db.prepare("SELECT * FROM examples WHERE id=?").bind(oldP.id).first(),oldP);
  assert.deepEqual((await db.prepare("SELECT * FROM list_items WHERE word_id='prepare-fixture'").all()).results,oldM);
  assert.equal((await db.prepare("SELECT notes FROM words WHERE id='prepare-fixture'").first()).notes,"concurrent edit");
  assert.equal(savedPrep.pronunciation,"/wen/");
  assert.equal(savedPrep.audio_held,true);
  assert.equal(await db.prepare("SELECT 1 FROM word_audio_jobs WHERE word_id='prepare-fixture'").first(),null);
  await db.prepare("INSERT INTO list_items(list_id,word_id,no,branch,section_id,label_id) VALUES('crossover-v3','prepare-fixture',999,0,3,null)").run();
  assert.equal(await db.prepare("SELECT 1 FROM word_audio_jobs WHERE word_id='prepare-fixture'").first(),null);
  await fail("update_word",applyPrep,/Already in current Crossover/);
  assert.equal((await db.prepare("SELECT COUNT(*) AS n FROM crossover_audit_guard").first()).n,0);
  // A legacy audio URL may exist without a current generated-audio row.
  // Preserve that URL; hold before enrolment so the absence of word_audio
  // cannot start a new paid generation.
  await db.prepare("INSERT INTO words(id,spelling,pronunciation,audio_url) VALUES('legacy-audio','legacy audio','/a/','/legacy-audio')").run();
  await db.prepare("INSERT INTO senses(word_id,pos,meaning,is_primary) VALUES('legacy-audio','名','old',1)").run();
  const legacyPrep={word_id:"legacy-audio",preparation:{phase:"preview",reason:"fixture preparation",evidence:"fixture source"}};
  const lp=ok(await rpc("update_word",legacyPrep,write));
  assert.equal(lp.hold_audio,true);
  const la=ok(await rpc("update_word",{...legacyPrep,preparation:{...legacyPrep.preparation,phase:"apply",proposal_hash:lp.proposal_hash,confirm_shared:true}},write));
  assert.equal(la.audio_held,true);
  assert.equal((await db.prepare("SELECT audio_url FROM words WHERE id='legacy-audio'").first()).audio_url,"/legacy-audio");
  await db.prepare("INSERT INTO list_items(list_id,word_id,no,branch,section_id,label_id) VALUES('crossover-v3','legacy-audio',1000,0,3,null)").run();
  assert.equal(await db.prepare("SELECT 1 FROM word_audio_jobs WHERE word_id='legacy-audio'").first(),null);
  // A blank IPA beside a legacy URL needs an explicit preceding hold; no
  // overwrite of the URL, existing sense, or paid job is allowed.
  await db.exec(normalizeSql(`INSERT INTO words(id,spelling,audio_url) VALUES('legacy-blank','legacy blank','/legacy-blank-audio');
    INSERT INTO senses(word_id,pos,meaning,is_primary) VALUES('legacy-blank','接','old',1);
    INSERT INTO list_items(list_id,word_id,no,branch,section_id,label_id) VALUES('legacy','legacy-blank',1001,0,null,null);`));
  const lb={word_id:"legacy-blank",preparation:{phase:"preview",reason:"verified legacy audio",evidence:"fixture dictionary IPA"}};
  const fillLb={...lb,preparation:{...lb.preparation,fill_pronunciation:"/ænd/"}};
  await fail("update_word",fillLb,/separate pronunciation review and hold/);
  const lbp=ok(await rpc("update_word",lb,write));
  ok(await rpc("update_word",{...lb,preparation:{...lb.preparation,phase:"apply",proposal_hash:lbp.proposal_hash,confirm_shared:true}},write));
  const fillP=ok(await rpc("update_word",fillLb,write));
  assert.equal(fillP.audio_before.url,"/legacy-blank-audio");
  assert.equal(fillP.audio_before.held,1);
  assert.equal(fillP.audio_before.current,0);
  const filled=ok(await rpc("update_word",{...fillLb,preparation:{...fillLb.preparation,phase:"apply",proposal_hash:fillP.proposal_hash,confirm_shared:true}},write));
  assert.equal(filled.pronunciation,"/ænd/");
  assert.equal(filled.audio_held,true);
  assert.deepEqual(await db.prepare("SELECT pronunciation,audio_url FROM words WHERE id='legacy-blank'").first(),{pronunciation:"/ænd/",audio_url:"/legacy-blank-audio"});
  await db.prepare("INSERT INTO list_items(list_id,word_id,no,branch,section_id,label_id) VALUES('crossover-v3','legacy-blank',1001,0,3,null)").run();
  assert.equal(await db.prepare("SELECT 1 FROM word_audio_jobs WHERE word_id='legacy-blank'").first(),null);
  console.log("Crossover candidate preparation: exact additive rows/IDs, shared preview and CAS, audio cost protection and enrolment, legacy fields preserved");
  }
} finally { await mf.dispose(); }
