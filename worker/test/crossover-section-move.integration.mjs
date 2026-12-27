import assert from "node:assert/strict";
import { moveCrossoverSectionWords } from "../src/crossover-section-move.js";

// Explicit local fallback exercises the identical SQL on SQLite. CI uses D1
// with Miniflare, including its actual batch transaction implementation.
let db, dispose;
if (process.env.CROSSOVER_TEST_SQLITE === "1") {
  const { DatabaseSync } = await import("node:sqlite");
  const sqlite = new DatabaseSync(":memory:");
  db = {
    async exec(sql) { sqlite.exec(sql); },
    prepare(sql) {
      const bind = (...bindings) => ({
        sql, bindings,
        async first() { return sqlite.prepare(sql).get(...bindings); },
        async all() { return { results: sqlite.prepare(sql).all(...bindings) }; },
        async run() { return sqlite.prepare(sql).run(...bindings); },
      }); return {...bind(), bind};
    },
    async batch(stmts) {
      sqlite.exec("BEGIN");
      try {
        const result = stmts.map(s => sqlite.prepare(s.sql).run(...s.bindings));
        sqlite.exec("COMMIT");
        return result;
      } catch (e) {
        sqlite.exec("ROLLBACK");
        throw e;
      }
    }
  };
  dispose = async () => sqlite.close();
} else {
  const { Miniflare } = await import("miniflare");
  const mf = new Miniflare({ modules: true, script: 'export default { fetch() { return new Response("ok") } }', compatibilityDate: "2024-11-01", d1Databases: ["DB"] });
  db = await mf.getD1Database("DB");
  dispose = () => mf.dispose();
}
try {
  for (const sql of [
    "CREATE TABLE list_items(list_id TEXT NOT NULL,word_id TEXT NOT NULL,no INTEGER NOT NULL,branch INTEGER NOT NULL DEFAULT 0,section_id INTEGER,label_id INTEGER,PRIMARY KEY(list_id,word_id),UNIQUE(list_id,no,branch))",
    "CREATE TABLE section_labels(id INTEGER PRIMARY KEY,list_id TEXT NOT NULL,section_id INTEGER NOT NULL,name TEXT NOT NULL,sort_order INTEGER NOT NULL)",
    "CREATE TABLE crossover_membership_revision(id INTEGER PRIMARY KEY,revision INTEGER NOT NULL CHECK(revision>=0))",
    "INSERT INTO crossover_membership_revision VALUES(1,0)",
    "CREATE TABLE crossover_audit_guard(id TEXT PRIMARY KEY,valid INTEGER NOT NULL CHECK(valid=1))",
    "CREATE TABLE mcp_audit_log(actor TEXT,action TEXT,target_type TEXT,target_id TEXT,details TEXT)",
    "CREATE TRIGGER membership_ins AFTER INSERT ON list_items WHEN NEW.list_id='crossover-v3' BEGIN UPDATE crossover_membership_revision SET revision=revision+1 WHERE id=1; END;",
    "CREATE TRIGGER membership_upd AFTER UPDATE ON list_items WHEN NEW.list_id='crossover-v3' OR OLD.list_id='crossover-v3' BEGIN UPDATE crossover_membership_revision SET revision=revision+1 WHERE id=1; END;",
    "CREATE TRIGGER membership_del AFTER DELETE ON list_items WHEN OLD.list_id='crossover-v3' BEGIN UPDATE crossover_membership_revision SET revision=revision+1 WHERE id=1; END;",
  ]) await db.exec(sql);
  const listId = "crossover-v3", sectionId = 108;
  await db.exec(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<3000)
    INSERT INTO list_items SELECT 'crossover-v3','word-'||i,i,0,
      CASE WHEN i BETWEEN 201 AND 220 THEN 108 ELSE 1000+(i-1)/20 END,
      CASE WHEN i BETWEEN 201 AND 206 THEN 114 WHEN i BETWEEN 207 AND 211 THEN 115 WHEN i BETWEEN 212 AND 215 THEN 116 WHEN i BETWEEN 216 AND 220 THEN 117 ELSE NULL END FROM n`.replace(/\s+/g, ' '));
  await db.exec("INSERT INTO list_items VALUES('other-list','word-202',1,0,888,NULL)");
  for(const [id,name,order] of [[114,"Group 1",1],[115,"Group 2",2],[116,"Group 3",3],[117,"Group 4",4]]) {
    await db.prepare("INSERT INTO section_labels VALUES(?,?,?,?,?)").bind(id,listId,sectionId,name,order).run();
  }
  const auditCount = async()=> (await db.prepare("SELECT COUNT(*) AS n FROM mcp_audit_log").bind().first()).n;
  const revision = async()=> (await db.prepare("SELECT revision FROM crossover_membership_revision WHERE id=1").bind().first()).revision;
  const rows = async()=> (await db.prepare("SELECT * FROM list_items ORDER BY list_id,no,branch").bind().all()).results;
  const outside = rs=>rs.filter(x=>x.list_id!==listId||x.section_id!==sectionId);
  const call = (labelId,ids,target=sectionId, dbArg=db)=>moveCrossoverSectionWords(dbArg,{listId,sectionId:target,labelId,ids},{actor:"synthetic-test"});
  const original = await rows();
  const result1 = await call(115,["word-203"]);
  assert.equal(result1.scoped,true);
  assert.equal(result1.movedCount,1);
  const result2 = await call(116,["word-202"]);
  assert.equal(result2.scoped,true);
  assert.equal(result2.movedCount,1);
  const final = await rows();
  assert.deepEqual(outside(final), outside(original));
  const grouped = final.filter(x=>x.list_id===listId&&x.section_id===sectionId);
  assert.deepEqual(grouped.map(x=>x.no), Array.from({length:20},(_,i)=>201+i));
  assert.deepEqual(grouped.map(x=>x.label_id),[114,114,114,114,115,115,115,115,115,115,116,116,116,116,116,117,117,117,117,117]);
  assert.equal(grouped.find(x=>x.word_id==="word-203").label_id,115);
  assert.equal(grouped.find(x=>x.word_id==="word-202").label_id,116);
  assert.equal(await auditCount(),2);
  const r0 = await revision();
  assert.equal((await call(116,["word-202"])).movedCount,0);
  assert.equal(await revision(),r0);
  assert.equal(await auditCount(),2);
  assert.equal(await call(null,["word-221"]),null, "cross-section path unchanged");
  const strict = (ids, expectedRevision)=>moveCrossoverSectionWords(db,{listId,sectionId,labelId:115,ids,sectionOnly:true,expectedRevision},{actor:"test"});
  await assert.rejects(strict(["word-221"],r0),/outside target Section/);
  await assert.rejects(strict(["word-201"],r0-1),/revision conflict/);
  await assert.rejects(strict(["word-201"],undefined),/requires expected_revision/);
  assert.equal(await moveCrossoverSectionWords(db,{listId:"other-list",sectionId:888,labelId:null,ids:["word-202"]},{actor:"test"}),null);
  await assert.rejects(call(115,["word-201","missing"]),/membership missing/);
  await assert.rejects(call(115,["missing"]),/membership missing/);
  await assert.rejects(call(119,["word-201"]),/destination label missing/);
  assert.deepEqual(await rows(),final);
  const interpose = mutate=>({prepare:db.prepare.bind(db),batch:async stmts=>{await mutate();return db.batch(stmts);}});
  // Mutation between snapshot and batch must reject the complete batch, despite valid requested IDs.
  const staleMem = interpose(()=>db.prepare("UPDATE list_items SET label_id=label_id WHERE list_id=? AND word_id=?").bind(listId,"word-1").run());
  await assert.rejects(call(116,["word-201"],sectionId,staleMem));
  assert.deepEqual(await rows(),final);
  assert.equal(await auditCount(),2);
  const staleLabel = interpose(()=>db.prepare("UPDATE section_labels SET sort_order=9 WHERE id=116").bind().run());
  await assert.rejects(call(116,["word-201"],sectionId,staleLabel));
  assert.deepEqual(await rows(),final);
  assert.equal(await auditCount(),2);
  await db.prepare("UPDATE section_labels SET sort_order=3 WHERE id=116").bind().run();
  // Force failure after temporary negative numbering, thereby testing rollback.
  await db.exec("CREATE TRIGGER fail_final BEFORE UPDATE ON list_items WHEN OLD.no<0 AND NEW.no>0 BEGIN SELECT RAISE(ABORT,'synthetic final failure'); END;");
  const preRollback = await revision();
  await assert.rejects(call(116,["word-201"]));
  assert.equal(await revision(),preRollback);
  assert.deepEqual(await rows(),final);
  assert.equal(await auditCount(),2);
  assert.equal((await db.prepare("SELECT COUNT(*) AS n FROM crossover_audit_guard").bind().first()).n,0);
  await db.exec("DROP TRIGGER fail_final");
  // Branch/family and discontinuity cases fail without writes.
  await db.prepare("UPDATE list_items SET branch=1 WHERE list_id=? AND word_id=?").bind(listId,"word-204").run();
  await assert.rejects(call(116,["word-201"]),/contiguous independent/);
  await db.prepare("UPDATE list_items SET branch=0 WHERE list_id=? AND word_id=?").bind(listId,"word-204").run();
  await db.prepare("UPDATE list_items SET section_id=999 WHERE list_id=? AND word_id=?").bind(listId,"word-204").run();
  await assert.rejects(call(116,["word-201"]),/contiguous independent/);
  await db.prepare("UPDATE list_items SET section_id=? WHERE list_id=? AND word_id=?").bind(sectionId,listId,"word-204").run();
  assert.deepEqual(await rows(),final);
  assert.equal(await auditCount(),2);
  console.log("Scoped section move: 3,000 rows, two moves, isolation, no-op/missing, stale revision/label, rollback and branch/contiguity verified");
} finally { await dispose(); }
