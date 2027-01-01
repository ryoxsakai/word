import assert from "node:assert/strict";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { chromium } from "playwright";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const root = fileURLToPath(new URL("../../", import.meta.url));
const css = await readFile(path.join(root, "public/viewer/style.css"), "utf8");
const moduleSource = await readFile(path.join(root, "public/viewer/print-idioms.js"), "utf8");
const dimensions = {a4:"210mm 297mm", b5:"182mm 257mm", a5:"148mm 210mm"};
const icon = '<svg viewBox="0 0 24 24" width="12" height="12"><path d="M2 2h20v20H2z"/></svg>';
const svg = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80"><circle cx="40" cy="40" r="30" fill="none" stroke="#123b63" stroke-width="3"/></svg>');
const phrase = i => i % 5 === 0 ? 'as ＋形容詞＋ a 名詞 as ever lived / as long as the circumstances permit' : 'not so much A as B';
const section = (i, start, heading) => `<section class="section-group chapter-tone-${i<3?1:2}${heading?" has-chapter-divider":""}">${heading?`<div class="chapter-divider" id="chapter-${i}"><div class="chapter-title-row">Chapter ${i<3?1:2}　構文</div></div>`:""}<div class="group-divider" id="group-${i}">Group ${i}</div><div class="section-divider" id="section-${i}">Section ${i}　比較・条件</div><div class="idiom-entries">${Array.from({length:12},(_,k)=>{const n=start+k;return (k===0||k===7?`<div class="label-divider" id="label-${n}">Label ${n}</div>`:"")+`<article id="idiom-${n}" data-idiom-no="${n}" class="entry idiom-entry"><div class="entry-no idiom-no">${n}</div><div class="entry-body">${n%3===0?`<figure class="entry-illustration"><img src="${svg}" alt="絵${n}" width="80" height="80"/></figure>`:""}<div class="entry-head"><h3 class="headword idiom-phrase">ENTRY_${n} ${phrase(n)}</h3></div><div class="entry-content"><div class="entry-card"><div class="idiom-sense"><div class="sense-line"><span class="sense-item"><span class="sense-meaning">訳${n}：${n%8===0?"短い訳": "長い和訳を含む条件や比較の表現を学ぶ。"}</span></span></div></div>${n%4===0?`<div class="idiom-sense"><div class="sense-line"><span class="sense-item"><span class="sense-number">${icon}</span><span class="sense-meaning">第二語義${n}</span></span></div></div>`:""}<div class="entry-notes"><div class="notes-block notes-synonym"><span class="notes-label">類</span><span class="notes-content">SYNO_${n}</span></div><div class="notes-block notes-antonym"><span class="notes-label">対</span><span class="notes-content">ANTO_${n}</span></div><div class="notes-block notes-memo"><span class="notes-label memo-badge">${icon}</span><span class="notes-content"><strong>注${n}</strong> この語法と比較表現を参照。 <a class="idiom-ref" href="#idiom-1">参照${n}</a> ${n%5===0?'長いメモが続く。'.repeat(14):''} END_${n}</span></div></div></div></div></div></article>`}).join("")}</div></section>`;
const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:["--no-sandbox","--disable-dev-shm-usage"]});
try {
  for(const size of ["a4","b5","a5"]) {
    const page = await browser.newPage({viewport:{width:Math.floor(({a4:210,b5:182,a5:148}[size]-24)*96/25.4),height:1024}});
    await page.emulateMedia({media:"print"});
    await page.setContent(`<!doctype html><html lang="ja"><head><style>${css}</style></head><body class="is-printing-book" data-print-pagination="standard" data-print-page-size="${size}"><main id="idiomList" class="word-list idiom-list view-panel is-active">${section(1,1,true)}${section(2,13,false)}${section(3,25,true)}</main><main id="wordList"><article id="word-unchanged">word content<figure class="entry-illustration"><img src="${svg}" alt="単語の絵"/></figure></article></main></body></html>`);
    await page.addScriptTag({content:moduleSource.replace("export function prepareCompactIdiomPrint","window.prepareCompactIdiomPrint = function")});
    const result = await page.evaluate(async dimensions => {
      await document.fonts.ready;
      const panel = document.getElementById("idiomList");
      const before = [...panel.querySelectorAll(".idiom-entry")];
      const texts = before.map(e=>e.innerHTML);
      const senseNodes = before.map(e=>[...e.querySelectorAll(".idiom-sense")]);
      const originalContents=(e)=>{const c=e.cloneNode(true);for(const f of c.querySelectorAll(".cv-idiom-sense-flow"))f.replaceWith(...f.childNodes);return c.innerHTML;};
      const other = document.getElementById("wordList").outerHTML;
      window.prepareCompactIdiomPrint(panel,document.body.dataset.printPageSize,dimensions);
      window.prepareCompactIdiomPrint(panel,document.body.dataset.printPageSize,dimensions);
      const after = [...panel.querySelectorAll(".idiom-entry")];
      return {
        count:after.length, sameNodes:before.every((e,i)=>e===after[i]), sameContent:after.every((e,i)=>originalContents(e)===texts[i]), sameSenseNodes:after.every((e,i)=>[...e.querySelectorAll(".idiom-sense")].every((sense,n)=>sense===senseNodes[i][n])), senseFlows:panel.querySelectorAll(".cv-idiom-sense-flow").length, sensesInOrder:after.every(e=>[...e.querySelectorAll(".idiom-sense")].every((s,i)=>s.textContent.trim().includes(i===0?"訳":"第二語義"))), senseRects:after.filter(e=>e.querySelector(".cv-idiom-sense-flow")).map(e=>({id:e.id,rects:[...e.querySelectorAll(".idiom-sense")].map(s=>({rect:s.getBoundingClientRect().toJSON(),overflow:s.scrollWidth>s.clientWidth+1}))})), otherUnchanged:document.getElementById("wordList").outerHTML===other,
        chapters:panel.querySelectorAll(".cv-idiom-inline-chapter").length,
        outerFlows:panel.querySelectorAll(".cv-idiom-continuous").length,
        columnBreaks:[...panel.querySelectorAll(".cv-idiom-force-column")].map(e=>getComputedStyle(e).breakBefore),
        fill:[...panel.querySelectorAll(".cv-idiom-print-columns")].map(e=>getComputedStyle(e).columnFill),
        headings:panel.querySelectorAll(".cv-idiom-heading-keep").length,
        columns:[...panel.querySelectorAll(".cv-idiom-print-columns")].map(e=>getComputedStyle(e).columnCount),
        images:[...panel.querySelectorAll("img")].map(i=>({loaded:i.complete&&i.naturalWidth>0,width:i.getBoundingClientRect().width,hidden:getComputedStyle(i.closest(".entry-illustration")).display==="none",blend:getComputedStyle(i).mixBlendMode,background:getComputedStyle(i).backgroundColor})),
        wordBlend:getComputedStyle(document.querySelector("#word-unchanged img")).mixBlendMode,
        overflow:after.filter(e=>e.scrollWidth>e.clientWidth+2).map(e=>e.id),
        refs:panel.querySelectorAll(".idiom-ref").length,
        synonymHidden:[...panel.querySelectorAll(".notes-synonym")].every(e=>getComputedStyle(e).display==="none"),
        antonymVisible:[...panel.querySelectorAll(".notes-antonym")].every(e=>getComputedStyle(e).display!=="none"),
        memoStyles:[...panel.querySelectorAll(".notes-memo")].every(e=>{
          const st=getComputedStyle(e), color=st.getPropertyValue("--chapter-color-deep").trim();
          const number=e.closest(".idiom-entry").querySelector(".entry-no");
          return st.color===getComputedStyle(number).color&&st.paddingInlineStart==="0px"&&st.textIndent==="0px"&&getComputedStyle(e.querySelector(".notes-label")).display==="none"&&color.length>0;
        }),
        svg:panel.querySelectorAll(".notes-label svg,.sense-number svg").length
      };
    },dimensions);
    assert.equal(result.count,36); assert.ok(result.sameNodes&&result.sameContent&&result.sameSenseNodes&&result.otherUnchanged&&result.sensesInOrder);
    assert.equal(result.senseFlows,9);
    assert.ok(result.senseRects.every(e=>e.rects.every(r=>!r.overflow)));
    for (const e of result.senseRects) {
      const [a,b]=e.rects.map(r=>r.rect);
      assert.ok(Math.min(a.right,b.right)-Math.max(a.left,b.left)<=.05 || Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)<=.05, `Overlapping senses ${e.id}`);
      if (Number(e.id.slice(6)) % 8===0) assert.ok(Math.abs(a.y-b.y)<.1, `Short senses should share a row: ${size} ${e.id}`);
      else if (size==="a5") assert.ok(b.top>=a.bottom-.05, `Long sense should start a new row: ${size} ${e.id}`);
    }
    assert.equal(result.chapters,2); assert.equal(result.headings,6);
    assert.equal(result.outerFlows,1); assert.deepEqual(result.columnBreaks,["column"]);
    assert.deepEqual(result.columns,["2"]); assert.deepEqual(result.fill,["auto"]);
    assert.equal(result.images.length,12); assert.ok(result.images.every(i=>i.loaded&&i.hidden&&i.width===0));
    assert.equal(result.wordBlend,"normal");
    assert.deepEqual(result.overflow,[]);assert.equal(result.refs,36);assert.ok(result.synonymHidden&&result.antonymVisible&&result.memoStyles);assert.equal(result.svg,45);
    const pdf=await page.pdf({preferCSSPageSize:true,printBackground:true});
    assert.ok(pdf.subarray(0,4).toString()==="%PDF");
    // Physical print output (not just DOM): each item and its distinctive
    // memo end occur on the same page, all 36 markers survive exactly once.
    const temp=mkdtempSync(path.join(tmpdir(),"idiom-column-"));
    try {
      const file=path.join(temp,"proof.pdf");writeFileSync(file,pdf);
      const pages=execFileSync("pdftotext",["-layout",file,"-"],{encoding:"utf8"}).split("\f");
      for(let n=1;n<=36;n++) {
        const re=new RegExp(`ENTRY_${n}(?![0-9])`), end=new RegExp(`END_${n}(?![0-9])`);
        const p=pages.filter(p=>re.test(p));assert.equal(p.length,1,`Missing/duplicate ${n}`);assert.ok(end.test(p[0]),`Split ${n}`);
      }
    } finally {rmSync(temp,{recursive:true,force:true});}
    if(process.env.IDIOM_TEST_OUTPUT){await mkdir(process.env.IDIOM_TEST_OUTPUT,{recursive:true});await writeFile(path.join(process.env.IDIOM_TEST_OUTPUT,`synthetic-${size}.pdf`),pdf);}
    await page.emulateMedia({media:"screen"});
    assert.ok(await page.evaluate(()=>[...document.querySelectorAll("#idiomList img,#word-unchanged img")].every(i=>getComputedStyle(i).mixBlendMode==="normal")));
    assert.ok(await page.evaluate(()=>[...document.querySelectorAll(".notes-synonym,.notes-memo > .notes-label")].every(e=>getComputedStyle(e).display!=="none")));
    await page.close();
    console.log(size,JSON.stringify(result));
  }
} finally {await browser.close();}
