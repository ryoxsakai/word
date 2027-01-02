import { prepareCompactIdiomPrint } from "./print-idioms.js";
import { prepareCrossoverThreeColumn, distributeCrossoverPrintPhrases, alignCrossoverHeadwordNumbers, installCrossoverChapterMarginRule, ensurePrintLayoutControl } from "./print-three-column.js";
import { readingPosition, alignReadingWord } from "../shared/reading-position.js";
import {hasEmbeddedChapter,staticBootstrap,staticChapterHtml,staticChapterDescriptor,applyStaticWordChapter,clearStaticChapterCache,activeStaticBootstrap,restoreStaticBootstrap,staticVersion,sameListVersion,adoptStaticVersion,revisionPath,staticSectionCacheToken} from './static-client.js';
import { renderWordEntry } from './word-entry.js';
import { vectorizeBadges } from "../shared/vector-badges.js";
import { createIdiomReferenceResolver } from "../shared/idiom-references.js";
import {
  addDerivativeCrossReferenceAliases,
  collectDerivativeCrossReferences,
  collectPhraseCrossReferences,
  createPhraseCrossReferenceResolver,
  createMemoRenderer,
  renderDerivativeWordMarkup,
  renderMarkup,
  normalizeMeaningTypography,
  renderWordListMarkup,
  escapeHtml,
} from "../shared/markup.js";
import { renderWordIllustration, prepareIllustrationsForPrint, setupIllustrationLoading } from "../shared/illustrations.js";
import { VIEWER_API_BASE } from "../shared/config.js";
import { idiomRelationLabel, idiomSelectionSearchText } from "../shared/idiom-selection-relations.js";
import { buildAlphabeticalIndexEntries } from "../shared/word-index.js";
import { groupIndexEntriesByLetter, renderIndexGroupsHtml } from "./index-layout.js";
import { selectCrossoverPrintIndex } from "./index-print-selection.js";
import { renderStressedSpelling } from "../shared/spelling-stress.js";
import { formatPronunciationWithAccents } from "../shared/pronunciation.js";
import { CEFR_LEVELS, cefrLevelClass, effectiveCefrLevel, matchLearningLevel } from "../shared/learning-tags.js";
import { groupDerivativeSenses } from "../shared/derivatives.js";
import { attachPullToRefresh } from "../shared/pull-to-refresh.js";
import { playPronunciation } from "../shared/speech.js";
import {
  registerVocabWebMCP,
  registeredWebMCPTools,
  unregisterVocabWebMCP,
  webMCPSupported,
} from "./webmcp.js";
import { createChapterCache } from "./chapter-cache.js";
import { afterBodyPaint } from "./startup.js";
import { navigationSectionKeys, sectionNumberRanges, wordIdFromHash } from "./navigation.js";
import { buildIdiomEntries, groupIdiomEntries, resolveIdiomReferences } from "../shared/idioms.js";
import { renderIdiomEntry } from "./idiom-entry.js";

const CACHE_ENABLED_KEY = "vocab-viewer-cache-enabled";
let cacheEnabled = true;
try { cacheEnabled = localStorage.getItem(CACHE_ENABLED_KEY) !== "0"; } catch {}
const chapterCache = createChapterCache();
let snapshotRevision = null;
let printSnapshotNotice = "";
const API = `${VIEWER_API_BASE}/api`;
const LAST_LIST_KEY = "vocab-viewer-last-list";
const THEME_KEY = "vocab-viewer-theme";
const FONT_SIZE_KEY = "vocab-viewer-font-size";
const PRINT_SETTINGS_KEY = "vocab-viewer-print-settings-v1";
const CROSSOVER_LIST_ID = "crossover-v3";
const PAGE_PARAMS = new URLSearchParams(window.location.search);
const PRINT_BOOK_MODE = PAGE_PARAMS.get("print") === "book";
const PRINT_UI_MODE = PAGE_PARAMS.get("mode") === "print" || PRINT_BOOK_MODE;
const PRINT_PART = PAGE_PARAMS.get("part") || "front";
const PRINT_CHAPTER_KEY = PAGE_PARAMS.get("chapter");
const PAGED_JS_URL = "https://cdn.jsdelivr.net/npm/pagedjs@0.4.3/dist/paged.polyfill.min.js";
const PRINT_PAGE_SIZES = new Set(["a4", "b5", "a5"]);
const PRINT_PAGINATION_MODES = new Set(["standard", "compact", "section"]);
const PRINT_PAGE_SIZE_LABELS = { a4: "A4", b5: "B5", a5: "A5" };
const PRINT_PAGE_DIMENSIONS = { a4: "210mm 297mm", b5: "182mm 257mm", a5: "148mm 210mm" };
const CIRCLED_SENSE_NUMBERS = ["①", "②", "③", "④", "⑤", "⑥", "⑦", "⑧", "⑨", "⑩", "⑪", "⑫", "⑬", "⑭", "⑮", "⑯", "⑰", "⑱", "⑲", "⑳"];
// 文字サイズ5段階（level -> --font-scale の倍率）。3が標準(等倍)。
const FONT_SCALES = { 1: 0.8, 2: 0.9, 3: 1, 4: 1.15, 5: 1.32 };

// 見出し階層専用の軽量SVG。外部のアイコンフォントに依存させず、画面と印刷で同じ形を保つ。
const HIERARCHY_ICONS = {
  chapter: `<svg class="hierarchy-icon hierarchy-icon-chapter" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path class="hierarchy-icon-fill" d="M3.75 5.4c2.9-.92 5.65-.45 8.25 1.3v12.1c-2.6-1.75-5.35-2.22-8.25-1.3V5.4Zm16.5 0c-2.9-.92-5.65-.45-8.25 1.3v12.1c2.6-1.75 5.35-2.22 8.25-1.3V5.4Z"/><path d="M3.75 5.4c2.9-.92 5.65-.45 8.25 1.3v12.1c-2.6-1.75-5.35-2.22-8.25-1.3V5.4Zm16.5 0c-2.9-.92-5.65-.45-8.25 1.3v12.1c2.6-1.75 5.35-2.22 8.25-1.3V5.4ZM12 6.7v12.1"/></svg>`,
  group: `<svg class="hierarchy-icon hierarchy-icon-group" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path class="hierarchy-icon-fill" d="m12 3.4 9 4.5-9 4.5-9-4.5 9-4.5Z"/><path d="m3 7.9 9-4.5 9 4.5-9 4.5-9-4.5Zm0 4.1 9 4.5 9-4.5M3 16.1l9 4.5 9-4.5"/></svg>`,
  section: `<svg class="hierarchy-icon hierarchy-icon-section" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path class="hierarchy-icon-fill" d="M6.5 3.5h11v17L12 17.2l-5.5 3.3v-17Z"/><path d="M6.5 3.5h11v17L12 17.2l-5.5 3.3v-17Z"/></svg>`,
  label: `<svg class="hierarchy-icon hierarchy-icon-label" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path class="hierarchy-icon-fill" d="M12.7 3.5H5.3c-1 0-1.8.8-1.8 1.8v7.4l7.8 7.8 9.2-9.2-7.8-7.8Z"/><path d="M12.7 3.5H5.3c-1 0-1.8.8-1.8 1.8v7.4l7.8 7.8 9.2-9.2-7.8-7.8Z"/><circle cx="8" cy="8" r="1.15"/></svg>`,
};

function hierarchyIcon(kind) {
  return HIERARCHY_ICONS[kind] || "";
}

function formatSenseNumber(number) {
  return CIRCLED_SENSE_NUMBERS[number - 1] || `(${number})`;
}

const BLANK_RE = /(＿{2,}|_{3,})/;

// リストを切り替えて戻った場合も再利用できる、ページ内の軽量キャッシュ。
// 永続キャッシュは版・Chapterハッシュに紐付け、通常更新では削除しない。
const viewerIndexCache = new Map();
const sectionResponseCache = new Map();
const staticIdiomSections = new Map();
let listLoadGeneration = 0;
let searchGeneration = 0;
let navigationGeneration = 0;
let lazyLoadGeneration = 0;
let navigationAnchorGroups = [];

const state = {
  lists: [],
  currentListId: null,
  indexWords: [],
  chapters: [],
  groups: [],
  sections: [],
  wordMetaById: new Map(),
  headwordIndex: new Map(),
  loadedSectionKeys: new Set(),
  sectionPromises: new Map(),
  wordIndex: new Map(), // spelling(lower) -> {id, no}
  renderNotesMarkup: null,
  search: "",
  searchMatches: null,
  eikenLevel: "all",
  indexRendered: false,
  idiomEntries: null,
  idiomGroups: [],
  idiomPromise: null,
  idiomSectionEntries: new Map(),
  idiomLoadedSectionKeys: new Set(),
  idiomSectionPromises: new Map(),
  activeView: "list", // "list" | "index" | front matter page
};

const el = {
  listSelect: document.getElementById("listSelect"),
  themeToggleBtn: document.getElementById("themeToggleBtn"),
  settingsToggle: document.getElementById("settingsToggle"),
  settingsMenu: document.getElementById("settingsMenu"),
  menuToggle: document.getElementById("menuToggle"),
  contentsMenu: document.getElementById("contentsMenu"),
  contentsNav: document.getElementById("contentsNav"),
  bookNav: document.getElementById("bookNav"),
  bookTocNav: document.getElementById("bookTocNav"),
  bookDescription: document.getElementById("bookDescription"),
  bookTitleNodes: document.querySelectorAll("[data-book-title]"),
  viewPanels: document.querySelectorAll("[data-view-panel]"),
  printBookBtn: document.getElementById("printBookBtn"),
  printPartSelect: document.getElementById("printPartSelect"),
  printPageSize: document.getElementById("printPageSize"),
  printFontSize: document.getElementById("printFontSize"),
  printLineHeight: document.getElementById("printLineHeight"),
  printPagination: document.getElementById("printPagination"),
  printLayout: ensurePrintLayoutControl(document),
  printExampleColumns: document.getElementById("printExampleColumns"),
  printTocColumns: document.getElementById("printTocColumns"),
  printStatus: document.getElementById("printStatus"),
  printProgressOverlay: document.getElementById("printProgressOverlay"),
  printProgressLabel: document.getElementById("printProgressLabel"),
  printProgressPercent: document.getElementById("printProgressPercent"),
  printProgressBar: document.getElementById("printProgressBar"),
  searchInput: document.getElementById("searchInput"),
  eikenFilter: document.getElementById("eikenFilter"),
  sectionNav: document.getElementById("sectionNav"),
  jumpForm: document.getElementById("jumpForm"),
  jumpInput: document.getElementById("jumpInput"),
  wordList: document.getElementById("wordList"),
  indexList: document.getElementById("indexList"),
  idiomList: document.getElementById("idiomList"),
  viewTabIdioms: document.getElementById("viewTabIdioms"),
  viewTabList: document.getElementById("viewTabList"),
  viewTabIndex: document.getElementById("viewTabIndex"),
  emptyMsg: document.getElementById("emptyMsg"),
  loadingMsg: document.getElementById("loadingMsg"),
  loadingProgress: document.getElementById("loadingProgress"),
  backToTopBtn: document.getElementById("backToTopBtn"),
  toast: document.getElementById("toast"),
  fontSizeSteps: document.getElementById("fontSizeSteps"),
  ptrIndicator: document.getElementById("ptrIndicator"),
};

const LOADING_DELAY_MS = 250;

function readStoredPrintSettings() {
  try {
    const settings = JSON.parse(localStorage.getItem(PRINT_SETTINGS_KEY) || "null");
    return settings && typeof settings === "object" && !Array.isArray(settings) ? settings : {};
  } catch {
    return {};
  }
}

const storedPrintSettings = readStoredPrintSettings();

function initialPrintSetting(paramName) {
  return PAGE_PARAMS.has(paramName) ? PAGE_PARAMS.get(paramName) : storedPrintSettings[paramName];
}

function boundedPrintSetting(rawValue, fallback, min, max) {
  const value = Number(rawValue);
  return Number.isFinite(value) && value >= min && value <= max ? value : fallback;
}

function boundedIntegerPrintSetting(rawValue, fallback, min, max) {
  const value = Number(rawValue);
  return Number.isInteger(value) && value >= min && value <= max ? value : fallback;
}

function normalizedPrintPageSize(rawValue) {
  return PRINT_PAGE_SIZES.has(rawValue) ? rawValue : "a4";
}

function normalizedPrintPagination(rawValue) {
  return PRINT_PAGINATION_MODES.has(rawValue) ? rawValue : "standard";
}

function applyDynamicPrintPageRule(pageSize) {
  let pageStyle = document.getElementById("dynamicPrintPageStyle");
  if (!pageStyle) {
    pageStyle = document.createElement("style");
    pageStyle.id = "dynamicPrintPageStyle";
    document.head.appendChild(pageStyle);
  }
  const pageNumberContent = PRINT_PART === "all-paged" ? "counter(page)" : "none";
  pageStyle.textContent = `@page {
    size: ${PRINT_PAGE_DIMENSIONS[pageSize]};
    margin: 12mm 12mm 14mm;
    @bottom-center {
      content: ${pageNumberContent};
      color: #666;
      font-family: "Kosugi Parentheses", "M PLUS 2", sans-serif;
      font-size: 8pt;
    }
  }`;
}

function applyPrintSettings() {
  const pageSize = normalizedPrintPageSize(el.printPageSize.value);
  const pagination = normalizedPrintPagination(el.printPagination.value);
  const fontSize = boundedPrintSetting(el.printFontSize.value, 10, 8, 14);
  const lineHeight = boundedPrintSetting(el.printLineHeight.value, 1.5, 1.2, 2);
  const exampleColumns = boundedIntegerPrintSetting(el.printExampleColumns.value, 2, 1, 3);
  const tocColumns = boundedIntegerPrintSetting(el.printTocColumns.value, 1, 1, 2);
  document.documentElement.dataset.printPageSize = pageSize;
  document.body.dataset.printPageSize = pageSize;
  document.documentElement.dataset.printPagination = pagination;
  document.body.dataset.printPagination = pagination;
  document.documentElement.style.setProperty("--print-font-size", `${fontSize}pt`);
  document.documentElement.style.setProperty("--print-line-height", String(lineHeight));
  document.documentElement.style.setProperty("--print-example-columns", String(exampleColumns));
  document.documentElement.style.setProperty("--print-toc-columns", String(tocColumns));
  applyDynamicPrintPageRule(pageSize);
}

