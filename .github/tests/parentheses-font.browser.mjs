import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright';
const pub = new URL('../../public/', import.meta.url);
const origin = 'https://crossover-font.test/';
const browser = await chromium.launch(process.env.BROWSER_EXECUTABLE ? { executablePath:process.env.BROWSER_EXECUTABLE } : {});
const mime=path=>path.endsWith('.woff2')?'font/woff2':path.endsWith('.css')?'text/css':path.endsWith('.js')?'text/javascript':'text/html';
try {
  for (const media of ['screen','print']) {
    const page=await browser.newPage({viewport:{width:800,height:1000}});
    await page.route(origin+'**',async route=>{
      const path=new URL(route.request().url()).pathname;
      if(path==='/')return route.fulfill({contentType:'text/html',body:`<!doctype html><html lang="ja"><head><meta charset="utf-8"><link rel="stylesheet" href="/shared/fonts/kosugi-parentheses.css"><link rel="stylesheet" href="/shared/fonts/charis-sil.css"><link rel="stylesheet" href="/viewer/style.css"></head><body><div id="paren">()</div><div id="mix">sess(座る)+ion(こと)</div><div id="other">sess 座る ion こと +</div><div id="otherPunct">「A/B」</div><strong id="bold">(太字)</strong><em id="italic">(斜体)</em><span id="ipa" class="pronunciation-inline">/ə(b)/</span><div id="entries"></div></body></html>`});
      try{return route.fulfill({contentType:mime(path),body:await readFile(new URL(path.slice(1),pub))})}
      catch{return route.fulfill({status:404,body:'not found'})}
    });
    await page.emulateMedia({media});
    await page.goto(origin);
    await page.evaluate(async()=>{
      const {renderWordEntry}=await import('/viewer/word-entry.js');
      const {createMemoRenderer,normalizeMeaningTypography}=await import('/shared/markup.js');
      const {renderIdiomEntry}=await import('/viewer/idiom-entry.js');
      const resolve=()=>({found:false});
      const word={id:'fixture',seqNo:'1',spelling:'session',tags:{},senses:[{pos:'名',meaning:'（損害など）を被る',isPrimary:true}],etymology:'sess （座る） + ion（こと）',notes:'覚える（メモ） 「A/B」',examples:[],derivatives:[{pos:'名',word:'session',meaning:'会期（補足）'}]};
      document.getElementById('entries').innerHTML=renderWordEntry(word,{resolveRef:resolve,resolveHeadwordRef:resolve,renderNotesMarkup:createMemoRenderer({resolve}),origin:location.origin,listId:'crossover-v3'});
      document.getElementById('entries').insertAdjacentHTML('beforeend',renderIdiomEntry({key:'sample',phrase:'sample',meanings:[{meaning:'熟語（補足）'}]},location.origin,{resolve}));
      // Simulate a previously prebuilt chapter; no raw field or ref attributes are mutated.
      document.getElementById('entries').insertAdjacentHTML('beforeend','<div class="sense-meaning" id="cached"><a href="#word-test（id）" data-word-id="test（id）">（損害など）を被る</a></div>');
      document.getElementById('entries').insertAdjacentHTML('beforeend','<div class="sense-meaning" id="cachedHalf">主(<strong>括弧内(<em>入れ子</em>)</strong><a href="#word-target" data-word-id="target">参照</a>)末</div>');
      const oldLink=document.querySelector('#cachedHalf a');window.__meaningClicked=0;
      oldLink.addEventListener('click',e=>{e.preventDefault();window.__meaningClicked++});
      normalizeMeaningTypography(document.getElementById('entries'));
      window.__meaningFirst=document.getElementById('entries').innerHTML;
      normalizeMeaningTypography(document.getElementById('entries'));
      if(window.__meaningFirst!==document.getElementById('entries').innerHTML||oldLink!==document.querySelector('#cachedHalf a'))throw Error('meaning fallback duplicated or replaced ref node');
      await document.fonts.ready;
    });
    assert.equal(await page.locator('.notes-etymology .notes-content').textContent(),'sess(座る)+ion(こと)');
    assert.equal(await page.locator('.notes-memo .notes-content').textContent(),'覚える(メモ) 「A/B」');
    assert.equal(await page.locator('.sense-meaning').first().textContent(),'(損害など)を被る');
    assert.equal(await page.locator('.derivative-meaning').textContent(),'会期(補足)');
    assert.equal(await page.locator('.idiom-entry .sense-meaning').textContent(),'熟語(補足)');
    assert.equal(await page.locator('#cached').textContent(),'(損害など)を被る');
    assert.equal(await page.locator('#cached a').getAttribute('data-word-id'),'test（id）');
    assert.equal(await page.locator('#cachedHalf').textContent(),'主(括弧内(入れ子)参照)末');
    assert.equal(await page.locator('#cachedHalf a').getAttribute('href'),'#word-target');
    await page.locator('#cachedHalf a').click();
    assert.equal(await page.evaluate(()=>window.__meaningClicked),1);
    const gray=await page.evaluate(()=>({gray:[...document.querySelectorAll('.meaning-parenthetical')].map(x=>getComputedStyle(x).color),primary:getComputedStyle(document.querySelector('.sense-meaning')).color,others:document.querySelectorAll('.notes-memo .meaning-parenthetical, .notes-etymology .meaning-parenthetical, .example-line .meaning-parenthetical').length,inside:document.querySelector('#cachedHalf em .meaning-parenthetical')?.textContent}));
    assert.ok(gray.gray.every(x=>x==='rgb(107, 107, 107)'));
    assert.notEqual(gray.primary,'rgb(107, 107, 107)');assert.equal(gray.others,0);assert.equal(gray.inside,'入れ子');
    await page.evaluate(()=>document.documentElement.dataset.theme='dark');
    assert.equal(await page.locator('.meaning-parenthetical').first().evaluate(e=>getComputedStyle(e).color),media==='print'?'rgb(107, 107, 107)':'rgb(154, 162, 166)');
    await page.evaluate(()=>document.documentElement.dataset.theme='light');

    const cdp=await page.context().newCDPSession(page);
    await cdp.send('DOM.enable');await cdp.send('CSS.enable');
    const {root}=await cdp.send('DOM.getDocument');
    async function fonts(selector){
      const {nodeId}=await cdp.send('DOM.querySelector',{nodeId:root.nodeId,selector});
      return (await cdp.send('CSS.getPlatformFontsForNode',{nodeId})).fonts;
    }
    const kosugi=x=>x.familyName.includes('Kosugi');
    const paren=await fonts('#paren'),mixed=await fonts('#mix'),other=await fonts('#other');
    assert.equal(paren.filter(kosugi).reduce((n,f)=>n+f.glyphCount,0),2,'actual font for two parentheses');
    assert.equal(mixed.filter(kosugi).reduce((n,f)=>n+f.glyphCount,0),4,'only four mixed-text parentheses');
    assert.equal(other.some(kosugi),false,'ordinary Japanese/Latin/+ glyphs must not use Kosugi');
    assert.equal((await fonts('#otherPunct')).some(kosugi),false,'slash and corner quotes outside memo remain unchanged');
    assert.equal((await fonts('.sense-meaning')).filter(kosugi).reduce((n,f)=>n+f.glyphCount,0),2,'meaning ASCII parentheses use Kosugi');
    const memo=await fonts('.notes-memo .notes-content');
    assert.equal(memo.filter(kosugi).reduce((n,f)=>n+f.glyphCount,0),5,'memo only uses Kosugi for ()「」/');
    await page.evaluate(()=>{const box=document.querySelector('.notes-memo .notes-content');box.insertAdjacentHTML('beforeend','<strong id="memoBold">「A/B」</strong><em id="memoItalic">「A/B」</em><span id="memoIpa" class="pronunciation-inline">/ə/</span>')});
    await page.evaluate(()=>document.fonts.ready);
    for(const selector of ['#memoBold','#memoItalic'])assert.equal((await fonts(selector)).filter(kosugi).reduce((n,f)=>n+f.glyphCount,0),3,selector);
    const memoIpa=await fonts('#memoIpa');
    assert.equal(memoIpa.filter(kosugi).reduce((n,f)=>n+f.glyphCount,0),2,'only memo IPA delimiters use Kosugi');
    assert.ok(memoIpa.some(f=>f.familyName.includes('Charis')&&f.glyphCount===1),'IPA symbol stays Charis');
    for(const selector of ['#bold','#italic','#ipa']){
      assert.equal((await fonts(selector)).filter(kosugi).reduce((n,f)=>n+f.glyphCount,0),2,selector);
    }
    const pdf=await page.pdf({format:'A4'});
    assert.equal(pdf.subarray(0,5).toString(),'%PDF-');
    console.log('Kosugi parentheses and memo-only punctuation glyphs and rendered fields passed:',media);
    await page.close();
  }
}finally{await browser.close()}
