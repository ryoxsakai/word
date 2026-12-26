import { validateMarkup } from "../../public/shared/markup.js";
import { MCP_READ_SCOPE, MCP_WRITE_SCOPE } from "./mcp-oauth.js";

const LIST_ID = "crossover-v3";
const HISTORY_ACTION = "apply_crossover_note_change";
const string = { type: "string", minLength: 1, maxLength: 200 };
const revision = { type: "integer", minimum: 0 };
const noteFields = {
  word_id: string,
  expected_revision: revision,
  notes: { anyOf: [{ type: "string", maxLength: 5000 }, { type: "null" }] },
  restore_change_id: { type: "integer", minimum: 1, description: "同じ単語の直近のメモ変更IDを指定し、その変更前の値へ戻す。notesとは排他的。" },
  reason: { type: "string", minLength: 1, maxLength: 300 },
};
const pageFields = {
  limit: { type: "integer", minimum: 1, maximum: 20, default: 10 },
  after_id: string,
};
function tool(name, description, properties, required = [], write = false) {
  return {
    name, description,
    inputSchema: { type: "object", additionalProperties: false, properties, required },
    securitySchemes: [{ type: "oauth2", scopes: write ? [MCP_READ_SCOPE, MCP_WRITE_SCOPE] : [MCP_READ_SCOPE] }],
    annotations: { readOnlyHint: !write, destructiveHint: false, openWorldHint: false },
  };
}
export const CROSSOVER_AUDIT_READ_TOOLS = [
  tool("audit_crossover_words",
    "現行Crossover (crossover-v3) に限定した単語精査。固定DB IDの昇順でページ取得しnext_after_idで続行。メモ記法・発音記号・CEFR・語義等の機械的な要確認項目、語義・派生語・フレーズ・他単語帳との共有有無、メモと語単位content revisionを取得。修正はしない。",
    { ...pageFields, section_id: { type: "integer", minimum: 1, description: "現行CrossoverのSection DB ID（省略時は全収録語）" } }),
  tool("audit_crossover_idioms",
    "現行Crossoverの掲載熟語を固定DB ID順で精査。next_after_idで続行。メモ記法・語義・参照などの要確認項目。非表示はinclude_hiddenでのみ取得。修正はしない。",
    { ...pageFields, section_key: string, include_hidden: { type: "boolean", default: false } }),
  tool("preview_crossover_note_change",
    "現行Crossover専用の単語メモのみ、指定revisionと現在値を照合し差分とproposal_hashを返す。共用単語・legacy・対象外単語は禁止。変更は行わない。notesまたはrestore_change_idのどちらか一方を指定。",
    noteFields, ["word_id", "expected_revision", "reason"]),
  tool("list_crossover_note_history",
    "安全なメモ変更の履歴（変更前後全文・revision・理由）を取得。特定word_idに絞ってbefore_change_idで過去へ続行。専用メモ変更のみ。",
    { word_id: string, before_change_id: { type: "integer", minimum: 1 }, limit: pageFields.limit }, ["word_id"]),
];
export const CROSSOVER_AUDIT_WRITE_TOOLS = [
  tool("apply_crossover_note_change",
    "プレビューした現行Crossover専用の単語メモ変更を、同一revision・proposal_hashで1件だけアトミックに保存。競合・再送・共用単語は拒否。メモ以外は変更しない。履歴も同時保存。内容の変更や復元は本人の承認範囲内でのみ実行すること。",
    { ...noteFields, proposal_hash: { type: "string", minLength: 64, maxLength: 64 } },
    ["word_id", "expected_revision", "reason", "proposal_hash"], true),
];
const names = new Set([...CROSSOVER_AUDIT_READ_TOOLS, ...CROSSOVER_AUDIT_WRITE_TOOLS].map(t => t.name));
export const isCrossoverAuditTool = name => names.has(name);
const own = (obj, key) => Object.hasOwn(obj, key);