function savePrintSettings() {
  const settings = {
    pageSize: normalizedPrintPageSize(el.printPageSize.value),
    fontSize: String(boundedPrintSetting(el.printFontSize.value, 10, 8, 14)),
    lineHeight: String(boundedPrintSetting(el.printLineHeight.value, 1.5, 1.2, 2)),
    pagination: normalizedPrintPagination(el.printPagination.value),
    printLayout: normalizedPrintLayout(el.printLayout?.value || initialPrintSetting("printLayout")),
    exampleColumns: String(boundedIntegerPrintSetting(el.printExampleColumns.value, 2, 1, 3)),
    tocColumns: String(boundedIntegerPrintSetting(el.printTocColumns.value, 1, 1, 2)),
  };
  try {
    localStorage.setItem(PRINT_SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // プライベートブラウズ等で保存できない場合も、現在の印刷操作は継続する。
  }
}

function normalizedPrintLayout(rawValue) {
  return rawValue === "vertical" ? "vertical" : "three";
}

function usesCrossoverThreeColumns(listId, part) {
  return listId === CROSSOVER_LIST_ID && ["chapter", "all", "all-paged"].includes(part)
    && normalizedPrintLayout(el.printLayout?.value || initialPrintSetting("printLayout")) === "three";
}

function syncPrintLayoutControls() {
  const part = PRINT_BOOK_MODE ? PRINT_PART : (el.printPartSelect.value.startsWith("chapter:") ? "chapter" : el.printPartSelect.value);
  const supported = state.currentListId === CROSSOVER_LIST_ID && ["chapter", "all", "all-paged"].includes(part);
  if (el.printLayout) el.printLayout.disabled = !supported;
  if (el.printTocColumns) el.printTocColumns.disabled = state.currentListId === CROSSOVER_LIST_ID && ["all", "all-paged"].includes(part);
  const three = usesCrossoverThreeColumns(state.currentListId, part);
  el.printExampleColumns.disabled = three;
  el.printPagination.querySelector('[value="standard"]').textContent = three ? "標準（Chapter帯）" : "標準（Chapter扉）";
}

function handlePrintSettingChange() {
  applyPrintSettings();
  savePrintSettings();
  syncPrintLayoutControls();
}

document.body.classList.toggle("is-print-mode", PRINT_UI_MODE);
el.printPageSize.value = normalizedPrintPageSize(initialPrintSetting("pageSize"));
el.printFontSize.value = String(boundedPrintSetting(initialPrintSetting("fontSize"), 10, 8, 14));
el.printLineHeight.value = String(boundedPrintSetting(initialPrintSetting("lineHeight"), 1.5, 1.2, 2));
el.printPagination.value = normalizedPrintPagination(initialPrintSetting("pagination"));
if (el.printLayout) el.printLayout.value = normalizedPrintLayout(initialPrintSetting("printLayout"));
el.printPartSelect.addEventListener("change", syncPrintLayoutControls);
el.printExampleColumns.value = String(boundedIntegerPrintSetting(initialPrintSetting("exampleColumns"), 2, 1, 3));
el.printTocColumns.value = String(boundedIntegerPrintSetting(initialPrintSetting("tocColumns"), 1, 1, 2));
[
  el.printPageSize,
  el.printFontSize,
  el.printLineHeight,
  el.printPagination,
  el.printLayout,
  el.printExampleColumns,
  el.printTocColumns,
].filter(Boolean).forEach((control) => control.addEventListener("change", handlePrintSettingChange));
applyPrintSettings();

let printProgressHideTimer;

function setPrintProgress(percent, label) {
  if (printSnapshotNotice) label = `${printSnapshotNotice} / ${label}`;
  if (printProgressHideTimer) {
    clearTimeout(printProgressHideTimer);
    printProgressHideTimer = undefined;
  }
  const value = Math.max(0, Math.min(100, Math.round(percent)));
  el.printProgressOverlay.hidden = false;
  el.printProgressLabel.textContent = label;
  el.printProgressPercent.textContent = `${value}%`;
  el.printProgressBar.value = value;
  el.printProgressBar.textContent = `${value}%`;
  if (el.printStatus?.isConnected) {
    el.printStatus.hidden = false;
    el.printStatus.textContent = `${label}（${value}%）`;
  }
}

function hidePrintProgress() {
  if (printProgressHideTimer) {
    clearTimeout(printProgressHideTimer);
    printProgressHideTimer = undefined;
  }
  el.printProgressOverlay.hidden = true;
}
let networkActivityDepth = 0;
let progressDelayTimer;
let progressFinishTimer;
let pageLoadingDepth = 0;
let pageLoadingTimer;

function renderLoadingSkeleton() {
  const skeletonList = el.loadingMsg.querySelector(".skeleton-list");
  if (!skeletonList || skeletonList.childElementCount) return;
  const entry = `
    <div class="skeleton-entry">
      <span class="skeleton-no skeleton-line"></span>
      <div class="skeleton-body">
        <span class="skeleton-headword skeleton-line"></span>
        <span class="skeleton-meaning skeleton-line"></span>
        <span class="skeleton-example skeleton-line"></span>
      </div>
    </div>`;
  skeletonList.innerHTML = entry.repeat(4);
}

function revealProgress() {
  if (networkActivityDepth === 0) return;
  el.loadingProgress.classList.remove("is-completing");
  el.loadingProgress.hidden = false;
}

function beginNetworkActivity() {
  networkActivityDepth += 1;
  if (networkActivityDepth > 1) return;
  clearTimeout(progressDelayTimer);
  clearTimeout(progressFinishTimer);
  if (!el.loadingProgress.hidden) {
    revealProgress();
    return;
  }
  progressDelayTimer = setTimeout(revealProgress, LOADING_DELAY_MS);
}

function endNetworkActivity() {
  networkActivityDepth = Math.max(0, networkActivityDepth - 1);
  if (networkActivityDepth > 0) return;
  clearTimeout(progressDelayTimer);
  if (el.loadingProgress.hidden) return;
  el.loadingProgress.classList.add("is-completing");
  progressFinishTimer = setTimeout(() => {
    if (networkActivityDepth > 0) return;
    el.loadingProgress.hidden = true;
    el.loadingProgress.classList.remove("is-completing");
  }, 180);
}

function revealPageLoading() {
  if (pageLoadingDepth === 0) return;
  el.loadingMsg.hidden = false;
  document.body.classList.add("is-loading");
}

function beginPageLoading() {
  if (hasEmbeddedChapter() && !state.currentListId) return;
  pageLoadingDepth += 1;
  el.wordList.setAttribute("aria-busy", "true");
  if (pageLoadingDepth > 1) return;
  clearTimeout(pageLoadingTimer);
  pageLoadingTimer = setTimeout(revealPageLoading, LOADING_DELAY_MS);
}

function endPageLoading() {
  pageLoadingDepth = Math.max(0, pageLoadingDepth - 1);
  if (pageLoadingDepth > 0) return;
  clearTimeout(pageLoadingTimer);
  document.body.classList.remove("is-loading");
  el.loadingMsg.hidden = true;
  el.wordList.setAttribute("aria-busy", "false");
}

if (!hasEmbeddedChapter()) renderLoadingSkeleton();
setupIllustrationLoading(document.body);

async function api(path, options = {}) {
  const pinned = /^\/lists\/[^/]+\/(?:viewer\/|idioms(?:\/|$)|words\/full)/.test(path);
  const revision = pinned ? (!PRINT_UI_MODE ? (activeStaticBootstrap()?.revision||snapshotRevision) : snapshotRevision) : null;
  if (pinned && !revision) throw new Error("閲覧版を確認できません。最新版を読み込んでください。");
  const requestPath = revisionPath(path, revision);
  const expectedListVersion=(!PRINT_UI_MODE&&pinned)?staticSectionCacheToken():null;
  const fetchPinned=(request,opts)=>requestApi(request,{...opts,expectedListVersion});
  const match = path.match(/\/(viewer|idioms)\/index\?initial=1$/);
  if (match && !PRINT_UI_MODE && cacheEnabled) return chapterCache.load(`${API}${path}:${revision}`, requestPath, match[1], fetchPinned, {...options, immutable:true});
  const section = path.match(/\/(viewer|idioms)\/sections\/([^/?]+)$/);
  if (section && !PRINT_UI_MODE && cacheEnabled) {
    const token=staticSectionCacheToken(section[1],decodeURIComponent(section[2]))||revision;
    return chapterCache.load(`${API}${path}:${token}`, requestPath, "section", fetchPinned, {...options, immutable:true});
  }
  return fetchPinned(requestPath, options);
}

async function requestApi(path, { forceRefresh = false, silent = false, expectedListVersion = null } = {}) {
  if (!silent) beginNetworkActivity();
  try {
    let pinnedRevision=new URLSearchParams(path.split("?")[1]||"").get("revision");
    let res=await fetch(`${API}${path}`,{cache:forceRefresh?"reload":"default"});
    if (res.status===410&&pinnedRevision&&!PRINT_UI_MODE) {
      const list=state.currentListId||CROSSOVER_LIST_ID;
      const generation=listLoadGeneration;
      const status=await staticVersion(list);
      if(generation===listLoadGeneration&&expectedListVersion===staticSectionCacheToken()&&adoptStaticVersion(list,status)) {
        const [pathname,query]=path.split("?");
        const params=new URLSearchParams(query);params.set("revision",status.revision);
        pinnedRevision=status.revision;snapshotRevision=status.revision;
        res=await fetch(`${API}${pathname}?${params}`,{cache:"reload"});
      }
    }
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      const error = new Error(body.error || `HTTP ${res.status}`);
      error.status = res.status;
      throw error;
    }
    if(pinnedRevision&&res.headers.get("x-viewer-revision")!==pinnedRevision)throw new Error("閲覧版が一致しません");
    return await res.json();
  } finally {
    if (!silent) endNetworkActivity();
  }
}

function resolveRef(headword) {
  const hit = state.wordIndex.get(headword.toLowerCase());
  if (!hit) {
    const idiom = state.idiomResolver?.(headword);
    if (idiom?.found || /^(?:word|idiom):/i.test(headword)) return idiom || { found: false };
    return state.phraseResolver?.(headword) || { found: false };
  }
  return { found: true, id: hit.id, no: hit.no };
}

function resolveHeadwordRef(headword) {
  const hit = state.headwordIndex.get(headword.toLowerCase());
  if (!hit) return { found: false };
  return { found: true, id: hit.id, no: hit.no };
}

function renderRef(spelling) {
  const hit = resolveRef(spelling);
  if (!hit.found) return escapeHtml(spelling);
  return `<a href="#word-${escapeHtml(encodeURIComponent(hit.id))}" class="ref" data-word-id="${escapeHtml(hit.id)}">${escapeHtml(spelling)}</a>`;
}

// ---- リスト読み込み ----

async function loadLists() {
  // The viewer is dedicated to crossover; its index already contains list metadata.
  let bootstrap = null;
  if (PRINT_UI_MODE) {
    // Capture one complete manifest before any index, section or fallback JSON is read.
    const version=await staticVersion(CROSSOVER_LIST_ID);
    snapshotRevision=version.revision;
    if (version.pending) printSnapshotNotice = "最新データを準備中のため公開済み版を使用";
  } else {
    bootstrap = await staticBootstrap(CROSSOVER_LIST_ID);
    snapshotRevision=bootstrap?.revision||null;
  }
  const data = bootstrap?.index || await api(`/lists/${encodeURIComponent(CROSSOVER_LIST_ID)}/viewer/index?initial=1`);
  viewerIndexCache.set(CROSSOVER_LIST_ID, data);
  const allLists = data.list ? [data.list] : [];
  // 「単語マスター（全語）」は単語帳を組み立てるための管理用リストなので、閲覧ページの対象からは除外する。
  state.lists = allLists.filter((l) => l.isNotebook !== false && l.id === CROSSOVER_LIST_ID);
  el.listSelect.innerHTML = "";
  for (const l of state.lists) {
    const opt = document.createElement("option");
    opt.value = l.id;
    opt.textContent = l.name;
    el.listSelect.appendChild(opt);
  }
  if (state.lists.length === 0) {
    el.loadingMsg.hidden = true;
    el.emptyMsg.hidden = false;
    return;
  }
  const initial = CROSSOVER_LIST_ID;
  el.listSelect.value = initial;
  const position = readingPosition("viewer", initial, el.wordList, () =>
    !PRINT_UI_MODE && !bookPrintInProgress && state.activeView === "list" && !state.search);
  const reloadingSameLink = position.saved?.hash === location.hash && performance.getEntriesByType("navigation")[0]?.type === "reload";
  const resume = !PRINT_UI_MODE && (!location.hash || reloadingSameLink) ? position.saved : null;
  if((await selectList(initial, { resume }))===false) {
    // A long-offline boot may point to an expired historical manifest and the
    // resume Chapter may not have been stored. Re-probe once, never mix data.
    if(PRINT_UI_MODE)throw new Error("初期データを読み込めませんでした");
    const version=await staticVersion(initial);
    const next=await staticBootstrap(initial,{force:true,revision:version.revision});
    if(!next)throw new Error("初期データを読み込めませんでした");
    snapshotRevision=next.revision;viewerIndexCache.set(initial,next.index);
    if((await selectList(initial,{resume}))===false)throw new Error("初期データを読み込めませんでした");
  }
  if (!PRINT_UI_MODE) position.start();
}

function clearListCaches(listId) {
  viewerIndexCache.delete(listId);
  const prefix = `${listId}:`;
  for (const key of sectionResponseCache.keys()) {
    if (key.startsWith(prefix)) sectionResponseCache.delete(key);
  }
}

async function selectList(listId, { forceRefresh = false, resume = null, skipHash = false, preserveOnFailure = false } = {}) {
  beginPageLoading();
  let pageLoadingFinished = false;
  const generation = ++listLoadGeneration;
  searchGeneration += 1;
  navigationGeneration += 1;
  lazyLoadGeneration += 1;
  clearNavigationAnchors();
  state.currentListId = listId;
  if(el.eikenFilter){
    const crossover=listId===CROSSOVER_LIST_ID;
    for(const optionGroup of el.eikenFilter.querySelectorAll('optgroup[data-eiken-ex]'))optionGroup.disabled=!crossover;
    if(!crossover&&/^(?:ex|learn):/.test(state.eikenLevel)){
      state.eikenLevel='all'; el.eikenFilter.value='all';
    }
  }
  state.forceChapterRefresh = forceRefresh;
  localStorage.setItem(LAST_LIST_KEY, listId);
  el.emptyMsg.hidden = true;
  if (sectionObserver) sectionObserver.disconnect();
  if (indexObserver) indexObserver.disconnect();
  if (lazySectionObserver) lazySectionObserver.disconnect();
  try {
    let data = viewerIndexCache.get(listId);
    if (!data) {
      data = await api(`/lists/${encodeURIComponent(listId)}/viewer/index?initial=1`, { forceRefresh });
      viewerIndexCache.set(listId, data);
    }
    if (generation !== listLoadGeneration) return;
    state.indexWords = data.words || [];
    state.chapters = data.chapters || [];
    state.groups = data.groups || [];
    state.sections = data.sections || [];
    state.loadedSectionKeys = new Set();
    state.sectionPromises = new Map();
    state.searchMatches = null;
    state.indexRendered = false;
    state.idiomResolver = null;
    staticIdiomSections.clear();
    state.idiomEntries = null;
    state.idiomGroups = [];
    state.idiomPromise = null;
    state.idiomSectionEntries = new Map();
    state.idiomLoadedSectionKeys = new Set();
    state.idiomSectionPromises = new Map();
    idiomLazyObserver?.disconnect();
    el.idiomList.innerHTML = "";
    el.indexList.innerHTML = "";
    assignSequentialNumbers();
    buildIndex();
    renderSectionShells();
    if (data.initialSection) {
      sectionResponseCache.set(sectionCacheKey(listId, data.initialSection.key), data.initialSection);
      renderLoadedSection(data.initialSection.key, data.initialSection);
    }
    for (const section of data.cachedSections || []) {
      sectionResponseCache.set(sectionCacheKey(listId, section.key), section);
    }
    el.emptyMsg.hidden = state.indexWords.length > 0;
    const firstSection = state.sections[0];
    const resumeWord = resume && (state.wordMetaById.get(resume.id) || state.indexWords.find(word => String(word.seqNo) === resume.number));
    if (resumeWord) await loadSection(resumeWord.sectionKey);
    else if (firstSection) await loadSection(firstSection.key);
    if (generation !== listLoadGeneration) return;
    // Release the page skeleton as soon as the first body is ready.
    endPageLoading();
    pageLoadingFinished = true;
    await afterBodyPaint();
    if (generation !== listLoadGeneration) return;
    renderBookMatter();
    renderContentsNav();
    if (PRINT_BOOK_MODE && PRINT_PART === "index") renderAlphabeticalIndex();
    renderActiveBottomNav();
    setupSectionObserver();
    setupIndexObserver();
    if (resumeWord && await navigateToWord(resumeWord.id, { historyMode: "none", block: "start" })) alignReadingWord(resumeWord.id);
    setupLazySectionObserver();
    if (state.activeView === "idioms") await ensureIdioms();
    else {
      const idiomsReady = ensureIdioms().then(() => {
        if (generation === listLoadGeneration) for (const key of [...state.loadedSectionKeys]) {
          const cached = sectionResponseCache.get(sectionCacheKey(listId, key));
          if (cached) renderLoadedSection(key, cached);
        }
      }).catch(() => {});
      // 印刷DOMの組み替え・版組中に、参照情報の到着で本文を再描画しない。
      if (PRINT_BOOK_MODE) await idiomsReady;
    }
    if (!resumeWord && !skipHash) await applyHashScroll();
    if (el.searchInput.value.trim()) void runSearch();
    return true;
  } catch (err) {
    if (generation !== listLoadGeneration) return false;
    if(!preserveOnFailure)el.wordList.innerHTML = `<p class="empty-msg">読み込みに失敗しました: ${escapeHtml(err.message)}</p>`;
    return false;
  } finally {
    if (!pageLoadingFinished) endPageLoading();
  }
}

// 閲覧ページの番号は、保存された no ではなく「上から表示される順番」で毎回振り直す。
// これにより、単語帳での並び替えやマスターからの追加後も、常に 1,2,3,... と隙間なく連番になる。
// 派生語の枝番(例: 5-1, 5-2)は直前の見出し語の番号にぶら下げる。
// state.indexWords はサーバー側で「セクション順 → no → branch」に整列済みなので、この順で数えればよい。
function assignSequentialNumbers() {
  let top = 0;
  let branch = 0;
  for (const w of state.indexWords) {
    if (w.seqNo) {
      const [savedTop, savedBranch] = String(w.seqNo).split("-").map(Number);
      top = savedTop;
      branch = savedBranch || 0;
      continue;
    }
    if (w.branch > 0 && top > 0) {
      branch += 1;
      w.seqNo = `${top}-${branch}`;
    } else {
      top += 1;
      branch = 0;
      w.seqNo = String(top);
    }
  }
}

function buildIndex() {
  const headwordIndex = new Map();
  state.wordMetaById = new Map(state.indexWords.map((word) => [word.id, word]));

  // 同じスペルが複数の形で現れる場合も、独立した見出し語を優先する。
  for (const w of state.indexWords) {
    if (w.branch !== 0) continue;
    headwordIndex.set(w.spelling.toLowerCase(), { id: w.id, no: w.seqNo });
  }
  for (const w of state.indexWords) {
    const key = w.spelling.toLowerCase();
    if (headwordIndex.has(key)) continue;
    headwordIndex.set(key, { id: w.id, no: w.seqNo });
  }
  state.headwordIndex = headwordIndex;
  const derivativeReferences = collectDerivativeCrossReferences(state.indexWords);
  state.wordIndex = addDerivativeCrossReferenceAliases(headwordIndex, derivativeReferences);
  const phraseReferences = collectPhraseCrossReferences(state.indexWords);
  state.phraseResolver = createPhraseCrossReferenceResolver(headwordIndex, phraseReferences);
  state.renderNotesMarkup = createMemoRenderer({ resolve: resolveRef });
}

// ---- レンダリング ----

function renderExampleHtml(ex) {
  let html = renderMarkup(ex.sentence || "", { resolve: resolveRef });
  if (ex.answer && BLANK_RE.test(html)) {
    html = html.replace(
      BLANK_RE,
      () =>
        `<button type="button" class="blank-toggle" data-action="toggle-blank" data-answer="${escapeHtml(ex.answer)}" data-state="answer">${escapeHtml(ex.answer)}</button>`
    );
  }
  return html;
}

