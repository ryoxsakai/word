import assert from "node:assert/strict";

import {
  addDerivativeCrossReferenceAliases,
  collectDerivativeCrossReferences,
  collectPhraseCrossReferences,
  createAutoCrossRefRenderer,
  renderMarkup,
  renderEtymologyMarkup,
  renderMeaningMarkup,
  renderDerivativeWordMarkup,
  renderWordListMarkup,
  stripMarkup,
} from "../../public/shared/markup.js";

const entries = new Map([
  ["0", { id: "zero", no: 1 }],
  ["in", { id: "in", no: 10 }],
  ["like", { id: "like", no: 15 }],
  ["seem", { id: "seem", no: 16 }],
  ["record", { id: "record", no: 20 }],
  ["take off", { id: "take-off", no: 30 }],
  ["genuine", { id: "genuine", no: 74 }],
  ["have", { id: "have", no: 122 }],
  ["bearing", { id: "bearing", no: 776 }],
]);
const resolve = (headword) => {
  const hit = entries.get(headword.toLowerCase());
  return hit ? { found: true, ...hit } : { found: false };
};
const render = createAutoCrossRefRenderer(entries.keys(), { resolve });

assert.equal(
  renderWordListMarkup("genuine (本物の), clean (きれいな)", { resolve }),
  '<a href="#word-genuine" class="ref" data-headword="genuine" data-word-id="genuine"><strong>genuine</strong><span class="ref-no"> (no.74)</span></a>, clean <span class="word-list-gloss">(きれいな)</span>'
);

const phraseReferences = collectPhraseCrossReferences([
  {
    spelling: "bearing",
    examples: [
      { type: "phrase", sentence: "have a bearing on O" },
      { type: "example", sentence: "It has a bearing on the result." },
    ],
  },
  { spelling: "record", phrases: ["keep a record of O"] },
  { spelling: "seem", phrases: ["seem C", "seem to V"] },
  { spelling: "alpha", phrases: ["shared phrase"] },
  { spelling: "beta", phrases: ["shared phrase"] },
]);
assert.deepEqual(phraseReferences, [
  { phrase: "have a bearing on O", target: "bearing" },
  { phrase: "keep a record of O", target: "record" },
  { phrase: "seem C", target: "seem" },
  { phrase: "seem to V", target: "seem" },
]);

const renderWithPhrases = createAutoCrossRefRenderer(entries.keys(), { resolve, phraseReferences });
const phraseLink = renderWithPhrases("have a bearing on Oは『Oに関係がある』。", {
  currentHeadword: "record",
});
assert.match(
  phraseLink,
  /^<a [^>]*data-headword="bearing"[^>]*><strong>have a bearing on O<\/strong><span class="ref-no"> \(no\.776\)<\/span><\/a>は/
);
assert.doesNotMatch(phraseLink, /data-headword="have"|have \(no\.122\)/);

const selfPhrase = renderWithPhrases("seem C／seem to Vは第2文型。", {
  currentHeadword: "seem",
});
assert.equal(
  selfPhrase,
  '<strong class="memo-current-headword">seem C</strong>／<strong class="memo-current-headword">seem to V</strong>は第2文型。'
);
assert.doesNotMatch(selfPhrase, /data-headword="seem"/);

