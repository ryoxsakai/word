import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { chromium } from 'playwright';
import { groupIndexEntriesByLetter, renderIndexGroupsHtml } from '../../public/viewer/index-layout.js';

const require = createRequire(import.meta.url);
const pagedPath = process.env.PAGED_JS_PATH || resolve(dirname(require.resolve('pagedjs')), '../dist/paged.polyfill.js');
const css = await readFile(new URL('../../public/viewer/style.css',import.meta.url),'utf8');
const esc = v => String(v).replace(/[&<>"']/g, m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]));
const source = [
  ...[['A',370],['B',95],['C',200],['D',90],['Y',8]].flatMap(([letter,count])=>
    Array.from({length:count},(_,i)=>({spelling:letter+'word'+String(i).padStart(3,'0'),loc:String(7000+i),targetId:letter+i,kind:'word'}))),
  {spelling:'否定文',loc:'熟 123',targetId:'jp1',kind:'idiom'},
  {spelling:'命令文',loc:'熟 456',targetId:'jp2',kind:'idiom'},
  {spelling:'形容詞',loc:'熟 789',targetId:'jp3',kind:'idiom'},
];
const original=JSON.stringify(source);
const grouped=groupIndexEntriesByLetter(source);
const compact=groupIndexEntriesByLetter(source,{collectOther:true});
assert.deepEqual(grouped.map(g=>g.letter),['A','B','C','D','Y','否','命','形']);
assert.deepEqual(compact.map(g=>g.letter),['A','B','C','D','Y','その他']);
assert.deepEqual(compact.flatMap(g=>g.items),source);
assert.equal(JSON.stringify(source),original);
assert.deepEqual(groupIndexEntriesByLetter([
  {spelling:'!special'},{spelling:'(at) first hand'},{spelling:'日本語'},{spelling:'zebra'}
],{collectOther:true}).map(g=>[g.letter,g.items.map(i=>i.spelling)]),[
  ['F',['(at) first hand']],['Z',['zebra']],['その他',['!special','日本語']]
]);
const renderEntry=e=>`<div class="index-entry index-kind-${e.kind}" data-word-id="${esc(e.targetId)}"><span class="index-word">${esc(e.spelling)}</span><span class="index-loc">${esc(e.loc)}</span></div>`;
const browser=await chromium.launch(process.env.BROWSER_EXECUTABLE?{executablePath:process.env.BROWSER_EXECUTABLE}:{});
try {
 const page=await browser.newPage({viewport:{width:794,height:1123}});
 const html=balanced=>`<html><head><meta charset="utf-8"><style>${css}\n@page {size:210mm 297mm;margin:12mm 12mm 14mm}</style></head><body class="${balanced?'is-printing-book':''}" data-print-engine="paged" data-print-part="index" data-print-page-size="a4"><main class="index-list view-panel is-active ${balanced?'print-index-balanced':''}"><h1 class="print-part-title">Index</h1>${renderIndexGroupsHtml(balanced?compact:grouped,renderEntry,esc,{balancedPrint:balanced})}</main></body></html>`;
 await page.setContent(html(false));
 assert.equal(await page.locator('.index-group > .index-letter').count(),8);
 assert.equal(await page.locator('.index-opening').count(),0);
 assert.equal(await page.locator('.index-entry').count(),source.length);
 await page.setContent(html(true));
 await page.evaluate(()=>{window.PagedConfig={auto:false};});
 await page.addScriptTag({path:pagedPath});
 await page.evaluate(()=>window.PagedPolyfill.preview());
 await page.emulateMedia({media:'print'});
 const proof=await page.evaluate(()=>{
   const groups=[...document.querySelectorAll('.pagedjs_page .index-group')];
   const failures=[];const seen=[];let mixed=false;
   for(const page of document.querySelectorAll('.pagedjs_page')){
    const g=[...page.querySelectorAll('.index-group')]; if(g.length>1)mixed=true;
    let previousBottom=-Infinity;
    for(const group of g){
      const rows=[...group.querySelectorAll('.index-entry')], heading=group.querySelector('.index-letter');
      const colNode=group.querySelector('.index-columns');
      const style=getComputedStyle(colNode);
      if(style.columnCount!=='5'||style.columnFill!=='balance'||style.columnRuleStyle!=='none')failures.push('style');
      const r=rows.map(e=>({id:e.dataset.wordId,rect:e.getBoundingClientRect(),word:e.querySelector('.index-word').getBoundingClientRect(),loc:e.querySelector('.index-loc').getBoundingClientRect()}));
      seen.push(...r.map(e=>e.id));
      if(heading){
        const h=heading.getBoundingClientRect(),first=r.filter(e=>Math.abs(e.rect.left-h.left)<.3),others=r.filter(e=>Math.abs(e.rect.left-h.left)>=.3);
        if(!first.length||Math.abs(first[0].rect.width-h.width)>.3||first[0].rect.top<h.bottom-.3)failures.push('orphan/width '+heading.textContent);
        for(const x of new Set(others.map(e=>e.rect.left))){
          const top=Math.min(...others.filter(e=>e.rect.left===x).map(e=>e.rect.top));
          if(Math.abs(top-h.top)>.4)failures.push('unaligned other column '+heading.textContent);
        }
        if(h.top<previousBottom-.3)failures.push('preceding group overlap');
      }
      const physical=[...r].sort((a,b)=>a.rect.left-b.rect.left||a.rect.top-b.rect.top);
      if(physical.some((e,i)=>e.id!==r[i].id))failures.push('reading order');
      for(let i=0;i<r.length;i++){
        if(r[i].word.right>r[i].loc.left+.3)failures.push('word/loc overlap');
        if(i&&Math.abs(r[i].rect.left-r[i-1].rect.left)<.3&&r[i].rect.top<r[i-1].rect.bottom-.3)failures.push('row overlap');
      }
      if(r.length)previousBottom=Math.max(...r.map(e=>e.rect.bottom));
    }
   }
   return {failures,seen,mixed,headings:groups.flatMap(g=>g.querySelector('.index-letter')?.textContent||[]),pages:document.querySelectorAll('.pagedjs_page').length};
 });
 assert.deepEqual(proof.failures,[]);
 assert.deepEqual(proof.seen,source.map(e=>e.targetId));
 assert.deepEqual(proof.headings,['A','B','C','D','Y','その他']);
 assert.ok(proof.mixed,'next letter begins below previous tail on the same page');
 const pdf=await page.pdf({preferCSSPageSize:true,printBackground:true});
 const txt=execFileSync('pdftotext',['-layout','-','-'],{input:pdf,encoding:'utf8'});
 for(const e of source.filter(e=>e.kind==='word'))assert.equal(txt.split(e.spelling).length-1,1,e.spelling+' exactly once in real PDF');
 await page.close();
 console.log('Balanced Crossover index Paged.js: '+proof.pages+' pages, heading/first entry, physical order, all rows, other group, PDF passed.');
}finally{await browser.close();}