function wordHaystack(w) {
  const parts = [
    w.spelling,
    w.pronunciation,
    ...(w.senses || []).map((s) => s.meaning),
    ...(w.derivatives || []).map((d) => `${d.word || ""} ${d.meaning || ""}`),
    ...(w.examples || []).map((e) => `${e.sentence || ""} ${e.translation || ""}`),
    w.irregularForms,
    w.etymology,
    w.synonyms,
    w.antonyms,
    w.relatedWords,
    w.notes,
  ];
  for (const [k, v] of Object.entries(w.tags || {})) parts.push(k, v);
  return parts.filter(Boolean).join(" ").toLowerCase();
}

function matchesEikenLevel(word) {
  return matchLearningLevel(word.tags, state.eikenLevel);
}

function sectionMatchesEikenLevel(sectionKey) {
  return state.eikenLevel === "all" || state.indexWords.some(
    (word) => String(word.sectionKey) === String(sectionKey) && matchesEikenLevel(word)
  );
}

function renderEntry(w) {
  return renderWordEntry(w, {resolveRef,resolveHeadwordRef,renderNotesMarkup:state.renderNotesMarkup,origin:VIEWER_API_BASE || location.origin,listId:state.currentListId});
}

function hasAnySection() {
  return state.sections.some((section) => section.id != null);
}

function hasAnyChapter() {
  return state.chapters.some((chapter) => chapter.id != null);
}

function hasAnyGroup() {
  return state.groups.some((group) => group.id != null);
}

function renderSectionShells() {
  const withSections = hasAnySection();
  const withChapters = hasAnyChapter();
  const withGroups = hasAnyGroup();
  const chapterByKey = new Map(state.chapters.map((chapter) => [String(chapter.key), chapter]));
  const chapterToneByKey = new Map(state.chapters.map((chapter, index) => [String(chapter.key), (index % 6) + 1]));
  const groupByKey = new Map(state.groups.map((group) => [String(group.key), group]));
  let lastChapterKey;
  let lastGroupKey;
  const parts = [];
  for (const [sectionIndex, section] of state.sections.entries()) {
    const chapterKey = String(section.chapterKey);
    const chapter = chapterByKey.get(chapterKey);
    const chapterChanged = withChapters && chapterKey !== lastChapterKey;
    let chapterMarkup = "";
    if (chapterChanged) {
      lastChapterKey = chapterKey;
      lastGroupKey = undefined;
      const titleLine = `<span class="chapter-title">${escapeHtml(chapter?.name || "その他")}</span>${
        chapter?.subtitle ? `<span class="chapter-subtitle">${escapeHtml(chapter.subtitle)}</span>` : ""
      }`;
      chapterMarkup = `<div class="chapter-divider" id="chapter-${escapeHtml(chapterKey)}" data-chapter-key="${escapeHtml(chapterKey)}" role="heading" aria-level="2">${hierarchyIcon("chapter")}<div class="chapter-title-row">${titleLine}</div></div>`;
    }
    const groupKey = section.groupId != null ? String(section.groupKey) : null;
    const group = groupKey ? groupByKey.get(groupKey) : null;
    const groupChanged = withGroups && !!group && groupKey !== lastGroupKey;
    let groupMarkup = "";
    if (groupChanged) {
      const titleLine = `<span class="group-title">${escapeHtml(group.name)}</span>${
        group.subtitle ? `<span class="group-subtitle">${escapeHtml(group.subtitle)}</span>` : ""
      }`;
      groupMarkup = `<div class="group-divider" id="group-${escapeHtml(groupKey)}" data-group-key="${escapeHtml(groupKey)}" role="heading" aria-level="3">${hierarchyIcon("group")}<div class="group-title-row">${titleLine}</div></div>`;
    }
    lastGroupKey = groupKey;
    const key = String(section.key);
    const titleLine = `<span class="section-title">${escapeHtml(section.name || "その他")}</span>${
      section.subtitle ? `<span class="section-subtitle">${escapeHtml(section.subtitle)}</span>` : ""
    }`;
    const divider = withSections
      ? `<div class="section-divider" id="section-${escapeHtml(key)}" data-section-key="${escapeHtml(key)}" role="heading" aria-level="4">${hierarchyIcon("section")}<div class="section-title-row">${titleLine}</div></div>`
      : "";
    const sectionTone = withSections ? ` section-tone-${(sectionIndex % 6) + 1}` : "";
    const chapterTone = ` chapter-tone-${chapterToneByKey.get(chapterKey) || 1}`;
    const chapterClass = chapterMarkup ? " has-chapter-divider" : "";
    const groupClass = groupMarkup ? " has-group-divider" : "";
    const chapterFrameId = chapterMarkup ? ` id="chapter-frame-${escapeHtml(chapterKey)}"` : "";
    const labelledBy = withSections ? ` aria-labelledby="section-${escapeHtml(key)}"` : "";
    const placeholderHeight = Math.min(900, Math.max(160, section.count * 44));
    parts.push(
      `<section class="section-group${sectionTone}${chapterTone}${chapterClass}${groupClass}"${chapterFrameId} data-section-key="${escapeHtml(key)}" data-chapter-key="${escapeHtml(chapterKey)}" data-group-key="${escapeHtml(groupKey || "none")}"${labelledBy}>${chapterMarkup}${groupMarkup}${divider}<div class="section-entries" data-section-entries="${escapeHtml(key)}" aria-busy="true" style="--section-placeholder-height:${placeholderHeight}px"><div class="section-loading"><span class="section-loading-label">${escapeHtml(section.name || "単語")}を読み込み中...</span><div class="section-loading-skeleton" aria-hidden="true"><span class="section-loading-no skeleton-line"></span><div class="section-loading-lines"><span class="section-loading-headword skeleton-line"></span><span class="section-loading-meaning skeleton-line"></span><span class="section-loading-example skeleton-line"></span></div></div></div></div></section>`
    );
  }
  parts.push('<p class="empty-msg search-empty" hidden>検索結果がありません。</p>');
  el.wordList.innerHTML = parts.join("");
  applyFilters();
}

function sectionCacheKey(listId, sectionKey) {
  return `${listId}:${(!PRINT_UI_MODE&&staticSectionCacheToken("viewer",sectionKey))||snapshotRevision||"legacy"}:${sectionKey}`;
}

function renderSectionEntriesHtml(words, sectionKey) {
  const withLabels = state.indexWords.some((word) => word.labelId != null);
  let lastLabelKey;
  const parts = [];
  for (const word of words) {
    const labelKey = word.labelId != null ? String(word.labelId) : `none-${sectionKey}`;
    if (withLabels && word.labelId != null && labelKey !== lastLabelKey) {
      parts.push(`<div class="label-divider" data-label-key="${escapeHtml(labelKey)}" role="heading" aria-level="5">${hierarchyIcon("label")}<span class="label-title">${escapeHtml(word.labelName || "")}</span></div>`);
    }
    lastLabelKey = labelKey;
    parts.push(renderEntry(word));
  }
  return parts.join("");
}

function renderLoadedSection(sectionKey, data) {
  const entriesEl = el.wordList.querySelector(`[data-section-entries="${CSS.escape(String(sectionKey))}"]`);
  if (!entriesEl) return;
  const words = (data.words || []).map((word) => {
    const meta = state.wordMetaById.get(word.id);
    const hydrated = { ...word, seqNo: meta?.seqNo || word.displayNo || "" };
    return hydrated;
  });
  entriesEl.innerHTML = renderSectionEntriesHtml(words, sectionKey);
  entriesEl.removeAttribute("style");
  entriesEl.setAttribute("aria-busy", "false");
  entriesEl.closest(".section-group")?.classList.add("is-loaded");
  state.loadedSectionKeys.add(String(sectionKey));
  lazySectionObserver?.unobserve(entriesEl);
  applyFilters();
}

function renderSectionLoadError(sectionKey, message) {
  const entriesEl = el.wordList.querySelector(`[data-section-entries="${CSS.escape(String(sectionKey))}"]`);
  if (!entriesEl) return;
  entriesEl.innerHTML = `<div class="section-load-error">読み込みに失敗しました: ${escapeHtml(message)} <button type="button" data-action="retry-section" data-section-key="${escapeHtml(String(sectionKey))}">再試行</button></div>`;
  entriesEl.setAttribute("aria-busy", "false");
}

async function loadSection(sectionKey, { forceRefresh = false } = {}) {
  if (!forceRefresh && state.loadedSectionKeys.has(String(sectionKey))) return;
  if (!PRINT_UI_MODE && staticChapterDescriptor('viewer',sectionKey)) {
    const generation=listLoadGeneration,list=state.currentListId;
    let html;
    try {html=await staticChapterHtml(list,'viewer',sectionKey,{force:forceRefresh});}
    catch(error){if(generation===listLoadGeneration)renderSectionLoadError(sectionKey,error.message);throw error;}
    if(generation!==listLoadGeneration || list!==state.currentListId)return;
    // Older chapter HTML stored only one pronunciation per POS. Re-render it from section data.
    if(html && !html.includes('class="pron sense-pron"')) {
      if(!forceRefresh && state.loadedSectionKeys.has(String(sectionKey)))return;
      applyStaticWordChapter(el.wordList,html,key=>state.loadedSectionKeys.add(String(key)));
      applyFilters();return;
    }
  }
  const key = String(sectionKey);
  if (!forceRefresh && state.loadedSectionKeys.has(key)) return;
  if (!forceRefresh && state.sectionPromises.has(key)) return state.sectionPromises.get(key);

  const listId = state.currentListId;
  const generation = listLoadGeneration;
  const cacheKey = sectionCacheKey(listId, key);
  const promise = (async () => {
    try {
      let data = forceRefresh ? null : sectionResponseCache.get(cacheKey);
      if (!data) {
        data = await api(
          `/lists/${encodeURIComponent(listId)}/viewer/sections/${encodeURIComponent(key)}`,
          { forceRefresh }
        );
        if (generation !== listLoadGeneration || listId !== state.currentListId) return;
        sectionResponseCache.set(cacheKey, data);
      }
      if (generation !== listLoadGeneration || listId !== state.currentListId) return;
      renderLoadedSection(key, data);
    } catch (err) {
      if (generation === listLoadGeneration && listId === state.currentListId) renderSectionLoadError(key, err.message);
      throw err;
    }
  })();
  state.sectionPromises.set(key, promise);
  try {
    await promise;
  } finally {
    if (state.sectionPromises.get(key) === promise) state.sectionPromises.delete(key);
  }
}

async function loadSectionsWithLimit(sectionKeys, concurrency = 3, shouldContinue = () => true) {
  const keys = [...new Set(sectionKeys.map(String))];
  let cursor = 0;
  const workers = Array.from({ length: Math.min(concurrency, keys.length) }, async () => {
    while (cursor < keys.length && shouldContinue()) {
      const key = keys[cursor];
      cursor += 1;
      await loadSection(key);
    }
  });
  await Promise.all(workers);
}

async function loadAllSectionsForPrint(sectionKeys, concurrency = 4, shouldContinue = () => true) {
  const keys = [...new Set(sectionKeys.map(String))];
  const failures = [];
  let cursor = 0;
  const workers = Array.from({ length: Math.min(concurrency, keys.length) }, async () => {
    while (cursor < keys.length && shouldContinue()) {
      const key = keys[cursor];
      cursor += 1;
      try {
        await loadSection(key);
      } catch (error) {
        failures.push({ key, error });
      }
    }
  });
  await Promise.all(workers);
  return failures;
}

let lazySectionObserver;

function setupLazySectionObserver() {
  if (lazySectionObserver) lazySectionObserver.disconnect();
  const generation = ++lazyLoadGeneration;
  const listId = state.currentListId;
  const shouldContinue = () => generation === lazyLoadGeneration && listId === state.currentListId;
  const entries = el.wordList.querySelectorAll(".section-entries");
  if (!entries.length) return;
  if (!("IntersectionObserver" in window)) {
    loadSectionsWithLimit(state.sections.map((section) => section.key), 3, shouldContinue).catch(() => {});
    return;
  }
  lazySectionObserver = new IntersectionObserver(
    (observed) => {
      const sectionKeys = [];
      for (const item of observed) {
        if (!item.isIntersecting) continue;
        lazySectionObserver.unobserve(item.target);
        sectionKeys.push(item.target.dataset.sectionEntries);
      }
      loadSectionsWithLimit(sectionKeys, 3, shouldContinue).catch(() => {});
    },
    { rootMargin: "1000px 0px" }
  );
  entries.forEach((entry) => lazySectionObserver.observe(entry));
}

// ---- 索引（abc順） ----

// state.indexWordsには見出し語(branch=0)と派生語エントリー(branch>0)しか並ばないため、
// 独立見出し語に加え、派生語・類義語・対義語から収録元の見出し語へ戻る参照も索引に含める。
// 参照語自身が独立見出し語として収録済みの場合は、独立見出し語を優先する。
function buildAlphabeticalIndex() {
  return buildAlphabeticalIndexEntries(state.indexWords.filter(matchesEikenLevel),
    (state.idiomGroups || []).flatMap(chapter => chapter.sections.flatMap(section => section.items)));
}

function renderIndexEntryHtml(e) {
  const locTitle = e.isRef ? ` title="${escapeHtml(e.loc)}"` : "";
  const compactLoc=e.isRef ? String(e.loc).replace(/^→ .+ (\d+(?:-\d+)?)$/,"→ $1") : e.loc;
  const locHtml=e.isRef ? `<span class="index-loc-full">${escapeHtml(e.loc)}</span><span class="index-loc-print" hidden>${escapeHtml(compactLoc)}</span>` : escapeHtml(e.loc);
  const relationLabel=idiomRelationLabel(e.relationKind);
  const relationBadge=relationLabel ? `<span class="notes-label index-relation-badge selection-relation-badge notes-selection-${escapeHtml(e.relationKind)}">${relationLabel}</span>` : "";
  return `
    <div class="index-entry index-kind-${e.kind}${e.isRef ? " is-ref" : ""}" data-action="index-jump" data-kind="${e.kind}" data-word-id="${escapeHtml(e.targetId)}">
      <span class="index-word">${relationBadge}${escapeHtml(e.spelling)}</span>
      <span class="index-loc"${locTitle}>${locHtml}</span>
    </div>`;
}

function renderAlphabeticalIndex() {
  const balancedPrint = state.currentListId === CROSSOVER_LIST_ID && PRINT_BOOK_MODE &&
    ["index", "all", "all-paged"].includes(PRINT_PART);
  const completeEntries = buildAlphabeticalIndex();
  const entries = balancedPrint ? selectCrossoverPrintIndex(completeEntries,
    (state.idiomGroups || []).flatMap(chapter => chapter.sections.flatMap(section => section.items))) : completeEntries;
  el.indexList.classList.toggle("print-index-balanced", balancedPrint);
  if (entries.length === 0) {
    el.indexList.innerHTML = '<p class="index-empty">単語がまだ登録されていません。</p>';
    state.indexRendered = true;
    return;
  }
  const groups = groupIndexEntriesByLetter(entries, { collectOther: balancedPrint });
  el.indexList.innerHTML =
    '<h1 class="print-part-title">索引</h1>' +
    renderIndexGroupsHtml(groups, renderIndexEntryHtml, escapeHtml, { balancedPrint });
  vectorizeBadges(el.indexList);
  state.indexRendered = true;
}

async function ensureIdioms() {
  if (state.idiomEntries) return;
  if (state.idiomPromise) return state.idiomPromise;
  if (!state.currentListId) return;
  const listId = state.currentListId;
  const generation = listLoadGeneration;
  const skeletonRow = `<div class="idiom-loading-row">
    <span class="skeleton-headword skeleton-line"></span>
    <span class="skeleton-meaning skeleton-line"></span>
  </div>`;
  el.idiomList.innerHTML = `<div class="idiom-loading">
    <p class="loading-label" role="status">熟語を読み込み中...</p>
    <div aria-hidden="true">${skeletonRow.repeat(4)}</div>
  </div>`;
  el.idiomList.setAttribute("aria-busy", "true");
  const promise = (async () => {
    try {
      const base = `/lists/${encodeURIComponent(listId)}`;
      let data;
      try { data = (!PRINT_UI_MODE && activeStaticBootstrap()?.idioms) || await api(`${base}/idioms/index?initial=1`, { forceRefresh: state.forceChapterRefresh }); }
      catch (error) { if (error.status !== 404) throw error; }
      if (!data?.managed) data = await api(`${base}/words/full`);
      if (generation !== listLoadGeneration || listId !== state.currentListId) return;
      state.idiomEntries = data.managed ? resolveIdiomReferences(data.entries, state.indexWords) : buildIdiomEntries(data.words || [], state.indexWords);
      state.idiomGroups = groupIdiomEntries(state.idiomEntries, data.managed ? data.chapters : undefined);
      if (!data.managed && state.idiomSectionEntries && state.idiomLoadedSectionKeys) for (const chapter of state.idiomGroups) for (const section of chapter.sections) {
        state.idiomSectionEntries.set(String(section.key), section.items);
        state.idiomLoadedSectionKeys.add(String(section.key));
      }
      state.idiomResolver = createIdiomReferenceResolver(state.idiomGroups, headword => {
        const hit = state.wordIndex.get(headword.toLowerCase());
        return hit ? {found:true, id:hit.id, no:hit.no} : {found:false};
      }, state.idiomEntries);
      buildIndex();
      state.indexRendered = false;
      if (state.activeView === "index") {
        renderAlphabeticalIndex();
        renderActiveBottomNav();
        setupIndexObserver();
      }
      if (data.initialSection && state.idiomLoadedSectionKeys) {
        const key = String(data.initialSection.sectionKey);
        state.idiomSectionEntries.set(key, resolveIdiomReferences(data.initialSection.entries || [], state.indexWords));
        state.idiomLoadedSectionKeys.add(key);
      }
      for (const section of data.cachedSections || []) {
        const key = String(section.sectionKey);
        state.idiomSectionEntries.set(key, resolveIdiomReferences(section.entries || [], state.indexWords));
        state.idiomLoadedSectionKeys.add(key);
      }
      const firstSection = state.idiomGroups[0]?.sections[0];
      if (data.managed && firstSection && state.idiomLoadedSectionKeys && state.activeView === "idioms") await loadIdiomSection(firstSection.key, { rerender: false });
      if (generation !== listLoadGeneration || listId !== state.currentListId) return;
      renderIdioms({ deferNavigation: true });
      el.idiomList.removeAttribute("aria-busy");
      await afterBodyPaint();
      if (generation !== listLoadGeneration || listId !== state.currentListId) return;
      if (state.activeView === "idioms") {
        renderIdiomNavigation();
        setupSectionObserver();
        setupIdiomLazyObserver();
      }
    } catch (error) {
      if (generation === listLoadGeneration) {
        el.idiomList.innerHTML = `<p class="index-empty">熟語の読み込みに失敗しました。<button type="button" data-action="retry-idioms">再試行</button></p>`;
      }
      throw error;
    } finally {
      if (generation === listLoadGeneration) el.idiomList.removeAttribute("aria-busy");
    }
  })();
  state.idiomPromise = promise;
  try { await promise; }
  finally { if (state.idiomPromise === promise) state.idiomPromise = null; }
}

