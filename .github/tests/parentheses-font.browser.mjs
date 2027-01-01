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
      if(path==='/')return route.fulfill({contentType:'text/html',body:`<!doctype html><html lang="ja"><head><meta charset="utf-8"><link rel="stylesheet" href="/shared/fonts/kosugi-parentheses.css"><link rel="stylesheet" href="/shared/fonts/charis-sil.css"><link rel="stylesheet" href="/viewer/style.css"></head><body><div id="paren">()</div><div id="mix">sess(座る)+ion(こと)</div><div id="other">sess 座る ion こと +</div><strong id="bold">(太字)</strong><em id="italic">(斜体)</em><span id="ipa" class="pronunciation-inline">/ə(b)/</span><div id="entries"></div></body></html>`});
      try{return route.fulfill({contentType:mime(path),body:await readFile(new URL(path.slice(1),pub))})}
      catch{return route.fulfill({status:404,body:'not found'})}
    });
    await page.emulateMedia({media});
    await page.goto(origin);
    await page.evaluate(async()=>{
      const {renderWordEntry}=await import('/viewer/word-entry.js');
      const {createMemoRenderer}=await import('/shared/markup.js');
      const resolve=()=>({found:false});
      const word={id:'fixture',seqNo:'1',spelling:'session',tags:{},senses:[{pos:'名',meaning:'会期（全角は他欄ではそのまま）',isPrimary:true}],etymology:'sess （座る） + ion（こと）',notes:'覚える（メモ） A + B',examples:[],derivatives:[]};
      document.getElementById('entries').innerHTML=renderWordEntry(word,{resolveRef:resolve,resolveHeadwordRef:resolve,renderNotesMarkup:createMemoRenderer({resolve}),origin:location.origin,listId:'crossover-v3'});
      await document.fonts.ready;
    });
    assert.equal(await page.locator('.notes-etymology .notes-content').textContent(),'sess(座る)+ion(こと)');
    assert.equal(await page.locator('.notes-memo .notes-content').textContent(),'覚える(メモ) A + B');
    assert.equal(await page.locator('.sense-meaning').textContent(),'会期（全角は他欄ではそのまま）');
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
    for(const selector of ['#bold','#italic','#ipa']){
      assert.equal((await fonts(selector)).filter(kosugi).reduce((n,f)=>n+f.glyphCount,0),2,selector);
    }
    const pdf=await page.pdf({format:'A4'});
    assert.equal(pdf.subarray(0,5).toString(),'%PDF-');
    console.log('Kosugi-only ASCII parenthesis glyphs and rendered fields passed:',media);
    await page.close();
  }
}finally{await browser.close()}
