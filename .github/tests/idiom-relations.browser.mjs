import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {chromium} from "playwright";
import {groupIdiomEntries} from "../../public/shared/idioms.js";
import {createIdiomReferenceResolver} from "../../public/shared/idiom-references.js";
import {buildAlphabeticalIndexEntries} from "../../public/shared/word-index.js";
import {createMemoRenderer} from "../../public/shared/markup.js";
import {renderIdiomEntry} from "../../public/viewer/idiom-entry.js";

const entries=[
 {key:"rep",phrase:"in short",sectionKey:"sec",meanings:[{meaning:"要するに",refs:[]}],notes:"元のメモを保持。",synonyms:"unapproved raw synonym",antonyms:"legacy contrast",alternateForms:["in brief"],selectionRelations:[
  {kind:"synonym",relatedId:"alias",relatedPhrase:"in brief",direction:"inbound",sortOrder:0,note:"要約用法に限る。"},
  {kind:"alternate",relatedId:"alt",relatedPhrase:"in one word",direction:"inbound",sortOrder:1},
  {kind:"antonym",relatedId:"opp",relatedPhrase:"at length",direction:"outbound",sortOrder:2},
  {kind:"synonym",relatedId:"collision",relatedPhrase:"independent form",direction:"inbound",sortOrder:3}
 ]},
 {key:"opp",phrase:"at length",sectionKey:"sec",meanings:[{meaning:"詳しく",refs:[]}],notes:"元のメモ。",selectionRelations:[{kind:"antonym",relatedId:"rep",relatedPhrase:"in short",direction:"outbound"}]},
 {key:"independent",phrase:"independent form",sectionKey:"sec",meanings:[{meaning:"独立項目",refs:[]}],notes:"元のメモ。"},
 {key:"alias",phrase:"in brief",sectionKey:"archive",hidden:true,meanings:[{meaning:"簡潔に",refs:[]}]},
 {key:"alt",phrase:"in one word",sectionKey:"archive",hidden:true,meanings:[{meaning:"一言で",refs:[]}]},
 {key:"collision",phrase:"independent form",sectionKey:"archive",hidden:true,meanings:[{meaning:"旧原記録",refs:[]}]},
 {key:"archive",phrase:"put on O",sectionKey:"archive",hidden:true,selectionArchived:true,meanings:[{meaning:"Oを着る",refs:[]}]},
 {key:"old-hidden",phrase:"unpublished phrase",sectionKey:"archive",hidden:true,meanings:[{meaning:"非公開",refs:[]}]}
];
const original=JSON.stringify(entries);
const chapters=[{key:"c",subtitle:"構文",sections:[{key:"sec",subtitle:"定型"}]}];
const groups=groupIdiomEntries(entries,chapters);const visible=groups.flatMap(c=>c.sections.flatMap(s=>s.items));
const lookup=createIdiomReferenceResolver(groups,undefined,entries);
assert.equal(visible.length,3);
assert.equal(lookup.id("alias").id,"rep");assert.equal(lookup.id("alias").canonicalLabel,"in brief");assert.equal(lookup.id("alias").no,"1");
assert.equal(lookup("idiom:in brief").id,"rep");assert.equal(lookup("idiom:in one word").id,"rep");
assert.equal(lookup("idiom:independent form").id,"independent");assert.equal(lookup.id("collision").id,"rep");
assert.equal(lookup("idiom:at length").id,"opp");
assert.equal(lookup("idiom:put on O").archived,true);assert.equal(lookup("idiom:put on O").no,null);
assert.equal(lookup("put on O").found,false);assert.equal(lookup.id("archive").id,"archive");
assert.equal(lookup("idiom:unpublished phrase").found,false);assert.equal(lookup("idiom:old-hidden").found,false);assert.equal(lookup.id("old-hidden"),undefined);assert.equal(lookup("unpublished phrase").found,false);
// An exact hidden stored phrase must beat an inferred visible slot variant
// for explicit idiom references, but not expose hidden records during search.
const slotEntries=[{key:"visible-slot",phrase:"put O on",sectionKey:"sec",meanings:[]},entries.find(e=>e.key==="archive")];
const slot= createIdiomReferenceResolver(groupIdiomEntries(slotEntries,chapters),undefined,slotEntries);
assert.equal(slot("idiom:put on O").id,"archive");
assert.equal(slot("idiom:put on O").no,null);
assert.equal(slot("put on O").id,"visible-slot");
assert.equal(slot("idiom:put O on").id,"visible-slot");
const index=buildAlphabeticalIndexEntries([],visible);
assert.deepEqual(index.filter(e=>e.spelling==="independent form").map(e=>e.targetId),["independent"]);
assert.deepEqual(index.filter(e=>e.spelling==="at length").map(e=>e.targetId),["opp"]);
assert.deepEqual(index.filter(e=>e.spelling==="in brief").map(e=>[e.targetId,e.loc,e.relationKind]),[["rep","熟 1","synonym"]]);
assert.deepEqual(index.filter(e=>e.spelling==="in one word").map(e=>[e.targetId,e.loc,e.relationKind]),[["rep","熟 1","alternate"]]);
assert.ok(!index.some(e=>e.spelling==="put on O"||e.spelling==="unapproved raw synonym"));
const wordCollision=buildAlphabeticalIndexEntries([{id:"word-form",spelling:"in one word",seqNo:"9"}],visible);
assert.deepEqual(wordCollision.filter(e=>e.spelling==="in one word").map(e=>e.targetId),["word-form"]);
assert.equal(JSON.stringify(entries),original);