function hydratedIdiomItems(section) {
  if(staticIdiomSections.has(String(section.key)) && !state.search && state.eikenLevel==='all')return section.items.map(item=>({...item,meanings:[{meaning:'',refs:[]}]}));
  if (!state.idiomSectionEntries) return section.items;
  const loaded = state.idiomSectionEntries.get(String(section.key));
  if (!loaded) return null;
  const metadata = new Map(section.items.map(item => [item.key, item]));
  return loaded.map(item => ({...item, no:metadata.get(item.key)?.no || item.no, senseCount:item.meanings.length,
    meanings:item.meanings.map((sense,index)=>({...sense,no:index+1}))})).filter(item => metadata.has(item.key));
}

function idiomSectionIsLoaded(sectionKey) {
  return state.idiomLoadedSectionKeys ? state.idiomLoadedSectionKeys.has(String(sectionKey)) : true;
}

function visibleIdiomGroups() {
  const query = state.search.trim().toLowerCase();
  return state.idiomGroups.map(chapter => ({ ...chapter,
    sections: chapter.sections.map(section => ({ ...section,
      items: (hydratedIdiomItems(section) || section.items).map(item => ({ ...item,
        meanings: item.meanings.map(sense => ({ ...sense,
          refs: sense.refs.filter(ref => matchesEikenLevel(ref)),
        })).filter(sense => (sense.refs.length || state.eikenLevel === "all") && (!query ||
          `${item.phrase} ${idiomSelectionSearchText(item)} ${(item.alternateForms || []).join(" ")} ${item.synonyms || ""} ${item.antonyms || ""} ${item.notes || ""} ${sense.meaning} ${sense.refs.map(ref => `${ref.spelling} ${ref.no}`).join(" ")}`.toLowerCase().includes(query))),
      })).filter(item => !idiomSectionIsLoaded(section.key) || item.meanings.length),
    })).filter(section => !idiomSectionIsLoaded(section.key) || section.items.length),
  })).filter(chapter => chapter.sections.length);
}

function idiomSectionSkeleton(section) {
  return `<div class="idiom-entries idiom-section-loading" data-idiom-section-entries="${escapeHtml(String(section.key))}" aria-busy="true"><div class="idiom-loading-row"><span class="skeleton-headword skeleton-line"></span><span class="skeleton-meaning skeleton-line"></span></div><div class="idiom-loading-row"><span class="skeleton-headword skeleton-line"></span><span class="skeleton-meaning skeleton-line"></span></div></div>`;
}

function renderLabeledIdiomEntries(section) {
  if(!PRINT_UI_MODE && !state.search && state.eikenLevel==='all' && staticIdiomSections.has(String(section.key)))return staticIdiomSections.get(String(section.key));
  let previous = null;
  return section.items.map(item => {
    const label = (section.labels || []).find(label => label.key === item.labelKey);
    const key = label?.key || null;
    const heading = key && key !== previous ? `<div class="label-divider" role="heading" aria-level="5">${hierarchyIcon("label")}<span class="label-title">${escapeHtml(label.name)}</span></div>` : '';
    previous = key;
    const compactCrossoverPrint = PRINT_BOOK_MODE && state.currentListId === CROSSOVER_LIST_ID &&
      ["idioms", "all", "all-paged"].includes(PRINT_PART);
    return heading + renderIdiomEntry(item, VIEWER_API_BASE, {resolve:resolveRef, renderNotes:state.renderNotesMarkup,
      compactPrintHeading:compactCrossoverPrint, compactPrintMemo:compactCrossoverPrint});
  }).join('');
}

function renderIdioms({ deferNavigation = false } = {}) {
  if (!state.idiomEntries) return;
  const groups = visibleIdiomGroups();
  el.idiomList.innerHTML = groups.length ? groups.map(chapter => chapter.sections.map((section, index) => {
    const chapterId = `idiom-chapter-${chapter.key}`;
    const sectionId = `idiom-section-${section.key}`;
    const heading = index === 0 ? `<div class="chapter-divider" id="${chapterId}" role="heading" aria-level="2">${hierarchyIcon("chapter")}<div class="chapter-title-row"><span class="chapter-title">${escapeHtml(chapter.name)}</span><span class="chapter-subtitle">${escapeHtml(chapter.subtitle)}</span></div></div>` : "";
    const startsGroup = section.groupKey && section.groupKey !== chapter.sections[index - 1]?.groupKey;
    const groupHeading = startsGroup ? `<div class="group-divider" id="idiom-group-${escapeHtml(section.groupKey)}" role="heading" aria-level="3">${hierarchyIcon("group")}<div class="group-title-row"><span class="group-title">${escapeHtml(section.groupName)}</span><span class="group-subtitle">${escapeHtml(section.groupSubtitle)}</span></div></div>` : "";
    return `<section class="section-group chapter-tone-${chapter.tone}${index === 0 ? " has-chapter-divider" : ""}${startsGroup ? " has-group-divider" : ""}" aria-labelledby="${sectionId}">${heading}${groupHeading}
      <div class="section-divider" id="${sectionId}" data-idiom-section="${section.key}" role="heading" aria-level="${section.groupKey ? 4 : 3}">${hierarchyIcon("section")}<div class="section-title-row"><span class="section-title">${escapeHtml(section.name)}</span><span class="section-subtitle">${escapeHtml(section.subtitle)}</span></div></div>
      ${idiomSectionIsLoaded(section.key) ? `<div class="idiom-entries" data-idiom-section-entries="${escapeHtml(String(section.key))}">${renderLabeledIdiomEntries(section)}</div>` : idiomSectionSkeleton(section)}
    </section>`;
  }).join("")).join("") : '<p class="index-empty">該当する熟語はありません。</p>';
  if (state.activeView === "idioms" && !deferNavigation) {
    renderIdiomNavigation();
    setupSectionObserver();
    setupIdiomLazyObserver();
  }
}

async function loadIdiomSection(sectionKey, {forceRefresh=false, rerender=true}={}) {
  if(!PRINT_UI_MODE && !state.search && state.eikenLevel==='all' && staticChapterDescriptor('idioms',sectionKey)) {
    if(!forceRefresh && state.idiomLoadedSectionKeys.has(String(sectionKey)))return;
    const generation=listLoadGeneration,list=state.currentListId;
    let html;
    try {html=await staticChapterHtml(list,'idioms',sectionKey,{force:forceRefresh});}
    catch(error){if(generation===listLoadGeneration){const target=el.idiomList.querySelector(`[data-idiom-section-entries="${CSS.escape(String(sectionKey))}"]`);if(target)target.innerHTML=`<div class="section-load-error">読み込みに失敗しました: ${escapeHtml(error.message)} <button type="button" data-action="retry-idiom-section" data-section-key="${escapeHtml(String(sectionKey))}">再試行</button></div>`;}throw error;}
    if(generation!==listLoadGeneration || list!==state.currentListId)return;
    if(html && generation===listLoadGeneration && list===state.currentListId) {
      const template=document.createElement('template');template.innerHTML=html;
      for(const element of template.content.querySelectorAll('[data-idiom-section-entries]')) {
        const key=element.dataset.idiomSectionEntries;staticIdiomSections.set(key,element.innerHTML);state.idiomLoadedSectionKeys.add(key);
      }
      if(rerender && !idiomNavigationPending)renderIdioms();return;
    }
  }
  const key=String(sectionKey);
  if(!forceRefresh&&state.idiomLoadedSectionKeys.has(key)&&(!staticIdiomSections.has(key)||state.idiomSectionEntries.has(key)))return;
  if(!forceRefresh&&state.idiomSectionPromises.has(key))return state.idiomSectionPromises.get(key);
  const listId=state.currentListId,generation=listLoadGeneration;
  const promise=(async()=>{try{
    const data=await api(`/lists/${encodeURIComponent(listId)}/idioms/sections/${encodeURIComponent(key)}`,{forceRefresh});
    if(generation!==listLoadGeneration||listId!==state.currentListId)return;
    state.idiomSectionEntries.set(key,resolveIdiomReferences(data.entries||[],state.indexWords));
    state.idiomLoadedSectionKeys.add(key);
    if(rerender && !idiomNavigationPending)renderIdioms();
  }catch(error){if(generation===listLoadGeneration&&listId===state.currentListId){const target=el.idiomList.querySelector(`[data-idiom-section-entries="${CSS.escape(key)}"]`);if(target)target.innerHTML=`<div class="section-load-error">読み込みに失敗しました: ${escapeHtml(error.message)} <button type="button" data-action="retry-idiom-section" data-section-key="${escapeHtml(key)}">再試行</button></div>`;}throw error;}})();
  state.idiomSectionPromises.set(key,promise);try{await promise;}finally{if(state.idiomSectionPromises.get(key)===promise)state.idiomSectionPromises.delete(key);}
}

async function loadAllIdiomSections(){const keys=state.idiomGroups.flatMap(chapter=>chapter.sections.map(section=>section.key));let cursor=0;const workers=Array.from({length:Math.min(3,keys.length)},async()=>{while(cursor<keys.length){const key=keys[cursor++];await loadIdiomSection(key,{rerender:false});}});await Promise.all(workers);renderIdioms();}

let idiomLazyObserver;
let idiomNavigationGeneration = 0;
let idiomNavigationPending = false;
function setupIdiomLazyObserver(){idiomLazyObserver?.disconnect();if(idiomNavigationPending)return;const targets=el.idiomList.querySelectorAll('[data-idiom-section-entries][aria-busy="true"]');if(!targets.length)return;if(!('IntersectionObserver'in window)){loadAllIdiomSections().catch(()=>{});return;}idiomLazyObserver=new IntersectionObserver(items=>{for(const item of items)if(item.isIntersecting && !idiomNavigationPending){idiomLazyObserver.unobserve(item.target);loadIdiomSection(item.target.dataset.idiomSectionEntries).catch(()=>{});}},{rootMargin:'1000px 0px'});targets.forEach(target=>idiomLazyObserver.observe(target));}

function renderIdiomNavigation() {
  const groups = visibleIdiomGroups();
  setBottomNavContent(groups.flatMap(chapter => chapter.sections).map(section =>
    `<button type="button" data-idiom-target="idiom-section-${section.key}" title="${escapeHtml(section.subtitle)}">${escapeHtml(section.name)}</button>`).join(""), "熟語のセクション");
  el.contentsNav.innerHTML = groups.map(chapter => `<div class="contents-group"><button type="button" class="contents-chapter" data-idiom-target="idiom-chapter-${chapter.key}"><span class="contents-item-text"><span class="contents-item-name">${escapeHtml(chapter.name)}</span><span class="contents-item-subtitle">${escapeHtml(chapter.subtitle)}</span></span></button>${chapter.sections.map((section,index) => {
    const groupLink = section.groupKey && section.groupKey !== chapter.sections[index - 1]?.groupKey
      ? `<button type="button" class="contents-subgroup" data-idiom-target="idiom-group-${escapeHtml(section.groupKey)}"><span class="contents-item-text"><span class="contents-item-name">${escapeHtml(section.groupName)}</span><span class="contents-item-subtitle">${escapeHtml(section.groupSubtitle)}</span></span></button>` : "";
    return `${groupLink}<button type="button" class="contents-section is-nested${section.groupKey ? " is-grouped" : ""}" data-idiom-target="idiom-section-${section.key}"><span class="contents-item-text"><span class="contents-item-name">${escapeHtml(section.name)}</span><span class="contents-item-subtitle">${escapeHtml(section.subtitle)}</span></span></button>`;
  }).join("")}</div>`).join("");
}

el.idiomList.addEventListener("click", async event => {
  const ref = event.target.closest("a[data-word-id], a[data-idiom-id]");
  const retry = event.target.closest('[data-action="retry-idioms"]');
  const retrySection = event.target.closest('[data-action="retry-idiom-section"]');
  if (!ref && !retry && !retrySection) return;
  event.preventDefault();
  try {
    if (retry) await ensureIdioms();
    else if (retrySection) await loadIdiomSection(retrySection.dataset.sectionKey,{forceRefresh:true});
    else if (ref.dataset.idiomId) await openIdiomReference(ref.dataset.idiomId);
    else await navigateToWord(ref.dataset.wordId);
  } catch (error) { showToast(`読み込みに失敗しました: ${error.message}`); }
});

// An explicitly referenced excluded item remains a read-only archived record.
 // It is never counted, numbered, added to the list or printed as an entry.
async function showArchivedIdiom(hit) {
  const listId=state.currentListId, generation=listLoadGeneration;
  const entry=state.idiomEntries.find(item=>item.key===hit.id && item.hidden);
  if(!entry) { showToast("保存熟語が見つかりません。"); return; }
  const section=String(entry.sectionKey);
  const cached=state.idiomSectionEntries.get(section)?.find(item=>item.key===hit.id);
  const data=cached?.meanings?.length ? cached : resolveIdiomReferences((await api(`/lists/${encodeURIComponent(listId)}/idioms/sections/${encodeURIComponent(section)}`)).entries || [],state.indexWords).find(item=>item.key===hit.id);
  if(listId!==state.currentListId || generation!==listLoadGeneration) return;
  if(!data || !data.hidden) { showToast("保存熟語の読み込みができませんでした。"); return; }
  const dialog=document.createElement("dialog");
  dialog.className="archived-idiom-dialog";
  dialog.setAttribute("aria-label","収録外の保存熟語");
  dialog.innerHTML=`<div class="archived-idiom-heading"><strong>収録外の保存熟語</strong><button type="button" data-action="close-archived-idiom">閉じる</button></div><p>参照用の原記録です。熟語編の番号はありません。</p>${renderIdiomEntry({...data,no:"",selectionRelations:[]},VIEWER_API_BASE,{resolve:resolveRef,renderNotes:state.renderNotesMarkup})}`;
  // The hidden illustration's publication is not guaranteed; don't imply a
  // missing current plate. Its stored record and all learning text are intact.
  dialog.querySelector(".entry-no")?.remove();
  dialog.querySelector(".entry-illustration")?.remove();
  const previous=document.querySelector(".archived-idiom-dialog");
  if(previous) previous.remove();
  dialog.addEventListener("close",()=>dialog.remove(),{once:true});
  dialog.addEventListener("click",event=>{
    const close=event.target.closest('[data-action="close-archived-idiom"]');
    const link=event.target.closest("a[data-idiom-id],a[data-word-id]");
    if(!close&&!link)return;
    event.preventDefault();
    if(dialog.open&&typeof dialog.close==="function")dialog.close();else dialog.remove();
    if(link) (link.dataset.idiomId?openIdiomReference(link.dataset.idiomId):navigateToWord(link.dataset.wordId)).catch(error=>showToast(`読み込みに失敗しました: ${error.message}`));
  });
  document.body.append(dialog);
  vectorizeBadges(dialog);
  if(typeof dialog.showModal==="function")dialog.showModal();else dialog.setAttribute("open","");
}

async function openIdiomReference(id, {historyMode = "push"} = {}) {
  await ensureIdioms();
  const hit = state.idiomResolver?.id(id);
  if (!hit) { showToast("この熟語は非表示、または見つかりません。"); return; }
  if(hit.archived) {
    await showArchivedIdiom(hit);
    return;
  }
  const entry=state.idiomEntries.find(item=>item.key===hit.id);
  if(entry)await loadIdiomSection(entry.sectionKey);
  state.search = "";
  el.searchInput.value = "";
  state.eikenLevel = "all";
  if (el.eikenFilter) el.eikenFilter.value = "all";
  setActiveView("idioms");
  renderIdioms();
  const hash = `#idiom-${encodeURIComponent(hit.id)}`;
  if (historyMode === "push") history.pushState(null, "", hash);
  document.getElementById(`idiom-${encodeURIComponent(hit.id)}`)?.scrollIntoView({behavior:"smooth",block:"center"});
}

