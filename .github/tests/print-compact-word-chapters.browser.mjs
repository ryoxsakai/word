import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
const require=createRequire(import.meta.url);
const pagedPath=process.env.PAGED_JS_PATH || resolve(dirname(require.resolve('pagedjs')), '../dist/paged.polyfill.js');
const pub=new URL('../../public/',import.meta.url);
const fallback=process.env.LOCAL_TEST_PUBLIC;
const url='https://crossover-compact.test/';
const browser=await chromium.launch(process.env.BROWSER_EXECUTABLE ? {executablePath:process.env.BROWSER_EXECUTABLE,args:['--no-sandbox']} : {});
try {
  for (const size of ['a4','b5','a5']) {
    const page=await browser.newPage({viewport:{width:794,height:1123}});
    await page.route(url+'**',async route=>{
      const pathname=new URL(route.request().url()).pathname;
      if(pathname==='/')return route.fulfill({contentType:'text/html',body:'<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="/viewer/style.css"></head><body class="is-printing-book" data-print-engine="native" data-print-part="all" data-print-page-size="'+size+'" data-print-pagination="standard"><main id="wordList" class="word-list view-panel is-active"></main></body></html>'});
      if(pathname==='/example.svg')return route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="#ddcb85"/></svg>'});
      let body;
      try{body=await readFile(new URL(pathname.slice(1),pub));}
      catch{if(fallback)try{body=await readFile(fallback+pathname);}catch{}}
      return body?route.fulfill({contentType:pathname.endsWith('.css')?'text/css':'text/javascript',body}):route.fulfill({status:404,body:'not found'});
    });
    await page.goto(url);await page.emulateMedia({media:'print'});
    const actual=await page.evaluate(async size=>{
      const {renderWordEntry}=await import('/viewer/word-entry.js');
      const {createMemoRenderer}=await import('/shared/markup.js');
      const {vectorizeBadges}=await import('/shared/vector-badges.js');
      const {prepareCrossoverThreeColumn,distributeCrossoverPrintPhrases}=await import('/viewer/print-three-column.js');
      const root=document.getElementById('wordList');const resolve=()=>({found:true,id:'target',no:42});
      const ctx={resolveRef:resolve,resolveHeadwordRef:resolve,renderNotesMarkup:createMemoRenderer({resolve}),origin:location.origin,listId:'crossover-v3'};
      const word=n=>renderWordEntry({id:'proof'+n,seqNo:String(n),spelling:'proof'+n,pronunciation:'/sæmpəl/',tags:{eiken:'2級'},usageCaution:true,
        senses:[{pos:'名',meaning:'標本'+n,isPrimary:true}],notes:'[bold]MEMOTEXT'+n+'[/bold] [ref]target[/ref]',
        examples:[{type:'phrase',sentence:'PHRASETEXT'+n,translation:'実例'}],illustration:{url:'/example.svg'}},ctx);
      const section=(key,tone,name,ns,band)=>'<section class="section-group chapter-tone-'+tone+'" data-chapter-key="'+key+'">'+
        (band?'<div class="chapter-divider">Chapter '+tone+'</div>':'')+
        '<div class="section-divider">'+name+'</div><div class="section-entries"><div class="label-divider"><span>'+name+'LABEL</span></div>'+ns.map(word).join('')+'</div></section>';
      root.innerHTML=section('12',1,'NORMAL',[1,2],true)+section('18',5,'COMPACTONE',Array.from({length:16},(_,i)=>1841+i),true)+
        section('18',5,'COMPACTTWO',Array.from({length:16},(_,i)=>1857+i),false)+section('17',6,'COMPACTTHREE',Array.from({length:16},(_,i)=>2761+i),true);
      vectorizeBadges(root);
      const original=root.innerHTML;
      // Existing compact/section pagination uses the legacy three-column
      // layout, even for chapters whose standard print is the two-column C.
      for (const mode of ['compact','section']) {
        document.body.dataset.printPagination=mode;
        prepareCrossoverThreeColumn(root);
        if(root.querySelector('.cv-print-compact-entry,.cv-print-compact-chapter')||
           [...root.querySelectorAll('.cv-print-phrases')].some(x=>getComputedStyle(x).display==='none'))throw Error('Nonstandard pagination changed: '+mode);
        root.innerHTML=original;root.classList.remove('print-three-column');
      }
      document.body.dataset.printPagination='standard';
      const initial=[...root.querySelectorAll('.entry[data-word-id]')];
      const fields=initial.map(n=>[...n.querySelectorAll('.sense-line,.example-line,.entry-notes,.entry-head,.entry-illustration')]);
      prepareCrossoverThreeColumn(root);await document.fonts.ready;
      distributeCrossoverPrintPhrases(root,size);distributeCrossoverPrintPhrases(root,size);
      const entries=[...root.querySelectorAll('.entry[data-word-id]')];
      const groups=[...root.querySelectorAll('.cv-print-compact-chapter')];
      return {order:entries.map(n=>n.dataset.wordId),sameNodes:entries.every((n,i)=>n===initial[i]&&fields[i].every(f=>f.isConnected&&n.contains(f))),
        compact:entries.filter(n=>n.classList.contains('cv-print-compact-entry')).length,
        normalVisible:entries.slice(0,2).every(n=>getComputedStyle(n.querySelector('.cv-print-phrases')).display!=='none'),
        compactHidden:entries.slice(2).every(n=>getComputedStyle(n.querySelector('.cv-print-phrases')).display==='none'&&n.querySelector('.example-line')),
        groups:groups.map(g=>({key:g.dataset.chapterKey,columns:getComputedStyle(g.querySelector('.cv-print-compact-columns')).columnCount,band:!!g.querySelector(':scope > .chapter-divider')})),
        keeps:[...root.querySelectorAll('.cv-print-compact-heading-keep')].map(n=>({heading:!!n.querySelector('.section-divider'),word:n.querySelector('.entry')?.dataset.wordId,avoid:getComputedStyle(n).breakInside})),
        oversize:entries.filter(n=>n.classList.contains('cv-print-entry-oversize')).length};
    },size);
    assert.equal(actual.order.length,50);assert.equal(actual.compact,48);
    assert.ok(actual.sameNodes&&actual.normalVisible&&actual.compactHidden);
    assert.deepEqual(actual.groups,[{key:'18',columns:'2',band:true},{key:'17',columns:'2',band:true}]);
    assert.ok(actual.keeps.length===3&&actual.keeps.every(x=>x.heading&&x.word&&x.avoid==='avoid'));
    assert.equal(actual.oversize,0);
    const pdf=await page.pdf({preferCSSPageSize:true,printBackground:true});
    const pages=execFileSync('pdftotext',['-layout','-','-'],{input:pdf,encoding:'utf8'}).split('\f').map(t=>t.replace(/\s/g,''));
    for(const id of actual.order){
      const n=id.slice(5),hits=pages.filter(p=>new RegExp(id+'(?!\\d)').test(p));
      assert.equal(hits.length,1,'exact word page '+id);assert.ok(hits[0].includes('MEMOTEXT'+n),'memo same word page '+id);
      assert.equal(pages.some(p=>new RegExp('PHRASETEXT'+n+'(?!\\d)').test(p)),Number(n)<1841,'only compact phrases hidden '+id);
    }
    for(const [marker,id] of [['COMPACTONE','proof1841'],['COMPACTTWO','proof1857'],['COMPACTTHREE','proof2761']]){
      assert.equal(pages.findIndex(p=>p.includes(marker)),pages.findIndex(p=>p.includes(id)), 'heading keep '+marker);
    }
    if (size==='a4') {
      await page.evaluate(()=>{window.PagedConfig={auto:false};document.body.dataset.printEngine='paged';document.body.dataset.printPart='all-paged';});
      await page.addScriptTag({path:pagedPath});await page.evaluate(()=>window.PagedPolyfill.preview());
      const paged=await page.evaluate(()=>[...document.querySelectorAll('.pagedjs_page .entry[data-word-id]')].map(e=>{
        const r=e.getBoundingClientRect(),a=e.closest('.pagedjs_page').querySelector('.pagedjs_area').getBoundingClientRect();
        return {id:e.dataset.wordId,inside:r.x>=a.x-1&&r.right<=a.right+1&&r.y>=a.y-1&&r.bottom<=a.bottom+1};
      }));
      assert.deepEqual(paged.map(e=>e.id),actual.order);
      assert.ok(paged.every(e=>e.inside),'all-paged rows must remain within page area');
      const pdf2=await page.pdf({preferCSSPageSize:true,printBackground:true});
      const pages2=execFileSync('pdftotext',['-layout','-','-'],{input:pdf2,encoding:'utf8'}).split('\f').map(t=>t.replace(/\s/g,''));
      for(const id of actual.order){
        const n=id.slice(5),hits=pages2.filter(p=>new RegExp(id+'(?!\\d)').test(p));
        assert.equal(hits.length,1,'all-paged word exactly once '+id);assert.ok(hits[0].includes('MEMOTEXT'+n));
        assert.equal(pages2.some(p=>new RegExp('PHRASETEXT'+n+'(?!\\d)').test(p)),Number(n)<1841,'all-paged only compact phrases hidden '+id);
      }
    }
    await page.close();console.log('Compact chapters, retained nodes, actual native PDF',size,'passed');
  }
}finally{await browser.close();}