const memo=createMemoRenderer({resolve:lookup})('[ref headword="idiom:put on O" /] [ref headword="idiom:alias" /]');
assert.match(memo,/data-idiom-id="archive"><strong>put on O<\/strong><\/a>/);
assert.match(memo,/data-idiom-id="rep"><strong>in brief<\/strong><span class="ref-no"> \(熟 1\)/);
const css=readFileSync(new URL("../../public/viewer/style.css",import.meta.url),"utf8");
const glyph=readFileSync(new URL("../../public/shared/vector-badge-glyphs.js",import.meta.url),"utf8");
const badge=readFileSync(new URL("../../public/shared/vector-badges.js",import.meta.url),"utf8");
const html=visible.map(i=>renderIdiomEntry(i,"https://vocab.lrnr.jp",{resolve:lookup})).join("");
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:["--no-sandbox","--disable-dev-shm-usage"]});
try {
 const page=await browser.newPage({viewport:{width:703,height:1024}});
 await page.setContent(`<html><head><style>${css}</style></head><body><main id="idiomList" class="word-list idiom-list print-idioms-compact"><section class="section-group chapter-tone-2"><div class="cv-idiom-print-columns" style="column-count:2;">${html}</div></section></main></body></html>`);
 const code=glyph.replace("export const BADGE_GLYPHS","const BADGE_GLYPHS")+"\n"+badge.replace(/^import .*?;\s*/,"").replace(/export function /g,"function ")+"\nvectorizeBadges(document);";
 await page.addScriptTag({content:code});
 for(const mode of ["screen","print"]){
  await page.emulateMedia({media:mode});
  const r=await page.evaluate(()=>{
   const root=document.querySelector("#idiomList");
   return {rels:root.querySelectorAll("[data-related-id]").length,labels:[...root.querySelectorAll(".selection-relation-badge")].map(e=>[e.getAttribute("aria-label"),!!e.querySelector("svg g[data-badge-outlines]")]),
    rawSynVisible:getComputedStyle(root.querySelector(".notes-synonym")).display!=="none",
    curatedVisible:[...root.querySelectorAll(".notes-selection-relation")].every(e=>getComputedStyle(e).display!=="none"),
    links:[...root.querySelectorAll(".idiom-selection-ref")].map(a=>[a.dataset.idiomId,a.querySelector(".ref-no").textContent.trim()]),
    noOverflow:[...root.querySelectorAll(".idiom-entry")].every(e=>e.scrollWidth<=e.clientWidth+2)};
  });
  assert.equal(r.rels,5);assert.ok(r.labels.every(x=>x[1]));assert.ok(r.curatedVisible&&r.noOverflow);
  assert.equal(r.rawSynVisible,mode==="screen");assert.deepEqual(r.links,[["opp","(熟 2)"],["rep","(熟 1)"]]);
 }
 // A printed grammar marker's numeric suffix is half-size at the same
 // baseline, never a subscript, and applies only to the printed heading.
 const slotItem={key:"slot-test",no:"1",phrase:"would rather V1 (than V2)",meanings:[{meaning:"V2するよりV1したい"}],notes:"V1・V2の注意"};
 const slotPrint=renderIdiomEntry(slotItem,"https://vocab.lrnr.jp",{compactPrintHeading:true});
 const slotRead=renderIdiomEntry(slotItem,"https://vocab.lrnr.jp");
 await page.setContent(`<html><head><style>${css}</style></head><body><main id="idiomList" class="word-list idiom-list print-idioms-compact"><div class="cv-idiom-print-columns">${slotPrint}</div></main></body></html>`);
 await page.emulateMedia({media:"print"});
 const slots=await page.evaluate(()=>[...document.querySelectorAll(".cv-idiom-indexed-slot")].map(pair=>{
  const v=pair.firstElementChild,n=pair.lastElementChild;
  const vs=getComputedStyle(v),ns=getComputedStyle(n);
  return {text:pair.textContent,ratio:parseFloat(ns.fontSize)/parseFloat(vs.fontSize),vertical:ns.verticalAlign,wrap:getComputedStyle(pair).whiteSpace};
 }));
 assert.deepEqual(slots.map(s=>s.text),["V1","V2"]);
 assert.ok(slots.every(s=>Math.abs(s.ratio-.5)<.00001&&s.vertical==="baseline"&&s.wrap==="nowrap"));
 assert.ok(!slotRead.includes("cv-idiom-slot-index"));
 await page.close();
} finally {await browser.close()}
console.log("Typed idiom relations, independent priority, archive label and print SVG badges passed.");
