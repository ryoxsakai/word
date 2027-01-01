import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { readFileSync, readdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";
import { Miniflare } from "miniflare";
import { handleMcpRoute } from "../src/mcp.js";
import { automaticAudioStatus, reconcileAutomaticAudioJobs, processAutomaticAudio, generateAudioAfterSpellingChange } from "../src/audio-auto-generation.js";
const bundleDir=mkdtempSync(join(tmpdir(),"crossover-audit-publisher-"));
const bundlePath=join(bundleDir,"publisher.mjs");
await build({entryPoints:[new URL("../src/viewer-snapshots.js",import.meta.url).pathname],
  bundle:true,platform:"node",format:"esm",outfile:bundlePath});
const {ViewerSnapshotPublisher,trackViewerEdits}=await import(pathToFileURL(bundlePath));
const chapterKey=(list,kind,chapter)=>JSON.stringify([list,kind+"-chapter",String(chapter)]);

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
    INSERT INTO chapters(id,list_id,subtitle,sort_order) VALUES(1,'crossover-v3','C1',1),(2,'crossover-v3','C2',2),(3,'crossover-v3','C3',3);
    INSERT INTO sections(id,list_id,name,chapter_id) VALUES(1,'crossover-v3','S1',1),(2,'crossover-v3','S2',2),(3,'crossover-v3','S3',3);
    INSERT INTO section_labels(id,list_id,section_id,name) VALUES(1,'crossover-v3',1,'A'),(2,'crossover-v3',2,'B');
    INSERT INTO words(id,spelling,pronunciation,notes) VALUES
      ('a','alpha','æ','[A] literal'),('b','beta','b','[bold]old[/bold]'),('c','gamma',null,'[bold]bad'),
      ('d','delta','d','legacy'),('e','epsilon','e',null),('f','phi','f',null),('g','gamma2','g',null),
      ('h','eta','h',null),('z','zeta','z',null),
      ('q','typed-reference','q','[ref headword="word:alpha" /]'),
      ('r','phrase-reference','r','alpha phraseを参照'),
      ('t','derivative-reference','t','[ref]alpha-derivative[/ref]');
    UPDATE words SET synonyms='alpha phrase' WHERE id='r';
    INSERT INTO list_items(list_id,word_id,no,branch,section_id,label_id) VALUES
      ('crossover-v3','a',1,0,1,1),('crossover-v3','b',2,0,2,2),('crossover-v3','c',3,0,1,1),
      ('crossover-v3','e',4,0,1,1),('crossover-v3','f',4,1,1,1),('crossover-v3','g',5,0,1,1),
      ('crossover-v3','q',6,0,3,null),('crossover-v3','r',7,0,3,null),('crossover-v3','t',8,0,3,null),
      ('legacy','c',3,0,null,null),('legacy','d',4,0,null,null),('legacy','h',5,0,null,null);
    INSERT INTO senses(word_id,pos,meaning,is_primary) VALUES ('a','名','意味',1),('a','形','形容',0),('c','名','意味／異義',1);
    INSERT INTO derivatives(word_id,word,pos,meaning) VALUES('a','alpha-derivative','形','意味');
    INSERT INTO examples(word_id,sentence,translation,type) VALUES('a','alpha phrase','訳','phrase');
    INSERT INTO tags(word_id,tag_key,tag_value) VALUES('a','oxford5000','B1'),('c','oxford5000','B1'),('c','cefr_provisional','B1');
    INSERT INTO idiom_sections(list_id,section_key,subtitle,chapter_key,chapter_subtitle,chapter_order,sort_order) VALUES
      ('crossover-v3','s','s','c','c',1,1),('legacy','s','s','c','c',1,1);
    INSERT INTO idioms(id,list_id,phrase,section_key,notes) VALUES
      ('i1','crossover-v3','alpha idiom','s','[bold]memo[/bold]'),
      ('i2','crossover-v3','second idiom','s','[bold]broken'),('j1','legacy','legacy idiom','s','');
    UPDATE idioms SET hidden=1 WHERE id='i2';
    INSERT INTO idiom_senses(id,idiom_id,meaning) VALUES('is1','i1','熟語'),('is2','i2','隠し');
    INSERT INTO idiom_word_refs(sense_id,word_id) VALUES('is1','g');
  `));
  // Migration adds only revision metadata; pre-existing notes remain at rev0.
  await db.exec(normalizeSql(readFileSync(new URL("0062_crossover_note_revisions.sql",dir),"utf8")));
  await db.exec(normalizeSql(readFileSync(new URL("0063_crossover_content_revisions.sql",dir),"utf8")));
  await db.exec(normalizeSql(readFileSync(new URL("0064_crossover_reference_membership.sql",dir),"utf8")));
  await db.exec(normalizeSql(readFileSync(new URL("0057_viewer_snapshot_journal.sql",dir),"utf8")));
  const bucket=await mf.getR2Bucket("VIEWER_SNAPSHOTS");
  const stored=new Map(),calls=[];let alarm=null;
  const storage={
    get:async key=>stored.get(key),put:async(key,value)=>stored.set(key,structuredClone(value)),
    delete:async key=>stored.delete(key),getAlarm:async()=>alarm,setAlarm:async value=>{alarm=value;},
  };
  const publisher=new ViewerSnapshotPublisher({storage,blockConcurrencyWhile:fn=>fn()},{...env,VIEWER_SNAPSHOTS:bucket});
  const publisherEnv={...env,VIEWER_SNAPSHOTS:bucket,VIEWER_PUBLISHER:{
    idFromName:name=>name,get:()=>({fetch:async(url,opts)=>{
      calls.push(new URL(url).pathname);return publisher.fetch(new Request(url,opts));
    }})
  }};
  async function publish() {
    for(let i=0;i<60;i++){
      alarm=null; await publisher.alarm();
      const st=stored.get("status");
      if(st?.state==="ready")return (await bucket.get("current.json")).json();
      assert.notEqual(st?.state,"failed",JSON.stringify(st));
    }
    throw new Error("Fixture publication did not finish");
  }
  async function dirty() {
    return (await db.prepare("SELECT list_id,kind,section_key FROM viewer_snapshot_dirty ORDER BY list_id,kind,section_key").all()).results;
  }
  const initialManifest=await publish();
  const countLogs=async()=>Number((await db.prepare("SELECT COUNT(*) AS n FROM mcp_audit_log").first()).n);
  async function rpc(name,args={},access=read,path="/mcp",overrideEnv=env) {
    const response=await handleMcpRoute(new Request(origin+path,{
      method:"POST",headers:{"Content-Type":"application/json",...(access?{Authorization:"Bearer "+access}:{})},
      body:JSON.stringify({jsonrpc:"2.0",id:1,method:"tools/call",params:{name,arguments:args}})
    }),overrideEnv);
    return {status:response.status,body:await response.json()};
  }
  async function trackedRpc(name,args) {
    const tracked=trackViewerEdits(publisherEnv);
    try{return await rpc(name,args,write,"/mcp",tracked.env);}
    finally{await tracked.finish();}
  }
  function ok(r){assert.equal(r.status,200);assert.equal(r.body.result?.isError,false,JSON.stringify(r));return r.body.result.structuredContent;}
  async function fail(name,args,pattern,access=write){
    const r=await rpc(name,args,access);assert.equal(r.body.result?.isError,true,JSON.stringify(r));assert.match(r.body.result.content[0].text,pattern);
  }
  // Auth checks both endpoints; alias does not bypass scope.
  for(const path of ["/mcp","/mcp-write"]) {
    assert.equal((await rpc("vocab.audit_crossover_words",{},null,path)).status,401);
    assert.equal((await rpc("apply_crossover_note_change",{},read,path)).status,403);
    assert.equal((await rpc("apply_crossover_slot_change",{},read,path)).status,403);
  }
  const first=ok(await rpc("audit_crossover_words",{limit:2}));
  assert.deepEqual(first.records.map(x=>x.id),["a","b"]);assert.equal(first.next_after_id,"b");
  assert.equal(first.membership_revision,0);
  assert.equal(first.records[0].content_revision,0);
  assert.deepEqual(ok(await rpc("audit_crossover_words",{section_id:2})).records.map(x=>x.id),["b"]);
  await fail("audit_crossover_words",{section_id:999},/Section is not/);
  assert.equal(first.records[0].senses.length,2);assert.equal(first.records[0].derivatives.length,1);
  assert.equal(first.records[0].phrases.length,1);assert.equal(first.records[0].issues.length,0,JSON.stringify(first.records[0].issues));
  const second=ok(await rpc("audit_crossover_words",{after_id:"b",limit:20}));
  assert.deepEqual(second.records.map(x=>x.id),["c","e","f","g","q","r","t"]);assert.equal(second.next_after_id,null);
  assert.equal(second.records[0].note_write_eligible,false);
  const codes=second.records[0].issues.map(x=>x.code);
  for(const code of ["missing_headword_ipa","duplicate_cefr_sources","check_sense_gloss_separator"]) assert.ok(codes.includes(code));
  assert.equal(second.records[0].markup.valid,false);
  assert.equal(ok(await rpc("audit_crossover_idioms",{})).records.length,1);
  const idioms=ok(await rpc("audit_crossover_idioms",{include_hidden:true,limit:1}));
  assert.equal(idioms.next_after_id,"i1");assert.equal(idioms.records[0].meanings[0].refs[0].word_id,"g");
  assert.equal(ok(await rpc("audit_crossover_idioms",{include_hidden:true,after_id:"i1"})).records[0].markup.valid,false);

  const note={word_id:"a",expected_revision:0,notes:"[bold]new memo[/bold]",reason:"format"};
  await fail("preview_crossover_note_change",{...note,word_id:"c"},/Shared/);
  await fail("preview_crossover_note_change",{...note,word_id:"d"},/not in current/);
  await fail("preview_crossover_note_change",{...note,notes:"[bold]bad"},/Invalid memo markup/);
  const preview=ok(await rpc("preview_crossover_note_change",note,write));assert.equal(await countLogs(),0);
  assert.equal(preview.before,"[A] literal");assert.equal(preview.after,note.notes);
  const patch={...note,proposal_hash:preview.proposal_hash};
  await fail("apply_crossover_note_change",{...patch,notes:"different"},/hash conflict/);
  await fail("apply_crossover_note_change",patch,/hash conflict/,token("vocab:read vocab:write","other-client"));
  const result=ok(await trackedRpc("apply_crossover_note_change",patch));
  assert.deepEqual(calls.slice(-2),["/begin","/end"]);
  assert.ok((await dirty()).some(r=>r.list_id==="crossover-v3"&&r.kind==="word-section"&&r.section_key==="1"));
  const noteManifest=await publish();
  assert.notEqual(noteManifest.chapters[chapterKey("crossover-v3","viewer","1")].hash,initialManifest.chapters[chapterKey("crossover-v3","viewer","1")].hash);
  assert.match(await (await bucket.get(noteManifest.chapters[chapterKey("crossover-v3","viewer","1")].key)).text(),/new memo/);
  assert.equal(result.revision,1);assert.equal(result.notes,note.notes);
  assert.equal(await countLogs(),1);
  await fail("apply_crossover_note_change",patch,/Revision conflict/);
  const history=ok(await rpc("list_crossover_note_history",{word_id:"a"}));
  assert.equal(history.changes.length,1);assert.equal(history.changes[0].before,preview.before);
  assert.equal(history.changes[0].after,note.notes);
  assert.equal(history.changes[0].change_id,result.change_id);
  const restore={word_id:"a",expected_revision:1,restore_change_id:result.change_id,reason:"restore"};
  const rp=ok(await rpc("preview_crossover_note_change",restore,write));
  const restored=ok(await rpc("apply_crossover_note_change",{...restore,proposal_hash:rp.proposal_hash},write));
  assert.equal(restored.revision,2);assert.equal(restored.notes,preview.before);
  // Editor ABA, same-second change and shared-membership race are rejected.
  const stale={...note,expected_revision:2};
  const sp=ok(await rpc("preview_crossover_note_change",stale,write));
  await db.prepare("UPDATE words SET notes='a different memo' WHERE id='a'").run();
  await db.prepare("UPDATE words SET notes='[A] literal' WHERE id='a'").run();
  await fail("apply_crossover_note_change",{...stale,proposal_hash:sp.proposal_hash},/Revision conflict/);
  const conflict={...note,expected_revision:4};
  const cp=ok(await rpc("preview_crossover_note_change",conflict,write));
  await db.prepare("INSERT INTO list_items(list_id,word_id,no) VALUES('legacy','a',10)").run();
  await fail("apply_crossover_note_change",{...conflict,proposal_hash:cp.proposal_hash},/Shared/);
  await db.prepare("DELETE FROM list_items WHERE list_id='legacy' AND word_id='a'").run();
  assert.equal(await countLogs(),2);
  // Simulate a competing write after proposal read but before batch.
  const racedDb=new Proxy(db,{get(target,key){if(key==="batch")return async statements=>{
    await db.prepare("UPDATE words SET notes='concurrent' WHERE id='a'").run();return db.batch(statements);
  };const value=target[key];return typeof value==="function"?value.bind(target):value;}});
  const race=await rpc("apply_crossover_note_change",{...conflict,proposal_hash:cp.proposal_hash},write,"/mcp",{...env,DB:racedDb});
  assert.equal(race.body.result.isError,true);assert.match(race.body.result.content[0].text,/conflict/i);
  assert.equal(await countLogs(),2);
  assert.equal((await db.prepare("SELECT notes FROM words WHERE id='a'").first()).notes,"concurrent");
  assert.equal((await db.prepare("SELECT COUNT(*) AS n FROM senses WHERE word_id='a'").first()).n,2);

  const preSwapManifest=await publish();
  const c3key=chapterKey("crossover-v3","viewer","3");
  const oldC3=preSwapManifest.chapters[c3key];
  const oldHtml=await(await bucket.get(oldC3.key)).text();
  const oldIndex=await(await bucket.get(preSwapManifest.files[JSON.stringify(["crossover-v3","viewer-index",""])].key)).json();
  const oldNo=oldIndex.words.find(w=>w.id==="a").seqNo;
  assert.ok(oldC3.dependencies.includes("alpha"));
  assert.match(oldHtml,/data-word-id="a"[^>]*>[\s\S]*?alpha phrase[\s\S]*?<\/a>/);
  assert.ok(oldC3.dependencies.includes("alpha-derivative"));
  assert.match(oldHtml,new RegExp('data-word-id="a"[^>]*>[\\s\\S]*?no\\.'+oldNo));
  const swap={kind:"swap",word_id:"a",other_word_id:"b",expected_revision:0,reason:"test swap"};
  const sw=ok(await rpc("preview_crossover_slot_change",swap,write));
  assert.equal(sw.after[0].word_id,"b");assert.equal(sw.after[0].no,1);assert.equal(sw.after[1].section_id,2);
  await fail("apply_crossover_slot_change",{...swap,proposal_hash:"a".repeat(64)},/hash conflict/);
  await fail("preview_crossover_slot_change",{...swap,other_word_id:"e"},/Family or branch/);
  const sresult=ok(await trackedRpc("apply_crossover_slot_change",{...swap,proposal_hash:sw.proposal_hash}));
  assert.deepEqual(calls.slice(-2),["/begin","/end"]);
  assert.deepEqual((await dirty()).filter(r=>r.list_id==="crossover-v3").map(r=>[r.kind,r.section_key]),[["viewer-index",""],["word-section","1"],["word-section","2"]]);
  const swappedManifest=await publish(),newC3=swappedManifest.chapters[c3key];
  const newHtml=await(await bucket.get(newC3.key)).text();
  const newIndex=await(await bucket.get(swappedManifest.files[JSON.stringify(["crossover-v3","viewer-index",""])].key)).json();
  const newNo=newIndex.words.find(w=>w.id==="a").seqNo;
  assert.notEqual(oldNo,newNo);
  assert.notEqual(oldC3.hash,newC3.hash,"unrelated chapter must be rebuilt");
  assert.equal((newHtml.match(/data-word-id="a"/g)||[]).length,3,"typed, phrase and derivative links keep stable target ID");
  assert.equal((newHtml.match(new RegExp('data-word-id="a"[^>]*>[\\s\\S]*?no\\.'+newNo,'g'))||[]).length,3,"all three source links show new number");

  assert.equal(sresult.revision,4);
  await fail("apply_crossover_slot_change",{...swap,proposal_hash:sw.proposal_hash},/revision conflict/i);
  const slots=await db.prepare("SELECT word_id,no,section_id,label_id FROM list_items WHERE list_id='crossover-v3' AND word_id IN ('a','b') ORDER BY no").all();
  assert.deepEqual(slots.results,[{word_id:"b",no:1,section_id:1,label_id:1},{word_id:"a",no:2,section_id:2,label_id:2}]);
  const rep={kind:"replace",word_id:"a",other_word_id:"h",expected_revision:4,reason:"test replace"};
  await fail("preview_crossover_slot_change",{...rep,word_id:"g"},/referenced by a Crossover idiom/);
  // Common phrase prefixes produce hundreds of plain mentions and potential
  // markup candidates. Scan every page, but keep actual link protection.
  await db.prepare(`WITH RECURSIVE n(i) AS(SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<520)
    INSERT INTO examples(word_id,sentence,translation,type)
    SELECT 'r','scan-fixture '||i,'##missing|alpha phrase##','phrase' FROM n;`).run();
  await db.prepare(`WITH RECURSIVE n(i) AS(SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<350)
    INSERT INTO examples(word_id,sentence,translation,type)
    SELECT 'r','scan-plain '||i,'alpha phrase is plain text','phrase' FROM n;`).run();
  await db.prepare("INSERT INTO examples(word_id,sentence,translation,type) VALUES('t','scan-last','[ref headword=\"alpha phrase\" /]','phrase')").run();
  const fullScan=ok(await rpc("preview_crossover_slot_change",rep,write));
  assert.equal(fullScan.reference_review.truncated,false);
  assert.ok(fullScan.reference_review.candidate_fields_examined>=524 && fullScan.reference_review.candidate_fields_examined<600,"all potential link rows scanned; plain mentions excluded");
  assert.equal(fullScan.reference_review.references.length,4,"late page real link found along with existing links");
  assert.ok(fullScan.reference_review.references.some(r=>r.owner_id==="t"&&r.field==="phrase.translation"));
  await fail("apply_crossover_slot_change",{...rep,proposal_hash:fullScan.proposal_hash,confirm_remove_word_id:"a"},/reference review required/);
  await db.prepare("DELETE FROM examples WHERE sentence LIKE 'scan-fixture %' OR sentence LIKE 'scan-plain %' OR sentence='scan-last'").run();
  // Full alias matching must not select every occurrence of a common first
  // token, but still find a structural reference split by harmless styling.
  await db.prepare("INSERT INTO examples(word_id,sentence,translation,type) VALUES('a','a legal alpha','訳','phrase')").run();
  await db.prepare(`WITH RECURSIVE n(i) AS(SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<900)
    INSERT INTO examples(word_id,sentence,translation,type)
    SELECT 'r','scan-prefix '||i,'##missing|a common token##','phrase' FROM n;`).run();
  await db.prepare("UPDATE words SET synonyms='a [bold]legal[/bold] alpha' WHERE id='r'").run();
  const aliasScan=ok(await rpc("preview_crossover_slot_change",rep,write));
  assert.equal(aliasScan.reference_review.truncated,false);
  assert.ok(aliasScan.reference_review.candidate_fields_examined<30,"common first-token false positives excluded");
  assert.ok(aliasScan.reference_review.references.some(r=>r.owner_id==="r"&&r.field==="synonyms"),"decorated structural alias still resolved");
  await db.prepare("UPDATE words SET synonyms='alpha phrase' WHERE id='r'").run();
  await db.prepare("DELETE FROM examples WHERE sentence LIKE 'scan-prefix %' OR (word_id='a' AND sentence='a legal alpha')").run();
  let pr=ok(await rpc("preview_crossover_slot_change",rep,write));
  await fail("apply_crossover_slot_change",{...rep,proposal_hash:pr.proposal_hash},/confirmation/);
  assert.equal(pr.reference_review.references.length,3,"all three explicit/structural rendered links found before removal");
  assert.ok(pr.reference_review.references.some(ref=>ref.owner_id==="r"&&ref.field==="synonyms"));
  assert.ok(!pr.reference_review.references.some(ref=>ref.owner_id==="r"&&ref.field==="notes"),"plain memo text is not a rendered reference");
  await fail("apply_crossover_slot_change",{...rep,proposal_hash:pr.proposal_hash,confirm_remove_word_id:"a"},/reference review required/);
  // A new incoming note/reference introduced between preview and commit
  // invalidates the separate reference revision and rolls back all slot edits.
  const competingRefDb=new Proxy(db,{get(target,key){if(key==="batch")return async statements=>{
    await db.prepare("UPDATE words SET notes=notes||' extra' WHERE id='q'").run();return db.batch(statements);
  };const value=target[key];return typeof value==="function"?value.bind(target):value;}});
  const refRace=await rpc("apply_crossover_slot_change",{...rep,proposal_hash:pr.proposal_hash,confirm_remove_word_id:"a",confirm_reference_review:true},write,"/mcp",{...env,DB:competingRefDb});
  assert.equal(refRace.body.result.isError,true);
  assert.match(refRace.body.result.content[0].text,/conflict/i);
  assert.equal((await db.prepare("SELECT no FROM list_items WHERE list_id='crossover-v3' AND word_id='a'").first()).no,2);
  assert.equal(await countLogs(),3);
  await publish();
  pr=ok(await rpc("preview_crossover_slot_change",rep,write));
  const replacement=ok(await trackedRpc("apply_crossover_slot_change",{...rep,proposal_hash:pr.proposal_hash,confirm_remove_word_id:"a",confirm_reference_review:true}));
  assert.deepEqual(calls.slice(-2),["/begin","/end"]);
  assert.ok((await dirty()).some(r=>r.kind==="viewer-index"&&r.list_id==="crossover-v3"));
  assert.ok(!(await dirty()).some(r=>r.list_id==="legacy"));
  assert.equal(replacement.revision,6);assert.equal(replacement.after[0].no,2);
  assert.ok(await db.prepare("SELECT id FROM words WHERE id='a'").first());
  assert.equal((await db.prepare("SELECT no FROM list_items WHERE list_id='legacy' AND word_id='h'").first()).no,5);
  assert.equal((await db.prepare("SELECT no FROM list_items WHERE list_id='crossover-v3' AND word_id='h'").first()).no,2);
  const sh=ok(await rpc("list_crossover_slot_history",{}));
  assert.equal(sh.changes.length,2);
  assert.equal(sh.changes[0].kind,"replace");

  // Conflict during atomic batch (membership version) and rollback of a
  // failed history insert leave links as before and do not create a partial log.
  const again={kind:"swap",word_id:"b",other_word_id:"h",expected_revision:6,reason:"race"};
  const ag=ok(await rpc("preview_crossover_slot_change",again,write));
  const racingSlots=new Proxy(db,{get(target,key){if(key==="batch")return async statements=>{
    await db.prepare("INSERT INTO list_items(list_id,word_id,no) VALUES('crossover-v3','z',10)").run();return db.batch(statements);
  };const val=target[key];return typeof val==="function"?val.bind(target):val;}});
  const bad=await rpc("apply_crossover_slot_change",{...again,proposal_hash:ag.proposal_hash},write,"/mcp",{...env,DB:racingSlots});
  assert.equal(bad.body.result.isError,true);
  assert.equal((await db.prepare("SELECT no FROM list_items WHERE list_id='crossover-v3' AND word_id='h'").first()).no,2);
  assert.equal(await countLogs(),4);
  const latest={...again,expected_revision:7};
  const lp=ok(await rpc("preview_crossover_slot_change",latest,write));
  await db.exec("CREATE TRIGGER fail_log BEFORE INSERT ON mcp_audit_log BEGIN SELECT RAISE(ABORT,'test rollback'); END;");
  const rollback=await rpc("apply_crossover_slot_change",{...latest,proposal_hash:lp.proposal_hash},write);
  assert.equal(rollback.body.result.isError,true);
  assert.equal((await db.prepare("SELECT no FROM list_items WHERE list_id='crossover-v3' AND word_id='h'").first()).no,2);
  assert.equal((await db.prepare("SELECT revision FROM crossover_membership_revision").first()).revision,7);
  assert.equal(await countLogs(),4);
  assert.equal((await db.prepare("SELECT COUNT(*) AS n FROM crossover_audit_guard").first()).n,0);
  // Dedicated protected content path. Existing child row IDs and order are kept.
  await db.exec("DROP TRIGGER fail_log");
  await db.exec(normalizeSql(`
    INSERT INTO words(id,spelling,pronunciation,notes,audio_url) VALUES
      ('safe-test','safe-test','old','old note','/old-audio'),('outside-test','outside-test','x','outside',NULL);
    INSERT INTO list_items(list_id,word_id,no,section_id) VALUES ('crossover-v3','safe-test',30,1),('legacy','outside-test',30,NULL);
    INSERT INTO senses(word_id,pos,meaning,is_primary,sort_order) VALUES ('safe-test','名','old sense',1,0),('safe-test','動','stay sense',0,1),('outside-test','名','foreign',1,0);
    INSERT INTO derivatives(word_id,word,pos,meaning) VALUES ('safe-test','safe derivative','形','old derivative');
    INSERT INTO examples(word_id,sentence,translation,type) VALUES ('safe-test','safe phrase','old phrase','phrase');
    INSERT INTO word_audio(word_id,variant_key,ipa,source_spelling,provider,voice_id,model_id,object_key,generated_at)
      VALUES ('safe-test','primary','old','safe-test','elevenlabs','old','old','test-safe.mp3',datetime('now'));
  `));
  const entry=()=>rpc("audit_crossover_words",{section_id:1,after_id:"safe-test".slice(0,4),limit:10}).then(ok).then(x=>x.records.find(w=>w.id==="safe-test"));
  let word=await entry();
  assert.ok(word.content_revision>0);assert.equal(word.content_write_eligible,true);
  const sense=word.senses[0].id,derivative=word.derivatives[0].id,phrase=word.phrases[0].id;
  const foreign=(await db.prepare("SELECT id FROM senses WHERE word_id='outside-test'").first()).id;
  const edit={word_id:"safe-test",expected_revision:word.content_revision,reason:"synthetic editorial corrections",patches:[
    {scope:"word",field:"notes",value:"[bold]new note[/bold]"},
    {scope:"sense",row_id:sense,field:"meaning",value:"new sense"},
    {scope:"derivative",row_id:derivative,field:"meaning",value:"new derivative"},
    {scope:"phrase",row_id:phrase,field:"translation",value:"new phrase"},
    {scope:"word",field:"polysemous_caution",value:true}
  ]};
  for(const path of ["/mcp","/mcp-write"]){
    assert.equal((await rpc("vocab.preview_crossover_content_change",edit,null,path)).status,401);
    assert.equal((await rpc("apply_crossover_content_change",edit,read,path)).status,403);
  }
  await fail("preview_crossover_content_change",{...edit,word_id:"c"},/Shared/);
  await fail("preview_crossover_content_change",{...edit,word_id:"outside-test"},/not in current/);
  await fail("preview_crossover_content_change",{...edit,patches:[{scope:"sense",row_id:foreign,field:"meaning",value:"bad"}]},/Stable row ID/);
  await fail("preview_crossover_content_change",{...edit,patches:[{scope:"word",field:"spelling",value:"bad"}]},/Invalid/);
  await fail("preview_crossover_content_change",{...edit,patches:[{scope:"word",field:"notes",value:"[bold]bad"}]},/Invalid markup/);
  await fail("preview_crossover_content_change",{...edit,patches:[{scope:"word",field:"conjugation_caution",value:true}]},/must agree/);
  await fail("preview_crossover_content_change",{...edit,patches:[edit.patches[0],edit.patches[0]]},/Duplicate/);
  const previewContent=ok(await rpc("preview_crossover_content_change",edit,write));
  assert.deepEqual(previewContent.affected_notebooks.map(m=>m.list_id),["crossover-v3"]);
  assert.equal(previewContent.diffs.length,5);
  const applyContent={...edit,proposal_hash:previewContent.proposal_hash,confirm:true};
  await fail("apply_crossover_content_change",{...applyContent,confirm:false},/confirmation/);
  await fail("apply_crossover_content_change",{...applyContent,reason:"changed"},/hash conflict/);
  await fail("apply_crossover_content_change",applyContent,/hash conflict/,token("vocab:read vocab:write","another-client"));
  // Membership ABA even when it is no longer shared: revision must not revive.
  await db.exec("INSERT INTO list_items(list_id,word_id,no) VALUES('legacy','safe-test',31); DELETE FROM list_items WHERE list_id='legacy' AND word_id='safe-test'");
  await fail("apply_crossover_content_change",applyContent,/Revision conflict/);
  word=await entry();edit.expected_revision=word.content_revision;
  let prep=ok(await rpc("preview_crossover_content_change",edit,write));
  let request={...edit,proposal_hash:prep.proposal_hash,confirm:true};
  const raceContent=new Proxy(db,{get(target,key){if(key==="batch")return async statements=>{
    await db.prepare("UPDATE senses SET meaning='editor concurrent' WHERE id=?").bind(sense).run();
    return db.batch(statements);
  };const v=target[key];return typeof v==="function"?v.bind(target):v;}});
  const conflictResult=await rpc("apply_crossover_content_change",request,write,"/mcp",{...env,DB:raceContent});
  assert.equal(conflictResult.body.result.isError,true);
  assert.match(conflictResult.body.result.content[0].text,/conflict/i);
  assert.equal((await db.prepare("SELECT notes FROM words WHERE id='safe-test'").first()).notes,"old note");
  word=await entry();edit.expected_revision=word.content_revision;
  prep=ok(await rpc("preview_crossover_content_change",edit,write));
  request={...edit,proposal_hash:prep.proposal_hash,confirm:true};
  const beforePublish=await publish();
  const updated=ok(await trackedRpc("apply_crossover_content_change",request));
  const afterPublish=await publish();
  assert.notEqual(afterPublish.chapters[chapterKey("crossover-v3","viewer","1")].hash,beforePublish.chapters[chapterKey("crossover-v3","viewer","1")].hash);
  const published=await (await bucket.get(afterPublish.chapters[chapterKey("crossover-v3","viewer","1")].key)).text();
  for(const value of ["new note","new sense","new derivative","new phrase"])assert.ok(published.includes(value),value);
  word=await entry();
  assert.equal(word.content_revision,updated.revision);
  assert.equal(word.senses[0].id,sense);assert.equal(word.senses[1].meaning,"stay sense");
  assert.equal(word.derivatives[0].id,derivative);assert.equal(word.phrases[0].id,phrase);
  assert.equal(word.senses[0].meaning,"new sense");
  assert.equal(word.polysemous_caution,1);
  const ch=ok(await rpc("list_crossover_content_history",{word_id:"safe-test"}));
  assert.equal(ch.changes[0].change_id,updated.change_id);assert.equal(ch.changes[0].after_revision,updated.revision);
  await fail("apply_crossover_content_change",request,/Revision conflict/);
  // IPA edit is cost-free: primary audio stale/hidden, job suppressed, hold persists.
  const incomingAlias={word_id:"safe-test",expected_revision:word.content_revision,reason:"fixture linked phrase",patches:[{scope:"phrase",row_id:phrase,field:"sentence",value:"corrected phrase"}]};
  await db.exec("UPDATE words SET notes='[ref]safe phrase[/ref]' WHERE id='q'");
  const aliasPreview=ok(await rpc("preview_crossover_content_change",incomingAlias,write));
  assert.equal(aliasPreview.alias_review.eligible,false);
  await fail("apply_crossover_content_change",{...incomingAlias,proposal_hash:aliasPreview.proposal_hash,confirm:true},/incoming references/);
  await db.exec("UPDATE words SET notes='no incoming alias' WHERE id='q'");
  const clearAlias=ok(await rpc("preview_crossover_content_change",incomingAlias,write));
  assert.equal(clearAlias.alias_review.eligible,true);
  const aliasSaved=ok(await trackedRpc("apply_crossover_content_change",{...incomingAlias,proposal_hash:clearAlias.proposal_hash,confirm:true}));
  word=await entry();assert.equal(word.content_revision,aliasSaved.revision);
  assert.equal(word.phrases[0].id,phrase);assert.equal(word.phrases[0].sentence,"corrected phrase");
  const ipa={word_id:"safe-test",expected_revision:word.content_revision,reason:"verified IPA fixture",patches:[{scope:"word",field:"pronunciation",value:"new-ipa"}]};
  await db.exec("UPDATE word_audio_jobs SET status='processing' WHERE word_id='safe-test'");
  await fail("preview_crossover_content_change",ipa,/processing/);
  await db.exec("UPDATE word_audio_jobs SET status='pending' WHERE word_id='safe-test'");
  const ip=ok(await rpc("preview_crossover_content_change",ipa,write));assert.equal(ip.audio.automatic_generation,"held");
  assert.equal(ip.audio.current_audio_hidden,true);assert.equal(ip.audio.previous_job,"pending");
  const ipaReq={...ipa,proposal_hash:ip.proposal_hash,confirm:true};
  await db.exec("CREATE TRIGGER fail_content_log BEFORE INSERT ON mcp_audit_log BEGIN SELECT RAISE(ABORT,'test rollback'); END;");
  const ipFail=await rpc("apply_crossover_content_change",ipaReq,write);
  assert.equal(ipFail.body.result.isError,true);
  assert.equal((await db.prepare("SELECT pronunciation FROM words WHERE id='safe-test'").first()).pronunciation,"old");
  assert.equal(await db.prepare("SELECT 1 FROM crossover_audio_holds WHERE word_id='safe-test'").first(),null);
  assert.equal((await db.prepare("SELECT status FROM word_audio_jobs WHERE word_id='safe-test'").first()).status,"pending");
  await db.exec("DROP TRIGGER fail_content_log");
  const ipSaved=ok(await trackedRpc("apply_crossover_content_change",ipaReq));
  assert.equal(ipSaved.audio.external_api_called,false);
  assert.equal((await db.prepare("SELECT pronunciation FROM words WHERE id='safe-test'").first()).pronunciation,"new-ipa");
  assert.equal((await db.prepare("SELECT audio_url FROM words WHERE id='safe-test'").first()).audio_url,null);
  assert.equal((await db.prepare("SELECT is_stale FROM word_audio WHERE word_id='safe-test'").first()).is_stale,1);
  assert.equal(await db.prepare("SELECT 1 FROM word_audio_jobs WHERE word_id='safe-test'").first(),null);
  assert.equal((await automaticAudioStatus(env)).held,1);
  word=await entry();assert.equal(word.audio_auto_held,1);assert.equal(word.audio_hold_reason,ipa.reason);
  assert.equal(ok(await rpc("list_crossover_content_history",{word_id:"safe-test"})).changes[0].audio.automatic_generation,"held");
  // Ordinary edits on a different word still enqueue normally.
  await db.exec("UPDATE words SET pronunciation='unheld-ipa' WHERE id='b'");
  assert.equal(await db.prepare("SELECT 1 FROM crossover_audio_holds WHERE word_id='b'").first(),null);
  assert.equal((await db.prepare("SELECT status FROM word_audio_jobs WHERE word_id='b'").first()).status,"pending");
  await reconcileAutomaticAudioJobs(env);
  assert.equal(await db.prepare("SELECT 1 FROM word_audio_jobs WHERE word_id='safe-test'").first(),null);
  // Simulate a previously queued job (or stale external consumer input); it is not selected or claimed.
  await db.exec("INSERT INTO word_audio_jobs(word_id,variant_key) VALUES('safe-test','primary')");
  const generated=[];
  await processAutomaticAudio(env,{generate:async(_env,id)=>{generated.push(id)},limit:20});
  assert.ok(!generated.includes("safe-test"));
  assert.ok(generated.includes("b"),"unheld word remains eligible");
  assert.equal(await generateAudioAfterSpellingChange(env,"safe-test","old","safe-test",{generate:async()=>{throw Error("paid call")}}),false);
  await reconcileAutomaticAudioJobs(env);
  assert.equal(await db.prepare("SELECT 1 FROM word_audio_jobs WHERE word_id='safe-test'").first(),null);
  assert.equal((await db.prepare("SELECT COUNT(*) AS n FROM crossover_audit_guard").first()).n,0);
  // Explicit shared objective corrections use the same protected tool, and
  // never broaden the legacy note/slot paths. All fixture data are synthetic.
  await db.exec(normalizeSql(`
    INSERT INTO lists(id,name) VALUES('sample-fixture','試作版'),('oxford-fixture','Other word list'),('race-fixture','Race list');
    INSERT INTO words(id,spelling,pronunciation,notes,audio_url) VALUES
      ('shared-test','shared-test','old-ipa','keep memo','/old-shared-audio');
    INSERT INTO list_items(list_id,word_id,no,branch,section_id,label_id) VALUES
      ('crossover-v3','shared-test',40,0,1,1),('legacy','shared-test',41,0,null,null),
      ('sample-fixture','shared-test',42,0,null,null),('oxford-fixture','shared-test',43,0,null,null);
    INSERT INTO senses(word_id,pos,meaning,pronunciation,is_primary,sort_order) VALUES
      ('shared-test','名','old meaning','old sense ipa',1,0),('shared-test','動','keep sense',NULL,0,1);
    INSERT INTO derivatives(word_id,word,pos,meaning) VALUES ('shared-test','shared derivative','形','old derivative meaning');
    INSERT INTO examples(word_id,sentence,translation,type) VALUES ('shared-test','shared phrase','old phrase translation','phrase');
    INSERT INTO word_audio(word_id,variant_key,ipa,source_spelling,provider,voice_id,model_id,object_key,generated_at)
      VALUES ('shared-test','primary','old-ipa','shared-test','elevenlabs','old','old','test-shared.mp3',datetime('now'));
  `));
  const sharedEntry=()=>rpc("audit_crossover_words",{section_id:1,after_id:"shared",limit:10}).then(ok).then(x=>x.records.find(w=>w.id==="shared-test"));
  const memberships=()=>db.prepare(`SELECT li.list_id,l.name,li.no,li.branch,li.section_id,li.label_id
    FROM list_items li JOIN lists l ON l.id=li.list_id WHERE li.word_id='shared-test' ORDER BY li.list_id`).all().then(x=>x.results);
  const snapshot=await memberships();
  let sharedWord=await sharedEntry();
  assert.equal(sharedWord.content_write_eligible,false);
  assert.equal(sharedWord.content_shared_objective_preview_eligible,true);
  assert.equal(sharedWord.note_write_eligible,false);
  const s1=sharedWord.senses[0].id,s2=sharedWord.senses[1].id,d1=sharedWord.derivatives[0].id,p1=sharedWord.phrases[0].id;
  const sharedEdit={word_id:"shared-test",mode:"shared_objective",expected_revision:sharedWord.content_revision,
    reason:"synthetic objectively wrong pronunciation and translations",
    evidence:{kind:"dictionary",source:"synthetic reference page 1",finding:"confirmed old IPA and translations are incorrect"},
    patches:[
      {scope:"word",field:"pronunciation",value:"new-ipa"},
      {scope:"sense",row_id:s1,field:"pronunciation",value:"new sense ipa"},
      {scope:"sense",row_id:s1,field:"meaning",value:"new meaning"},
      {scope:"derivative",row_id:d1,field:"meaning",value:"new derivative meaning"},
      {scope:"phrase",row_id:p1,field:"translation",value:"new phrase translation"}
    ]};
  const {mode:omittedMode,evidence:omittedEvidence,...defaultShared}=sharedEdit;
  await fail("preview_crossover_content_change",defaultShared,/Shared word master entry/);
  await fail("preview_crossover_content_change",{...defaultShared,mode:"current_only"},/Shared word master entry/);
  await fail("preview_crossover_content_change",{...defaultShared,mode:"shared_objective"},/requires evidence/);
  await fail("preview_crossover_content_change",{...sharedEdit,evidence:{...sharedEdit.evidence,kind:"style"}},/Invalid/);
  await fail("preview_crossover_content_change",{...sharedEdit,evidence:{...sharedEdit.evidence,source:"  "}},/Invalid/);
  for(const patch of [
    {scope:"word",field:"notes",value:"shortened memo"},
    {scope:"word",field:"polysemous_caution",value:true},
    {scope:"word",field:"related_words",value:"other words"},
    {scope:"sense",row_id:s1,field:"pos",value:"動"},
    {scope:"derivative",row_id:d1,field:"word",value:"new alias"},
    {scope:"phrase",row_id:p1,field:"sentence",value:"new phrase"},
  ])await fail("preview_crossover_content_change",{...sharedEdit,patches:[patch]},/permits only existing/);
  await fail("preview_crossover_content_change",{...sharedEdit,patches:[{scope:"sense",row_id:s2,field:"pronunciation",value:"new content"}]},/cannot add missing/);
  await fail("preview_crossover_content_change",{...sharedEdit,patches:[{scope:"sense",row_id:s1,field:"pronunciation",value:null}]},/clear a value/);
  await fail("preview_crossover_content_change",{...sharedEdit,patches:[{scope:"sense",row_id:foreign,field:"meaning",value:"not this word"}]},/Stable row ID/);
  await fail("preview_crossover_content_change",{...sharedEdit,word_id:"safe-test",expected_revision:word.content_revision},/actually shared/);
  // Neither auth alias nor the new opt-in changes access scopes.
  for(const path of ["/mcp","/mcp-write"]){
    assert.equal((await rpc("vocab.preview_crossover_content_change",sharedEdit,null,path)).status,401);
    assert.equal((await rpc("vocab.apply_crossover_content_change",sharedEdit,read,path)).status,403);
  }
  // Both production entry points expose the additive optional inputs and
  // preserve the old required fields for previously authorized clients.
  for(const path of ["/mcp","/mcp-write"]){
    const response=await handleMcpRoute(new Request(origin+path,{
      method:"POST",headers:{"Content-Type":"application/json"},
      body:JSON.stringify({jsonrpc:"2.0",id:1,method:"tools/list"})
    }),env);
    assert.equal(response.status,200);
    const schemaTools=(await response.json()).result.tools;
    for(const prefix of ["","vocab."]){
      const previewSchema=schemaTools.find(t=>t.name===prefix+"preview_crossover_content_change").inputSchema;
      const applySchema=schemaTools.find(t=>t.name===prefix+"apply_crossover_content_change").inputSchema;
      assert.deepEqual(previewSchema.properties.mode.enum,["current_only","shared_objective","shared_editorial"]);
      assert.ok(previewSchema.properties.evidence);
      assert.equal(previewSchema.properties.confirm_shared,undefined);
      assert.equal(applySchema.properties.confirm_shared.type,"boolean");
      assert.deepEqual(previewSchema.required,["word_id","expected_revision","patches","reason"]);
      assert.deepEqual(applySchema.required,["word_id","expected_revision","patches","reason","proposal_hash","confirm"]);
    }
  }
  let sharedPreview=ok(await rpc("preview_crossover_content_change",sharedEdit,read));
  assert.deepEqual(sharedPreview.affected_notebooks,snapshot);
  assert.deepEqual(sharedPreview.affected_notebooks.map(m=>m.list_id),["crossover-v3","legacy","oxford-fixture","sample-fixture"]);
  assert.equal(sharedPreview.mode,"shared_objective");
  assert.deepEqual(sharedPreview.evidence,sharedEdit.evidence);
  assert.equal(sharedPreview.audio.automatic_generation,"held");
  const applyShared=()=>({...sharedEdit,proposal_hash:sharedPreview.proposal_hash,confirm:true,confirm_shared:true});
  const logsBeforeShared=await countLogs();
  await fail("apply_crossover_content_change",{...applyShared(),confirm_shared:false},/shared correction confirmation/);
  const {confirm_shared:unused,...notConfirmed}=applyShared();
  await fail("apply_crossover_content_change",notConfirmed,/shared correction confirmation/);
  await fail("apply_crossover_content_change",{...applyShared(),confirm:false},/Explicit confirmation/);
  await fail("apply_crossover_content_change",{...applyShared(),evidence:{...sharedEdit.evidence,finding:"changed finding"}},/hash conflict/);
  await fail("apply_crossover_content_change",applyShared(),/hash conflict/,token("vocab:read vocab:write","another-client"));
  await fail("apply_crossover_content_change",{...defaultShared,proposal_hash:sharedPreview.proposal_hash,confirm:true,confirm_shared:true},/Shared confirmation requires/);
  // Existing shared note tool remains unavailable; no legacy update bypass.
  await fail("preview_crossover_note_change",{word_id:"shared-test",expected_revision:0,notes:"new note",reason:"fixture"},/Shared/);
  // Membership ABA, even if exact pre/post list rows are restored.
  await db.exec("INSERT INTO list_items(list_id,word_id,no) VALUES('race-fixture','shared-test',1); DELETE FROM list_items WHERE list_id='race-fixture' AND word_id='shared-test'");
  await fail("apply_crossover_content_change",applyShared(),/Revision conflict/);
  sharedWord=await sharedEntry();sharedEdit.expected_revision=sharedWord.content_revision;
  sharedPreview=ok(await rpc("preview_crossover_content_change",sharedEdit,write));
  // A membership change after preview and before the atomic batch.
  const sharedRace=new Proxy(db,{get(target,key){if(key==="batch")return async statements=>{
    await db.prepare("INSERT INTO list_items(list_id,word_id,no) VALUES('race-fixture','shared-test',1)").run();
    return db.batch(statements);
  };const v=target[key];return typeof v==="function"?v.bind(target):v;}});
  const raceSharedResult=await rpc("apply_crossover_content_change",applyShared(),write,"/mcp",{...env,DB:sharedRace});
  assert.equal(raceSharedResult.body.result.isError,true);
  assert.match(raceSharedResult.body.result.content[0].text,/conflict/i);
  assert.equal(await countLogs(),logsBeforeShared);
  assert.equal((await db.prepare("SELECT pronunciation FROM words WHERE id='shared-test'").first()).pronunciation,"old-ipa");
  assert.equal(await db.prepare("SELECT 1 FROM crossover_audio_holds WHERE word_id='shared-test'").first(),null);
  await db.exec("DELETE FROM list_items WHERE list_id='race-fixture' AND word_id='shared-test'");
  // The list's name is metadata, so a rename need not touch the word
  // revision. The transaction must still reject the changed disclosed scope.
  sharedWord=await sharedEntry();sharedEdit.expected_revision=sharedWord.content_revision;
  sharedPreview=ok(await rpc("preview_crossover_content_change",sharedEdit,write));
  const renameRace=new Proxy(db,{get(target,key){if(key==="batch")return async statements=>{
    await db.prepare("UPDATE lists SET name='Renamed edition' WHERE id='legacy'").run();return db.batch(statements);
  };const v=target[key];return typeof v==="function"?v.bind(target):v;}});
  const renamed=await rpc("apply_crossover_content_change",applyShared(),write,"/mcp",{...env,DB:renameRace});
  assert.equal(renamed.body.result.isError,true);
  assert.match(renamed.body.result.content[0].text,/conflict/i);
  assert.equal(await countLogs(),logsBeforeShared);
  assert.equal((await db.prepare("SELECT meaning FROM senses WHERE id=?").bind(s1).first()).meaning,"old meaning");
  await db.exec("UPDATE lists SET name='crossover legacy' WHERE id='legacy'");
  sharedWord=await sharedEntry();sharedEdit.expected_revision=sharedWord.content_revision;
  // A processing audio job blocks preview; queued work is safely held.
  await db.exec("UPDATE word_audio_jobs SET status='processing' WHERE word_id='shared-test'");
  await fail("preview_crossover_content_change",sharedEdit,/processing/);
  await db.exec("UPDATE word_audio_jobs SET status='pending' WHERE word_id='shared-test'");
  sharedPreview=ok(await rpc("preview_crossover_content_change",sharedEdit,write));
  await publish();
  await db.exec("CREATE TRIGGER fail_shared_log BEFORE INSERT ON mcp_audit_log BEGIN SELECT RAISE(ABORT,'shared fixture rollback'); END;");
  const rollbackShared=await rpc("apply_crossover_content_change",applyShared(),write);
  assert.equal(rollbackShared.body.result.isError,true);
  assert.equal(await countLogs(),logsBeforeShared);
  assert.equal((await db.prepare("SELECT pronunciation FROM words WHERE id='shared-test'").first()).pronunciation,"old-ipa");
  assert.equal(await db.prepare("SELECT 1 FROM crossover_audio_holds WHERE word_id='shared-test'").first(),null);
  assert.equal((await db.prepare("SELECT status FROM word_audio_jobs WHERE word_id='shared-test'").first()).status,"pending");
  await db.exec("DROP TRIGGER fail_shared_log");
  sharedPreview=ok(await rpc("preview_crossover_content_change",sharedEdit,write));
  const savedShared=ok(await trackedRpc("apply_crossover_content_change",applyShared()));
  assert.deepEqual(savedShared.affected_notebooks,snapshot);
  assert.equal(savedShared.mode,"shared_objective");
  assert.deepEqual(savedShared.evidence,sharedEdit.evidence);
  assert.deepEqual(await memberships(),snapshot,"all edition memberships and stable positions unchanged");
  sharedWord=await sharedEntry();
  assert.equal(sharedWord.content_revision,savedShared.revision);
  assert.equal(sharedWord.senses[0].id,s1);
  assert.equal(sharedWord.senses[0].meaning,"new meaning");
  assert.equal(sharedWord.senses[0].pronunciation,"new sense ipa");
  assert.equal(sharedWord.senses[1].id,s2);assert.equal(sharedWord.senses[1].meaning,"keep sense");
  assert.equal(sharedWord.derivatives[0].id,d1);assert.equal(sharedWord.derivatives[0].meaning,"new derivative meaning");
  assert.equal(sharedWord.phrases[0].id,p1);assert.equal(sharedWord.phrases[0].translation,"new phrase translation");
  assert.equal(sharedWord.notes,"keep memo");
  assert.equal((await db.prepare("SELECT notes FROM words WHERE id='outside-test'").first()).notes,"outside");
  assert.equal((await db.prepare("SELECT pronunciation FROM words WHERE id='shared-test'").first()).pronunciation,"new-ipa");
  assert.equal((await db.prepare("SELECT audio_url FROM words WHERE id='shared-test'").first()).audio_url,null);
  assert.equal((await db.prepare("SELECT is_stale,object_key FROM word_audio WHERE word_id='shared-test'").first()).is_stale,1);
  assert.equal((await db.prepare("SELECT object_key FROM word_audio WHERE word_id='shared-test'").first()).object_key,"test-shared.mp3");
  assert.equal(await db.prepare("SELECT 1 FROM word_audio_jobs WHERE word_id='shared-test'").first(),null);
  assert.equal(savedShared.audio.external_api_called,false);
  await reconcileAutomaticAudioJobs(env);
  assert.equal(await db.prepare("SELECT 1 FROM word_audio_jobs WHERE word_id='shared-test'").first(),null);
  const sharedHistory=ok(await rpc("list_crossover_content_history",{word_id:"shared-test"}));
  assert.equal(sharedHistory.changes[0].change_id,savedShared.change_id);
  assert.equal(sharedHistory.changes[0].mode,"shared_objective");
  assert.deepEqual(sharedHistory.changes[0].evidence,sharedEdit.evidence);
  assert.deepEqual(sharedHistory.changes[0].affected_notebooks,snapshot);
  assert.equal(await countLogs(),logsBeforeShared+1);
  await fail("apply_crossover_content_change",applyShared(),/Revision conflict/);
  const dirtyShared=await dirty();
  for(const id of snapshot.map(x=>x.list_id))assert.ok(dirtyShared.some(x=>x.list_id===id&&x.kind==="word-section"),id);
  assert.ok(!dirtyShared.some(x=>x.list_id==="race-fixture"),"unaffected list not dirtied by correction");
  const publishedShared=await publish();
  for(const m of snapshot){
    const key=JSON.stringify([m.list_id,"word-section",m.section_id===null?"none":String(m.section_id)]);
    assert.ok(publishedShared.files[key],key);
    const data=await (await bucket.get(publishedShared.files[key].key)).json();
    const serialized=JSON.stringify(data);
    for(const value of ["new meaning","new derivative meaning","new phrase translation"])assert.ok(serialized.includes(value),m.list_id+":"+value);
  }
  assert.equal((await db.prepare("SELECT COUNT(*) AS n FROM crossover_audit_guard").first()).n,0);
  // Explicit educational improvements, distinct from objective fact correction.
  await db.exec(normalizeSql(`
    INSERT INTO words(id,spelling,pronunciation,notes,etymology,synonyms,irregular_forms,conjugation_caution,audio_url) VALUES
      ('editorial-test','editorial-test','keep-ipa','verbose memo','old etymology','too many synonyms',NULL,0,'/keep-audio');
    INSERT INTO list_items(list_id,word_id,no,branch,section_id,label_id) VALUES
      ('crossover-v3','editorial-test',50,0,1,1),('legacy','editorial-test',51,0,null,null),
      ('oxford-fixture','editorial-test',52,0,null,null);
    INSERT INTO senses(word_id,pos,meaning,is_primary) VALUES ('editorial-test','名','old sense',1);
    INSERT INTO derivatives(word_id,word,pos,meaning) VALUES ('editorial-test','editorial derivative','形','old derivative');
    INSERT INTO examples(word_id,sentence,translation,type,sort_order) VALUES
      ('editorial-test','fixture obsolete collocation','old phrase','phrase',0),
      ('editorial-test','fixture retained collocation','keep phrase','phrase',1),
      ('editorial-test','fixture replace collocation','old replacement','phrase',2);
    INSERT INTO examples(word_id,sentence,translation,type,answer,sort_order) VALUES
      ('editorial-test','fixture legacy cloze','legacy','phrase','preserve answer',3);
    INSERT INTO word_audio(word_id,variant_key,ipa,source_spelling,provider,voice_id,model_id,object_key,generated_at)
      VALUES ('editorial-test','primary','keep-ipa','editorial-test','elevenlabs','old','old','test-editorial.mp3',datetime('now'));
  `));
  const editorialEntry=()=>rpc("audit_crossover_words",{section_id:1,after_id:"editorial",limit:20}).then(ok).then(x=>x.records.find(w=>w.id==="editorial-test"));
  const editorialMemberships=()=>db.prepare(`SELECT li.list_id,l.name,li.no,li.branch,li.section_id,li.label_id FROM list_items li JOIN lists l ON l.id=li.list_id WHERE li.word_id='editorial-test' ORDER BY li.list_id`).all().then(x=>x.results);
  const editorialMemberSnapshot=await editorialMemberships();
  let edWord=await editorialEntry();
  assert.equal(edWord.content_shared_editorial_preview_eligible,true);
  const oldPhrase=edWord.phrases.find(x=>x.sentence==="fixture obsolete collocation").id;
  const keepPhrase=edWord.phrases.find(x=>x.sentence==="fixture retained collocation").id;
  const replacePhrase=edWord.phrases.find(x=>x.sentence==="fixture replace collocation").id;
  const legacyPhrase=edWord.phrases.find(x=>x.sentence==="fixture legacy cloze").id;
  const editorialEdit={word_id:"editorial-test",mode:"shared_editorial",expected_revision:edWord.content_revision,
    reason:"synthetic lesson content optimization",evidence:{kind:"editorial_review",source:"synthetic Section 1 criteria",finding:"remove redundancy and add the missing productive pattern"},
    patches:[{scope:"word",field:"notes",value:"concise memo"},{scope:"word",field:"etymology",value:null},
      {scope:"word",field:"synonyms",value:null}],
    phrase_changes:[{operation:"add",sentence:"fixture missing productive pattern",translation:"new phrase",position:"first"},
      {operation:"remove",row_id:oldPhrase}]};
  await fail("preview_crossover_content_change",{...editorialEdit,mode:"shared_objective"},/evidence|Phrase operations/);
  await fail("preview_crossover_content_change",{...editorialEdit,evidence:{...editorialEdit.evidence,kind:"dictionary"}},/editorial_review/);
  await fail("preview_crossover_content_change",{...editorialEdit,patches:[{scope:"word",field:"pronunciation",value:"forbidden"}]},/excludes pronunciation/);
  await fail("preview_crossover_content_change",{...editorialEdit,patches:[{scope:"sense",row_id:edWord.senses[0].id,field:"pronunciation",value:"forbidden"}]},/excludes pronunciation/);
  await fail("preview_crossover_content_change",{...editorialEdit,patches:[{scope:"phrase",row_id:keepPhrase,field:"sentence",value:"forbidden alias patch"}]},/alias field patches/);
  await fail("preview_crossover_content_change",{...editorialEdit,patches:[],phrase_changes:[{operation:"remove",row_id:legacyPhrase}]},/legacy answer/);
  await fail("preview_crossover_content_change",{...editorialEdit,patches:[],phrase_changes:[{operation:"remove",row_id:oldPhrase},{operation:"replace",row_id:oldPhrase,sentence:"another",translation:"x"}]},/Duplicate/);
  await fail("preview_crossover_content_change",{...editorialEdit,patches:[],phrase_changes:[{operation:"add",sentence:"[bold]bad[/bold]",translation:"x"}]},/plain/);
  await fail("preview_crossover_content_change",{...editorialEdit,patches:[{scope:"phrase",row_id:oldPhrase,field:"translation",value:"different"}]},/both field and phrase/);
  await fail("preview_crossover_content_change",{...editorialEdit,patches:[],phrase_changes:[{operation:"add",sentence:"fixture retained collocation",translation:"duplicate"}]},/Duplicate/);
  // All-master scan catches a reference in a word absent from current Crossover.
  await db.exec("UPDATE words SET notes='[ref]fixture obsolete collocation[/ref]' WHERE id='h'");
  let editorialPreview=ok(await rpc("preview_crossover_content_change",editorialEdit,write));
  assert.equal(editorialPreview.phrase_reference_review.eligible,false);
  assert.ok(editorialPreview.phrase_reference_review.possible_references.some(x=>x.owner_id==="h"));
  const applyEditorial=()=>({...editorialEdit,proposal_hash:editorialPreview.proposal_hash,confirm:true,confirm_shared:true});
  await fail("apply_crossover_content_change",applyEditorial(),/changed existing references/);
  await db.exec("UPDATE words SET notes=NULL WHERE id='h'");
  // Plain mentions are not links. A duplicate declaration elsewhere is
  // allowed if no existing reference changes. The same visible phrase in
  // the idiom mode has precedence over the word phrase when both exist.
  const collisionEdit={...editorialEdit,patches:[],phrase_changes:[{operation:"add",sentence:"shared phrase",translation:"collision"}]};
  await db.exec("UPDATE words SET notes='shared phrase を覚える' WHERE id='h'");
  const collisionPreview=ok(await rpc("preview_crossover_content_change",collisionEdit,write));
  assert.equal(collisionPreview.phrase_reference_review.eligible,true);
  assert.ok(collisionPreview.phrase_reference_review.other_alias_declarations.some(x=>x.owner_id==="shared-test"));
  // Existing untyped reference to the other word would become ambiguous:
  // protect it in legacy even though its owner isn't in current Crossover.
  await db.exec("UPDATE words SET notes='[ref]shared phrase[/ref]' WHERE id='h'");
  const actualCollision=ok(await rpc("preview_crossover_content_change",collisionEdit,write));
  assert.equal(actualCollision.phrase_reference_review.eligible,false);
  assert.ok(actualCollision.phrase_reference_review.possible_references.some(x=>x.owner_id==="h"&&x.list_id==="legacy"&&x.before.id==="shared-test"&&x.after===null));
  await fail("apply_crossover_content_change",{...collisionEdit,proposal_hash:actualCollision.proposal_hash,confirm:true,confirm_shared:true},/changed existing references/);
  // Same protection for a structural word-list item (no explicit ref tag).
  await db.exec("UPDATE words SET notes=NULL,synonyms='shared phrase (共有句)' WHERE id='h'");
  const autoCollision=ok(await rpc("preview_crossover_content_change",collisionEdit,write));
  assert.equal(autoCollision.phrase_reference_review.eligible,false);
  assert.ok(autoCollision.phrase_reference_review.possible_references.some(x=>x.owner_id==="h"&&x.field==="synonyms"));
  await db.exec("UPDATE words SET synonyms=NULL WHERE id='h'");
  // An exact duplicate is now actually writable when no existing link changes.
  const safeCollision=ok(await rpc("preview_crossover_content_change",collisionEdit,write));
  const savedCollision=ok(await rpc("apply_crossover_content_change",{...collisionEdit,proposal_hash:safeCollision.proposal_hash,confirm:true,confirm_shared:true},write));
  assert.ok(savedCollision.phrase_after_rows.some(x=>x.sentence==="shared phrase"));
  assert.equal((await sharedEntry()).phrases.find(x=>x.sentence==="shared phrase").translation,"new phrase translation");
  // Independent idiom precedence: existing untyped and typed idiom references
  // in current Crossover still point to the same idiom after the word addition.
  await db.exec("UPDATE words SET notes='[ref]alpha idiom[/ref] [ref headword=\"idiom:alpha idiom\" /]' WHERE id='q'");
  const idiomEdit={...editorialEdit,expected_revision:(await editorialEntry()).content_revision,patches:[],phrase_changes:[{operation:"add",sentence:"alpha idiom",translation:"the word copy"}]};
  const idiomPreview=ok(await rpc("preview_crossover_content_change",idiomEdit,write));
  assert.equal(idiomPreview.phrase_reference_review.eligible,true);
  assert.ok(idiomPreview.phrase_reference_review.other_alias_declarations.some(x=>x.owner_id==="i1"));
  const savedIdiom=ok(await rpc("apply_crossover_content_change",{...idiomEdit,proposal_hash:idiomPreview.proposal_hash,confirm:true,confirm_shared:true},write));
  assert.ok(savedIdiom.phrase_after_rows.some(x=>x.sentence==="alpha idiom"));
  assert.equal((await db.prepare("SELECT phrase FROM idioms WHERE id='i1'").first()).phrase,"alpha idiom");
  await db.exec("UPDATE words SET notes='[ref headword=\"word:alpha\" /]' WHERE id='q'");
  // Adding an unregistered phrase mentioned in a plain note is allowed, as is
  // an unresolved explicit reference which becomes a link for the first time.
  await db.exec("UPDATE words SET notes='fixture missing productive pattern の説明' WHERE id='h'");
  editorialEdit.expected_revision=(await editorialEntry()).content_revision;
  const plainPreview=ok(await rpc("preview_crossover_content_change",editorialEdit,write));
  assert.equal(plainPreview.phrase_reference_review.eligible,true);
  await db.exec("UPDATE words SET notes='[ref]fixture missing productive pattern[/ref]' WHERE id='h'");
  const newResolvedPreview=ok(await rpc("preview_crossover_content_change",editorialEdit,write));
  assert.equal(newResolvedPreview.phrase_reference_review.eligible,true);
  assert.ok(newResolvedPreview.phrase_reference_review.newly_resolved.some(x=>x.owner_id==="h"&&x.after.id==="editorial-test"));
  await db.exec("UPDATE words SET notes=NULL WHERE id='h'");
  editorialPreview=ok(await rpc("preview_crossover_content_change",editorialEdit,write));
  assert.equal(editorialPreview.phrase_reference_review.eligible,true);
  assert.deepEqual(editorialPreview.affected_notebooks,editorialMemberSnapshot);
  assert.equal(editorialPreview.audio,null);
  assert.equal(editorialPreview.phrase_changes[0].after.id,null);
  assert.equal(editorialPreview.phrase_changes[1].before.id,oldPhrase);
  await fail("apply_crossover_content_change",{...applyEditorial(),confirm_shared:false},/shared correction confirmation/);
  await fail("apply_crossover_content_change",{...applyEditorial(),evidence:{...editorialEdit.evidence,finding:"different finding"}},/hash conflict/);
  await fail("apply_crossover_content_change",applyEditorial(),/hash conflict/,token("vocab:read vocab:write","another-client"));
  const beforeEditorialLogs=await countLogs();
  // Global reference edit after preview / during atomic batch invalidates it.
  const editorialRace=new Proxy(db,{get(target,key){if(key==="batch")return async statements=>{
    await db.exec("UPDATE words SET notes='[ref]fixture missing productive pattern[/ref]' WHERE id='h'");
    return db.batch(statements);
  };const v=target[key];return typeof v==="function"?v.bind(target):v;}});
  const raceEditorialResult=await rpc("apply_crossover_content_change",applyEditorial(),write,"/mcp",{...env,DB:editorialRace});
  assert.equal(raceEditorialResult.body.result.isError,true);
  assert.match(raceEditorialResult.body.result.content[0].text,/conflict/i);
  assert.equal(await countLogs(),beforeEditorialLogs);
  assert.equal((await editorialEntry()).notes,"verbose memo");
  await db.exec("UPDATE words SET notes=NULL WHERE id='h'");
  editorialPreview=ok(await rpc("preview_crossover_content_change",editorialEdit,write));
  const otherMembershipRace=new Proxy(db,{get(target,key){if(key==="batch")return async statements=>{
    await db.prepare("INSERT INTO list_items(list_id,word_id,no) VALUES('oxford-fixture','h',99)").run();
    return db.batch(statements);
  };const v=target[key];return typeof v==="function"?v.bind(target):v;}});
  const otherMembershipResult=await rpc("apply_crossover_content_change",applyEditorial(),write,"/mcp",{...env,DB:otherMembershipRace});
  assert.equal(otherMembershipResult.body.result.isError,true);
  assert.match(otherMembershipResult.body.result.content[0].text,/conflict/i);
  assert.equal(await countLogs(),beforeEditorialLogs);
  await db.exec("DELETE FROM list_items WHERE list_id='oxford-fixture' AND word_id='h'");
  editorialPreview=ok(await rpc("preview_crossover_content_change",editorialEdit,write));
  const editorialMembershipRace=new Proxy(db,{get(target,key){if(key==="batch")return async statements=>{
    await db.prepare("INSERT INTO list_items(list_id,word_id,no) VALUES('race-fixture','editorial-test',2)").run();
    return db.batch(statements);
  };const v=target[key];return typeof v==="function"?v.bind(target):v;}});
  const raceMembershipResult=await rpc("apply_crossover_content_change",applyEditorial(),write,"/mcp",{...env,DB:editorialMembershipRace});
  assert.equal(raceMembershipResult.body.result.isError,true);
  assert.match(raceMembershipResult.body.result.content[0].text,/conflict/i);
  assert.equal(await countLogs(),beforeEditorialLogs);
  await db.exec("DELETE FROM list_items WHERE list_id='race-fixture' AND word_id='editorial-test'");
  editorialEdit.expected_revision=(await editorialEntry()).content_revision;
  editorialPreview=ok(await rpc("preview_crossover_content_change",editorialEdit,write));
  // History failure rolls back existing fields AND inserted/deleted phrases.
  await db.exec("CREATE TRIGGER fail_editorial_log BEFORE INSERT ON mcp_audit_log BEGIN SELECT RAISE(ABORT,'editorial rollback'); END;");
  const rolledBackEditorial=await rpc("apply_crossover_content_change",applyEditorial(),write);
  assert.equal(rolledBackEditorial.body.result.isError,true);
  const rolledBackWord=await editorialEntry();
  assert.equal(rolledBackWord.notes,"verbose memo");
  assert.ok(rolledBackWord.phrases.some(x=>x.id===oldPhrase));
  assert.ok(!rolledBackWord.phrases.some(x=>x.sentence==="fixture missing productive pattern"));
  await db.exec("DROP TRIGGER fail_editorial_log");
  editorialPreview=ok(await rpc("preview_crossover_content_change",editorialEdit,write));
  await publish();
  const savedEditorial=ok(await trackedRpc("apply_crossover_content_change",applyEditorial()));
  edWord=await editorialEntry();
  assert.equal(savedEditorial.mode,"shared_editorial");
  assert.equal(edWord.notes,"concise memo");
  assert.equal(edWord.etymology,null);
  assert.equal(edWord.synonyms,null);
  assert.ok(!edWord.phrases.some(x=>x.id===oldPhrase));
  assert.equal(edWord.phrases[0].sentence,"fixture missing productive pattern");
  assert.ok(edWord.phrases[0].id>0);
  assert.ok(edWord.phrases.some(x=>x.id===keepPhrase&&x.translation==="keep phrase"));
  assert.deepEqual(await editorialMemberships(),editorialMemberSnapshot);
  assert.equal((await db.prepare("SELECT pronunciation,audio_url FROM words WHERE id='editorial-test'").first()).audio_url,"/keep-audio");
  assert.equal((await db.prepare("SELECT is_stale FROM word_audio WHERE word_id='editorial-test'").first()).is_stale,0);
  assert.equal(await db.prepare("SELECT 1 FROM crossover_audio_holds WHERE word_id='editorial-test'").first(),null);
  assert.equal(savedEditorial.audio,null);
  const edHistory=ok(await rpc("list_crossover_content_history",{word_id:"editorial-test"}));
  assert.equal(edHistory.changes[0].change_id,savedEditorial.change_id);
  assert.equal(edHistory.changes[0].phrase_after_rows[0].id,edWord.phrases[0].id);
  assert.equal(edHistory.changes[0].phrase_changes[1].before.id,oldPhrase);
  await fail("apply_crossover_content_change",applyEditorial(),/Revision conflict/);
  const dirtyEditorial=await dirty();
  for(const m of editorialMemberSnapshot)assert.ok(dirtyEditorial.some(d=>d.list_id===m.list_id&&d.kind==="word-section"));
  const publishedEditorial=await publish();
  for(const m of editorialMemberSnapshot){
    const key=JSON.stringify([m.list_id,"word-section",m.section_id===null?"none":String(m.section_id)]);
    const data=await (await bucket.get(publishedEditorial.files[key].key)).json();
    const serialized=JSON.stringify(data);
    assert.ok(serialized.includes("fixture missing productive pattern"),m.list_id);
    assert.ok(!serialized.includes("fixture obsolete collocation"),m.list_id);
  }
  // Replace a row in place, preserving ID and relative order.
  const replaceEdit={...editorialEdit,expected_revision:edWord.content_revision,patches:[],
    phrase_changes:[{operation:"replace",row_id:replacePhrase,sentence:"fixture improved collocation",translation:"improved translation"}]};
  const replacePreview=ok(await rpc("preview_crossover_content_change",replaceEdit,write));
  const replaceResult=ok(await rpc("apply_crossover_content_change",{...replaceEdit,proposal_hash:replacePreview.proposal_hash,confirm:true,confirm_shared:true},write));
  assert.ok(replaceResult.phrase_after_rows.some(x=>x.id===replacePhrase&&x.sentence==="fixture improved collocation"));
  assert.ok((await editorialEntry()).phrases.some(x=>x.id===legacyPhrase&&x.sentence==="fixture legacy cloze"));
  assert.equal((await db.prepare("SELECT COUNT(*) AS n FROM crossover_audit_guard").first()).n,0);
  // Order only: a full permutation of existing IDs, including a legacy
  // phrase answer; a non-phrase example must remain in its original slot.
  await db.exec("INSERT INTO examples(word_id,sentence,translation,type,answer,sort_order) VALUES('editorial-test','fixture example','example translation','example','example answer',0)");
  edWord=await editorialEntry();
  const fullExamples=()=>db.prepare("SELECT id,sentence,translation,type,answer,sort_order FROM examples WHERE word_id='editorial-test' ORDER BY sort_order,id").all().then(x=>x.results);
  const orderBefore=await fullExamples();
  const phraseIds=orderBefore.filter(x=>x.type==="phrase").map(x=>x.id);
  const desired=[...phraseIds].reverse();
  const orderEdit={word_id:"editorial-test",expected_revision:edWord.content_revision,mode:"shared_editorial",
    reason:"synthetic importance order",evidence:{kind:"editorial_review",source:"PHRASES.md",finding:"put primary pattern first"},
    patches:[],phrase_order:desired};
  const {evidence:ignoredEvidence,...withoutEvidence}=orderEdit;
  await fail("preview_crossover_content_change",{...withoutEvidence,mode:"current_only"},/Shared|Phrase operations/);
  await fail("preview_crossover_content_change",{...orderEdit,phrase_order:phraseIds},/No change/);
  await fail("preview_crossover_content_change",{...orderEdit,phrase_order:desired.slice(1)},/exact permutation/);
  await fail("preview_crossover_content_change",{...orderEdit,phrase_order:[...desired.slice(1),desired[1]]},/exact permutation/);
  await fail("preview_crossover_content_change",{...orderEdit,phrase_order:[...desired.slice(1),oldPhrase]},/exact permutation/);
  await fail("preview_crossover_content_change",{...orderEdit,phrase_order:[...desired.slice(1),orderBefore.find(x=>x.type!=="phrase").id]},/exact permutation/);
  await fail("preview_crossover_content_change",{...orderEdit,patches:[{scope:"word",field:"notes",value:"not allowed"}]},/independent order-only/);
  await fail("preview_crossover_content_change",{...orderEdit,phrase_changes:[{operation:"remove",row_id:keepPhrase}]},/independent order-only/);
  const logCountBeforeOrder=await countLogs();
  const orderPreview=ok(await rpc("preview_crossover_content_change",orderEdit,read));
  assert.equal(await countLogs(),logCountBeforeOrder);
  assert.deepEqual(orderPreview.phrase_order.before_ids,phraseIds);
  assert.deepEqual(orderPreview.phrase_order.after_ids,desired);
  assert.deepEqual(orderPreview.phrase_order.before_rows,orderBefore);
  const orderApply={...orderEdit,proposal_hash:orderPreview.proposal_hash,confirm:true,confirm_shared:true};
  assert.equal((await rpc("apply_crossover_content_change",orderApply,read)).status,403);
  await fail("apply_crossover_content_change",{...orderApply,confirm:false},/confirmation/);
  await fail("apply_crossover_content_change",{...orderApply,confirm_shared:false},/confirmation/);
  await fail("apply_crossover_content_change",orderApply,/hash conflict/,token("vocab:read vocab:write","other-client"));
  const otherOrder=[...desired.slice(1),desired[0]];
  await fail("apply_crossover_content_change",{...orderApply,phrase_order:otherOrder},/hash conflict/);
  // Any intervening write, including an ABA to an unmoved row, invalidates
  // the revision inside the transaction.
  const orderRaceDb=new Proxy(db,{get(target,key){if(key==="batch")return async statements=>{
    await db.prepare("UPDATE examples SET translation='raced' WHERE id=?").bind(keepPhrase).run();
    await db.prepare("UPDATE examples SET translation='keep phrase' WHERE id=?").bind(keepPhrase).run();
    return db.batch(statements);
  };const v=target[key];return typeof v==="function"?v.bind(target):v;}});
  const orderRace=await rpc("apply_crossover_content_change",orderApply,write,"/mcp",{...env,DB:orderRaceDb});
  assert.equal(orderRace.body.result.isError,true);
  assert.match(orderRace.body.result.content[0].text,/conflict/i);
  assert.deepEqual(await fullExamples(),orderBefore);
  assert.equal(await countLogs(),logCountBeforeOrder);
  orderEdit.expected_revision=(await editorialEntry()).content_revision;
  const refreshedOrder=ok(await rpc("preview_crossover_content_change",orderEdit,read));
  const confirmedOrder={...orderEdit,proposal_hash:refreshedOrder.proposal_hash,confirm:true,confirm_shared:true};
  await db.exec("CREATE TRIGGER fail_order_log BEFORE INSERT ON mcp_audit_log BEGIN SELECT RAISE(ABORT,'order rollback'); END;");
  const failedOrder=await rpc("apply_crossover_content_change",confirmedOrder,write);
  assert.equal(failedOrder.body.result.isError,true);
  assert.deepEqual(await fullExamples(),orderBefore);
  assert.equal(await countLogs(),logCountBeforeOrder);
  await db.exec("DROP TRIGGER fail_order_log");
  await publish();
  const savedOrder=ok(await trackedRpc("apply_crossover_content_change",confirmedOrder));
  const afterOrder=await fullExamples();
  assert.deepEqual(afterOrder,savedOrder.phrase_order.after_rows);
  assert.deepEqual(afterOrder,savedOrder.phrase_after_rows);
  assert.deepEqual(afterOrder.filter(x=>x.type==="phrase").map(x=>x.id),desired);
  const contentWithoutOrder=rows=>rows.map(({sort_order,...x})=>x).sort((a,b)=>a.id-b.id);
  assert.deepEqual(contentWithoutOrder(afterOrder),contentWithoutOrder(orderBefore));
  assert.equal(afterOrder.findIndex(x=>x.type!=="phrase"),orderBefore.findIndex(x=>x.type!=="phrase"));
  assert.deepEqual(afterOrder.find(x=>x.type!=="phrase"),orderBefore.find(x=>x.type!=="phrase"));
  assert.deepEqual(await editorialMemberships(),editorialMemberSnapshot);
  assert.equal((await db.prepare("SELECT pronunciation,audio_url FROM words WHERE id='editorial-test'").first()).audio_url,"/keep-audio");
  assert.equal((await db.prepare("SELECT is_stale FROM word_audio WHERE word_id='editorial-test'").first()).is_stale,0);
  const orderHistory=ok(await rpc("list_crossover_content_history",{word_id:"editorial-test"})).changes[0];
  assert.equal(orderHistory.change_id,savedOrder.change_id);
  assert.deepEqual(orderHistory.phrase_order.before_rows,orderBefore);
  assert.deepEqual(orderHistory.phrase_order.after_rows,afterOrder);
  await fail("apply_crossover_content_change",confirmedOrder,/Revision conflict/);
  const orderDirty=await dirty();
  for(const m of editorialMemberSnapshot)assert.ok(orderDirty.some(d=>d.list_id===m.list_id&&d.kind==="word-section"));
  const publishedOrder=await publish();
  for(const m of editorialMemberSnapshot){
    const key=JSON.stringify([m.list_id,"word-section",m.section_id===null?"none":String(m.section_id)]);
    const data=await (await bucket.get(publishedOrder.files[key].key)).json();
    const word=data.words.find(w=>w.id==="editorial-test");
    assert.ok(word,m.list_id);
    assert.deepEqual(word.examples.map(x=>({sentence:x.sentence,translation:x.translation,type:x.type,answer:x.answer,sort_order:x.sortOrder})),
      afterOrder.map(({id,...x})=>x),m.list_id);
  }
  // Tied ranks are safely normalized only when all rows are phrases; a
  // mixed tied rank that would move an actual example is rejected.
  await db.exec(normalizeSql(`
    INSERT INTO words(id,spelling) VALUES('order-ties','order-ties'),('order-mixed-ties','order-mixed-ties');
    INSERT INTO list_items(list_id,word_id,no,section_id) VALUES
      ('crossover-v3','order-ties',60,1),('crossover-v3','order-mixed-ties',61,1);
    INSERT INTO examples(word_id,sentence,translation,type,sort_order) VALUES
      ('order-ties','one','1','phrase',0),('order-ties','two','2','phrase',0),('order-ties','three','3','phrase',0),
      ('order-mixed-ties','one','1','phrase',0),('order-mixed-ties','example','x','example',0),('order-mixed-ties','two','2','phrase',0);
  `));
  const tied=async word_id=>{const rev=(await db.prepare("SELECT revision FROM crossover_content_revisions WHERE word_id=?").bind(word_id).first()).revision;
    const ids=(await db.prepare("SELECT id FROM examples WHERE word_id=? AND type='phrase' ORDER BY sort_order,id").bind(word_id).all()).results.map(x=>x.id).reverse();
    return {...orderEdit,word_id,expected_revision:rev,phrase_order:ids};};
  const tiedEdit=await tied("order-ties");
  const tiedPreview=ok(await rpc("preview_crossover_content_change",tiedEdit));
  const tiedSaved=ok(await rpc("apply_crossover_content_change",{...tiedEdit,proposal_hash:tiedPreview.proposal_hash,confirm:true,confirm_shared:true},write));
  assert.deepEqual(tiedSaved.phrase_after_rows.map(x=>x.id),tiedEdit.phrase_order);
  assert.deepEqual(tiedSaved.phrase_after_rows.map(x=>x.sort_order),[0,1,2]);
  await fail("preview_crossover_content_change",await tied("order-mixed-ties"),/Ambiguous mixed example ranks/);
  assert.equal((await db.prepare("SELECT COUNT(*) AS n FROM crossover_audit_guard").first()).n,0);
  console.log("Crossover phrase order: complete existing-ID permutation, mixed example and legacy answer preservation, rank tie handling, CAS/actor/confirmation/atomic rollback, all-edition publication and history passed");
  console.log("Crossover shared editorial: explicit mode, separate rationale, protected all-list membership, reference scan and race, field/phrase atomic rollback, stable row history and publication, no audio effects passed");
  console.log("Crossover shared objective: explicit mode+evidence+confirmation, exact membership and metadata CAS, no structural/style edits, rollback/replay, all-edition publication and audio cost protection passed");
  console.log("Crossover content audit: stable row ID, scope, explicit confirmation, actor/hash, ABA, race, history, publication, IPA hold and queue cost protection passed");
  console.log("Crossover audit: OAuth scopes, cursor pages, markup diagnostics, preview, note CAS/replay/history/restore, slot swap/replacement, dependency and concurrent rollback checks passed");
} finally { await mf.dispose(); rmSync(bundleDir,{recursive:true,force:true}); }