// Enforce the schema independently of MCP client's validation.
function validate(value, schema, path = "arguments") {
  if (schema.anyOf) {
    if (!schema.anyOf.some(s => { try { validate(value, s, path); return true; } catch { return false; } })) throw new Error("Invalid " + path);
    return;
  }
  if (schema.type === "null") { if (value !== null) throw new Error("Invalid " + path); return; }
  if (schema.type === "object") {
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid " + path);
    for (const key of schema.required || []) if (!own(value, key)) throw new Error("Missing " + key);
    for (const [key, v] of Object.entries(value)) {
      if (!own(schema.properties, key)) throw new Error("Unknown argument: " + key);
      validate(v, schema.properties[key], key);
    }
  } else if (schema.type === "string") {
    if (typeof value !== "string" || value.length < (schema.minLength ?? 0) || value.length > (schema.maxLength ?? Infinity)) throw new Error("Invalid " + path);
  } else if (schema.type === "integer") {
    if (!Number.isSafeInteger(value) || value < (schema.minimum ?? -Infinity) || value > (schema.maximum ?? Infinity)) throw new Error("Invalid " + path);
  } else if (schema.type === "boolean" && typeof value !== "boolean") throw new Error("Invalid " + path);
}
const empty = x => !String(x ?? "").trim();
const norm = x => String(x ?? "").normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();
const json = s => JSON.parse(s || "[]");
function unique(array) { return new Set(array).size === array.length; }
const levelValid = s => /^(A1|A2|B1|B2|C1|C2)$/i.test(String(s ?? "").trim());
function noteDiagnostics(notes) {
  const markup = validateMarkup(String(notes ?? ""));
  return { valid: markup.valid, issues: markup.issues, refs: markup.refs, has_legacy: markup.hasLegacy };
}

function diagnoseWord(word) {
  const issues = [];
  if (empty(word.pronunciation)) issues.push({ code: "missing_headword_ipa" });
  const verified = word.tags.find(t => t.key === "oxford5000")?.value;
  const provisional = word.tags.find(t => t.key === "cefr_provisional")?.value;
  if (empty(verified) && empty(provisional)) issues.push({ code: "missing_cefr" });
  if (!empty(verified) && !empty(provisional)) issues.push({ code: "duplicate_cefr_sources" });
  if ((!empty(verified) && !levelValid(verified)) || (!empty(provisional) && !levelValid(provisional))) issues.push({ code: "check_cefr_format" });
  if (!word.senses.length) issues.push({ code: "missing_senses" });
  if (word.senses.length && word.senses.filter(s => s.is_primary).length !== 1) issues.push({ code: "check_primary_sense_count" });
  if (word.senses.some(s => empty(s.meaning))) issues.push({ code: "empty_sense" });
  if (word.senses.some(s => empty(s.pos))) issues.push({ code: "missing_sense_pos" });
  if (word.senses.some(s => /[／：]/.test(s.meaning))) issues.push({ code: "check_sense_gloss_separator" });
  if (!unique(word.senses.map(s => norm(s.pos) + ":" + norm(s.meaning)))) issues.push({ code: "duplicate_sense" });
  if (word.derivatives.some(d => empty(d.word) || empty(d.meaning))) issues.push({ code: "incomplete_derivative" });
  if (word.derivatives.some(d => /[／：]/.test(d.meaning || ""))) issues.push({ code: "check_derivative_gloss_separator" });
  if (!unique(word.derivatives.map(d => norm(d.word) + ":" + norm(d.pos) + ":" + norm(d.meaning)))) issues.push({ code: "duplicate_derivative" });
  if (!unique(word.phrases.map(e => norm(e.sentence) + ":" + norm(e.translation)))) issues.push({ code: "duplicate_phrase" });
  if (word.phrases.some(e => empty(e.sentence) || empty(e.translation))) issues.push({ code: "incomplete_phrase" });
  if (!!word.conjugation_caution !== !empty(word.irregular_forms)) issues.push({ code: "conjugation_badge_mismatch" });
  const markup = noteDiagnostics(word.notes);
  const markup_by_field = Object.fromEntries(["notes","etymology","synonyms","antonyms","related_words","irregular_forms"].map(field=>[field,noteDiagnostics(word[field])]));
  for (const [field,diagnostic] of Object.entries(markup_by_field))
    for (const issue of diagnostic.issues) issues.push({ ...issue, field });
  return { issues, markup, markup_by_field };
}

