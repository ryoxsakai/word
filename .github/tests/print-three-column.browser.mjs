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
  const memoPage = await browser.newPage({viewport:{width:1100,height:900}});
  await memoPage.route(root+'**', async route=>{
    const pathname=new URL(route.request().url()).pathname;
    if(pathname==='/')return route.fulfill({contentType:'text/html',body:html});
    try{return route.fulfill({body:await readFile(new URL(pathname.slice(1),pub)),contentType:pathname.endsWith('.css')?'text/css':'text/javascript'});}
    catch{return route.fulfill({status:404,body:'not found'});}
  });
  await memoPage.goto(root);
  await memoPage.evaluate(async()=>{
    const {renderWordEntry}=await import('/viewer/word-entry.js');
    const {createMemoRenderer}=await import('/shared/markup.js');
    const {vectorizeBadges}=await import('/shared/vector-badges.js');
    const resolve=()=>({found:true,id:'target',no:42});
    const ctx={resolveRef:resolve,resolveHeadwordRef:resolve,renderNotesMarkup:createMemoRenderer({resolve}),origin:location.origin,listId:'crossover-v3'};
    const word={id:'fixture',seqNo:'1',spelling:'sample',notes:'[bold]重要[/bold] [ref]target[/ref] [ipa]sæmpəl[/ipa] 「A/B」',senses:[{pos:'名',meaning:'標本'}]};
    const list=document.getElementById('wordList');
    list.innerHTML=Array.from({length:6},(_,i)=>'<section class="section-group chapter-tone-'+(i+1)+'"><div class="section-entries">'+renderWordEntry({...word,id:'memo-'+i},ctx)+'</div></section>').join('');
    list.insertAdjacentHTML('beforeend','<section class="section-group"><div class="section-entries">'+renderWordEntry({...word,id:'memo-legacy'},{...ctx,listId:'crossover'})+renderWordEntry({...word,id:'memo-editor'},{...ctx,edit:{selected:false}})+'</div></section>');
    vectorizeBadges(list);
    await document.fonts.ready;
  });
  for(const [media,colorScheme,theme] of [['screen','light','light'],['screen','dark','dark'],['screen','dark','auto'],['print','dark','dark']]){
    await memoPage.emulateMedia({media,colorScheme});
    await memoPage.evaluate(theme=>{document.documentElement.dataset.theme=theme;},theme);
    const proof=await memoPage.evaluate(()=>{
      const rgb=value=>{
        const canvas=document.createElement('canvas');canvas.width=canvas.height=1;
        const c=canvas.getContext('2d');c.fillStyle=value;c.fillRect(0,0,1,1);
        return [...c.getImageData(0,0,1,1).data].slice(0,3);
      };
      const lum=v=>v.map(x=>{x/=255;return x<=0.04045?x/12.92:Math.pow((x+0.055)/1.055,2.4)}).reduce((a,x,i)=>a+x*[.2126,.7152,.0722][i],0);
      return [...document.querySelectorAll('.notes-section-memo')].map(m=>{
        const entry=m.closest('.entry'),content=m.querySelector('.notes-content');
        const ink=rgb(getComputedStyle(content).color),number=rgb(getComputedStyle(entry.querySelector('.entry-no')).backgroundColor);
        const bg=rgb(getComputedStyle(entry.closest('.section-group')).backgroundColor);
        const left=content.getBoundingClientRect().left-m.getBoundingClientRect().left;
        return {ink,number,left,marker:m.querySelector('.notes-label')!==null,
          contrast:(Math.max(lum(ink),lum(bg))+.05)/(Math.min(lum(ink),lum(bg))+.05),
          bold:!!content.querySelector('strong'),ref:content.querySelector('a.ref')?.dataset.wordId,ipa:!!content.querySelector('.pronunciation-inline')};
      });
    });
    assert.equal(proof.length,6);
    assert.equal(new Set(proof.map(p=>JSON.stringify(p.ink))).size,6,'six inherited section swatches');
    for(const p of proof){
      assert.equal(p.marker,false);assert.ok(Math.abs(p.left)<.2);
      assert.ok(p.bold&&p.ipa&&p.ref==='target','markup stays intact');
      if(media==='print'||colorScheme==='light')assert.deepEqual(p.ink,p.number,'ink equals number background');
      else assert.ok(p.contrast>=4.5,'dark memo contrast');
    }
    assert.equal(await memoPage.locator('#word-memo-legacy .notes-label.memo-badge').count(),1);
    assert.equal(await memoPage.locator('#word-memo-editor .notes-label.memo-badge').count(),1);
  }
  await memoPage.evaluate(async()=>{
    const {renderWordEntry}=await import('/viewer/word-entry.js');
    const {createMemoRenderer}=await import('/shared/markup.js');
    const {vectorizeBadges}=await import('/shared/vector-badges.js');
    const {prepareCrossoverThreeColumn,distributeCrossoverPrintPhrases}=await import('/viewer/print-three-column.js');
    const resolve=()=>({found:false});
    const ctx={resolveRef:resolve,resolveHeadwordRef:resolve,renderNotesMarkup:createMemoRenderer({resolve}),origin:location.origin,listId:'crossover-v3'};
    const word={id:'aux-only',seqNo:'7',spelling:'sample',tags:{oxford5000:'B2',awl:'10'},senses:[{pos:'名',meaning:'標本'}]};
    document.getElementById('wordList').innerHTML='<section class="section-group"><div class="section-entries">'+renderWordEntry(word,ctx)+renderWordEntry({...word,id:'with-eiken',tags:{...word.tags,eiken_estimate:'1級'},accentCaution:true},ctx)+'</div></section>';
    const editor=document.createElement('div');
    editor.className='word-list edit-root';editor.dataset.viewPanel='list';
    editor.innerHTML=renderWordEntry({...word,id:'edit-aux'},{...ctx,edit:{selected:false}});
    document.body.append(editor);
    vectorizeBadges(document.body);
    const plain=document.getElementById('wordList');
    const unchanged=plain.innerHTML;
    distributeCrossoverPrintPhrases(plain,'a4');
    if(plain.innerHTML!==unchanged)throw Error('ordinary viewer/vertical layout was modified');
    window.prepareAuxPrint=()=>prepareCrossoverThreeColumn(plain);
  });
  for(const [media,theme] of [['screen','light'],['screen','dark'],['print','dark']]){
    await memoPage.emulateMedia({media,colorScheme:theme});
    await memoPage.evaluate(theme=>document.documentElement.dataset.theme=theme,theme);
    if(media==='print')await memoPage.evaluate(()=>window.prepareAuxPrint());
    const q=await memoPage.evaluate(()=>{
      const visible=e=>!!e&&e.getClientRects().length>0;
      const target=document.getElementById('word-aux-only'),withEiken=document.getElementById('word-with-eiken'),edit=document.getElementById('word-edit-aux');
      const auxCount=e=>[...e.querySelectorAll('.badge-cefr,.badge-awl')].filter(visible).length;
      return {target:auxCount(target),withEiken:auxCount(withEiken),editor:auxCount(edit),
        raw:target.querySelectorAll('.badge-cefr,.badge-awl').length,cefr:target.dataset.cefr,
        eiken:visible(withEiken.querySelector('.badge-eiken')),accent:visible(withEiken.querySelector('.caution-accent')),
        estimated:withEiken.dataset.eikenEstimate,blank:visible(target.querySelector('.cv-print-badges'))};
    });
    assert.deepEqual(q,{target:0,withEiken:0,editor:2,raw:2,cefr:'B2',eiken:true,accent:true,estimated:'1級',blank:false},'only auxiliary badges hidden, data/editor/other badges retained, no empty print row');
  }
  // CSS must also hide the two old cached legend cards, not their Eiken sibling.
  const legend=await memoPage.evaluate(()=>{
    const book=document.createElement('section');book.id='bookBadges';book.innerHTML='<div class="badge-detail-list"><article><span class="badge-cefr">B1</span></article><article><span class="badge-awl">AWL10</span></article><article><span class="badge-eiken">凖1級</span></article></div>';document.body.append(book);
    return [...book.querySelectorAll('article')].map(a=>getComputedStyle(a).display);
  });
  assert.deepEqual(legend.slice(0,2),['none','none']);assert.notEqual(legend[2],'none');
  await memoPage.close();
  console.log('Crossover memo marker, indentation, six number colors, dark contrast, explicit markup, and non-target variants verified.');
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
      const {prepareCrossoverThreeColumn,distributeCrossoverPrintPhrases,alignCrossoverHeadwordNumbers,installCrossoverChapterMarginRule,ensurePrintLayoutControl}=await import('/viewer/print-three-column.js');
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
        tags:{oxford5000:'B1',awl:'2',eiken:'準1級'},usageCaution:true,polysemousCaution:true,accentCaution:true,
        senses:[{pos:'他',meaning:'語義'+no,isPrimary:true},{pos:'他',meaning:'第二の意味'+no},{pos:'名',meaning:'名詞の意味'+no}],
        examples:[{type:'phrase',sentence:'phrase '+no,translation:'和訳 '+no},{type:'phrase',sentence:'long example '+no+' with a particularly long expression',translation:'長い和訳 '+no}],
        derivatives:[{word:'derived'+no,pos:'名',meaning:'派生語'+no}],notes:'通常語 target は自動リンクしない。[bold]明示[/bold] [ref headword="target" /] [ipa]teɪk[/ipa]',
        ...extra
      });
      const fixture=[
        word(999,'short'),
        word(1000,'supercalifragilisticexpialidocious',{illustration:{url:'/mcp-viewer/api/illustrations/long/00000000-0000-0000-0000-000000000000.png',meaning:'fixture'},pronunciation:'/ˌsuːpərkælɪˌfrædʒɪˌlɪstɪkˌɛkspiːælɪˈdoʊʃəs/',tags:{oxford5000:'C1',awl:'10',eiken_estimate:'1級'},examples:Array.from({length:12},(_,i)=>({type:'phrase',sentence:'long phrase number '+i+' in a complex sample using a long sentence',translation:'長いフレーズの訳文です '+i}))}),
        word(2999,'empty',{tags:{oxford5000:'B2',awl:'1',eiken_estimate:'準1級'},senses:[],examples:[],derivatives:[],notes:null,pronunciation:null}),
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
        no:e.querySelector('.entry-no')?.textContent,head:e.querySelector('.headword')?.textContent,pron:e.querySelector('.pron')?.textContent,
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
      alignCrossoverHeadwordNumbers(root,size,fontSize);
      await Promise.all([...root.querySelectorAll('img')].map(x=>x.decode()));
      window.redistributeForTest = () => distributeCrossoverPrintPhrases(root,size);
      const originalStyle=root.getAttribute('style');
      distributeCrossoverPrintPhrases(root,size);
      distributeCrossoverPrintPhrases(root,size); // repeat is idempotent
      const after=signature();
      const distribution=[...root.querySelectorAll('.entry')].map(e=>{
        const tail=e.querySelector('.cv-print-phrase-continuation'),detail=e.querySelector('.cv-print-detail-content');
        const detailImage=detail?.querySelector('img');
        const first=e.querySelector('.phrase-first');
        return {no:e.dataset.no,moved:tail?.querySelectorAll('.example-line').length||0,
          above:!tail||tail.getBoundingClientRect().bottom<=detail.getBoundingClientRect().top,
          divider:tail?getComputedStyle(tail).borderBottomWidth:null,
          firstBorder:first?getComputedStyle(first).borderColor:null,
          firstFill:first?getComputedStyle(first).backgroundColor:null,
          keep:getComputedStyle(e).breakInside,oversize:e.classList.contains('cv-print-entry-oversize'),
          imageBelow:!detailImage||detailImage.getBoundingClientRect().top>=tail.getBoundingClientRect().bottom};
      });
      if(root.getAttribute('style')!==originalStyle)throw Error('print-measurement inline style leaked '+JSON.stringify([originalStyle,root.getAttribute('style')]));
      const memos=[...root.querySelectorAll('.notes-section-memo')].map(m=>{
        const c=m.querySelector('.notes-content'),badge=m.closest('.entry').querySelector('.entry-no');
        return {marker:m.querySelector('.notes-label')!==null,padding:getComputedStyle(m).paddingLeft,
          memo:getComputedStyle(c).color,number:getComputedStyle(badge).backgroundColor};
      });
      const rows=[...root.querySelectorAll('.entry')].map(e=>{
        const cols=[...e.querySelectorAll(':scope > div')];
        const width=e.getBoundingClientRect().width;
        const number=e.querySelector('.entry-no');
        const head=e.querySelector('.headword'),pron=e.querySelector('.entry-head > .pron'),header=head.parentElement;
        const probe=node=>{const marker=document.createElement('span');marker.style.cssText='display:inline-block;width:0;height:0;vertical-align:baseline;';node.prepend(marker);return marker;};
        const nMarker=probe(number.querySelector('.cv-print-number-text')),hMarker=probe(head);
        const shift=parseFloat(number.style.getPropertyValue('--cv-print-number-center-y'));
        const nb=nMarker.getBoundingClientRect().bottom,hb=hMarker.getBoundingClientRect().bottom;
        const baselineDelta=Math.abs(nb-hb-shift);
        nMarker.remove();hMarker.remove();
        const ctx=document.createElement('canvas').getContext('2d');
        const ink=(n,text)=>{const cs=getComputedStyle(n);ctx.font=cs.fontWeight+' '+cs.fontSize+' '+cs.fontFamily;const m=ctx.measureText(text);return (m.actualBoundingBoxDescent-m.actualBoundingBoxAscent)/2;};
        const opticalDelta=Math.abs(nb+ink(number,number.textContent)-hb-ink(head,head.textContent));
        const headBox=head.getBoundingClientRect(),pronBox=pron?.getBoundingClientRect();
        const ipa=pron?{gap:pronBox.top-headBox.bottom,left:pronBox.left-headBox.left,fontRem:parseFloat(getComputedStyle(pron).fontSize)/parseFloat(getComputedStyle(document.documentElement).fontSize),rowGap:parseFloat(getComputedStyle(header).rowGap),overflow:pron.scrollWidth>pron.clientWidth+2}:null;
        return {ipa,baselineDelta,opticalDelta,shift,no:e.dataset.no,ratios:cols.map(c=>c.getBoundingClientRect().width/width),overflow:cols.some(c=>c.scrollWidth>c.clientWidth+2),numberOverflow:number.scrollWidth>number.clientWidth+1,parity:e.dataset.printParity,badgeCount:[...e.querySelectorAll('.cv-print-badges .vector-pill-badge')].filter(b=>b.getClientRects().length).length,auxCount:e.querySelectorAll('.cv-print-badges :is(.badge-cefr,.badge-awl)').length};
      });
      return {controlProof,before,after,rows,memos,distribution,beforeMarkup,afterMarkup:root.querySelector('.notes-memo .notes-content')?.innerHTML,
        badges:root.querySelectorAll('.vector-badge svg [data-badge-outlines]').length,
        circles:root.querySelectorAll('.vector-sense-number svg circle').length,
        headers:document.querySelector('#crossoverChapterMarginStyle').textContent,
        duplicateIds:root.querySelectorAll('.entry-no').length,
        figureCount:root.querySelectorAll('.entry-illustration img').length};
    },{size,fontSize,lineHeight});
    assert.deepEqual(result.controlProof,{options:['three','vertical'],idempotent:true,labels:1});
    assert.deepEqual(result.after,result.before,'all fields, explicit ref, illustration and labels are preserved');
    assert.ok(result.after.every(e=>e.labels.includes('強勢')&&(e.labels.includes('凖1級')||e.labels.includes('1級'))&&!e.labels.includes('アクセント')),'print retains the two-character strong-stress label');
    assert.equal(result.beforeMarkup,result.afterMarkup);
    const long=result.distribution.find(x=>x.no==='1000');
    assert.ok(long.moved>0&&long.moved<=6,'long phrase list moved only a suffix');
    for(const row of result.distribution){
      if(row.no==='2999')assert.equal(row.moved,0,'empty list remains in middle');
      else if(row.no!=='1000')assert.ok(row.moved<=1,'two-phrase lists move at most one');
      assert.ok(row.above&&row.imageBelow,'right continuation above intact details');
      if(row.moved)assert.equal(row.divider,'0px','no horizontal separator');
      assert.equal(row.keep,row.oversize?'auto':'avoid','ordinary word stays together; oversized exception may fragment');
      if(row.oversize)assert.equal(row.no,'1000','only the deliberate long fixture may exceed one page');
      if(row.firstBorder){assert.equal(row.firstBorder,'rgb(198, 40, 40)');assert.equal(row.firstFill,'rgb(252, 228, 236)');}
    }
    assert.equal(result.memos.length,3);
    for(const m of result.memos){assert.equal(m.marker,false);assert.equal(m.padding,'0px');assert.equal(m.memo,m.number);}
    assert.equal(result.duplicateIds,4);
    assert.equal(result.figureCount,2);
    assert.ok(result.badges>0 && result.circles>0);
    assert.ok(result.headers.includes('Chapter 6')&&result.headers.includes('Section 149–150'));
    for(const row of result.rows){
      assert.deepEqual(row.ratios.map(x=>Math.round(x*100)),[30,30,40]);
      assert.equal(row.overflow,false,'no column overflow '+row.no);
      assert.equal(row.numberOverflow,false,'no number clipping '+row.no);
      assert.ok(row.baselineDelta<.5,'baseline is the stable starting point '+row.no+' delta='+row.baselineDelta);
      assert.ok(Number.isFinite(row.shift)&&Math.abs(row.shift)<=6.1,'number optical shift stays inside row padding');
      if(row.no!=='1000')assert.ok(row.opticalDelta<.6,'actual number and first headword ink centers aligned '+row.no+' delta='+row.opticalDelta);
      assert.equal(row.parity,Number(row.no)%2?'odd':'even');
      assert.equal(row.badgeCount,4);
      assert.equal(row.auxCount,2,'underlying hidden CEFR/AWL labels preserved');
      if(row.no==='2999')assert.equal(row.ipa,null,'missing IPA has no blank element');
      else{
        assert.ok(row.ipa && row.ipa.gap>=-.1 && row.ipa.gap<.5,'always next row with compact spacing '+row.no);
        assert.ok(Math.abs(row.ipa.left)<.2,'left edges aligned '+row.no);
        assert.ok(Math.abs(row.ipa.fontRem-.92)<.001,'slightly reduced IPA only '+row.no);
        assert.equal(row.ipa.rowGap,0);
        assert.equal(row.ipa.overflow,false,'long IPA wraps safely');
      }
    }
    // The actual user initiates print while screen media is active. Verify
    // promotion/restoration of the existing print styles and same distribution.
    await page.emulateMedia({media:'screen'});
    await page.setViewportSize({width:390,height:844});
    const screen=await page.evaluate(()=>{
      const root=document.getElementById('wordList');
      const rules=()=>[...document.styleSheets].flatMap(sheet=>{try{return [...sheet.cssRules].filter(r=>r.media).map(r=>r.media.mediaText);}catch{return [];}});
      const before=rules(),style=root.getAttribute('style');
      window.redistributeForTest();
      return {sameRules:JSON.stringify(before)===JSON.stringify(rules()),sameStyle:style===root.getAttribute('style'),
        counts:[...root.querySelectorAll('.entry')].map(e=>e.querySelectorAll('.cv-print-phrase-continuation .example-line').length)};
    });
    assert.ok(screen.sameRules&&screen.sameStyle,'screen print styles restored');
    assert.deepEqual(screen.counts,result.distribution.map(x=>x.moved),'paper-based distribution independent of screen media');
    await page.setViewportSize({width:794,height:1123});
    await page.emulateMedia({media:'print'});
    const pdf=await page.pdf({preferCSSPageSize:true,printBackground:true});
    assert.equal(pdf.subarray(0,5).toString(),'%PDF-');
    if(size==='a4'){
      const noBenefit=await page.evaluate(async()=>{
        const {renderWordEntry}=await import('/viewer/word-entry.js');
        const {prepareCrossoverThreeColumn,distributeCrossoverPrintPhrases}=await import('/viewer/print-three-column.js');
        const {createMemoRenderer}=await import('/shared/markup.js');
        const root=document.getElementById('wordList');
        const resolve=()=>({found:false});
        const context={resolveRef:resolve,resolveHeadwordRef:resolve,renderNotesMarkup:createMemoRenderer({resolve}),origin:location.origin,listId:'crossover-v3'};
        const sample={id:'tall-notes',seqNo:'1',spelling:'tall',senses:[{pos:'名',meaning:'例'}],
          examples:Array.from({length:6},(_,i)=>({type:'phrase',sentence:'phrase '+i,translation:'例'})),
          notes:'非常に長い学習用補足を持つ合成例文です。'.repeat(45)};
        root.classList.remove('print-three-column');
        root.querySelector('.section-entries').innerHTML=renderWordEntry(sample,context);
        prepareCrossoverThreeColumn(root);
        const e=root.querySelector('.entry');
        const before=[...e.querySelectorAll('.example-line')].map(n=>n.textContent);
        distributeCrossoverPrintPhrases(root,'a4');
        return {count:e.querySelectorAll('.cv-print-phrase-continuation').length,before,after:[...e.querySelectorAll('.example-line')].map(n=>n.textContent)};
      });
      assert.equal(noBenefit.count,0,'do not shift when supplements already determine row height');
      assert.deepEqual(noBenefit.after,noBenefit.before);
      const mixed=await page.evaluate(async()=>{
        const {renderWordEntry}=await import('/viewer/word-entry.js');
        const {prepareCrossoverThreeColumn,distributeCrossoverPrintPhrases}=await import('/viewer/print-three-column.js');
        const {createMemoRenderer}=await import('/shared/markup.js');
        const {vectorizeBadges}=await import('/shared/vector-badges.js');
        const root=document.getElementById('wordList');
        const resolve=()=>({found:false});
        const context={resolveRef:resolve,resolveHeadwordRef:resolve,renderNotesMarkup:createMemoRenderer({resolve}),origin:location.origin,listId:'crossover-v3'};
        const sample=(id,examples)=>({id,seqNo:'1',spelling:id,senses:[{pos:'名',meaning:'例'}],examples});
        const formal=Array.from({length:6},(_,i)=>({type:'phrase',sentence:'long phrase '+i+' with a long expression and a further phrase',translation:'長い訳文'}));
        const concrete={type:'example',sentence:'This is a concrete example.',translation:'具体例'};
        const blank={type:'blank',sentence:'This is a ___ example.',answer:'blank',translation:'空欄例'};
        const data=[sample('mixed-six',[...formal,concrete]),sample('mixed-five',[...formal.slice(0,5),blank]),sample('formal-six',formal)];
        root.classList.remove('print-three-column');
        root.querySelector('.section-entries').innerHTML=data.map(w=>renderWordEntry(w,context)).join('');
        vectorizeBadges(root);
        prepareCrossoverThreeColumn(root);
        const sig=()=>[...root.querySelectorAll('.entry')].map(e=>({id:e.dataset.wordId,lines:[...e.querySelectorAll('.example-line')].map(n=>n.textContent),moved:e.querySelectorAll('.cv-print-phrase-continuation .example-line').length}));
        const before=sig();distributeCrossoverPrintPhrases(root,'a4');return {before,after:sig()};
      });
      assert.deepEqual(mixed.after.map(x=>x.lines),mixed.before.map(x=>x.lines));
      assert.equal(mixed.after[0].moved,0,'six formal phrases plus concrete example retain original layout');
      assert.equal(mixed.after[1].moved,0,'five formal phrases plus blank retain original layout');
      assert.ok(mixed.after[2].moved>0,'pure formal list still receives adaptive layout');
      const shortAdaptive=await page.evaluate(async()=>{
        const {renderWordEntry}=await import('/viewer/word-entry.js');
        const {prepareCrossoverThreeColumn,distributeCrossoverPrintPhrases}=await import('/viewer/print-three-column.js');
        const {createMemoRenderer}=await import('/shared/markup.js');
        const {vectorizeBadges}=await import('/shared/vector-badges.js');
        const root=document.getElementById('wordList');
        const resolve=()=>({found:false});
        const context={resolveRef:resolve,resolveHeadwordRef:resolve,renderNotesMarkup:createMemoRenderer({resolve}),origin:location.origin,listId:'crossover-v3'};
        const phrase=i=>({type:'phrase',sentence:'formal phrase '+i+' with a long expression and a further phrase',translation:'長い訳文'});
        const sample=(id,examples,extra={})=>({id,seqNo:'1',spelling:id,senses:[{pos:'名',meaning:'例'}],examples,...extra});
        const data=[...Array.from({length:5},(_,i)=>sample('formal-'+(i+1),Array.from({length:i+1},(_,j)=>phrase(j)))),
          sample('two-with-memo',[phrase(0),phrase(1)],{notes:'長い補足を持つ合成例文です。'.repeat(45)}),
          sample('two-mixed',[phrase(0),{type:'example',sentence:'This is a concrete example.',translation:'具体例'}])];
        root.classList.remove('print-three-column');
        root.querySelector('.section-entries').innerHTML=data.map(w=>renderWordEntry(w,context)).join('');
        vectorizeBadges(root);prepareCrossoverThreeColumn(root);
        const sig=()=>[...root.querySelectorAll('.entry')].map(e=>({id:e.dataset.wordId,
          lines:[...e.querySelectorAll('.example-line')].map(n=>n.textContent),middle:[...e.querySelectorAll('.cv-print-phrases .example-line')].map(n=>n.textContent),
          moved:e.querySelectorAll('.cv-print-phrase-continuation .example-line').length,height:e.getBoundingClientRect().height,
          overflow:[...e.children].some(c=>c.scrollWidth>c.clientWidth+2)}));
        const before=sig();distributeCrossoverPrintPhrases(root,'a4');const after=sig();distributeCrossoverPrintPhrases(root,'a4');
        return {before,after,again:sig()};
      });
      assert.deepEqual(shortAdaptive.after,shortAdaptive.again,'short-list redistribution is idempotent');
      assert.deepEqual(shortAdaptive.after.map(e=>e.lines),shortAdaptive.before.map(e=>e.lines),'short-list English/Japanese pairs and order preserved');
      assert.equal(shortAdaptive.after[0].moved,0,'one important phrase remains in middle');
      for(let i=1;i<=4;i++){
        const a=shortAdaptive.after[i],b=shortAdaptive.before[i];
        assert.ok(a.moved>0&&a.moved<=Math.floor((i+1)/2),'beneficial two-to-five phrase list may move at most half');
        assert.equal(a.middle[0],b.lines[0],'first most important phrase remains in middle');
        assert.ok(a.height<b.height-1&&!a.overflow,'actual row becomes shorter without overflow');
      }
      assert.equal(shortAdaptive.after[5].moved,0,'tall memo already determines height');
      assert.equal(shortAdaptive.after[6].moved,0,'mixed short lists remain intact');
      const sectionSpacing=await page.evaluate(()=>{
        const root=document.getElementById('wordList');
        const sketch=cls=>'<section class="section-group '+cls+'"><div class="section-divider">Section</div><div class="section-entries"><div class="label-divider">Label</div><div class="entry">Word</div></div></section>';
        root.innerHTML=['has-chapter-divider','','has-group-divider','has-chapter-divider',''].map(sketch).join('');
        root.classList.add('print-three-column');
        const measure=()=>[...root.children].map(g=>{
          const d=getComputedStyle(g.querySelector('.section-divider')),l=getComputedStyle(g.querySelector('.label-divider'));
          return {paddingTop:parseFloat(getComputedStyle(g).paddingTop),dividerMarginTop:parseFloat(d.marginTop),
            dividerPaddingTop:parseFloat(d.paddingTop),dividerPaddingBottom:parseFloat(d.paddingBottom),dividerMarginBottom:parseFloat(d.marginBottom),
            labelPaddingTop:parseFloat(l.paddingTop),labelMarginTop:parseFloat(l.marginTop)};
        });
        const three=measure();root.classList.remove('print-three-column');const vertical=measure();
        return {three,vertical};
      });
      for(const i of [1,4]){
        assert.equal(sectionSpacing.three[i].paddingTop,0,'ordinary consecutive section compact');
        assert.ok(sectionSpacing.vertical[i].paddingTop>0,'other layout does not inherit compact spacing');
      }
      for(const i of [0,2,3]){
        assert.equal(sectionSpacing.three[i].paddingTop,sectionSpacing.vertical[i].paddingTop,'chapter/group parent spacing preserved');
      }
      const mm=96/25.4;
      for(const sec of sectionSpacing.three){
        assert.ok(Math.abs(sec.dividerMarginTop-2*mm)<.1,'Section band top margin remains A4 2mm');
        assert.ok(Math.abs(sec.dividerPaddingTop-1.5*mm)<.1&&Math.abs(sec.dividerPaddingBottom-1.5*mm)<.1,'Section band height retained');
        assert.ok(Math.abs(sec.dividerMarginBottom-.4*mm)<.1,'Section band bottom spacing retained');
        assert.ok(Math.abs(sec.labelPaddingTop-.5*mm)<.1&&Math.abs(sec.labelMarginTop-.4*mm)<.1,'adjacent Label spacing retained');
      }


    }
    // The English/Japanese pair is tightened without changing the line
    // height of either language or the gap between separate phrases.
    const pairMeasure=async()=>page.evaluate(()=>{
      const root=document.getElementById('wordList');
      const two='<div class="example-line"><span class="bullet hollow">□</span><span class="example-phrase">first line<br>second line</span><span class="example-translation">一行目<br>二行目</span></div><div class="example-line"><span class="bullet hollow">□</span><span class="example-phrase">next phrase</span><span class="example-translation">次の表現</span></div>';
      root.innerHTML='<section class="section-group"><div class="section-entries"><div class="entry"><div class="cv-print-main">Word</div><div class="cv-print-phrases"><div class="example-list">'+two+'</div></div><div class="cv-print-detail"><div class="cv-print-phrase-continuation"><div class="example-list">'+two+'</div></div></div></div></div></section>';
      return [...root.querySelectorAll('.example-list')].map(list=>{
        const line=list.firstElementChild, en=line.querySelector('.example-phrase'),ja=line.querySelector('.example-translation');
        const metrics=node=>{const c=getComputedStyle(node);return {line:parseFloat(c.lineHeight),font:parseFloat(c.fontSize),paddingTop:parseFloat(c.paddingTop),paddingBottom:parseFloat(c.paddingBottom),height:node.getBoundingClientRect().height};};
        return {jaTop:parseFloat(getComputedStyle(ja).marginTop),nextTop:parseFloat(getComputedStyle(line.nextElementSibling).marginTop),
          en:metrics(en),ja:metrics(ja),single:[...line.nextElementSibling.querySelectorAll(':is(.example-phrase,.example-translation)')].map(metrics),red:line.querySelector('.bullet').textContent,body:metrics(line),
          mainPadding:parseFloat(getComputedStyle(root.querySelector('.cv-print-phrases')).paddingLeft)};
      });
    });
    await page.evaluate(()=>document.getElementById('wordList').classList.add('print-three-column'));
    const printPairs=await pairMeasure();
    const mm=96/25.4;
    for(const pair of printPairs){
      assert.ok(Math.abs(pair.jaTop+.65*mm)<.03,'English/Japanese pair tightened only by A4 .65mm');
      assert.ok(Math.abs(pair.nextTop-.65*mm)<.03,'independent phrase gap remains .65mm');
      assert.ok(Math.abs(pair.body.line/pair.body.font-lineHeight)<.01,'body configured line-height stays unchanged');
      for(const m of [pair.en,pair.ja,...pair.single]){
        assert.ok(Math.abs(m.line/m.font-(lineHeight-.25))<.01,'only internal phrase text leading decreases by .25');
        assert.ok(Math.abs(m.paddingTop/m.font-.125)<.01&&Math.abs(m.paddingBottom/m.font-.125)<.01,'external half-leading padding compensates');
      }
      for(const m of pair.single)assert.ok(Math.abs(m.height-m.font*lineHeight)<.1,'single-line total box height unchanged');
      for(const m of [pair.en,pair.ja])assert.ok(Math.abs(m.height-m.font*(2*lineHeight-.25))<.1,'two lines reduce only one internal line gap');
      assert.ok(Math.abs(pair.mainPadding-(size==='a5'?2:3)*mm)<.05,'column padding retained');
    }
    for(const customLeading of [1.15,1.3,1.65]){
      await page.evaluate(v=>document.documentElement.style.setProperty('--print-line-height',v),customLeading);
      const delta=Math.max(0,Math.min(.25,customLeading-1.25));
      for(const p of await pairMeasure()){
        for(const m of [p.en,p.ja,...p.single]){
          assert.ok(Math.abs(m.line/m.font-(customLeading-delta))<.01,'custom leading preserves floor and setting');
          assert.ok(Math.abs(m.paddingTop/m.font-delta/2)<.01,'custom padding compensates actual reduction only');
        }
        for(const m of p.single)assert.ok(Math.abs(m.height-m.font*customLeading)<.1,'custom single-line total height unchanged');
      }
    }
    await page.evaluate(v=>document.documentElement.style.setProperty('--print-line-height',v),lineHeight);
    await page.evaluate(()=>document.getElementById('wordList').classList.remove('print-three-column'));
    const verticalPairs=await pairMeasure();
    for(const p of verticalPairs){assert.equal(p.jaTop,0,'vertical print does not compress the pair');for(const m of [p.en,p.ja])assert.equal(m.paddingTop,0,'vertical text has no compensation padding');}
    await page.emulateMedia({media:'screen'});
    await page.evaluate(()=>document.getElementById('wordList').classList.add('print-three-column'));
    const screenPairs=await pairMeasure();
    for(const p of screenPairs){assert.equal(p.jaTop,0,'ordinary screen does not compress the pair even if the print class remains');for(const m of [p.en,p.ja])assert.equal(m.paddingTop,0,'screen text has no compensation padding');}
    console.log('Crossover 3-column',size,fontSize,lineHeight,'passed');
    await page.close();
  }
} finally { await browser.close(); }
