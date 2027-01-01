import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { chromium } from 'playwright';
const root='https://vocab.lrnr.jp',path='/setting/idiom-selection.html',api='/mcp-editor/api/idiom-selection';
const publicRoot=new URL('../../public/',import.meta.url);
const ACCESS='vocab-setting-oauth-token',PKCE='vocab-setting-oauth-pkce',PREFIX='vocab-selection-pkce-state:';
const response={list_id:'crossover-v3',source_revision:77,revision:0,counts:{total:1,include:0,exclude:0,pending:1,target:500},decisions:{},entries:[{id:'one',no:1,phrase:'test phrase',meanings:['和訳'],alternate_forms:[],memo:''}]};
const browser=await chromium.launch(process.env.BROWSER_EXECUTABLE?{executablePath:process.env.BROWSER_EXECUTABLE}:{});
async function fixture({token=null,rejectToken=false,rejectWrites=false}={}){
 const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
 const counts={register:0,authorize:0,token:0,read:0,write:0}, issued=new Map(), serverBody=structuredClone(response);
 if(token)await context.addInitScript(({key,value})=>{if(!localStorage.getItem(key))localStorage.setItem(key,JSON.stringify(value));},{key:ACCESS,value:token});
 await context.route('**/*',async route=>{
   const u=new URL(route.request().url());if(u.origin!==root)return route.abort();
   const req=route.request();
   if(u.pathname==='/oauth/register'){
     counts.register++;const b=req.postDataJSON();assert.deepEqual(b.redirect_uris,[root+path]);assert.equal(b.token_endpoint_auth_method,'none');
     return route.fulfill({json:{client_id:'selection-client'}});
   }
   if(u.pathname==='/oauth/authorize'){
     counts.authorize++;const params=u.searchParams;assert.equal(params.get('redirect_uri'),root+path);assert.equal(params.get('client_id'),'selection-client');
     assert.equal(params.get('scope'),'vocab:read vocab:write');assert.equal(params.get('code_challenge_method'),'S256');assert(params.get('state').length>=30);
     issued.set(params.get('state'),params.get('code_challenge'));return route.fulfill({contentType:'text/html',body:'<h1>Vocab OAuth fixture</h1>'});
   }
   if(u.pathname==='/oauth/token'){
     counts.token++;const params=new URLSearchParams(req.postData());assert.equal(params.get('grant_type'),'authorization_code');assert.equal(params.get('redirect_uri'),root+path);assert.equal(params.get('client_id'),'selection-client');
     const state=params.get('code').replace('code-',''),challenge=createHash('sha256').update(params.get('code_verifier')).digest('base64url');
     assert.equal(issued.get(state),challenge,'code exchange is bound to original PKCE challenge');
     issued.delete(state);return route.fulfill({json:{access_token:'fixture-valid',expires_in:3600}});
   }
   if(u.pathname===api){
     if(req.method()!=='GET'){if(rejectWrites){counts.write++;return route.fulfill({status:401,json:{error:'invalid_token'}});}throw new Error('auth fixture must not write drafts');}
     counts.read++;return route.fulfill({status:rejectToken||req.headers().authorization!=='Bearer fixture-valid'?401:200,json:rejectToken?{error:'invalid_token'}:serverBody});
   }
   try{return route.fulfill({body:await readFile(new URL(u.pathname.slice(1),publicRoot)),contentType:u.pathname.endsWith('.js')?'text/javascript':u.pathname.endsWith('.css')?'text/css':'text/html'});}catch{return route.fulfill({status:404,body:'not found'});}
 });
 return {context,counts,issued,serverBody,page:await context.newPage()};
}
const loaded=page=>page.waitForFunction(()=>document.getElementById('unjudged').textContent==='1');
const login=page=>page.waitForSelector('#loginPanel:not([hidden])');
async function start(f){
 await f.page.goto(root+path);await login(f.page);
 assert.equal(f.counts.register,0,'direct URL displays explicit login before network auth');
 await f.page.click('#login');await f.page.waitForURL('**/oauth/authorize?*');
 return new URL(f.page.url()).searchParams.get('state');
}
try {
 // Fresh iOS-sized browser direct URL -> explicit login -> original tab.
 let f=await fixture();let state=await start(f);
 await f.page.goto(root+path+'?code=code-'+state+'&state='+state);await loaded(f.page);
 assert.equal(f.counts.token,1);assert.equal(f.counts.write,0);assert.equal(new URL(f.page.url()).search,'');
 assert.equal(await f.page.evaluate(([k,s])=>localStorage.getItem(k+s),[PREFIX,state]),null);
 await f.context.close();

 // Reproduce a lost tab session: another tab shares origin storage but not
 // sessionStorage. The previous implementation would fail before exchange.
 f=await fixture();state=await start(f);const other=await f.context.newPage();
 await other.goto(root+path+'?code=code-'+state+'&state='+state);
 await loaded(other);assert.equal(await other.evaluate(k=>sessionStorage.getItem(k),PKCE),null);
 assert.equal(f.counts.token,1);assert.equal(f.counts.read,1);assert.equal(f.counts.write,0);assert.equal(new URL(other.url()).search,'');
 assert.equal(await other.evaluate(([k,s])=>localStorage.getItem(k+s),[PREFIX,state]),null);
 await f.context.close();

 // Stale/mismatched/cancelled callback must show a recoverable CTA and clear
 // code/error parameters without exchanging a token or reading private data.
 f=await fixture();await f.page.goto(root+path+'?code=old&state=lost');await login(f.page);
 assert.equal(f.counts.token,0);assert.equal(f.counts.read,0);assert.equal(new URL(f.page.url()).search,'');
 await f.page.click('#login');await f.page.waitForURL('**/oauth/authorize?*');state=new URL(f.page.url()).searchParams.get('state');
 await f.page.goto(root+path+'?error=access_denied&state='+state);await login(f.page);
 assert.equal(new URL(f.page.url()).search,'');assert.equal(f.counts.token,0);assert.equal(f.counts.read,0);
 assert.equal(await f.page.evaluate(([k,s])=>localStorage.getItem(k+s),[PREFIX,state]),null);
 await f.context.close();


 // Browser Back can restore a page whose login callback never settled.
 f=await fixture();state=await start(f);await f.page.goBack();await login(f.page);
 assert.equal(await f.page.locator('#login').isDisabled(),false);
 assert.equal(await f.page.locator('#loginTop').isDisabled(),false);
 // Playwright may disable real bfcache; explicitly exercise the persisted
 // pageshow branch against a page with the old in-flight control state.
 await f.page.evaluate(()=>{document.getElementById('login').disabled=true;document.getElementById('loginTop').disabled=true;window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true}));});
 assert.equal(await f.page.locator('#login').isDisabled(),false);
 assert.equal(await f.page.locator('#loginTop').isDisabled(),false);
 await f.page.click('#login');await f.page.waitForURL('**/oauth/authorize?*');assert.notEqual(new URL(f.page.url()).searchParams.get('state'),state);
 await f.context.close();

 // Wrong callback URI cannot consume a verifier kept by another page.
 f=await fixture();state=await start(f);
 const second=await f.context.newPage();await second.goto(root+path);
 await second.evaluate(([k,s])=>{const item=JSON.parse(localStorage.getItem(k+s));item.redirectUri='https://vocab.lrnr.jp/setting/other.html';localStorage.setItem(k+s,JSON.stringify(item));},[PREFIX,state]);
 await second.goto(root+path+'?code=code-'+state+'&state='+state);await login(second);assert.equal(f.counts.token,0);
 await f.context.close();

 // Expired fallback cannot exchange.
 f=await fixture();state=await start(f);
 const expired=await f.context.newPage();await expired.goto(root+path);
 await expired.evaluate(([k,s])=>{const item=JSON.parse(localStorage.getItem(k+s));item.expiresAt=Date.now()-1;localStorage.setItem(k+s,JSON.stringify(item));},[PREFIX,state]);
 await expired.goto(root+path+'?code=code-'+state+'&state='+state);await login(expired);assert.equal(f.counts.token,0);
 await f.context.close();

 // Existing valid same-origin editor token is reused without OAuth.
 f=await fixture({token:{accessToken:'fixture-valid',expiresAt:Date.now()+3600000}});
 await f.page.goto(root+path);await loaded(f.page);
 assert.equal(f.counts.register,0);assert.equal(f.counts.authorize,0);assert.equal(f.counts.token,0);assert.equal(f.counts.read,1);
 await f.context.close();

 // The server can reject a still locally unexpired token. Do not loop or
 // redirect automatically: display the login CTA.
 f=await fixture({token:{accessToken:'fixture-valid',expiresAt:Date.now()+3600000},rejectToken:true});
 await f.page.goto(root+path);await login(f.page);
 assert.equal(f.counts.register,0);assert.equal(f.counts.read,1);assert.equal(await f.page.evaluate(k=>localStorage.getItem(k),ACCESS),null);
 await f.context.close();

 // Expiry while saving must preserve the unsaved decision and show a sticky
 // login entry instead of an automatic redirect or repeated writes.
 f=await fixture({token:{accessToken:'fixture-valid',expiresAt:Date.now()+3600000},rejectWrites:true});
 await f.page.goto(root+path);await loaded(f.page);await f.page.locator('.selection-row button[data-state="include"]').click();await login(f.page);
 assert.equal(await f.page.locator('#loginTop').isVisible(),true);
 assert.equal(await f.page.locator('#included').textContent(),'1');
 assert.equal(await f.page.evaluate(()=>JSON.parse(localStorage.getItem('crossover-idiom-selection-pending-v1')).changes[0][1]),'include');
 assert.equal(f.counts.write,1);await f.page.waitForTimeout(650);assert.equal(f.counts.write,1);assert.equal(f.counts.register,0);
 // Another device can refresh auth and update the saved draft during this
 // interruption. A bfcache restoration must not silently rebase pending
 // rows against that newer revision.
 f.serverBody.revision=1;
 await f.page.evaluate(({key,record})=>{localStorage.setItem(key,JSON.stringify(record));window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true}));},{key:ACCESS,record:{accessToken:'fixture-valid',expiresAt:Date.now()+3600000}});
 await f.page.waitForFunction(()=>document.getElementById('status').textContent.includes('別の端末で更新'));
 assert.equal(await f.page.locator('#recover').isVisible(),true);assert.equal(await f.page.locator('#loginPanel').isVisible(),false);
 assert.equal(await f.page.locator('#included').textContent(),'1');await f.page.waitForTimeout(650);assert.equal(f.counts.write,1);

 await f.context.close();
 console.log('Selection login: fresh URL, original/cross-tab callback with PKCE, stale/cancel/URI/expiry rejection, shared token and 401 retry CTA passed; no draft writes.');
} finally { await browser.close(); }