async function auditWords(db, args) {
  const limit = args.limit ?? 10;
  const after = args.after_id ?? "";
  if (args.section_id !== undefined && !await db.prepare("SELECT 1 FROM sections WHERE id=? AND list_id=?").bind(args.section_id,LIST_ID).first()) {
    throw new Error("Section is not in current Crossover");
  }
  // One statement per page: complete and mutually consistent content of all
  // entries, stable IDs in BINARY order, no OFFSET or browser snapshot lag.
  const result = await db.prepare(`
    SELECT w.id,w.spelling,w.pronunciation,w.notes,w.etymology,w.synonyms,w.antonyms,
      w.related_words,w.irregular_forms,w.conjugation_caution,w.pronunciation_caution,w.accent_caution,w.polysemous_caution,w.spelling_caution,w.usage_caution,w.ergative,w.derived_from_id,
      w.updated_at,li.no,li.branch,li.section_id,li.label_id,s.chapter_id,s.group_id,s.sort_order AS section_sort_order,s.subtitle AS section_subtitle,c.sort_order AS chapter_sort_order,c.subtitle AS chapter_subtitle,g.sort_order AS group_sort_order,g.subtitle AS group_subtitle,
      COALESCE(r.revision,0) AS note_revision,
      COALESCE((SELECT revision FROM crossover_content_revisions WHERE word_id=w.id),0) AS content_revision,
      EXISTS(SELECT 1 FROM crossover_audio_holds WHERE word_id=w.id) AS audio_auto_held,
      (SELECT reason FROM crossover_audio_holds WHERE word_id=w.id) AS audio_hold_reason,
      (SELECT revision FROM crossover_membership_revision WHERE id=1) AS membership_revision,
      (SELECT json_group_array(json_object('list_id',l.id,'name',l.name)) FROM list_items m JOIN lists l ON l.id=m.list_id WHERE m.word_id=w.id AND m.list_id<>?) AS other_memberships,
      (SELECT json_group_array(json_object('id',x.id,'pos',x.pos,'meaning',x.meaning,'pronunciation',x.pronunciation,'is_primary',x.is_primary))
        FROM (SELECT * FROM senses WHERE word_id=w.id ORDER BY sort_order,id) x) AS senses,
      (SELECT json_group_array(json_object('id',x.id,'word',x.word,'pos',x.pos,'meaning',x.meaning))
        FROM (SELECT * FROM derivatives WHERE word_id=w.id ORDER BY sort_order,id) x) AS derivatives,
      (SELECT json_group_array(json_object('id',x.id,'sentence',x.sentence,'translation',x.translation,'type',x.type))
        FROM (SELECT * FROM examples WHERE word_id=w.id ORDER BY sort_order,id) x) AS phrases,
      (SELECT json_group_array(json_object('key',t.tag_key,'value',t.tag_value)) FROM tags t WHERE t.word_id=w.id) AS tags
    FROM list_items li JOIN words w ON w.id=li.word_id
    LEFT JOIN sections s ON s.id=li.section_id AND s.list_id=li.list_id
    LEFT JOIN chapters c ON c.id=s.chapter_id
    LEFT JOIN section_groups g ON g.id=s.group_id
    LEFT JOIN crossover_note_revisions r ON r.word_id=w.id
    WHERE li.list_id=? AND li.word_id>? AND (? IS NULL OR li.section_id=?) ORDER BY li.word_id LIMIT ?
  `).bind(LIST_ID, LIST_ID, after, args.section_id ?? null,args.section_id ?? null,limit + 1).all();
  const records = result.results.slice(0, limit).map(row => {
    const record = { ...row, ...Object.fromEntries(
      ["other_memberships", "senses", "derivatives", "phrases", "tags"].map(k => [k, json(row[k])])) };
    return { ...record, note_write_eligible: record.other_memberships.length === 0, content_write_eligible: record.other_memberships.length === 0, content_shared_objective_preview_eligible: record.other_memberships.length > 0, content_shared_editorial_preview_eligible: true, ...diagnoseWord(record) };
  });
  return { list_id: LIST_ID, section_id:args.section_id ?? null, count: records.length, records,
    next_after_id: result.results.length > limit ? records.at(-1).id : null,
    membership_revision: records[0]?.membership_revision ?? null,
    cursor_order: "word_id BINARY ASC" };
}

