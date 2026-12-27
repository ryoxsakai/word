import { chapterContext } from "../../public/viewer/static-chapter.js";
import { renderMarkup,renderWordListMarkup,renderDerivativeWordMarkup,escapeHtml } from "../../public/shared/markup.js";
import { readIdiomIndex } from "./idioms.js";
const LIST_ID="crossover-v3";
// Bound actual incoming references and the entire paginated candidate scan separately.
// The renderer, not an incidental first-token substring, determines a real link.
const REFERENCE_LIMIT=300;
const SCAN_LIMIT=6000;
const PAGE_SIZE=500;
async function scanCandidates(statement) {
  const rows=[];
  while(rows.length<=SCAN_LIMIT) {
    const page=await statement(PAGE_SIZE,rows.length).all();
    rows.push(...page.results);
    if(page.results.length<PAGE_SIZE)break;
  }
  return rows;
}
const revision=async db=>(await db.prepare("SELECT revision FROM crossover_reference_revision WHERE id=1").first()).revision;
const isLink=(html,id)=>html.includes('data-word-id="'+escapeHtml(id)+'"');
export async function reviewReplacement(db,from,to) {
  const reference_revision=await revision(db);
  const [indexResult,idioms,tags]=await Promise.all([
    db.prepare(`SELECT w.id,w.spelling,li.branch,li.no,
      (SELECT json_group_array(word) FROM derivatives WHERE word_id=w.id) AS derivatives,
      (SELECT json_group_array(sentence) FROM examples WHERE word_id=w.id AND type='phrase') AS phrases
      FROM list_items li JOIN words w ON w.id=li.word_id
      LEFT JOIN sections s ON s.id=li.section_id
      LEFT JOIN chapters c ON c.id=s.chapter_id
      LEFT JOIN section_labels sl ON sl.id=li.label_id
      WHERE li.list_id=? ORDER BY COALESCE(c.sort_order,-1),COALESCE(s.sort_order,-1),COALESCE(sl.sort_order,-1),li.no,li.branch`).bind(LIST_ID).all(),
    readIdiomIndex(db,LIST_ID),
    db.prepare("SELECT word_id,tag_key,tag_value FROM tags WHERE word_id IN (?,?) ORDER BY word_id,tag_key").bind(from,to).all(),
  ]);
  const words=indexResult.results.map(r=>({...r,seqNo:String(r.no),derivatives:JSON.parse(r.derivatives),phrases:JSON.parse(r.phrases)}));
  const target=words.find(w=>w.id===from);
  if(!target)throw new Error("Replacement source is absent");
  const terms=[...new Set([target.spelling,...target.derivatives,...target.phrases]
    .map(s=>String(s).trim().toLowerCase().replace(/ſ/g,"s")).filter(Boolean))];
  // Full aliases avoid selecting every use of a common first token ("a", "be").
  // Structural lists can strip styling from inside an alias, so conservatively
  // include every decorated structural field, even without a raw full match.
  // Actual viewer resolution below decides which links target the outgoing ID.
  const wordRows=await scanCandidates((limit,offset)=>db.prepare(`WITH sources(owner_type,owner_id,spelling,field,value) AS (
    SELECT 'word',w.id,w.spelling,f.key,f.value FROM list_items li JOIN words w ON w.id=li.word_id,
      json_each(json_object('notes',w.notes,'etymology',w.etymology,'irregular_forms',w.irregular_forms,
        'synonyms',w.synonyms,'antonyms',w.antonyms,'related_words',w.related_words)) f
      WHERE li.list_id=?1 AND w.id<>?2
    UNION ALL SELECT 'word',w.id,w.spelling,'sense.meaning',s.meaning
      FROM list_items li JOIN words w ON w.id=li.word_id JOIN senses s ON s.word_id=w.id WHERE li.list_id=?1 AND w.id<>?2
    UNION ALL SELECT 'word',w.id,w.spelling,f.key,f.value
      FROM list_items li JOIN words w ON w.id=li.word_id JOIN examples e ON e.word_id=w.id,
      json_each(json_object('phrase.sentence',e.sentence,'phrase.translation',e.translation)) f WHERE li.list_id=?1 AND w.id<>?2
    UNION ALL SELECT 'word',w.id,w.spelling,f.key,f.value
      FROM list_items li JOIN words w ON w.id=li.word_id JOIN derivatives d ON d.word_id=w.id,
      json_each(json_object('derivative.word',d.word,'derivative.meaning',d.meaning)) f WHERE li.list_id=?1 AND w.id<>?2
  )
  SELECT * FROM sources WHERE value IS NOT NULL AND (
    field IN ('synonyms','antonyms','related_words','derivative.word')
    OR instr(value,'##')>0 OR instr(lower(value),'[ref')>0
  ) AND (EXISTS(SELECT 1 FROM json_each(?3) t
    WHERE instr(replace(lower(sources.value),'ſ','s'),t.value)>0)
    OR (field IN ('synonyms','antonyms','related_words','derivative.word') AND (instr(value,'[')>0 OR instr(value,'#')>0
      OR instr(value,'*')>0 OR instr(value,'::')>0 OR instr(value,'==')>0)))
  ORDER BY owner_type,owner_id,field,value LIMIT ?4 OFFSET ?5`).bind(LIST_ID,from,JSON.stringify(terms),limit,offset));
  const idiomRows=await scanCandidates((limit,offset)=>db.prepare(`WITH sources(owner_type,owner_id,spelling,field,value) AS (
    SELECT 'idiom',i.id,i.phrase,f.key,f.value FROM idioms i,
      json_each(json_object('notes',i.notes,'synonyms',i.synonyms,'antonyms',i.antonyms)) f
      WHERE i.list_id=?1 AND i.hidden=0
    UNION ALL SELECT 'idiom',i.id,i.phrase,'sense.meaning',s.meaning
      FROM idioms i JOIN idiom_senses s ON s.idiom_id=i.id WHERE i.list_id=?1 AND i.hidden=0
  )
  SELECT * FROM sources WHERE value IS NOT NULL AND (
    field IN ('synonyms','antonyms') OR instr(value,'##')>0 OR instr(lower(value),'[ref')>0
  ) AND (EXISTS(SELECT 1 FROM json_each(?2) t
    WHERE instr(replace(lower(sources.value),'ſ','s'),t.value)>0)
    OR (field IN ('synonyms','antonyms') AND (instr(value,'[')>0 OR instr(value,'#')>0
      OR instr(value,'*')>0 OR instr(value,'::')>0 OR instr(value,'==')>0)))
  ORDER BY owner_type,owner_id,field,value LIMIT ?3 OFFSET ?4`).bind(LIST_ID,JSON.stringify(terms),limit,offset));
  const rows=[...idiomRows,...wordRows];
  const contexts=rows.slice(0,SCAN_LIMIT);
  const resolver=chapterContext({words},idioms,contexts);
  const references=[];
  for(const r of contexts) {
    let html;
    if(r.field==="notes")html=resolver.renderNotesMarkup(r.value);
    else if(["synonyms","antonyms","related_words"].includes(r.field))html=renderWordListMarkup(r.value,{resolve:resolver.resolveRef});
    else if(r.field==="derivative.word")html=renderDerivativeWordMarkup(r.value,{resolve:resolver.resolveHeadwordRef});
    else html=renderMarkup(r.value,{resolve:resolver.resolveRef});
    if(isLink(html,from))references.push({owner_type:r.owner_type,owner_id:r.owner_id,spelling:r.spelling,field:r.field,text:String(r.value).slice(0,240)});
  }
  if(await revision(db)!==reference_revision)throw new Error("Reference data changed; preview again");
  const tagMap=id=>tags.results.filter(t=>t.word_id===id).map(({tag_key,tag_value})=>({tag_key,tag_value}));
  const truncated=rows.length>SCAN_LIMIT||references.length>REFERENCE_LIMIT;
  return {reference_revision,truncated,candidate_fields_examined:contexts.length,references:references.slice(0,REFERENCE_LIMIT),
    coverage_tags:{before:tagMap(from),after:tagMap(to),note:"Direct source tags only; full-book family/idiom coverage may differ"}};
}
