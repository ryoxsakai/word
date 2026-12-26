// Explicit square-bracket markup for vocabulary text. Ordinary brackets remain text.
// This module is shared by browser, pre-renderer and Worker; do not depend on DOM APIs.
const KNOWN = new Set(['ref', 'nolink', 'highlight', 'bold', 'italic', 'ipa']);
const LEAF = new Set(['ref', 'ipa']);
const MAX_DEPTH = 32;
const TOKEN_RE = /\[(\/?)([a-z][a-z0-9-]*)([^\[\]\r\n]*)\]/gi;
const ATTR_RE = /^\s*([a-z][a-z0-9-]*)\s*=\s*(?:"([^"\r\n]*)"|'([^'\r\n]*)')/i;

function attributes(tail) {
  const values = Object.create(null);
  let rest = tail;
  while (rest.trim()) {
    const match = ATTR_RE.exec(rest);
    if (!match) return null;
    const key = match[1].toLowerCase();
    if (key in values) return null;
    values[key] = match[2] ?? match[3];
    rest = rest.slice(match[0].length);
  }
  return values;
}

function plainText(nodes) {
  return nodes.map(node => node.kind === 'text' ? node.value : '').join('');
}

function isValidHeadword(value) {
  // The legacy reference representation uses # and | as delimiters.
  return typeof value === 'string' && Boolean(value.trim()) && !/[#|\r\n]/.test(value) &&
    !/^(?:word|idiom):\s*$/i.test(value.trim());
}

/**
 * Parse only allow-listed tags. A malformed explicit tag is reported, never silently removed.
 * An unknown bare [word] is ordinary text; a paired unknown or explicit self-closing/attribute
 * tag is a likely typo. Offsets are UTF-16 indexes into the original string.
 */
export function parseBracketMarkup(raw) {
  const source = String(raw ?? '');
  const root = { children: [] };
  const stack = [root];
  const issues = [];
  let last = 0;
  const issue = (code, offset, tag) => issues.push({ code, offset, tag });
  const text = (value, start, literal = false, end = start + value.length) => {
    if (value) stack.at(-1).children.push({ kind: 'text', value, start, end, literal });
  };
  const escaped = index => {
    let slashes = 0;
    while (index > 0 && source[--index] === '\\') slashes++;
    return slashes % 2 === 1;
  };

  for (const match of source.matchAll(TOKEN_RE)) {
    const [rawTag, slash, name, tail] = match;
    const tag = name.toLowerCase();
    const start = match.index;
    const end = start + rawTag.length;
    if (escaped(start)) {
      text(source.slice(last, start - 1), last);
      text(rawTag, start - 1, true, end);
      last = end;
      continue;
    }
    const closing = Boolean(slash);
    const selfClosing = !closing && /\/\s*$/.test(tail);
    const attrText = selfClosing ? tail.replace(/\/\s*$/, '') : tail;
    // Unknown bare bracketed words and conventional grammar brackets are not markup.
    if (!KNOWN.has(tag)) {
      const pairedUnknown = new RegExp(`\\[/${tag}\\s*\\]`, 'i').test(source.slice(end)) ||
        (closing && new RegExp(`\\[${tag}(?:\\s|\\])`, 'i').test(source.slice(0, start)));
      if (selfClosing || /\b[a-z][a-z0-9-]*\s*=\s*["']/i.test(tail) || pairedUnknown) {
        issue('unknown_tag', start, tag);
      }
      continue;
    }
    text(source.slice(last, start), last);
    last = end;
    if (closing) {
      if (tail.trim() || stack.length === 1 || stack.at(-1).tag !== tag) {
        issue('unexpected_close', start, tag);
        text(rawTag, start);
        continue;
      }
      const node = stack.pop();
      node.end = end;
      if (LEAF.has(tag)) {
        const inner = plainText(node.children).trim();
        if (!inner || node.children.some(child => child.kind !== 'text')) issue('invalid_content', node.start, tag);
        if (tag === 'ref' && (!isValidHeadword(node.attrs.headword ?? inner) || /[#|\r\n]/.test(inner))) {
          issue('invalid_reference', node.start, tag);
        }
        if (tag === 'ipa' && /[\r\n/\[\]]/.test(inner)) issue('invalid_ipa_content', node.start, tag);
      }
      continue;
    }
    const attrs = attributes(attrText);
    if (!attrs || (tag === 'ref' ? Object.keys(attrs).some(key => key !== 'headword') :
      tag === 'ipa' ? Object.keys(attrs).some(key => key !== 'delimiter') ||
        (attrs.delimiter !== undefined && !['slash', 'bracket'].includes(attrs.delimiter)) :
      Object.keys(attrs).length > 0)) {
      issue('invalid_attribute', start, tag);
      text(rawTag, start);
      continue;
    }
    if (stack.some(node => LEAF.has(node.tag))) issue('invalid_nesting', start, tag);
    if (tag === 'ref' && attrs.headword !== undefined && !isValidHeadword(attrs.headword)) {
      issue('invalid_reference', start, tag);
    }
    const node = { kind: 'tag', tag, attrs, children: [], start, end };
    stack.at(-1).children.push(node);
    if (selfClosing) {
      if (tag !== 'ref') issue('unexpected_self_close', start, tag);
      else if (!isValidHeadword(attrs.headword)) issue('missing_headword', start, tag);
      continue;
    }
    if (stack.length >= MAX_DEPTH) {
      issue('nesting_limit', start, tag);
      continue;
    }
    stack.push(node);
  }
  text(source.slice(last), last);
  for (const node of stack.slice(1)) issue('unclosed_tag', node.start, node.tag);
  // A bare [known-tag without the closing bracket is almost always a typo.
  for (const unmatched of source.matchAll(/\[(\/?)([a-z][a-z0-9-]*)(?=\s|\[|$)[^\[\]\r\n]*(?=$|[\r\n\[])/gi)) {
    if (!escaped(unmatched.index) && KNOWN.has(unmatched[2].toLowerCase())) issue('unclosed_bracket', unmatched.index, unmatched[2].toLowerCase());
  }
  // Renderer tokens are reserved; do not interpret a user-supplied token as markup.
  const internal = source.match(/\uEB00\d+\uEB01/);
  if (internal && root.children.some(node => node.kind === "tag" || node.literal)) issue("reserved_character", internal.index, "");
  return { nodes: root.children, issues };
}

export function bracketRef(node) {
  const label = plainText(node.children).trim();
  const target = (node.attrs.headword ?? label).trim();
  return { target, label: node.attrs.headword !== undefined && label ? label : null };
}

export function bracketText(node) {
  return plainText(node.children).trim();
}