async function auditIdioms(db, args) {
  const limit = args.limit ?? 10;
  if (args.section_key !== undefined && !await db.prepare("SELECT 1 FROM idiom_sections WHERE section_key=? AND list_id=?").bind(args.section_key,LIST_ID).first()) throw new Error("Idiom section is not in current Crossover");
  const result = await db.prepare(`
    SELECT i.id,i.phrase,i.notes,i.synonyms,i.antonyms,i.section_key,i.label_key,i.hidden,
      i.alternate_forms,i.aliases,i.updated_at,
      (SELECT json_group_array(json_object('id',s.id,'meaning',s.meaning,'refs',json(
        (SELECT json_group_array(json_object('word_id',r.word_id,'source',r.source,'in_notebook',
          EXISTS(SELECT 1 FROM list_items li WHERE li.word_id=r.word_id AND li.list_id=i.list_id)))
         FROM idiom_word_refs r WHERE r.sense_id=s.id))))
       FROM (SELECT * FROM idiom_senses WHERE idiom_id=i.id ORDER BY sort_order,id) s) AS meanings,
      (SELECT revision FROM idiom_mcp_revision WHERE id=1) AS collection_revision
    FROM idioms i
    WHERE i.list_id=? AND i.id>? AND (?=1 OR i.hidden=0) AND (? IS NULL OR i.section_key=?) ORDER BY i.id LIMIT ?
  `).bind(LIST_ID, args.after_id ?? "", args.include_hidden ? 1 : 0,args.section_key ?? null,args.section_key ?? null,limit + 1).all();
  const records = result.results.slice(0,limit).map(row => {
    const record = { ...row, meanings: json(row.meanings), alternate_forms: json(row.alternate_forms), aliases: json(row.aliases) };
    const markup = noteDiagnostics(record.notes), issues = markup.issues.map(issue => ({ ...issue, field: "notes" }));
    if (!record.meanings.length) issues.push({ code: "missing_idiom_meanings" });
    if (record.meanings.some(s => empty(s.meaning))) issues.push({ code: "empty_idiom_meaning" });
    if (!unique(record.meanings.map(s => norm(s.meaning)))) issues.push({ code: "duplicate_idiom_meaning" });
    if (record.meanings.some(s => s.refs.some(r => !r.in_notebook))) issues.push({ code: "idiom_reference_outside_notebook" });
    return { ...record, markup, issues };
  });
  return { list_id: LIST_ID, section_key:args.section_key ?? null, count: records.length, records,
    next_after_id: result.results.length > limit ? records.at(-1).id : null,
    cursor_order: "idiom_id BINARY ASC" };
}

async function currentNote(db, wordId) {
  const row = await db.prepare(`SELECT w.id,w.spelling,w.notes,
    COALESCE(r.revision,0) AS revision,
    EXISTS(SELECT 1 FROM list_items li WHERE li.word_id=w.id AND li.list_id<>?) AS shared
    FROM words w JOIN list_items m ON m.word_id=w.id AND m.list_id=?
    LEFT JOIN crossover_note_revisions r ON r.word_id=w.id WHERE w.id=?`)
    .bind(LIST_ID, LIST_ID, wordId).first();
  if (!row) throw new Error("Word is not in current Crossover");
  if (row.shared) throw new Error("Shared word master entry; changes could affect another notebook");
  return row;
}

async function historyEntry(db, wordId, changeId) {
  const row = await db.prepare(`SELECT id,details FROM mcp_audit_log
    WHERE id=? AND action=? AND target_type='word' AND target_id=?`)
    .bind(changeId, HISTORY_ACTION, wordId).first();
  if (!row) throw new Error("Note change not found for this word");
  return JSON.parse(row.details);
}

async function hash(value) {
  const buffer = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(value)));
  return [...new Uint8Array(buffer)].map(b => b.toString(16).padStart(2,"0")).join("");
}
async function proposal(db, args, auth) {
  if (own(args,"notes") === own(args,"restore_change_id")) throw new Error("Specify exactly one of notes or restore_change_id");
  if (empty(args.reason)) throw new Error("Reason is required");
  const current = await currentNote(db, args.word_id);
  if (current.revision !== args.expected_revision) throw new Error("Revision conflict; audit the word again");
  let after = args.notes;
  if (own(args,"restore_change_id")) {
    const change = await historyEntry(db, args.word_id,args.restore_change_id);
    if (current.revision !== change.after_revision || current.notes !== change.after) throw new Error("Cannot restore over a later memo edit");
    after = change.before;
  }
  if (after === current.notes) throw new Error("No change");
  const markup = noteDiagnostics(after);
  // A restore is the only case that may reinstate a previously saved legacy or
  // malformed note. It cannot be used to supply arbitrary invalid markup.
  if (!own(args,"restore_change_id") && !markup.valid) throw new Error("Invalid memo markup; correct the tags first: " + JSON.stringify(markup.issues));
  const payload = {
    list_id: LIST_ID, word_id: current.id, spelling: current.spelling,
    before_revision: current.revision, after_revision: current.revision + 1,
    before: current.notes, after, reason: args.reason.trim(), restore_change_id: args.restore_change_id ?? null,
  };
  return { ...payload, markup, proposal_hash: await hash({ ...payload, actor: auth.actor }) };
}

