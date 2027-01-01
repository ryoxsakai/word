import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {chromium} from 'playwright';
import { catalogueFromIdioms } from '../../worker/src/idiom-selection.js';
const fixture=process.env.REAL_IDIOM_FIXTURE
 ? catalogueFromIdioms(JSON.parse(await readFile(process.env.REAL_IDIOM_FIXTURE,'utf8')))
 : Array.from({length:50},(_,i)=>({id:'id-'+(i+1),no:i+1,phrase:'phrase '+(i+1),meanings:['和訳 '+(i+1)],alternate_forms:[],memo:'短いメモ',section:'Section'}));
const total=fixture.length;
assert.equal(new Set(fixture.map(x=>x.id)).size,total);
if(process.env.REAL_IDIOM_FIXTURE)assert.equal(total,1201);
const root='https://vocab.lrnr.jp',path='/setting/idiom-selection.html',api='/mcp-editor/api/idiom-selection';
const publicRoot=new URL('../../public/',import.meta.url);
let revision=0,decisions={},shared=null,sharedRevision=null,failNext=false,requests=0;
function summary(d){
 const included_ids=fixture.filter(x=>d[x.id]==='include').map(x=>x.id),excluded_ids=fixture.filter(x=>d[x.id]==='exclude').map(x=>x.id);
 return {decisions:d,included_ids,excluded_ids,counts:{total,include:included_ids.length,exclude:excluded_ids.length,pending:total-included_ids.length-excluded_ids.length,target:500}};
}
function body(full=false){return {list_id:'crossover-v3',source_revision:77,revision,shared_revision:sharedRevision,shared_at:sharedRevision?'2027-01-01':null,...summary(decisions),...(shared?{shared:summary(shared)}:{}),...(full?{entries:fixture}:{})};}
const browser=await chromium.launch(process.env.BROWSER_EXECUTABLE?{executablePath:process.env.BROWSER_EXECUTABLE}:{});
async function context(width,device){
 const ctx=await browser.newContext({viewport:{width,height:844},acceptDownloads:true,isMobile:width===390,hasTouch:width===390});
 await ctx.addInitScript(id=>localStorage.setItem('vocab-setting-oauth-token',JSON.stringify({accessToken:'fixture-'+id,expiresAt:Date.now()+3600000})),device);
 await ctx.route('**/*',async route=>{
  const url=new URL(route.request().url());
  if(url.origin!==root)return route.abort();
  if(url.pathname===api){
   assert.equal(route.request().headers().authorization,'Bearer fixture-'+device);
   if(route.request().method()==='GET')return route.fulfill({json:body(true)});
   requests++;if(failNext){failNext=false;return route.fulfill({status:503,json:{error:'network test'}});}
   const q=route.request().postDataJSON();assert.equal(q.source_revision,77);
   if(q.expected_revision!==revision)return route.fulfill({status:409,json:{error:'conflict'}});
   for(const ch of q.changes){assert(fixture.some(e=>e.id===ch.id));if(ch.state==='pending')delete decisions[ch.id];else decisions[ch.id]=ch.state;}
   revision++;if(q.share){shared=structuredClone(decisions);sharedRevision=revision;}
   return route.fulfill({json:body()});
  }
  try{const b=await readFile(new URL(url.pathname.slice(1),publicRoot));return route.fulfill({body:b,contentType:url.pathname.endsWith('.js')?'text/javascript':url.pathname.endsWith('.css')?'text/css':'text/html'});}catch{return route.fulfill({status:404,body:'not found'});}
 });
 const page=await ctx.newPage();
 await page.goto(root+path);await page.waitForFunction(n=>document.getElementById('unjudged').textContent===String(n),total);
 return {ctx,page};
}
async function settle(page){
 await page.waitForFunction(()=>document.getElementById('status').textContent.startsWith('保存済み'));
}
async function click(page,n,state){await page.locator('.selection-row').nth(n).locator('button[data-state="'+state+'"]').click();}
function readCount(page,id){return page.locator('#'+id).textContent();}
try{
 const {ctx,page}=await context(390,'iphone');
 assert.equal(await page.locator('.selection-row').count(),Math.min(100,total));
 assert.equal(await page.locator('.selection-row button').first().evaluate(e=>e.getBoundingClientRect().height>=44),true);
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'no horizontal overflow on iPhone-sized viewport');
 if(process.env.SCREENSHOT_DIR)await page.screenshot({path:process.env.SCREENSHOT_DIR+'/idiom-selection-mobile.png',fullPage:false});
 await click(page,0,'include');assert.equal(await readCount(page,'included'),'1');
 await click(page,1,'exclude');assert.equal(await readCount(page,'excluded'),'1');
 await click(page,1,'exclude');assert.equal(await readCount(page,'excluded'),'0');
 await click(page,1,'exclude');assert.equal(await readCount(page,'excluded'),'1');
 await settle(page);assert.equal(decisions[fixture[0].id],'include');assert.equal(decisions[fixture[1].id],'exclude');
 await page.reload();await page.waitForFunction(()=>document.getElementById('included').textContent==='1');
 assert.equal(await page.locator('.selection-row').first().locator('button[data-state="include"]').getAttribute('aria-pressed'),'true');
 await page.selectOption('#filter','include');assert.equal(await page.locator('.selection-row').count(),1);
 await page.selectOption('#filter','all');await page.fill('#query',fixture[0].phrase);await page.waitForFunction(()=>document.querySelectorAll('.selection-row').length>=1);
 assert(await page.locator('.selection-row').filter({hasText:fixture[0].phrase}).count());
 await page.fill('#query',fixture[0].meanings[0]);assert(await page.locator('.selection-row').count()>=1);
 await page.fill('#query','');await page.selectOption('#filter','all');
 if(total>100){await page.click('#next');assert.equal(await page.locator('.selection-number').first().textContent(),'101');await page.click('#previous');}
 await page.click('#share');await page.waitForSelector('#sharedDialog[open]');assert.match(await page.locator('#shareText').inputValue(),/入れる 1件、入れない 1件/);
 assert.equal(sharedRevision,revision);await page.click('#closeDialog');
 // A share-only stale CAS has no pending rows to reapply: reload must clear the block.
 revision++;await page.click('#share');await page.waitForFunction(()=>document.getElementById('status').textContent.includes('更新を検出'));
 assert.equal(await page.locator('#share').isDisabled(),true);assert.equal(await page.locator('#recover').isVisible(),false);
 await page.click('#reload');await settle(page);assert.equal(await page.locator('#share').isDisabled(),false);
 await page.click('#share');await page.waitForSelector('#sharedDialog[open]');assert.equal(sharedRevision,revision);await page.click('#closeDialog');

 await page.locator('.selection-tools summary').click();
 const d=page.waitForEvent('download');await page.click('#exportCsv');const csv=await readFile(await (await d).path(),'utf8');assert(csv.includes('stable_id'));assert.equal(csv.trim().split('\r\n').length,total+1);
 const jd=page.waitForEvent('download');await page.click('#exportJson');const j=JSON.parse(await readFile(await (await jd).path(),'utf8'));assert.equal(j.rows.length,total);assert.equal(j.rows[0].state,'include');
 // Cross-device state is supplied by the server, not local storage.
 const pcCtx=await browser.newContext({viewport:{width:1100,height:900}});
 await pcCtx.addInitScript(()=>localStorage.setItem('vocab-setting-oauth-token',JSON.stringify({accessToken:'fixture-iphone',expiresAt:Date.now()+3600000})));
 await pcCtx.route('**/*',async r=>{const u=new URL(r.request().url());if(u.origin!==root)return r.abort();if(u.pathname===api)return r.fulfill({json:body(true)});try{return r.fulfill({body:await readFile(new URL(u.pathname.slice(1),publicRoot)),contentType:u.pathname.endsWith('.js')?'text/javascript':u.pathname.endsWith('.css')?'text/css':'text/html'});}catch{return r.fulfill({status:404,body:'not found'});}});
 const pc=await pcCtx.newPage();await pc.goto(root+path);await pc.waitForFunction(()=>document.getElementById('included').textContent==='1');assert.equal(await pc.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 if(process.env.SCREENSHOT_DIR)await pc.screenshot({path:process.env.SCREENSHOT_DIR+'/idiom-selection-desktop.png',fullPage:false});
 // Failed save is kept locally, shows an error and pauses retries.
 failNext=true;await click(page,2,'include');await page.waitForFunction(()=>document.getElementById('status').textContent.includes('保存失敗'));
 const n=requests;await page.waitForTimeout(650);assert.equal(requests,n);
 assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('crossover-idiom-selection-pending-v1')).changes.length),1);
 await page.click('#save');await settle(page);assert.equal(decisions[fixture[2].id],'include');
 // A second client update must not be silently overwritten.
 revision++;decisions[fixture[3].id]='exclude';await click(page,3,'include');await page.waitForFunction(()=>document.getElementById('status').textContent.includes('更新を検出'));
 assert.equal(decisions[fixture[3].id],'exclude');assert.equal(await page.locator('#recover').isVisible(),true);
 await page.reload();await page.waitForFunction(()=>document.getElementById('status').textContent.includes('別の端末で更新'));assert.equal(decisions[fixture[3].id],'exclude');assert.equal(await page.locator('#recover').isVisible(),true);
 page.once('dialog',d=>d.accept());await page.click('#recover');await settle(page);assert.equal(decisions[fixture[3].id],'include');
 // Restore a JSON backup through explicit confirmation.
 j.rows[4].state='exclude';page.once('dialog',d=>d.accept());
 await page.setInputFiles('#importJson',{name:'backup.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(j))});await page.waitForFunction(()=>document.getElementById('excluded').textContent==='2');await settle(page);assert.equal(decisions[fixture[4].id],'exclude');
 await pcCtx.close();await ctx.close();console.log('Idiom selector entrypoint verified:',total,'rows, mobile and desktop counts/search/filter/reload/owner API/CSV/JSON/share/failed save/CAS recovery');
}finally{await browser.close()}