async function navigateToIdiomTarget(targetId) {
  const listId = state.currentListId, listGeneration = listLoadGeneration;
  const isCurrent = () => generation === idiomNavigationGeneration &&
    listId === state.currentListId && listGeneration === listLoadGeneration && state.activeView === "idioms";
  const chapters = visibleIdiomGroups();
  const sections = chapters.flatMap(chapter => chapter.sections);
  const section = sections.find(section => `idiom-section-${section.key}` === targetId) ||
    chapters.find(chapter => `idiom-chapter-${chapter.key}` === targetId)?.sections[0] ||
    sections.find(section => `idiom-group-${section.groupKey}` === targetId);
  if (!section) return false;
  const generation = ++idiomNavigationGeneration;

  idiomNavigationPending = true;
  idiomLazyObserver?.disconnect();
  closeContentsMenu();
  const anchors = [];
  try {
    // Include preceding placeholders within the observer margin so they cannot expand after arrival.
    const keys = [String(section.key)];
    let distance = 0;
    for (let i = sections.indexOf(section) - 1; i >= 0 && distance < 1000 + window.innerHeight; i--) {
      keys.unshift(String(sections[i].key));
      const group = document.getElementById(`idiom-section-${sections[i].key}`)?.closest(".section-group");
      distance += Math.min(group?.getBoundingClientRect().height || 160, 160);
    }
    if (state.idiomLoadedSectionKeys) {
      const pending = [...state.idiomSectionPromises.values()];
      const results = await Promise.allSettled([
        ...keys.map(key => loadIdiomSection(key, { rerender: false })), ...pending,
      ]);
      if (!isCurrent()) return false;
      const failure = results.find(result => result.status === "rejected");
      if (failure) throw failure.reason;
    }
    if (!isCurrent()) return false;
    renderIdioms();
    for (const key of keys) {
      const group = document.getElementById(`idiom-section-${key}`)?.closest(".section-group");
      if (group) { group.classList.add("is-navigation-anchor"); anchors.push(group); }
    }
    // Resolve the destination only after rendering; the old DOM nodes have been replaced.
    await afterBodyPaint();
    if (!isCurrent()) return false;
    const target = document.getElementById(targetId);
    if (!target) return false;
    target.scrollIntoView({ behavior: "auto", block: "start" });
    await afterBodyPaint();
    if (!isCurrent()) return false;
    for (const group of anchors) group.classList.remove("is-navigation-anchor");
    await afterBodyPaint();
    if (!isCurrent()) return false;
    document.getElementById(targetId)?.scrollIntoView({ behavior: "auto", block: "start" });
    return true;
  } catch (error) {
    if (isCurrent()) showToast(`リンク先の読み込みに失敗しました: ${error.message}`);
    return false;
  } finally {
    for (const group of anchors) group.classList.remove("is-navigation-anchor");
    if (generation === idiomNavigationGeneration) {
      idiomNavigationPending = false;
      if (state.activeView === "idioms") setupIdiomLazyObserver();
    }
  }
}

function navigateToIdiom(event) {
  const button = event.target.closest("button[data-idiom-target]");
  if (!button) return false;
  void navigateToIdiomTarget(button.dataset.idiomTarget);
  return true;
}

function navigateToIndex(event) {
  const button = event.target.closest("button[data-index-target]");
  if (!button) return false;
  const target = document.getElementById(button.dataset.indexTarget);
  target?.scrollIntoView({ behavior: "smooth", block: "start" });
  closeContentsMenu();
  return true;
}

function setActiveView(view) {
  if (view === "index" && !state.indexRendered) renderAlphabeticalIndex();
  state.activeView = view;
  for (const panel of el.viewPanels) {
    const active = panel.dataset.viewPanel === view;
    panel.classList.toggle("is-active", active);
    panel.setAttribute("aria-hidden", String(!active));
  }
  el.viewTabList.setAttribute("aria-selected", String(view === "list"));
  el.viewTabIdioms.setAttribute("aria-selected", String(view === "idioms"));
  el.viewTabIndex.setAttribute("aria-selected", String(view === "index"));
  for (const tab of [el.viewTabList, el.viewTabIdioms, el.viewTabIndex]) tab.tabIndex = tab.dataset.view === view ? 0 : -1;
  if (view === "idioms") {
    renderIdioms();
    void ensureIdioms().catch(() => {});
  } else {
    renderContentsNav();
    if (state.search !== el.searchInput.value.trim() || state.search) void runSearch();
  }
  el.bookNav.querySelectorAll("[data-book-view]").forEach((button) => {
    if (button.dataset.bookView === view) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  });
  renderActiveBottomNav();
  setupSectionObserver();
  setupIndexObserver();
}

el.viewTabList.addEventListener("click", () => setActiveView("list"));
el.viewTabIdioms.addEventListener("click", () => setActiveView("idioms"));
el.viewTabIndex.addEventListener("click", () => setActiveView("index"));
document.querySelector(".view-tabs").addEventListener("keydown", event => {
  const tabs = [el.viewTabList, el.viewTabIdioms, el.viewTabIndex];
  const index = tabs.indexOf(document.activeElement);
  if (index < 0 || !["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
  event.preventDefault();
  const next = event.key === "Home" ? 0 : event.key === "End" ? tabs.length - 1 : (index + (event.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length;
  tabs[next].focus();
  setActiveView(tabs[next].dataset.view);
});

el.indexList.addEventListener("click", async (e) => {
  const item = e.target.closest('[data-action="index-jump"]');
  if (!item) return;
  item.setAttribute("aria-busy", "true");
  try {
    if (item.dataset.kind === "idiom") await openIdiomReference(item.dataset.wordId);
    else await navigateToWord(item.dataset.wordId);
  } catch (err) {
    showToast(`リンク先の読み込みに失敗しました: ${err.message}`);
  } finally {
    item.removeAttribute("aria-busy");
  }
});

// ---- 下部ナビ（一覧ではSection、索引では頭文字） ----

let sectionObserver;
let indexObserver;

function setBottomNavContent(html, ariaLabel) {
  if (!html) {
    el.sectionNav.hidden = true;
    el.sectionNav.innerHTML = "";
    el.sectionNav.removeAttribute("aria-label");
    document.body.classList.remove("has-section-nav");
    return;
  }
  el.sectionNav.hidden = false;
  el.sectionNav.setAttribute("aria-label", ariaLabel);
  el.sectionNav.innerHTML = html;
  document.body.classList.add("has-section-nav");
}

function renderSectionNav() {
  const sections = state.sections.filter(
    (section) => section.id != null && sectionMatchesEikenLevel(section.key)
  );
  const html = sections
    .map((section) => `<button type="button" data-section-key="${escapeHtml(String(section.key))}">${escapeHtml(section.name)}</button>`)
    .join("");
  setBottomNavContent(html, "セクション");
}

function renderIndexNav() {
  const groups = [...el.indexList.querySelectorAll(".index-group")];
  const html = groups
    .map((group) => {
      const letter = group.querySelector(".index-letter")?.textContent || "";
      return `<button type="button" data-index-target="${escapeHtml(group.id)}" data-index-key="${escapeHtml(group.dataset.indexKey || "")}">${escapeHtml(letter)}</button>`;
    })
    .join("");
  setBottomNavContent(html, "索引の頭文字");
  if (state.activeView === "index") {
    el.contentsNav.innerHTML = groups.map(group => {
      const letter = group.querySelector(".index-letter")?.textContent || "";
      return `<button type="button" class="contents-section" data-index-target="${escapeHtml(group.id)}"><span class="contents-item-text"><span class="contents-item-name">${escapeHtml(letter)}</span></span></button>`;
    }).join("") || '<p class="contents-empty">索引はありません。</p>';
  }
}

function renderActiveBottomNav() {
  if (state.activeView === "idioms") { renderIdiomNavigation(); return; }
  if (state.activeView === "index") renderIndexNav();
  else if (state.activeView === "list") renderSectionNav();
  else setBottomNavContent("", "");
}

function renderBookMatter() {
  const currentList = state.lists.find((list) => list.id === state.currentListId);
  const title = currentList?.name || "単語帳";
  el.bookTitleNodes.forEach((node) => {
    node.textContent = title;
  });
  renderPrintPartOptions();
}

function renderPrintPartOptions() {
  const selected = el.printPartSelect.value || "front";
  const chapterOptions = state.chapters
    .map((chapter, index) => `<option value="chapter:${escapeHtml(String(chapter.key))}">Chapter ${index + 1}　${escapeHtml(chapter.name)}</option>`)
    .join("");
  const crossover = state.currentListId === CROSSOVER_LIST_ID;
  el.printPartSelect.innerHTML =
    '<option value="front">前付け</option>' +
    (crossover ? '<option value="toc">詳細目次（単独・参考）</option>' : '<option value="toc">目次（単語番号）</option>') +
    chapterOptions +
    '<option value="idioms">熟語</option>' +
    '<option value="index">索引</option>' +
    (crossover ? '<option value="all">全体（軽量・章の目次のみ）</option>' : '<option value="all">全体（軽量・目次は単語番号）</option>') +
    (crossover ? '<option value="all-paged">全体（版組・章の目次のみ）</option>' : '<option value="all-paged">全体（版組・目次ページ番号あり）</option>');
  if ([...el.printPartSelect.options].some((option) => option.value === selected)) {
    el.printPartSelect.value = selected;
  }
  syncPrintLayoutControls();
}

function renderContentsNav() {
  // Background word loads must not replace the active tab’s menu.
  const wordContents = !["idioms", "index"].includes(state.activeView);
  if (state.activeView === "idioms") renderIdiomNavigation();
  if (state.activeView === "index") renderIndexNav();
  const withChapters = hasAnyChapter();
  const withSections = hasAnySection();
  if (!withChapters && !withSections) {
    const emptyHtml = '<p class="contents-empty">チャプター・セクションはありません。</p>';
    if (wordContents) el.contentsNav.innerHTML = emptyHtml;
    el.bookTocNav.innerHTML = emptyHtml;
    return;
  }

  const numberRanges = sectionNumberRanges(state.indexWords);
  const renderItems = (forPrintToc = false) => state.chapters
    .map((chapter, chapterIndex) => {
      const chapterTarget = withSections ? `chapter-frame-${chapter.key}` : `chapter-${chapter.key}`;
      const chapterSections = state.sections.filter(
        (section) => withSections && String(section.chapterKey) === String(chapter.key)
      );
      const firstSectionKey = chapterSections[0]?.key;
      const chapterSectionData =
        firstSectionKey != null ? ` data-nav-section-key="${escapeHtml(String(firstSectionKey))}"` : "";
      const chapterButton = withChapters
        ? forPrintToc
          ? `<a class="contents-chapter book-toc-link" href="#${escapeHtml(chapterTarget)}">${hierarchyIcon("chapter")}
            <span class="contents-item-text"><span class="contents-item-name">${escapeHtml(chapter.name)}</span>${
              chapter.subtitle ? `<span class="contents-item-subtitle">${escapeHtml(chapter.subtitle)}</span>` : ""
            }</span><span class="book-toc-page-no" aria-label="掲載ページ"></span></a>`
          : `<button type="button" class="contents-chapter" data-nav-target="${escapeHtml(chapterTarget)}"${chapterSectionData}>
            <span class="contents-item-text"><span class="contents-item-name">${escapeHtml(chapter.name)}</span>${
              chapter.subtitle ? `<span class="contents-item-subtitle">${escapeHtml(chapter.subtitle)}</span>` : ""
            }</span>
            <span class="contents-item-count">(${chapter.count})</span>
          </button>`
        : "";
      const groupByKey = new Map(
        state.groups
          .filter((group) => String(group.chapterKey) === String(chapter.key))
          .map((group) => [String(group.key), group])
      );
      let previousGroupKey = null;
      const sectionParts = [];
      for (const section of chapterSections) {
        const numberRange = numberRanges.get(String(section.key));
        const numberRangeText = numberRange ? `${numberRange.first}-${numberRange.last}` : String(section.count);
        const groupKey = section.groupId != null ? String(section.groupKey) : null;
        const group = groupKey ? groupByKey.get(groupKey) : null;
        if (group && groupKey !== previousGroupKey) {
          sectionParts.push(
            forPrintToc
              ? `<a class="contents-subgroup book-toc-link" href="#group-${escapeHtml(group.key)}">${hierarchyIcon("group")}<span class="contents-item-text"><span class="contents-item-name">${escapeHtml(group.name)}</span>${
                  group.subtitle ? `<span class="contents-item-subtitle">${escapeHtml(group.subtitle)}</span>` : ""
                }</span><span class="book-toc-page-no" aria-label="掲載ページ"></span></a>`
              : `<button type="button" class="contents-subgroup" data-nav-target="group-${escapeHtml(group.key)}" data-nav-section-key="${escapeHtml(String(section.key))}">
              <span class="contents-item-text"><span class="contents-item-name">${escapeHtml(group.name)}</span>${
                group.subtitle ? `<span class="contents-item-subtitle">${escapeHtml(group.subtitle)}</span>` : ""
              }</span>
              <span class="contents-item-count">(${group.count})</span>
            </button>`
          );
        }
        previousGroupKey = groupKey;
        sectionParts.push(
          forPrintToc
            ? `<a class="contents-section book-toc-link${withChapters ? " is-nested" : ""}${group ? " is-grouped" : ""}" href="#section-${escapeHtml(section.key)}"><span class="contents-item-text"><span class="contents-item-name">${escapeHtml(section.name)}</span>${
                section.subtitle ? `<span class="contents-item-subtitle">${escapeHtml(section.subtitle)}</span>` : ""
              }</span><span class="book-toc-word-range" aria-label="単語番号 ${escapeHtml(numberRangeText)}">${escapeHtml(numberRangeText)}</span><span class="book-toc-page-no" aria-label="掲載ページ"></span></a>`
            : `<button type="button" class="contents-section${withChapters ? " is-nested" : ""}${group ? " is-grouped" : ""}" data-nav-target="section-${escapeHtml(section.key)}" data-nav-section-key="${escapeHtml(String(section.key))}">
            <span class="contents-item-text"><span class="contents-item-name">${escapeHtml(section.name)}</span>${
              section.subtitle ? `<span class="contents-item-subtitle">${escapeHtml(section.subtitle)}</span>` : ""
            }</span>
            <span class="contents-item-count" title="登録ナンバー">(${escapeHtml(numberRangeText)})</span>
          </button>`
        );
      }
      const sections = sectionParts.join("");
      const printTocClass = forPrintToc ? ` book-toc-chapter chapter-tone-${(chapterIndex % 6) + 1}` : "";
      return `<div class="contents-group${printTocClass}">${chapterButton}${sections}</div>`;
    })
    .join("");
  if (wordContents) el.contentsNav.innerHTML = renderItems(false);
  el.bookTocNav.innerHTML = renderItems(true);
}

function setupSectionObserver() {
  if (sectionObserver) sectionObserver.disconnect();
  if (state.activeView === "idioms") {
    if (!("IntersectionObserver" in window)) return;
    sectionObserver = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        el.sectionNav.querySelectorAll("button").forEach(button => button.classList.toggle("active", button.dataset.idiomTarget === entry.target.id));
      }
    }, { rootMargin: "-45% 0px -50% 0px" });
    el.idiomList.querySelectorAll(".section-divider").forEach(node => sectionObserver.observe(node));
    return;
  }
  if (state.activeView !== "list") return;
  const dividers = el.wordList.querySelectorAll(".section-divider");
  if (!dividers.length) return;
  sectionObserver = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const key = entry.target.dataset.sectionKey;
        el.sectionNav.querySelectorAll("button").forEach((b) => b.classList.toggle("active", b.dataset.sectionKey === key));
      }
    },
    { rootMargin: "-45% 0px -50% 0px" }
  );
  dividers.forEach((d) => sectionObserver.observe(d));
}

function setupIndexObserver() {
  if (indexObserver) indexObserver.disconnect();
  if (state.activeView !== "index") return;
  const groups = el.indexList.querySelectorAll(".index-group");
  if (!groups.length) return;
  indexObserver = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const key = entry.target.dataset.indexKey;
        el.sectionNav.querySelectorAll("button").forEach((button) => {
          button.classList.toggle("active", button.dataset.indexKey === key);
        });
      }
    },
    { rootMargin: "-20% 0px -70% 0px" }
  );
  groups.forEach((group) => indexObserver.observe(group));
}

el.sectionNav.addEventListener("click", async (e) => {
  if (navigateToIdiom(e)) return;
  if (navigateToIndex(e)) return;
  const btn = e.target.closest("button[data-section-key]");
  if (!btn) return;
  btn.setAttribute("aria-busy", "true");
  try {
    await navigateToSection(btn.dataset.sectionKey, `section-${btn.dataset.sectionKey}`);
  } catch (err) {
    showToast(`リンク先の読み込みに失敗しました: ${err.message}`);
  } finally {
    btn.removeAttribute("aria-busy");
  }
});

// ---- 検索・進捗フィルタ ----

