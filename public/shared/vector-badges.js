import { BADGE_GLYPHS } from './vector-badge-glyphs.js';

// Render badge shapes and glyph outlines, not SVG <text>. The label remains on
// the wrapper for assistive technology and editor event delegation.
const NS = 'http://www.w3.org/2000/svg';
const NOTE_LABELS = Object.freeze({ 派生語:'派', 不規則:'活', 語源:'源', 類義語:'類', 同義語:'類', 対義語:'対', 関連語:'関', メモ:'メ', 選定類義語:'類', 選定反義語:'反', 選定別形:'別形' });
const ATTR = 'data-vector-badge-version';
const BADGE_VERSION = '9';
const SENSE_VERSION_ATTR = 'data-vector-sense-number-version';
const SENSE_VERSION = '3';
// Kosugi has no bold font face. An even, modest stroke thickens the original
// filled outlines without relying on synthetic text bold or a device font.
const GLYPH_STROKE = .35;
const boldInk = {fill:'currentColor',stroke:'currentColor','stroke-width':GLYPH_STROKE,'stroke-linejoin':'round','stroke-linecap':'round'};
const round = n => Number(n.toFixed(3));
// AWL sublists are compact labels even when an older cached HTML has a space.
const compactBadgeLabel = label => label.replace(/^AWL\s+(\d+)$/u, 'AWL$1');
// Normalize both prebuilt and older cached Eiken badges without changing tags.
const eikenGradeFromLabel = label => {
  const m = label.match(/^(?:英)?([凖準]?[12])(?:級)?$/u);
  if (!m || !/^(?:[凖準][12]|[12])$/u.test(m[1])) return '';
  return m[1].replace('凖', '準') + '級';
};
function node(doc, name, attrs = {}) {
  const el = doc.createElementNS(NS, name);
  for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, String(value));
  return el;
}
function layout(label) {
  let pen = 0, xMin = Infinity, yMin = Infinity, xMax = -Infinity, yMax = -Infinity;
  const paths = [];
  for (const ch of label) {
    const glyph = BADGE_GLYPHS[ch];
    if (!glyph) return null; // Never silently erase a future/custom label.
    const [advance, box, d] = glyph;
    if (box) {
      xMin = Math.min(xMin, pen + box[0]); yMin = Math.min(yMin, box[1]);
      xMax = Math.max(xMax, pen + box[2]); yMax = Math.max(yMax, box[3]);
      paths.push({ d, pen });
    }
    pen += advance;
  }
  return paths.length ? { paths, xMin, yMin, xMax, yMax } : null;
}
export function badgeSvg(label, { square = false, outline = false, memo = false, dashed = false, pill = false, doc = document } = {}) {
  label = compactBadgeLabel(label);
  const glyphs = outline || memo ? null : layout(label);
  if (!outline && !memo && !glyphs) return null;
  // Header badges share identical outer height; width follows the actual ink
  // plus generous space at both rounded ends, not the number of characters.
  const normalizedInkScale = pill ? Math.min(1.2, 13.5 / (glyphs.yMax - glyphs.yMin + GLYPH_STROKE)) : 1;
  // Latin-only badges looked optically larger at identical measured ink height.
  // Keep the Japanese reference height, pill footprint and center; reduce only
  // the Latin/number outlines by 6.7% (13.5 -> 12.6 units).
  const inkScale = pill && /^[A-Z0-9]+$/u.test(label) ? normalizedInkScale * (12.6 / 13.5) : normalizedInkScale;
  const width = pill ? Math.max(48, Math.ceil((glyphs.xMax - glyphs.xMin + GLYPH_STROKE) * normalizedInkScale + 24))
    : square ? 24 : Math.max(24, [...label].length * 16 + 10);
  const svg = node(doc, 'svg', { viewBox: `0 0 ${width} 24`, 'aria-hidden': 'true', focusable: 'false' });
  svg.style.width = `${width / 16}em`; svg.style.height = '1.5em';
  if (memo) {
    svg.append(node(doc, 'path', { d: 'M6 4L19 12 6 20Z', fill: 'currentColor' }));
    return svg;
  }
  const rect = node(doc, 'rect', { x: 1, y: 1, width: width - 2, height: 22, rx: outline ? 0 : pill ? 11 : 3,
    fill: outline ? 'none' : 'currentColor', stroke: 'currentColor', 'stroke-width': 1.2 });
  if (!outline) rect.setAttribute('fill-opacity', '.1');
  if (dashed) rect.setAttribute('stroke-dasharray', '2 2');
  svg.append(rect);
  if (!outline) {
    const { paths, xMin, yMin, xMax, yMax } = glyphs;
    // Optical centre by the actual ink bounds; guarantee at least 4 viewBox
    // units horizontally and vertically between outlines and the border.
    const scale = pill ? inkScale : Math.min(1, (width - 8) / (xMax - xMin + GLYPH_STROKE), 16 / (yMax - yMin + GLYPH_STROKE));
    const offsetX = width / 2 - scale * (xMin + xMax) / 2;
    const offsetY = 12 - scale * (yMin + yMax) / 2;
    const g = node(doc, 'g', { ...boldInk, 'data-badge-outlines': '', transform: `translate(${round(offsetX)} ${round(offsetY)}) scale(${round(scale)})` });
    for (const { d, pen } of paths) g.append(node(doc, 'path', { d, transform: `translate(${round(pen)} 0)` }));
    svg.append(g);
  }
  return svg;
}

