import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const root='https://crossover-front.test/';
const pub=new URL('../../public/',import.meta.url);
const html=await readFile(new URL('index.html',pub),'utf8');
const extract=id=>html.match(new RegExp(`<section id="${id}"[\\s\\S]*?<\\/section>`))[0];
const fixture=`<!doctype html><html lang="ja" data-theme="light"><head><meta charset="utf-8"><link rel="stylesheet" href="/viewer/style.css"></head><body>${extract('bookStructure')}${extract('bookBadges')}</body></html>`;
const browser=await chromium.launch(process.env.BROWSER_EXECUTABLE?{executablePath:process.env.BROWSER_EXECUTABLE}:{});
try {
  for(const {media,width} of [{media:'screen',width:390},{media:'screen',width:1100},{media:'print',width:794}]){
    const page=await browser.newPage({viewport:{width,height:1200}});
    await page.route(root+'**',async r=>{
      const path=new URL(r.request().url()).pathname;
      if(path==='/')return r.fulfill({contentType:'text/html',body:fixture});
      try{return r.fulfill({body:await readFile(new URL(path.slice(1),pub)),contentType:path.endsWith('.css')?'text/css':'text/javascript'});}
      catch{return r.fulfill({status:404,body:'not found'});}
    });
    await page.emulateMedia({media});await page.goto(root);
    const result=await page.evaluate(async media=>{
      const {vectorizeBadges}=await import('/shared/vector-badges.js');
      for(const panel of document.querySelectorAll('.view-panel'))panel.classList.add('is-active');
      if(media==='print'){
        document.body.classList.add('is-printing-book');document.body.dataset.printPageSize='a4';
        document.documentElement.style.setProperty('--print-font-size','10pt');document.documentElement.style.setProperty('--print-line-height','1.5');
      }
      vectorizeBadges(document.body);await document.fonts.ready;
      const center=r=>(r.top+r.bottom)/2;
      const textInkBox=el=>{
        const boxes=[];const w=document.createTreeWalker(el,NodeFilter.SHOW_TEXT);
        while(w.nextNode()){
          const node=w.currentNode;if(!node.textContent.trim())continue;
          const range=document.createRange();range.selectNodeContents(node);boxes.push(...range.getClientRects());
        }
        return {top:Math.min(...boxes.map(r=>r.top)),bottom:Math.max(...boxes.map(r=>r.bottom))};
      };
      const pair=(badge,desc)=>{
        const svg=badge.querySelector('svg')||badge;const a=svg.getBoundingClientRect(),b=desc.getBoundingClientRect(),ink=textInkBox(desc);
        return {label:badge.getAttribute('aria-label')||badge.textContent,svg:!!badge.querySelector('svg'),delta:center(a)-center(b),inkDelta:center(a)-center(ink),inside:a.height>0&&b.height>0};
      };
      const cautions=[...document.querySelectorAll('#bookBadges .cv-guide-cautions article')].map(e=>pair(e.firstElementChild,e.lastElementChild));
      const marks=[...document.querySelectorAll('#bookBadges .cv-guide-mark-item')].map(e=>pair(e.firstElementChild,e.lastElementChild));
      const grades=[...document.querySelectorAll('#bookBadges .cv-guide-grade-row .badge-eiken')].map(e=>({grade:e.dataset.eikenGrade,svg:!!e.querySelector('svg'),color:getComputedStyle(e).color}));
      return {cautions,marks,grades,chapters:document.querySelectorAll('#bookStructure .cv-guide-chapters article').length,overflows:[...document.querySelectorAll('#bookStructure .cv-guide-chapters article,#bookBadges .cv-guide-cautions article,#bookBadges .cv-guide-mark-item')].filter(e=>e.scrollWidth>e.clientWidth+1).map(e=>e.textContent)};
    },media);
    assert.equal(result.chapters,6);assert.equal(result.cautions.length,7);assert.equal(result.marks.length,14);
    assert.deepEqual(result.grades.map(x=>x.grade),['準2級','2級','準1級','1級']);
    assert.ok(result.cautions.every(x=>x.svg));assert.deepEqual(result.cautions.map(x=>x.label),["能格","綴り","発音","強勢","多義","活用","語法"]);
    assert.ok(result.grades.every(x=>x.svg));assert.equal(new Set(result.grades.map(x=>x.color)).size,4);
    for(const row of [...result.cautions,...result.marks]){
      assert.ok(row.inside,JSON.stringify({media,width,row}));assert.ok(Math.abs(row.delta)<.55,JSON.stringify({media,width,row}));
      assert.ok(Math.abs(row.inkDelta)<2,JSON.stringify({media,width,row}));
    }
    assert.deepEqual(result.overflows,[]);console.log('Front guide',media,width,'max badge/ink delta',Math.max(...[...result.cautions,...result.marks].map(r=>Math.abs(r.inkDelta))).toFixed(3));
    await page.close();
  }
} finally{await browser.close();}
