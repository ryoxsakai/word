import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

import {
  navigationSectionKeys,
  sectionNumberRanges,
  wordIdFromHash,
} from "../../public/viewer/navigation.js";

const sections = [
  { key: 0, count: 1 },
  { key: 1, count: 20 },
  { key: "2", count: 1 },
  { key: 3, count: 20 },
];
assert.deepEqual(navigationSectionKeys(sections, 0), ["0"]);
assert.deepEqual(navigationSectionKeys(sections, "2"), ["0", "1", "2"]);
assert.deepEqual(navigationSectionKeys(sections, 3), ["1", "2", "3"]);
assert.deepEqual(navigationSectionKeys(sections, 3, 400), ["0", "1", "2", "3"]);
assert.deepEqual(navigationSectionKeys(sections, "none"), ["none"]);

const numberRanges = sectionNumberRanges([
  { sectionKey: "first", seqNo: "1" },
  { sectionKey: "first", seqNo: "1-1" },
  { sectionKey: "first", seqNo: "2" },
  { sectionId: 20, seqNo: "3" },
  { sectionId: 20, seqNo: "20" },
  { sectionId: 20, seqNo: "20-1" },
]);
assert.deepEqual(numberRanges.get("first"), { first: "1", last: "2" });
assert.deepEqual(numberRanges.get("20"), { first: "3", last: "20" });

assert.equal(wordIdFromHash("#word-take%20off"), "take off");
assert.equal(wordIdFromHash("#word-record"), "record");
assert.equal(wordIdFromHash("#section-2"), null);
assert.equal(wordIdFromHash("#word-"), null);

const appSource = await readFile(new URL("../../public/viewer/app.js", import.meta.url), "utf8") + await readFile(new URL("../../public/viewer/word-entry.js", import.meta.url), "utf8");
const badgeSource = await readFile(new URL("../../public/shared/vector-badges.js", import.meta.url), "utf8");
const noteBadgeMapping = badgeSource.match(/const NOTE_LABELS = Object\.freeze\((\{[^\n]+\})\);/);
assert.ok(noteBadgeMapping);
const badgeLabels = Function(`return (${noteBadgeMapping[1]});`)();
assert.deepEqual(badgeLabels, {派生語:'派',不規則:'活',語源:'源',類義語:'類',同義語:'類',対義語:'対',関連語:'関',メモ:'メ',選定類義語:'類',選定反義語:'反',選定別形:'別形'});
assert.match(badgeSource, /badge\.setAttribute\('aria-label',\s*full\)/);
assert.match(appSource, /import \{ vectorizeBadges \} from "\.\.\/shared\/vector-badges\.js"/);
const styleSource = await readFile(new URL("../../public/viewer/style.css", import.meta.url), "utf8");
const indexSource = await readFile(new URL("../../public/index.html", import.meta.url), "utf8");

