import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const {chromium} = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const read = p => readFile(new URL(`../../${p}`, import.meta.url), 'utf8');
const [css, editCss, glyphs, badgeCode] = await Promise.all([
  read('public/viewer/style.css'), read('public/setting/edit/edit.css'),
  read('public/shared/vector-badge-glyphs.js'), read('public/shared/vector-badges.js'),
]);
const script = glyphs.replace('export const','const') + '\n' + badgeCode.replace(/^import .*\n/,'').replaceAll('export function','function');
const pos = ['名','自','他','動','形','副','代','冠','前','接','間','助','熟','連','数','限','自・他','名・他','形・名','名・動','名・自','他・自','名・形','形・副','副・形','自他名','助動詞相当','品詞'];
const caution = [['ergative','能格'],['spelling','スペル'],['pronunciation','発音'],['accent','アクセント'],['polysemous','多義'],['conjugation','活用'],['usage','語法']];
const notes=[['derivative','派生語'],['irregular','不規則'],['etymology','語源'],['synonym','類義語'],['synonym','同義語'],['antonym','対義語'],['related','関連語'],['memo','メモ']];
const markup = `<section class="word-list"><article class="entry"><div class="entry-no">1</div><div class="entry-body"><div class="entry-head"><span class="headword">sample</span>${['A1','A2','B1','B2','C1','C2'].map(s=>`<span class="learning-badge badge-cefr cefr-${s.toLowerCase()}">${s}</span>`).join('')}<span class="learning-badge badge-awl">AWL 10</span>${caution.map(([k,l])=>`<span class="caution-badge caution-${k}">${l}</span>`).join('')}</div>${pos.map(s=>`<div class="sense-line sense-primary"><span class="pos-badge${s==='品詞'?' edit-empty-badge':''}" data-edit-pos="${s}">${s}</span><span class="sense-meaning">意味・用法</span></div>`).join('')}${notes.map(([k,l])=>`<div class="notes-block notes-${k}"><span class="notes-label ${k}-badge" data-edit-field-badge="${k}"><span class="notes-label-text">${l}</span></span><span class="notes-content">説明内容が長くなってもバッジの縦の位置を保つ。</span></div>`).join('')}<div class="example-line"><span class="bullet hollow">□</span>Phrase one</div><div class="example-line"><span class="bullet hollow">□</span>Phrase two</div></div></article></section><div class="edit-tiles"><button class="edit-tile"><span class="caution-badge caution-accent">アクセント</span></button></div><div><span class="pos-badge custom">未知</span></div>`;
const browser = await chromium.launch(process.env.BROWSER_EXECUTABLE ? {executablePath:process.env.BROWSER_EXECUTABLE} : {});
try {
  for(const {width,theme,scale} of [{width:390,theme:'light',scale:1},{width:390,theme:'dark',scale:1.4},{width:1100,theme:'light',scale:0.85}]) {
    const page = await browser.newPage({viewport:{width,height:900}});
    await page.setContent(`<html data-theme="${theme}"><head><style>${css}\n${editCss}\n:root{--font-scale:${scale};font-family:monospace!important}</style></head><body class="edit-root">${markup}</body></html>`);
    await page.addScriptTag({content:script});
    const summary = await page.evaluate(() => {
      vectorizeBadges(document.body); vectorizeBadges(document.body);
      const badges = [...document.querySelectorAll('.vector-badge')];
      const bad = badges.filter(b=> {
        const svg=b.querySelector('svg'), label=b.getAttribute('aria-label'), g=svg.querySelector('[data-badge-outlines]');
        if(!label || svg.querySelector('text') || svg.querySelectorAll('rect').length>1 || b.querySelectorAll('svg').length!==1) return true;
        if(!g) return label!=='メモ';
        const box=g.getBBox(), matrix=g.transform.baseVal.consolidate().matrix, view=svg.viewBox.baseVal;
        return box.x*matrix.a+matrix.e<3.9 || (box.x+box.width)*matrix.a+matrix.e>view.width-3.9 || box.y*matrix.d+matrix.f<3.9 || (box.y+box.height)*matrix.d+matrix.f>view.height-3.9;
      }).map(b=>b.getAttribute('aria-label'));
      const alike=[...document.querySelectorAll('.notes-label.synonym-badge svg')].map(n=>n.innerHTML);
      return {count:badges.length,bad,phrase:document.querySelectorAll('.bullet.hollow svg rect').length,alike:alike[0]===alike[1],fallback:document.querySelector('.custom').textContent,attrs:[...document.querySelectorAll('[data-edit-pos]')].map(n=>n.dataset.editPos)};
    });
    assert.equal(summary.count,pos.length+caution.length+notes.length+8); // AWL+6 CEFR+one tile
    assert.deepEqual(summary.bad,[]);assert.equal(summary.phrase,2);assert.equal(summary.alike,true);assert.equal(summary.fallback,'未知');assert.deepEqual(summary.attrs,pos);
    assert.equal(await page.getByRole('button',{name:'アクセント'}).count(),1);
    if(width===390 && theme==='light' && process.env.BADGE_SCREENSHOT) await page.screenshot({path:process.env.BADGE_SCREENSHOT,fullPage:true});
    await page.close();
  }
  console.log('Vector badge geometry, labels, mobile/dark/scale, editor attributes and fallback passed.');
} finally {await browser.close();}