function applyFilters() {
  if (state.activeView === "idioms") renderIdioms();
  normalizeMeaningTypography(el.wordList);
  normalizeMeaningTypography(el.idiomList);
  vectorizeBadges(el.wordList);
  vectorizeBadges(el.idiomList);
  vectorizeBadges(document.getElementById("bookBadges"));
  const q = state.search.trim().toLowerCase();
  const entries = el.wordList.querySelectorAll(".entry");
  const indexedById = new Map(state.indexWords.map(w=>[w.id,w]));
  entries.forEach((entry) => {
    const haystack = entry.dataset.haystack || "";
    const matchesSearch = !q || (state.searchMatches ? state.searchMatches.has(entry.dataset.wordId) : haystack.includes(q));
    // Older cached HTML may not carry data-eiken: use the pinned index row.
    const indexed = indexedById.get(entry.dataset.wordId);
    const matchesEiken = matchLearningLevel(indexed?.tags || {oxford5000:entry.dataset.cefr,eiken:entry.dataset.eiken,eiken_estimate:entry.dataset.eikenEstimate}, state.eikenLevel);
    entry.hidden = !(matchesSearch && matchesEiken);
  });

  const sectionGroups = [...el.wordList.querySelectorAll(".section-group")];
  const filtering = !!q || state.eikenLevel !== "all";
  if (!filtering) {
    for (const group of sectionGroups) group.hidden = false;
    el.wordList.querySelectorAll(".chapter-divider, .group-divider, .section-divider, .label-divider").forEach((divider) => {
      divider.hidden = false;
    });
    const searchEmpty = el.wordList.querySelector(".search-empty");
    if (searchEmpty) searchEmpty.hidden = true;
    return;
  }

  const groupHasVisibleEntry = new Map();
  for (const group of sectionGroups) {
    const entriesContainer = group.querySelector(":scope > .section-entries");
    const groupChildren = entriesContainer ? [...entriesContainer.children] : [];
    const isLoaded = group.classList.contains("is-loaded");
    const hasVisibleEntry = isLoaded
      ? groupChildren.some((child) => child.classList.contains("entry") && !child.hidden)
      : !q && sectionMatchesEikenLevel(group.dataset.sectionKey);
    groupHasVisibleEntry.set(group, hasVisibleEntry);
    const sectionDivider = group.querySelector(":scope > .section-divider");
    if (sectionDivider) sectionDivider.hidden = !hasVisibleEntry;

    for (let i = 0; i < groupChildren.length; i += 1) {
      const labelDivider = groupChildren[i];
      if (!labelDivider.classList.contains("label-divider")) continue;
      let labelHasVisibleEntry = false;
      for (let j = i + 1; j < groupChildren.length; j += 1) {
        const next = groupChildren[j];
        if (next.classList.contains("label-divider")) break;
        if (next.classList.contains("entry") && !next.hidden) {
          labelHasVisibleEntry = true;
          break;
        }
      }
      labelDivider.hidden = !labelHasVisibleEntry;
    }
  }

  const visibleChapterKeys = new Set(
    sectionGroups
      .filter((group) => groupHasVisibleEntry.get(group))
      .map((group) => group.dataset.chapterKey)
  );
  const visibleGroupKeys = new Set(
    sectionGroups
      .filter((group) => groupHasVisibleEntry.get(group) && group.dataset.groupKey !== "none")
      .map((group) => group.dataset.groupKey)
  );
  for (const group of sectionGroups) {
    const chapterDivider = group.querySelector(":scope > .chapter-divider");
    if (chapterDivider) chapterDivider.hidden = !visibleChapterKeys.has(group.dataset.chapterKey);
    const groupDivider = group.querySelector(":scope > .group-divider");
    if (groupDivider) groupDivider.hidden = !visibleGroupKeys.has(group.dataset.groupKey);
    group.hidden =
      !groupHasVisibleEntry.get(group) &&
      (!chapterDivider || chapterDivider.hidden) &&
      (!groupDivider || groupDivider.hidden);
  }
  const searchEmpty = el.wordList.querySelector(".search-empty");
  if (searchEmpty) searchEmpty.hidden = sectionGroups.some((group) => !group.hidden);
}

// ---- 発音 / リンクコピー / 空所トグル ----

function speak(text, audioUrl, btn) {
  playPronunciation(text, {
    audioUrl,
    button: btn,
    onUnsupported: () => showToast("この端末は音声読み上げに対応していません"),
  });
}

async function copyLink(id) {
  const url = `${location.origin}${location.pathname}#word-${encodeURIComponent(id)}`;
  try {
    await navigator.clipboard.writeText(url);
    showToast("リンクをコピーしました");
  } catch {
    showToast(url);
  }
}

function toggleBlank(btn) {
  const showingAnswer = btn.dataset.state === "answer";
  btn.dataset.state = showingAnswer ? "blank" : "answer";
  btn.textContent = showingAnswer ? "＿＿＿" : btn.dataset.answer;
}

let toastTimer;
function showToast(msg) {
  el.toast.textContent = msg;
  el.toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.toast.hidden = true;
  }, 2200);
}

function flash(target) {
  target.classList.remove("flash");
  void target.offsetWidth;
  target.classList.add("flash");
}

function clearSearchForNavigation() {
  if (!state.search && !state.searchMatches && !el.searchInput.value) return;
  searchGeneration += 1;
  state.search = "";
  state.searchMatches = null;
  el.searchInput.value = "";
  el.searchInput.removeAttribute("aria-busy");
  applyFilters();
}

function clearEikenFilterForWord(word) {
  if (matchesEikenLevel(word)) return;
  state.eikenLevel = "all";
  el.eikenFilter.value = "all";
  state.indexRendered = false;
  applyFilters();
  renderActiveBottomNav();
}

function clearNavigationAnchors() {
  for (const group of navigationAnchorGroups) group.classList.remove("is-navigation-anchor");
  navigationAnchorGroups = [];
}

function setNavigationAnchors(sectionKeys) {
  clearNavigationAnchors();
  navigationAnchorGroups = sectionKeys
    .map((key) => el.wordList.querySelector(`.section-group[data-section-key="${CSS.escape(String(key))}"]`))
    .filter(Boolean);
  for (const group of navigationAnchorGroups) group.classList.add("is-navigation-anchor");
}

function waitForNavigationLayout() {
  return new Promise((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(resolve));
  });
}

async function prepareNavigationSection(sectionKey, generation) {
  const targetKey = String(sectionKey);
  const sectionKeys = navigationSectionKeys(state.sections, targetKey, window.innerHeight / 2);
  const sectionIndexByKey = new Map(state.sections.map((section, index) => [String(section.key), index]));
  const targetIndex = sectionIndexByKey.get(targetKey) ?? -1;
  lazyLoadGeneration += 1;
  lazySectionObserver?.disconnect();
  const pendingLoads = [...state.sectionPromises.entries()]
    .filter(([key]) => (sectionIndexByKey.get(String(key)) ?? Number.POSITIVE_INFINITY) <= targetIndex)
    .map(([, promise]) => promise);
  const targetPromise = loadSection(targetKey);
  const adjacentPromises = sectionKeys.filter((key) => key !== targetKey).map((key) => loadSection(key));
  const results = await Promise.allSettled([targetPromise, ...adjacentPromises, ...pendingLoads]);
  const failedLoad = results.find((result) => result.status === "rejected");
  if (failedLoad) {
    if (generation === navigationGeneration) {
      clearNavigationAnchors();
      setupLazySectionObserver();
    }
    throw failedLoad.reason;
  }
  if (generation !== navigationGeneration) return false;

  // 監視余白に入り得る直前側のセクションも実寸でレイアウトしておく。未読込プレースホルダーが移動後に
  // 展開され、目的位置を下へ押し流す現象を防ぐ。
  setNavigationAnchors(sectionKeys);
  await waitForNavigationLayout();
  return generation === navigationGeneration;
}

async function scrollToNavigationTarget(target, { block = "start", flashTarget = false, generation } = {}) {
  if (generation !== navigationGeneration) return false;
  if (!target) {
    clearNavigationAnchors();
    setupLazySectionObserver();
    return false;
  }
  await waitForNavigationLayout();
  if (generation !== navigationGeneration) return false;
  target.scrollIntoView({ behavior: "auto", block });

  // content-visibilityの再計算後にも同じ要素へ合わせ、推定高によるずれを残さない。
  await waitForNavigationLayout();
  if (generation !== navigationGeneration) return false;
  target.scrollIntoView({ behavior: "auto", block });

  // 実寸を記憶させた後は通常のcontent-visibilityへ戻し、その状態で最終位置を合わせる。
  clearNavigationAnchors();
  await waitForNavigationLayout();
  if (generation !== navigationGeneration) return false;
  target.scrollIntoView({ behavior: "auto", block });
  if (flashTarget) flash(target);
  setupLazySectionObserver();
  return true;
}

async function navigateToSection(sectionKey, targetId) {
  const generation = ++navigationGeneration;
  if (state.activeView !== "list") setActiveView("list");
  clearSearchForNavigation();
  if (sectionKey != null && !(await prepareNavigationSection(sectionKey, generation))) return false;
  if (sectionKey == null) await waitForNavigationLayout();
  const target = document.getElementById(targetId);
  return scrollToNavigationTarget(target, { block: "start", flashTarget: true, generation });
}

async function navigateToWord(id, { historyMode = "push", block = "center" } = {}) {
  const normalizedId = String(id);
  const meta = state.wordMetaById.get(normalizedId);
  if (!meta) return false;
  const generation = ++navigationGeneration;
  if (state.activeView !== "list") setActiveView("list");
  clearSearchForNavigation();
  clearEikenFilterForWord(meta);
  if (!(await prepareNavigationSection(meta.sectionKey, generation))) return false;
  const target = document.getElementById(`word-${normalizedId}`);
  if (!target) {
    clearNavigationAnchors();
    setupLazySectionObserver();
    return false;
  }
  if (historyMode === "push") history.pushState(null, "", `#word-${encodeURIComponent(normalizedId)}`);
  const scrolled = await scrollToNavigationTarget(target, { block, flashTarget: true, generation });
  if (!scrolled) return false;
  return true;
}

async function openWordFromWebMCP(listId, wordId) {
  const normalizedWordId = String(wordId);
  if (state.currentListId !== listId) {
    const notebookExists = state.lists.some((list) => list.id === listId);
    if (!notebookExists) throw new Error("指定された単語帳が見つかりません。");
    el.listSelect.value = listId;
    await selectList(listId);
  }
  if (!state.wordMetaById.has(normalizedWordId)) throw new Error("指定された単語が見つかりません。");
  await navigateToWord(normalizedWordId);
}

async function applyHashScroll({ cancelOnMissing = false } = {}) {
  if (location.hash.startsWith("#idiom-")) {
    try { await openIdiomReference(decodeURIComponent(location.hash.slice(7)), {historyMode:"none"}); }
    catch (err) { showToast(`リンク先の読み込みに失敗しました: ${err.message}`); }
    return;
  }
  const id = wordIdFromHash(location.hash);
  if (!id || !state.wordMetaById.has(id)) {
    if (cancelOnMissing) {
      navigationGeneration += 1;
      clearNavigationAnchors();
      setupLazySectionObserver();
    }
    return;
  }
  try {
    await navigateToWord(id, { historyMode: "none" });
  } catch (err) {
    showToast(`リンク先の読み込みに失敗しました: ${err.message}`);
  }
}

// ---- 設定メニュー / チャプター・セクション一覧 ----

function closeSettingsMenu() {
  el.settingsMenu.classList.remove("is-open");
  el.settingsToggle.setAttribute("aria-expanded", "false");
  el.settingsToggle.setAttribute("aria-label", "設定を開く");
}

function closeContentsMenu() {
  el.contentsMenu.classList.remove("is-open");
  el.menuToggle.setAttribute("aria-expanded", "false");
  el.menuToggle.setAttribute("aria-label", "本書のメニューを開く");
}

function toggleSettingsMenu() {
  const open = !el.settingsMenu.classList.contains("is-open");
  closeContentsMenu();
  el.settingsMenu.classList.toggle("is-open", open);
  el.settingsToggle.setAttribute("aria-expanded", String(open));
  el.settingsToggle.setAttribute("aria-label", open ? "設定を閉じる" : "設定を開く");
}

function toggleContentsMenu() {
  const open = !el.contentsMenu.classList.contains("is-open");
  closeSettingsMenu();
  el.contentsMenu.classList.toggle("is-open", open);
  el.menuToggle.setAttribute("aria-expanded", String(open));
  el.menuToggle.setAttribute("aria-label", open ? "本書のメニューを閉じる" : "本書のメニューを開く");
}

// ---- イベント委譲 ----

el.wordList.addEventListener("click", (e) => {
  const refLink = e.target.closest("a.ref");
  if (refLink) {
    e.preventDefault();
    (refLink.dataset.idiomId ? openIdiomReference(refLink.dataset.idiomId) : navigateToWord(refLink.dataset.wordId)).catch((err) => {
      showToast(`リンク先の読み込みに失敗しました: ${err.message}`);
    });
    return;
  }
  const actionEl = e.target.closest("[data-action]");
  if (!actionEl) return;
  const action = actionEl.dataset.action;
  if (action === "speak") speak(actionEl.dataset.text, actionEl.dataset.audioUrl, actionEl);
  else if (action === "copy-link") copyLink(actionEl.dataset.wordId);
  else if (action === "toggle-blank") toggleBlank(actionEl);
  else if (action === "show-idioms") {
    el.searchInput.value = actionEl.dataset.spelling;
    state.search = actionEl.dataset.spelling;
    setActiveView("idioms");
    if (state.idiomEntries) renderIdioms();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
  else if (action === "retry-section") loadSection(actionEl.dataset.sectionKey, { forceRefresh: true }).catch(() => {});
});

let searchTimer;
el.searchInput.addEventListener("input", () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(runSearch, 250);
});

async function runSearch() {
  const query = el.searchInput.value.trim();
  const generation = ++searchGeneration;
  state.search = query;
  if (state.activeView === "idioms") {
    state.searchMatches = null;
    if (query || state.eikenLevel !== "all") {
      el.searchInput.setAttribute("aria-busy", "true");
      try { await loadAllIdiomSections(); }
      finally { if (generation === searchGeneration) el.searchInput.removeAttribute("aria-busy"); }
    } else renderIdioms();
    return;
  }
  if (!query) {
    state.searchMatches = null;
    el.searchInput.removeAttribute("aria-busy");
    applyFilters();
    return;
  }

  const listId = state.currentListId;
  el.searchInput.setAttribute("aria-busy", "true");
  try {
    const data = await api(`/lists/${encodeURIComponent(listId)}/viewer/search?q=${encodeURIComponent(query)}`);
    if (generation !== searchGeneration || listId !== state.currentListId) return;
    await loadSectionsWithLimit(
      (data.matches || []).map((match) => match.sectionKey),
      3,
      () => generation === searchGeneration && listId === state.currentListId
    );
    if (generation !== searchGeneration || listId !== state.currentListId) return;
    state.searchMatches = new Set((data.matches || []).map((match) => match.wordId));
    applyFilters();
  } catch (err) {
    if (generation === searchGeneration) showToast(`検索に失敗しました: ${err.message}`);
  } finally {
    if (generation === searchGeneration) el.searchInput.removeAttribute("aria-busy");
  }
}

el.listSelect.addEventListener("change", (e) => selectList(e.target.value));

el.eikenFilter.addEventListener("change", () => {
  state.eikenLevel = el.eikenFilter.value;
  if(state.activeView==="idioms"&&state.eikenLevel!=="all")void loadAllIdiomSections().catch(error=>showToast(`熟語の読み込みに失敗しました: ${error.message}`));
  applyFilters();
  state.indexRendered = false;
  if (state.activeView === "index") renderAlphabeticalIndex();
  renderActiveBottomNav();
});

el.jumpForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const raw = el.jumpInput.value.trim();
  if (!raw) return;
  const targetWord =
    state.indexWords.find((word) => String(word.seqNo) === raw) ||
    state.indexWords.find((word) => String(word.seqNo).startsWith(`${raw}-`));
  if (!targetWord) {
    showToast(`no.${raw} は見つかりませんでした`);
    return;
  }
  closeSettingsMenu();
  try {
    await navigateToWord(targetWord.id);
  } catch (err) {
    showToast(`リンク先の読み込みに失敗しました: ${err.message}`);
  }
});

el.settingsToggle.addEventListener("click", (e) => {
  e.stopPropagation();
  toggleSettingsMenu();
});
el.menuToggle.addEventListener("click", (e) => {
  e.stopPropagation();
  toggleContentsMenu();
});
async function handleContentsNavigation(e) {
  if (navigateToIdiom(e)) return;
  if (navigateToIndex(e)) return;
  const btn = e.target.closest("button[data-nav-target]");
  if (!btn) return;
  btn.setAttribute("aria-busy", "true");
  try {
    const moved = await navigateToSection(btn.dataset.navSectionKey ?? null, btn.dataset.navTarget);
    if (moved) closeContentsMenu();
  } catch (err) {
    showToast(`リンク先の読み込みに失敗しました: ${err.message}`);
  } finally {
    btn.removeAttribute("aria-busy");
  }
}

el.contentsNav.addEventListener("click", handleContentsNavigation);
el.bookTocNav.addEventListener("click", handleContentsNavigation);

el.bookNav.addEventListener("click", (e) => {
  const button = e.target.closest("[data-book-view]");
  if (!button) return;
  setActiveView(button.dataset.bookView);
  closeContentsMenu();
  window.scrollTo({ top: 0, behavior: "auto" });
});
window.addEventListener("hashchange", () => {
  applyHashScroll({ cancelOnMissing: true }).catch(() => {});
});
document.addEventListener("click", (e) => {
  if (el.settingsMenu.contains(e.target) || el.settingsToggle.contains(e.target)) return;
  if (el.contentsMenu.contains(e.target) || el.menuToggle.contains(e.target)) return;
  closeSettingsMenu();
  closeContentsMenu();
});
document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape") return;
  closeSettingsMenu();
  closeContentsMenu();
});

window.addEventListener(
  "scroll",
  () => {
    el.backToTopBtn.hidden = window.scrollY < 400;
  },
  { passive: true }
);
el.backToTopBtn.addEventListener("click", () => window.scrollTo({ top: 0, behavior: "smooth" }));


// ---- 本全体の印刷 ----

function waitForPrintLayout() {
  return new Promise((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(resolve));
  });
}

let bookPrintInProgress = false;

