import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {chromium} from 'playwright';
const root='https://crossover-badges.test/';
const pub=new URL('../../public/',import.meta.url);
const browser=await chromium.launch(process.env.BROWSER_EXECUTABLE?{executablePath:process.env.BROWSER_EXECUTABLE}:{});
const fixture=`<!doctype html><html lang="ja"><head><meta charset="utf-8"><link rel="stylesheet" href="/viewer/style.css"></head><body data-print-pagination="standard"><main id="wordList" class="word-list"><section class="section-group"><div class="section-entries"></div></section></main></body></html>`;
try{
 for(const settings of [
   {mode:'screen',width:390,scale:1},{mode:'screen',width:390,scale:1.4},{mode:'screen',width:1100,scale:.85},
   {mode:'vertical',width:794,size:'a4',font:10,line:1.5},
   {mode:'three',width:794,size:'a4',font:10,line:1.5},
   {mode:'three',width:687,size:'b5',font:10,line:1.5},
   {mode:'three',width:559,size:'a5',font:12,line:1.65}
 ]){
  const page=await browser.newPage({viewport:{width:settings.width,height:1200}});
  await page.route(root+'**',async r=>{
    const path=new URL(r.request().url()).pathname;
    if(path==='/')return r.fulfill({contentType:'text/html',body:fixture});
    try{return r.fulfill({body:await readFile(new URL(path.slice(1),pub)),contentType:path.endsWith('.css')?'text/css':'text/javascript'})}
    catch{return r.fulfill({status:404,body:'not found'})}
  });
  if(settings.mode!=='screen')await page.emulateMedia({media:'print'});
  await page.goto(root);
  const res=await page.evaluate(async settings=>{
    const {renderWordEntry}=await import('/viewer/word-entry.js');
    const {renderIdiomEntry}=await import('/viewer/idiom-entry.js');
    const {createMemoRenderer}=await import('/shared/markup.js');
    const {vectorizeBadges}=await import('/shared/vector-badges.js');
    const {prepareCrossoverThreeColumn}=await import('/viewer/print-three-column.js');
    const ctx={resolveRef:()=>({found:false}),resolveHeadwordRef:()=>({found:false}),renderNotesMarkup:createMemoRenderer(),origin:location.origin,listId:'crossover-v3'};
    const w={id:'fixture',seqNo:'1',spelling:'sample',pronunciation:'/ˈsæmpəl/',tags:{oxford5000:'B2',awl:'10',eiken:'準1級'},accentCaution:true,
      senses:[{pos:'名',meaning:'短い意味',isPrimary:true},{pos:'名',meaning:'意味の異なる長い語義は自然に折り返しても一行目の中心に意味番号が揃うようにする。さらに長い説明を追加する。',pronunciation:'/sæmpəl/'},{pos:'他',meaning:'短い意味'},{pos:'他',meaning:'別の意味'}],
      examples:[{type:'phrase',sentence:'a short phrase',translation:'訳'},{type:'phrase',sentence:'an intentionally long expression that wraps onto several lines within the printed column width',translation:'長い例文の訳'}],
      derivatives:[{pos:'形',word:'sampled',meaning:'派生語の意味'},{pos:'名',word:'sampler',meaning:'長い派生語の意味を括弧(補足)とともに自然に折り返す'}],
      etymology:'sess（座る） + ion（こと）',notes:'長いメモは複数行に自然に折り返す。メモのバッジは二行目ではなく先頭行の中心にとどまる。余計な改行を加えない。'};
    const words=document.querySelector('.section-entries');
    words.innerHTML=renderWordEntry(w,ctx)+renderIdiomEntry({key:'fixture-id',no:2,phrase:'take care of',meanings:[{no:1,meaning:'熟語の短い語義'},{no:2,meaning:'熟語の長い語義がこの後も自然に折り返すようにし、バッジ自体は先頭行の中心に位置する。'}],notes:'熟語のメモ（参考）'},location.origin,{renderNotes:ctx.renderNotesMarkup});
    document.documentElement.style.setProperty('--font-scale',settings.scale||1);
    if(settings.mode!=='screen'){
      document.body.classList.add('is-printing-book');document.body.dataset.printPageSize=settings.size;
      document.documentElement.style.setProperty('--print-font-size',settings.font+'pt');
      document.documentElement.style.setProperty('--print-line-height',settings.line);
    }
    vectorizeBadges(document.body);
    if(settings.mode==='three')prepareCrossoverThreeColumn(document.getElementById('wordList'));
    await document.fonts.ready;
    const center=e=>{const b=e.getBoundingClientRect();return(b.top+b.bottom)/2;};
    const lh=e=>{const x=parseFloat(getComputedStyle(e).lineHeight);if(Number.isFinite(x))return x; const probe=document.createElement('span');probe.style.cssText='position:absolute;visibility:hidden;display:block;width:0;height:1lh;font-size:inherit;line-height:inherit;';e.append(probe);const px=probe.getBoundingClientRect().height;probe.remove();return px;};
    // A padded text box still centers its first content line below its padding.
    const lineCenter=e=>{const cs=getComputedStyle(e);return e.getBoundingClientRect().top+parseFloat(cs.borderTopWidth)+parseFloat(cs.paddingTop)+lh(e)/2;};
    const q=(el,selector)=>el.querySelector(selector);
    const svgOr=e=>q(e,'svg')||e;
    let samples=[];
    for(const r of document.querySelectorAll('.sense-line')){
      const pos=q(r,':scope > .pos-badge');if(pos)samples.push({kind:'pos',delta:center(svgOr(pos))-lineCenter(r)});
      for(const item of r.querySelectorAll('.sense-item')){
        const n=q(item,':scope > .sense-number');if(n)samples.push({kind:'number',delta:center(svgOr(n))-lineCenter(item)});
      }
    }
    for(const r of document.querySelectorAll('.notes-block')){
      const label=q(r,':scope > .notes-label');if(label)samples.push({kind:'notes',delta:center(svgOr(label))-lineCenter(r)});
      for(const d of r.querySelectorAll('.derivative-sense')){
        const badge=q(d,'.pos-badge'),text=q(d,'.derivative-meaning');if(badge&&text){
          const rect=text.getClientRects()[0];if(rect){
            samples.push({kind:'derivative',delta:center(svgOr(badge))-(rect.top+rect.bottom)/2});
            if(label){
              const outer=svgOr(label),inner=svgOr(badge);
              const lineDistance=center(inner)-center(outer);
              // When the badge is on the first row, compare directly to 派.
              // A wrapped row has its own line box (font extents can change its height).
              if(Math.abs(lineDistance)<lh(r)/2)samples.push({kind:'derivative-label',delta:lineDistance});
              samples.push({kind:'derivative-badge-size',delta:inner.getBoundingClientRect().height-outer.getBoundingClientRect().height});
            }
          }
        }
      }
    }
    for(const r of document.querySelectorAll('.example-line')){
      const b=q(r,':scope > .bullet');const phrase=q(r,':scope > .example-phrase');
      if(b&&phrase)samples.push({kind:'phrase',delta:center(settings.mode==='three'?b:svgOr(b))-(settings.mode==='three'?lineCenter(phrase):lineCenter(r))});
    }
    // Badge rows and headword rows can wrap: compare only if their row
    // boxes overlap, not when they are intentionally on separate rows.
    for(const h of document.querySelectorAll('.entry-head')){
      const children=Array.from(h.children).filter(e=>!e.classList.contains('cv-print-badges'));
      const head=q(h,'.headword');
      if(head)for(const b of children.filter(e=>e.classList.contains('vector-pill-badge') && e.getClientRects().length)){
        const r=b.getBoundingClientRect(),t=head.getBoundingClientRect();
        if(r.top<t.bottom&&r.bottom>t.top)samples.push({kind:'header',delta:center(svgOr(b))-center(head)});
      }
      const pills=q(h,'.cv-print-badges');if(pills){const rows=[...pills.querySelectorAll('svg')].filter(e=>e.getClientRects().length);for(const r of rows)for(const t of rows){const a=r.getBoundingClientRect(),b=t.getBoundingClientRect();if(a.top<b.bottom&&a.bottom>b.top)samples.push({kind:'pill',delta:center(r)-center(t)});}}
    }
    return {samples,overflows:[...document.querySelectorAll('.entry')].filter(e=>e.scrollWidth>e.clientWidth+2).length};
  },settings);
  const summary={};for(const {kind,delta} of res.samples)summary[kind]=Math.max(summary[kind]??0,Math.abs(delta));
  console.log(settings.mode,settings.width,settings.scale||settings.size,summary);
  for(const [kind,max] of Object.entries(summary)){
    const tolerance=kind.startsWith('derivative-')?.2:1.2;
    assert.ok(max<=tolerance,`${kind} alignment delta ${max.toFixed(3)} px in ${settings.mode}/${settings.width}`);
  }
  assert.equal(res.overflows,0);
  const pdf=settings.mode==='screen'?null:await page.pdf({format:'A4'});if(pdf)assert.equal(pdf.subarray(0,5).toString(),'%PDF-');
  await page.close();
 }
 console.log('Badge and first text-line vertical centers verified in screen and print.');
}finally{await browser.close()}
