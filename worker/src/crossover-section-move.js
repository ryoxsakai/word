// A same-section move must not expose transient numbering or touch other sections.
const LIST_ID = "crossover-v3";
const MAX_SECTION_ROWS = 40;

const labelSnapshot = `SELECT json_group_array(json_array(id,name,sort_order)) AS snapshot
  FROM (SELECT id,name,sort_order FROM section_labels
        WHERE list_id=? AND section_id=? ORDER BY id)`;

/** Return null for the existing cross-section path. No writes occur before the batch. */
export async function moveCrossoverSectionWords(db, { listId, sectionId, labelId, ids, sectionOnly=false, expectedRevision }, auth) {
  if (listId !== LIST_ID || sectionId == null) {
    if (sectionOnly) throw new Error("section_only requires current Crossover and a destination Section");
    return null;
  }
  const revision = (await db.prepare("SELECT revision FROM crossover_membership_revision WHERE id=1").first())?.revision;
  if (!Number.isInteger(revision)) throw new Error("Crossover membership revision unavailable");
  if (sectionOnly && !Number.isSafeInteger(expectedRevision)) throw new Error("section_only requires expected_revision");
  if (expectedRevision !== undefined && revision !== expectedRevision) throw new Error("Crossover membership revision conflict");

  const requested = [];
  for (let offset=0; offset<ids.length; offset+=50) {
    const chunk = ids.slice(offset,offset+50);
    requested.push(...(await db.prepare(
      `SELECT word_id AS wordId, section_id AS sectionId FROM list_items WHERE list_id=? AND word_id IN (${chunk.map(() => "?").join(",")})`
    ).bind(listId, ...chunk).all()).results);
  }
  if (requested.some(row => row.sectionId !== sectionId)) {
    if (sectionOnly || expectedRevision !== undefined) throw new Error("Crossover section-only move: membership outside target Section");
    return null;
  }
  if (requested.length !== ids.length) throw new Error("Crossover same-section move: membership missing");

  const rawLabels = (await db.prepare(labelSnapshot).bind(listId, sectionId).first())?.snapshot;
  if (typeof rawLabels !== "string") throw new Error("Crossover section labels unavailable");
  const labels = new Map(JSON.parse(rawLabels).map(([id, , sort]) => [id, sort]));
  if (labelId != null && !labels.has(labelId)) throw new Error("Crossover destination label missing");

  const rows = (await db.prepare(`SELECT word_id AS wordId, no, branch, label_id AS labelId
    FROM list_items WHERE list_id=? AND section_id=? ORDER BY no,branch`
  ).bind(listId, sectionId).all()).results;
  if (!rows.length || rows.length > MAX_SECTION_ROWS) throw new Error("Crossover section size outside scoped limit");
  const first = rows[0].no;
  const last = rows.at(-1).no;
  if (!Number.isSafeInteger(first) || first < 1 ||
      rows.some((row, index) => row.branch !== 0 || row.no !== first + index ||
        (row.labelId != null && !labels.has(row.labelId)))) {
    throw new Error("Crossover scoped move requires contiguous independent headwords and valid section labels");
  }
  const rangeCount = (await db.prepare("SELECT COUNT(*) AS count FROM list_items WHERE list_id=? AND no BETWEEN ? AND ?")
    .bind(listId, first, last).first())?.count;
  if (rangeCount !== rows.length) throw new Error("Crossover scoped move range overlaps another section or family");

  const selected = new Set(ids);
  const current = new Map(rows.map(row => [row.wordId, row]));
  if (ids.some(id => !current.has(id))) throw new Error("Crossover section changed during read");
  const movedWordIds = ids.filter(id => current.get(id).labelId !== labelId);
  if (!movedWordIds.length) return { movedCount: 0, movedWordIds: [], missingWordIds: [], sectionId, labelId, scoped: true, renumberedCount: 0 };
  const target = rows.map(row => ({ ...row, labelId: selected.has(row.wordId) ? labelId : row.labelId }))
    .sort((a,b) => (labels.get(a.labelId) ?? -1) - (labels.get(b.labelId) ?? -1) || a.no - b.no)
    .map((row,index) => ({ ...row, no: first + index }));
  const touched = target.filter(row => {
    const before = current.get(row.wordId);
    return before.no !== row.no || before.labelId !== row.labelId;
  });
  const guard = crypto.randomUUID();
  const details = {
    wordIds: movedWordIds, sectionId, labelId, scoped: true, beforeRevision: revision,
    before: touched.map(row => current.get(row.wordId)), after: touched,
  };
  // Triggers update both membership and public snapshot revision. Guard, temporary
  // numbers, final numbers and audit log must be in ONE transaction.
  const stmts = [
    db.prepare(`INSERT INTO crossover_audit_guard(id,valid) SELECT ?,CASE WHEN
      (SELECT revision FROM crossover_membership_revision WHERE id=1)=?
      AND (${labelSnapshot.replace(" AS snapshot","")})=?
      THEN 1 ELSE 0 END`).bind(guard, revision, listId, sectionId, rawLabels),
    ...touched.filter(row => row.no !== current.get(row.wordId).no).map((row,index) =>
      db.prepare("UPDATE list_items SET no=? WHERE list_id=? AND section_id=? AND word_id=?")
        .bind(-(index+1),listId,sectionId,row.wordId)),
    ...touched.map(row =>
      db.prepare("UPDATE list_items SET no=?,label_id=? WHERE list_id=? AND section_id=? AND word_id=?")
        .bind(row.no,row.labelId,listId,sectionId,row.wordId)),
    db.prepare("INSERT INTO mcp_audit_log(actor,action,target_type,target_id,details) VALUES (?,?, 'notebook',?,?)")
      .bind(auth.actor, "move_words", listId, JSON.stringify(details)),
    db.prepare("DELETE FROM crossover_audit_guard WHERE id=?").bind(guard),
  ];
  await db.batch(stmts);
  return { movedCount: movedWordIds.length, movedWordIds, missingWordIds: [], sectionId, labelId, scoped: true,
    renumberedCount: touched.filter(row=>row.no!==current.get(row.wordId).no).length };
}