function openDedicatedPrintView() {
  const url = new URL(window.location.href);
  const selected = el.printPartSelect.value || "front";
  if (
    selected === "all-paged" &&
    !window.confirm("全体の版組には長い時間がかかり、端末のメモリを多く使用します。続けますか？")
  ) return;
  url.searchParams.set("list", state.currentListId);
  url.searchParams.set("mode", "print");
  url.searchParams.set("print", "book");
  url.searchParams.set("pageSize", el.printPageSize.value);
  url.searchParams.set("fontSize", el.printFontSize.value);
  url.searchParams.set("lineHeight", el.printLineHeight.value);
  url.searchParams.set("pagination", el.printPagination.value);
  url.searchParams.set("printLayout", normalizedPrintLayout(el.printLayout?.value || initialPrintSetting("printLayout")));
  url.searchParams.set("exampleColumns", el.printExampleColumns.value);
  url.searchParams.set("tocColumns", el.printTocColumns.value);
  if (selected.startsWith("chapter:")) {
    url.searchParams.set("part", "chapter");
    url.searchParams.set("chapter", selected.slice("chapter:".length));
  } else {
    url.searchParams.set("part", selected);
    url.searchParams.delete("chapter");
  }
  window.open(url, "_blank", "noopener");
}

function loadPagedJs() {
  if (window.PagedPolyfill?.preview) return Promise.resolve();
  return new Promise((resolve, reject) => {
    window.PagedConfig = { auto: false };
    const script = document.createElement("script");
    script.src = PAGED_JS_URL;
    script.onload = resolve;
    script.onerror = () => reject(new Error("ページ組版ライブラリを読み込めませんでした。"));
    document.head.appendChild(script);
  });
}

function removeLeadingEmptyChapterPrintPages() {
  if (PRINT_PART !== "chapter") return 0;
  let removed = 0;
  while (true) {
    const firstPage = document.querySelector(".pagedjs_page");
    const content = firstPage?.querySelector(".pagedjs_page_content");
    if (!content) break;
    const copy = content.cloneNode(true);
    copy.querySelectorAll(".print-running-header").forEach((header) => header.remove());
    const hasText = !!copy.textContent?.trim();
    const hasMedia = !!copy.querySelector("img, svg, canvas, video, iframe, object");
    if (hasText || hasMedia) break;
    firstPage.remove();
    removed += 1;
  }
  return removed;
}

function registerPagedProgressHandler(sectionKeys) {
  if (!window.Paged?.Handler || !window.Paged?.registerHandlers) return false;
  const sectionIndexByKey = new Map(sectionKeys.map((key, index) => [String(key), index]));
  const chapterByKey = new Map(state.chapters.map((chapter) => [String(chapter.key), chapter]));
  const groupByKey = new Map(state.groups.map((group) => [String(group.key), group]));
  const sectionMetaByKey = new Map(state.sections.map((section) => {
    const sectionKey = String(section.key);
    const chapterKey = String(section.chapterKey);
    const groupKey = section.groupId != null ? String(section.groupKey) : "none";
    const chapter = chapterByKey.get(chapterKey);
    const group = groupKey !== "none" ? groupByKey.get(groupKey) : null;
    const sourceNode = document.querySelector(`.section-group[data-section-key="${CSS.escape(sectionKey)}"]`);
    return [sectionKey, {
      chapter: [chapter?.name || "Chapter", chapter?.subtitle].filter(Boolean).join(" "),
      group: group ? [group.name, group.subtitle].filter(Boolean).join(" ") : "",
      section: [section.name || "Section", section.subtitle].filter(Boolean).join(" "),
      color: getComputedStyle(sourceNode || document.documentElement).getPropertyValue("--chapter-color-deep").trim() || "#123b63",
    }];
  }));
  const totalSections = sectionKeys.length;
  const pageSizeLabel = PRINT_PAGE_SIZE_LABELS[normalizedPrintPageSize(el.printPageSize.value)];
  let renderedPages = 0;
  let highestSectionIndex = -1;
  let highestReportedPercent = 48;

  class PrintProgressHandler extends window.Paged.Handler {
    deferredIllustrations = new Map();

    renderNode(node, sourceNode, layout) {
      if (document.body.dataset.printPagination === "section" || sourceNode?.closest?.(".print-three-column")) return;
      const entry = node.closest?.(".entry");
      if (!entry) return;
      const page = layout.element.closest(".pagedjs_page");
      const deferred = this.deferredIllustrations.get(entry.dataset.wordId);
      const card = entry.querySelector(".entry-card");
      if (deferred && deferred.page !== page && card) {
        // 見出しごと次ページへ移った場合は元の画像が再描画される。
        if (!entry.querySelector(".headword")?.textContent.trim()) {
          deferred.figure.dataset.printDeferredIllustration = "true";
          card.prepend(deferred.figure);
        }
        if (deferred.breakBefore == null) delete deferred.lastBlock.dataset.breakBefore;
        else deferred.lastBlock.dataset.breakBefore = deferred.breakBefore;
        this.deferredIllustrations.delete(entry.dataset.wordId);
      }

      const figure = node.matches?.(".entry-illustration")
        ? node : node.matches?.(".entry-illustration img") ? node.closest(".entry-illustration") : null;
      if (!figure?.querySelector("img")) return;
      const inserted = entry.querySelector('[data-print-deferred-illustration="true"]');
      if (inserted && inserted !== figure) {
        figure.style.display = "none";
        return;
      }
      const bounds = figure.getBoundingClientRect();
      // Paged.jsははみ出した内容を横方向の仮想カラムへ送るため、横位置も判定する。
      const headBounds = entry.querySelector(".entry-head")?.getBoundingClientRect();
      const headOnPage = headBounds && headBounds.left < layout.bounds.right
        && headBounds.right > layout.bounds.left && headBounds.top < layout.bounds.bottom;
      const imageOverflows = bounds.left >= layout.bounds.right || bounds.bottom > layout.bounds.bottom + 1;
      if (!headOnPage || !imageOverflows) return;
      const sourceEntry = sourceNode.closest(".entry");
      const blocks = [...sourceEntry.querySelectorAll(".sense-line, .print-example-row, .notes-block")];
      const lastBlock = blocks.at(-1);
      if (!lastBlock) return;
      // 画像だけ収まらない場合は本文を先に流す。最後の情報行を保険として残し、
      // 短い項目でも画像が次ページの同じ単語から切り離されないようにする。
      this.deferredIllustrations.set(entry.dataset.wordId, {
        page,
        figure: sourceNode.closest(".entry-illustration").cloneNode(true),
        lastBlock,
        breakBefore: lastBlock.dataset.breakBefore,
      });
      lastBlock.dataset.breakBefore = "page";
      figure.style.display = "none";
    }

    afterPageLayout(pageElement) {
      renderedPages += 1;
      const sectionNodes = pageElement?.querySelectorAll?.(".section-group[data-section-key]") || [];
      for (const sectionNode of sectionNodes) {
        const index = sectionIndexByKey.get(String(sectionNode.dataset.sectionKey));
        if (index != null) highestSectionIndex = Math.max(highestSectionIndex, index);
      }

      const firstSectionNode = sectionNodes[0];
      for (const entries of pageElement?.querySelectorAll?.(".section-entries") || []) {
        if (!entries.querySelector(".entry") || entries.closest(".print-three-column")) continue;
        entries.classList.add("has-print-entry-rail");
        if (!entries.querySelector(":scope > .print-entry-rail-line")) {
          const rail = document.createElement("span");
          rail.className = "print-entry-rail-line";
          rail.setAttribute("aria-hidden", "true");
          entries.prepend(rail);
        }
      }
      const entryNodes = [...(pageElement?.querySelectorAll?.(".entry[data-word-id]") || [])];
      if (document.body.dataset.printPagination !== "section") {
        for (const entry of entryNodes) {
          const head = entry.querySelector(".entry-head");
          const number = entry.querySelector(".entry-no");
          if (entry.closest(".print-three-column")) {
            // Grid rows may continue across Paged.js pages. Absolute-position
            // numbers can be cloned into empty continuation fragments.
            if (!head?.querySelector(".headword")?.textContent.trim()) number?.remove();
            else if (!number) {
              const badge = document.createElement("div");
              badge.className = "entry-no";
              badge.textContent = entry.dataset.no;
              badge.dataset.digits = String(badge.textContent.trim().length);
              entry.querySelector(".cv-print-main")?.prepend(badge);
            }
            continue;
          }
          // Paged.jsは空の見出し断片にも番号の背景を残すことがある。
          // 実際の見出し語があるページだけに番号を描画する。
          if (!head?.querySelector(".headword")?.textContent.trim()) {
            number?.remove();
          } else {
            const badge = number || document.createElement("div");
            badge.className = "entry-no";
            badge.textContent = entry.dataset.no;
            head.prepend(badge);
          }
        }
      }
      const firstEntry = entryNodes[0];
      const lastEntry = entryNodes.at(-1);
      if (this.previousLastEntry && firstEntry
        && this.previousLastEntry.dataset.wordId === firstEntry.dataset.wordId) {
        this.previousLastEntry.classList.add("print-entry-fragment-continues");
        firstEntry.classList.add("print-entry-fragment-continuation");
        const firstFragmentBlock = firstEntry.querySelector(
          ".entry-card > .sense-line, .entry-card > .example-list, .entry-notes > .notes-block"
        );
        firstFragmentBlock?.classList.add("print-fragment-first-block");
      }
      this.previousLastEntry = lastEntry || null;
      const isChapterDoor = !!pageElement?.querySelector?.(".print-chapter-door");
      const firstPageMeta = firstSectionNode
        ? sectionMetaByKey.get(String(firstSectionNode.dataset.sectionKey))
        : null;
      if (firstSectionNode && !isChapterDoor) {
        const meta = firstPageMeta;
        if (meta) {
          const header = document.createElement("div");
          header.className = "print-running-header";
          header.setAttribute("aria-hidden", "true");
          header.style.setProperty("--print-header-color", meta.color);
          const left = document.createElement("span");
          left.className = "print-running-header-left";
          left.textContent = meta.group ? `${meta.chapter} / ${meta.group}` : meta.chapter;
          const right = document.createElement("span");
          right.className = "print-running-header-right";
          right.textContent = meta.section;
          header.append(left, right);
          pageElement.prepend(header);
        }
      }
      if (!isChapterDoor && pageElement?.querySelector?.(".section-group, .entry")) {
        const footer = document.createElement("div");
        footer.className = "print-running-footer";
        footer.setAttribute("aria-hidden", "true");
        footer.style.setProperty("--print-header-color", firstPageMeta?.color || "#123b63");
        const pageNumberSlot = document.createElement("span");
        pageNumberSlot.className = "print-page-number-slot";
        footer.append(pageNumberSlot);
        pageElement.append(footer);
      }

      const calculatedPercent = totalSections && highestSectionIndex >= 0
        ? 50 + ((highestSectionIndex + 1) / totalSections) * 44
        : Math.min(90, 45 + renderedPages * 3);
      highestReportedPercent = Math.max(highestReportedPercent, calculatedPercent);
      setPrintProgress(highestReportedPercent, `ページを組版中（${pageSizeLabel}・${renderedPages}ページ）`);
    }

    afterRendered(flow) {
      const removedPages = removeLeadingEmptyChapterPrintPages();
      const totalPages = Math.max(0, (Number(flow?.total) || renderedPages) - removedPages);
      setPrintProgress(96, `版組完了（${pageSizeLabel}・${totalPages}ページ）`);
    }
  }

  window.Paged.registerHandlers(PrintProgressHandler);
  return true;
}

function preparePrintHierarchy(three = false) {
  for (const sectionGroup of [...el.wordList.querySelectorAll(".section-group")]) {
    const groupDivider = sectionGroup.querySelector(":scope > .group-divider");
    const sectionDivider = sectionGroup.querySelector(":scope > .section-divider");
    if (groupDivider && sectionDivider) {
      const headingStack = document.createElement("div");
      headingStack.className = "print-heading-stack";
      groupDivider.before(headingStack);
      headingStack.append(groupDivider, sectionDivider);
    }

    if (three || document.body.dataset.printPagination !== "standard") continue;
    const chapterDivider = sectionGroup.querySelector(":scope > .chapter-divider");
    if (!chapterDivider) continue;
    const sectionStyle = getComputedStyle(sectionGroup);
    chapterDivider.style.setProperty("--chapter-color-deep", sectionStyle.getPropertyValue("--chapter-color-deep"));
    chapterDivider.style.setProperty("--chapter-color", sectionStyle.getPropertyValue("--chapter-color"));
    chapterDivider.style.setProperty("--hierarchy-copy-column", "17mm");
    chapterDivider.classList.add("print-chapter-door");
    sectionGroup.before(chapterDivider);
    sectionGroup.classList.remove("has-chapter-divider");
  }
  const firstChapterDoor = el.wordList.querySelector(":scope > .print-chapter-door");
  if (firstChapterDoor) el.wordList.before(firstChapterDoor);
}

function printSectionKeys() {
  if (PRINT_PART === "all" || PRINT_PART === "all-paged") {
    return state.sections.map((section) => String(section.key));
  }
  if (PRINT_PART !== "chapter" || PRINT_CHAPTER_KEY == null) return [];
  return state.sections
    .filter((section) => String(section.chapterKey) === String(PRINT_CHAPTER_KEY))
    .map((section) => String(section.key));
}

function printPartLabel() {
  if (PRINT_PART === "idioms") return "熟語";
  if (PRINT_PART === "all") return "全体";
  if (PRINT_PART === "all-paged") return "全体（版組）";
  if (PRINT_PART === "front") return "前付け";
  if (PRINT_PART === "toc") return "目次";
  if (PRINT_PART === "index") return "索引";
  const chapterIndex = state.chapters.findIndex((chapter) => String(chapter.key) === String(PRINT_CHAPTER_KEY));
  const chapter = state.chapters[chapterIndex];
  return chapter ? `Chapter ${chapterIndex + 1} ${chapter.name}` : "Chapter";
}

function preparePrintIllustrationWrapping() {
  if (document.body.dataset.printPagination === "section") return;
  for (const entryBody of document.querySelectorAll(".entry-body")) {
    const entryCard = entryBody.querySelector(":scope > .entry-content > .entry-card");
    const illustration = entryCard?.querySelector(":scope > .entry-illustration");
    if (!illustration || !entryCard) continue;

    // 通常は本文右上から回り込ませる。収まらない画像は版組時に次ページへ送る。
    entryCard.prepend(illustration);
    entryBody.closest(".entry")?.classList.add("has-print-anchored-illustration");
  }
}

function preparePrintEntryFlow() {
  if (document.body.dataset.printPagination === "section") return;
  const columns = boundedIntegerPrintSetting(el.printExampleColumns.value, 2, 1, 3);
  for (const entry of document.querySelectorAll(".entry")) {
    if (entry.closest(".print-idioms-compact")) continue;
    const number = entry.querySelector(":scope > .entry-no");
    const head = entry.querySelector(".entry-head");
    // 番号を見出しと同じ改ページ不可の行に入れ、背景だけの断片も残さない。
    if (number && head) head.prepend(number);
    for (const examples of entry.querySelectorAll(".example-list")) {
      const lines = [...examples.querySelectorAll(":scope > .example-line")];
      for (let i = 0; i < lines.length; i += columns) {
        const row = document.createElement("div");
        row.className = "print-example-row";
        examples.append(row);
        row.append(...lines.slice(i, i + columns));
      }
    }
  }
}

function usesCompactIdiomPrint(listId, part) {
  return listId === CROSSOVER_LIST_ID && ["idioms", "all"].includes(part);
}

function printPanelIds(listId, part) {
  const keepIds = {
    front: new Set(["bookIntroduction", "bookStructure", "bookBadges", "bookAppGuide"]),
    toc: new Set(["bookToc"]),
    chapter: new Set(["wordList"]),
    index: new Set(["indexList"]),
    idioms: new Set(["idiomList"]),
    all: new Set(["bookIntroduction", "bookStructure", "bookBadges", "bookAppGuide", "bookToc", "wordList", "idiomList", "indexList"]),
    "all-paged": new Set(["bookIntroduction", "bookStructure", "bookBadges", "bookAppGuide", "bookToc", "wordList", "idiomList", "indexList"]),
  }[part] || new Set(["wordList"]);
  // The Crossover bound booklet uses the short Chapter guide in its front
  // matter rather than an extra detailed TOC. Keep the interactive Web
  // contents and independently requested TOC print route intact.
  if (listId === CROSSOVER_LIST_ID && ["all", "all-paged"].includes(part)) {
    keepIds.delete("bookToc");
  }

  return keepIds;
}

function prepareLightweightPrintDom(three = false) {
  const compactIdioms = usesCompactIdiomPrint(state.currentListId, PRINT_PART);
  document.body.dataset.printPart = PRINT_PART;
  if (["index", "all", "all-paged"].includes(PRINT_PART) && !state.indexRendered) renderAlphabeticalIndex();

  const keepIds = printPanelIds(state.currentListId, PRINT_PART);

  for (const panel of [...document.querySelectorAll("body > .view-panel")]) {
    if (!keepIds.has(panel.id)) panel.remove();
  }
  const printPanels = [...document.querySelectorAll("body > .view-panel")];
  printPanels.forEach((panel, index) => {
    panel.classList.add("is-active");
    panel.setAttribute("aria-hidden", "false");
    panel.classList.toggle("print-page-break-before", index > 0);
  });
  if (PRINT_PART === "chapter") {
    for (const group of [...el.wordList.querySelectorAll(".section-group")]) {
      if (String(group.dataset.chapterKey) !== String(PRINT_CHAPTER_KEY)) group.remove();
    }
  }
  preparePrintHierarchy(three);
  if (compactIdioms) prepareCompactIdiomPrint(el.idiomList, normalizedPrintPageSize(el.printPageSize.value), PRINT_PAGE_DIMENSIONS);
  if (three) prepareCrossoverThreeColumn(el.wordList);
  else {
    preparePrintEntryFlow();
    preparePrintIllustrationWrapping();
  }
  document.querySelectorAll("[data-haystack]").forEach((node) => node.removeAttribute("data-haystack"));
  document.querySelectorAll(".speak-btn, .copy-link-btn, .blank-toggle").forEach((node) => {
    if (node.classList.contains("blank-toggle")) node.replaceWith(document.createTextNode(node.textContent || ""));
    else node.remove();
  });
  document.querySelectorAll(".topbar, .subbar, .section-nav, .back-to-top, .toast, .loading-progress, .loading-msg, .empty-msg, .ptr-indicator").forEach((node) => node.remove());
}