const otherWordsRemainBoldOnly = renderWithPhrases("seemはappearと似る。", {
  currentHeadword: "seem",
});
assert.match(otherWordsRemainBoldOnly, /^<strong class="memo-current-headword">seem<\/strong>は<strong>appear<\/strong>と似る。$/);
assert.doesNotMatch(otherWordsRemainBoldOnly, /memo-current-headword">appear/);

const derivativeReferences = collectDerivativeCrossReferences([
  { spelling: "succeed", derivatives: [{ word: "success" }, { word: "successful" }] },
  { spelling: "alpha", derivatives: ["shared derivative"] },
  { spelling: "beta", derivatives: [{ word: "shared derivative" }] },
]);
assert.deepEqual(derivativeReferences, [
  { derivative: "success", target: "succeed" },
  { derivative: "successful", target: "succeed" },
]);

const derivativeHeadwords = new Map(entries);
derivativeHeadwords.set("succeed", { id: "succeed", no: 40 });
const derivativeIndex = addDerivativeCrossReferenceAliases(derivativeHeadwords, derivativeReferences);
const resolveDerivative = (headword) => {
  const hit = derivativeIndex.get(headword.toLowerCase());
  return hit ? { found: true, ...hit } : { found: false };
};
const renderWithDerivatives = createAutoCrossRefRenderer(derivativeHeadwords.keys(), {
  resolve: resolveDerivative,
  derivativeReferences,
});
const derivativeLink = renderWithDerivatives("successは結果を表す。", { currentHeadword: "record" });
assert.match(
  derivativeLink,
  /^<a [^>]*href="#word-succeed"[^>]*data-headword="succeed"[^>]*><strong>success<\/strong><span class="ref-no"> \(no\.40\)<\/span><\/a>は/
);
assert.equal(
  renderWordListMarkup("success", { resolve: resolveDerivative }),
  '<a href="#word-succeed" class="ref" data-headword="success" data-word-id="succeed"><strong>success</strong><span class="ref-no"> (no.40)</span></a>'
);
assert.equal(
  renderWordListMarkup("succeed (成功), clean (きれいな)", { resolve: resolveDerivative }),
  '<a href="#word-succeed" class="ref" data-headword="succeed" data-word-id="succeed"><strong>succeed</strong><span class="ref-no"> (no.40)</span></a>, clean <span class="word-list-gloss">(きれいな)</span>'
);
assert.equal(
  renderWordListMarkup("clean（きれいな）", { resolve: resolveDerivative }),
  'clean <span class="word-list-gloss">(きれいな)</span>'
);
assert.equal(
  renderWordListMarkup("clean (きれいな、清潔な), ##succeed|success, achievement## (成功)", { resolve: resolveDerivative }),
  '<a href="#word-succeed" class="ref" data-headword="succeed" data-word-id="succeed"><strong>success, achievement</strong><span class="ref-no"> (no.40)</span></a>, clean <span class="word-list-gloss">(きれいな、清潔な)</span>'
);
assert.equal(
  renderWordListMarkup("##succeed|success## (成功)", { resolve: resolveDerivative }),
  '<a href="#word-succeed" class="ref" data-headword="succeed" data-word-id="succeed"><strong>success</strong><span class="ref-no"> (no.40)</span></a>'
);
assert.equal(
  renderWordListMarkup("clean (<img src=x>きれいな)", { resolve: resolveDerivative }),
  'clean <span class="word-list-gloss">(&lt;img src=x&gt;きれいな)</span>'
);
assert.doesNotMatch(
  renderWithDerivatives("successは派生名詞。", { currentHeadword: "succeed" }),
  /data-word-id="succeed"/
);

const independentSuccessIndex = new Map(derivativeHeadwords);
independentSuccessIndex.set("success", { id: "success", no: 41 });
const resolvedIndependentSuccess = addDerivativeCrossReferenceAliases(independentSuccessIndex, derivativeReferences);
assert.equal(resolvedIndependentSuccess.get("success").id, "success");

const directDerivativeHeadwords = new Map([
  ["possession", { id: "possession", no: 31 }],
  ["possess", { id: "possess", no: 277 }],
]);
const resolveDirectDerivative = (headword) => {
  const hit = directDerivativeHeadwords.get(headword.toLowerCase());
  return hit ? { found: true, ...hit } : { found: false };
};
assert.equal(
  renderDerivativeWordMarkup("possess", { resolve: resolveDirectDerivative }),
  '<a href="#word-possess" class="ref derivative-ref" data-headword="possess" data-word-id="possess"><strong>possess</strong><span class="ref-no"> (no. 277)</span></a>'
);
assert.equal(
  renderDerivativeWordMarkup("possessive", { resolve: resolveDirectDerivative }),
  "possessive"
);

const longestMatch = render("take offの用法とtakeを確認する。", { currentHeadword: "take" });
assert.match(longestMatch, /<a [^>]*data-headword="take off"[^>]*><strong>/);
assert.match(longestMatch, /<strong class="memo-current-headword">take<\/strong>を確認する/);
assert.doesNotMatch(longestMatch, /memo-current-headword">take<\/strong> off|>off<\/strong>/);

const referenceNumbers = render("(no. 221)と（No．221-1）は参照番号。");
assert.equal(
  referenceNumbers,
  '<span class="ref-no">(no. 221)</span>と<span class="ref-no">（No．221-1）</span>は参照番号。'
);
assert.doesNotMatch(referenceNumbers, /<strong[^>]*>no|<strong[^>]*>No/);

const url = "https://a.example/to/in-spite-of/";
assert.equal(render(url), url);

const pronunciation = render("動 //ɹɪfjúz//、名 //ɹɛ́fjus//。");
assert.match(
  pronunciation,
  /^動 <span class="pronunciation-inline">\/ɹɪfjúz\/<\/span>、名 <span class="pronunciation-inline">\/ɹɛ́fjus\/<\/span>。$/
);
assert.doesNotMatch(pronunciation, /\/\/|<strong>/);

const protectedHeadword = render("record //record//", { currentHeadword: "record" });
assert.match(protectedHeadword, /^<strong class="memo-current-headword">record<\/strong> <span class="pronunciation-inline">\/record\/<\/span>$/);
assert.doesNotMatch(protectedHeadword, /data-headword="record"|[\uE000-\uF8FF]/u);

const requestedExamples = render(
  "at/byは出来事・結果。keep O C。OをCのままにする。動詞の原形、名詞節。"
);
assert.equal(
  requestedExamples,
  '<strong>at</strong>/<strong>by</strong>は出来事・結果。<strong>keep</strong> <strong>O</strong> <strong>C</strong>。OをCのままにする。動詞の原形、名詞節。'
);

const placeholderContext = render("turn O Cは第5文型。S Vとする。O/Vingを取る。Cには形容詞を置く。");
assert.match(placeholderContext, /^<strong>turn<\/strong> <strong>O<\/strong> <strong>C<\/strong>は/);
assert.match(placeholderContext, /<strong>S<\/strong> <strong>V<\/strong>とする/);
assert.match(placeholderContext, /<strong>O<\/strong>\/<strong>Ving<\/strong>を取る/);
assert.match(placeholderContext, /。Cには形容詞を置く。$/);
assert.doesNotMatch(placeholderContext, /<strong>第5文型|<strong>形容詞|<strong>C<\/strong>には/);

const objectPlaceholders = render("Aに利益をもたらす。Bから奪う。give A B。A/B。");
assert.equal(
  objectPlaceholders,
  'Aに利益をもたらす。Bから奪う。<strong>give</strong> <strong>A</strong> <strong>B</strong>。<strong>A</strong>/<strong>B</strong>。'
);

const allEnglishWords = render("a different shoulder if should");
assert.equal(
  allEnglishWords,
  '<strong>a</strong> <strong>different</strong> <strong>shoulder</strong> <strong>if</strong> <strong>should</strong>'
);

const manualBold = render("これは**重要語**。**very important**。**O**を使う。**A**に。");
assert.equal(
  manualBold,
  'これは<strong>重要語</strong>。<strong>very important</strong>。<strong>O</strong>を使う。<strong>A</strong>に。'
);
assert.equal(stripMarkup("**重要**と*語根*"), "重要と語根");

const linkedWords = render("like と ##record##");
assert.match(linkedWords, /<a [^>]*data-headword="like"[^>]*><strong>/);
assert.match(linkedWords, /<a [^>]*data-headword="record"[^>]*><strong>/);

const japaneseLinkLabel = render("##record|記録##");
assert.match(japaneseLinkLabel, /^<a [^>]*data-headword="record"[^>]*>記録<span class="ref-no"> \(no\.20\)<\/span><\/a>$/);
assert.doesNotMatch(japaneseLinkLabel, /<strong>/);

const phrasalVerbLink = render("take off");
assert.match(phrasalVerbLink, /^<a [^>]*data-headword="take off"[^>]*><strong>/);
assert.doesNotMatch(phrasalVerbLink, />off<\/strong>/);

const protectedMarkup = render("//that Ving// と ##like##");
assert.match(protectedMarkup, /^<span class="pronunciation-inline">\/.*\/<\/span>/);
assert.doesNotMatch(protectedMarkup, /pronunciation-inline[^<]*<strong>|<strong>that<\/strong>|<strong>Ving<\/strong>/);
assert.match(protectedMarkup, /<a [^>]*data-headword="like"[^>]*><strong>/);
assert.doesNotMatch(protectedMarkup, /[\uE000-\uF8FF]/u);

console.log("Markup integration tests passed");

const resolveIdiomNumber = () => ({ found: true, type: "idiom", id: "idiom-1", no: "1" });
for (const html of [
  renderMarkup("##look up to O##", { resolve: resolveIdiomNumber }),
  renderWordListMarkup("look up to O", { resolve: resolveIdiomNumber }),
  renderDerivativeWordMarkup("look up to O", { resolve: resolveIdiomNumber }),
]) {
  assert.ok(html.includes('(熟 1)'));
  assert.ok(html.includes('href="#idiom-idiom-1"'));
  assert.ok(html.includes('data-idiom-id="idiom-1"'));
  assert.ok(!html.includes('data-word-id='));
}

// Memo policy: idioms win over component words and word phrase aliases.
const memoResolve = (target) => target === 'idiom:do A good' || target === 'idiom:benefit'
  ? {found:true,type:'idiom',id:'do-good',no:7}
  : ['do','good'].includes(target) ? {found:true,id:target,no:1} : {found:false};
const memoPolicy = createAutoCrossRefRenderer(['do','good','do A good'], {
  resolve:memoResolve, idiomReferences:['do A good'],
  phraseReferences:[{phrase:'do A good',target:'good'}],
});
const phraseMemo = memoPolicy('do A good / do A good / good', {currentHeadword:'do'});
assert.equal((phraseMemo.match(/data-idiom-id="do-good"/g) || []).length, 1);
assert.equal((phraseMemo.match(/data-word-id="good"/g) || []).length, 1);
assert.doesNotMatch(phraseMemo, /data-word-id="do"/);
assert.equal((memoPolicy('##idiom:benefit|benefit## / do A good').match(/class="ref-no"/g) || []).length, 1);
assert.equal((memoPolicy('do A good / ##idiom:benefit|benefit##').match(/class="ref-no"/g) || []).length, 1);
assert.equal((memoPolicy('do A good').match(/class="ref-no"/g) || []).length, 1); // fresh memo resets deduplication
assert.doesNotMatch(memoPolicy('good / do A good', {autoReferences:false}), /class="ref"/);
assert.equal((memoPolicy('good / ##good## / ##good##', {autoReferences:false}).match(/class="ref-no"/g) || []).length, 1);
console.log('Memo reference policy tests passed');

const saveMemo = render("save A BではBにtimeを置く。saveも使う。saved A B", {
  currentHeadword: "save", currentPhrases: ["save A", "save A B"],
});
assert.match(saveMemo, /^<strong class="memo-current-headword">save A B<\/strong>では/);
assert.match(saveMemo, /<strong class="memo-current-headword">save<\/strong>も/);
assert.doesNotMatch(saveMemo, /memo-current-headword">saved/);

// Non-link regions must not consume outside reference numbering or create highlights.
assert.equal(renderMarkup('==##genuine|label##==', {resolve}), 'label');
assert.equal(renderMarkup('==<script>alert(1)</script>==', {resolve}), '&lt;script&gt;alert(1)&lt;/script&gt;');
const noLinkMemo = render('==genuine== genuine ==take off==');
assert.equal((noLinkMemo.match(/<a /g) || []).length, 1);
assert.ok(noLinkMemo.startsWith('genuine '));
assert.ok(noLinkMemo.endsWith(' take off'));
assert.ok(!noLinkMemo.includes('<mark>'));
assert.equal(render('==**genuine**=='), '<strong>genuine</strong>');
console.log('Non-link region tests passed');

assert.equal(renderMarkup('::重要::'), '<mark>重要</mark>');
assert.ok(render('::genuine::').includes('<mark>'));
assert.equal(stripMarkup('==plain== ::highlight::'), 'plain highlight');

// Canonical tags: both forms share the old resolution and current-list numbering.
const {validateMarkup, extractCrossRefs} = await import('../../public/shared/markup.js');
for (const [canonical, legacy] of [
  ['[ref headword="record" /]', '##record##'],
  ['[ref]record[/ref]', '##record##'],
  ['[ref headword="record"]記録[/ref]', '##record|記録##'],
  ['[bold]重要[/bold]', '**重要**'],
  ['[italic]語根[/italic]', '*語根*'],
  ['[highlight]構文[/highlight]', '::構文::'],
  ['[nolink]record[/nolink]', '==record=='],
]) {
  assert.equal(renderMarkup(canonical, { resolve }), renderMarkup(legacy, { resolve }), canonical);
  assert.equal(validateMarkup(canonical).valid, true, canonical);
  assert.equal(validateMarkup(canonical).hasLegacy, false, canonical);
}
assert.equal(render('[ref headword="record" /]、[ref]record[/ref]'), render('##record##、##record##'));
assert.equal(render('[ref headword="record"]記録[/ref]'), render('##record|記録##'));
assert.equal(render('[nolink]record[/nolink] record'), render('==record== record'));
assert.equal(render('[bold]very important[/bold]'), '<strong>very important</strong>');
assert.equal(render('record [ipa]ˈrek.ɔːd[/ipa]', {currentHeadword:'record'}), render('record //ˈrek.ɔːd//', {currentHeadword:'record'}));
assert.equal(render('[ipa delimiter="bracket"]ˈteɪk[/ipa]'), '<span class="pronunciation-inline">[téɪk]</span>');
assert.equal(renderMarkup('[ipa]ˈteɪk[/ipa]'), '<span class="pronunciation-inline">/téɪk/</span>');
assert.equal(renderMarkup('[bold][italic]record[/italic][/bold]'), '<strong><em>record</em></strong>');
assert.equal(renderMarkup('[nolink][ref]record[/ref] [bold]語[/bold][/nolink]',{resolve}), 'record <strong>語</strong>');
assert.doesNotMatch(render('[nolink][ref]record[/ref][/nolink]',{currentHeadword:'record'}), /class="ref"|<strong>/);
assert.equal(renderMarkup('[ref headword="idiom:look up to O" /]',{resolve:resolveIdiomNumber}), renderMarkup('##idiom:look up to O##',{resolve:resolveIdiomNumber}));
assert.deepEqual(extractCrossRefs('[ref]record[/ref] ##like## [nolink][ref]genuine[/ref] ##in##[/nolink] ==[ref]have[/ref]=='), ['record','like']);
assert.equal(validateMarkup('##record## [bold]意味[/bold]').hasLegacy,true);
assert.equal(stripMarkup('[bold]太字[/bold] [ref headword="record"]記録[/ref] [ipa]ˈrek.ɔːd[/ipa]'), '太字 記録 /ˈrek.ɔːd/');
assert.equal(renderWordListMarkup('[ref headword="succeed"]success, achievement[/ref] (成功), clean (きれいな)', { resolve: resolveDerivative }), renderWordListMarkup('##succeed|success, achievement## (成功), clean (きれいな)',{resolve:resolveDerivative}));
assert.equal(renderDerivativeWordMarkup('[ref]record[/ref]',{resolve}), renderDerivativeWordMarkup('##record##',{resolve}));
assert.equal(renderWordListMarkup('[nolink]record[/nolink]',{resolve}), 'record');
assert.equal(renderDerivativeWordMarkup('[nolink]record[/nolink]',{resolve}), 'record');
assert.equal(renderMarkup('[A] [S V] [that節] [unknown]'), '[A] [S V] [that節] [unknown]');
assert.equal(validateMarkup('[A] [S V] [that節] [unknown]').valid,true);
assert.equal(renderMarkup('[S [bold]V[/bold]]'), '[S <strong>V</strong>]');
assert.equal(validateMarkup('[bold bad\ntext').valid,false);
assert.equal(renderMarkup('\\[bold]text\\[/bold]'), '[bold]text[/bold]');
for (const bad of ['[ref /]', '[ref headword=record /]', '[ref headword="record" typo="x" /]', '[ipa delimiter="wrong"]a[/ipa]', '[ipa]/a/[/ipa]', '[highlight /]', '[bold]x[/italic]', '[ref][bold]record[/bold][/ref]', '[unknown /]', '[unknown]text[/unknown]', '[unknown attr="test"]', '[bold']) {
  const check = validateMarkup(bad);
  assert.equal(check.valid, false, bad);
  assert.ok(check.issues.length > 0, bad);
  assert.equal(renderMarkup(bad,{resolve}), bad.replaceAll('"','&quot;'), bad);
  assert.equal(render(bad), bad.replaceAll('"','&quot;'), bad);
}
assert.equal(renderMarkup('[bold]<img src=x onerror=alert(1)>[/bold]'),'<strong>&lt;img src=x onerror=alert(1)&gt;</strong>');
assert.doesNotMatch(renderMarkup('[ref headword="record"]<script>bad</script>[/ref]',{resolve}), /<script>/);
assert.doesNotMatch(renderMarkup('[ref headword="bad\' onclick=\'alert(1)" /]',{resolve}), /onclick='alert/);
assert.equal(render('[bold]https://a.example/record[/bold]'), '<strong>https://a.example/record</strong>');

// Real reading-view/editor/static-chapter entry points render the same memo output.
const {chapterContext} = await import('../../public/viewer/static-chapter.js');
const {renderWordEntry} = await import('../../public/viewer/word-entry.js');
const {renderIdiomEntry} = await import('../../public/viewer/idiom-entry.js');
const memo = '[ref headword="record" /]、[highlight]重要[/highlight]、[ipa]ˈrek.ɔːd[/ipa]。';
const fixtureIndex={words:[{id:'word1',spelling:'sample',branch:0,seqNo:'1'},{id:'word2',spelling:'record',branch:0,seqNo:'2'}]};
const context = chapterContext(fixtureIndex,null,{notes:memo});
const entry={id:'word1',spelling:'sample',seqNo:'1',senses:[{pos:'名',meaning:'見本',isPrimary:true}],notes:memo};
for (const html of [renderWordEntry(entry,context),renderWordEntry(entry,{...context,edit:{selected:true}}),
  renderIdiomEntry({key:'idiom1',phrase:'sample phrase',meanings:[{meaning:'見本'}],notes:memo},context.origin,{resolve:context.resolveRef,renderNotes:context.renderNotesMarkup})]) {
  assert.match(html,/data-word-id="word2"/);
  assert.match(html,/<mark>重要<\/mark>/);
  assert.match(html,/<span class="pronunciation-inline">\/rékɔːd\/<\/span>/);
  assert.doesNotMatch(html.replace(/data-haystack="[^"]*"/g, ""),/\[ref headword=|\[ipa\]|[\uE000-\uF8FF]/u);
}
assert.equal(context.dependencies.has('record'),true);
console.log('Canonical bracket markup, diagnostic, and real entry render tests passed');

// Current memo renderer deliberately ignores inferred headwords, phrases and current-entry emphasis.
const {createMemoRenderer}=await import('../../public/shared/markup.js');
const explicitMemo=createMemoRenderer({resolve});
const bareMemo='record / take off / genuine / [S V] A/O/Ving (no. 221) https://a.example/record';
assert.equal(explicitMemo(bareMemo,{currentHeadword:'record',currentPhrases:['take off']}),bareMemo);
assert.equal(explicitMemo('record [bold]record[/bold] [italic]語根[/italic] [highlight]重要[/highlight]'),'record <strong>record</strong> <em>語根</em> <mark>重要</mark>');
assert.match(explicitMemo('record [ref]record[/ref]'),/^record <a [^>]*data-word-id="record"/);
assert.equal((explicitMemo('[ref]record[/ref] ##record##').match(/class="ref-no"/g)||[]).length,1);
assert.equal(explicitMemo('[nolink][ref]record[/ref][/nolink] ==##record##=='),'record record');
assert.equal(explicitMemo('[ipa]ˈteɪk[/ipa] //ˈteɪk//'),'<span class="pronunciation-inline">/téɪk/</span> <span class="pronunciation-inline">/téɪk/</span>');
assert.equal(explicitMemo('**重要** *port* ::構文::'),'<strong>重要</strong> <em>port</em> <mark>構文</mark>');
assert.equal(explicitMemo('https://example.com/**word**'),'https://example.com/**word**');
assert.equal(explicitMemo('[ref]record'), '[ref]record');
assert.doesNotMatch(explicitMemo('<script>alert(1)</script>'),/<script>/);
console.log('Explicit-only memo policy: literal English/grammar/URL, references/styles/IPA and legacy compatibility passed');

// Etymology normalizes only visible parentheses, including rendered labels.
const etymologyRaw = '[italic]port[/italic]（運ぶ） [ref headword="root（原形）"]語根（例）[/ref] <b>（文字）</b> (既存)';
const etymologyResolve = headword => {
  assert.equal(headword, 'root（原形）');
  return {found:true,id:'root（id）',no:2};
};
const etymologyHtml = renderEtymologyMarkup(etymologyRaw,{resolve:etymologyResolve});
assert.match(etymologyHtml, /<em>port<\/em>\(運ぶ\)/);
assert.match(etymologyHtml, /data-headword="root（原形）" data-word-id="root（id）">語根\(例\)/);
assert.match(etymologyHtml, /&lt;b&gt;\(文字\)&lt;\/b&gt;\(既存\)/);
assert.match(renderMarkup(etymologyRaw,{resolve:etymologyResolve}), /（運ぶ）/);
assert.equal(renderEtymologyMarkup('（a (b)） [bold]（c）[/bold]'), '(a(b))<strong>(c)</strong>');
assert.equal(renderEtymologyMarkup(''), '');
assert.equal(renderEtymologyMarkup('[italic]（未閉）'), '[italic](未閉)');
console.log('Etymology display: half-width parentheses, preserved references, source and escaping passed');

// Formula display is compact across markup boundaries; meaningful English
// spaces, newline, reference ID/attributes, and memo spacing are preserved.
assert.equal(renderEtymologyMarkup('sess （座る） + ion（こと）'), 'sess(座る)+ion(こと)');
assert.equal(renderEtymologyMarkup('[italic]sess[/italic] （座る） + [bold]ion[/bold]（こと） → 動作'), '<em>sess</em>(座る)+<strong>ion</strong>(こと)→動作');
assert.equal(renderEtymologyMarkup('root（sit down） + suffix（a thing）\n由来'), 'root(sit down)+suffix(a thing)\n由来');
assert.match(etymologyHtml, /class="ref-no"> \(no\.2\)<\/span>/);
assert.equal(explicitMemo('意味（補足） A + B （例）'), '意味(補足) A + B (例)');
assert.equal(explicitMemo('[bold]意味（補足）[/bold]'), '<strong>意味(補足)</strong>');
const memoWithTarget='[ref headword="root（原形）"]語根（例）[/ref]';
const memoWithLink=createMemoRenderer({resolve:etymologyResolve})(memoWithTarget);
assert.match(memoWithLink, /data-headword="root（原形）"/);
assert.match(memoWithLink, /語根\(例\)/);
assert.equal(explicitMemo('https://example.com/path(a) （参照）'), 'https://example.com/path(a) (参照)');
console.log('Compact etymology and half-width memo typography passed');

// Meaning-only half-width display preserves stored gloss and markup targets.
assert.equal(renderMeaningMarkup('（損害など）を被る'), '<span class="meaning-parenthetical">(損害など)</span>を被る');
assert.equal(renderMeaningMarkup('[bold]（補足）[/bold]'), '<strong><span class="meaning-parenthetical">(補足)</span></strong>');
assert.equal(renderMeaningMarkup('主（補足(入れ子)あり）末'), '主<span class="meaning-parenthetical">(補足(入れ子)あり)</span>末');
assert.equal(renderMeaningMarkup('主（[bold]太字[/bold][italic]斜体[/italic]）末'), '主<span class="meaning-parenthetical">(</span><strong><span class="meaning-parenthetical">太字</span></strong><em><span class="meaning-parenthetical">斜体</span></em><span class="meaning-parenthetical">)</span>末');
assert.equal(renderMeaningMarkup('未対応（開き'), '未対応(開き');
assert.equal(renderMeaningMarkup('閉じ）未対応'), '閉じ)未対応');
assert.equal(renderMeaningMarkup('https://example.test/path(a) (補足)'), 'https://example.test/path(a) <span class="meaning-parenthetical">(補足)</span>');
const meaningRef = renderMeaningMarkup('前（[ref headword="target（id）"]参照[/ref] [ipa]ə[/ipa]）後',{resolve:()=>({found:true,id:'target（id）',no:2})});
assert.match(meaningRef,/data-word-id="target（id）"/);
assert.match(meaningRef,/class="pronunciation-inline"><span class="meaning-parenthetical">\/ə\/<\/span><\/span>/);
assert.match(meaningRef,/<span class="meaning-parenthetical">参照<\/span>/);
assert.equal(meaningRef.replace(/<[^>]*>/g,''),'前(参照 (no.2) /ə/)後');
assert.equal(renderMarkup('（損害など）を被る'), '（損害など）を被る');
console.log('Meaning display parentheses passed; generic markup unchanged');
