import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { chromium } from 'playwright';

const require=createRequire(import.meta.url);
const pagedPath=process.env.PAGED_JS_PATH || resolve(dirname(require.resolve('pagedjs')), '../dist/paged.polyfill.js');
const pub = new URL('../../public/', import.meta.url);
const url = 'https://crossover-label-keep.test/';
const browser = await chromium.launch(process.env.BROWSER_EXECUTABLE ? {executablePath:process.env.BROWSER_EXECUTABLE} : {});
const html = '<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="/viewer/style.css"></head><body class="is-printing-book" data-print-engine="native" data-print-part="chapter" data-print-page-size="a4" data-print-pagination="standard"><main id="wordList" class="word-list view-panel is-active"></main></body></html>';

try {
  for (const size of ['a4','b5','a5']) for (const mode of ['standard','section']) {
    const page = await browser.newPage({viewport:{width:794,height:1123}});
    await page.route(url+'**',async route=>{
      const pathname=new URL(route.request().url()).pathname;
      if(pathname==='/')return route.fulfill({contentType:'text/html',body:html});
      try {return route.fulfill({contentType:pathname.endsWith('.css')?'text/css':'text/javascript',body:await readFile(new URL(pathname.slice(1),pub))});}
      catch{return route.fulfill({status:404,body:'not found'});}
    });
    await page.goto(url);
    await page.emulateMedia({media:'print'});
    const result=await page.evaluate(async ({size,mode})=>{
      const {renderWordEntry}=await import('/viewer/word-entry.js');
      const {createMemoRenderer}=await import('/shared/markup.js');
      const {vectorizeBadges}=await import('/shared/vector-badges.js');
      const {prepareCrossoverThreeColumn,distributeCrossoverPrintPhrases}=await import('/viewer/print-three-column.js');
      const root=document.getElementById('wordList');
      document.body.dataset.printPageSize=size;
      document.body.dataset.printPagination=mode;
      const [width,height]={a4:[210,297],b5:[182,257],a5:[148,210]}[size];
      const usable=(height-26)*96/25.4;
      root.style.width=(width-24)+'mm';
      const resolve=()=>({found:true,id:'target',no:42});
      const ctx={resolveRef:resolve,resolveHeadwordRef:resolve,renderNotesMarkup:createMemoRenderer({resolve}),origin:location.origin,listId:'crossover-v3'};
      const word=(id,no,extra={})=>renderWordEntry({id,seqNo:String(no),spelling:id,pronunciation:'/sæmpəl/',tags:{eiken:'2級'},usageCaution:true,
        senses:[{pos:'名',meaning:'標本',isPrimary:true}],notes:'[bold]重要[/bold] [ref]target[/ref]',
        examples:[{type:'phrase',sentence:'sample phrase',translation:'実例'}],...extra},ctx);
      const label=id=>'<div class="label-divider" data-label-test="'+id+'"><span class="label-title">'+id+'</span></div>';
      const section=(heading,contents)=>'<section class="section-group chapter-tone-1">'+heading+'<div class="section-entries">'+contents+'</div></section>';
      root.innerHTML=section('<div class="section-divider">Section One</div>',label('first')+word('firstword',1)+word('secondword',2)+label('middle')+word('middleword',3)+label('last')+word('lastword',4))+
        section('<div class="print-heading-stack"><div class="group-divider">Group Two</div><div class="section-divider">Section Two</div></div>',label('stackfirst')+word('stackword',5))+
        section('<div class="section-divider">Section Three</div>',label('noentry')+label('beforeword')+word('thirdword',6)+label('')+word('nocaption',9)+label('trailing'))+
        section('<div class="section-divider">Section Four</div>',label('oversize')+word('oversizeword',7)+label('pairtoo tall')+word('pairword',8));
      vectorizeBadges(root);
      const beforeNonPrint=root.innerHTML;
      distributeCrossoverPrintPhrases(root,size);
      if(root.innerHTML!==beforeNonPrint)throw Error('ordinary reader mutated');
      prepareCrossoverThreeColumn(root);
      root.querySelector('[data-word-id="oversizeword"]').style.minHeight=(usable+20)+'px';
      root.querySelector('[data-word-id="pairword"]').style.minHeight=(usable-10)+'px';
      await document.fonts.ready;
      const nodes=[...root.querySelectorAll('.label-divider,.entry[data-word-id]')];
      const nodeSignature=()=>nodes.map(n=>({html:n.innerHTML,text:n.textContent,id:n.dataset.wordId||n.dataset.labelTest,refs:[...n.querySelectorAll('a.ref')].map(r=>[r.dataset.wordId,r.textContent])}));
      const geometry=()=>nodes.map(n=>{
        const r=n.getBoundingClientRect(),c=getComputedStyle(n);
        return {rect:[r.x,r.y,r.width,r.height],style:[c.marginTop,c.marginBottom,c.marginLeft,c.marginRight,c.paddingTop,c.paddingBottom,c.paddingLeft,c.paddingRight,c.minHeight,c.borderTopWidth,c.borderBottomWidth]};
      });
      const before=nodeSignature(),geometryBefore=geometry();
      distributeCrossoverPrintPhrases(root,size);
      const groups=()=>[...root.querySelectorAll('.cv-print-label-entry-keep')].map(g=>({label:g.firstElementChild.dataset.labelTest,word:g.lastElementChild.dataset.wordId,count:g.childElementCount,keep:getComputedStyle(g).breakInside}));
      const after=nodeSignature(),geometryAfter=geometry(),groupOne=groups();
      distributeCrossoverPrintPhrases(root,size);
      const groupTwo=groups(),geometryRepeat=geometry();
      const oversize=root.querySelector('[data-word-id="oversizeword"]'),pair=root.querySelector('[data-word-id="pairword"]');
      const fallback={oversize:oversize.classList.contains('cv-print-entry-oversize'),oversizeKeep:getComputedStyle(oversize).breakInside,pairOversize:pair.classList.contains('cv-print-entry-oversize'),pairParent:pair.parentElement.className};
      const stillSame=nodes.every(n=>n.isConnected);
      const inlineStyle=root.getAttribute('style');
      // Resize preparation restores siblings and remeasures instead of nesting.
      distributeCrossoverPrintPhrases(root,'a5');
      distributeCrossoverPrintPhrases(root,size);
      const resized=groups(),styleRestored=root.getAttribute('style')===inlineStyle;
      // Real native PDF page boundary. The remaining paper fits the label
      // alone but not the first word; its own row also contains all fields.
      root.classList.remove('print-three-column');
      root.innerHTML=section('<div class="section-divider">Section Boundary</div>',
        '<div id="prior">Previous content</div>'+label('LABELBOUNDARY')+word('fowl',11));
      prepareCrossoverThreeColumn(root);
      const prior=root.querySelector('#prior');
      const offset=prior.getBoundingClientRect().top-root.getBoundingClientRect().top;
      prior.style.height=(usable-offset-32)+'px';
      distributeCrossoverPrintPhrases(root,size);
      window.redistributeLabelTest=()=>distributeCrossoverPrintPhrases(root,size);
      return {before,after,geometryBefore,geometryAfter,geometryRepeat,groupOne,groupTwo,fallback,stillSame,resized,styleRestored,
        boundaryWrapped:root.querySelector('.cv-print-label-entry-keep')?.firstElementChild.dataset.labelTest==='LABELBOUNDARY'};
    },{size,mode});
    assert.deepEqual(result.after,result.before,'preserve exact original rendered nodes, markup and references');
    assert.ok(result.stillSame&&result.styleRestored);
    assert.deepEqual(result.groupOne.map(x=>x.label),['first','middle','last','stackfirst','beforeword']);
    assert.ok(result.groupOne.every(x=>x.count===2&&x.keep==='avoid'));
    assert.deepEqual(result.groupTwo,result.groupOne,'repeat produces the same groups, not nested wrappers');
    assert.deepEqual(result.resized,result.groupOne,'resize remeasures and restores correct grouping');
    assert.equal(result.fallback.oversize,true);
    assert.equal(result.fallback.oversizeKeep,'auto');
    assert.equal(result.fallback.pairOversize,false,'word alone fits but combined label does not');
    assert.equal(result.fallback.pairParent,'section-entries','oversized pair must remain unwrapped');
    for(let i=0;i<result.geometryBefore.length;i++){
      // Existing oversize class changes break flags only, not row geometry.
      assert.deepEqual(result.geometryAfter[i].style,result.geometryBefore[i].style, 'preserve label margins/padding and final dashed border');
      assert.ok(result.geometryBefore[i].rect.every((v,k)=>Math.abs(v-result.geometryAfter[i].rect[k])<.12),'preserve continuous layout rectangles '+i);
      assert.ok(result.geometryAfter[i].rect.every((v,k)=>Math.abs(v-result.geometryRepeat[i].rect[k])<.12),'repeat geometry stable '+i);
    }
    assert.equal(result.boundaryWrapped,true);
    await page.emulateMedia({media:'screen'});
    const screen=await page.evaluate(()=>{
      const root=document.getElementById('wordList');
      const media=()=>[...document.styleSheets].flatMap(s=>{try{return [...s.cssRules].filter(r=>r.media).map(r=>r.media.mediaText)}catch{return []}});
      const before=media(),style=root.getAttribute('style');
      window.redistributeLabelTest();
      return {wrapper:root.querySelector('.cv-print-label-entry-keep')?.firstElementChild.dataset.labelTest,style:style===root.getAttribute('style'),media:JSON.stringify(before)===JSON.stringify(media())};
    });
    assert.deepEqual(screen,{wrapper:'LABELBOUNDARY',style:true,media:true},'real print initiation under screen media restores all styles');
    await page.emulateMedia({media:'print'});
    const pdf=await page.pdf({preferCSSPageSize:true,printBackground:true});
    const pages=execFileSync('pdftotext',['-layout','-','-'],{input:pdf,encoding:'utf8'}).split('\f').map(t=>t.replace(/\s/g,''));
    const labelPage=pages.findIndex(t=>t.includes('LABELBOUNDARY'));
    const wordPage=pages.findIndex(t=>t.includes('fowl'));
    assert.ok(labelPage>=0&&wordPage>=0,'both native PDF markers are present: '+JSON.stringify(pages));
    assert.equal(labelPage,wordPage,'label and first word share actual native PDF page');
    assert.equal(pages.filter(p=>p.includes('fowl')).length,1,'first word not duplicated');
    assert.equal(pages.filter(p=>p.includes('LABELBOUNDARY')).length,1,'label not duplicated');
    console.log('Native label keep',size,mode,'passed',labelPage+1);
    if(size==='b5'&&mode==='standard'){
      // Full-book experimental paged route still consumes the same grouped
      // print DOM. Its own page fragments must retain this pair as well.
      await page.emulateMedia({media:'screen'});
      await page.evaluate(()=>{window.PagedConfig={auto:false};document.body.dataset.printEngine='paged';});
      await page.addScriptTag({path:pagedPath});
      await page.evaluate(()=>window.PagedPolyfill.preview());
      const pairPages=await page.locator('.pagedjs_page').evaluateAll(ps=>ps.map(p=>({
        label:!!p.querySelector('[data-label-test="LABELBOUNDARY"]'),word:!!p.querySelector('[data-word-id="fowl"]')
      })));
      assert.equal(pairPages.filter(p=>p.label).length,1);
      assert.equal(pairPages.filter(p=>p.word).length,1);
      assert.ok(pairPages.some(p=>p.label&&p.word),'Paged.js also keeps the pair together');
      console.log('Paged.js B5 label keep passed');
    }
    await page.close();
  }
} finally {await browser.close();}
