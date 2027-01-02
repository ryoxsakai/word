import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {eikenExGrade,eikenEstimateGrade,eikenExBadgeLabel,matchLearningLevel} from '../../public/shared/learning-tags.js';
import {renderWordEntry} from '../../public/viewer/word-entry.js';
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
const awlWord={id:'test-awl',spelling:'test',tags:{awl:'10'},accentCaution:true,spellingCaution:true,senses:[]};
const awlWordHtml=renderWordEntry(awlWord,{resolveRef:()=>({found:false}),resolveHeadwordRef:()=>({found:false}),renderNotesMarkup:()=>'',origin:'https://vocab.lrnr.jp'});
assert.match(awlWordHtml,/class="learning-badge badge-awl"[^>]*>AWL10<\/span>/);
assert.equal(awlWord.tags.awl,'10');
assert.match(awlWordHtml,/class="caution-badge caution-accent"[^>]*>.*強勢<\/span>/);
assert.equal(awlWord.accentCaution,true);
assert.match(awlWordHtml,/class="caution-badge caution-spelling"[^>]*>.*綴り<\/span>/);
assert.equal(awlWord.spellingCaution,true);
const exContext={resolveRef:()=>({found:false}),resolveHeadwordRef:()=>({found:false}),renderNotesMarkup:()=>'',origin:'https://vocab.lrnr.jp',listId:'crossover-v3'};
for(const [grade,label] of [['準2級','凖2級'],['2級','2級'],['準1級','凖1級']]){
  const exWord={...awlWord,tags:{...awlWord.tags,eiken:grade}};
  assert.equal(eikenExGrade(exWord.tags),grade);assert.equal(eikenExBadgeLabel(grade),label);
  const rendered=renderWordEntry(exWord,exContext);
  assert.match(rendered,new RegExp('data-eiken="'+grade+'"'));
  assert.match(rendered,new RegExp('class="learning-badge badge-eiken" data-eiken-grade="'+grade+'"[^>]*>'+label+'</span>'));
  assert.doesNotMatch(renderWordEntry(exWord,{...exContext,listId:'legacy'}),/badge-eiken/);
}
assert.equal(matchLearningLevel({eiken:'準2級'},'ex:2級'),true);
assert.equal(matchLearningLevel({eiken:'準1級',oxford5000:'A1'},'ex:2級'),false);
assert.equal(matchLearningLevel({oxford5000:'A1'},'ex:準1級'),false);
assert.equal(matchLearningLevel({eiken:'準1級',cefr_provisional:'A2'},'B1'),true);
assert.equal(matchLearningLevel({eiken:'準2級',oxford5000:'C1'},'B1'),false);
const estWord={...awlWord,tags:{eiken_estimate:'1級'}};
const estHtml=renderWordEntry(estWord,exContext);
assert.match(estHtml,/data-eiken-estimate="1級"/);
assert.match(estHtml,/data-grade-source="estimate" title="英検学習目安（EX実収録ではない）：1級">1級<\/span>/);
assert.match(renderWordEntry({...estWord,tags:{...estWord.tags,eiken:'2級'}},exContext),/data-grade-source="actual" title="英検EX実収録：2級">2級<\/span>/);
assert.equal(eikenEstimateGrade(estWord.tags),'1級');
assert.equal(eikenExBadgeLabel('1級'),'1級');
assert.equal(matchLearningLevel(estWord.tags,'learn:1級'),true);
assert.equal(matchLearningLevel(estWord.tags,'ex:準1級'),false);
assert.equal(matchLearningLevel(estWord.tags,'learn:準1級'),false);
assert.equal(matchLearningLevel({eiken_estimate:'準2級'},'learn:2級'),true);
const [frontHtml,editorSrc]=await Promise.all([read('public/index.html'),read('public/setting/edit/words.js')]);
assert.match(frontHtml,/class="caution-badge caution-accent">強勢<\/span>/);
assert.match(editorSrc,/\["accentCaution", "強勢", "caution-accent"\]/);
assert.match(editorSrc,/\["spellingCaution", "綴り", "caution-spelling"\]/);
const markup = `<section class="word-list"><article class="entry"><div class="entry-no">1</div><div class="entry-body"><div class="entry-head"><span class="headword">sample</span>${['A1','A2','B1','B2','C1','C2'].map(s=>`<span class="learning-badge badge-cefr cefr-${s.toLowerCase()}">${s}</span>`).join('')}<span class="learning-badge badge-awl">AWL 10</span>${['英凖2','英2','英凖1','英1'].map(l=>`<span class="learning-badge badge-eiken">${l}</span>`).join('')}${caution.map(([k,l])=>`<span class="caution-badge caution-${k}">${l}</span>`).join('')}</div>${pos.map(s=>`<div class="sense-line sense-primary"><span class="pos-badge${s==='品詞'?' edit-empty-badge':''}" data-edit-pos="${s}">${s}</span><span class="sense-meaning">意味・用法</span></div>`).join('')}${notes.map(([k,l])=>`<div class="notes-block notes-${k}"><span class="notes-label ${k}-badge" data-edit-field-badge="${k}"><span class="notes-label-text">${l}</span></span><span class="notes-content">説明内容が長くなってもバッジの縦の位置を保つ。</span></div>`).join('')}<div class="example-line"><span class="bullet hollow">□</span>Phrase one</div><div class="example-line"><span class="bullet hollow">□</span>Phrase two</div></div></article></section><div class="edit-tiles"><button class="edit-tile"><span class="caution-badge caution-accent">アクセント</span></button></div><div><span class="pos-badge custom">未知</span></div><div id="pill-row" class="entry-head"><span class="learning-badge badge-cefr cefr-b1">B1</span><span class="caution-badge caution-polysemous">多義</span><span class="caution-badge caution-usage">語法</span></div><div class="sense-line sense-primary" id="number-row">${['①','⑨','⑩','⑳','(21)'].map(n=>`<span class="sense-item"><span class="sense-number">${n}</span><span class="sense-meaning">意味</span></span>`).join('')}</div>`;
const browser = await chromium.launch(process.env.BROWSER_EXECUTABLE ? {executablePath:process.env.BROWSER_EXECUTABLE} : {});
try {
  for(const {width,theme,scale} of [{width:390,theme:'light',scale:1},{width:390,theme:'dark',scale:1.4},{width:1100,theme:'light',scale:0.85}]) {
    const page = await browser.newPage({viewport:{width,height:900}});
    await page.setContent(`<html data-theme="${theme}"><head><style>${css}\n${editCss}\n:root{--font-scale:${scale};font-family:monospace!important}</style></head><body class="edit-root">${markup}</body></html>`);
    await page.addScriptTag({content:script});
    const summary = await page.evaluate(() => {
      vectorizeBadges(document.body); vectorizeBadges(document.body);
      // Upgrade actual old cached badge/number DOM, not just initial text.
      const oldPill=document.querySelector('#pill-row .learning-badge');
      const oldNumber=document.querySelector('#number-row .vector-sense-number');
      const expectedPill=oldPill.querySelector('g path').getAttribute('d');
      const expectedNumber=oldNumber.querySelector('g path').getAttribute('d');
      oldPill.setAttribute('data-vector-badge-version','4');
      oldPill.querySelector('g path').setAttribute('d','M0 0Z');
      oldNumber.setAttribute('data-vector-sense-number-version','2');
      oldNumber.querySelector('g path').setAttribute('d','M0 0Z');
      vectorizeBadges(document.body);
      const upgraded=oldPill.getAttribute('data-vector-badge-version')==='9' &&
        oldNumber.getAttribute('data-vector-sense-number-version')==='3' &&
        oldPill.querySelector('g path').getAttribute('d')===expectedPill &&
        oldNumber.querySelector('g path').getAttribute('d')===expectedNumber;
      const after=oldPill.querySelector('svg');
      vectorizeBadges(document.body);
      const idempotent=after===oldPill.querySelector('svg');
      const est=document.querySelectorAll('.badge-eiken');
      const uniformEiken=est.length===4&&[...est].every(e=>!e.querySelector('svg rect').hasAttribute('stroke-dasharray'));
      const eikenLabels=[...est].map(e=>e.getAttribute('aria-label'));
      const eikenGrades=[...est].map(e=>e.getAttribute('data-eiken-grade'));
      const eikenColors=[...est].map(e=>getComputedStyle(e).color);
      const eikenCached=est[0]; eikenCached.setAttribute('aria-label','英凖2'); eikenCached.title='英検EX実収録：準2級';
      eikenCached.removeAttribute('data-eiken-grade');eikenCached.setAttribute('data-vector-badge-version','6');
      vectorizeBadges(document.body);
      const upgradedEiken=eikenCached.getAttribute('aria-label')==='凖2級'&&eikenCached.getAttribute('data-eiken-grade')==='準2級'&&eikenCached.querySelectorAll('g path').length===3&&eikenCached.title==='英検EX実収録：準2級';
      const awl=document.querySelector('.badge-awl');
      const awlCompact=awl.getAttribute('aria-label')==='AWL10' && awl.querySelectorAll('g path').length===5 &&
        badgeSvg('AWL 10',{pill:true}).outerHTML===badgeSvg('AWL10',{pill:true}).outerHTML;
      // Mimic an old cached AWL badge with the old aria label and SVG version.
      awl.setAttribute('aria-label','AWL 10');awl.title='AWL 10';awl.setAttribute('data-vector-badge-version','4');
      vectorizeBadges(document.body);
      const awlUpgraded=awl.getAttribute('aria-label')==='AWL10'&&awl.title==='AWL10'&&awl.querySelector('svg').getAttribute('viewBox')===badgeSvg('AWL10',{pill:true}).getAttribute('viewBox');
      const accentBadges=[...document.querySelectorAll('.caution-accent')];
      const accent=accentBadges[0];
      const accentPaths=badgeSvg('強勢',{pill:true}).outerHTML;
      accent.setAttribute('aria-label','アクセント');accent.title='アクセント位置に注意';
      accent.setAttribute('data-vector-badge-version','5');
      accent.replaceChildren(badgeSvg('アクセント',{pill:true}));
      // A fallback marker from older caches must also be repairable.
      const fallbackAccent=accentBadges[1];
      fallbackAccent.setAttribute('aria-label','アクセント');
      fallbackAccent.setAttribute('data-vector-badge-version','fallback');
      fallbackAccent.classList.add('vector-badge-fallback');
      fallbackAccent.textContent='アクセント';
      vectorizeBadges(document.body);
      const accentUpgraded=accentBadges.every(el=>el.getAttribute('aria-label')==='強勢'&&el.getAttribute('data-vector-badge-version')==='9'&&el.querySelector('svg')?.outerHTML===accentPaths&&el.querySelectorAll('g path').length===2&&!el.classList.contains('vector-badge-fallback'))&&accent.title==='強勢位置に注意';
      const spelling=document.querySelector('.caution-spelling');
      const spellingPaths=badgeSvg('綴り',{pill:true}).outerHTML;
      // Existing cached spelling badge and old unsupported fallback both upgrade.
      spelling.setAttribute('aria-label','スペル');spelling.title='スペルに注意';
      spelling.setAttribute('data-vector-badge-version','8');
      spelling.replaceChildren(badgeSvg('スペル',{pill:true}));
      const fallbackSpelling=document.createElement('span');
      fallbackSpelling.className='caution-badge caution-spelling vector-badge-fallback';
      fallbackSpelling.setAttribute('data-vector-badge-version','fallback');
      fallbackSpelling.setAttribute('aria-label','スペル');
      fallbackSpelling.textContent='スペル';
      document.body.append(fallbackSpelling);
      vectorizeBadges(document.body);
      const spellingUpgraded=[spelling,fallbackSpelling].every(el=>el.getAttribute('aria-label')==='綴り'&&el.getAttribute('data-vector-badge-version')==='9'&&el.querySelector('svg')?.outerHTML===spellingPaths&&el.querySelectorAll('g path').length===2&&!el.classList.contains('vector-badge-fallback'))&&spelling.title==='綴りに注意';
      fallbackSpelling.remove();
      const badges = [...document.querySelectorAll('.vector-badge')];
      const bad = badges.filter(b=> {
        const svg=b.querySelector('svg'), label=b.getAttribute('aria-label'), g=svg.querySelector('[data-badge-outlines]');
        if(!label || svg.querySelector('text') || svg.querySelectorAll('rect').length>1 || b.querySelectorAll('svg').length!==1) return true;
        if(!g) return label!=='メモ';
        const box=g.getBBox(), matrix=g.transform.baseVal.consolidate().matrix, view=svg.viewBox.baseVal, stroke=Number(g.getAttribute('stroke-width')),pad=stroke/2;
        return stroke!==.35 || (box.x-pad)*matrix.a+matrix.e<3.9 || (box.x+box.width+pad)*matrix.a+matrix.e>view.width-3.9 || (box.y-pad)*matrix.d+matrix.f<3.9 || (box.y+box.height+pad)*matrix.d+matrix.f>view.height-3.9;
      }).map(b=>b.getAttribute('aria-label'));
      const alike=[...document.querySelectorAll('.notes-label.synonym-badge svg')].map(n=>n.innerHTML);
      return {eikenLabels,eikenGrades,eikenColors,upgradedEiken,uniformEiken,upgraded,idempotent,awlCompact,awlUpgraded,accentUpgraded,spellingUpgraded,count:badges.length,bad,phrase:document.querySelectorAll('.bullet.hollow svg rect').length,alike:alike[0]===alike[1],fallback:document.querySelector('.custom').textContent,attrs:[...document.querySelectorAll('[data-edit-pos]')].map(n=>n.dataset.editPos)};
    });
    assert.equal(summary.count,pos.length+caution.length+notes.length+15); // AWL+6 CEFR+3 EX+one tile+three comparison badges
    assert.deepEqual(summary.eikenLabels,['凖2級','2級','凖1級','1級']);
    assert.deepEqual(summary.eikenGrades,['準2級','2級','準1級','1級']);
    assert.equal(new Set(summary.eikenColors).size,4);
    assert.equal(summary.upgradedEiken,true,'old cached badge labels upgrade without losing source title');
    assert.equal(summary.uniformEiken,true,"confirmed and estimated eiken use solid outlines");assert.equal(summary.upgraded,true,'legacy cached glyphs upgraded');assert.equal(summary.idempotent,true);assert.equal(summary.awlCompact,true,'AWL visible glyphs compact');assert.equal(summary.awlUpgraded,true,'cached AWL label normalized');assert.equal(summary.accentUpgraded,true,'old cached accent and fallback labels upgraded to two SVG glyphs');assert.equal(summary.spellingUpgraded,true,'old cached spelling and fallback labels upgraded to two SVG glyphs');assert.deepEqual(summary.bad,[]);assert.equal(summary.phrase,2);assert.equal(summary.alike,true);assert.equal(summary.fallback,'未知');assert.deepEqual(summary.attrs,pos);
    assert.equal(await page.getByRole('button',{name:'強勢'}).count(),1);
    const geometry = async () => page.evaluate(() => {
      const pills = [...document.querySelectorAll('.vector-pill-badge svg')].map(svg => {
        const g=svg.querySelector('[data-badge-outlines]'),box=g.getBBox(),m=g.transform.baseVal.consolidate().matrix;
        return {label:svg.parentElement.getAttribute('aria-label'),height:svg.getBoundingClientRect().height,width:svg.getBoundingClientRect().width,radius:svg.querySelector('rect').getAttribute('rx'),ink:(box.height+Number(g.getAttribute('stroke-width')))*m.d,inkMidY:(box.y+box.height/2)*m.d+m.f,inkMidX:(box.x+box.width/2)*m.a+m.e,viewWidth:svg.viewBox.baseVal.width};
      });
      const sameRow = [...document.querySelectorAll('#pill-row svg')].map(svg=>{const b=svg.getBoundingClientRect();return b.top+b.height/2;});
      const squares=[...document.querySelectorAll('.pos-badge.vector-badge svg')].map(svg=>svg.querySelector('rect')?.getAttribute('rx'));
      const nums=[...document.querySelectorAll('#number-row .vector-sense-number')].map(span=>{const svg=span.querySelector('svg'),b=svg.getBoundingClientRect(),circle=svg.querySelector('circle'),g=svg.querySelector('[data-sense-outlines]'),font=parseFloat(getComputedStyle(span).fontSize);return {label:span.getAttribute('aria-label'),height:b.height,width:b.width,font,radius:circle.getAttribute('r'),paths:g.querySelectorAll('path').length,stroke:Number(g.getAttribute('stroke-width')),texts:svg.querySelectorAll('text').length};});
      return {pills,sameRow,squares,nums,parenthesis:document.querySelector('#number-row .sense-number:last-of-type')?.textContent};
    });
    const check = result => {
      assert.ok(result.pills.length>10);
      assert.ok(result.pills.every(x=>Math.abs(x.height-result.pills[0].height)<0.05&&x.width>=2*x.height-0.1&&x.radius==='11'),'all header pill heights/radii match');
      assert.ok(Math.max(...result.sameRow)-Math.min(...result.sameRow)<0.05,'B1, 多義, 語法 centers align');
      assert.ok(result.pills.every(x=>Math.abs(x.ink-(/^[A-Z0-9]+$/u.test(x.label)?12.6:13.5))<.03 && Math.abs(x.inkMidY-12)<.015 && Math.abs(x.inkMidX-x.viewWidth/2)<.03),'Japanese reference and optically compensated Latin-only ink heights keep shared centers');
      assert.ok(result.squares.every(x=>x==='3'),'existing small square badges retain shape');
      assert.deepEqual(result.nums.map(x=>x.label),['①','⑨','⑩','⑳']);
      assert.ok(result.nums.every(x=>Math.abs(x.height-x.font)<0.05&&Math.abs(x.width-x.font)<0.05&&x.radius==='10.6'&&x.paths>0&&x.stroke===.35&&!x.texts),'meaning circles match surrounding font size and use paths');
    };
    check(await geometry());
    if(width===390 && theme==='light' && process.env.PILL_SCREENSHOT) await page.locator('#pill-row').screenshot({path:process.env.PILL_SCREENSHOT});
    if(width===390 && theme==='light' && process.env.NUMBER_SCREENSHOT) await page.locator('#number-row').screenshot({path:process.env.NUMBER_SCREENSHOT});
    await page.emulateMedia({media:'print'});check(await geometry());
    assert.deepEqual(await page.locator('.badge-eiken').evaluateAll(nodes=>nodes.map(e=>getComputedStyle(e).color)),['rgb(82, 107, 45)','rgb(36, 103, 128)','rgb(155, 75, 36)','rgb(124, 63, 104)']);

    if(width===390 && theme==='light' && process.env.BADGE_SCREENSHOT) await page.screenshot({path:process.env.BADGE_SCREENSHOT,fullPage:true});
    await page.close();
  }
  console.log('Vector badge geometry, labels, mobile/dark/scale, editor attributes and fallback passed.');
} finally {await browser.close();}