async function printWholeBook() {
  if (bookPrintInProgress || !state.currentListId) return;
  if (!PRINT_BOOK_MODE) {
    openDedicatedPrintView();
    return;
  }
  bookPrintInProgress = true;
  const listId = state.currentListId;
  const generation = listLoadGeneration;
  const sectionKeys = printSectionKeys();
  if (PRINT_PART === "chapter" && sectionKeys.length === 0) {
    showToast("対象Chapterが見つかりませんでした。");
    bookPrintInProgress = false;
    return;
  }
  setPrintProgress(1, "印刷準備を開始");
  const savedSearch = {
    query: state.search,
    matches: state.searchMatches,
    input: el.searchInput.value,
  };
  let printPrepared = false;
  let printFailed = false;
  el.printBookBtn.disabled = true;
  el.printBookBtn.setAttribute("aria-busy", "true");
  setPrintProgress(5, sectionKeys.length
    ? `印刷用データを読み込み中（0 / ${sectionKeys.length}）`
    : `${printPartLabel()}を準備中`);
  lazySectionObserver?.disconnect();

  try {
    const failures = await loadAllSectionsForPrint(sectionKeys, 4, () => {
      const active = generation === listLoadGeneration && listId === state.currentListId;
      if (active) {
        const loaded = sectionKeys.filter((key) => state.loadedSectionKeys.has(key)).length;
        const percent = 5 + (loaded / sectionKeys.length) * 35;
        setPrintProgress(percent, `印刷用データを読み込み中（${loaded} / ${sectionKeys.length}）`);
      }
      return active;
    });
    if (generation !== listLoadGeneration || listId !== state.currentListId) return;

    const unloaded = sectionKeys.filter((key) => !state.loadedSectionKeys.has(key));
    if (failures.length || unloaded.length) {
      throw new Error(`${unloaded.length || failures.length}セクションを読み込めませんでした。通信状態を確認して再度お試しください。`);
    }

    searchGeneration += 1;
    state.search = "";
    state.searchMatches = null;
    el.searchInput.value = "";
    if (PRINT_PART === "index") await ensureIdioms();
    if (["idioms", "all", "all-paged"].includes(PRINT_PART)) {
      await ensureIdioms();
      await loadAllIdiomSections();
      renderIdioms();
    }
    applyFilters();
    printPrepared = true;
    setPrintProgress(40, "印刷用データの読み込み完了");

    const three = usesCrossoverThreeColumns(listId, PRINT_PART);
    const compactIdioms = usesCompactIdiomPrint(listId, PRINT_PART);
    const native = compactIdioms || PRINT_PART === "all" || (three && PRINT_PART === "chapter");
    document.body.classList.add("is-printing-book");
    document.body.dataset.printEngine = native ? "native" : "paged";
    if (three || compactIdioms) document.documentElement.dataset.theme = "light";
    prepareLightweightPrintDom(three);
    if (three && PRINT_PART === "chapter") {
      const chapter = state.chapters.find(item => String(item.key) === String(PRINT_CHAPTER_KEY));
      const sectionKeySet = new Set(sectionKeys);
      const sections = state.sections.filter(item => sectionKeySet.has(String(item.key)));
      const firstGroup = el.wordList.querySelector(".section-group");
      const color = firstGroup ? getComputedStyle(firstGroup).getPropertyValue("--chapter-color-deep").trim() : "";
      installCrossoverChapterMarginRule(document, normalizedPrintPageSize(el.printPageSize.value), PRINT_PAGE_DIMENSIONS, chapter, sections, color);
    }
    setPrintProgress(45, "印刷レイアウトを準備中");
    if (document.fonts?.ready) await document.fonts.ready;
    if (three) alignCrossoverHeadwordNumbers(el.wordList, normalizedPrintPageSize(el.printPageSize.value), boundedPrintSetting(el.printFontSize.value, 10, 8, 14));
    await prepareIllustrationsForPrint(document);
    await waitForPrintLayout();
    if (three) distributeCrossoverPrintPhrases(el.wordList, normalizedPrintPageSize(el.printPageSize.value));
    if (!native) {
      await loadPagedJs();
      registerPagedProgressHandler(sectionKeys);
      setPrintProgress(48, `ページを組版中（${PRINT_PAGE_SIZE_LABELS[normalizedPrintPageSize(el.printPageSize.value)]}）`);
      await window.PagedPolyfill.preview();
      await waitForPrintLayout();
      setPrintProgress(98, "印刷画面を準備中");
    } else {
      setPrintProgress(95, "印刷画面を準備中");
    }

    const currentList = state.lists.find((list) => list.id === state.currentListId);
    const originalTitle = document.title;
    document.title = `${currentList?.name || "Crossover"} - ${printPartLabel()}`;
    try {
      setPrintProgress(100, "印刷準備完了");
      await waitForPrintLayout();
      window.print();
    } finally {
      document.title = originalTitle;
    }
  } catch (err) {
    printFailed = true;
    setPrintProgress(0, `印刷準備に失敗しました：${err.message}`);
    showToast(`全体印刷を開始できませんでした: ${err.message}`);
  } finally {
    document.body.classList.remove("is-printing-book");
    if (printPrepared) {
      state.search = savedSearch.query;
      state.searchMatches = savedSearch.matches;
      el.searchInput.value = savedSearch.input;
      applyFilters();
    }
    el.printBookBtn.disabled = false;
    el.printBookBtn.removeAttribute("aria-busy");
    bookPrintInProgress = false;
    if (generation === listLoadGeneration && listId === state.currentListId) setupLazySectionObserver();
    if (el.printStatus?.isConnected && !el.printStatus.textContent.includes("読み込めませんでした")) {
      el.printStatus.hidden = true;
    }
    if (printFailed) {
      printProgressHideTimer = setTimeout(() => {
        printProgressHideTimer = undefined;
        hidePrintProgress();
      }, 8000);
    }
    else hidePrintProgress();
  }
}

el.printBookBtn.addEventListener("click", printWholeBook);

// ---- テーマ切り替え ----

function currentEffectiveTheme() {
  const explicit = document.documentElement.dataset.theme;
  if (explicit) return explicit;
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

function applyTheme(theme) {
  if (theme === "dark" || theme === "light") document.documentElement.dataset.theme = theme;
  else delete document.documentElement.dataset.theme;
  // ボタンのラベルはクリック後の切り替え先を示す
  el.themeToggleBtn.textContent = currentEffectiveTheme() === "dark" ? "ライト" : "ダーク";
}

el.themeToggleBtn.addEventListener("click", () => {
  const next = currentEffectiveTheme() === "dark" ? "light" : "dark";
  localStorage.setItem(THEME_KEY, next);
  applyTheme(next);
});

applyTheme(localStorage.getItem(THEME_KEY));

// ---- 文字サイズ（5段階） ----

function applyFontSize(level) {
  const lvl = FONT_SCALES[level] ? Number(level) : 3;
  document.documentElement.style.setProperty("--font-scale", String(FONT_SCALES[lvl]));
  if (el.fontSizeSteps) {
    el.fontSizeSteps.querySelectorAll(".fontsize-btn").forEach((b) => {
      b.setAttribute("aria-pressed", String(Number(b.dataset.fontLevel) === lvl));
    });
  }
}

if (el.fontSizeSteps) {
  el.fontSizeSteps.addEventListener("click", (e) => {
    const btn = e.target.closest(".fontsize-btn");
    if (!btn) return;
    const level = Number(btn.dataset.fontLevel);
    localStorage.setItem(FONT_SIZE_KEY, String(level));
    applyFontSize(level);
  });
}

applyFontSize(Number(localStorage.getItem(FONT_SIZE_KEY)) || 3);

// Cache controls also work when persistent storage is unavailable.
const cacheToggle = document.getElementById("cacheEnabled");
if (cacheToggle) {
  cacheToggle.checked = cacheEnabled;
  cacheToggle.addEventListener("change", async () => {
    cacheEnabled = cacheToggle.checked;
    try { localStorage.setItem(CACHE_ENABLED_KEY, cacheEnabled ? "1" : "0"); } catch {}
    if (!cacheEnabled) {await chapterCache.clear();await clearStaticChapterCache();}
    showToast(cacheEnabled ? "次回の読み込みからキャッシュを保存します" : "キャッシュ保存をオフにしました");
  });
}
document.getElementById("clearViewerCache")?.addEventListener("click", async () => {
  await chapterCache.clear();
  await clearStaticChapterCache();
  viewerIndexCache.clear();
  sectionResponseCache.clear();
  showToast("保存したキャッシュを削除しました");
});
document.getElementById("refreshViewerCache")?.addEventListener("click", async (event) => {
  const button = event.currentTarget;
  button.disabled = true;
  try { await refreshCurrentList(); }
  finally { button.disabled = false; }
});

// ---- プルリフレッシュ ----

let freshnessInFlight = null;
let freshnessTimer = null;
let pendingAttempts = 0;
const PENDING_DELAYS = [2000,4000,8000,15000,30000,60000];
function freshnessNotice(message) {
  const notice=document.getElementById("cacheUpdateNotice");
  if (notice) { notice.textContent=message||""; notice.hidden=!message; }
}
function scheduleFreshness(delay) {
  clearTimeout(freshnessTimer);
  if (!PRINT_UI_MODE) freshnessTimer=setTimeout(()=>{ if(!document.hidden) void refreshCurrentList({manual:false}); else scheduleFreshness(60000); },delay);
}
function captureRefreshAnchor() {
  const header=Math.max(document.querySelector(".topbar")?.getBoundingClientRect().bottom||0,document.querySelector(".subbar")?.getBoundingClientRect().bottom||0);
  const panel=state.activeView==="idioms"?el.idiomList:state.activeView==="list"?el.wordList:null;
  if(!panel)return null;
  const entry=[...panel.querySelectorAll("article.entry[id]")].find(node=>{const rect=node.getBoundingClientRect();return rect.height>0&&rect.bottom>header&&rect.top<innerHeight;});
  if(!entry)return null;
  return {id:entry.id,wordId:entry.dataset.wordId,section:entry.closest("[data-section-entries]")?.dataset.sectionEntries,idiomSection:entry.closest("[data-idiom-section-entries]")?.dataset.idiomSectionEntries,top:entry.getBoundingClientRect().top};
}
async function restoreRefreshAnchor(anchor) {
  if(!anchor)return;
  if(anchor.wordId) {
    const meta=state.wordMetaById.get(anchor.wordId);
    if(meta) {
      const generation=++navigationGeneration;
      if(!(await prepareNavigationSection(meta.sectionKey,generation)))return;
    }
  } else if(anchor.idiomSection) {
    await ensureIdioms();
    await loadIdiomSection(anchor.idiomSection);
  }
  const node=document.getElementById(anchor.id);
  if(node) {
    await afterBodyPaint();
    window.scrollBy({top:node.getBoundingClientRect().top-anchor.top,behavior:"instant"});
  }
  clearNavigationAnchors();
  setupLazySectionObserver();
}
function captureVisibleSnapshot() {
  const roots=[el.wordList,el.idiomList,el.indexList,el.contentsNav,el.bookTocNav,el.sectionNav,el.printPartSelect].filter(Boolean);
  return {boot:activeStaticBootstrap(),revision:snapshotRevision,index:viewerIndexCache.get(state.currentListId),state:{...state},idioms:new Map(staticIdiomSections),nodes:roots.map(root=>({root,children:[...root.childNodes],hidden:root.hidden,ariaBusy:root.getAttribute("aria-busy"),ariaLabel:root.getAttribute("aria-label")})),scroll:window.scrollY,emptyHidden:el.emptyMsg.hidden,sectionNavClass:document.body.classList.contains("has-section-nav"),part:el.printPartSelect.value};
}
function restoreVisibleSnapshot(saved) {
  listLoadGeneration++; searchGeneration++; navigationGeneration++; lazyLoadGeneration++;
  sectionObserver?.disconnect();indexObserver?.disconnect();lazySectionObserver?.disconnect();idiomLazyObserver?.disconnect();
  restoreStaticBootstrap(saved.boot);snapshotRevision=saved.revision;
  viewerIndexCache.set(saved.state.currentListId,saved.index);
  Object.assign(state,saved.state,{sectionPromises:new Map(),idiomSectionPromises:new Map(),idiomPromise:null});
  staticIdiomSections.clear();for(const [key,value] of saved.idioms)staticIdiomSections.set(key,value);
  for(const {root,children,hidden,ariaBusy,ariaLabel} of saved.nodes){root.replaceChildren(...children);root.hidden=hidden;for(const [key,value] of [["aria-busy",ariaBusy],["aria-label",ariaLabel]]){if(value==null)root.removeAttribute(key);else root.setAttribute(key,value);}}
  el.emptyMsg.hidden=saved.emptyHidden;document.body.classList.toggle("has-section-nav",saved.sectionNavClass);el.printPartSelect.value=saved.part;
  clearNavigationAnchors();setupSectionObserver();setupIndexObserver();setupLazySectionObserver();if(state.activeView==="idioms")setupIdiomLazyObserver();
  window.scrollTo({top:saved.scroll,behavior:"instant"});
}
async function refreshCurrentList({manual=true}={}) {
  if (!state.currentListId||PRINT_UI_MODE||bookPrintInProgress)return;
  if(freshnessInFlight)return freshnessInFlight;
  const list=state.currentListId;
  const listGeneration=listLoadGeneration;
  const job=(async()=>{
    try {
      const status=await staticVersion(list);
      if(listGeneration!==listLoadGeneration||list!==state.currentListId)return;
      const changed=!sameListVersion(activeStaticBootstrap(),status);
      let deferred=false;
      if(changed) {
        // Do not displace a user typing/searching or navigating when a silent check runs.
        if(!manual&&(state.search||el.searchInput.value.trim()||document.hidden||idiomNavigationPending)) {
          deferred=true;
          freshnessNotice(status.pending?"更新処理中です。公開済みの新しい版もあります。":"更新があります。最新版を読み込むと反映できます。");
        } else {
          const previousBoot=activeStaticBootstrap();
          const bootstrap=await staticBootstrap(list,{force:true,revision:status.revision});
          if(!bootstrap||listGeneration!==listLoadGeneration||list!==state.currentListId)return;
          const anchor=captureRefreshAnchor();
          const previous=captureVisibleSnapshot();
          previous.boot=previousBoot;
          snapshotRevision=bootstrap.revision;
          viewerIndexCache.set(list,bootstrap.index);
          try {
            if((await selectList(list,{skipHash:true,preserveOnFailure:true}))===false)throw new Error("最新版の表示を完了できませんでした");
            await restoreRefreshAnchor(anchor);
          }catch(error){if(listGeneration+1===listLoadGeneration&&list===state.currentListId)restoreVisibleSnapshot(previous);throw error;}
          if(manual&&!status.pending)showToast("最新版を反映しました");
        }
      } else {
        adoptStaticVersion(list,status);
        snapshotRevision=status.revision;
        if(manual&&!status.pending)showToast("すでに最新版です");
      }
      if(status.pending) {
        freshnessNotice("更新処理中です。公開され次第、自動で再確認します。");
        if(manual)showToast("更新処理中です。現在は公開済み版を表示しています");
        const delay=PENDING_DELAYS[Math.min(pendingAttempts,PENDING_DELAYS.length-1)];
        pendingAttempts=Math.min(pendingAttempts+1,PENDING_DELAYS.length);
        scheduleFreshness(delay);
      } else {
        pendingAttempts=0;
        freshnessNotice(deferred?"更新があります。最新版を読み込むと反映できます。":null);
        scheduleFreshness(60000);
      }
    }catch(error) {
      if(list===state.currentListId){freshnessNotice("更新状況を確認できません。表示中の内容は保持しています。再確認します。");if(manual)showToast("更新状況を確認できませんでした。現在の表示は保持しています");scheduleFreshness(60000);}
    }
  })();
  freshnessInFlight=job;
  try {await job;} finally {if(freshnessInFlight===job)freshnessInFlight=null;}
}
if(!PRINT_UI_MODE)document.addEventListener("visibilitychange",()=>{if(!document.hidden&&state.currentListId)void refreshCurrentList({manual:false});});

if (el.ptrIndicator) {
  attachPullToRefresh({
    hitArea: document.body,
    indicatorEl: el.ptrIndicator,
    getScrollTop: () => window.scrollY || document.documentElement.scrollTop || 0,
    onRefresh: refreshCurrentList,
    isBlocked: (target) => !!target.closest("#settingsMenu, #contentsMenu, #sectionNav"),
  });
}

// ---- 起動 ----

window.VocabWebMCP = {
  supported: webMCPSupported,
  register: () => registerVocabWebMCP({ api, openWord: openWordFromWebMCP }),
  unregister: unregisterVocabWebMCP,
  registeredTools: registeredWebMCPTools,
};

beginPageLoading();
loadLists()
  .then(async () => {
    registerVocabWebMCP({ api, openWord: openWordFromWebMCP });
    if (PRINT_BOOK_MODE) await printWholeBook();
    else if(!PRINT_UI_MODE)void refreshCurrentList({manual:false});
  })
  .catch((err) => {
    console.error(err);
    el.loadingMsg.hidden = true;
    el.emptyMsg.hidden = false;
    el.emptyMsg.textContent = `読み込みエラー: ${err.message}`;
  })
  .finally(endPageLoading);