const navigateToWordSource = appSource.slice(
  appSource.indexOf("async function navigateToWord"),
  appSource.indexOf("async function openWordFromWebMCP")
);
assert.ok(navigateToWordSource.includes("await prepareNavigationSection"));
assert.ok(navigateToWordSource.includes("await scrollToNavigationTarget"));
assert.ok(
  navigateToWordSource.indexOf("await prepareNavigationSection") <
    navigateToWordSource.indexOf("await scrollToNavigationTarget"),
  "the target section must finish loading before the word is scrolled into view"
);
assert.ok(
  navigateToWordSource.indexOf("await prepareNavigationSection") <
    navigateToWordSource.indexOf("history.pushState"),
  "the history entry must not be created until required section loads succeed"
);
assert.ok(
  navigateToWordSource.indexOf("history.pushState") <
    navigateToWordSource.indexOf("await scrollToNavigationTarget"),
  "the original scroll position must be captured before moving to the target"
);
assert.match(appSource, /firstSectionKey[\s\S]*data-nav-section-key/);
assert.match(appSource, /window\.addEventListener\("hashchange"/);
assert.match(appSource, /sectionPromises\.entries\(\)[\s\S]*<= targetIndex/);
assert.match(appSource, /clearNavigationAnchors\(\);[\s\S]*target\.scrollIntoView\(\{ behavior: "auto", block \}\)/);
assert.match(appSource, /while \(cursor < keys\.length && shouldContinue\(\)\)/);
assert.match(appSource, /generation === searchGeneration && listId === state\.currentListId/);
assert.match(appSource, /generation === lazyLoadGeneration && listId === state\.currentListId/);
assert.match(appSource, /lazyLoadGeneration \+= 1;[\s\S]*lazySectionObserver\?\.disconnect\(\)/);
assert.match(appSource, /results\.find\(\(result\) => result\.status === "rejected"\)/);
assert.match(appSource, /if \(failedLoad\)[\s\S]*clearNavigationAnchors\(\);[\s\S]*setupLazySectionObserver\(\)/);
assert.match(appSource, /cancelOnMissing[\s\S]*navigationGeneration \+= 1;[\s\S]*setupLazySectionObserver\(\)/);
assert.match(appSource, /navigationSectionKeys\(state\.sections, targetKey, window\.innerHeight \/ 2\)/);
assert.match(appSource, /if \(!target\)[\s\S]*clearNavigationAnchors\(\);[\s\S]*setupLazySectionObserver\(\)/);
assert.match(styleSource, /\.section-group\.is-navigation-anchor\s*\{[\s\S]*content-visibility:\s*visible/);

const contentsNavSource = appSource.slice(
  appSource.indexOf("function renderContentsNav"),
  appSource.indexOf("function setupSectionObserver")
);
assert.match(contentsNavSource, /state\.groups/);
assert.match(contentsNavSource, /contents-subgroup/);
assert.match(contentsNavSource, /data-nav-target="group-/);
assert.match(contentsNavSource, /contents-section[\s\S]*is-grouped/);
assert.match(contentsNavSource, /sectionNumberRanges\(state\.indexWords\)/);
assert.match(contentsNavSource, /title="登録ナンバー"/);
assert.match(contentsNavSource, /class="book-toc-word-range" aria-label="単語番号 \$\{escapeHtml\(numberRangeText\)\}"/);

const bottomNavSource = appSource.slice(
  appSource.indexOf("function setBottomNavContent"),
  appSource.indexOf("function renderContentsNav")
);
assert.match(bottomNavSource, /data-index-target/);
assert.match(bottomNavSource, /索引の頭文字/);
assert.match(appSource, /function setupIndexObserver\(\)[\s\S]*dataset\.indexKey/);
assert.match(styleSource, /\.index-group\s*\{[^}]*scroll-margin-top:/);

const sectionShellSource = appSource.slice(
  appSource.indexOf("function renderSectionShells"),
  appSource.indexOf("function sectionCacheKey")
);
assert.match(sectionShellSource, /group-divider/);
assert.match(sectionShellSource, /group-title/);
assert.match(sectionShellSource, /data-group-key/);
assert.match(sectionShellSource, /hierarchyIcon\("chapter"\)/);
assert.match(sectionShellSource, /hierarchyIcon\("group"\)/);
assert.match(sectionShellSource, /hierarchyIcon\("section"\)/);
assert.match(sectionShellSource, /role="heading" aria-level="2"/);
assert.match(sectionShellSource, /role="heading" aria-level="3"/);
assert.match(sectionShellSource, /role="heading" aria-level="4"/);
assert.match(sectionShellSource, /chapter-tone-/);
assert.doesNotMatch(sectionShellSource, /単語一覧/);
assert.match(styleSource, /\.contents-section\.is-grouped\s*\{/);
assert.match(styleSource, /\.contents-chapter\s*\{[\s\S]*font-weight:\s*800/);
assert.match(styleSource, /\.contents-subgroup\s*\{[\s\S]*border-left:\s*3px/);
assert.match(styleSource, /\.group-divider\s*\{/);
assert.match(styleSource, /\.chapter-divider::before,[\s\S]*\.chapter-divider::after/);
assert.match(styleSource, /\.section-group\.chapter-tone-2\s*\{/);
assert.match(styleSource, /--hierarchy-copy-column:\s*5\.55rem/);
assert.match(styleSource, /\.chapter-divider\s*\{[\s\S]*grid-template-columns:\s*var\(--hierarchy-copy-column\)/);
assert.match(styleSource, /\.group-divider\s*\{[\s\S]*grid-template-columns:\s*var\(--hierarchy-copy-column\)/);
assert.match(styleSource, /\.section-divider\s*\{[\s\S]*grid-template-columns:\s*var\(--hierarchy-copy-column\)/);
assert.match(styleSource, /\.label-divider::after\s*\{[\s\S]*flex:\s*1 1 auto/);

const labelDividerSource = appSource.slice(
  appSource.indexOf("function renderSectionEntriesHtml"),
  appSource.indexOf("function renderLoadedSection")
);
assert.match(labelDividerSource, /hierarchyIcon\("label"\)/);
assert.match(labelDividerSource, /role="heading" aria-level="5"/);
assert.doesNotMatch(labelDividerSource, /label-count/);
assert.doesNotMatch(labelDividerSource, /countByLabelKey/);
assert.doesNotMatch(labelDividerSource, /fa-solid fa-tag/);

for (const view of ["introduction", "structure", "badges", "app-guide", "toc"]) {
  assert.match(indexSource, new RegExp(`data-book-view="${view}"`));
  assert.match(indexSource, new RegExp(`data-view-panel="${view}"`));
}
assert.equal((indexSource.match(/class="book-page front-matter-page view-panel"/g) || []).length, 4);
assert.match(indexSource, /id="printBookBtn"/);
assert.match(indexSource, /id="printPartSelect"/);
assert.doesNotMatch(indexSource, /印刷モードを開く/);
assert.match(indexSource, /id="printPageSize"/);
assert.match(indexSource, /value="a4"/);
assert.match(indexSource, /value="b5"/);
assert.match(indexSource, /value="a5"/);
assert.match(indexSource, /id="printFontSize"/);
assert.match(indexSource, /id="printLineHeight"/);
assert.match(indexSource, /id="printPagination"/);
assert.match(indexSource, /value="standard" selected>標準（Chapter扉）/);
assert.match(indexSource, /value="compact">省スペース（連続）/);
assert.match(indexSource, /value="section">Sectionごと（従来）/);
assert.match(indexSource, /id="printExampleColumns"/);
assert.match(indexSource, /id="printTocColumns"[\s\S]*<option value="2">2段<\/option>/);
assert.match(indexSource, /選択範囲を印刷/);
assert.match(appSource, /const PRINT_SETTINGS_KEY = "vocab-viewer-print-settings-v1"/);
assert.match(appSource, /function readStoredPrintSettings\(\)[\s\S]*localStorage\.getItem\(PRINT_SETTINGS_KEY\)/);
assert.match(appSource, /function initialPrintSetting\(paramName\)[\s\S]*PAGE_PARAMS\.has\(paramName\)[\s\S]*storedPrintSettings\[paramName\]/);
assert.match(appSource, /function savePrintSettings\(\)[\s\S]*localStorage\.setItem\(PRINT_SETTINGS_KEY, JSON\.stringify\(settings\)\)/);
assert.match(appSource, /\.forEach\(\(control\) => control\.addEventListener\("change", handlePrintSettingChange\)\)/);
assert.match(indexSource, /value="toc">目次（単語番号）/);
assert.match(indexSource, /value="all">全体（軽量・目次は単語番号）/);
assert.match(indexSource, /value="all-paged">全体（版組・目次ページ番号あり）/);
assert.match(indexSource, /id="bookTocNav"/);
assert.match(indexSource, /class="book-toc-heading"[\s\S]*<h1>目次<\/h1>[\s\S]*id="bookTocNav"/);
const printOrder = [
  'id="bookIntroduction"',
  'id="bookStructure"',
  'id="bookBadges"',
  'id="bookAppGuide"',
  'id="bookToc"',
  'id="wordList"',
  'id="indexList"',
].map((item) => indexSource.indexOf(item));
assert.ok(printOrder.every((position) => position >= 0));
assert.deepEqual(printOrder, [...printOrder].sort((a, b) => a - b), "book parts must follow print order");

const printSource = appSource.slice(
  appSource.indexOf("async function printWholeBook"),
  appSource.indexOf("// ---- テーマ切り替え")
);
assert.match(printSource, /await loadAllSectionsForPrint/);
assert.match(printSource, /const unloaded = sectionKeys\.filter/);
assert.match(printSource, /document\.body\.classList\.add\("is-printing-book"\)/);
assert.match(printSource, /document\.fonts\?\.ready/);
assert.match(printSource, /window\.print\(\)/);
assert.ok(
  printSource.indexOf("await loadAllSectionsForPrint") < printSource.indexOf('classList.add("is-printing-book")'),
  "all sections must finish loading before the print layout is enabled"
);
assert.ok(
  printSource.indexOf('classList.add("is-printing-book")') < printSource.indexOf("window.print()"),
  "the complete book layout must be enabled before printing"
);

assert.match(contentsNavSource, /bookTocNav\.innerHTML = renderItems\(true\)/);
assert.match(contentsNavSource, /class="contents-chapter book-toc-link" href="#/);
assert.match(contentsNavSource, /class="contents-subgroup book-toc-link" href="#group-/);
assert.match(contentsNavSource, /class="contents-section book-toc-link/);
assert.match(contentsNavSource, /contents-chapter book-toc-link[\s\S]*hierarchyIcon\("chapter"\)/);
assert.match(contentsNavSource, /contents-subgroup book-toc-link[\s\S]*hierarchyIcon\("group"\)/);
assert.match(contentsNavSource, /book-toc-chapter chapter-tone-/);
assert.match(styleSource, /@page\s*\{[\s\S]*@bottom-center\s*\{\s*content:\s*none/);
assert.doesNotMatch(styleSource, /counter\(pages\)/);
assert.match(
  styleSource,
  /body\.is-printing-book \.book-toc-nav \.contents-section\.book-toc-link::after\s*\{[\s\S]*target-counter\(attr\(href\), page\)/
);
assert.doesNotMatch(
  styleSource,
  /body\.is-printing-book \.book-toc-link::after\s*\{[\s\S]*target-counter\(attr\(href\), page\)/
);
assert.match(
  styleSource,
  /data-print-engine="native"[\s\S]*\.contents-section \.book-toc-word-range\s*\{[\s\S]*display:\s*inline/
);
assert.match(
  styleSource,
  /data-print-part="toc"[\s\S]*\.contents-section \.book-toc-word-range\s*\{[\s\S]*display:\s*inline/
);
assert.match(styleSource, /body\.is-printing-book \.view-panel\s*\{\s*display:\s*block !important/);
assert.match(styleSource, /body\.is-printing-book \.front-matter-page[\s\S]*break-after:\s*page/);
assert.match(
  styleSource,
  /\.print-page-break-before\s*\{[\s\S]*break-before:\s*page;[\s\S]*page-break-before:\s*always/
);
assert.match(
  appSource,
  /const printPanels = \[\.\.\.document\.querySelectorAll\("body > \.view-panel"\)\];[\s\S]*classList\.add\("is-active"\)[\s\S]*setAttribute\("aria-hidden", "false"\)[\s\S]*classList\.toggle\("print-page-break-before", index > 0\)/
);
assert.match(styleSource, /@page print-a4\s*\{\s*size:\s*210mm 297mm/);
assert.match(styleSource, /@page print-b5\s*\{\s*size:\s*182mm 257mm/);
assert.match(styleSource, /@page print-a5\s*\{\s*size:\s*148mm 210mm/);
assert.match(styleSource, /@page print-a4-numbered\s*\{[\s\S]*@bottom-center\s*\{\s*content:\s*counter\(page\)/);
assert.match(styleSource, /@page print-b5-numbered\s*\{[\s\S]*@bottom-center\s*\{\s*content:\s*counter\(page\)/);
assert.match(styleSource, /@page print-a5-numbered\s*\{[\s\S]*@bottom-center\s*\{\s*content:\s*counter\(page\)/);
assert.match(styleSource, /body\.is-printing-book\[data-print-page-size="a4"\] > \.view-panel,\s*body\.is-printing-book\[data-print-page-size="a4"\] \.print-chapter-door\s*\{\s*page:\s*print-a4/);
assert.match(styleSource, /body\.is-printing-book\[data-print-page-size="b5"\] > \.view-panel,\s*body\.is-printing-book\[data-print-page-size="b5"\] \.print-chapter-door\s*\{\s*page:\s*print-b5/);
assert.match(styleSource, /body\.is-printing-book\[data-print-page-size="a5"\] > \.view-panel,\s*body\.is-printing-book\[data-print-page-size="a5"\] \.print-chapter-door\s*\{\s*page:\s*print-a5/);
assert.match(
  styleSource,
  /body\.is-printing-book\[data-print-part="all-paged"\]\[data-print-page-size="a4"\][\s\S]*page:\s*print-a4-numbered/
);
assert.match(styleSource, /\.print-progress-overlay\s*\{[\s\S]*position:\s*fixed/);
// Inspect the shared print block even when specialized layout rules follow it.
const sharedPrintStart = styleSource.indexOf("@media print {\n  html { font-size:");
assert.ok(sharedPrintStart >= 0);
const printStyleSource = styleSource.slice(sharedPrintStart);
assert.match(printStyleSource, /\.print-progress-overlay\s*\{\s*display:\s*none !important/);
assert.match(printStyleSource, /data-print-part="all-paged"[\s\S]*\.word-list[\s\S]*break-before:\s*page/);
assert.match(printStyleSource, /\.section-group > \.section-entries > \.entry\s*\{[\s\S]*border-top:\s*0;[\s\S]*border-bottom:\s*1px dashed/);
assert.match(printStyleSource, /\.section-group > \.section-entries > \.entry:last-child\s*\{\s*border-bottom:\s*0/);
assert.match(printStyleSource, /\.section-divider\s*\{[\s\S]*break-after:\s*avoid-page/);
assert.match(printStyleSource, /data-print-pagination="standard"[\s\S]*\.print-chapter-door\s*\{[\s\S]*break-inside:\s*auto;[\s\S]*break-after:\s*page/);
assert.match(printStyleSource, /\.print-chapter-door:not\(:first-child\)\s*\{[\s\S]*break-before:\s*page/);
assert.match(printStyleSource, /data-print-pagination="section"[\s\S]*\.section-group:not\(:first-of-type\)/);
assert.match(printStyleSource, /body:not\(\[data-print-pagination="section"\]\) \.entry\s*\{[\s\S]*break-inside:\s*auto/);
assert.match(printStyleSource, /body:not\(\[data-print-pagination="section"\]\) \.entry\s*\{[\s\S]*padding:\s*0\.78rem 0 0\.78rem 3\.3rem/);
assert.match(printStyleSource, /body:not\(\[data-print-pagination="section"\]\) \.entry-no\s*\{[\s\S]*width:\s*2\.75rem/);
assert.match(printStyleSource, /body:not\(\[data-print-pagination="section"\]\) \.section-entries\.has-print-entry-rail > \.print-entry-rail-line\s*\{\s*left:\s*1\.375rem/);
assert.match(printStyleSource, /\.section-entries\.has-print-entry-rail > \.print-entry-rail-line\s*\{[\s\S]*bottom:\s*0;[\s\S]*width:\s*1px/);
assert.match(printStyleSource, /\.print-running-header\s*\{[\s\S]*border-bottom:\s*0\.7mm solid var\(--print-header-color/);
assert.match(printStyleSource, /\.print-running-footer\s*\{[\s\S]*bottom:\s*3mm;[\s\S]*border-top:\s*0\.7mm solid var\(--print-header-color/);
assert.match(printStyleSource, /\.print-page-number-slot\s*\{[\s\S]*height:\s*4mm;[\s\S]*margin:\s*0 auto/);
assert.match(appSource, /function preparePrintHierarchy\(three = false\)[\s\S]*className = "print-heading-stack"[\s\S]*classList\.add\("print-chapter-door"\)[\s\S]*sectionGroup\.before\(chapterDivider\)/);
assert.match(appSource, /const firstChapterDoor = el\.wordList\.querySelector[\s\S]*el\.wordList\.before\(firstChapterDoor\)/);
assert.match(appSource, /className = "print-running-header"[\s\S]*meta\.chapter[\s\S]*meta\.section/);
assert.match(appSource, /chapter:\s*\[chapter\?\.name \|\| "Chapter", chapter\?\.subtitle\]\.filter\(Boolean\)\.join\(" "\)/);
assert.match(appSource, /group:\s*group \? \[group\.name, group\.subtitle\]\.filter\(Boolean\)\.join\(" "\) : ""/);
assert.match(appSource, /section:\s*\[section\.name \|\| "Section", section\.subtitle\]\.filter\(Boolean\)\.join\(" "\)/);
assert.match(appSource, /`\$\{meta\.chapter\} \/ \$\{meta\.group\}`/);
assert.match(appSource, /entries\.classList\.add\("has-print-entry-rail"\)/);
assert.match(appSource, /className = "print-entry-rail-line"[\s\S]*entries\.prepend\(rail\)/);
assert.match(appSource, /previousLastEntry\.dataset\.wordId === firstEntry\.dataset\.wordId[\s\S]*print-entry-fragment-continues/);
assert.match(appSource, /firstFragmentBlock[\s\S]*\.entry-card > \.example-list[\s\S]*print-fragment-first-block/);
assert.match(appSource, /className = "print-running-footer"[\s\S]*className = "print-page-number-slot"[\s\S]*pageElement\.append\(footer\)/);
assert.match(appSource, /function removeLeadingEmptyChapterPrintPages\(\)[\s\S]*PRINT_PART !== "chapter"[\s\S]*\.pagedjs_page_content[\s\S]*firstPage\.remove\(\)/);
assert.match(appSource, /afterRendered\(flow\)[\s\S]*removeLeadingEmptyChapterPrintPages\(\)/);
assert.match(printStyleSource, /\.entry-head,[\s\S]*\.notes-block\s*\{[\s\S]*break-inside:\s*avoid/);
assert.match(printStyleSource, /\.entry-content,[\s\S]*\.entry-notes\s*\{[\s\S]*break-inside:\s*auto/);
assert.match(printStyleSource, /\.entry-notes\s*\{[\s\S]*clear:\s*none;[\s\S]*display:\s*block/);
assert.match(printStyleSource, /\.entry\.print-entry-fragment-continuation \.print-fragment-first-block\s*\{\s*margin-top:\s*0 !important/);
assert.match(printStyleSource, /\.example-list\s*\{[\s\S]*--print-example-columns/);
assert.match(printStyleSource, /\.book-toc-nav\s*\{[\s\S]*columns:\s*var\(--print-toc-columns, 1\)/);
assert.match(printStyleSource, /\.book-toc-nav\s*\{[\s\S]*column-fill:\s*balance;[\s\S]*column-rule:\s*0\.35mm solid/);
assert.match(printStyleSource, /\.book-toc-nav > \.book-toc-chapter \+ \.book-toc-chapter\s*\{\s*margin-top:\s*0\.4rem/);
assert.match(printStyleSource, /\.book-toc-nav \.contents-chapter\s*\{[\s\S]*background:\s*linear-gradient\(115deg, var\(--chapter-color-deep\), var\(--chapter-color\)\) !important/);
assert.match(printStyleSource, /\.book-toc-nav \.contents-section\.book-toc-link\s*\{[\s\S]*margin-bottom:\s*0;[\s\S]*padding-top:\s*0\.22rem;[\s\S]*padding-bottom:\s*0\.22rem/);
assert.match(printStyleSource, /\.book-toc-nav \.contents-section\s*\{[\s\S]*border:\s*0 !important/);
assert.match(
  printStyleSource,
  /\.book-toc-heading\s*\{[\s\S]*break-after:\s*avoid-page;[\s\S]*page-break-after:\s*avoid/
);
assert.match(
  printStyleSource,
  /\.book-toc-nav\s*\{[\s\S]*break-before:\s*avoid-page;[\s\S]*page-break-before:\s*avoid/
);
assert.match(
  printStyleSource,
  /\.book-toc-nav > \.contents-group:first-child,[\s\S]*\.contents-group:first-child > \.book-toc-link:first-child[\s\S]*break-before:\s*avoid-page/
);
assert.match(printStyleSource, /\.index-columns\s*\{[\s\S]*column-fill:\s*auto/);
assert.match(printStyleSource, /\.index-group\s*\{\s*break-inside:\s*auto/);
assert.match(appSource, /const CROSSOVER_LIST_ID = "crossover-v3"/);
assert.match(appSource, /l\.id === CROSSOVER_LIST_ID/);
assert.match(appSource, /const initial = CROSSOVER_LIST_ID/);
assert.match(appSource, /PAGE_PARAMS\.get\("print"\) === "book"/);
assert.match(appSource, /PAGE_PARAMS\.get\("mode"\) === "print"/);
assert.match(appSource, /classList\.toggle\("is-print-mode", PRINT_UI_MODE\)/);
assert.match(appSource, /--print-font-size/);
assert.match(appSource, /--print-line-height/);
assert.match(appSource, /PRINT_PAGINATION_MODES = new Set\(\["standard", "compact", "section"\]\)/);
assert.match(appSource, /dataset\.printPagination = pagination/);
assert.match(appSource, /--print-example-columns/);
assert.match(appSource, /--print-toc-columns/);
assert.match(appSource, /PRINT_PAGE_SIZES = new Set\(\["a4", "b5", "a5"\]\)/);
assert.match(appSource, /PRINT_PAGE_DIMENSIONS = \{ a4: "210mm 297mm", b5: "182mm 257mm", a5: "148mm 210mm" \}/);
assert.match(appSource, /function applyDynamicPrintPageRule\(pageSize\)[\s\S]*dynamicPrintPageStyle[\s\S]*PRINT_PAGE_DIMENSIONS\[pageSize\][\s\S]*margin: 12mm 12mm 14mm/);
assert.match(appSource, /const pageNumberContent = PRINT_PART === "all-paged" \? "counter\(page\)" : "none"/);
assert.match(appSource, /applyPrintSettings\(\)[\s\S]*applyDynamicPrintPageRule\(pageSize\)/);
assert.match(appSource, /dataset\.printPageSize = pageSize/);
assert.match(appSource, /document\.body\.dataset\.printPageSize = pageSize/);
assert.match(appSource, /function setPrintProgress\(percent, label\)/);
assert.match(appSource, /clearTimeout\(printProgressHideTimer\)/);
assert.match(appSource, /function registerPagedProgressHandler\(sectionKeys\)/);
assert.match(appSource, /afterPageLayout\(pageElement\)/);
assert.match(appSource, /afterRendered\(flow\)/);
assert.match(appSource, /highestReportedPercent = Math\.max\(highestReportedPercent, calculatedPercent\)/);
assert.match(appSource, /setPrintProgress\(100, "印刷準備完了"\)/);
assert.match(indexSource, /id="printProgressOverlay"[\s\S]*id="printProgressBar"/);
assert.match(appSource, /url\.searchParams\.set\("pageSize", el\.printPageSize\.value\)/);
assert.match(appSource, /url\.searchParams\.set\("fontSize", el\.printFontSize\.value\)/);
assert.match(appSource, /url\.searchParams\.set\("lineHeight", el\.printLineHeight\.value\)/);
assert.match(appSource, /url\.searchParams\.set\("pagination", el\.printPagination\.value\)/);
assert.match(indexSource, /id="printLayout"/);
assert.match(appSource, /url\.searchParams\.set\("printLayout", normalizedPrintLayout/);
assert.match(appSource, /url\.searchParams\.set\("exampleColumns", el\.printExampleColumns\.value\)/);
assert.match(appSource, /url\.searchParams\.set\("tocColumns", el\.printTocColumns\.value\)/);
assert.match(appSource, /pagedjs@0\.4\.3/);
assert.match(printSource, /await window\.PagedPolyfill\.preview\(\)/);
assert.match(appSource, /function printSectionKeys\(\)/);
assert.match(appSource, /PRINT_PART === "all" \|\| PRINT_PART === "all-paged"/);
assert.match(appSource, /selected === "all-paged"/);
assert.match(appSource, /window\.confirm\("全体の版組には長い時間がかかり/);
assert.match(appSource, /String\(section\.chapterKey\) === String\(PRINT_CHAPTER_KEY\)/);
assert.match(appSource, /function prepareLightweightPrintDom\(three = false\)/);
assert.match(appSource, /function preparePrintIllustrationWrapping\(\)[\s\S]*printPagination === "section"[\s\S]*entryCard\.prepend\(illustration\)[\s\S]*has-print-anchored-illustration/);
assert.match(appSource, /preparePrintHierarchy\(three\);[\s\S]*if \(three\) prepareCrossoverThreeColumn\(el\.wordList\);[\s\S]*else \{[\s\S]*preparePrintEntryFlow\(\);[\s\S]*preparePrintIllustrationWrapping\(\);/);
assert.match(appSource, /\["index", "all", "all-paged"\]\.includes\(PRINT_PART\)/);
assert.match(appSource, /if \(!keepIds\.has\(panel\.id\)\) panel\.remove\(\)/);
// The bound Crossover booklet retains its short front Chapter guide but no
// standalone detailed TOC page. The reader/standalone route and other lists
// continue to use the existing navigation and independently printed TOC.
{
  const panelCode=appSource.slice(appSource.indexOf("function printPanelIds("),appSource.indexOf("function prepareLightweightPrintDom("));
  const panelVm=await import("node:vm");const c=panelVm.createContext({CROSSOVER_LIST_ID:"crossover-v3"});panelVm.runInContext(panelCode,c);
  for(const part of ["all","all-paged"]) {
    const ids=[...c.printPanelIds("crossover-v3",part)];
    assert.deepEqual(ids,["bookIntroduction","bookStructure","bookBadges","bookAppGuide","wordList","idiomList","indexList"]);
    assert.ok(c.printPanelIds("another",part).has("bookToc"));
  }
  assert.deepEqual([...c.printPanelIds("crossover-v3","front")],["bookIntroduction","bookStructure","bookBadges","bookAppGuide"]);
  assert.deepEqual([...c.printPanelIds("crossover-v3","toc")],["bookToc"]);
  assert.match(indexSource,/Chapter 1<\/strong>[\s\S]*?文法学習の重要語彙[\s\S]*?No\. 1–440/);
  assert.match(indexSource,/Chapter 2<\/strong>[\s\S]*?英文読解の基本語彙[\s\S]*?No\. 441–1240/);
  assert.match(indexSource,/Chapter 6<\/strong>[\s\S]*?医系関連語彙[\s\S]*?No\. 2761–3000/);
  assert.match(indexSource,/Chapter 5・6のフレーズはWebで確認/);
}

assert.match(appSource, /if \(view === "index" && !state\.indexRendered\) renderAlphabeticalIndex\(\)/);
assert.match(styleSource, /\.section-group:not\(:first-of-type\)\s*\{[\s\S]*break-before:\s*page/);
assert.match(styleSource, /data-print-engine="native"/);
assert.match(styleSource, /body\.is-print-mode \.book-print-settings\.print-mode-only/);
assert.match(styleSource, /font-size:\s*var\(--print-font-size, 10pt\)/);
assert.match(styleSource, /line-height:\s*var\(--print-line-height, 1\.5\)/);
assert.match(await readFile(new URL("../../public/viewer/word-entry.js", import.meta.url), "utf8"), /class="sense-number">\$\{formatSenseNumber\(index \+ 1\)\}/);
assert.match(appSource, /const CIRCLED_SENSE_NUMBERS = \["①", "②", "③"/);
assert.doesNotMatch(styleSource, /counter-reset:\s*sense-num/);
assert.match(indexSource, /shared\/qr\/crossover\.svg/);
assert.match(indexSource, /<title>crossover<\/title>/);
assert.match(indexSource, /<h1 class="brand-name">crossover<\/h1>/);
assert.match(indexSource, /id="listSelect"[^>]*hidden/);
assert.match(appSource, />AWL\$\{escapeHtml\(awlSublist\)\}<\/span>/);
assert.match(indexSource, /https:\/\/vocab\.lrnr\.jp\//);
assert.doesNotMatch(indexSource, /ナンバーについて/);
assert.match(indexSource, /医学部合格を目指す受験生のための英単語帳/);
assert.match(indexSource, /合格に必要な語彙を、読める力へ/);
assert.match(indexSource, /一周目：見出し語と中心義を確認する/);
const appGuideSource = indexSource.slice(indexSource.indexOf('id="bookAppGuide"'), indexSource.indexOf('id="bookToc"'));
assert.doesNotMatch(appGuideSource, /印刷|PDFに保存/);
assert.match(indexSource, /rel="manifest"/);

console.log("Viewer navigation integration tests passed");

 // Re-rendering word metadata must preserve the active tab's hamburger contents.
const { default: vm } = await import("node:vm");
const functionSource = (name, next) => appSource.slice(appSource.indexOf(name), appSource.indexOf(next, appSource.indexOf(name)));
let scrolledTo = "";
let closedMenus = 0;
let movedSection = "";
const menuState = {
  activeView: "idioms", indexWords: [], groups: [],
  chapters: [{ key: "word", name: "単語編", count: 1 }],
  sections: [{ key: "word-section", chapterKey: "word", name: "単語Section", count: 1 }],
};
let indexGroups = ["A", "B"].map(letter => ({
  id: "index-" + letter, dataset: { indexKey: letter },
  querySelector: () => ({ textContent: letter }),
}));
const menuEl = {
  contentsNav: { innerHTML: "" }, bookTocNav: { innerHTML: "" },
  indexList: { querySelectorAll: () => indexGroups },
};
const menuContext = vm.createContext({
  state: menuState, el: menuEl,
  escapeHtml: value => String(value), hierarchyIcon: () => "",
  hasAnyChapter: () => menuState.chapters.length > 0,
  hasAnySection: () => menuState.sections.length > 0,
  sectionNumberRanges: () => new Map(), setBottomNavContent() {},
  visibleIdiomGroups: () => [{ key: "idioms", name: "熟語編", subtitle: "", sections: [
    { key: "idiom-one", name: "Section 1", subtitle: "熟語セクション" },
  ] }],
  document: { getElementById: id => ({ scrollIntoView() { scrolledTo = id; } }) },
  closeContentsMenu() { closedMenus++; }, loadIdiomSection: async () => {},
  navigateToIdiomTarget(id) { scrolledTo = id; closedMenus++; },
  navigateToSection: async key => { movedSection = key; return true; },
  showToast(message) { throw new Error(message); },
});
vm.runInContext([
  functionSource("function renderIdiomNavigation()", 'el.idiomList.addEventListener'),
  functionSource("function navigateToIdiom(event)", "function setActiveView(view)"),
  functionSource("function renderIndexNav()", "function renderActiveBottomNav()"),
  contentsNavSource,
  functionSource("async function handleContentsNavigation(e)", 'el.contentsNav.addEventListener'),
].join("\n"), menuContext);
menuContext.renderContentsNav();
assert.match(menuEl.contentsNav.innerHTML, /熟語編/);
assert.doesNotMatch(menuEl.contentsNav.innerHTML, /単語編/);
assert.match(menuEl.bookTocNav.innerHTML, /単語編/, "print TOC remains word-based");
menuContext.renderContentsNav();
assert.match(menuEl.contentsNav.innerHTML, /熟語編/, "late word updates keep the idiom menu");
menuState.activeView = "index";
menuContext.renderContentsNav();
assert.match(menuEl.contentsNav.innerHTML, /data-index-target="index-A"/);
assert.match(menuEl.contentsNav.innerHTML, /data-index-target="index-B"/);
assert.doesNotMatch(menuEl.contentsNav.innerHTML, /単語編|熟語編/);
menuContext.renderContentsNav();
assert.match(menuEl.contentsNav.innerHTML, /data-index-target="index-B"/);
const click = (selector, dataset) => ({ target: { closest: query => query === selector
  ? { dataset, setAttribute() {}, removeAttribute() {} } : null } });
await menuContext.handleContentsNavigation(click("button[data-index-target]", { indexTarget: "index-B" }));
assert.equal(scrolledTo, "index-B");
assert.equal(closedMenus, 1);
await menuContext.handleContentsNavigation(click("button[data-idiom-target]", { idiomTarget: "idiom-section-idiom-one" }));
assert.equal(scrolledTo, "idiom-section-idiom-one");
assert.equal(closedMenus, 2);
menuState.activeView = "list";
menuContext.renderContentsNav();
assert.match(menuEl.contentsNav.innerHTML, /単語編/);
assert.doesNotMatch(menuEl.contentsNav.innerHTML, /data-index-target|data-idiom-target/);
await menuContext.handleContentsNavigation(click("button[data-nav-target]", { navSectionKey: "word-section", navTarget: "section-word-section" }));
assert.equal(movedSection, "word-section");
assert.equal(closedMenus, 3);
menuState.chapters = [];
menuState.sections = [];
menuState.activeView = "idioms";
menuContext.renderContentsNav();
assert.match(menuEl.contentsNav.innerHTML, /熟語編/, "an empty word book must not erase idiom navigation");
menuState.activeView = "index";
indexGroups = [];
menuContext.renderContentsNav();
assert.match(menuEl.contentsNav.innerHTML, /索引はありません/);
console.log("Tab-aware contents and word/idiom/index menu jumps passed");

// Startup must not wait for the notebook-list endpoint before requesting content.
{
  const { runInNewContext } = await import("node:vm");
  const calls = [];
  const cache = new Map();
  const data = { list: { id: "crossover-v3", name: "crossover" }, initialSection: { words: [] } };
  const context = {
    api: async path => { calls.push(path); return data; },
    CROSSOVER_LIST_ID: "crossover-v3", viewerIndexCache: cache, state: {},
    location: { hash: "" }, readingPosition: () => ({ start() {} }),
    el: { listSelect: { appendChild() {} } },
    document: { createElement: () => ({}) },
    selectList: async id => { assert.equal(cache.get(id), data); },
  };
  const source = appSource.slice(appSource.indexOf("async function loadLists()"), appSource.indexOf("function clearListCaches"));
  context.PRINT_UI_MODE = false; context.staticBootstrap = async () => null;
  await runInNewContext(source + "\nloadLists()", context);
  assert.deepEqual(calls, ["/lists/crossover-v3/viewer/index?initial=1"]);
}

// Idiom destinations load and render before scrolling, including rapid clicks.
{
  const sections = [{key: "a", groupKey: "g"}, {key: "b"}];
  const events = [], deferred = new Map();
  let revision = 0;
  const idiomState = {activeView: "idioms", currentListId: "book",
    idiomLoadedSectionKeys: new Set(), idiomSectionPromises: new Map()};
  const ctx = vm.createContext({state: idiomState, listLoadGeneration: 1,
    window: {innerHeight: 800},
    visibleIdiomGroups: () => [{key: "c", sections}],
    document: {getElementById: id => {
      const version = revision;
      return {closest: () => ({getBoundingClientRect: () => ({height: 2000}),
        classList: {add() {}, remove() {}}}),
        scrollIntoView: options => events.push({id, version, behavior: options.behavior})};
    }},
    closeContentsMenu() {}, afterBodyPaint: async () => {},
    renderIdioms() {revision++;}, setupIdiomLazyObserver() {},
    showToast: message => events.push({error: message}),
    loadIdiomSection(key) {
      if (!deferred.has(key)) {
        let resolve, reject;
        const promise = new Promise((yes, no) => {resolve = yes; reject = no;});
        deferred.set(key, {promise, resolve, reject});
      }
      return deferred.get(key).promise;
    },
  });
  vm.runInContext("let idiomNavigationGeneration = 0, idiomNavigationPending = false, idiomLazyObserver;\n" +
    functionSource("async function navigateToIdiomTarget", "function navigateToIndex"), ctx);
  const first = ctx.navigateToIdiomTarget("idiom-section-a");
  const second = ctx.navigateToIdiomTarget("idiom-section-b");
  assert.equal(events.length, 0, "no scroll before loading");
  deferred.get("a").resolve(); deferred.get("b").resolve();
  assert.equal(await first, false, "a superseded click cannot scroll");
  assert.equal(await second, true);
  assert.ok(events.every(e => e.id === "idiom-section-b" && e.version === 1 && e.behavior === "auto"),
    "scroll uses the freshly rendered destination without a competing smooth animation");
  for (const id of ["idiom-chapter-c", "idiom-group-g"]) {
    events.length = 0;
    assert.equal(await ctx.navigateToIdiomTarget(id), true);
    assert.equal(events.at(-1).id, id);
  }
  events.length = 0; deferred.clear();
  const failed = ctx.navigateToIdiomTarget("idiom-section-a");
  deferred.get("a").reject(new Error("offline"));
  assert.equal(await failed, false);
  assert.equal(events.length, 1);
  assert.match(events[0].error, /offline/);
  events.length = 0; deferred.clear();
  const stale = ctx.navigateToIdiomTarget("idiom-section-a");
  idiomState.currentListId = "other";
  deferred.get("a").resolve();
  assert.equal(await stale, false);
  assert.equal(events.length, 0, "a notebook change cancels the jump");
  assert.equal(ctx.navigateToIdiom({target: {closest: () => null}}), false);
  console.log("Idiom load-before-scroll, chapter/group, rapid-click, failure and stale navigation tests passed");
}