export function vectorizeBadges(root) {
  if (!root) return;
  const needsUpgrade = `:not([${ATTR}="${BADGE_VERSION}"]):not([${ATTR}="fallback"])`;
  root.querySelectorAll([".pos-badge", ".notes-label", ".learning-badge", ".caution-badge"].map(s => s + needsUpgrade).concat('.caution-accent[data-vector-badge-version="fallback"]', '.caution-spelling[data-vector-badge-version="fallback"]', '.badge-eiken[data-vector-badge-version="fallback"]').join(", ")).forEach(badge => {
    const source = compactBadgeLabel(badge.getAttribute('aria-label') || badge.textContent.trim());
    // Older cached HTML/SVG uses the five-character label under the same caution flag.
    const accent = badge.classList.contains('caution-accent');
    const spelling = badge.classList.contains('caution-spelling');
    const eiken = badge.classList.contains('badge-eiken');
    const grade = eiken ? eikenGradeFromLabel(badge.getAttribute('data-eiken-grade') || source) : '';
    if (grade) badge.setAttribute('data-eiken-grade', grade);
    const full = accent && source === 'アクセント' ? '強勢' : spelling && source === 'スペル' ? '綴り' : grade ? grade.replace('準','凖') : source;
    if (!full) return;
    const note = badge.classList.contains('notes-label');
    const label = note ? NOTE_LABELS[full] || full : full;
    const pill = badge.classList.contains('learning-badge') || badge.classList.contains('caution-badge');
    const square = !pill && [...label].length === 1;
    const svg = badgeSvg(label, { square, pill, memo: note && full === 'メモ', dashed: badge.classList.contains('edit-empty-badge'), doc: badge.ownerDocument });
    if (!svg) {
      // Old cached SVGs may contain unsupported text; restore the full label.
      if (badge.classList.contains('vector-badge')) {
        badge.replaceChildren(badge.ownerDocument.createTextNode(full));
        badge.classList.remove('vector-badge', 'vector-note-badge');
      }
      badge.classList.add('vector-badge-fallback');
      badge.setAttribute(ATTR, 'fallback');
      return;
    }
    badge.setAttribute('aria-label', full);
    badge.setAttribute('role', 'img');
    if (accent && /^アクセント(?:位置に注意|注意)?$/u.test(badge.title)) badge.title = '強勢位置に注意';
    if (spelling && /^スペル(?:に注意|注意)?$/u.test(badge.title)) badge.title = '綴りに注意';
    if (!badge.title || /^AWL\s+\d+$/u.test(badge.title) || (grade && eikenGradeFromLabel(badge.title))) badge.title = full;
    badge.setAttribute(ATTR, BADGE_VERSION);
    badge.classList.add('vector-badge');
    badge.classList.remove('vector-badge-fallback');
    badge.classList.toggle('vector-note-badge', note && square);
    badge.classList.toggle('vector-pill-badge', pill);
    badge.replaceChildren(svg);
  });
  vectorizeSenseNumbers(root);
  // Also normalize old snapshots and editor updates' phrase markers.
  root.querySelectorAll('.entry').forEach(entry => {
    entry.querySelectorAll('.example-line > .bullet.hollow').forEach((bullet, index) => {
      bullet.classList.toggle('phrase-first', index === 0);
      if (!bullet.querySelector('svg')) bullet.replaceChildren(badgeSvg('', { square: true, outline: true, doc: bullet.ownerDocument }));
    });
  });
}

// Meaning numbers are typographic symbols, not header badges. A one-em SVG
// circle matches the surrounding meaning text on screen and paper. Keep the
// old plain markup in snapshots and preserve the literal number and aria name.
function circledValue(label) {
  if ([...label].length !== 1) return null;
  const cp = label.codePointAt(0);
  if (cp >= 0x2460 && cp <= 0x2473) return cp - 0x245f;
  if (cp >= 0x3251 && cp <= 0x325f) return cp - 0x3251 + 21;
  if (cp >= 0x32b1 && cp <= 0x32bf) return cp - 0x32b1 + 36;
  return null;
}
function vectorizeSenseNumbers(root) {
  root.querySelectorAll(`.sense-number:not([${SENSE_VERSION_ATTR}="${SENSE_VERSION}"])`).forEach(span => {
    const label = span.getAttribute('aria-label') || span.textContent.trim();
    const value = circledValue(label);
    if (value === null) return; // Keep existing parenthesized fallback for >20.
    const glyphs = layout(String(value));
    if (!glyphs) return;
    const doc = span.ownerDocument;
    const svg = node(doc, 'svg', {viewBox:'0 0 24 24', 'aria-hidden':'true', focusable:'false'});
    const title = node(doc, 'title'); title.textContent = label; svg.append(title);
    svg.append(node(doc, 'circle', {cx:12, cy:12, r:10.6, fill:'none', stroke:'currentColor', 'stroke-width':1.5}));
    const {paths,xMin,yMin,xMax,yMax} = glyphs;
    const scale = Math.min(1.12, 13.4 / (xMax-xMin+GLYPH_STROKE), 13.4 / (yMax-yMin+GLYPH_STROKE));
    const x = 12 - scale*(xMin+xMax)/2, y = 12 - scale*(yMin+yMax)/2;
    const g = node(doc, 'g', {...boldInk,'data-sense-outlines':'',transform:`translate(${round(x)} ${round(y)}) scale(${round(scale)})`});
    for (const {d,pen} of paths) g.append(node(doc,'path',{d,transform:`translate(${round(pen)} 0)`}));
    svg.append(g);
    span.setAttribute('aria-label', label); span.setAttribute('role','img');
    span.setAttribute(SENSE_VERSION_ATTR, SENSE_VERSION);
    span.classList.add('vector-sense-number'); span.replaceChildren(svg);
  });
}
