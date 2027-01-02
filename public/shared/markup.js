import { formatPronunciationWithAccents } from "./pronunciation.js";
import { parseBracketMarkup, bracketRef, bracketText } from "./bracket-markup.js";

// 単語帳編集用の独自記法パーサー。
// 設定ページ（プレビュー）とWorker（保存前検証・印刷/閲覧時のレンダリング）の両方から
// 同じ実装を読み込んで使う。
//
// 新規入力は角括弧タグ（MARKUP.md）。既存の下記記法も互換入力として維持する。
// 旧記法:
//   ##headword##            他の見出し語への相互参照。今のリストでの no. を自動解決する。
//   ##headword|表示文言##   参照先は headword だが、表示する文言を変えたい場合。
//   ==text==                非リンク表示。囲んだ内容の参照・自動リンクを無効にする。
//   ::text::                キーワード強調（ハイライト）。
//   **text**                任意の太字。
//   *text*                  語根・接辞などの強調（イタリック）。
//   //text//                /text/ としてIPA発音記号用フォントで表示（メモ欄）。

const CROSSREF_RE = /##([^#|]+?)(?:\|([^#]+?))?##/g;
const HIGHLIGHT_RE = /::(.+?)::/g;
const NOLINK_RE = /==(.+?)==/g;
const BOLD_RE = /\*\*(.+?)\*\*/g;
const ITALIC_RE = /\*(.+?)\*/g;
const PRONUNCIATION_RE = /(^|[^:])\/\/([^/\n]+?)\/\//g;
const URL_RE = /https?:\/\/[^\s<>"'、。））」』】]+/gi;
const REFERENCE_NUMBER_RE = /[（(]\s*no[.．]\s*\d+(?:-\d+)*\s*[)）]/gi;
const PROTECTED_TOKEN_RE = /(?:\uE000\d+\uE001|\uE200\d+\uE201|\uE300\d+\uE301|\uE400\d+\uE401|\uE500\d+\uE501|\uE600\d+\uE601|\uE700\d+\uE701|\uE800\d+\uE801|\uE900\d+\uE901|\uEA00\d+\uEA01|\uEB00\d+\uEB01)/g;
const JAPANESE_TEXT_RE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u;

const ENGLISH_WORD_RE =
  /(^|[^\p{Script=Latin}\p{N}_])(\p{Script=Latin}+(?:[-'’]\p{Script=Latin}+)*)(?=$|[^\p{Script=Latin}\p{N}_])/gu;
const GRAMMAR_PLACEHOLDER_RE = /^[ABCOSV]$/;
const JAPANESE_CONTEXT_LEFT_RE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}][\s、。，．・：:；;!?！？（）「」『』【】［］〈〉《》]*$/u;
const JAPANESE_CONTEXT_RIGHT_RE = /^[\s、。，．・：:；;!?！？（）「」『』【】［］〈〉《》]*[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u;
const FORMULA_LEFT_RE = /(?:\p{Script=Latin}+(?:[-'’]\p{Script=Latin}+)*)(?:\s+|[\/=＝])(?:\([^)]*\)\s*)?$/u;
const FORMULA_RIGHT_RE = /^(?:\s+|[\/=＝])(?:\([^)]*\)\s*)?(?:\p{Script=Latin}+(?:[-'’]\p{Script=Latin}+)*)(?=$|[^\p{Script=Latin}\p{N}_])/u;
export function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

const CANONICAL_TOKEN_RE = /\uEB00(\d+)\uEB01/g;
const WRAPPERS = { bold: ["<strong>", "</strong>"], italic: ["<em>", "</em>"], highlight: ["<mark>", "</mark>"] };

function canonicalNodesToText(nodes, purpose) {
  return nodes.map(node => {
    if (node.kind === "text") return purpose === "refs" && node.literal ? "" : node.value;
    if (node.tag === "ref") {
      const { target, label } = bracketRef(node);
      return purpose === "refs" ? `##${target}${label === null ? "" : `|${label}`}##` : label ?? target;
    }
    if (node.tag === "ipa") {
      if (purpose === "refs") return "";
      const delimiters = node.attrs.delimiter === "bracket" ? ["[", "]"] : ["/", "/"];
      return `${delimiters[0]}${bracketText(node)}${delimiters[1]}`;
    }
    if (node.tag === "nolink" && purpose === "refs") return "";
    return canonicalNodesToText(node.children, purpose);
  }).join("");
}

function legacyReferences(source) {
  return [...String(source).replace(NOLINK_RE, "").matchAll(CROSSREF_RE)].map(match => match[1].trim());
}

/** Shared, read-only diagnostic contract for both editor and MCP audit. */
export function validateMarkup(raw) {
  const source = String(raw ?? "");
  const { nodes, issues } = parseBracketMarkup(source);
  const valid = issues.length === 0;
  return {
    valid,
    issues,
    refs: valid ? legacyReferences(canonicalNodesToText(nodes, "refs")) : [],
    hasLegacy: /##[^#]+##|==.+?==|::.+?::|\*\*.+?\*\*|\*.+?\*/.test(source) ||
      /(^|[^:])\/\/[^/\n]+?\/\//.test(source),
  };
}

function containsCanonicalTag(raw, tags = null) {
  const { nodes, issues } = parseBracketMarkup(raw);
  const contains = children => children.some(node => node.kind === "tag" &&
    (tags === null || tags.has(node.tag) || contains(node.children)));
  return issues.length === 0 && contains(nodes);
}

/**
 * Convert canonical tags to the existing reference pipeline and protected display tokens.
 * Explicit references still pass the same resolver/deduplication/self-reference checks.
 * Style and IPA tokens never become candidate words or HTML attributes.
 */
function prepareCanonical(raw) {
  const { nodes, issues } = parseBracketMarkup(raw);
  if (issues.length) return { valid: false, text: String(raw), restore: value => value };
  const slots = [];
  const slot = html => `\uEB00${slots.push(html) - 1}\uEB01`;
  const restore = (html, limit = slots.length) => slots.length ? html.replace(CANONICAL_TOKEN_RE, (match, index) => {
    // Nested non-link markup can contain previously allocated style/IPA slots.
    const i = Number(index);
    return i >= limit || slots[i] === undefined ? match : restore(slots[i], i);
  }) : html;
  const compile = (children, suppressLinks = false) => children.map(node => {
    if (node.kind === "text") {
      if (node.literal) return slot(escapeHtml(node.value));
      return suppressLinks ? node.value.replace(CROSSREF_RE, (_m, target, label) =>
        label?.trim() || target.trim().replace(/^(?:word|idiom):/i, "")) : node.value;
    }
    if (node.tag === "ref") {
      const { target, label } = bracketRef(node);
      if (suppressLinks) return label ?? target.replace(/^(?:word|idiom):/i, "");
      return `##${target}${label === null ? "" : `|${label}`}##`;
    }
    if (node.tag === "ipa") {
      const delimiters = node.attrs.delimiter === "bracket" ? ["[", "]"] : ["/", "/"];
      return slot(`<span class="pronunciation-inline">${delimiters[0]}${escapeHtml(formatPronunciationWithAccents(bracketText(node)))}${delimiters[1]}</span>`);
    }
    if (node.tag === "nolink") {
      // Do not pass through the memo auto-link / automatic English emphasis pipeline.
      // Explicit styles inside still render, matching the previous ==non-link== behaviour.
      return slot(renderLegacyMarkup(compile(node.children, true)));
    }
    const [open, close] = WRAPPERS[node.tag];
    return slot(open) + compile(node.children, suppressLinks) + slot(close);
  }).join("");
  const text = compile(nodes);
  const outsideBold = (value, replace) => {
    if (!slots.length) return replace(value);
    let out = "", start = 0, depth = 0;
    for (const match of value.matchAll(CANONICAL_TOKEN_RE)) {
      const part = value.slice(start, match.index);
      out += (depth ? part : replace(part)) + match[0];
      const html = slots[Number(match[1])];
      if (html === "<strong>") depth++;
      if (html === "</strong>" && depth > 0) depth--;
      start = match.index + match[0].length;
    }
    const rest = value.slice(start);
    return out + (depth ? rest : replace(rest));
  };
  return { valid: true, text, restore, outsideBold };
}

/**
 * @param {string} raw 元のテキスト（記法込み）
 * @param {object} [opts]
 * @param {(headword: string) => ({found: boolean, id?: string, no?: number|null})} [opts.resolve]
 *   見出し語を解決するコールバック。見つかれば found:true と id・no（今のリスト文脈での番号。
 *   所属していなければ null）を返す。省略時は常に未解決として扱う。
 * @returns {string} 安全なHTML文字列
 */
export function renderMarkup(raw, opts = {}) {
  if (!raw) return "";
  const prepared = prepareCanonical(raw);
  if (!prepared.valid) return escapeHtml(raw);
  return prepared.restore(renderLegacyMarkup(prepared.text, opts));
}

// Display-only typography: the HTML is produced by the safe shared renderer.
// Only visible text is transformed; explicit reference IDs, URLs in attributes,
// markup, escaped characters and the original stored source are untouched.
function normalizeRenderedParentheses(html) {
  return html.replace(/<[^>]*>|https?:\/\/[^\s<>（）]+|[（）]/g, token =>
    token === "（" ? "(" : token === "）" ? ")" : token);
}

// A formula can span style tags, e.g. [italic]sess[/italic] （座る） + ion（こと）.
// Build a visible-text coordinate map, remove only ASCII horizontal spacing
// attached to the formula delimiters, then put the unchanged tags back.
// Preserve meaningful multi-word glosses, line breaks and reference no. gaps.
function compactEtymologySpacing(html) {
  const chunks = html.split(/(<[^>]*>)/g);
  const visible = chunks.filter((_, i) => i % 2 === 0).join("");
  const remove = new Set();
  for (const m of visible.matchAll(/[ \t]+/g)) {
    const start = m.index, end = start + m[0].length;
    const before = visible[start - 1] || "", after = visible[end] || "";
    const refNumber = after === "(" && /^\([ \t]*(?:no[.．]|熟[ \t])/i.test(visible.slice(end));
    const formulaSeparator = /[+＋→←＝=]/.test(before) || /[+＋→←＝=]/.test(after);
    if (formulaSeparator || before === "(" || after === ")" || (before && after === "(" && !refNumber && !/[\r\n]/.test(before))) {
      for (let i = start; i < end; i++) remove.add(i);
    }
  }
  let offset = 0;
  return chunks.map((chunk, i) => {
    if (i % 2) return chunk;
    let text = "";
    for (let j = 0; j < chunk.length; j++) if (!remove.has(offset + j)) text += chunk[j];
    offset += chunk.length;
    return text;
  }).join("");
}

// Match only balanced visible round parentheses. A source pair may cross
// formatting/ref nodes; never wrap across HTML element boundaries or alter
// an attribute, a URL, or an unmatched delimiter. Merge nested intervals.
function meaningParentheticalRanges(text) {
  const ranges = [], stack = [];
  const urls = [...text.matchAll(URL_RE)].map(m => [m.index, m.index + m[0].length]);
  let url = 0;
  for (let i = 0; i < text.length; i++) {
    while (url < urls.length && i >= urls[url][1]) url++;
    if (url < urls.length && i >= urls[url][0]) { i = urls[url][1] - 1; continue; }
    if (text[i] === "(") stack.push(i);
    else if (text[i] === ")" && stack.length) ranges.push([stack.pop(), i + 1]);
  }
  const merged = [];
  for (const [start, end] of ranges.sort((a,b) => a[0]-b[0])) {
    const last = merged.at(-1);
    if (last && start < last[1]) last[1] = Math.max(last[1], end);
    else merged.push([start,end]);
  }
  return merged;
}

// Intersect whole-field ranges with one visible-text chunk. Keep the
// original markup tree: only insert inline span wrappers around text.
function meaningTextSegments(chunk, offset, ranges) {
  const segments = [];
  let cursor = 0;
  for (const [start,end] of ranges) {
    const a = Math.max(0,start-offset), b = Math.min(chunk.length,end-offset);
    if (b <= a) continue;
    if (a > cursor) segments.push([chunk.slice(cursor,a),false]);
    segments.push([chunk.slice(a,b),true]);
    cursor = b;
  }
  if (cursor < chunk.length) segments.push([chunk.slice(cursor),false]);
  return segments;
}

function markMeaningParentheticals(html) {
  const chunks = html.split(/(<[^>]*>)/g);
  const ranges = meaningParentheticalRanges(chunks.filter((_,i) => i % 2 === 0).join(""));
  if (!ranges.length) return html;
  let offset = 0;
  return chunks.map((chunk,i) => {
    if (i % 2) return chunk;
    const marked = meaningTextSegments(chunk,offset,ranges).map(([text,inside]) =>
      inside ? `<span class="meaning-parenthetical">${text}</span>` : text).join("");
    offset += chunk.length;
    return marked;
  }).join("");
}

// Meaning display preserves the original stored gloss, safe HTML, references
// and the primary meaning color outside balanced parentheses.
export function renderMeaningMarkup(raw, opts = {}) {
  return markMeaningParentheticals(normalizeRenderedParentheses(renderMarkup(raw, opts)));
}

// Older immutable chapters can still be open during a renderer update.
// Normalize and color only visible meaning text, keeping all existing
// elements, attributes and reference listeners. Idempotent for new HTML.
export function normalizeMeaningTypography(root) {
  if (!root?.querySelectorAll) return;
  for (const field of root.querySelectorAll('.sense-meaning, .derivative-meaning')) {
    if (!/[()（）]/u.test(field.textContent)) continue;
    const doc = field.ownerDocument, walk = doc.createTreeWalker(field, 4);
    const nodes = [];
    for (let node = walk.nextNode(); node; node = walk.nextNode()) {
      const text = node.nodeValue.replace(/https?:\/\/[^\s<>（）]+|[（）]/g, token =>
        token === "（" ? "(" : token === "）" ? ")" : token);
      if (text !== node.nodeValue) node.nodeValue = text;
      nodes.push(node);
    }
    const ranges = meaningParentheticalRanges(nodes.map(n=>n.nodeValue).join(""));
    if (!ranges.length) continue;
    let offset = 0;
    for (const node of nodes) {
      const text = node.nodeValue, segments = meaningTextSegments(text,offset,ranges);
      offset += text.length;
      if (node.parentElement?.closest('.meaning-parenthetical') || !segments.some(([,inside])=>inside)) continue;
      const fragment = doc.createDocumentFragment();
      for (const [value,inside] of segments) {
        if (!inside) fragment.append(doc.createTextNode(value));
        else {
          const span = doc.createElement("span");
          span.className = "meaning-parenthetical";
          span.textContent = value;
          fragment.append(span);
        }
      }
      node.replaceWith(fragment);
    }
  }
}

export function renderEtymologyMarkup(raw, opts = {}) {
  return compactEtymologySpacing(normalizeRenderedParentheses(renderMarkup(raw, opts)));
}

function renderLegacyMarkup(raw, opts = {}) {
  if (!raw) return "";
  const { resolve, boldRefs = false, uniqueRefs = false } = opts;
  const seenRefs = new Set();
  const renderedRefs = [];
  const highlights = [];
  const source = String(raw).replace(NOLINK_RE, (_match, inner) => {
    const token = `\uE900${highlights.length}\uE901`;
    // Keep visible labels, but suppress explicit references inside highlights.
    const plain = inner.replace(CROSSREF_RE, (_m, target, label) => label?.trim() || target.trim().replace(/^(?:word|idiom):/i, ""));
    highlights.push(renderLegacyMarkup(plain));
    return token;
  });
  const protectedText = source.replace(CROSSREF_RE, (_match, headwordRaw, displayRaw) => {
    const headword = headwordRaw.trim();
    const result = resolve ? resolve(headword) : null;
    const label = displayRaw ? displayRaw.trim() : result?.canonicalLabel || headword.replace(/^(?:word|idiom):/i, "");

    const labelHtml = escapeHtml(label);
    const emphasizedLabel = boldRefs && /\p{Script=Latin}/u.test(label)
      ? `<strong>${labelHtml}</strong>`
      : labelHtml;
    let refHtml;
    if (!result || !result.found) {
      refHtml = `<span class="ref ref-missing" data-headword="${escapeHtml(headword)}" title="未登録の見出し語です">${emphasizedLabel}</span>`;
    } else {
      const key = `${result.type === "idiom" ? "idiom" : "word"}:${result.id}`;
      if (uniqueRefs && seenRefs.has(key)) {
        const token = `\uE100${renderedRefs.length}\uE101`;
        renderedRefs.push(emphasizedLabel);
        return token;
      }
      seenRefs.add(key);
      const noSuffix = result.no != null
        ? `<span class="ref-no"> (${result.type === "idiom" ? "熟 " : "no."}${escapeHtml(result.no)})</span>`
        : "";
      const type = result.type === "idiom" ? "idiom" : "word";
      refHtml = `<a href="#${type}-${escapeHtml(encodeURIComponent(result.id))}" class="ref${result.archived ? " ref-archived" : ""}"${result.archived ? ' title="収録外の保存熟語"' : ""} data-headword="${escapeHtml(headword)}" data-${type}-id="${escapeHtml(result.id)}">${emphasizedLabel}${noSuffix}</a>`;
    }
    const token = `\uE100${renderedRefs.length}\uE101`;
    renderedRefs.push(refHtml);
    return token;
  });

  let html = escapeHtml(protectedText);
  html = html.replace(BOLD_RE, (_m, inner) => `<strong>${inner}</strong>`);
  html = html.replace(HIGHLIGHT_RE, (_m, inner) => `<mark>${inner}</mark>`);
  html = html.replace(ITALIC_RE, (_m, inner) => `<em>${inner}</em>`);
  html = html.replace(/\uE100(\d+)\uE101/g, (_match, index) => renderedRefs[Number(index)] || "");

  return html.replace(/\uE900(\d+)\uE901/g, (_match, index) => highlights[Number(index)] || "");
}

function splitTrailingWordListGloss(source) {
  const halfWidth = source.match(/^(.*?)\s*\(([^()]*)\)\s*$/u);
  const fullWidth = source.match(/^(.*?)\s*（([^（）]*)）\s*$/u);
  const match = halfWidth || fullWidth;
  if (!match || !JAPANESE_TEXT_RE.test(match[2])) {
    return { markup: source, gloss: "" };
  }
  return { markup: match[1].trim(), gloss: match[2].trim() };
}

function splitWordListSource(raw) {
  const items = [];
  let buffer = "";
  let halfWidthParenDepth = 0;
  let fullWidthParenDepth = 0;
  let insideCrossRef = false;

  const pushBuffer = () => {
    const item = buffer.trim();
    if (item) items.push(item);
    buffer = "";
  };

  const source = String(raw);
  const parsed = parseBracketMarkup(source);
  const spans = new Map(parsed.issues.length ? [] : parsed.nodes.filter(node => node.kind === "tag" || node.literal).map(node => [node.start, node.end]));
  for (let index = 0; index < source.length; index += 1) {
    if (!insideCrossRef && spans.has(index)) {
      const end = spans.get(index);
      buffer += source.slice(index, end);
      index = end - 1;
      continue;
    }
    if (source.startsWith("##", index)) {
      insideCrossRef = !insideCrossRef;
      buffer += "##";
      index += 1;
      continue;
    }

    const char = source[index];
    if (!insideCrossRef) {
      if (char === "(") halfWidthParenDepth += 1;
      if (char === ")" && halfWidthParenDepth > 0) halfWidthParenDepth -= 1;
      if (char === "（") fullWidthParenDepth += 1;
      if (char === "）" && fullWidthParenDepth > 0) fullWidthParenDepth -= 1;
      const isSeparator = /[,;；、\n\r]/.test(char);
      if (isSeparator && halfWidthParenDepth === 0 && fullWidthParenDepth === 0) {
        pushBuffer();
        continue;
      }
    }
    buffer += char;
  }
  pushBuffer();
  return items;
}

/**
 * 類義語・対義語・関連語欄を、リンク判定用の語と補助語義に分ける。
 * 末尾の日本語括弧は補助語義として扱い、##headword|表示## の場合は
 * 表示文言ではなく headword を参照・索引用の語として返す。
 * @param {string} raw
 * @returns {Array<{markup: string, target: string, gloss: string, index: number}>}
 */
export function parseWordListItems(raw) {
  if (!raw) return [];
  return splitWordListSource(raw)
    .map((part) => part.trim())
    .filter(Boolean)
    .map((source, index) => {
      const { markup, gloss } = splitTrailingWordListGloss(source);
      const explicitRef = extractCrossRefs(markup)[0];
      const target = explicitRef || stripMarkup(markup).trim();
      return { markup, target, gloss, index };
    })
    .filter((item) => item.markup && item.target);
}

/**
 * 類義語・対義語・関連語欄のカンマ/セミコロン区切り項目を表示する。
 * 明示的な ##参照## はそのまま扱い、素の項目が見出し語と完全一致する場合も
 * ##で囲んだ場合と同じリンク・番号表示にする。登録済みの語は単語部分だけを
 * 太字にし、入力された補助語義は省略する。未登録語は補助語義を括弧内に表示する。
 * @param {string} raw
 * @param {object} [opts] renderMarkup と同じオプション
 * @returns {string}
 */
export function renderWordListMarkup(raw, opts = {}) {
  if (!raw) return "";
  if (!validateMarkup(raw).valid) return escapeHtml(raw);
  const { resolve } = opts;
  return parseWordListItems(raw)
    .map(({ markup, target, gloss, index }) => {
      // Protected regions retain their formatting and never become automatic links.
      const protectedMarkup = (/==.+?==|::.+?::/.test(markup) || containsCanonicalTag(markup, new Set(["nolink", "highlight", "ipa"]))) &&
        extractCrossRefs(markup).length === 0;
      const result = !protectedMarkup && resolve ? resolve(target) : null;
      const displayNo = result?.found && result.no != null ? String(result.no) : "";
      const sortKey = /^\d+(?:-\d+)*$/.test(displayNo) ? displayNo.split("-").map(Number) : null;
      let html;
      if (result?.found) {
        const linkedMarkup = extractCrossRefs(markup).length ? markup : `##${target}##`;
        html = renderMarkup(linkedMarkup, { ...opts, boldRefs: true });
      } else {
        const glossHtml = gloss
          ? ` <span class="word-list-gloss">(${escapeHtml(gloss)})</span>`
          : "";
        html = `${renderMarkup(markup, opts)}${glossHtml}`;
      }
      return { html, index, sortKey };
    })
    .sort((a, b) => {
      if (!a.sortKey && !b.sortKey) return a.index - b.index;
      if (!a.sortKey) return 1;
      if (!b.sortKey) return -1;
      const length = Math.max(a.sortKey.length, b.sortKey.length);
      for (let i = 0; i < length; i += 1) {
        if (a.sortKey[i] == null) return -1;
        if (b.sortKey[i] == null) return 1;
        if (a.sortKey[i] !== b.sortKey[i]) return a.sortKey[i] - b.sortKey[i];
      }
      return a.index - b.index;
    })
    .map((item) => item.html)
    .join(", ");
}

/**
 * 派生語欄の語を表示する。独立した見出し語と完全一致するときだけ、
 * 太字の語と通常ウェイトの番号をまとめてリンクにする。
 * @param {string} raw
 * @param {object} [opts]
 * @param {(headword: string) => ({found: boolean, id?: string, no?: number|string|null})} [opts.resolve]
 * @returns {string}
 */
export function renderDerivativeWordMarkup(raw, opts = {}) {
  if (!raw) return "";
  const text = String(raw).trim();
  if (!text) return "";
  if (!validateMarkup(text).valid) return escapeHtml(text);

  // 明示的な相互参照記法がある場合は、従来どおりその指定を優先する。
  if (text.includes("##") || containsCanonicalTag(text)) return renderMarkup(text, { ...opts, boldRefs: true });

  const plain = stripMarkup(text).trim();
  const result = plain && opts.resolve ? opts.resolve(plain) : null;
  if (!result?.found) return renderMarkup(text, opts);

  const noSuffix = result.no != null
    ? `<span class="ref-no"> (${result.type === "idiom" ? "熟 " : "no. "}${escapeHtml(result.no)})</span>`
    : "";
  const type = result.type === "idiom" ? "idiom" : "word";
  return `<a href="#${type}-${escapeHtml(encodeURIComponent(result.id))}" class="ref derivative-ref" data-headword="${escapeHtml(plain)}" data-${type}-id="${escapeHtml(result.id)}"><strong>${escapeHtml(plain)}</strong>${noSuffix}</a>`;
}

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function replaceOutsideProtectedTokens(text, re, replacer) {
  let output = "";
  let lastIndex = 0;
  for (const match of String(text).matchAll(PROTECTED_TOKEN_RE)) {
    output += String(text).slice(lastIndex, match.index).replace(re, replacer);
    output += match[0];
    lastIndex = match.index + match[0].length;
  }
  return output + String(text).slice(lastIndex).replace(re, replacer);
}

function shouldBoldEnglishWord(source, wordStart, word) {
  if (!GRAMMAR_PLACEHOLDER_RE.test(word)) return true;
  const wordEnd = wordStart + word.length;
  const left = source.slice(0, wordStart);
  const right = source.slice(wordEnd);
  const embeddedInJapanese =
    JAPANESE_CONTEXT_LEFT_RE.test(left) || JAPANESE_CONTEXT_RIGHT_RE.test(right);
  if (!embeddedInJapanese) return true;
  return FORMULA_LEFT_RE.test(left) || FORMULA_RIGHT_RE.test(right);
}

/**
 * 単語データのフレーズ欄から、参照先が一意に決まる熟語だけを抽出する。
 * 同じ熟語が複数の見出し語に登録されている場合は、誤リンクを避けるため除外する。
 * compact API の phrases と full API の examples の両方に対応する。
 * @param {Iterable<object>} words
 * @returns {Array<{phrase: string, target: string}>}
 */
export function collectPhraseCrossReferences(words) {
  const candidateByLower = new Map();
  for (const word of words || []) {
    const target = String(word?.spelling || "").trim();
    if (!target) continue;
    const phrases = Array.isArray(word?.phrases)
      ? word.phrases
      : (word?.examples || [])
          .filter((example) => example?.type === "phrase")
          .map((example) => example?.sentence);
    for (const rawPhrase of phrases) {
      const phrase = String(rawPhrase || "").trim();
      if (!phrase || phrase.includes("#") || phrase.includes("|")) continue;
      const key = phrase.toLowerCase();
      const existing = candidateByLower.get(key);
      if (!existing) {
        candidateByLower.set(key, { phrase, target, ambiguous: false });
      } else if (existing.target.toLowerCase() !== target.toLowerCase()) {
        existing.ambiguous = true;
      }
    }
  }
  return [...candidateByLower.values()]
    .filter((candidate) => !candidate.ambiguous)
    .map(({ phrase, target }) => ({ phrase, target }));
}

/**
 * 一意なフレーズの完全一致を親見出し語へ解決する。
 * 見出し語・派生語・登録熟語の既存解決が失敗した場合だけ使用する。
 * 親が現在の索引にない場合はリンクを作らない。
 */
export function createPhraseCrossReferenceResolver(headwordIndex, phraseReferences) {
  const index = new Map();
  for (const { phrase, target } of phraseReferences || []) {
    const parent = headwordIndex.get(target.toLowerCase());
    if (parent) index.set(phrase.toLowerCase(), parent);
  }
  return raw => {
    const hit = index.get(String(raw || "").trim().toLowerCase());
    return hit ? { found: true, id: hit.id, no: hit.no } : { found: false };
  };
}

/**
 * 単語データの派生語欄から、参照先が一意に決まる派生語だけを抽出する。
 * 同じ派生語が複数の見出し語に登録されている場合は、誤リンクを避けるため除外する。
 * compact/full API のオブジェクト形式と文字列形式の両方に対応する。
 * @param {Iterable<object>} words
 * @returns {Array<{derivative: string, target: string}>}
 */
export function collectDerivativeCrossReferences(words) {
  const candidateByLower = new Map();
  for (const word of words || []) {
    const target = String(word?.spelling || "").trim();
    if (!target) continue;
    for (const rawDerivative of word?.derivatives || []) {
      const derivative = String(
        typeof rawDerivative === "string" ? rawDerivative : rawDerivative?.word || ""
      ).trim();
      if (!derivative || derivative.includes("#") || derivative.includes("|")) continue;
      const key = derivative.toLowerCase();
      const existing = candidateByLower.get(key);
      if (!existing) {
        candidateByLower.set(key, { derivative, target, ambiguous: false });
      } else if (existing.target.toLowerCase() !== target.toLowerCase()) {
        existing.ambiguous = true;
      }
    }
  }
  return [...candidateByLower.values()]
    .filter((candidate) => !candidate.ambiguous)
    .map(({ derivative, target }) => ({ derivative, target }));
}

/**
 * 見出し語の解決索引に、一意な派生語から親見出し語への別名を加える。
 * 派生語と同名の独立見出し語がある場合は、独立見出し語を優先する。
 * @param {Map<string, object>} headwordIndex
 * @param {Iterable<{derivative: string, target: string}>} derivativeReferences
 * @returns {Map<string, object>}
 */
export function addDerivativeCrossReferenceAliases(headwordIndex, derivativeReferences) {
  const result = new Map(headwordIndex || []);
  for (const reference of derivativeReferences || []) {
    const derivativeKey = String(reference?.derivative || "").trim().toLowerCase();
    const targetKey = String(reference?.target || "").trim().toLowerCase();
    if (!derivativeKey || !targetKey || result.has(derivativeKey)) continue;
    const target = result.get(targetKey);
    if (target) result.set(derivativeKey, target);
  }
  return result;
}

/**
 * 本文中に現れる登録済み熟語・見出し語を、明示的な ##参照## と同じ表示にする
 * レンダラーを作る。長い表現を優先し、英数字の途中では一致させない。
 * 見出し語一覧から正規表現を作る処理は初回だけなので、入力ごとのプレビューにも使える。
 * @param {Iterable<string>} headwords
 * @param {object} [opts] renderMarkup と同じオプション
 * @param {Iterable<{derivative: string, target: string}>} [opts.derivativeReferences]
 * @param {Iterable<{phrase: string, target: string}>} [opts.phraseReferences]
 * @returns {(raw: string, context?: {currentHeadword?: string, currentPhrases?: string[]}) => string}
 */
/**
 * createAutoCrossRefRenderer と同じ結果を返す、本文ごとに候補を絞る版。
 * 単語帳全体の語句（見出し語・派生語・フレーズ・熟語）を1つの正規表現にすると、
 * 1回の描画ごとに数千の候補を照合して重くなる。本文に含まれる語句だけで組み立てる
 * （閲覧ページの static-chapter.js が Chapter ごとに絞るのと同じ考え方）。
 * 日本語や「～」などを含む語句も同じく絞る（フレーズの多くが含むため、常に残すと絞れない）。
 * 照合は大文字小文字を区別しないので、小文字にそろえて含まれるかを調べる。
 */
export function createScopedCrossRefRenderer(headwords, opts = {}) {
  // 正規表現の i フラグでは ſ が s に一致するため、そろえておく。
  const normalize = (text) => String(text || "").toLowerCase().replace(/ſ/g, "s").replace(/\s+/g, " ").trim();
  const term = (text) => ({ text, key: normalize(text) });
  const headwordTerms = [...(headwords || [])].map(term);
  const derivativeTerms = (opts.derivativeReferences || []).map((ref) => ({ ref, ...term(ref?.derivative) }));
  const phraseTerms = (opts.phraseReferences || []).map((ref) => ({ ref, ...term(ref?.phrase) }));
  const idiomTerms = (opts.idiomReferences || []).map(term);
  const cache = new Map();
  return (raw, context = {}) => {
    if (!raw) return "";
    const haystack = normalize(raw);
    const hit = (t) => t.key && haystack.includes(t.key);
    const heads = headwordTerms.filter(hit);
    const derivatives = derivativeTerms.filter(hit);
    const phrases = phraseTerms.filter(hit);
    const idioms = idiomTerms.filter(hit);
    const key = [heads, derivatives, phrases, idioms].map((list) => list.map((t) => t.key).join("\u0001")).join("\u0002");
    let render = cache.get(key);
    if (!render) {
      render = createAutoCrossRefRenderer(heads.map((t) => t.text), {
        ...opts,
        derivativeReferences: derivatives.map((t) => t.ref),
        phraseReferences: phrases.map((t) => t.ref),
        idiomReferences: idioms.map((t) => t.text),
      });
      if (cache.size >= 500) cache.delete(cache.keys().next().value);
      cache.set(key, render);
    }
    return render(raw, context);
  };
}

/** Memo policy: only markup deliberately supplied by the editor is interpreted. */
export function createMemoRenderer({ resolve } = {}) {
  const render = createAutoCrossRefRenderer([], { resolve, explicitOnly: true });
  return (raw, context) => normalizeRenderedParentheses(render(raw, context));
}

export function createAutoCrossRefRenderer(headwords, opts = {}) {
  const canonicalByLower = new Map();
  for (const rawHeadword of headwords || []) {
    const headword = String(rawHeadword).trim();
    if (!headword || headword.includes("#") || headword.includes("|")) continue;
    const key = headword.toLowerCase();
    if (!canonicalByLower.has(key)) canonicalByLower.set(key, headword);
  }

  const referenceByLower = new Map(
    [...canonicalByLower.entries()].map(([key, headword]) => [
      key,
      { label: headword, target: headword, isHeadword: true },
    ])
  );
  for (const rawReference of opts.derivativeReferences || []) {
    const derivative = String(rawReference?.derivative || "").trim();
    const target = String(rawReference?.target || "").trim();
    const key = derivative.toLowerCase();
    if (!derivative || !target || referenceByLower.has(key)) continue;
    referenceByLower.set(key, { label: derivative, target, isHeadword: false });
  }
  for (const rawReference of opts.phraseReferences || []) {
    const phrase = String(rawReference?.phrase || "").trim();
    const target = String(rawReference?.target || "").trim();
    const key = phrase.toLowerCase();
    if (!phrase || !target || referenceByLower.has(key)) continue;
    referenceByLower.set(key, { label: phrase, target, isHeadword: false });
  }

  // Registered idioms override word aliases for the same phrase.
  for (const rawPhrase of opts.idiomReferences || []) {
    const phrase = String(rawPhrase).trim();
    if (!phrase || /[#|]/.test(phrase)) continue;
    referenceByLower.set(phrase.toLowerCase(), {
      label: phrase, target: `idiom:${phrase}`, isHeadword: true,
    });
  }

  const alternatives = [...referenceByLower.values()]
    .map((reference) => reference.label)
    .sort((a, b) => b.length - a.length)
    .map(label => escapeRegExp(label).replace(/\s+/g, "\\s+"));

  // 日本語の助詞が直後に続く「importも参照」のような文でも一致させつつ、
  // enacted 内の act のようなラテン文字列の途中には一致させない。
  const boundaryPattern = (headwordPattern) =>
    `(^|[^\\p{Script=Latin}\\p{N}_])(${headwordPattern})(?=$|[^\\p{Script=Latin}\\p{N}_])`;
  const plainHeadwordRe = alternatives.length
    ? new RegExp(boundaryPattern(alternatives.join("|")), "giu")
    : null;

  return (raw, context = {}) => {
    if (!raw) return "";
    const prepared = prepareCanonical(raw);
    if (!prepared.valid) return escapeHtml(raw);
    const explicitOnly = opts.explicitOnly === true;
    const currentHeadword = explicitOnly ? "" : String(context.currentHeadword || "").trim();
    const currentHeadwordLower = currentHeadword.toLowerCase();
    const currentPhrases = explicitOnly ? [] : context.currentPhrases || (opts.phraseReferences || [])
      .filter(ref => String(ref.target).toLowerCase() === currentHeadwordLower)
      .map(ref => ref.phrase);
    const currentLabels = [currentHeadword, ...currentPhrases]
      .map(label => String(label || "").trim()).filter(Boolean);
    const currentLabelsLower = new Set(currentLabels.map(label => label.toLowerCase()));
    const boldLabels = [];
    const boldToken = (label) => {
      const token = `\uE200${boldLabels.length}\uE201`;
      boldLabels.push(label);
      return token;
    };
    const currentHeadwordLabels = [];
    const currentHeadwordToken = (label) => {
      const token = `\uE800${currentHeadwordLabels.length}\uE801`;
      currentHeadwordLabels.push(label);
      return token;
    };
    const markCurrentHeadword = (text) => {
      if (!currentHeadword) return String(text);
      const currentHeadwordRe = new RegExp(
        boundaryPattern(currentLabels.sort((a, b) => b.length - a.length).map(escapeRegExp).join("|")),
        "giu"
      );
      return String(text).replace(
        currentHeadwordRe,
        (_match, prefix, matched) => `${prefix}${currentHeadwordToken(matched)}`
      );
    };
    const markSelfReference = (text) => replaceOutsideProtectedTokens(
      markCurrentHeadword(text),
      ENGLISH_WORD_RE,
      (_match, prefix, word) => `${prefix}${boldToken(word)}`
    );

    // URLは先に退避し、英単語や見出し語の自動処理でパス・ドメインを変更しない。
    const urls = [];
    const highlights = [];
    const highlightProtectedText = prepared.text.replace(NOLINK_RE, (match) => {
      const token = `\uEA00${highlights.length}\uEA01`;
      highlights.push(match);
      return token;
    });
    const urlProtectedText = replaceOutsideProtectedTokens(highlightProtectedText, URL_RE, (url) => {
      const token = `\uE500${urls.length}\uE501`;
      urls.push(url);
      return token;
    });

    // (no. 221) のような参照番号は、英単語の自動強調から除外する。
    const referenceNumbers = [];
    const referenceNumberProtectedText = explicitOnly ? urlProtectedText : urlProtectedText.replace(REFERENCE_NUMBER_RE, (referenceNumber) => {
      const token = `\uE700${referenceNumbers.length}\uE701`;
      referenceNumbers.push(referenceNumber);
      return token;
    });

    // 発音記号は先に退避し、見出し語の自動リンクや他の記法の対象にしない。
    const pronunciations = [];
    const pronunciationProtectedText = referenceNumberProtectedText.replace(PRONUNCIATION_RE, (_match, prefix, pronunciationRaw) => {
      const token = `\uE300${pronunciations.length}\uE301`;
      pronunciations.push(formatPronunciationWithAccents(pronunciationRaw.trim()));
      return `${prefix}${token}`;
    });

    // 明示済みの参照は一時退避する。現在の見出し語自身ならリンクにせず太字にする。
    const explicitRefs = [];
    const protectedText = pronunciationProtectedText.replace(CROSSREF_RE, (match, headwordRaw, displayRaw) => {
      const headword = headwordRaw.trim();
      if (currentHeadwordLower && headword.replace(/^word:/i, "").toLowerCase() === currentHeadwordLower) {
        return markSelfReference(displayRaw ? displayRaw.trim() : headword.replace(/^(?:word|idiom):/i, ""));
      }
      const token = `\uE000${explicitRefs.length}\uE001`;
      explicitRefs.push(match);
      return token;
    });

    // 熟語を含む最長一致の候補へ、新規作成中の見出し語も加える。
    // 先に単独で太字化すると、take off より draft の take が先に一致してしまうため。
    let autoHeadwordRe = plainHeadwordRe;
    if (currentHeadword && (currentPhrases.length || !canonicalByLower.has(currentHeadwordLower))) {
      const draftAlternatives = [
        ...[...referenceByLower.values()].map((reference) => reference.label),
        ...currentLabels,
      ]
        .sort((a, b) => b.length - a.length)
        .map(label => escapeRegExp(label).replace(/\s+/g, "\\s+"));
      autoHeadwordRe = new RegExp(boundaryPattern(draftAlternatives.join("|")), "giu");
    }

    const autoRefs = [];
    const withAutoRefs = explicitOnly ? protectedText : context.autoReferences === false
      ? markCurrentHeadword(protectedText)
      : autoHeadwordRe
      ? replaceOutsideProtectedTokens(protectedText, autoHeadwordRe, (_match, prefix, matched) => {
          const reference = referenceByLower.get(matched.toLowerCase().replace(/\s+/g, " "));
          if (currentHeadwordLower && currentLabelsLower.has(matched.toLowerCase())) {
            return `${prefix}${currentHeadwordToken(matched)}`;
          }
          if (!reference) return `${prefix}${matched}`;
          if (currentHeadwordLower && reference.target.toLowerCase() === currentHeadwordLower) {
            return `${prefix}${markSelfReference(matched)}`;
          }
          const canonicalLabel = opts.resolve?.(reference.target)?.canonicalLabel;
          const marker = canonicalLabel || reference.target === matched
            ? `##${reference.target}##`
            : `##${reference.target}|${matched}##`;
          const token = `\uE400${autoRefs.length}\uE401`;
          autoRefs.push(marker);
          return `${prefix}${token}`;
        })
      : protectedText;

    // **...** は任意太字として先に退避し、内部を英単語単位で二重に太字化しない。
    const manualBoldLabels = [];
    const withManualBoldProtected = withAutoRefs.replace(BOLD_RE, (_match, inner) => {
      const token = "\uE600" + manualBoldLabels.length + "\uE601";
      manualBoldLabels.push(inner);
      return token;
    });

    // 残った英単語を太字化する。A/B/S/V/O/Cだけは、日本語中で孤立している場合は通常表示にする。
    const withEnglishBold = explicitOnly ? withManualBoldProtected : prepared.outsideBold(withManualBoldProtected, value => replaceOutsideProtectedTokens(
      value,
      ENGLISH_WORD_RE,
      (_match, prefix, word, offset, source) => {
        const wordStart = offset + prefix.length;
        return shouldBoldEnglishWord(source, wordStart, word)
          ? prefix + boldToken(word)
          : prefix + word;
      }
    ));
    const restoredManualBold = withEnglishBold.replace(
      /\uE600(\d+)\uE601/g,
      (_match, index) => "**" + (manualBoldLabels[Number(index)] || "") + "**"
    );
    const restoredAutoRefs = restoredManualBold.replace(
      /\uE400(\d+)\uE401/g,
      (_match, index) => autoRefs[Number(index)] || ""
    );
    const restored = restoredAutoRefs.replace(
      /\uE000(\d+)\uE001/g,
      (_match, index) => explicitRefs[Number(index)] || ""
    );
    let html = renderLegacyMarkup(restored, { ...opts, boldRefs: true, uniqueRefs: true });
    html = html.replace(
      /\uE200(\d+)\uE201/g,
      (_match, index) => "<strong>" + escapeHtml(boldLabels[Number(index)] || "") + "</strong>"
    );
    html = html.replace(
      /\uE800(\d+)\uE801/g,
      (_match, index) => '<strong class="memo-current-headword">' + escapeHtml(currentHeadwordLabels[Number(index)] || "") + "</strong>"
    );
    html = html.replace(
      /\uE300(\d+)\uE301/g,
      (_match, index) => '<span class="pronunciation-inline">/' + escapeHtml(pronunciations[Number(index)] || "") + "/</span>"
    );
    html = html.replace(/\uE500(\d+)\uE501/g, (_match, index) => escapeHtml(urls[Number(index)] || ""));
    html = html.replace(/\uEA00(\d+)\uEA01/g, (_match, index) => renderLegacyMarkup(highlights[Number(index)] || ""));
    return prepared.restore(html.replace(
      /\uE700(\d+)\uE701/g,
      (_match, index) => '<span class="ref-no">' + escapeHtml(referenceNumbers[Number(index)] || "") + "</span>"
    ));
  };
}

/**
 * 記法を取り除いたプレーンテキストを返す（索引の見出し語・並び替えキーなど、
 * HTMLではなく素の文字列が必要な場面で使う）。
 * @param {string} raw
 * @returns {string}
 */
export function stripMarkup(raw) {
  if (!raw) return "";
  const { nodes, issues } = parseBracketMarkup(raw);
  if (issues.length) return String(raw).trim();
  return canonicalNodesToText(nodes, "plain")
    .replace(CROSSREF_RE, (_m, headwordRaw, displayRaw) => (displayRaw ? displayRaw.trim() : headwordRaw.trim()))
    .replace(BOLD_RE, (_m, inner) => inner)
    .replace(HIGHLIGHT_RE, (_m, inner) => inner)
    .replace(NOLINK_RE, (_m, inner) => inner)
    .replace(ITALIC_RE, (_m, inner) => inner)
    .trim();
}

/**
 * テキスト内の角括弧タグ・旧 ##headword## 参照の見出し語一覧（非リンク域を除く）。
 * @param {string} raw
 * @returns {string[]}
 */
export function extractCrossRefs(raw) {
  return validateMarkup(raw).refs;
}