async function apply(db, args, auth) {
  if (!/^[a-f0-9]{64}$/.test(args.proposal_hash)) throw new Error("Invalid proposal_hash");
  const p = await proposal(db, args, auth);
  if (p.proposal_hash !== args.proposal_hash) throw new Error("Proposal hash conflict; review the preview again");
  const { markup, ...details } = p;
  // D1 batch is one atomic transaction. The SQL conditions recheck the
  // exact old note, spelling, revision and exclusive membership at commit.
  // SQLite changes() excludes trigger changes (D1's meta.changes may include them).
  // Guard CHECK also ensures a stale update fails the whole batch.
  const guard=crypto.randomUUID();
  let logged;
  try {
    const results = await db.batch([
      db.prepare(`UPDATE words SET notes=?,updated_at=datetime('now')
        WHERE id=? AND spelling=? AND notes IS ?
          AND COALESCE((SELECT revision FROM crossover_note_revisions WHERE word_id=words.id),0)=?
          AND EXISTS(SELECT 1 FROM list_items WHERE word_id=words.id AND list_id=?)
          AND NOT EXISTS(SELECT 1 FROM list_items WHERE word_id=words.id AND list_id<>?)`)
        .bind(p.after,p.word_id,p.spelling,p.before,p.before_revision,LIST_ID,LIST_ID),
      db.prepare("INSERT INTO crossover_audit_guard(id,valid) VALUES (?, CASE WHEN changes()=1 THEN 1 ELSE 0 END)").bind(guard),
      db.prepare(`INSERT INTO mcp_audit_log(actor,action,target_type,target_id,details)
        VALUES (?,?,'word',?,?)`).bind(auth.actor,HISTORY_ACTION,p.word_id,JSON.stringify(details)),
      db.prepare("DELETE FROM crossover_audit_guard WHERE id=?").bind(guard),
    ]);
    logged=results[2];
  } catch(error) {
    if (/CHECK constraint failed/i.test(String(error?.message))) throw new Error("Revision or membership conflict; nothing saved");
    throw error;
  }
  const saved = await currentNote(db, p.word_id);
  if (saved.revision !== p.after_revision || saved.notes !== p.after) throw new Error("Memo changed again after commit; reconcile via history before retrying");
  return { updated: true, word_id: p.word_id, before_revision: p.before_revision,
    revision: saved.revision, notes: saved.notes, change_id: logged.meta.last_row_id };
}

async function history(db, args) {
  // History may be read after moving a word out of this notebook. We only
  // include this audit's narrowly scoped own actions, not other edit logs.
  const limit = args.limit ?? 10;
  const rows = await db.prepare(`SELECT id, actor, details, created_at FROM mcp_audit_log
    WHERE action=? AND target_type='word' AND target_id=? AND id<?
    ORDER BY id DESC LIMIT ?`).bind(HISTORY_ACTION,args.word_id,args.before_change_id ?? Number.MAX_SAFE_INTEGER,limit+1).all();
  const records = rows.results.slice(0,limit).map(row => ({
    change_id: row.id, actor:row.actor, created_at:row.created_at, ...JSON.parse(row.details),
  }));
  return { list_id:LIST_ID, word_id:args.word_id, changes:records,
    next_before_change_id:rows.results.length>limit ? records.at(-1).change_id : null };
}

export async function callCrossoverAudit(name,args,db,auth) {
  const def = [...CROSSOVER_AUDIT_READ_TOOLS, ...CROSSOVER_AUDIT_WRITE_TOOLS].find(t => t.name === name);
  if (!def) throw new Error("Unknown Crossover audit tool");
  validate(args,def.inputSchema);
  // Defense in depth: callers must pass the authenticated scopes already
  // checked by the MCP router. Never invoke these functions via public routes.
  if (!auth?.actor || !def.securitySchemes[0].scopes.every(s => auth.scopes?.includes(s))) throw new Error("OAuth required");
  if (name === "audit_crossover_words") return auditWords(db,args);
  if (name === "audit_crossover_idioms") return auditIdioms(db,args);
  if (name === "preview_crossover_note_change") return proposal(db,args,auth);
  if (name === "apply_crossover_note_change") return apply(db,args,auth);
  if (name === "list_crossover_note_history") return history(db,args);
}
