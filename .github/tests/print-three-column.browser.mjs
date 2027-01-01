import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright';
const pub = new URL('../../public/', import.meta.url);
const root = 'https://crossover-print.test/';
const browser = await chromium.launch(process.env.BROWSER_EXECUTABLE ? {executablePath:process.env.BROWSER_EXECUTABLE} : {});
const html = `<!doctype html><html lang="ja"><head><meta charset="utf-8"><link rel="stylesheet" href="/viewer/style.css"></head>
<body class="is-printing-book" data-print-engine="native" data-print-page-size="a4" data-print-pagination="standard">
<main id="wordList" class="word-list view-panel is-active"><section class="section-group chapter-tone-1" data-section-key="1"><div class="section-divider">Section 1</div><div class="section-entries"></div></section></main></body></html>`;
try {
  for (const [size,fontSize,lineHeight] of [['a4',10,1.5],['b5',10,1.5],['a5',12,1.65]]) {
    const page = await browser.newPage({viewport:{width:794,height:1123}});
    await page.route(root + '**', async route => {
      const url = new URL(route.request().url());
      if (url.pathname === '/') return route.fulfill({contentType:'text/html', body:html});
      try {
        const body=await readFile(new URL(url.pathname.slice(1),pub));
        return route.fulfill({body,contentType:url.pathname.endsWith('.css')?'text/css':'text/javascript'});
      } catch { return route.fulfill({status:404,body:'not found'}); }
    });
    await page.goto(root);
    await page.emulateMedia({media:'print'});
    const result=await page.evaluate(async ({size,fontSize,lineHeight})=>{
      const {renderWordEntry}=await import('/viewer/word-entry.js');
      const {vectorizeBadges}=await import('/shared/vector-badges.js');
      const {createMemoRenderer}=await import('/shared/markup.js');
      const {prepareCrossoverThreeColumn,installCrossoverChapterMarginRule,ensurePrintLayoutControl}=await import('/viewer/print-three-column.js');
      const controls = document.createElement('div');
      controls.innerHTML='<label for="printPagination">改ページ</label><select id="printPagination"><option>標準</option></select>';
      document.body.append(controls);
      const control=ensurePrintLayoutControl(document);
      const controlProof={options:[...control.options].map(x=>x.value),idempotent:ensurePrintLayoutControl(document)===control,labels:controls.querySelectorAll('label[for="printLayout"]').length};
      controls.remove();
      const resolve=(head)=>head==='target'?{found:true,id:'target',no:42}:{found:false};
      const context={resolveRef:resolve,resolveHeadwordRef:resolve,renderNotesMarkup:createMemoRenderer({resolve}),origin:location.origin,listId:"crossover-v3"};
      const word=(no,spelling,extra={})=>({
        id:'fixture-'+no,seqNo:String(no),spelling,pronunciation:'/teɪk/',
        tags:{oxford5000:'B1',eiken:'準1級'},usageCaution:true,polysemousCaution:true,accentCaution:true,
        senses:[{pos:'他',meaning:'語義'+no,isPrimary:true},{pos:'他',meaning:'第二の意味'+no},{pos:'名',meaning:'名詞の意味'+no}],
        examples:[{type:'phrase',sentence:'phrase '+no,translation:'和訳 '+no},{type:'phrase',sentence:'long example '+no+' with a particularly long expression',translation:'長い和訳 '+no}],
        derivatives:[{word:'derived'+no,pos:'名',meaning:'派生語'+no}],notes:'通常語 target は自動リンクしない。[bold]明示[/bold] [ref headword="target" /] [ipa]teɪk[/ipa]',
        ...extra
      });
      const fixture=[
        word(999,'short'),
        word(1000,'supercalifragilisticexpialidocious',{tags:{oxford5000:'C1',eiken_estimate:'1級'},examples:Array.from({length:12},(_,i)=>({type:'phrase',sentence:'long phrase number '+i+' in a complex sample using a long sentence',translation:'長いフレーズの訳文です '+i}))}),
        word(2999,'empty',{tags:{oxford5000:'B2',eiken_estimate:'準1級'},senses:[],examples:[],derivatives:[],notes:null,pronunciation:null}),
        word(3000,'final',{illustration:{url:'/mcp-viewer/api/illustrations/final/00000000-0000-0000-0000-000000000000.png',meaning:'fixture'}})
      ];
      const root=document.getElementById('wordList');
      root.querySelector('.section-entries').innerHTML=fixture.map(w=>renderWordEntry(w,context)).join('');
      vectorizeBadges(root);
      for(const img of root.querySelectorAll('img')){
        img.src='data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><rect width="100" height="100" fill="lightblue"/></svg>');
        img.removeAttribute('data-illustration-src');img.closest('figure').classList.remove('is-loading');
      }
      const signature=()=>[...root.querySelectorAll('.entry')].map(e=>({
        no:e.querySelector('.entry-no')?.textContent,head:e.querySelector('.headword')?.textContent,
        senses:[...e.querySelectorAll('.sense-line')].map(n=>n.textContent),
        phrases:[...e.querySelectorAll('.example-line')].map(n=>n.textContent),
        notes:[...e.querySelectorAll('.notes-block')].map(n=>n.textContent),
        refs:[...e.querySelectorAll('a.ref')].map(n=>[n.textContent,n.dataset.wordId]),
        imgs:[...e.querySelectorAll('img')].map(n=>n.src),
        labels:[...e.querySelectorAll('[data-vector-badge-version]')].map(n=>n.getAttribute('aria-label')).sort()
      }));
      const before=signature();
      const beforeMarkup=root.querySelector('.notes-memo .notes-content')?.innerHTML;
      prepareCrossoverThreeColumn(root);
      prepareCrossoverThreeColumn(root); // idempotent
      document.body.dataset.printPageSize=size;
      document.documentElement.style.setProperty('--print-font-size',fontSize+'pt');
      document.documentElement.style.setProperty('--print-line-height',lineHeight);
      installCrossoverChapterMarginRule(document,size,{a4:'210mm 297mm',b5:'182mm 257mm',a5:'148mm 210mm'},{name:'Chapter 6',subtitle:'医学語彙'},[{name:'Section 149'},{name:'Section 150'}],'#123b63');
      await document.fonts.ready;
      await Promise.all([...root.querySelectorAll('img')].map(x=>x.decode()));
      const after=signature();
      const rows=[...root.querySelectorAll('.entry')].map(e=>{
        const cols=[...e.querySelectorAll(':scope > div')];
        const width=e.getBoundingClientRect().width;
        const number=e.querySelector('.entry-no');
        return {no:e.dataset.no,ratios:cols.map(c=>c.getBoundingClientRect().width/width),overflow:cols.some(c=>c.scrollWidth>c.clientWidth+2),numberOverflow:number.scrollWidth>number.clientWidth+1,parity:e.dataset.printParity,badgeCount:e.querySelectorAll('.cv-print-badges .vector-pill-badge').length};
      });
      return {controlProof,before,after,rows,beforeMarkup,afterMarkup:root.querySelector('.notes-memo .notes-content')?.innerHTML,
        badges:root.querySelectorAll('.vector-badge svg [data-badge-outlines]').length,
        circles:root.querySelectorAll('.vector-sense-number svg circle').length,
        headers:document.querySelector('#crossoverChapterMarginStyle').textContent,
        duplicateIds:root.querySelectorAll('.entry-no').length,
        figureCount:root.querySelectorAll('.entry-illustration img').length};
    },{size,fontSize,lineHeight});
    assert.deepEqual(result.controlProof,{options:['three','vertical'],idempotent:true,labels:1});
    assert.deepEqual(result.after,result.before,'all fields, explicit ref, illustration and labels are preserved');
    assert.ok(result.after.every(e=>e.labels.includes('強勢')&&(e.labels.includes('英凖1')||e.labels.includes('英1'))&&!e.labels.includes('アクセント')),'print retains the two-character strong-stress label');
    assert.equal(result.beforeMarkup,result.afterMarkup);
    assert.equal(result.duplicateIds,4);
    assert.equal(result.figureCount,1);
    assert.ok(result.badges>0 && result.circles>0);
    assert.ok(result.headers.includes('Chapter 6')&&result.headers.includes('Section 149–150'));
    for(const row of result.rows){
      assert.deepEqual(row.ratios.map(x=>Math.round(x*100)),[30,30,40]);
      assert.equal(row.overflow,false,'no column overflow '+row.no);
      assert.equal(row.numberOverflow,false,'no number clipping '+row.no);
      assert.equal(row.parity,Number(row.no)%2?'odd':'even');
      assert.equal(row.badgeCount,5);
    }
    const pdf=await page.pdf({preferCSSPageSize:true,printBackground:true});
    assert.equal(pdf.subarray(0,5).toString(),'%PDF-');
    console.log('Crossover 3-column',size,fontSize,lineHeight,'passed');
    await page.close();
  }
} finally { await browser.close(); }
